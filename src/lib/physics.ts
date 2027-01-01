export const SOLAR_CONSTANT_W_M2 = 1361; // AM0 solar irradiance at 1 AU (W/m^2)
export const STEFAN_BOLTZMANN = 5.670374419e-8; // W / (m^2 * K^4)
export const FRAGMENTATION_TEMP_C = 2550; // Critical thermal shock threshold (°C)
export const VAPORIZATION_TEMP_C = 1600; // Effective orbital debris vaporization threshold (°C)
export const ABLATION_TEMP_C = 950; // Surface heating & gentle ablation threshold (°C)

// Effective target optical properties & orbital focal spot geometry
export const TARGET_ABSORPTIVITY = 0.85;
export const TARGET_EMISSIVITY = 0.82;
export const FOCAL_SPOT_AREA_M2 = 3.2; // ~2.0 m effective beam spot accounting for orbital jitter

export type ThermalRegime =
  | 'standby'
  | 'sub_ablation'
  | 'ablation'
  | 'vaporization'
  | 'fragmentation';

export interface SolarLensPhysics {
  diameterM: number;
  focusPercent: number;
  apertureAreaM2: number;
  focusedPowerWatts: number;
  focusedPowerMW: number;
  focalFluxMWm2: number;
  targetTempK: number;
  targetTempC: number;
  regime: ThermalRegime;
  regimeLabel: string;
  isSafeOptimal: boolean;
  isOverTemp: boolean;
}

export function calculateLensPhysics(
  diameterM: number,
  focusPercent: number,
  lensActive: boolean
): SolarLensPhysics {
  const clampedDiameter = Math.min(150, Math.max(20, diameterM));
  const clampedFocus = Math.min(100, Math.max(10, focusPercent));

  const radiusM = clampedDiameter / 2;
  const apertureAreaM2 = Math.PI * radiusM * radiusM;
  const focusedPowerWatts =
    apertureAreaM2 * SOLAR_CONSTANT_W_M2 * (clampedFocus / 100);
  const focusedPowerMW = focusedPowerWatts / 1_000_000;
  const focalFluxMWm2 = focusedPowerMW / FOCAL_SPOT_AREA_M2;

  // Stefan-Boltzmann radiative equilibrium temperature at the focal spot
  const radiativeTerm =
    (TARGET_ABSORPTIVITY * focusedPowerWatts) /
    (TARGET_EMISSIVITY * STEFAN_BOLTZMANN * FOCAL_SPOT_AREA_M2);
  const targetTempK = Math.pow(Math.max(radiativeTerm, 0), 0.25);
  const targetTempC = Math.max(0, targetTempK - 273.15);

  let regime: ThermalRegime = 'standby';
  let regimeLabel = 'Standby';

  if (targetTempC > FRAGMENTATION_TEMP_C) {
    regime = 'fragmentation';
    regimeLabel = 'Fragmentation risk';
  } else if (targetTempC >= VAPORIZATION_TEMP_C) {
    regime = 'vaporization';
    regimeLabel = lensActive ? 'Safe vaporization' : 'Vaporization ready';
  } else if (targetTempC >= ABLATION_TEMP_C) {
    regime = 'ablation';
    regimeLabel = lensActive ? 'Slow ablation' : 'Ablation ready';
  } else {
    regime = 'sub_ablation';
    regimeLabel = 'Low thermal flux';
  }

  return {
    diameterM: clampedDiameter,
    focusPercent: clampedFocus,
    apertureAreaM2,
    focusedPowerWatts,
    focusedPowerMW,
    focalFluxMWm2,
    targetTempK,
    targetTempC,
    regime,
    regimeLabel,
    isSafeOptimal:
      targetTempC >= VAPORIZATION_TEMP_C && targetTempC <= FRAGMENTATION_TEMP_C,
    isOverTemp: targetTempC > FRAGMENTATION_TEMP_C,
  };
}

export interface MissionTelemetry {
  lensActive: boolean;
  diameterM: number;
  focusPercent: number;
  focusedPowerMW: number;
  targetTempC: number;
  activeDebrisCount: number;
  vaporizedCount: number;
  fragmentedCount: number;
  nearMissAlerts: number;
  highestRiskSatellite: string | null;
  closestDebrisKm: number | null;
}

export interface MissionBriefing {
  threatLevel: 'Low' | 'Elevated' | 'Critical';
  summaryLine: string;
  satelliteProtection: string;
  thermalOptimization: string;
  tacticalNextSteps: string;
  modelUsed: string;
  generatedAt: string;
}

export interface AutoTuneResult {
  diameterM: number;
  focusPercent: number;
  estimatedPowerMW: number;
  estimatedTempC: number;
  rationale: string;
  modelUsed: string;
  generatedAt: string;
}
