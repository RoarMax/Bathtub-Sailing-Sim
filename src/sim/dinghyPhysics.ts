/**
 * @file dinghyPhysics.ts
 * @author Ruaidhrí Maxwell
 *
 * Open-water maritime physics engine for Bathtub Sailing Sim (2.31m × 1.13m pram-bow junior racing dinghy):
 * - Blunt pram-bow transom wave-slamming deceleration & spray trigger in coastal chop
 * - Downwind wave-riding & pitchpoling prevention via aft helm weight shift
 * - Three internal air-filled buoyancy bags + cockpit swamped-water mass + tethered scoop bailers
 * - Vertical non-pivoting daggerboard foil (leeway lift + CLR shift) & rudder flow stall
 * - Dynamic CE vs CLR weather/lee helm balanced by heel angle, sprit halyard, cunningham, vang, and outhaul
 * - RRS Rule 26 5-4-1-0 starting sequence & Start/Finish line gate
 */

import {
  BoatState,
  ControlInputs,
  CourseLeg,
  CourseMark,
  CourseMode,
  DINGHY_RIG_SPECS,
  PointOfSail,
  RecommendedTrim,
  Rule26SignalEvent,
  SailorSetup,
} from './dinghyTypes';
import { sampleWaveSlope } from './waveField';
import { CollisionCheckResult, resolveDinghyCollisions } from './worldObstacles';

export const HULL_MASS_KG = 35; // 2.31m x 1.13m hard-chine pram hull + sprit spars
export const BASELINE_TOTAL_MASS_KG = 75; // 35kg hull + 40kg junior sailor
export const KNOTS_PER_MS = 1.943844;
export const MS_PER_KNOT = 1 / KNOTS_PER_MS;
export const AIR_DENSITY = 1.225;
export const GRAVITY = 9.81;

/**
 * Start & Finish Line coordinates (East-West line at z = 98m, perpendicular to North wind):
 * Port Pin Buoy (-42, 98), Pin-End RIB (-50, 99), Starboard Committee Vessel bow (38, 98).
 */
export const START_FINISH_LINE = {
  z: 98,
  pinX: -42,
  pinZ: 98,
  pinRibX: -50,
  pinRibZ: 99,
  committeeX: 38,
  committeeZ: 98,
  midX: -2,
} as const;

/**
 * Junior regatta triangle buoys + Start/Finish line center target (wind from North, -Z):
 * Scaled smoothly for a 2.31m pram-bow dinghy.
 */
export const COURSE_MARKS: CourseMark[] = [
  { id: 'windward', name: 'Mark 1 · Windward', x: -10, z: -85, colorHex: '#f97316', radius: 13 },
  { id: 'wing', name: 'Mark 2 · Wing Gybe', x: 96, z: -12, colorHex: '#eab308', radius: 13 },
  { id: 'leeward', name: 'Mark 3 · Leeward', x: -5, z: 72, colorHex: '#f97316', radius: 14 },
  { id: 'finish', name: 'Finish Line', x: START_FINISH_LINE.midX, z: START_FINISH_LINE.z, colorHex: '#38bdf8', radius: 42 },
];

/** Classic 5-leg Olympic Triangle (Triangle + Windward-Leeward): 1 -> 2 -> 3 -> 1 -> Finish Line */
export const OLYMPIC_TRIANGLE_LEGS: CourseLeg[] = [
  { markIndex: 0, label: 'Leg 1/5 · Windward Beat' },
  { markIndex: 1, label: 'Leg 2/5 · Wing Reach' },
  { markIndex: 2, label: 'Leg 3/5 · Broad Reach' },
  { markIndex: 0, label: 'Leg 4/5 · Final Beat' },
  { markIndex: 3, label: 'Leg 5/5 · Run to Finish' },
];

/** Endless 3-mark Practice loop */
export const PRACTICE_LEGS: CourseLeg[] = [
  { markIndex: 0, label: 'Practice · Windward Mark' },
  { markIndex: 1, label: 'Practice · Wing Mark' },
  { markIndex: 2, label: 'Practice · Leeward Mark' },
];

export function getCourseLegs(mode: CourseMode): CourseLeg[] {
  return mode === 'practice' ? PRACTICE_LEGS : OLYMPIC_TRIANGLE_LEGS;
}

export function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

export function normalizeAngleRad(a: number): number {
  let r = (a + Math.PI) % (Math.PI * 2);
  if (r < 0) r += Math.PI * 2;
  return r - Math.PI;
}

export function normalizeDeg360(d: number): number {
  return ((d % 360) + 360) % 360;
}

export function createEmptyInputs(): ControlInputs {
  return {
    steerLeft: false,
    steerRight: false,
    sheetIn: false,
    sheetEase: false,
    vangTighten: false,
    vangEase: false,
    spritTighten: false,
    spritEase: false,
    outhaulTighten: false,
    outhaulEase: false,
    cunninghamTighten: false,
    cunninghamEase: false,
    boardDown: false,
    boardUp: false,
    bodyForward: false,
    bodyAft: false,
    bodyPort: false,
    bodyStarboard: false,
    bailWater: false,
  };
}

/**
 * Junior helmsman maximum outboard hiking lever (115 cm – 155 cm height over 1.13 m pram beam).
 */
export function computeMaxHikingLeverM(heightCm: number): number {
  const heightM = clamp(heightCm, 115, 160) / 100;
  return 0.44 + 0.44 * (heightM / 1.4);
}

/**
 * Maximum righting moment (N·m) achievable by the helmsman hiking with feet hooked under central straps.
 */
export function computeMaxSailorRightingMomentNm(weightKg: number, heightCm: number): number {
  return weightKg * GRAVITY * computeMaxHikingLeverM(heightCm);
}

/**
 * Computes spatial + temporal true wind (direction in deg "from", speed in m/s) at world position (x, z, t).
 */
export function sampleTrueWind(
  setup: SailorSetup,
  x: number,
  z: number,
  timeSec: number,
  enableDynamicWind = true,
): { windDirRad: number; windDirDeg: number; windSpeedMs: number; windKnots: number; puffFactor: number } {
  const baseDirRad = (setup.baseWindDirDeg * Math.PI) / 180;
  if (!enableDynamicWind) {
    const speedMs = setup.baseWindKnots * MS_PER_KNOT;
    return {
      windDirRad: baseDirRad,
      windDirDeg: normalizeDeg360(setup.baseWindDirDeg),
      windSpeedMs: speedMs,
      windKnots: setup.baseWindKnots,
      puffFactor: 0,
    };
  }

  const gustTravel = z * 0.011 - timeSec * 0.28;
  const crossWave = x * 0.014 + timeSec * 0.06;

  const shiftDeg =
    Math.sin(timeSec * 0.115 + x * 0.0045) * 7.2 +
    Math.cos(timeSec * 0.052 - z * 0.0035) * 4.0;

  const puffSignal =
    Math.sin(gustTravel) * 0.55 +
    Math.cos(gustTravel * 0.53 + crossWave) * 0.45;
  const puffMultiplier = 1 + puffSignal * 0.18;

  const windKnots = clamp(setup.baseWindKnots * puffMultiplier, 3.5, 32);
  const windDirDeg = normalizeDeg360(setup.baseWindDirDeg + shiftDeg);
  return {
    windDirRad: (windDirDeg * Math.PI) / 180,
    windDirDeg,
    windSpeedMs: windKnots * MS_PER_KNOT,
    windKnots,
    puffFactor: puffSignal,
  };
}

export function classifyPointOfSail(absTwaDeg: number): PointOfSail {
  if (absTwaDeg < 36) return 'In Irons';
  if (absTwaDeg < 58) return 'Close-Hauled';
  if (absTwaDeg < 82) return 'Close Reach';
  if (absTwaDeg < 115) return 'Beam Reach';
  if (absTwaDeg < 152) return 'Broad Reach';
  return 'Running';
}

/**
 * Computes recommended sprit-rig trim targets (0..1) for Vang, Sprit Halyard, Outhaul, and Cunningham.
 */
export function computeRecommendedRigTrim(
  absTwaDeg: number,
  windKnots: number,
  setup: SailorSetup,
): RecommendedTrim {
  const maxRm = computeMaxSailorRightingMomentNm(setup.weightKg, setup.heightCm);
  const baselineRm = 40 * GRAVITY * computeMaxHikingLeverM(140);
  const depowerBias = clamp((baselineRm / Math.max(150, maxRm) - 1) * 0.25, -0.14, 0.24);

  const windNorm = clamp((windKnots - 5.5) / 14 + depowerBias, 0, 1.15);
  const upwindWeight = 1 - clamp((absTwaDeg - 58) / 77, 0, 1);
  const runWeight = clamp((absTwaDeg - 115) / 40, 0, 1);
  const chopOuthaulEase = clamp((setup.waveHeightM - 0.4) * 0.12, 0, 0.16);

  // Kicking strap (boom vang) holds leech twist down upwind and prevents boom lift downwind
  const upwindVang = clamp(0.22 + windNorm * 0.72, 0.15, 0.96);
  const downwindVang = clamp(0.50 - Math.max(0, windKnots - 13) * 0.02 - runWeight * 0.10, 0.22, 0.56);
  const vang = clamp(downwindVang + (upwindVang - downwindVang) * upwindWeight, 0.14, 0.96);

  // Sprit halyard sets upper peak tension & removes diagonal wrinkles; eased slightly offwind in light air
  const upwindSprit = clamp(0.54 + windNorm * 0.36, 0.42, 0.94);
  const downwindSprit = clamp(0.40 + windNorm * 0.22 - runWeight * 0.08, 0.30, 0.72);
  const sprit = clamp(downwindSprit + (upwindSprit - downwindSprit) * upwindWeight, 0.28, 0.94);

  // Outhaul flattens foot in heavy air, eases for grunt through blunt-bow chop
  const upwindOuthaul = clamp(0.26 + windNorm * 0.72 - chopOuthaulEase, 0.20, 0.95);
  const downwindOuthaul = clamp(0.24 - runWeight * 0.10, 0.12, 0.35);
  const outhaul = clamp(downwindOuthaul + (upwindOuthaul - downwindOuthaul) * upwindWeight, 0.12, 0.95);

  // Cunningham clears luff wrinkles and pulls draft forward in breeze
  const upwindCunn = clamp((windNorm - 0.18) * 1.0, 0.06, 0.92);
  const cunningham = clamp(0.06 + (upwindCunn - 0.06) * upwindWeight, 0.05, 0.92);

  return { vang, sprit, outhaul, cunningham };
}

export function createInitialBoatState(
  setup: SailorSetup,
  spawnOverride?: { x: number; z: number; headingRad?: number },
): BoatState {
  const legs = getCourseLegs(setup.courseMode);
  const firstLeg = legs[0];
  const mark0 = COURSE_MARKS[firstLeg.markIndex];
  const isRaceMode = setup.courseMode === 'olympic' || setup.courseMode === 'fleet';

  // Spawn leeward of start line (z = 98) during 5-minute Rule 26 sequence
  const spawnX = spawnOverride?.x ?? (isRaceMode ? 14 : 16);
  const spawnZ = spawnOverride?.z ?? (isRaceMode ? 112 : 52);
  const heading = spawnOverride?.headingRad ?? (314 * Math.PI) / 180;
  const initialSpeedMs = clamp(setup.baseWindKnots * 0.18, 1.5, 3.1);
  const vx = Math.sin(heading) * initialSpeedMs;
  const vz = -Math.cos(heading) * initialSpeedMs;

  const dx = mark0.x - spawnX;
  const dz = mark0.z - spawnZ;

  return {
    x: spawnX,
    z: spawnZ,
    vx,
    vz,
    heading,
    yawRate: 0,
    rudderAngle: 0,
    heelAngle: -0.05,
    heelVel: 0,
    pitchAngle: 0.01,
    pitchVel: 0,
    boomAngle: -0.34,
    sailCamber: 0.12,
    sailDraftPos: 0.41,
    sailTwist: 0.15,
    spritCrease: 0.08,
    mastBend: 0.16,
    luffing: 0,
    swampedWaterKg: 0,
    isBailing: false,
    bowSlamG: 0,
    crouchFactor: 0,
    controls: {
      mainsheet: 0.78,
      vang: 0.48,
      sprit: 0.66,
      cunningham: 0.24,
      outhaul: 0.54,
      centreboard: 0.96,
    },
    autoTrim: {
      vang: false,
      sprit: false,
      outhaul: false,
      cunningham: false,
    },
    recommendedTrim: computeRecommendedRigTrim(46, setup.baseWindKnots, setup),
    body: {
      lateral: 0.52,
      foreAft: 0.14,
    },
    speedKnots: initialSpeedMs * KNOTS_PER_MS,
    forwardSpeedMs: initialSpeedMs,
    leewayDeg: 2.8,
    vmgKnots: initialSpeedMs * Math.cos((46 * Math.PI) / 180) * KNOTS_PER_MS,
    trueWindKnots: setup.baseWindKnots,
    trueWindDirDeg: setup.baseWindDirDeg,
    twaDeg: 46,
    awaDeg: 34,
    awsKnots: setup.baseWindKnots * 1.18,
    pointOfSail: 'Close-Hauled',
    sailEfficiency: 0.88,
    weatherHelm: 0.05,
    rightingMomentNm: 240,
    heelingMomentNm: 215,
    isPlaning: false,
    isSurfingWave: false,
    isCapsized: false,
    capsizeDurationSec: 0,
    telltaleWindward: 0.95,
    telltaleLeeward: 0.95,
    activeLegIndex: 0,
    totalLegs: legs.length,
    activeLegLabel: firstLeg.label,
    activeMarkIndex: firstLeg.markIndex,
    marksRounded: 0,
    lapsCompleted: 0,
    racePhase: isRaceMode ? 'prestart' : 'racing',
    startCountdownSec: isRaceMode ? 300 : 0,
    raceElapsedSec: 0,
    isOcs: false,
    classFlagUp: isRaceMode,
    prepFlagUp: false,
    finishFlagUp: false,
    lastRule26SignalId: null,
    lastRule26Label: isRaceMode ? '5:00 Warning · Class Flag UP' : null,
    startLineDistM: spawnZ - START_FINISH_LINE.z,
    raceFinished: false,
    raceFinishTimeSec: null,
    raceRank: 1,
    totalRacers: setup.courseMode === 'fleet' ? 6 : 1,
    sessionTimeSec: 0,
    topSpeedKnots: initialSpeedMs * KNOTS_PER_MS,
    distanceToMarkM: Math.hypot(dx, dz),
    bearingToMarkDeg: normalizeDeg360((Math.atan2(dx, -dz) * 180) / Math.PI),
    lastTackSide: 1,
    rollTackPulse: 0,
    prevBoomSide: -1,
    sheetTugTimerSec: 0,
  };
}

export interface StepPhysicsResult extends CollisionCheckResult {
  hitGybeSnag: boolean;
  rule26Signal: Rule26SignalEvent | null;
  crossedFinish: boolean;
}

function isBoatOnCourseSide(state: BoatState): boolean {
  return (
    state.z < START_FINISH_LINE.z &&
    state.x >= START_FINISH_LINE.pinX - 12 &&
    state.x <= START_FINISH_LINE.committeeX + 12
  );
}

/**
 * Jumps or fast-forwards the RRS Rule 26 countdown cleanly to `targetSec` (e.g. 15s or 0s)
 * and synchronizes Committee Boat signal flags & starting gun state.
 */
export function jumpStartCountdown(state: BoatState, targetSec: number): Rule26SignalEvent | null {
  const clamped = clamp(targetSec, 0, 300);
  state.startCountdownSec = clamped;
  state.startLineDistM = state.z - START_FINISH_LINE.z;

  if (clamped > 240) {
    state.racePhase = 'prestart';
    state.classFlagUp = true;
    state.prepFlagUp = false;
    state.lastRule26SignalId = 'warning_5';
    state.lastRule26Label = '5:00 Warning · Class Flag UP';
    return null;
  }
  if (clamped > 60) {
    state.racePhase = 'prestart';
    state.classFlagUp = true;
    state.prepFlagUp = true;
    state.lastRule26SignalId = 'prep_4';
    state.lastRule26Label = '4:00 Prep · P Flag UP';
    return null;
  }
  if (clamped > 0) {
    state.racePhase = 'prestart';
    state.classFlagUp = true;
    state.prepFlagUp = false;
    state.lastRule26SignalId = 'one_min_1';
    state.lastRule26Label = '1:00 One-Min · P Flag DOWN';
    return null;
  }

  state.racePhase = 'racing';
  state.raceElapsedSec = 0;
  state.classFlagUp = false;
  state.prepFlagUp = false;
  if (isBoatOnCourseSide(state)) {
    state.isOcs = true;
    state.lastRule26SignalId = 'ocs_recall';
    state.lastRule26Label = 'OCS · Over Early! Dip Below Line';
    return {
      id: 'ocs_recall',
      label: 'OCS · Over Early! Dip Below Line',
      sound: 'recall',
      classFlagUp: false,
      prepFlagUp: false,
      finishFlagUp: state.finishFlagUp,
    };
  }
  state.isOcs = false;
  state.lastRule26SignalId = 'start_0';
  state.lastRule26Label = '0:00 START · Class Flag DOWN';
  return {
    id: 'start_0',
    label: '0:00 START · Class Flag DOWN',
    sound: 'short',
    classFlagUp: false,
    prepFlagUp: false,
    finishFlagUp: state.finishFlagUp,
  };
}

function advanceRule26Sequence(state: BoatState, mode: CourseMode, dt: number): Rule26SignalEvent | null {
  state.startLineDistM = state.z - START_FINISH_LINE.z;

  if (mode === 'practice') {
    state.racePhase = 'racing';
    state.startCountdownSec = 0;
    state.classFlagUp = false;
    state.prepFlagUp = false;
    state.finishFlagUp = false;
    state.isOcs = false;
    state.raceElapsedSec += dt;
    return null;
  }

  if (state.racePhase === 'finished') {
    return null;
  }

  if (state.racePhase === 'prestart') {
    if (state.lastRule26SignalId === null && state.startCountdownSec > 295) {
      state.classFlagUp = true;
      state.prepFlagUp = false;
      state.lastRule26SignalId = 'warning_5';
      state.lastRule26Label = '5:00 Warning · Class Flag UP';
      return {
        id: 'warning_5',
        label: '5:00 Warning · Class Flag UP',
        sound: 'short',
        classFlagUp: true,
        prepFlagUp: false,
        finishFlagUp: false,
      };
    }

    const prevCd = state.startCountdownSec;
    state.startCountdownSec = Math.max(0, prevCd - dt);

    if (prevCd > 240 && state.startCountdownSec <= 240) {
      state.classFlagUp = true;
      state.prepFlagUp = true;
      state.lastRule26SignalId = 'prep_4';
      state.lastRule26Label = '4:00 Prep · P Flag UP';
      return {
        id: 'prep_4',
        label: '4:00 Prep · P Flag UP',
        sound: 'short',
        classFlagUp: true,
        prepFlagUp: true,
        finishFlagUp: false,
      };
    }

    if (prevCd > 60 && state.startCountdownSec <= 60) {
      state.classFlagUp = true;
      state.prepFlagUp = false;
      state.lastRule26SignalId = 'one_min_1';
      state.lastRule26Label = '1:00 One-Min · P Flag DOWN';
      return {
        id: 'one_min_1',
        label: '1:00 One-Min · P Flag DOWN',
        sound: 'long',
        classFlagUp: true,
        prepFlagUp: false,
        finishFlagUp: false,
      };
    }

    if (prevCd > 0 && state.startCountdownSec <= 0) {
      state.racePhase = 'racing';
      state.raceElapsedSec = 0;
      state.classFlagUp = false;
      state.prepFlagUp = false;
      if (isBoatOnCourseSide(state)) {
        state.isOcs = true;
        state.lastRule26SignalId = 'ocs_recall';
        state.lastRule26Label = 'OCS · Over Early! Dip Below Line';
        return {
          id: 'ocs_recall',
          label: 'OCS · Over Early! Dip Below Line',
          sound: 'recall',
          classFlagUp: false,
          prepFlagUp: false,
          finishFlagUp: false,
        };
      }
      state.isOcs = false;
      state.lastRule26SignalId = 'start_0';
      state.lastRule26Label = '0:00 START · Class Flag DOWN';
      return {
        id: 'start_0',
        label: '0:00 START · Class Flag DOWN',
        sound: 'short',
        classFlagUp: false,
        prepFlagUp: false,
        finishFlagUp: false,
      };
    }
    return null;
  }

  state.raceElapsedSec += dt;
  if (state.isOcs && state.z >= START_FINISH_LINE.z + 1.5) {
    state.isOcs = false;
    state.lastRule26Label = 'OCS Cleared · Racing!';
  }
  return null;
}

/** Clears a transom-corner mainsheet snag after a slack gybe */
export function clearGybeSnag(state: BoatState): void {
  state.controls.mainsheet = Math.max(state.controls.mainsheet, 0.38);
  state.sheetTugTimerSec = 1.6;
  state.prevBoomSide = state.boomAngle >= 0 ? 1 : -1;
  state.yawRate = 0;
  state.vx *= 0.65;
  state.vz *= 0.65;
}

/**
 * Right a capsized pram dinghy smoothly.
 * Thanks to the three internal buoyancy bags, the hull floats high even though righting leaves
 * swamped water in the open cockpit that can be cleared with the tethered scoop bailers [G].
 */
export function rightCapsizedBoat(state: BoatState): void {
  state.isCapsized = false;
  state.capsizeDurationSec = 0;
  state.heelAngle = 0;
  state.heelVel = 0;
  state.pitchAngle = 0;
  state.pitchVel = 0;
  state.body.lateral = 0;
  state.body.foreAft = 0;
  state.controls.mainsheet = Math.min(state.controls.mainsheet, 0.35);
  state.swampedWaterKg = clamp(Math.max(state.swampedWaterKg, 48), 0, 95);
  state.vx *= 0.25;
  state.vz *= 0.25;
}

/**
 * Pure physics integration step (dt clamped <= 0.05s) for the 2.31m pram-bow Bathtub dinghy.
 */
export function stepDinghyPhysics(
  state: BoatState,
  setup: SailorSetup,
  inputs: ControlInputs,
  rawDt: number,
  options?: {
    enableDynamicWind?: boolean;
    autoDemoPilot?: boolean;
    performanceScale?: number;
    worldTimeSec?: number;
  },
): StepPhysicsResult {
  const dt = clamp(rawDt, 0.001, 0.05);
  const enableDynamicWind = options?.enableDynamicWind ?? true;
  const autoDemoPilot = options?.autoDemoPilot ?? false;
  const performanceScale = options?.performanceScale ?? 1.0;
  const worldTimeSec = options?.worldTimeSec ?? state.sessionTimeSec;

  state.sessionTimeSec += dt;
  state.sheetTugTimerSec = Math.max(0, state.sheetTugTimerSec - dt);
  const prevZ = state.z;
  const rig = DINGHY_RIG_SPECS[setup.rigClass];
  const rule26Signal = autoDemoPilot ? null : advanceRule26Sequence(state, setup.courseMode, dt);

  // 1. Sample true wind
  const wind = sampleTrueWind(setup, state.x, state.z, state.sessionTimeSec, enableDynamicWind);
  state.trueWindKnots = wind.windKnots;
  state.trueWindDirDeg = wind.windDirDeg;

  const twVelX = -Math.sin(wind.windDirRad) * wind.windSpeedMs;
  const twVelZ = Math.cos(wind.windDirRad) * wind.windSpeedMs;

  // Boat axes in world XZ
  const fwdX = Math.sin(state.heading);
  const fwdZ = -Math.cos(state.heading);
  const rightX = Math.cos(state.heading);
  const rightZ = Math.sin(state.heading);

  // 2. Apply player inputs with line purchase friction/elasticity ratios
  state.isBailing = false;
  if (autoDemoPilot) {
    const targetHeading = (312 * Math.PI) / 180 + Math.sin(state.sessionTimeSec * 0.24) * 0.06;
    const hErr = normalizeAngleRad(targetHeading - state.heading);
    state.rudderAngle += (clamp(hErr * 1.1, -0.32, 0.32) - state.rudderAngle) * Math.min(1, dt * 5);
    state.controls.mainsheet = 0.78;
    state.controls.vang = 0.48;
    state.controls.sprit = 0.68;
    state.controls.cunningham = 0.24;
    state.controls.outhaul = 0.56;
    state.controls.centreboard = 0.96;
    const targetHike = clamp(0.45 + (setup.baseWindKnots - 9) * 0.05, 0.15, 0.95);
    state.body.lateral += (targetHike - state.body.lateral) * Math.min(1, dt * 3.5);
    state.body.foreAft += (0.14 - state.body.foreAft) * Math.min(1, dt * 3.5);
    state.swampedWaterKg = Math.max(0, state.swampedWaterKg - 15 * dt);
  } else if (!state.isCapsized) {
    const maxRudder = 0.68; // ~39° rudder swing (past ~32° induces foil stall)
    const steerInput = (inputs.steerRight ? 1 : 0) - (inputs.steerLeft ? 1 : 0);
    if (steerInput !== 0) {
      state.rudderAngle = clamp(state.rudderAngle + steerInput * 1.75 * dt, -maxRudder, maxRudder);
    } else if (inputs.rudderTarget !== null && inputs.rudderTarget !== undefined) {
      const targetRad = clamp(inputs.rudderTarget, -1, 1) * maxRudder;
      state.rudderAngle += (targetRad - state.rudderAngle) * Math.min(1, dt * 11);
    } else {
      state.rudderAngle += (0 - state.rudderAngle) * Math.min(1, dt * 6.0);
    }

    // 4:1 ratchet mainsheet trim rate vs multi-purchase vang / sprit / cunningham / outhaul
    const sheetRate = 0.64;
    const purchaseRate = 0.52;
    const boardRate = 0.60;

    const prevMainsheet = state.controls.mainsheet;
    if (inputs.sheetIn) state.controls.mainsheet = clamp(state.controls.mainsheet + sheetRate * dt, 0, 1);
    if (inputs.sheetEase) state.controls.mainsheet = clamp(state.controls.mainsheet - sheetRate * dt, 0, 1);
    if (inputs.sheetIn || state.controls.mainsheet - prevMainsheet > 0.002) {
      state.sheetTugTimerSec = 1.45;
    }

    if (inputs.vangTighten) state.controls.vang = clamp(state.controls.vang + purchaseRate * dt, 0, 1);
    if (inputs.vangEase) state.controls.vang = clamp(state.controls.vang - purchaseRate * dt, 0, 1);

    if (inputs.spritTighten) state.controls.sprit = clamp(state.controls.sprit + purchaseRate * dt, 0, 1);
    if (inputs.spritEase) state.controls.sprit = clamp(state.controls.sprit - purchaseRate * dt, 0, 1);

    if (inputs.cunninghamTighten) {
      state.controls.cunningham = clamp(state.controls.cunningham + purchaseRate * dt, 0, 1);
    }
    if (inputs.cunninghamEase) {
      state.controls.cunningham = clamp(state.controls.cunningham - purchaseRate * dt, 0, 1);
    }

    if (inputs.outhaulTighten) state.controls.outhaul = clamp(state.controls.outhaul + purchaseRate * dt, 0, 1);
    if (inputs.outhaulEase) state.controls.outhaul = clamp(state.controls.outhaul - purchaseRate * dt, 0, 1);

    if (inputs.boardDown) state.controls.centreboard = clamp(state.controls.centreboard + boardRate * dt, 0.15, 1);
    if (inputs.boardUp) state.controls.centreboard = clamp(state.controls.centreboard - boardRate * dt, 0.15, 1);

    // Smooth IJKL body weight trim (upwind hike, light-air leeward forward, downwind aft)
    const bodyLatRate = 1.45;
    const bodyForeRate = 1.25;
    const latInput = (inputs.bodyStarboard ? 1 : 0) - (inputs.bodyPort ? 1 : 0);
    const foreInput = (inputs.bodyForward ? 1 : 0) - (inputs.bodyAft ? 1 : 0);

    if (latInput !== 0) {
      state.body.lateral = clamp(state.body.lateral + latInput * bodyLatRate * dt, -1, 1);
    }
    if (foreInput !== 0) {
      state.body.foreAft = clamp(state.body.foreAft + foreInput * bodyForeRate * dt, -1, 1);
    }

    // Handheld tethered scoop bailers [G] clear swamped cockpit water at ~22 kg/s
    if (inputs.bailWater && state.swampedWaterKg > 0.1) {
      state.isBailing = true;
      state.swampedWaterKg = Math.max(0, state.swampedWaterKg - 22 * dt);
    }
  }

  // 3. True & Apparent Wind Angles in boat frame
  const twFromX = -twVelX;
  const twFromZ = -twVelZ;
  const twFwd = twFromX * fwdX + twFromZ * fwdZ;
  const twRight = twFromX * rightX + twFromZ * rightZ;
  const twaRad = Math.atan2(twRight, twFwd);
  const twaDeg = (twaRad * 180) / Math.PI;
  const absTwaDeg = Math.abs(twaDeg);
  state.twaDeg = twaDeg;
  state.pointOfSail = classifyPointOfSail(absTwaDeg);

  // Recommended trim + Auto Trim drive
  const rec = computeRecommendedRigTrim(absTwaDeg, wind.windKnots, setup);
  state.recommendedTrim = rec;
  if (!autoDemoPilot && !state.isCapsized) {
    const autoRate = Math.min(1, dt * 2.8);
    if (state.autoTrim.vang) {
      state.controls.vang += (rec.vang - state.controls.vang) * autoRate;
    }
    if (state.autoTrim.sprit) {
      state.controls.sprit += (rec.sprit - state.controls.sprit) * autoRate;
    }
    if (state.autoTrim.outhaul) {
      state.controls.outhaul += (rec.outhaul - state.controls.outhaul) * autoRate;
    }
    if (state.autoTrim.cunningham) {
      state.controls.cunningham += (rec.cunningham - state.controls.cunningham) * autoRate;
    }
  }

  // Apparent wind
  const awVelX = twVelX - state.vx;
  const awVelZ = twVelZ - state.vz;
  const awSpeedMs = Math.hypot(awVelX, awVelZ);
  const awFromX = -awVelX;
  const awFromZ = -awVelZ;
  const awFwd = awFromX * fwdX + awFromZ * fwdZ;
  const awRight = awFromX * rightX + awFromZ * rightZ;
  const awaRad = Math.atan2(awRight, awFwd);
  const awaDeg = (awaRad * 180) / Math.PI;
  state.awaDeg = awaDeg;
  state.awsKnots = awSpeedMs * KNOTS_PER_MS;

  // Roll-tack boost
  const currentTackSide = awaRad >= 0 ? 1 : -1;
  if (currentTackSide !== state.lastTackSide && absTwaDeg < 88 && state.forwardSpeedMs > 0.8) {
    if (Math.abs(state.heelVel) > 0.20 || Math.abs(state.body.lateral) > 0.25) {
      state.rollTackPulse = 0.55;
    }
    state.lastTackSide = currentTackSide;
  }
  state.rollTackPulse = Math.max(0, state.rollTackPulse - dt * 0.85);

  // 4. Quadrilateral Sprit Sail Shape: Sprit Halyard, Cunningham, Vang, Outhaul & Unstayed Mast Bend
  const { mainsheet, vang, sprit, cunningham, outhaul, centreboard } = state.controls;
  const windLoadFactor = clamp((awSpeedMs - 2.5) / 9.5, 0, 1);
  const mastFlexFactor = 1.15 - rig.mastStiffness * 0.28;
  const mastBend = clamp(
    (vang * 0.42 + cunningham * 0.24 + sprit * 0.16 + windLoadFactor * 0.30) * mastFlexFactor,
    0,
    1,
  );
  state.mastBend = mastBend;

  // Sprit halyard sets upper diagonal camber depth & removes diagonal wrinkles across the quadrilateral sail
  const spritSlack = Math.max(0, 0.56 - sprit);
  const spritOver = Math.max(0, sprit - 0.88);
  state.spritCrease = clamp(spritSlack * 1.7 + spritOver * 1.1, 0, 1);

  const sailCamber = clamp(
    0.168 - outhaul * 0.075 - sprit * 0.025 - mastBend * 0.035 + spritSlack * 0.03,
    0.045,
    0.185,
  );
  state.sailCamber = sailCamber;

  const sailDraftPos = clamp(0.47 - cunningham * 0.15 + windLoadFactor * 0.02, 0.29, 0.51);
  state.sailDraftPos = sailDraftPos;

  const sheetOpen = 1 - mainsheet;
  const sailTwist = clamp(
    0.05 + sheetOpen * (1 - vang * 0.78) * 0.36 + (1 - sprit) * 0.10 + cunningham * 0.05 - vang * 0.06,
    0.04,
    0.46,
  );
  state.sailTwist = sailTwist;

  // 5. Boom Angle Physics (3:1 / 4:1 purchase mainsheet)
  const maxBoomAngleRad = ((86 - mainsheet * 79) * Math.PI) / 180;
  const leewardSign = awaRad >= 0 ? -1 : 1;
  const absAwa = Math.abs(awaRad);
  const unconstrainedBoom = leewardSign * Math.min(absAwa, Math.PI * 0.52);
  const targetBoomAngle = clamp(unconstrainedBoom, -maxBoomAngleRad, maxBoomAngleRad);
  const boomResponse = 5.4 + windLoadFactor * 4.0;
  state.boomAngle += (targetBoomAngle - state.boomAngle) * Math.min(1, dt * boomResponse);

  const newBoomSide = state.boomAngle >= 0 ? 1 : -1;
  const boomFlipped = state.prevBoomSide !== 0 && newBoomSide !== state.prevBoomSide;
  state.prevBoomSide = newBoomSide;

  // Low-boom crouch transition when crossing cockpit center during tacks & gybes
  const targetCrouch =
    boomFlipped || (Math.abs(state.body.lateral) < 0.24 && Math.abs(state.yawRate) > 0.22) ? 1 : 0;
  const crouchRate = targetCrouch > state.crouchFactor ? 14 : 4.2;
  state.crouchFactor += (targetCrouch - state.crouchFactor) * Math.min(1, dt * crouchRate);

  let hitGybeSnag = false;
  if (
    boomFlipped &&
    absTwaDeg > 130 &&
    state.forwardSpeedMs > 1.35 &&
    wind.windKnots >= 8.5 &&
    !autoDemoPilot &&
    !inputs.sheetIn &&
    mainsheet < 0.35 &&
    state.sheetTugTimerSec <= 0
  ) {
    hitGybeSnag = true;
    state.yawRate += newBoomSide * 0.68;
    state.vx *= 0.85;
    state.vz *= 0.85;
  }

  // 6. Capsize early exit (3 internal buoyancy bags keep the hull floating high even when swamped)
  if (state.isCapsized) {
    state.capsizeDurationSec += dt;
    state.swampedWaterKg = clamp(state.swampedWaterKg + 14 * dt, 0, 95);
    state.vx *= Math.exp(-3.2 * dt);
    state.vz *= Math.exp(-3.2 * dt);
    state.x += state.vx * dt;
    state.z += state.vz * dt;
    const capsizeCol = resolveDinghyCollisions(state, worldTimeSec);
    state.yawRate *= Math.exp(-4.0 * dt);
    state.heelAngle += (Math.sign(state.heelAngle || 1) * 1.44 - state.heelAngle) * Math.min(1, dt * 3);
    state.luffing = 0.2;
    state.sailEfficiency = 0;
    state.isPlaning = false;
    state.isSurfingWave = false;
    state.bowSlamG = 0;
    state.forwardSpeedMs = state.vx * fwdX + state.vz * fwdZ;
    state.speedKnots = Math.hypot(state.vx, state.vz) * KNOTS_PER_MS;
    state.vmgKnots = 0;
    const crossedFinish = updateCourseProgress(state, setup.courseMode, prevZ);
    return { ...capsizeCol, hitGybeSnag: false, rule26Signal, crossedFinish };
  }
  state.capsizeDurationSec = 0;

  // 7. Aerodynamic Lift & Drag (3.50 m² quadrilateral sprit sail)
  const effectiveBoomFromAft = leewardSign * state.boomAngle;
  const rawAoA = absAwa - effectiveBoomFromAft;
  const luffing = rawAoA < 0.11 ? clamp((0.11 - rawAoA) / 0.11, 0, 1) : 0;
  state.luffing = luffing;

  state.telltaleWindward = clamp((rawAoA - 0.08) / 0.12, 0, 1);
  state.telltaleLeeward = absAwa < 2.2 ? clamp((0.68 - rawAoA) / 0.22, 0, 1) : 0.68;

  const cosHeel = Math.cos(clamp(state.heelAngle, -1.3, 1.3));
  const projectedArea = rig.sailAreaM2 * Math.pow(Math.max(0.2, cosHeel), 1.3);
  const dynPressure = 0.5 * AIR_DENSITY * awSpeedMs * awSpeedMs * projectedArea;

  const camberBonus = 0.85 + sailCamber * 2.25 - state.spritCrease * 0.10;
  const twistDepower = 1 - sailTwist * 0.34;

  let cl = 0;
  let cd = 0.07;
  if (rawAoA > 0.02) {
    if (rawAoA < 0.62) {
      const normA = rawAoA / 0.38;
      cl = 1.54 * Math.sin(clamp(normA, 0, 1.45) * (Math.PI / 2)) * camberBonus * twistDepower;
      cd = 0.075 + 0.30 * rawAoA * rawAoA + sailCamber * 0.35;
    } else {
      const stallT = clamp((rawAoA - 0.62) / 1.0, 0, 1);
      cl = (1.16 * (1 - stallT) + 0.20 * Math.sin(rawAoA * 2)) * camberBonus * twistDepower;
      cd = 0.28 + 1.18 * Math.sin(clamp(rawAoA, 0, Math.PI * 0.52)) * (0.88 + sailCamber * 1.4);
    }
  } else {
    cl = -0.10;
    cd = 0.12 + luffing * 0.16;
  }

  const idealCl = absAwa < 0.5 ? 0 : absAwa < 2.1 ? 1.42 : 1.12;
  state.sailEfficiency =
    absAwa < 0.5
      ? 0
      : absAwa < 2.1
        ? clamp((cl / Math.max(0.5, idealCl)) * (1 - luffing * 0.7), 0, 1)
        : clamp((cd / 1.2) * (1 - Math.abs(rawAoA - 1.35) * 0.42), 0, 1);

  const flowFwd = -Math.cos(awaRad);
  const flowRight = -Math.sin(awaRad);
  const liftFwd = Math.sin(absAwa);
  const liftRight = -Math.cos(absAwa) * (awaRad >= 0 ? 1 : -1);

  const liftForce = dynPressure * cl;
  const dragForce = dynPressure * cd;

  let aeroFwdForce = (liftForce * liftFwd + dragForce * flowFwd) * performanceScale;
  const aeroSideForce = liftForce * liftRight + dragForce * flowRight;

  if (state.rollTackPulse > 0) {
    aeroFwdForce += state.rollTackPulse * 56;
  }

  // 8. Blunt Pram Bow Wave-Slamming, Cockpit Swamping & Downwind Wave-Riding
  const waveSlope = sampleWaveSlope(state.x, state.z, state.sessionTimeSec, setup.waveHeightM);
  const slopeFwd = waveSlope.dhdx * fwdX + waveSlope.dhdz * fwdZ;
  const slopeRight = waveSlope.dhdx * rightX + waveSlope.dhdz * rightZ;

  const swampedRatio = clamp(state.swampedWaterKg / 95, 0, 1);
  const totalMassKg = HULL_MASS_KG + setup.weightKg + state.swampedWaterKg;
  const fwdSpeed = state.vx * fwdX + state.vz * fwdZ;
  const sideSpeed = state.vx * rightX + state.vz * rightZ;
  state.forwardSpeedMs = fwdSpeed;

  const waveSurfForce = -slopeFwd * totalMassKg * GRAVITY * 0.56;

  // Blunt angled pram bow transom generates pronounced slamming deceleration & spray in short chop
  const bowTrimPenalty = 1 + clamp(state.body.foreAft, -0.45, 0.75) * 0.42;
  const upwindSlamDrag =
    slopeFwd > 0.032 && fwdSpeed > 0.9
      ? slopeFwd *
        fwdSpeed *
        fwdSpeed *
        (11 + setup.waveHeightM * 12) *
        bowTrimPenalty *
        (1 - clamp(sailCamber * 1.8, 0, 0.25))
      : 0;

  const rawSlam =
    slopeFwd > 0.045 && fwdSpeed > 1.4
      ? clamp(((slopeFwd - 0.045) * fwdSpeed * (1 + setup.waveHeightM)) / 0.35, 0, 1)
      : 0;
  state.bowSlamG += (rawSlam - state.bowSlamG) * Math.min(1, dt * 10);

  // Heavy bow slamming in steep chop splashes water into the open cockpit
  if (!autoDemoPilot && setup.waveHeightM >= 0.45 && rawSlam > 0.35 && !state.isBailing) {
    state.swampedWaterKg = clamp(state.swampedWaterKg + (rawSlam - 0.35) * 6.5 * dt, 0, 95);
  }

  // Downwind nosediving (pitchpoling) drag if weight sits forward in following swells
  const noseDiveDrag =
    slopeFwd < -0.045 && fwdSpeed > 2.4 && state.body.foreAft > 0.2
      ? Math.abs(slopeFwd) * fwdSpeed * fwdSpeed * state.body.foreAft * 18
      : 0;

  state.isSurfingWave =
    setup.waveHeightM >= 0.35 &&
    slopeFwd < -0.04 &&
    fwdSpeed > 2.6 &&
    state.body.foreAft <= 0.25;

  // 9. Hydrodynamics (Hard-Chine Flat-Bottom Pram Hull Drag, Planing, Vertical Daggerboard)
  const displacementRatio = totalMassKg / BASELINE_TOTAL_MASS_KG;
  const speedRatio = clamp(fwdSpeed / 3.8, 0, 1.5);
  // Light air -> forward near mast thwart (lift square transom clear); wind/waves -> aft over transom
  const optimalForeAft = 0.42 - speedRatio * 0.92 - clamp(setup.waveHeightM * 0.14, 0, 0.25);
  const trimMismatch = Math.abs(state.body.foreAft - optimalForeAft);
  const pitchDragMultiplier = 1 + trimMismatch * 0.16;

  const planingScore =
    clamp((fwdSpeed - 2.6) / 1.1, 0, 1) *
    clamp((0.32 - state.body.foreAft) / 0.80, 0.25, 1) *
    clamp(1 - Math.abs(state.heelAngle) * 1.25, 0.35, 1) *
    (1 - swampedRatio * 0.65);
  state.isPlaning = (planingScore > 0.4 && fwdSpeed > 2.95) || (state.isSurfingWave && fwdSpeed > 3.15);

  const absFwd = Math.abs(fwdSpeed);
  const waveHump =
    absFwd > 1.7
      ? Math.exp(-Math.pow((absFwd - 3.15) / 0.85, 2)) * 12 * displacementRatio * (1 - planingScore * 0.65)
      : 0;

  const boardDragCoeff = 1.25 + centreboard * 2.1;
  const heelDragMultiplier = 1 + Math.pow(Math.abs(state.heelAngle), 2) * 0.78;
  const rudderStallOver = Math.max(0, Math.abs(state.rudderAngle) - 0.56);
  const rudderDragCoeff = Math.abs(state.rudderAngle) * Math.abs(state.rudderAngle) * 4.2 + rudderStallOver * 6.5;
  const reverseTransomPenalty = fwdSpeed < 0 ? 5.6 : 1.0;

  const baseDragCoeff =
    (9.4 * Math.pow(displacementRatio, 0.68) + boardDragCoeff + rudderDragCoeff) *
    pitchDragMultiplier *
    heelDragMultiplier *
    reverseTransomPenalty *
    (1 + swampedRatio * 0.42) *
    (1 - planingScore * 0.30);

  const hydroFwdDrag = Math.sign(fwdSpeed) * (baseDragCoeff * absFwd * absFwd + waveHump + 2.4 * absFwd);

  const boardLateralFactor = 0.20 + Math.pow(centreboard, 1.35) * 0.96;
  const hydroSideForce =
    -sideSpeed * (40 + absFwd * 150 * boardLateralFactor) -
    Math.sign(sideSpeed) * sideSpeed * sideSpeed * 115 * boardLateralFactor;

  const netFwdForce = aeroFwdForce + waveSurfForce - hydroFwdDrag - upwindSlamDrag - noseDiveDrag;
  const netSideForce = aeroSideForce + hydroSideForce;

  const newFwdSpeed = clamp(fwdSpeed + (netFwdForce / totalMassKg) * dt, -0.45, 9.5);
  const newSideSpeed = sideSpeed + (netSideForce / totalMassKg) * dt;

  state.vx = newFwdSpeed * fwdX + newSideSpeed * rightX;
  state.vz = newFwdSpeed * fwdZ + newSideSpeed * rightZ;
  state.x += state.vx * dt;
  state.z += state.vz * dt;

  // Keep boat inside coastal regatta bay (650m radius)
  const distFromCenter = Math.hypot(state.x, state.z);
  if (distFromCenter > 620) {
    const pushBack = (distFromCenter - 620) / distFromCenter;
    state.x -= state.x * pushBack * 0.2;
    state.z -= state.z * pushBack * 0.2;
  }

  // Solid collision detection against rocks, islands, seawall, Committee Boat, Pin RIB & Safety RIB
  const collisionResult = resolveDinghyCollisions(state, worldTimeSec);

  // 10. Heeling Moment vs Righting Moment (Flat-bottom chine + 3 internal air-filled buoyancy bags)
  const effectiveCeHeight = rig.ceHeightM * (1 - cunningham * 0.10 - sailTwist * 0.16);
  const heelingMomentNm = aeroSideForce * effectiveCeHeight * Math.max(0.25, cosHeel);

  const maxLeverM = computeMaxHikingLeverM(setup.heightCm);
  const sailorLeverM = state.body.lateral * maxLeverM;
  const sailorTorqueNm = setup.weightKg * GRAVITY * sailorLeverM * Math.cos(state.heelAngle * 0.65);

  const absHeel = Math.abs(state.heelAngle);
  // Open-cockpit gunwale starts shipping water when heeled past ~40° (0.70 rad)
  if (!autoDemoPilot && absHeel > 0.70 && !state.isBailing) {
    state.swampedWaterKg = clamp(state.swampedWaterKg + (absHeel - 0.70) * 32 * dt, 0, 95);
  }
  // Wide hard-chine pram hull peaks strongly near ~28° (~300 N·m form stability), then drops sharply past ~48° as gunwale submerges
  const gunwaleReserve =
    absHeel > 0.14 && absHeel < 0.94 ? Math.sin(((absHeel - 0.14) / 0.80) * Math.PI) * 195 : 0;
  const hullRightingNm =
    -Math.sign(state.heelAngle) *
    (Math.sin(absHeel) * (255 * displacementRatio) * Math.max(0.08, Math.cos(absHeel * 1.12)) + gunwaleReserve) *
    (1 - swampedRatio * 0.35);

  const waveRollTorque = -slopeRight * 125;

  let deathRollTorque = 0;
  if (absTwaDeg > 152 && wind.windKnots > 14 && !autoDemoPilot) {
    const instability = (vang * 0.55 + centreboard * 0.45) * ((wind.windKnots - 14) / 10);
    deathRollTorque = Math.sin(state.sessionTimeSec * 2.1) * instability * 68;
  }

  state.heelingMomentNm = Math.abs(heelingMomentNm);
  state.rightingMomentNm = Math.abs(sailorTorqueNm);

  const rollInertia = 66 + setup.weightKg * 0.90 + state.swampedWaterKg * 0.52;
  const rollDamping = 220 + centreboard * 82 - swampedRatio * 34;
  const netRollTorque =
    heelingMomentNm + sailorTorqueNm + hullRightingNm + waveRollTorque + deathRollTorque - state.heelVel * rollDamping;

  state.heelVel += (netRollTorque / rollInertia) * dt;
  state.heelAngle += state.heelVel * dt;

  if (!autoDemoPilot && Math.abs(state.heelAngle) > 1.18) {
    state.isCapsized = true;
    state.heelVel = 0;
  } else {
    state.heelAngle = clamp(state.heelAngle, -1.16, 1.16);
  }

  // 11. Pitch Physics (Fore-Aft Weight, Wave-Riding, Nose-Dive Dip & Pram Bow Lift)
  const wavePitchRad = clamp(Math.atan(slopeFwd) * 0.88, -0.24, 0.26);
  const noseDiveDip =
    slopeFwd < -0.04 && fwdSpeed > 2.4 && state.body.foreAft > 0.25 ? -0.09 * state.body.foreAft : 0;
  const targetPitch = clamp(
    -state.body.foreAft * 0.10 +
      planingScore * 0.11 +
      wavePitchRad +
      noseDiveDip -
      clamp((absFwd - 3.6) * 0.024 * Math.max(0, state.body.foreAft), 0, 0.07),
    -0.26,
    0.30,
  );
  const pitchAccel = (targetPitch - state.pitchAngle) * 18 - state.pitchVel * 7.2;
  state.pitchVel += pitchAccel * dt;
  state.pitchAngle = clamp(state.pitchAngle + state.pitchVel * dt, -0.28, 0.32);

  // 12. Yaw Physics (Flow-dependent Rudder + Foil Stall + Heel-Induced & Daggerboard CE/CLR Balance)
  const windSide = awaRad >= 0 ? 1 : -1;

  const headwayFactor = clamp(Math.max(0, newFwdSpeed) / 1.8, 0.25, 1.35);
  const driveLoad = clamp(aeroFwdForce / 145, 0, 1.3);
  const ironsHeelGate = clamp((absAwa - 0.24) / 0.44, 0.40, 1.0);
  // Hard-chine flat-bottom pram rounds up responsively when heeled leeward
  const heelYawTorque =
    -Math.sin(state.heelAngle) * (headwayFactor * 1.12 + driveLoad * 0.78) * ironsHeelGate;

  const balancedBoomRad = clamp(absAwa * 0.66 - 0.08, 0.24, 1.38);
  const boomCeShift =
    (Math.cos(effectiveBoomFromAft) - Math.cos(balancedBoomRad)) * 1.35 +
    clamp((balancedBoomRad - effectiveBoomFromAft) * 0.55, -0.55, 0.55);
  const draftCeShift = (sailDraftPos - 0.41) * 1.1;
  const boardClrShift = (centreboard - 0.85) * 0.48;
  const foreAftClrShift = state.body.foreAft * 0.30;
  const ceBehindClr = boomCeShift + draftCeShift + boardClrShift + foreAftClrShift;

  const sideForceScale = clamp(Math.abs(aeroSideForce) / 140, 0.12, 1.45);
  const sailTrimYawTorque = windSide * sideForceScale * ceBehindClr * 0.80;

  const sheetSlackRad = Math.max(0, maxBoomAngleRad - effectiveBoomFromAft);
  const offWindGate = clamp((absAwa - 0.14) / 0.24, 0, 1);
  const luffEaseFactor = clamp(sheetSlackRad / 0.62, 0, 1) * clamp(awSpeedMs / 4.8, 0.22, 1.35);
  const easedMastLeeTorque = -windSide * luffEaseFactor * offWindGate * 0.62;

  const totalHelmTorque = clamp(heelYawTorque + sailTrimYawTorque + easedMastLeeTorque, -1.65, 1.65);
  state.weatherHelm = clamp(totalHelmTorque * windSide, -1, 1);

  // Rudder foil lift & stall past ~32° (0.56 rad)
  const minRudderFlow = Math.abs(state.rudderAngle) > 0.1 ? 0.72 : 0.30;
  const rudderFlow = Math.max(clamp(Math.abs(newFwdSpeed) / 1.45, 0.30, 1.65), minRudderFlow);
  const rudderDir = newFwdSpeed >= -0.25 ? 1 : -1;
  const effectiveRudder =
    Math.abs(state.rudderAngle) <= 0.56
      ? state.rudderAngle
      : Math.sign(state.rudderAngle) * (0.56 + (Math.abs(state.rudderAngle) - 0.56) * 0.25);
  const rudderTorque = effectiveRudder * rudderFlow * 3.85 * rudderDir;

  const yawDamping = 2.1 + centreboard * 0.85;
  const netYawAccel = (rudderTorque + totalHelmTorque * 0.70 - state.yawRate * yawDamping) * 2.15;
  state.yawRate += netYawAccel * dt;
  state.heading = normalizeDeg360(((state.heading + state.yawRate * dt) * 180) / Math.PI) * (Math.PI / 180);

  // 13. Derived Telemetry & Course Progress
  const speedMs = Math.hypot(state.vx, state.vz);
  state.speedKnots = speedMs * KNOTS_PER_MS;
  state.forwardSpeedMs = newFwdSpeed;
  if (state.speedKnots > state.topSpeedKnots && !autoDemoPilot) {
    state.topSpeedKnots = state.speedKnots;
  }

  state.leewayDeg =
    speedMs > 0.35
      ? (Math.atan2(Math.abs(newSideSpeed), Math.max(0.2, Math.abs(newFwdSpeed))) * 180) / Math.PI
      : 0;

  const vmgMs = state.vx * Math.sin(wind.windDirRad) + state.vz * -Math.cos(wind.windDirRad);
  state.vmgKnots = vmgMs * KNOTS_PER_MS;

  const crossedFinish = updateCourseProgress(state, setup.courseMode, prevZ);
  return { ...collisionResult, hitGybeSnag, rule26Signal, crossedFinish };
}

function updateCourseProgress(state: BoatState, mode: CourseMode, prevZ: number): boolean {
  const legs = getCourseLegs(mode);
  state.totalLegs = legs.length;
  const safeLegIdx = clamp(state.activeLegIndex, 0, legs.length - 1);
  const leg = legs[safeLegIdx];
  state.activeMarkIndex = leg.markIndex;
  state.activeLegLabel = state.raceFinished ? 'Finished' : leg.label;

  const mark = COURSE_MARKS[leg.markIndex];
  if (!mark) return false;
  const dx = mark.x - state.x;
  const dz = mark.z - state.z;
  const dist = Math.hypot(dx, dz);
  state.distanceToMarkM = dist;
  state.bearingToMarkDeg = normalizeDeg360((Math.atan2(dx, -dz) * 180) / Math.PI);
  state.startLineDistM = state.z - START_FINISH_LINE.z;

  if (state.raceFinished) return false;

  state.finishFlagUp = mode !== 'practice' && state.racePhase === 'racing' && safeLegIdx === legs.length - 1;

  if (mode !== 'practice' && (state.racePhase !== 'racing' || state.isOcs)) {
    return false;
  }

  let rounded = false;
  if (mode !== 'practice' && safeLegIdx === legs.length - 1) {
    const inGateX =
      state.x >= START_FINISH_LINE.pinX - 8 && state.x <= START_FINISH_LINE.committeeX + 8;
    const crossedDownwind = prevZ < START_FINISH_LINE.z && state.z >= START_FINISH_LINE.z;
    const withinLineBand = Math.abs(state.z - START_FINISH_LINE.z) <= 5;
    rounded = inGateX && (crossedDownwind || withinLineBand);
  } else {
    rounded = dist <= mark.radius;
  }

  let crossedFinish = false;
  if (rounded) {
    state.marksRounded += 1;
    if (mode === 'practice') {
      state.activeLegIndex = (safeLegIdx + 1) % legs.length;
      if (state.activeLegIndex === 0) {
        state.lapsCompleted += 1;
      }
    } else {
      if (safeLegIdx + 1 >= legs.length) {
        state.racePhase = 'finished';
        state.raceFinished = true;
        state.raceFinishTimeSec =
          state.raceElapsedSec > 0 ? state.raceElapsedSec : state.sessionTimeSec;
        state.lapsCompleted += 1;
        state.activeLegLabel = 'Finished';
        crossedFinish = true;
      } else {
        state.activeLegIndex = safeLegIdx + 1;
      }
    }
    const nextLeg = legs[clamp(state.activeLegIndex, 0, legs.length - 1)];
    state.activeMarkIndex = nextLeg.markIndex;
    state.finishFlagUp =
      mode !== 'practice' &&
      state.racePhase === 'racing' &&
      state.activeLegIndex === legs.length - 1;
    if (!state.raceFinished) {
      state.activeLegLabel = nextLeg.label;
    }
  }
  return crossedFinish;
}
