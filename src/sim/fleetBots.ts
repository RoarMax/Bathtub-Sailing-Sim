/**
 * @file fleetBots.ts
 * @author Ruaidhrí Maxwell
 *
 * Physics-driven fleet competitors for Bathtub Sailing Sim (2.31m pram-bow junior dinghy).
 * Every competitor steers its rudder, trims its 3.50 m² sprit rig, shifts weight fore/aft &
 * hikes on the gunwale, bails swamped chop water, and obeys the RRS Rule 26 starting sequence.
 */

import {
  BoatState,
  FleetCompetitor,
  FleetDifficulty,
  RaceStanding,
  SailorGender,
  SailorSetup,
} from './dinghyTypes';
import {
  COURSE_MARKS,
  START_FINISH_LINE,
  clamp,
  createEmptyInputs,
  createInitialBoatState,
  getCourseLegs,
  normalizeAngleRad,
  stepDinghyPhysics,
} from './dinghyPhysics';

interface DifficultyProfile {
  performanceScale: number;
  laylineAngleDeg: number;
  trimAccuracy: number;
  hikeEfficiency: number;
  steeringGain: number;
}

export const FLEET_DIFFICULTY_PROFILES: Record<FleetDifficulty, DifficultyProfile> = {
  beginner: {
    performanceScale: 0.76,
    laylineAngleDeg: 55,
    trimAccuracy: 0.65,
    hikeEfficiency: 0.68,
    steeringGain: 0.85,
  },
  intermediate: {
    performanceScale: 0.90,
    laylineAngleDeg: 47,
    trimAccuracy: 0.86,
    hikeEfficiency: 0.88,
    steeringGain: 1.05,
  },
  expert: {
    performanceScale: 1.03,
    laylineAngleDeg: 43,
    trimAccuracy: 0.98,
    hikeEfficiency: 1.0,
    steeringGain: 1.25,
  },
};

const COMPETITOR_ROSTER: Array<{
  id: string;
  name: string;
  sailNumber: string;
  gender: SailorGender;
  hullAccentHex: string;
  pfdHex: string;
  weightDelta: number;
  heightDelta: number;
  jitter: number;
}> = [
  { id: 'bot-1', name: 'M. Lindqvist', sailNumber: '1940', gender: 'female', hullAccentHex: '#0284c7', pfdHex: '#0ea5e9', weightDelta: -3, heightDelta: -3, jitter: 0.99 },
  { id: 'bot-2', name: 'S. Morales', sailNumber: '2187', gender: 'male', hullAccentHex: '#16a34a', pfdHex: '#22c55e', weightDelta: 4, heightDelta: 5, jitter: 1.015 },
  { id: 'bot-3', name: 'K. Takahashi', sailNumber: '1733', gender: 'female', hullAccentHex: '#9333ea', pfdHex: '#a855f7', weightDelta: -4, heightDelta: -5, jitter: 0.975 },
  { id: 'bot-4', name: 'E. Brennan', sailNumber: '2301', gender: 'male', hullAccentHex: '#ea580c', pfdHex: '#f97316', weightDelta: 2, heightDelta: 2, jitter: 1.005 },
  { id: 'bot-5', name: 'L. Dubois', sailNumber: '2061', gender: 'female', hullAccentHex: '#db2777', pfdHex: '#ec4899', weightDelta: 0, heightDelta: 3, jitter: 0.985 },
];

/**
 * Spawns 5 junior pram-dinghy fleet competitors lined up leeward of the starting line (z = 98).
 */
export function createFleetCompetitors(playerSetup: SailorSetup): FleetCompetitor[] {
  const startSlots: Array<{ x: number; z: number; tack: number }> = [
    { x: -28, z: 113, tack: 1 },
    { x: -13, z: 111, tack: 1 },
    { x: -1, z: 112, tack: 1 },
    { x: 24, z: 113, tack: -1 },
    { x: -34, z: 116, tack: 1 },
  ];

  return COMPETITOR_ROSTER.map((entry, idx) => {
    const slot = startSlots[idx];
    const botSetup: SailorSetup = {
      ...playerSetup,
      rigClass: 'RIG350',
      gender: entry.gender,
      courseMode: 'fleet',
      weightKg: clamp(playerSetup.weightKg + entry.weightDelta, 28, 55),
      heightCm: clamp(playerSetup.heightCm + entry.heightDelta, 115, 155),
    };
    const headingRad = slot.tack > 0 ? (312 * Math.PI) / 180 : (50 * Math.PI) / 180;
    const state = createInitialBoatState(botSetup, { x: slot.x, z: slot.z, headingRad });
    state.autoTrim = { vang: true, sprit: true, outhaul: true, cunningham: true };

    return {
      id: entry.id,
      name: entry.name,
      sailNumber: entry.sailNumber,
      gender: entry.gender,
      hullAccentHex: entry.hullAccentHex,
      pfdHex: entry.pfdHex,
      setup: botSetup,
      state,
      skillJitter: entry.jitter,
      tackBias: slot.tack,
      tackHoldTimer: 3.5 + idx * 0.7,
      finished: false,
      finishTimeSec: null,
    };
  });
}

const _botInputs = createEmptyInputs();
const FLEET_LINE_SLOTS_X = [-28, -13, -1, 24, -32];

export function stepFleetCompetitor(
  comp: FleetCompetitor,
  playerSetup: SailorSetup,
  dt: number,
  enableDynamicWind = true,
  worldTimeSec?: number,
  syncRaceClock?: { startCountdownSec: number; racePhase: BoatState['racePhase']; raceElapsedSec: number },
): void {
  comp.setup.rigClass = 'RIG350';
  comp.setup.baseWindKnots = playerSetup.baseWindKnots;
  comp.setup.baseWindDirDeg = playerSetup.baseWindDirDeg;
  comp.setup.waveHeightM = playerSetup.waveHeightM;
  comp.setup.fleetDifficulty = playerSetup.fleetDifficulty;

  const profile = FLEET_DIFFICULTY_PROFILES[playerSetup.fleetDifficulty];
  const s = comp.state;

  if (syncRaceClock) {
    s.startCountdownSec = syncRaceClock.startCountdownSec;
    s.racePhase = syncRaceClock.racePhase;
    s.raceElapsedSec = syncRaceClock.raceElapsedSec;
    if (syncRaceClock.racePhase === 'prestart') {
      s.isOcs = false;
    }
  }

  const legs = getCourseLegs('fleet');
  const leg = legs[clamp(s.activeLegIndex, 0, legs.length - 1)];
  const mark = COURSE_MARKS[leg.markIndex];

  const windDirRad = (s.trueWindDirDeg * Math.PI) / 180;
  const laylineRad = (profile.laylineAngleDeg * Math.PI) / 180;
  let desiredHeadingRad: number;
  let sheetOverride: number | null = null;

  comp.tackHoldTimer = Math.max(0, comp.tackHoldTimer - dt);

  if (s.racePhase === 'prestart') {
    const slotIdx = Math.max(0, COMPETITOR_ROSTER.findIndex((r) => r.id === comp.id));
    const slotX = FLEET_LINE_SLOTS_X[slotIdx] ?? 0;

    if (s.startCountdownSec > 18) {
      if (s.z < START_FINISH_LINE.z + 9) {
        desiredHeadingRad = windDirRad + comp.tackBias * ((122 * Math.PI) / 180);
        sheetOverride = 0.25;
      } else if (s.z > START_FINISH_LINE.z + 28) {
        const tx = slotX - s.x;
        const tz = START_FINISH_LINE.z + 14 - s.z;
        desiredHeadingRad = Math.atan2(tx, -tz);
      } else {
        if (s.x > 24) comp.tackBias = -1;
        else if (s.x < -32) comp.tackBias = 1;
        desiredHeadingRad = windDirRad + comp.tackBias * ((84 * Math.PI) / 180);
        sheetOverride = 0.48;
      }
    } else {
      const targetZ = s.startCountdownSec > 4 ? START_FINISH_LINE.z + 3 : START_FINISH_LINE.z - 6;
      const dxLine = slotX - s.x;
      const dzLine = targetZ - s.z;
      desiredHeadingRad = Math.atan2(dxLine, -dzLine);
      if (s.z < START_FINISH_LINE.z + 5 && s.startCountdownSec > 3.5) {
        desiredHeadingRad = windDirRad - (38 * Math.PI) / 180;
        sheetOverride = 0.22;
      } else {
        sheetOverride = 0.86;
      }
    }
  } else if (s.isOcs) {
    const dxLine = 0 - s.x;
    const dzLine = START_FINISH_LINE.z + 4 - s.z;
    desiredHeadingRad = Math.atan2(dxLine, -dzLine);
  } else {
    const dx = mark.x - s.x;
    const dz = mark.z - s.z;
    const bearingToMarkRad = Math.atan2(dx, -dz);
    const relMarkToWind = normalizeAngleRad(bearingToMarkRad - windDirRad);
    desiredHeadingRad = bearingToMarkRad;

    if (Math.abs(relMarkToWind) < laylineRad * 0.96) {
      if (comp.tackHoldTimer <= 0) {
        if (relMarkToWind > 0.24 && comp.tackBias > 0) {
          comp.tackBias = -1;
          comp.tackHoldTimer = 5.5;
        } else if (relMarkToWind < -0.24 && comp.tackBias < 0) {
          comp.tackBias = 1;
          comp.tackHoldTimer = 5.5;
        }
      }
      desiredHeadingRad = windDirRad - comp.tackBias * laylineRad;
    } else if (Math.abs(relMarkToWind) > (166 * Math.PI) / 180 && playerSetup.fleetDifficulty === 'expert') {
      desiredHeadingRad = windDirRad + Math.sign(relMarkToWind || 1) * ((156 * Math.PI) / 180);
    }
  }

  const headingErr = normalizeAngleRad(desiredHeadingRad - s.heading);
  const targetRudder = clamp(headingErr * 1.15 * profile.steeringGain, -0.52, 0.52);
  s.rudderAngle += (targetRudder - s.rudderAngle) * Math.min(1, dt * 4.5);

  const absTwa = Math.abs(s.twaDeg);
  const idealSheet = sheetOverride ?? clamp(1 - (absTwa - 38) / 138, 0.08, 0.92);
  const sheetError = (1 - profile.trimAccuracy) * 0.14 * Math.sin(s.sessionTimeSec * 0.8 + comp.skillJitter * 10);
  s.controls.mainsheet += (clamp(idealSheet + sheetError, 0.05, 0.95) - s.controls.mainsheet) * Math.min(1, dt * 3.5);

  const idealBoard = absTwa < 65 ? 0.96 : absTwa < 125 ? 0.58 : 0.26;
  s.controls.centreboard += (idealBoard - s.controls.centreboard) * Math.min(1, dt * 2.2);

  const windwardSide = s.twaDeg >= 0 ? 1 : -1;
  const neededHike = clamp((s.trueWindKnots - 5.5) / 11, 0.12, 1.0) * (absTwa < 145 ? 1 : 0.25);
  const targetLat =
    s.trueWindKnots < 7.5 && absTwa < 80
      ? -windwardSide * 0.22 // Light-air leeward trim to lift square transom
      : windwardSide * neededHike * profile.hikeEfficiency;
  const targetFore = absTwa > 105 && s.trueWindKnots > 10 ? -0.55 : s.trueWindKnots < 8.5 ? 0.55 : 0.1;
  s.body.lateral += (targetLat - s.body.lateral) * Math.min(1, dt * 3.2);
  s.body.foreAft += (targetFore - s.body.foreAft) * Math.min(1, dt * 2.5);

  s.autoTrim.vang = true;
  s.autoTrim.sprit = true;
  s.autoTrim.outhaul = true;
  s.autoTrim.cunningham = true;

  _botInputs.bailWater = s.swampedWaterKg > 8;

  stepDinghyPhysics(s, comp.setup, _botInputs, dt, {
    enableDynamicWind,
    performanceScale: profile.performanceScale * comp.skillJitter,
    worldTimeSec,
  });

  if (s.raceFinished && !comp.finished) {
    comp.finished = true;
    comp.finishTimeSec = s.raceFinishTimeSec ?? s.sessionTimeSec;
  }
}

export function computeFleetStandings(
  playerState: BoatState,
  competitors: FleetCompetitor[],
): RaceStanding[] {
  const entries: RaceStanding[] = [
    {
      id: 'player',
      name: 'You',
      sailNumber: '4210',
      isPlayer: true,
      rank: 1,
      legIndex: playerState.raceFinished ? playerState.totalLegs : playerState.activeLegIndex,
      distanceToMarkM: playerState.distanceToMarkM,
      finished: playerState.raceFinished,
      finishTimeSec: playerState.raceFinishTimeSec,
    },
    ...competitors.map((c) => ({
      id: c.id,
      name: c.name,
      sailNumber: c.sailNumber,
      isPlayer: false,
      rank: 1,
      legIndex: c.finished ? c.state.totalLegs : c.state.activeLegIndex,
      distanceToMarkM: c.state.distanceToMarkM,
      finished: c.finished,
      finishTimeSec: c.finishTimeSec,
    })),
  ];

  entries.sort((a, b) => {
    if (a.finished && b.finished) {
      return (a.finishTimeSec ?? 9999) - (b.finishTimeSec ?? 9999);
    }
    if (a.finished !== b.finished) return a.finished ? -1 : 1;
    if (a.legIndex !== b.legIndex) return b.legIndex - a.legIndex;
    return a.distanceToMarkM - b.distanceToMarkM;
  });

  entries.forEach((entry, idx) => {
    entry.rank = idx + 1;
  });

  const playerEntry = entries.find((e) => e.isPlayer);
  if (playerEntry) {
    playerState.raceRank = playerEntry.rank;
    playerState.totalRacers = entries.length;
  }

  return entries;
}
