/**
 * @file dinghyTypes.ts
 * @author Ruaidhrí Maxwell
 *
 * Measurements, hull specs, running rigging state, and simulation telemetry
 * for the unbranded 2.31m pram-bow junior racing dinghy ("Bathtub Sailing Sim").
 */

export type DinghyRigClass = 'RIG350';

export type SailorGender = 'female' | 'male';

export type SafetyDriverId = 'veteran' | 'lady' | 'rugged';

export type GamePhase = 'title' | 'playing' | 'paused' | 'finished';

export type ArcadeCutsceneType = 'rocks' | 'safetyRib' | 'capsize';

export interface ArcadeCutsceneEvent {
  type: ArcadeCutsceneType;
  normalX: number;
  normalZ: number;
  obstacleLabel?: string | null;
  hitCount: number;
  driverId: SafetyDriverId;
}

export type CameraMode = 'chase' | 'firstPerson' | 'helm' | 'tactical' | 'orbit' | 'safetyRib';

export type CourseMode = 'practice' | 'olympic' | 'fleet';

export type RacePhase = 'prestart' | 'racing' | 'finished';

export type Rule26SignalId = 'warning_5' | 'prep_4' | 'one_min_1' | 'start_0' | 'ocs_recall';

export interface Rule26SignalEvent {
  id: Rule26SignalId;
  label: string;
  sound: 'short' | 'long' | 'recall';
  classFlagUp: boolean;
  prepFlagUp: boolean;
  finishFlagUp: boolean;
}

export type FleetDifficulty = 'beginner' | 'intermediate' | 'expert';

export interface AutoTrimConfig {
  vang: boolean;
  sprit: boolean;
  outhaul: boolean;
  cunningham: boolean;
}

export interface RecommendedTrim {
  vang: number;
  sprit: number;
  outhaul: number;
  cunningham: number;
}

export interface DinghyRigSpec {
  id: DinghyRigClass;
  label: string;
  shortLabel: string;
  hullLengthM: number;
  hullBeamM: number;
  hullMassKg: number;
  sailAreaM2: number;
  sailAreaSqFt: number;
  ceHeightM: number;
  mastHeightM: number;
  boomLengthM: number;
  luffLengthM: number;
  spritLengthM: number;
  mastStiffness: number;
  idealWeightRangeKg: [number, number];
  accentHex: string;
  description: string;
}

/**
 * Unbranded 2.31m x 1.13m hard-chine pram-bow junior racing dinghy ("Bathtub")
 * fitted with an unstayed 3.50 m² quadrilateral sprit sail.
 */
export const DINGHY_RIG_SPECS: Record<DinghyRigClass, DinghyRigSpec> = {
  RIG350: {
    id: 'RIG350',
    label: '3.50 m² Sprit',
    shortLabel: '37.7 sq ft',
    hullLengthM: 2.31,
    hullBeamM: 1.13,
    hullMassKg: 35,
    sailAreaM2: 3.5,
    sailAreaSqFt: 37.7,
    ceHeightM: 1.38,
    mastHeightM: 2.35,
    boomLengthM: 2.02,
    luffLengthM: 1.56,
    spritLengthM: 2.28,
    mastStiffness: 0.78,
    idealWeightRangeKg: [32, 50],
    accentHex: '#f59e0b',
    description:
      'Single loose-footed 3.50 m² quadrilateral sprit sail on a 2.31m × 1.13m flat-bottomed pram hull (~35 kg) with three internal buoyancy bags and daggerboard.',
  },
};

export interface SailorSetup {
  rigClass: DinghyRigClass;
  gender: SailorGender;
  weightKg: number; // 28..55 kg
  heightCm: number; // 115..155 cm
  baseWindKnots: number; // 6..24 kts
  baseWindDirDeg: number; // 0 = North wind (blowing toward South)
  waveHeightM: number; // 0.05 (flat lake) .. 1.80 (steep chop)
  courseMode: CourseMode;
  fleetDifficulty: FleetDifficulty;
}

export interface RigControls {
  mainsheet: number; // 0 = fully eased (86°), 1 = sheeted hard in (7°)
  vang: number; // 0 = loose kicking strap, 1 = tight (controls leech twist)
  sprit: number; // 0 = slack sprit halyard (diagonal creases), 1 = high peak tension
  cunningham: number; // 0 = off, 1 = tight luff tension
  outhaul: number; // 0 = loose deep foot, 1 = flat foot
  centreboard: number; // 0.15 = partially raised downwind, 1 = full down amidships daggerboard
}

export interface BodyPosition {
  /** Lateral position: -1 = full port hike, 0 = cockpit center, +1 = full starboard hike */
  lateral: number;
  /** Fore-aft position: -1 = aft toward stern transom, 0 = mid-cockpit, +1 = forward by mast thwart */
  foreAft: number;
}

export interface ControlInputs {
  steerLeft: boolean; // A / Left
  steerRight: boolean; // D / Right
  sheetIn: boolean; // W / Up
  sheetEase: boolean; // S / Down
  vangTighten: boolean; // E
  vangEase: boolean; // Q
  spritTighten: boolean; // X
  spritEase: boolean; // Z
  outhaulTighten: boolean; // V
  outhaulEase: boolean; // C
  cunninghamTighten: boolean; // O
  cunninghamEase: boolean; // U
  boardDown: boolean; // R
  boardUp: boolean; // F
  bodyForward: boolean; // I
  bodyAft: boolean; // K
  bodyPort: boolean; // J
  bodyStarboard: boolean; // L
  bailWater: boolean; // G (scoop bailers)
  /** Optional direct helm target (-1 full port .. +1 full starboard) while dragging HUD rudder bar */
  rudderTarget?: number | null;
}

export type PointOfSail =
  | 'In Irons'
  | 'Close-Hauled'
  | 'Close Reach'
  | 'Beam Reach'
  | 'Broad Reach'
  | 'Running';

export interface CourseMark {
  id: string;
  name: string;
  x: number;
  z: number;
  colorHex: string;
  radius: number;
}

export interface CourseLeg {
  markIndex: number; // index into COURSE_MARKS
  label: string;
}

export interface FleetCompetitor {
  id: string;
  name: string;
  sailNumber: string;
  gender: SailorGender;
  hullAccentHex: string;
  pfdHex: string;
  setup: SailorSetup;
  state: BoatState;
  skillJitter: number;
  tackBias: number;
  tackHoldTimer: number;
  finished: boolean;
  finishTimeSec: number | null;
}

export interface RaceStanding {
  id: string;
  name: string;
  sailNumber: string;
  isPlayer: boolean;
  rank: number;
  legIndex: number;
  distanceToMarkM: number;
  finished: boolean;
  finishTimeSec: number | null;
}

export interface BoatState {
  // Position in world meters (North = -Z, East = +X)
  x: number;
  z: number;
  // World velocity m/s
  vx: number;
  vz: number;
  // Heading in radians: 0 = North (-Z), +PI/2 = East (+X)
  heading: number;
  yawRate: number;
  // Rudder angle in radians (+ = turning right/starboard, - = turning left/port)
  rudderAngle: number;
  // Heel in radians (+ = starboard heel, - = port heel)
  heelAngle: number;
  heelVel: number;
  // Pitch in radians (+ = bow up)
  pitchAngle: number;
  pitchVel: number;
  // Sail, sprit & boom physical state
  boomAngle: number; // radians, + = boom to starboard, - = boom to port
  sailCamber: number; // 0.04..0.19 normalized draft depth
  sailDraftPos: number; // 0.28..0.52 fraction from luff
  sailTwist: number; // 0.04..0.46 radians of upper leech twist
  spritCrease: number; // 0..1 diagonal wrinkle intensity when sprit halyard is slack/overtight
  mastBend: number; // 0..1 normalized unstayed mast bend
  luffing: number; // 0..1 intensity of luff flutter
  // Cockpit water & wave-slamming state
  swampedWaterKg: number; // 0..110 kg cockpit water supported by 3 internal buoyancy bags
  isBailing: boolean; // active scoop bailer motion
  bowSlamG: number; // 0..1 blunt pram-bow chop slam pulse for spray & hull slap
  crouchFactor: number; // 0..1 cockpit-center boom-ducking posture during tack/gybe transitions
  // Controls & body
  controls: RigControls;
  autoTrim: AutoTrimConfig;
  recommendedTrim: RecommendedTrim;
  body: BodyPosition;
  // Derived live telemetry
  speedKnots: number;
  forwardSpeedMs: number;
  leewayDeg: number;
  vmgKnots: number;
  trueWindKnots: number;
  trueWindDirDeg: number;
  twaDeg: number;
  awaDeg: number;
  awsKnots: number;
  pointOfSail: PointOfSail;
  sailEfficiency: number;
  weatherHelm: number; // -1 (lee helm) .. +1 (weather helm)
  rightingMomentNm: number;
  heelingMomentNm: number;
  isPlaning: boolean;
  isSurfingWave: boolean;
  isCapsized: boolean;
  capsizeDurationSec: number;
  telltaleWindward: number;
  telltaleLeeward: number;
  // Course & Race tracking
  activeLegIndex: number;
  totalLegs: number;
  activeLegLabel: string;
  activeMarkIndex: number;
  marksRounded: number;
  lapsCompleted: number;
  racePhase: RacePhase;
  startCountdownSec: number;
  raceElapsedSec: number;
  isOcs: boolean;
  classFlagUp: boolean;
  prepFlagUp: boolean;
  finishFlagUp: boolean;
  lastRule26SignalId: Rule26SignalId | null;
  lastRule26Label: string | null;
  startLineDistM: number;
  raceFinished: boolean;
  raceFinishTimeSec: number | null;
  raceRank: number;
  totalRacers: number;
  sessionTimeSec: number;
  topSpeedKnots: number;
  distanceToMarkM: number;
  bearingToMarkDeg: number;
  // Roll-tack boost timer
  lastTackSide: number;
  rollTackPulse: number;
  // Gybe transom-corner mainsheet tug tracking
  prevBoomSide: number;
  sheetTugTimerSec: number;
}
