import { useEffect, useRef, useState } from 'react';
import { Pause, Play, RotateCcw } from 'lucide-react';
import { FRAGMENTATION_TEMP_C, type SolarLensPhysics } from '../lib/physics';

export interface LiveSimStats {
  activeDebrisCount: number;
  vaporizedCount: number;
  fragmentedCount: number;
  nearMissAlerts: number;
  highestRiskSatellite: string | null;
  closestDebrisKm: number | null;
  lockedTargetId: string | null;
  elapsedSeconds: number;
}

interface OrbitalCanvasProps {
  physics: SolarLensPhysics;
  lensActive: boolean;
  waveTrigger: number;
  resetTrigger: number;
  onStatsUpdate: (stats: LiveSimStats) => void;
}

interface Star {
  nx: number;
  ny: number;
  r: number;
  alpha: number;
  twinkleSpeed: number;
  phase: number;
}

interface SatelliteDef {
  id: string;
  name: string;
  role: string;
  color: string;
  orbitScaleX: number;
  orbitScaleY: number;
  inclination: number;
  angle: number;
  speed: number;
  kind: 'weather' | 'gps' | 'comms';
  alertFlash: number;
  x: number;
  y: number;
}

interface DebrisPiece {
  id: string;
  x: number; // normalized relative to min(w,h) from Earth center
  y: number;
  vx: number;
  vy: number;
  radius: number;
  angle: number;
  rotSpeed: number;
  vertices: Array<{ a: number; r: number }>;
  heat: number; // 0 to 1
  isFragment: boolean;
  alertedSatIds: Set<string>;
  trail: Array<{ x: number; y: number }>;
}

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  size: number;
  color: string;
  glow: boolean;
}

interface ShockRing {
  x: number;
  y: number;
  r: number;
  maxR: number;
  life: number;
  color: string;
}

let debrisSeq = 1;

function createVertices(sides: number): Array<{ a: number; r: number }> {
  const verts: Array<{ a: number; r: number }> = [];
  for (let i = 0; i < sides; i++) {
    const a = (i / sides) * Math.PI * 2;
    const r = 0.72 + Math.random() * 0.42;
    verts.push({ a, r });
  }
  return verts;
}

function spawnDebrisPiece(isFragment = false, origin?: { x: number; y: number; vx: number; vy: number }): DebrisPiece {
  const id = `D-${String(debrisSeq++).padStart(3, '0')}`;
  if (isFragment && origin) {
    return {
      id,
      x: origin.x,
      y: origin.y,
      vx: origin.vx,
      vy: origin.vy,
      radius: 3.4 + Math.random() * 1.4,
      angle: Math.random() * Math.PI * 2,
      rotSpeed: (Math.random() - 0.5) * 6.0,
      vertices: createVertices(5),
      heat: 0.45,
      isFragment: true,
      alertedSatIds: new Set<string>(),
      trail: [],
    };
  }

  // Spawn outside orbital envelope aimed toward Earth/satellite corridors
  const entryAngle = Math.PI * 0.32 + Math.random() * Math.PI * 1.42;
  const dist = 0.56 + Math.random() * 0.14;
  const x = Math.cos(entryAngle) * dist;
  const y = Math.sin(entryAngle) * dist;

  // Aim roughly inside the 0.16–0.36 normalized orbital band for dramatic near-misses
  const aimOffsetAngle = entryAngle + Math.PI + (Math.random() - 0.5) * 0.78;
  const speed = 0.055 + Math.random() * 0.04;

  return {
    id,
    x,
    y,
    vx: Math.cos(aimOffsetAngle) * speed,
    vy: Math.sin(aimOffsetAngle) * speed,
    radius: 5.5 + Math.random() * 4.2,
    angle: Math.random() * Math.PI * 2,
    rotSpeed: (Math.random() - 0.5) * 2.2,
    vertices: createVertices(7 + Math.floor(Math.random() * 3)),
    heat: 0,
    isFragment: false,
    alertedSatIds: new Set<string>(),
    trail: [],
  };
}

function createInitialSatellites(): SatelliteDef[] {
  return [
    {
      id: 'insat',
      name: 'INSAT-Weather',
      role: 'GEO Weather',
      color: '#38BDF8',
      orbitScaleX: 0.34,
      orbitScaleY: 0.28,
      inclination: -0.18,
      angle: 0.9,
      speed: 0.34,
      kind: 'weather',
      alertFlash: 0,
      x: 0,
      y: 0,
    },
    {
      id: 'navic',
      name: 'NavIC-GPS',
      role: 'Regional Nav',
      color: '#34D399',
      orbitScaleX: 0.27,
      orbitScaleY: 0.21,
      inclination: 0.52,
      angle: 2.9,
      speed: -0.46,
      kind: 'gps',
      alertFlash: 0,
      x: 0,
      y: 0,
    },
    {
      id: 'comms',
      name: 'Global-Comms',
      role: 'Humanitarian Relay',
      color: '#A78BFA',
      orbitScaleX: 0.215,
      orbitScaleY: 0.19,
      inclination: 0.08,
      angle: 4.8,
      speed: 0.58,
      kind: 'comms',
      alertFlash: 0,
      x: 0,
      y: 0,
    },
  ];
}

function formatClock(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `T+${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function OrbitalCanvas({
  physics,
  lensActive,
  waveTrigger,
  resetTrigger,
  onStatsUpdate,
}: OrbitalCanvasProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [paused, setPaused] = useState(false);
  const [speedMultiplier, setSpeedMultiplier] = useState<1 | 2 | 4>(1);
  const [pointerCoords, setPointerCoords] = useState<{ xKm: number; yKm: number } | null>(null);
  const [activeLockLabel, setActiveLockLabel] = useState<string | null>(null);

  const propsRef = useRef({ physics, lensActive, paused, speedMultiplier, onStatsUpdate });
  propsRef.current = { physics, lensActive, paused, speedMultiplier, onStatsUpdate };

  const simRef = useRef({
    stars: [] as Star[],
    satellites: createInitialSatellites(),
    debris: [] as DebrisPiece[],
    particles: [] as Particle[],
    rings: [] as ShockRing[],
    earthRot: 0.35,
    lensAngle: -0.35,
    elapsedSeconds: 0,
    vaporizedCount: 0,
    fragmentedCount: 0,
    nearMissAlerts: 0,
    lastStatsEmit: 0,
    lockedTargetId: null as string | null,
    reducedMotion: false,
  });

  const seedWave = (count: number) => {
    const sim = simRef.current;
    for (let i = 0; i < count; i++) {
      sim.debris.push(spawnDebrisPiece(false));
    }
    if (sim.debris.length > 36) {
      sim.debris.splice(0, sim.debris.length - 36);
    }
  };

  const resetSim = () => {
    const sim = simRef.current;
    debrisSeq = 1;
    sim.satellites = createInitialSatellites();
    sim.debris = [];
    sim.particles = [];
    sim.rings = [];
    sim.elapsedSeconds = 0;
    sim.vaporizedCount = 0;
    sim.fragmentedCount = 0;
    sim.nearMissAlerts = 0;
    sim.lockedTargetId = null;
    seedWave(7);
    setActiveLockLabel(null);
    propsRef.current.onStatsUpdate({
      activeDebrisCount: sim.debris.length,
      vaporizedCount: 0,
      fragmentedCount: 0,
      nearMissAlerts: 0,
      highestRiskSatellite: null,
      closestDebrisKm: null,
      lockedTargetId: null,
      elapsedSeconds: 0,
    });
  };

  // Initialize stars and initial debris once
  useEffect(() => {
    const sim = simRef.current;
    sim.reducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (sim.stars.length === 0) {
      for (let i = 0; i < 155; i++) {
        sim.stars.push({
          nx: Math.random(),
          ny: Math.random(),
          r: Math.random() < 0.14 ? 1.45 : 0.7 + Math.random() * 0.65,
          alpha: 0.25 + Math.random() * 0.65,
          twinkleSpeed: 0.6 + Math.random() * 2.1,
          phase: Math.random() * Math.PI * 2,
        });
      }
    }
    if (sim.debris.length === 0) {
      seedWave(7);
    }
  }, []);

  // Respond to Add Debris Wave button
  useEffect(() => {
    if (waveTrigger > 0) {
      seedWave(6);
    }
  }, [waveTrigger]);

  // Respond to external reset
  useEffect(() => {
    if (resetTrigger > 0) {
      resetSim();
    }
  }, [resetTrigger]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let width = 800;
    let height = 520;
    let lastBackingW = 0;
    let lastBackingH = 0;

    const syncCanvasMetrics = () => {
      const rect = container.getBoundingClientRect();
      const rawW = rect.width || container.clientWidth;
      const rawH = rect.height || container.clientHeight;
      if (rawW < 10 || rawH < 10) return;

      const cssW = Math.round(rawW);
      const cssH = Math.round(rawH);
      const dpr = Math.max(1, Math.min(window.devicePixelRatio || 1, 2));
      const targetW = Math.round(cssW * dpr);
      const targetH = Math.round(cssH * dpr);

      width = cssW;
      height = cssH;

      // Clear any stale inline style dimensions so CSS w-full h-full always owns layout size
      if (canvas.style.width) canvas.style.width = '';
      if (canvas.style.height) canvas.style.height = '';

      if (canvas.width !== targetW || canvas.height !== targetH || lastBackingW !== targetW || lastBackingH !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
        lastBackingW = targetW;
        lastBackingH = targetH;
      }

      // Exact ratio mapping guarantees full-bleed rendering even with fractional DPR or browser zoom
      const scaleX = canvas.width / width;
      const scaleY = canvas.height / height;
      ctx.setTransform(scaleX, 0, 0, scaleY, 0, 0);
    };

    syncCanvasMetrics();
    const ro = new ResizeObserver(syncCanvasMetrics);
    ro.observe(container);
    window.addEventListener('resize', syncCanvasMetrics);

    let rafId = 0;
    let lastTime = performance.now();

    const emitParticles = (
      x: number,
      y: number,
      count: number,
      baseSpeed: number,
      colors: string[],
      glow: boolean
    ) => {
      const sim = simRef.current;
      for (let i = 0; i < count; i++) {
        const a = Math.random() * Math.PI * 2;
        const spd = baseSpeed * (0.35 + Math.random() * 0.9);
        sim.particles.push({
          x,
          y,
          vx: Math.cos(a) * spd,
          vy: Math.sin(a) * spd,
          life: 0,
          maxLife: 0.45 + Math.random() * 0.65,
          size: 1.2 + Math.random() * 2.5,
          color: colors[Math.floor(Math.random() * colors.length)],
          glow,
        });
      }
      if (sim.particles.length > 260) {
        sim.particles.splice(0, sim.particles.length - 260);
      }
    };

    const drawEarth = (cx: number, cy: number, r: number, rot: number, sunAngle: number) => {
      // Atmospheric outer limb glow (stronger on sunlit side)
      const atmo = ctx.createRadialGradient(
        cx + Math.cos(sunAngle) * r * 0.25,
        cy + Math.sin(sunAngle) * r * 0.25,
        r * 0.92,
        cx,
        cy,
        r * 1.26
      );
      atmo.addColorStop(0, 'rgba(56, 189, 248, 0.34)');
      atmo.addColorStop(0.55, 'rgba(14, 116, 144, 0.12)');
      atmo.addColorStop(1, 'rgba(7, 9, 14, 0)');
      ctx.fillStyle = atmo;
      ctx.beginPath();
      ctx.arc(cx, cy, r * 1.26, 0, Math.PI * 2);
      ctx.fill();

      ctx.save();
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.clip();

      // Deep ocean sphere gradient
      const ocean = ctx.createRadialGradient(
        cx + Math.cos(sunAngle) * r * 0.42,
        cy + Math.sin(sunAngle) * r * 0.42,
        r * 0.08,
        cx,
        cy,
        r * 1.05
      );
      ocean.addColorStop(0, '#1d6fa5');
      ocean.addColorStop(0.48, '#0f3f6c');
      ocean.addColorStop(0.85, '#071b33');
      ocean.addColorStop(1, '#040c18');
      ctx.fillStyle = ocean;
      ctx.fillRect(cx - r, cy - r, r * 2, r * 2);

      // Subtle latitude/longitude grid arcs on globe
      ctx.strokeStyle = 'rgba(125, 211, 252, 0.08)';
      ctx.lineWidth = 0.75;
      for (const lat of [-0.5, 0, 0.5]) {
        const yOff = lat * r;
        const halfW = Math.sqrt(Math.max(0, r * r - yOff * yOff));
        ctx.beginPath();
        ctx.moveTo(cx - halfW, cy + yOff);
        ctx.lineTo(cx + halfW, cy + yOff);
        ctx.stroke();
      }

      // Stylized rotating continents (including South Asia / India focus)
      const drawBlob = (lon: number, lat: number, pts: Array<[number, number]>, fill: string) => {
        const relLon = ((lon + rot) % (Math.PI * 2) + Math.PI * 3) % (Math.PI * 2) - Math.PI;
        if (Math.abs(relLon) > Math.PI * 0.62) return;
        const scaleX = Math.cos(relLon);
        const bx = cx + Math.sin(relLon) * r * 0.92;
        const by = cy + lat * r * 0.85;

        ctx.save();
        ctx.translate(bx, by);
        ctx.scale(Math.max(0.18, scaleX), 1);
        ctx.beginPath();
        pts.forEach(([px, py], i) => {
          if (i === 0) ctx.moveTo(px * r, py * r);
          else ctx.lineTo(px * r, py * r);
        });
        ctx.closePath();
        ctx.fillStyle = fill;
        ctx.fill();
        ctx.restore();
      };

      // Eurasia / India silhouette
      drawBlob(
        0.1,
        -0.18,
        [
          [-0.45, -0.18],
          [-0.1, -0.32],
          [0.32, -0.26],
          [0.42, -0.02],
          [0.24, 0.14],
          [0.14, 0.08],
          [0.06, 0.34], // Indian peninsula
          [-0.06, 0.24],
          [-0.14, 0.06],
          [-0.36, 0.04],
        ],
        'rgba(34, 118, 102, 0.72)'
      );
      // Africa
      drawBlob(
        -0.75,
        0.12,
        [
          [-0.22, -0.22],
          [0.18, -0.2],
          [0.26, 0.05],
          [0.12, 0.38],
          [-0.04, 0.36],
          [-0.14, 0.08],
          [-0.28, -0.05],
        ],
        'rgba(52, 112, 92, 0.65)'
      );
      // Americas
      drawBlob(
        2.3,
        -0.06,
        [
          [-0.24, -0.36],
          [0.08, -0.28],
          [0.04, -0.04],
          [0.22, 0.14],
          [0.06, 0.44],
          [-0.08, 0.36],
          [-0.12, 0.06],
          [-0.28, -0.12],
        ],
        'rgba(38, 114, 98, 0.68)'
      );
      // Australia
      drawBlob(
        1.15,
        0.34,
        [
          [-0.16, -0.08],
          [0.12, -0.12],
          [0.18, 0.08],
          [-0.04, 0.12],
          [-0.18, 0.04],
        ],
        'rgba(58, 118, 88, 0.62)'
      );

      // Subtle cloud bands
      ctx.strokeStyle = 'rgba(226, 232, 240, 0.18)';
      ctx.lineWidth = r * 0.055;
      ctx.lineCap = 'round';
      for (let i = 0; i < 4; i++) {
        const yOff = (-0.52 + i * 0.34) * r;
        const xShift = Math.sin(rot * 1.1 + i * 2.1) * r * 0.38;
        ctx.beginPath();
        ctx.moveTo(cx + xShift - r * 0.32, cy + yOff);
        ctx.quadraticCurveTo(cx + xShift, cy + yOff + r * 0.06, cx + xShift + r * 0.28, cy + yOff - r * 0.03);
        ctx.stroke();
      }

      // Day/night terminator shadow facing away from Sun
      const shadow = ctx.createLinearGradient(
        cx + Math.cos(sunAngle) * r * 0.9,
        cy + Math.sin(sunAngle) * r * 0.9,
        cx - Math.cos(sunAngle) * r * 1.02,
        cy - Math.sin(sunAngle) * r * 1.02
      );
      shadow.addColorStop(0, 'rgba(255, 248, 220, 0.08)');
      shadow.addColorStop(0.45, 'rgba(2, 6, 23, 0.06)');
      shadow.addColorStop(0.75, 'rgba(2, 6, 23, 0.68)');
      shadow.addColorStop(1, 'rgba(2, 6, 23, 0.92)');
      ctx.fillStyle = shadow;
      ctx.fillRect(cx - r, cy - r, r * 2, r * 2);

      // Night-side city lights cluster (quiet warm amber specs)
      for (let i = 0; i < 12; i++) {
        const a = sunAngle + Math.PI + ((i - 6) * 0.14);
        const rad = r * (0.35 + (i % 4) * 0.13);
        const lx = cx + Math.cos(a) * rad;
        const ly = cy + Math.sin(a) * rad;
        ctx.fillStyle = 'rgba(251, 191, 36, 0.45)';
        ctx.fillRect(lx, ly, 1.3, 1.3);
      }

      ctx.restore();

      // Crisp horizon edge
      ctx.strokeStyle = 'rgba(125, 211, 252, 0.28)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.stroke();
    };

    const drawSatellite = (sat: SatelliteDef, sx: number, sy: number) => {
      // Near-miss warning envelope
      if (sat.alertFlash > 0) {
        ctx.save();
        ctx.strokeStyle = `rgba(239, 68, 68, ${sat.alertFlash * 0.85})`;
        ctx.lineWidth = 1.5;
        ctx.setLineDash([4, 4]);
        ctx.beginPath();
        ctx.arc(sx, sy, 20 + (1 - sat.alertFlash) * 14, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }

      ctx.save();
      ctx.translate(sx, sy);
      ctx.rotate(sat.angle + Math.PI / 2);

      // Solar wings
      ctx.fillStyle = 'rgba(30, 58, 138, 0.92)';
      ctx.strokeStyle = sat.color;
      ctx.lineWidth = 0.85;
      ctx.fillRect(-13, -2.5, 8.5, 5);
      ctx.strokeRect(-13, -2.5, 8.5, 5);
      ctx.fillRect(4.5, -2.5, 8.5, 5);
      ctx.strokeRect(4.5, -2.5, 8.5, 5);

      // Spacecraft bus
      ctx.fillStyle = '#e2e8f0';
      ctx.fillRect(-3.6, -4, 7.2, 8);

      // Distinct antenna / dish per mission type
      ctx.strokeStyle = sat.color;
      ctx.lineWidth = 1.2;
      if (sat.kind === 'weather') {
        ctx.beginPath();
        ctx.arc(0, -6.5, 3.2, 0.2, Math.PI - 0.2);
        ctx.stroke();
      } else if (sat.kind === 'gps') {
        ctx.beginPath();
        ctx.moveTo(0, -4);
        ctx.lineTo(0, -8);
        ctx.stroke();
      } else {
        ctx.beginPath();
        ctx.arc(-2.5, -6, 1.5, 0, Math.PI * 2);
        ctx.arc(2.5, -6, 1.5, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.restore();

      // Label
      ctx.font = '500 10px "IBM Plex Mono", monospace';
      ctx.fillStyle = sat.alertFlash > 0.2 ? '#fca5a5' : 'rgba(226, 232, 240, 0.88)';
      ctx.textAlign = 'left';
      ctx.fillText(sat.name, sx + 14, sy + 3);
    };

    const drawSolarLensSat = (
      lx: number,
      ly: number,
      sunX: number,
      sunY: number,
      targetPos: { x: number; y: number } | null,
      diameterM: number,
      focusPercent: number,
      active: boolean,
      isOverTemp: boolean
    ) => {
      // Scale visible Fresnel mirror size cleanly with 20m–150m diameter
      const dishRadius = 11 + ((diameterM - 20) / 130) * 18;
      const aimAngle = targetPos
        ? Math.atan2(targetPos.y - ly, targetPos.x - lx)
        : Math.atan2(height * 0.5 - ly, width * 0.5 - lx);

      // Incoming solar collector cone from Sun toward dish
      const sunAngle = Math.atan2(sunY - ly, sunX - lx);
      const perpX = Math.cos(sunAngle + Math.PI / 2);
      const perpY = Math.sin(sunAngle + Math.PI / 2);
      const coneGrad = ctx.createLinearGradient(sunX, sunY, lx, ly);
      coneGrad.addColorStop(0, 'rgba(251, 191, 36, 0.0)');
      coneGrad.addColorStop(0.55, `rgba(251, 191, 36, ${active ? 0.08 : 0.03})`);
      coneGrad.addColorStop(1, `rgba(253, 224, 71, ${active ? 0.2 : 0.07})`);
      ctx.fillStyle = coneGrad;
      ctx.beginPath();
      ctx.moveTo(sunX + perpX * (dishRadius * 1.45), sunY + perpY * (dishRadius * 1.45));
      ctx.lineTo(sunX - perpX * (dishRadius * 1.45), sunY - perpY * (dishRadius * 1.45));
      ctx.lineTo(lx - perpX * dishRadius, ly - perpY * dishRadius);
      ctx.lineTo(lx + perpX * dishRadius, ly + perpY * dishRadius);
      ctx.closePath();
      ctx.fill();

      // Concentrating Fresnel mirror dish
      ctx.save();
      ctx.translate(lx, ly);
      ctx.rotate(aimAngle);

      // Focal receiver strut
      ctx.strokeStyle = 'rgba(245, 158, 11, 0.72)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(-4, -dishRadius * 0.65);
      ctx.lineTo(13, 0);
      ctx.lineTo(-4, dishRadius * 0.65);
      ctx.stroke();

      // Parabolic golden segmented lens arc
      const arcGlow = active ? 0.95 : 0.7;
      ctx.strokeStyle = isOverTemp && active ? '#f97316' : `rgba(251, 191, 36, ${arcGlow})`;
      ctx.lineWidth = 3.5;
      ctx.beginPath();
      ctx.arc(-10, 0, dishRadius * 0.98, -0.78, 0.78);
      ctx.stroke();

      // Concentric Fresnel segment ring ticks
      ctx.strokeStyle = 'rgba(254, 240, 138, 0.48)';
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.arc(-10, 0, dishRadius * 0.72, -0.68, 0.68);
      ctx.stroke();

      // Core focal node
      ctx.fillStyle = active ? (isOverTemp ? '#fff7ed' : '#fef08a') : '#cbd5e1';
      ctx.beginPath();
      ctx.arc(13, 0, active ? 3.2 : 2.2, 0, Math.PI * 2);
      ctx.fill();

      // Hub chassis behind dish
      ctx.fillStyle = '#0f172a';
      ctx.strokeStyle = '#fbbf24';
      ctx.lineWidth = 1;
      ctx.fillRect(-13, -4.5, 8, 9);
      ctx.strokeRect(-13, -4.5, 8, 9);

      ctx.restore();

      // Crisp label
      ctx.font = '600 10px "IBM Plex Mono", monospace';
      ctx.fillStyle = '#fcd34d';
      ctx.textAlign = 'center';
      ctx.fillText(`Pratham-1 (${diameterM.toFixed(0)}m)`, lx, ly - dishRadius - 10);

      // Firing golden solar-thermal beam
      if (active && targetPos) {
        const focalX = lx + Math.cos(aimAngle) * 13;
        const focalY = ly + Math.sin(aimAngle) * 13;
        const focusRatio = focusPercent / 100;
        const beamOuterWidth = 3.5 + focusRatio * 10;
        const beamCoreWidth = 1.1 + focusRatio * 2.8;

        ctx.save();
        ctx.lineCap = 'round';

        // Outer volumetric solar glow
        ctx.strokeStyle = isOverTemp
          ? `rgba(249, 115, 22, ${0.22 + focusRatio * 0.25})`
          : `rgba(245, 158, 11, ${0.18 + focusRatio * 0.24})`;
        ctx.lineWidth = beamOuterWidth;
        ctx.beginPath();
        ctx.moveTo(focalX, focalY);
        ctx.lineTo(targetPos.x, targetPos.y);
        ctx.stroke();

        // Mid golden-amber plasma channel
        ctx.strokeStyle = isOverTemp ? '#fb923c' : '#fbbf24';
        ctx.lineWidth = beamOuterWidth * 0.44;
        ctx.beginPath();
        ctx.moveTo(focalX, focalY);
        ctx.lineTo(targetPos.x, targetPos.y);
        ctx.stroke();

        // Incandescent white-gold core
        ctx.strokeStyle = isOverTemp ? '#fff7ed' : '#fef9c3';
        ctx.lineWidth = beamCoreWidth;
        ctx.beginPath();
        ctx.moveTo(focalX, focalY);
        ctx.lineTo(targetPos.x, targetPos.y);
        ctx.stroke();

        // Intense target focal flare
        const flareR = 12 + focusRatio * 14;
        const flare = ctx.createRadialGradient(
          targetPos.x,
          targetPos.y,
          1,
          targetPos.x,
          targetPos.y,
          flareR
        );
        flare.addColorStop(0, '#ffffff');
        flare.addColorStop(0.32, isOverTemp ? 'rgba(249, 115, 22, 0.9)' : 'rgba(253, 224, 71, 0.85)');
        flare.addColorStop(1, 'rgba(245, 158, 11, 0)');
        ctx.fillStyle = flare;
        ctx.beginPath();
        ctx.arc(targetPos.x, targetPos.y, flareR, 0, Math.PI * 2);
        ctx.fill();

        ctx.restore();
      }
    };

    const tick = (now: number) => {
      const rawDt = Math.min(0.045, Math.max(0.001, (now - lastTime) / 1000));
      lastTime = now;

      // Always verify backing buffer & DPR transform before drawing so re-renders or DPR shifts never shrink/clip canvas
      syncCanvasMetrics();

      const { physics: curPhysics, lensActive: curActive, paused: isPaused, speedMultiplier: spd, onStatsUpdate: report } =
        propsRef.current;
      const sim = simRef.current;
      const dt = isPaused ? 0 : Math.min(0.18, rawDt * spd) * (sim.reducedMotion ? 0.55 : 1);

      const minDim = Math.min(width, height);
      const cx = width * 0.48;
      const cy = height * 0.52;
      const earthR = Math.max(38, minDim * 0.115);

      const sunX = width - Math.min(28, width * 0.02);
      const sunY = height * 0.22;
      const sunR = Math.max(46, minDim * 0.115);
      const sunAngle = Math.atan2(sunY - cy, sunX - cx);

      // Update simulation clock & Earth rotation
      sim.elapsedSeconds += dt;
      sim.earthRot += dt * 0.085;

      // Update satellites
      for (const sat of sim.satellites) {
        sat.angle += sat.speed * dt;
        sat.alertFlash = Math.max(0, sat.alertFlash - dt * 1.15);

        const ex = Math.cos(sat.angle) * sat.orbitScaleX * minDim;
        const ey = Math.sin(sat.angle) * sat.orbitScaleY * minDim;
        sat.x = cx + ex * Math.cos(sat.inclination) - ey * Math.sin(sat.inclination);
        sat.y = cy + ex * Math.sin(sat.inclination) + ey * Math.cos(sat.inclination);
      }

      // Position Pratham-1 Solar Lens on sun-facing arc
      sim.lensAngle = sunAngle + Math.sin(sim.elapsedSeconds * 0.26) * 0.28 + 0.18;
      const lensOrbitR = minDim * 0.42;
      const lensX = cx + Math.cos(sim.lensAngle) * lensOrbitR;
      const lensY = cy + Math.sin(sim.lensAngle) * lensOrbitR * 0.88;

      // Clear & draw deep-space background
      ctx.fillStyle = '#05070c';
      ctx.fillRect(0, 0, width, height);

      // Very subtle nebula/orbital ambient glow around Sun side
      const spaceGlow = ctx.createRadialGradient(sunX, sunY, sunR * 0.4, sunX, sunY, width * 0.72);
      spaceGlow.addColorStop(0, 'rgba(245, 158, 11, 0.14)');
      spaceGlow.addColorStop(0.35, 'rgba(120, 53, 15, 0.06)');
      spaceGlow.addColorStop(1, 'rgba(5, 7, 12, 0)');
      ctx.fillStyle = spaceGlow;
      ctx.fillRect(0, 0, width, height);

      // Starfield
      for (const st of sim.stars) {
        const twinkle = sim.reducedMotion
          ? st.alpha
          : st.alpha * (0.68 + 0.32 * Math.sin(now * 0.001 * st.twinkleSpeed + st.phase));
        ctx.fillStyle = `rgba(226, 232, 240, ${twinkle.toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(st.nx * width, st.ny * height, st.r, 0, Math.PI * 2);
        ctx.fill();
      }

      // Subtle polar telemetry reticule rings centered on Earth
      ctx.save();
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.075)';
      ctx.lineWidth = 1;
      for (const mult of [1.6, 2.5, 3.4]) {
        ctx.beginPath();
        ctx.arc(cx, cy, earthR * mult, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.beginPath();
      ctx.moveTo(cx - minDim * 0.44, cy);
      ctx.lineTo(cx + minDim * 0.44, cy);
      ctx.moveTo(cx, cy - minDim * 0.44);
      ctx.lineTo(cx, cy + minDim * 0.44);
      ctx.stroke();
      ctx.restore();

      // Draw Sun corona + disc
      const corona = ctx.createRadialGradient(sunX, sunY, sunR * 0.35, sunX, sunY, sunR * 2.5);
      corona.addColorStop(0, 'rgba(255, 251, 235, 0.95)');
      corona.addColorStop(0.28, 'rgba(251, 191, 36, 0.85)');
      corona.addColorStop(0.55, 'rgba(217, 119, 6, 0.25)');
      corona.addColorStop(1, 'rgba(217, 119, 6, 0)');
      ctx.fillStyle = corona;
      ctx.beginPath();
      ctx.arc(sunX, sunY, sunR * 2.5, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#fef3c7';
      ctx.beginPath();
      ctx.arc(sunX, sunY, sunR * 0.68, 0, Math.PI * 2);
      ctx.fill();

      ctx.font = '500 10px "IBM Plex Mono", monospace';
      ctx.fillStyle = 'rgba(253, 224, 71, 0.72)';
      ctx.textAlign = 'right';
      ctx.fillText('Sun · 1361 W/m²', width - 16, sunY + sunR * 0.95);

      // Draw satellite orbital tracks
      for (const sat of sim.satellites) {
        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(sat.inclination);
        ctx.strokeStyle = `${sat.color}38`;
        ctx.lineWidth = 1;
        ctx.setLineDash([3, 5]);
        ctx.beginPath();
        ctx.ellipse(0, 0, sat.orbitScaleX * minDim, sat.orbitScaleY * minDim, 0, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }

      // Draw Earth
      drawEarth(cx, cy, earthR, sim.earthRot, sunAngle);

      // Update debris & find closest threats / near-miss collision alerts
      let closestDebrisDistPx = Infinity;
      let highestRiskSatellite: string | null = null;
      let priorityTarget: DebrisPiece | null = null;
      let bestPriorityScore = Infinity;

      const nearMissPx = 38;
      for (let i = sim.debris.length - 1; i >= 0; i--) {
        const d = sim.debris[i];
        d.x += d.vx * dt;
        d.y += d.vy * dt;
        d.angle += d.rotSpeed * dt;

        const px = cx + d.x * minDim;
        const py = cy + d.y * minDim;

        if (!isPaused) {
          d.trail.push({ x: d.x, y: d.y });
          if (d.trail.length > 10) d.trail.shift();
        }

        // Cool slowly when not actively locked
        d.heat = Math.max(0, d.heat - dt * 0.08);

        // Respawn gentle wrap if stray debris leaves frame far away or hits Earth atmosphere
        const distFromEarthPx = Math.hypot(px - cx, py - cy);
        if (distFromEarthPx < earthR + 4) {
          emitParticles(px, py, 8, 55, ['#fb923c', '#fde68a', '#94a3b8'], true);
          sim.debris.splice(i, 1);
          continue;
        }
        if (Math.abs(d.x) > 0.85 || Math.abs(d.y) > 0.85) {
          // Gently steer long-range debris back across outer LEO corridor
          const rebound = Math.atan2(-d.y, -d.x) + (Math.random() - 0.5) * 0.7;
          const speed = Math.hypot(d.vx, d.vy);
          d.vx = Math.cos(rebound) * speed;
          d.vy = Math.sin(rebound) * speed;
          d.trail = [];
        }

        // Satellite near-miss detection
        let satThreatDist = Infinity;
        for (const sat of sim.satellites) {
          const sd = Math.hypot(px - sat.x, py - sat.y);
          if (sd < closestDebrisDistPx) {
            closestDebrisDistPx = sd;
            highestRiskSatellite = sat.name;
          }
          if (sd < satThreatDist) satThreatDist = sd;
          if (sd < nearMissPx && !d.alertedSatIds.has(sat.id)) {
            d.alertedSatIds.add(sat.id);
            sim.nearMissAlerts += 1;
            sat.alertFlash = 1.0;
            sim.rings.push({
              x: (px + sat.x) / 2,
              y: (py + sat.y) / 2,
              r: 6,
              maxR: 42,
              life: 0,
              color: 'rgba(239, 68, 68, 0.75)',
            });
          }
        }

        // Prioritization score for Solar Lens auto-locking (protect satellites first)
        const lensDist = Math.hypot(px - lensX, py - lensY);
        const score = satThreatDist * 0.8 + lensDist * 0.25 - (d.isFragment ? 20 : 0);
        if (score < bestPriorityScore) {
          bestPriorityScore = score;
          priorityTarget = d;
        }
      }

      // Active solar lens thermal engagement
      let lockedPos: { x: number; y: number } | null = null;
      if (curActive && priorityTarget) {
        const tx = cx + priorityTarget.x * minDim;
        const ty = cy + priorityTarget.y * minDim;
        lockedPos = { x: tx, y: ty };
        sim.lockedTargetId = priorityTarget.id;

        if (!isPaused) {
          // Heating rate scales smoothly with focused solar power & temperature regime
          const heatRate =
            curPhysics.targetTempC < 600
              ? 0.08
              : curPhysics.targetTempC < 950
                ? 0.22
                : Math.min(2.6, 0.42 + curPhysics.focusedPowerMW * 0.14);
          priorityTarget.heat += heatRate * dt;

          // Subtle live ablation sparks while beam hits target
          if (Math.random() < 0.45 && curPhysics.targetTempC >= 850) {
            emitParticles(
              tx,
              ty,
              1,
              32 + curPhysics.focusPercent * 0.5,
              curPhysics.isOverTemp ? ['#fb923c', '#ef4444', '#fef08a'] : ['#fde047', '#f59e0b', '#ffffff'],
              true
            );
          }

          if (priorityTarget.heat >= 1) {
            const idx = sim.debris.indexOf(priorityTarget);
            if (idx !== -1) {
              sim.debris.splice(idx, 1);
            }
            if (curPhysics.targetTempC > FRAGMENTATION_TEMP_C && !priorityTarget.isFragment) {
              // Over-temperature thermal shock fragmentation!
              sim.fragmentedCount += 1;
              emitParticles(tx, ty, 24, 115, ['#ef4444', '#f97316', '#fde047', '#fff7ed'], true);
              sim.rings.push({
                x: tx,
                y: ty,
                r: 4,
                maxR: 46,
                life: 0,
                color: 'rgba(239, 68, 68, 0.85)',
              });
              // Shatter into 2–3 fast red-hot fragments
              const pieces = Math.random() < 0.55 ? 2 : 3;
              for (let k = 0; k < pieces; k++) {
                const spread = priorityTarget.angle + (k / pieces) * Math.PI * 2;
                const spd = 0.075 + Math.random() * 0.04;
                sim.debris.push(
                  spawnDebrisPiece(true, {
                    x: priorityTarget.x + Math.cos(spread) * 0.012,
                    y: priorityTarget.y + Math.sin(spread) * 0.012,
                    vx: Math.cos(spread) * spd,
                    vy: Math.sin(spread) * spd,
                  })
                );
              }
            } else {
              // Safe vaporization into harmless plasma/gas!
              sim.vaporizedCount += 1;
              emitParticles(tx, ty, 22, 85, ['#fef9c3', '#fde047', '#fbbf24', '#38bdf8'], true);
              sim.rings.push({
                x: tx,
                y: ty,
                r: 3,
                maxR: 34,
                life: 0,
                color: 'rgba(251, 191, 36, 0.82)',
              });
            }
            sim.lockedTargetId = null;
          }
        }
      } else {
        sim.lockedTargetId = null;
      }

      // Draw Debris trails & tumbling metallic polygons
      for (const d of sim.debris) {
        const px = cx + d.x * minDim;
        const py = cy + d.y * minDim;

        if (d.trail.length > 1) {
          ctx.strokeStyle = d.isFragment
            ? 'rgba(239, 68, 68, 0.35)'
            : 'rgba(148, 163, 184, 0.25)';
          ctx.lineWidth = d.isFragment ? 1.2 : 1;
          ctx.beginPath();
          d.trail.forEach((pt, idx) => {
            const tx = cx + pt.x * minDim;
            const ty = cy + pt.y * minDim;
            if (idx === 0) ctx.moveTo(tx, ty);
            else ctx.lineTo(tx, ty);
          });
          ctx.stroke();
        }

        // Heated progress arc if currently targeted
        if (d.heat > 0.05) {
          ctx.strokeStyle = curPhysics.isOverTemp ? '#ef4444' : '#fbbf24';
          ctx.lineWidth = 1.6;
          ctx.beginPath();
          ctx.arc(px, py, d.radius + 5, -Math.PI / 2, -Math.PI / 2 + d.heat * Math.PI * 2);
          ctx.stroke();
        }

        ctx.save();
        ctx.translate(px, py);
        ctx.rotate(d.angle);
        ctx.beginPath();
        d.vertices.forEach((v, idx) => {
          const vx = Math.cos(v.a) * d.radius * v.r;
          const vy = Math.sin(v.a) * d.radius * v.r;
          if (idx === 0) ctx.moveTo(vx, vy);
          else ctx.lineTo(vx, vy);
        });
        ctx.closePath();

        if (d.heat > 0.25) {
          ctx.fillStyle = curPhysics.isOverTemp ? '#ea580c' : '#d97706';
          ctx.strokeStyle = '#fef08a';
        } else if (d.isFragment) {
          ctx.fillStyle = '#7f1d1d';
          ctx.strokeStyle = '#f87171';
        } else {
          ctx.fillStyle = '#475569';
          ctx.strokeStyle = '#94a3b8';
        }
        ctx.lineWidth = 1;
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      }

      // Draw satellites above orbital tracks
      for (const sat of sim.satellites) {
        drawSatellite(sat, sat.x, sat.y);
      }

      // Draw Pratham-1 Solar Concentrator Lens + golden beam
      drawSolarLensSat(
        lensX,
        lensY,
        sunX,
        sunY,
        lockedPos,
        curPhysics.diameterM,
        curPhysics.focusPercent,
        curActive,
        curPhysics.isOverTemp
      );

      // Shock rings
      for (let i = sim.rings.length - 1; i >= 0; i--) {
        const rg = sim.rings[i];
        rg.life += dt * 1.45;
        if (rg.life >= 1) {
          sim.rings.splice(i, 1);
          continue;
        }
        const curR = rg.r + (rg.maxR - rg.r) * rg.life;
        ctx.strokeStyle = rg.color.replace(/[\d.]+\)$/, `${((1 - rg.life) * 0.78).toFixed(2)})`);
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.arc(rg.x, rg.y, curR, 0, Math.PI * 2);
        ctx.stroke();
      }

      // Particles
      for (let i = sim.particles.length - 1; i >= 0; i--) {
        const p = sim.particles[i];
        p.life += dt;
        if (p.life >= p.maxLife) {
          sim.particles.splice(i, 1);
          continue;
        }
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        const alpha = 1 - p.life / p.maxLife;
        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.fillStyle = p.color;
        if (p.glow) {
          ctx.shadowColor = p.color;
          ctx.shadowBlur = 8;
        }
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size * (0.4 + 0.6 * alpha), 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      // Throttled telemetry emission to React state (~6Hz)
      if (now - sim.lastStatsEmit > 165) {
        sim.lastStatsEmit = now;
        const closestKm =
          closestDebrisDistPx < Infinity
            ? Math.max(4, Math.round((closestDebrisDistPx / minDim) * 1800))
            : null;
        const nextLock = curActive && sim.lockedTargetId ? sim.lockedTargetId : null;
        setActiveLockLabel((prev) => (prev === nextLock ? prev : nextLock));
        report({
          activeDebrisCount: sim.debris.length,
          vaporizedCount: sim.vaporizedCount,
          fragmentedCount: sim.fragmentedCount,
          nearMissAlerts: sim.nearMissAlerts,
          highestRiskSatellite: closestDebrisDistPx < 95 ? highestRiskSatellite : null,
          closestDebrisKm: closestKm,
          lockedTargetId: sim.lockedTargetId,
          elapsedSeconds: sim.elapsedSeconds,
        });
      }

      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);

    return () => {
      cancelAnimationFrame(rafId);
      ro.disconnect();
      window.removeEventListener('resize', syncCanvasMetrics);
    };
  }, []);

  const handleMouseMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const minDim = Math.min(rect.width, rect.height);
    const cx = rect.width * 0.48;
    const cy = rect.height * 0.52;
    const xKm = Math.round(((e.clientX - rect.left - cx) / minDim) * 4200);
    const yKm = Math.round(((cy - (e.clientY - rect.top)) / minDim) * 4200);
    setPointerCoords({ xKm, yKm });
  };

  return (
    <div
      ref={containerRef}
      className="relative h-[460px] w-full overflow-hidden bg-[#05070C] sm:h-[520px] lg:h-[560px]"
    >
      <canvas
        ref={canvasRef}
        onMouseMove={handleMouseMove}
        onMouseLeave={() => setPointerCoords(null)}
        className="block h-full w-full cursor-crosshair"
        aria-label="Pratham orbital defense canvas simulation showing Earth, INSAT-Weather, NavIC-GPS, Global-Comms, incoming space debris, the Sun, and the Pratham-1 concentrating solar lens."
      />

      {/* Minimal Top-Left Corner HUD */}
      <div className="pointer-events-none absolute top-3.5 left-4 flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-[11px] text-slate-300/90 tabular-nums">
        <span>{lensActive ? 'Solar beam engaged' : 'Standby tracking'}</span>
        <span aria-hidden="true" className="text-slate-600">·</span>
        <span>
          {activeLockLabel ? `Lock: ${activeLockLabel}` : 'No target lock'}
        </span>
        {pointerCoords && (
          <>
            <span aria-hidden="true" className="hidden text-slate-600 sm:inline">·</span>
            <span className="hidden text-slate-400 sm:inline">
              {pointerCoords.xKm >= 0 ? '+' : ''}
              {pointerCoords.xKm} km, {pointerCoords.yKm >= 0 ? '+' : ''}
              {pointerCoords.yKm} km
            </span>
          </>
        )}
      </div>

      {/* Minimal Top-Right Canvas Controls */}
      <div className="absolute top-3 right-3 flex items-center gap-1.5">
        <button
          type="button"
          onClick={() =>
            setSpeedMultiplier((prev) => (prev === 1 ? 2 : prev === 2 ? 4 : 1))
          }
          className="h-8 rounded-md border border-slate-700/80 bg-[#0D111A]/90 px-2.5 font-mono text-[11px] font-medium text-slate-200 transition-colors hover:border-slate-500 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 whitespace-nowrap shrink-0 cursor-pointer"
          aria-label={`Simulation speed ${speedMultiplier}x. Click to cycle 1x, 2x, 4x.`}
        >
          {speedMultiplier}×
        </button>
        <button
          type="button"
          onClick={() => setPaused((p) => !p)}
          className="inline-flex h-8 items-center gap-1.5 rounded-md border border-slate-700/80 bg-[#0D111A]/90 px-2.5 text-[11px] font-medium text-slate-200 transition-colors hover:border-slate-500 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 whitespace-nowrap shrink-0"
          aria-label={paused ? 'Resume simulation' : 'Pause simulation'}
        >
          {paused ? <Play className="h-3.5 w-3.5" /> : <Pause className="h-3.5 w-3.5" />}
          <span>{paused ? 'Resume' : 'Pause'}</span>
        </button>
        <button
          type="button"
          onClick={resetSim}
          className="inline-flex h-8 items-center gap-1.5 rounded-md border border-slate-700/80 bg-[#0D111A]/90 px-2.5 text-[11px] font-medium text-slate-200 transition-colors hover:border-slate-500 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 whitespace-nowrap shrink-0"
          aria-label="Reset simulation"
        >
          <RotateCcw className="h-3.5 w-3.5" />
          <span className="hidden sm:inline">Reset</span>
        </button>
      </div>

      {/* Bottom-Left Clean Unboxed Orbital Legend */}
      <div className="pointer-events-none absolute bottom-3 left-4 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-slate-400">
        <span className="inline-flex items-center gap-1.5">
          <span className="h-1.5 w-1.5 rounded-full bg-sky-400" />
          INSAT-Weather
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
          NavIC-GPS
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-1.5 w-1.5 rounded-full bg-violet-400" />
          Global-Comms
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-1.5 w-1.5 rounded-full bg-amber-400" />
          Pratham-1 Solar Lens
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-1.5 w-1.5 rounded-full bg-slate-400" />
          Debris
        </span>
      </div>

      {/* Subtle Bottom-Right Thermal Regime Status */}
      <div
        className={`pointer-events-none absolute right-4 bottom-3 hidden font-mono text-[11px] sm:block ${
          physics.isOverTemp
            ? 'text-red-400'
            : physics.isSafeOptimal
              ? 'text-emerald-400'
              : 'text-amber-300/90'
        }`}
      >
        {physics.isOverTemp
          ? '▲ Over-temp (> 2550 °C)'
          : physics.isSafeOptimal
            ? '● Safe vaporization window'
            : '○ Below vaporization peak'}
      </div>
    </div>
  );
}

export { formatClock };
