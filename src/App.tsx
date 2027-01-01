import { useCallback, useMemo, useState } from 'react';
import { Crosshair, Plus, Power, Shield } from 'lucide-react';
import {
  calculateLensPhysics,
  FRAGMENTATION_TEMP_C,
  SOLAR_CONSTANT_W_M2,
  VAPORIZATION_TEMP_C,
  type AutoTuneResult,
  type MissionBriefing,
} from './lib/physics';
import {
  formatClock,
  OrbitalCanvas,
  type LiveSimStats,
} from './components/OrbitalCanvas';
import { MissionDirectorPanel } from './components/MissionDirectorPanel';

const INITIAL_STATS: LiveSimStats = {
  activeDebrisCount: 7,
  vaporizedCount: 0,
  fragmentedCount: 0,
  nearMissAlerts: 0,
  highestRiskSatellite: null,
  closestDebrisKm: null,
  lockedTargetId: null,
  elapsedSeconds: 0,
};

export default function App() {
  const [diameterM, setDiameterM] = useState(96);
  const [focusPercent, setFocusPercent] = useState(74);
  const [lensActive, setLensActive] = useState(false);
  const [waveTrigger, setWaveTrigger] = useState(0);
  const [resetTrigger, setResetTrigger] = useState(0);

  const [stats, setStats] = useState<LiveSimStats>(INITIAL_STATS);
  const [briefing, setBriefing] = useState<MissionBriefing | null>(null);
  const [autoTuneResult, setAutoTuneResult] = useState<AutoTuneResult | null>(
    null
  );
  const [loadingBriefing, setLoadingBriefing] = useState(false);
  const [loadingAutoTune, setLoadingAutoTune] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);

  const physics = useMemo(
    () => calculateLensPhysics(diameterM, focusPercent, lensActive),
    [diameterM, focusPercent, lensActive]
  );

  const handleStatsUpdate = useCallback((next: LiveSimStats) => {
    setStats(next);
  }, []);

  const buildTelemetryPayload = () => ({
    lensActive,
    diameterM,
    focusPercent,
    focusedPowerMW: physics.focusedPowerMW,
    targetTempC: physics.targetTempC,
    activeDebrisCount: stats.activeDebrisCount,
    vaporizedCount: stats.vaporizedCount,
    fragmentedCount: stats.fragmentedCount,
    nearMissAlerts: stats.nearMissAlerts,
    highestRiskSatellite: stats.highestRiskSatellite,
    closestDebrisKm: stats.closestDebrisKm,
  });

  const handleAskMissionDirector = async () => {
    setLoadingBriefing(true);
    setAiError(null);
    try {
      const response = await fetch('/api/gemini/mission-briefing', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(buildTelemetryPayload()),
      });
      const data = await response.json();
      if (!response.ok) {
        throw new Error(
          data?.error || 'Unable to reach Gemini AI Mission Director.'
        );
      }
      setBriefing(data as MissionBriefing);
    } catch (err) {
      setAiError(
        err instanceof Error
          ? err.message
          : 'Unexpected error requesting mission briefing.'
      );
    } finally {
      setLoadingBriefing(false);
    }
  };

  const handleAutoTune = async () => {
    setLoadingAutoTune(true);
    setAiError(null);
    try {
      const response = await fetch('/api/gemini/auto-tune', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(buildTelemetryPayload()),
      });
      const data = await response.json();
      if (!response.ok) {
        throw new Error(data?.error || 'Unable to run AI Auto-Tune.');
      }
      const tuned = data as AutoTuneResult;
      setDiameterM(tuned.diameterM);
      setFocusPercent(tuned.focusPercent);
      setAutoTuneResult(tuned);
    } catch (err) {
      setAiError(
        err instanceof Error
          ? err.message
          : 'Unexpected error optimizing lens parameters.'
      );
    } finally {
      setLoadingAutoTune(false);
    }
  };

  const handleScrollTo = (id: string) => {
    document.getElementById(id)?.scrollIntoView({ behavior: 'smooth' });
  };

  // Thermal envelope bar percentage (scale 0 °C to 3400 °C)
  const tempBarMax = 3400;
  const tempPercent = Math.min(100, Math.max(2, (physics.targetTempC / tempBarMax) * 100));
  const vapStartPct = (VAPORIZATION_TEMP_C / tempBarMax) * 100;
  const fragStartPct = (FRAGMENTATION_TEMP_C / tempBarMax) * 100;

  return (
    <div className="min-h-screen bg-[#07090E] text-slate-100 flex flex-col">
      {/* Clean 3-Zone Top Bar */}
      <header className="sticky top-0 z-30 flex h-14 items-center justify-between gap-8 border-b border-slate-800 bg-[#07090E]/95 px-5 backdrop-blur-sm lg:px-6">
        <a
          href="#top"
          className="text-base font-semibold tracking-tight text-slate-100 whitespace-nowrap shrink-0"
        >
          Pratham: AI Orbital Shield
        </a>

        <nav className="hidden md:flex items-center gap-6 text-xs font-medium text-slate-400">
          <button
            type="button"
            onClick={() => handleScrollTo('orbital-console')}
            className="transition-colors hover:text-slate-100 whitespace-nowrap shrink-0 cursor-pointer"
          >
            Orbital View
          </button>
          <button
            type="button"
            onClick={() => handleScrollTo('ai-briefing')}
            className="transition-colors hover:text-slate-100 whitespace-nowrap shrink-0 cursor-pointer"
          >
            AI Briefing
          </button>
          <button
            type="button"
            onClick={() => handleScrollTo('physics-model')}
            className="transition-colors hover:text-slate-100 whitespace-nowrap shrink-0 cursor-pointer"
          >
            Physics Model
          </button>
        </nav>

        <div className="flex items-center shrink-0">
          <button
            type="button"
            onClick={() => setLensActive((prev) => !prev)}
            className={`inline-flex h-9 items-center gap-2 rounded-md px-4 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 whitespace-nowrap shrink-0 cursor-pointer ${
              lensActive
                ? 'bg-red-500/90 text-white hover:bg-red-500'
                : 'bg-amber-500 text-slate-950 hover:bg-amber-400'
            }`}
          >
            <Power className="h-3.5 w-3.5" />
            <span>{lensActive ? 'Stop Solar Lens' : 'Activate Solar Lens'}</span>
          </button>
        </div>
      </header>

      {/* Main Asymmetric Split Console */}
      <main id="top" className="flex-1">
        <div
          id="orbital-console"
          className="flex flex-col lg:flex-row border-b border-slate-800"
        >
          {/* Left Control & Parameter Column */}
          <aside className="w-full lg:w-[340px] shrink-0 border-b lg:border-b-0 lg:border-r border-slate-800 bg-[#0D111A] p-5 flex flex-col gap-6">
            <div>
              <h1 className="text-lg font-semibold tracking-tight text-slate-100 text-balance">
                Orbital Solar-Thermal Defense Console
              </h1>
              <p className="mt-1.5 text-xs leading-relaxed text-slate-400">
                Lead Innovator Deepak Sharma · Yamuna Nagar, Haryana, India
              </p>
            </div>

            {/* Primary Parameter Sliders */}
            <div className="space-y-5 border-t border-slate-800/90 pt-5">
              <div>
                <div className="mb-2 flex items-baseline justify-between gap-2">
                  <label
                    htmlFor="lens-diameter"
                    className="text-xs font-medium text-slate-200"
                  >
                    Solar Lens Diameter
                  </label>
                  <span className="font-mono text-sm font-semibold text-amber-300 tabular-nums">
                    {diameterM.toFixed(0)}
                    <span className="ml-1 text-[11px] font-normal text-slate-400">
                      m
                    </span>
                  </span>
                </div>
                <input
                  id="lens-diameter"
                  type="range"
                  min={20}
                  max={150}
                  step={1}
                  value={diameterM}
                  onChange={(e) => setDiameterM(Number(e.target.value))}
                  className="orbital-slider"
                />
                <div className="mt-1.5 flex items-center justify-between font-mono text-[10px] text-slate-500 tabular-nums">
                  <span>20 m</span>
                  <span>Area: {physics.apertureAreaM2.toFixed(0)} m²</span>
                  <span>150 m</span>
                </div>
              </div>

              <div>
                <div className="mb-2 flex items-baseline justify-between gap-2">
                  <label
                    htmlFor="concentrator-focus"
                    className="text-xs font-medium text-slate-200"
                  >
                    Concentrator Focus
                  </label>
                  <span className="font-mono text-sm font-semibold text-amber-300 tabular-nums">
                    {focusPercent.toFixed(0)}
                    <span className="ml-0.5 text-[11px] font-normal text-slate-400">
                      %
                    </span>
                  </span>
                </div>
                <input
                  id="concentrator-focus"
                  type="range"
                  min={10}
                  max={100}
                  step={1}
                  value={focusPercent}
                  onChange={(e) => setFocusPercent(Number(e.target.value))}
                  className="orbital-slider"
                />
                <div className="mt-1.5 flex items-center justify-between font-mono text-[10px] text-slate-500 tabular-nums">
                  <span>10%</span>
                  <span>Flux: {physics.focalFluxMWm2.toFixed(2)} MW/m²</span>
                  <span>100%</span>
                </div>
              </div>
            </div>

            {/* Thermal Envelope Gauge */}
            <div className="border-t border-slate-800/90 pt-5">
              <div className="flex items-baseline justify-between gap-2">
                <span className="text-xs font-medium text-slate-200">
                  Target Thermal Envelope
                </span>
                <span
                  className={`font-mono text-[11px] font-medium ${
                    physics.isOverTemp
                      ? 'text-red-400'
                      : physics.isSafeOptimal
                        ? 'text-emerald-400'
                        : 'text-amber-300'
                  }`}
                >
                  {physics.isOverTemp
                    ? '▲ Fragmentation'
                    : physics.isSafeOptimal
                      ? '● Vaporizing'
                      : '○ Heating'}
                </span>
              </div>

              <div className="relative mt-3 h-2.5 w-full overflow-hidden rounded-full bg-slate-800">
                {/* Safe Vaporization Window highlight */}
                <div
                  className="absolute inset-y-0 bg-emerald-500/25"
                  style={{
                    left: `${vapStartPct}%`,
                    width: `${fragStartPct - vapStartPct}%`,
                  }}
                />
                {/* Fragmentation Danger Zone highlight */}
                <div
                  className="absolute inset-y-0 right-0 bg-red-500/25"
                  style={{ left: `${fragStartPct}%` }}
                />
                {/* Live Temperature Indicator Fill */}
                <div
                  className={`h-full transition-all duration-150 ${
                    physics.isOverTemp
                      ? 'bg-red-500'
                      : physics.isSafeOptimal
                        ? 'bg-amber-400'
                        : 'bg-sky-400'
                  }`}
                  style={{ width: `${tempPercent}%` }}
                />
                {/* 2550 °C Threshold Marker */}
                <div
                  className="absolute inset-y-0 w-px bg-red-300/90"
                  style={{ left: `${fragStartPct}%` }}
                />
              </div>

              <div className="mt-1.5 flex items-center justify-between font-mono text-[10px] text-slate-500 tabular-nums">
                <span>0 °C</span>
                <span>1600 °C</span>
                <span className="text-red-400/90">2550 °C limit</span>
              </div>
            </div>

            {/* Primary Simulation Action Buttons */}
            <div className="space-y-2.5 border-t border-slate-800/90 pt-5">
              <button
                type="button"
                onClick={() => setLensActive((prev) => !prev)}
                className={`inline-flex h-11 w-full items-center justify-center gap-2 rounded-md text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 cursor-pointer ${
                  lensActive
                    ? 'bg-red-500/90 text-white hover:bg-red-500'
                    : 'bg-amber-500 text-slate-950 hover:bg-amber-400'
                }`}
              >
                <Power className="h-4 w-4" />
                <span>
                  {lensActive ? 'Stop Solar Lens' : 'Activate Solar Lens'}
                </span>
              </button>

              <button
                type="button"
                onClick={() => setWaveTrigger((n) => n + 1)}
                className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-md border border-slate-700 bg-[#111827] text-xs font-medium text-slate-100 transition-colors hover:border-slate-500 hover:bg-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 cursor-pointer"
              >
                <Plus className="h-4 w-4 text-slate-300" />
                <span>Add Debris Wave</span>
              </button>
            </div>

            {/* Compact Live Corridor Readout */}
            <div className="mt-auto border-t border-slate-800/90 pt-4 space-y-2 text-xs">
              <div className="flex items-center justify-between">
                <span className="text-slate-400">Mission clock</span>
                <span className="font-mono text-slate-200 tabular-nums">
                  {formatClock(stats.elapsedSeconds)}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-400">Active debris tracked</span>
                <span className="font-mono text-slate-200 tabular-nums">
                  {stats.activeDebrisCount}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-400">Closest pass</span>
                <span className="font-mono text-slate-200 tabular-nums">
                  {stats.closestDebrisKm !== null
                    ? `${stats.closestDebrisKm} km`
                    : 'Clear'}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-400">Priority satellite</span>
                <span
                  className={`font-mono ${
                    stats.highestRiskSatellite
                      ? 'text-red-400'
                      : 'text-emerald-400'
                  }`}
                >
                  {stats.highestRiskSatellite ?? 'Nominal'}
                </span>
              </div>
            </div>
          </aside>

          {/* Right Viewport: Canvas + Live Physics Strip + AI Mission Director */}
          <div className="flex-1 min-w-0 flex flex-col">
            <OrbitalCanvas
              physics={physics}
              lensActive={lensActive}
              waveTrigger={waveTrigger}
              resetTrigger={resetTrigger}
              onStatsUpdate={handleStatsUpdate}
            />

            {/* 5-Metric Live Physics Telemetry Strip */}
            <div className="grid grid-cols-2 border-t border-slate-800 bg-[#0D111A] sm:grid-cols-3 lg:grid-cols-5 divide-y sm:divide-y-0 sm:divide-x divide-slate-800">
              <div className="px-4 py-3.5">
                <div className="text-[11px] font-medium text-slate-400">
                  Focused Solar Power
                </div>
                <div className="mt-1 font-mono text-2xl font-semibold text-amber-300 tabular-nums">
                  {physics.focusedPowerMW.toFixed(2)}
                  <span className="ml-1 text-xs font-normal text-slate-400">
                    MW
                  </span>
                </div>
              </div>

              <div className="px-4 py-3.5">
                <div className="text-[11px] font-medium text-slate-400">
                  Target Focal Temp
                </div>
                <div
                  className={`mt-1 font-mono text-2xl font-semibold tabular-nums ${
                    physics.isOverTemp ? 'text-red-400' : 'text-slate-100'
                  }`}
                >
                  {physics.targetTempC.toFixed(0)}
                  <span className="ml-1 text-xs font-normal text-slate-400">
                    °C
                  </span>
                </div>
              </div>

              <div className="px-4 py-3.5">
                <div className="text-[11px] font-medium text-slate-400">
                  Debris Vaporized
                </div>
                <div className="mt-1 font-mono text-2xl font-semibold text-emerald-400 tabular-nums">
                  {stats.vaporizedCount}
                  <span className="ml-1 text-xs font-normal text-slate-400">
                    obj
                  </span>
                </div>
              </div>

              <div className="px-4 py-3.5">
                <div className="text-[11px] font-medium text-slate-400">
                  Fragmented (&gt; 2550 °C)
                </div>
                <div
                  className={`mt-1 font-mono text-2xl font-semibold tabular-nums ${
                    stats.fragmentedCount > 0
                      ? 'text-red-400'
                      : 'text-slate-200'
                  }`}
                >
                  {stats.fragmentedCount}
                  <span className="ml-1 text-xs font-normal text-slate-400">
                    obj
                  </span>
                </div>
              </div>

              <div className="col-span-2 sm:col-span-1 px-4 py-3.5">
                <div className="text-[11px] font-medium text-slate-400">
                  Near-Miss Alerts
                </div>
                <div
                  className={`mt-1 font-mono text-2xl font-semibold tabular-nums ${
                    stats.nearMissAlerts > 0
                      ? 'text-amber-400'
                      : 'text-slate-200'
                  }`}
                >
                  {stats.nearMissAlerts}
                  <span className="ml-1 text-xs font-normal text-slate-400">
                    evt
                  </span>
                </div>
              </div>
            </div>

            {/* Gemini AI Mission Director Panel */}
            <MissionDirectorPanel
              briefing={briefing}
              autoTuneResult={autoTuneResult}
              loadingBriefing={loadingBriefing}
              loadingAutoTune={loadingAutoTune}
              error={aiError}
              onRequestBriefing={handleAskMissionDirector}
              onRequestAutoTune={handleAutoTune}
            />
          </div>
        </div>

        {/* Scientific Physics Model Section */}
        <section
          id="physics-model"
          className="mx-auto max-w-6xl px-5 py-12 lg:px-8"
        >
          <div className="flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
            <div>
              <h2 className="text-xl font-semibold tracking-tight text-slate-100">
                Real-Time Solar-Thermal Physics Model
              </h2>
              <p className="mt-1.5 max-w-2xl text-sm text-slate-400 leading-relaxed">
                Pratham-1 concentrates unobstructed orbital sunlight to sublimate
                dangerous debris before it crosses humanitarian satellite paths,
                holding focal temperature below the thermal-shock fragmentation limit.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setResetTrigger((n) => n + 1)}
              className="text-xs font-medium text-slate-400 underline underline-offset-4 transition-colors hover:text-amber-300 whitespace-nowrap shrink-0 self-start md:self-auto cursor-pointer"
            >
              Reset orbital scenario
            </button>
          </div>

          <div className="mt-8 grid gap-8 border-t border-slate-800 pt-8 md:grid-cols-3 md:gap-0 md:divide-x md:divide-slate-800">
            <div className="md:pr-8">
              <div className="flex items-center gap-2 text-xs font-semibold text-slate-200">
                <Crosshair className="h-3.5 w-3.5 text-amber-400" />
                <span>Focused Solar Power</span>
              </div>
              <p className="mt-3 font-mono text-sm text-amber-200">
                P = π (D/2)² × {SOLAR_CONSTANT_W_M2} W/m² × (f / 100)
              </p>
              <p className="mt-2.5 text-xs leading-relaxed text-slate-400">
                Uses the AM0 orbital solar constant ({SOLAR_CONSTANT_W_M2} W/m²)
                scaled by circular mirror aperture area and active concentrator
                focus fraction. Live output: {physics.focusedPowerMW.toFixed(2)} MW.
              </p>
            </div>

            <div className="md:px-8">
              <div className="text-xs font-semibold text-slate-200">
                Target Focal Temperature
              </div>
              <p className="mt-3 font-mono text-sm text-sky-200">
                T = (α P / (ε σ A_spot))^(1/4) − 273.15
              </p>
              <p className="mt-2.5 text-xs leading-relaxed text-slate-400">
                Stefan-Boltzmann radiative equilibrium over an effective 3.2 m²
                beam spot (α = 0.85, ε = 0.82). Above 2550 °C, rapid thermal
                expansion fractures debris into smaller high-speed fragments.
              </p>
            </div>

            <div className="md:pl-8">
              <div className="flex items-center gap-2 text-xs font-semibold text-slate-200">
                <Shield className="h-3.5 w-3.5 text-emerald-400" />
                <span>Protected Assets</span>
              </div>
              <ul className="mt-3 space-y-1.5 text-xs text-slate-300">
                <li>INSAT-Weather · Meteorological earth observation</li>
                <li>NavIC-GPS · Regional precision positioning</li>
                <li>Global-Comms · Humanitarian emergency relay</li>
              </ul>
              <p className="mt-2.5 text-xs leading-relaxed text-slate-400">
                AI Auto-Tune targets the 2200–2490 °C sweet spot for rapid
                clean vaporization without creating secondary Kessler debris.
              </p>
            </div>
          </div>
        </section>
      </main>

      {/* Quiet Footer */}
      <footer className="border-t border-slate-800/80 bg-[#07090E] px-5 py-5 lg:px-6">
        <div className="flex flex-col gap-2 text-xs text-slate-500 sm:flex-row sm:items-center sm:justify-between">
          <span>
            Pratham: AI Orbital Shield · Created by Lead Innovator Deepak Sharma
          </span>
          <span>Yamuna Nagar, Haryana, India</span>
        </div>
      </footer>
    </div>
  );
}
