/**
 * @file dinghyPhysics.test.ts
 * @author Ruaidhrí Maxwell
 *
 * First coding project note:
 * Running `tsx --test` verifies upwind VMG, tacking, beam reaching, leeway, sprit halyard
 * diagonal wrinkles, cunningham, blunt pram-bow wave slamming, cockpit swamping & scoop bailing,
 * low-boom crouch, Rule 26 starting signals, and junior fleet scaling automatically.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  COURSE_MARKS,
  OLYMPIC_TRIANGLE_LEGS,
  START_FINISH_LINE,
  clearGybeSnag,
  computeMaxHikingLeverM,
  computeMaxSailorRightingMomentNm,
  createEmptyInputs,
  createInitialBoatState,
  jumpStartCountdown,
  rightCapsizedBoat,
  stepDinghyPhysics,
} from './dinghyPhysics';
import { sampleWaveHeight, sampleWaveSlope } from './waveField';
import {
  computeFleetStandings,
  createFleetCompetitors,
  stepFleetCompetitor,
} from './fleetBots';
import { SailorSetup } from './dinghyTypes';
import {
  COMMITTEE_BOAT_SPEC,
  GRANITE_SKERRY_REEFS,
  MARTELLO_ISLAND_SPEC,
  PIN_END_RIB_SPEC,
  clearDinghyFromHazard,
  resolveDinghyCollisions,
  sampleSafetyRibKinematics,
} from './worldObstacles';

function makeSetup(overrides: Partial<SailorSetup> = {}): SailorSetup {
  return {
    rigClass: 'RIG350',
    gender: 'female',
    weightKg: 40,
    heightCm: 140,
    baseWindKnots: 12,
    baseWindDirDeg: 0,
    waveHeightM: 0.2,
    courseMode: 'practice',
    fleetDifficulty: 'intermediate',
    ...overrides,
  };
}

function runSteps(
  setup: SailorSetup,
  configure: (state: ReturnType<typeof createInitialBoatState>) => void,
  steps = 120,
  dt = 0.025,
) {
  const state = createInitialBoatState(setup);
  configure(state);
  const inputs = createEmptyInputs();
  for (let i = 0; i < steps; i++) {
    stepDinghyPhysics(state, setup, inputs, dt, { enableDynamicWind: false });
  }
  return state;
}

test('Bathtub pram sails briskly FORWARD close-hauled on both starboard and port tacks', () => {
  const setup = makeSetup({ weightKg: 42, heightCm: 145, baseWindKnots: 13 });

  const stbdBeat = runSteps(
    setup,
    (s) => {
      s.heading = (314 * Math.PI) / 180;
      s.vx = 0;
      s.vz = 0;
      s.controls.mainsheet = 0.78;
      s.controls.centreboard = 1.0;
      s.body.lateral = 0.78;
    },
    180,
  );
  assert.ok(
    stbdBeat.forwardSpeedMs > 1.7 && stbdBeat.vmgKnots > 1.4,
    `Expected brisk starboard close-hauled speed, got fwd=${stbdBeat.forwardSpeedMs.toFixed(2)} m/s, vmg=${stbdBeat.vmgKnots.toFixed(2)} kts`,
  );

  const portBeat = runSteps(
    setup,
    (s) => {
      s.heading = (46 * Math.PI) / 180;
      s.vx = 0;
      s.vz = 0;
      s.controls.mainsheet = 0.78;
      s.controls.centreboard = 1.0;
      s.body.lateral = -0.78;
    },
    180,
  );
  assert.ok(
    portBeat.forwardSpeedMs > 1.7 && portBeat.vmgKnots > 1.4,
    `Expected brisk port close-hauled speed, got fwd=${portBeat.forwardSpeedMs.toFixed(2)} m/s, vmg=${portBeat.vmgKnots.toFixed(2)} kts`,
  );
});

test('tacking through head-to-wind carries headway cleanly and triggers low-boom cockpit crouch', () => {
  const setup = makeSetup({ weightKg: 44, heightCm: 146, baseWindKnots: 13 });
  const state = createInitialBoatState(setup);
  state.heading = (314 * Math.PI) / 180;
  state.controls.mainsheet = 0.78;
  state.body.lateral = 0.75;
  const inputs = createEmptyInputs();

  inputs.steerRight = true;
  let peakCrouch = 0;
  for (let i = 0; i < 160; i++) {
    const hDeg = (state.heading * 180) / Math.PI;
    if (hDeg > 42 && hDeg < 90) {
      inputs.steerRight = false;
      state.body.lateral = -0.75;
    }
    stepDinghyPhysics(state, setup, inputs, 0.025, { enableDynamicWind: false });
    peakCrouch = Math.max(peakCrouch, state.crouchFactor);
  }

  assert.ok(
    state.forwardSpeedMs > 1.5,
    `Boat should accelerate forward cleanly after completing a tack, got ${state.forwardSpeedMs.toFixed(2)} m/s`,
  );
  assert.ok(
    peakCrouch > 0.25,
    `Sailor should crouch under the low 0.78m sprit boom during tack crossing, got peakCrouch=${peakCrouch.toFixed(2)}`,
  );
});

test('taller and heavier junior sailors (within 28–55 kg, 115–155 cm) generate greater hiking righting moment', () => {
  const shortLever = computeMaxHikingLeverM(120);
  const tallLever = computeMaxHikingLeverM(155);
  assert.ok(tallLever > shortLever, `Expected tall junior lever (${tallLever}) > short lever (${shortLever})`);

  const lightRm = computeMaxSailorRightingMomentNm(30, 122);
  const heavyRm = computeMaxSailorRightingMomentNm(55, 155);
  assert.ok(heavyRm > lightRm * 1.8, '55 kg / 155 cm junior should produce much higher righting moment than 30 kg / 122 cm');
});

test('head-to-wind (In Irons) causes sprit sail luffing and stalls forward speed without drifting fast astern', () => {
  const setup = makeSetup({ weightKg: 40, heightCm: 140, baseWindKnots: 12 });

  const state = runSteps(
    setup,
    (s) => {
      s.heading = 0;
      s.vx = 0;
      s.vz = -2.2;
      s.controls.mainsheet = 0.9;
      s.body.lateral = 0;
    },
    140,
  );

  assert.equal(state.pointOfSail, 'In Irons');
  assert.ok(state.luffing > 0.5, `Expected sail to luff in irons, got ${state.luffing}`);
  assert.ok(state.forwardSpeedMs < 0.8, `Expected boat to stall in irons, got ${state.forwardSpeedMs.toFixed(2)} m/s`);
  assert.ok(state.forwardSpeedMs >= -0.6, `Expected transom drag to stop excessive astern drift, got ${state.forwardSpeedMs.toFixed(2)} m/s`);
});

test('raising vertical daggerboard upwind increases leeway drift significantly', () => {
  const setup = makeSetup({ baseWindKnots: 13 });

  const boardDown = runSteps(
    setup,
    (s) => {
      s.heading = (312 * Math.PI) / 180;
      s.controls.mainsheet = 0.82;
      s.controls.centreboard = 1.0;
      s.body.lateral = 0.72;
    },
    60,
  );

  const boardUp = runSteps(
    setup,
    (s) => {
      s.heading = (312 * Math.PI) / 180;
      s.controls.mainsheet = 0.82;
      s.controls.centreboard = 0.15;
      s.body.lateral = 0.72;
    },
    60,
  );

  assert.ok(
    boardUp.leewayDeg > boardDown.leewayDeg * 1.4,
    `Board up leeway (${boardUp.leewayDeg.toFixed(1)}°) should be much larger than board down (${boardDown.leewayDeg.toFixed(1)}°)`,
  );
});

test('vang, sprit halyard, cunningham, and outhaul measurably reshape sail camber, draft, twist, and diagonal creases', () => {
  const setup = makeSetup({ weightKg: 45, heightCm: 148, baseWindKnots: 15 });

  const looseRig = runSteps(
    setup,
    (s) => {
      s.controls.mainsheet = 0.45;
      s.controls.vang = 0.05;
      s.controls.sprit = 0.05;
      s.controls.cunningham = 0.05;
      s.controls.outhaul = 0.05;
      s.body.lateral = 0.8;
    },
    10,
  );

  const flatRig = runSteps(
    setup,
    (s) => {
      s.controls.mainsheet = 0.45;
      s.controls.vang = 0.95;
      s.controls.sprit = 0.95;
      s.controls.cunningham = 0.95;
      s.controls.outhaul = 0.95;
      s.body.lateral = 0.8;
    },
    10,
  );

  const sweetSpritRig = runSteps(
    setup,
    (s) => {
      s.controls.mainsheet = 0.45;
      s.controls.vang = 0.5;
      s.controls.sprit = 0.68;
      s.controls.cunningham = 0.3;
      s.controls.outhaul = 0.5;
      s.body.lateral = 0.8;
    },
    10,
  );

  assert.ok(flatRig.sailCamber < looseRig.sailCamber, 'Tight outhaul/vang/sprit should flatten sail camber');
  assert.ok(flatRig.sailDraftPos < looseRig.sailDraftPos, 'Tight cunningham/sprit should pull draft forward');
  assert.ok(flatRig.sailTwist < looseRig.sailTwist, 'Tight vang should reduce upper leech twist');
  assert.ok(
    looseRig.spritCrease > 0.6 && sweetSpritRig.spritCrease < 0.05,
    `Slack sprit should create strong diagonal sag creases (${looseRig.spritCrease.toFixed(2)}) that clear at optimal tension (${sweetSpritRig.spritCrease.toFixed(2)})`,
  );
});

test('extreme un-hiked heel capsizes the dinghy, righting leaves swamped cockpit water, and scoop bailing clears it', () => {
  const setup = makeSetup({ weightKg: 30, heightCm: 120, baseWindKnots: 22 });

  const state = runSteps(
    setup,
    (s) => {
      s.heading = (285 * Math.PI) / 180;
      s.controls.mainsheet = 0.96;
      s.controls.vang = 0.88;
      s.controls.sprit = 0.4;
      s.controls.cunningham = 0.0;
      s.controls.outhaul = 0.1;
      s.body.lateral = -0.85;
    },
    220,
  );

  assert.equal(state.isCapsized, true, 'Overpowered un-hiked pram dinghy should capsize');

  rightCapsizedBoat(state);
  assert.equal(state.isCapsized, false);
  assert.equal(state.heelAngle, 0);
  assert.ok(
    state.swampedWaterKg >= 40,
    `Righting a capsized open pram hull should leave significant swamped cockpit water (>=40 kg), got ${state.swampedWaterKg.toFixed(1)} kg`,
  );

  const initialWater = state.swampedWaterKg;
  const inputs = createEmptyInputs();
  inputs.bailWater = true;
  for (let i = 0; i < 60; i++) {
    stepDinghyPhysics(state, setup, inputs, 0.025, { enableDynamicWind: false });
  }
  assert.ok(
    state.swampedWaterKg < initialWater - 20,
    `Holding scoop bailer [G] should rapidly clear swamped water (${initialWater.toFixed(1)} -> ${state.swampedWaterKg.toFixed(1)} kg)`,
  );
});

test('blunt pram bow slams into steep upwind open-water chop with measurable bowSlamG and deceleration', () => {
  const flatSetup = makeSetup({ waveHeightM: 0.05, baseWindKnots: 15, weightKg: 45, heightCm: 148 });
  const chopSetup = makeSetup({ waveHeightM: 1.45, baseWindKnots: 15, weightKg: 45, heightCm: 148 });

  const inputs = createEmptyInputs();
  const sFlat = createInitialBoatState(flatSetup);
  const sChop = createInitialBoatState(chopSetup);
  for (const s of [sFlat, sChop]) {
    s.heading = (314 * Math.PI) / 180;
    s.vx = Math.sin(s.heading) * 2.8;
    s.vz = -Math.cos(s.heading) * 2.8;
    s.controls.mainsheet = 0.8;
    s.body.lateral = 0.85;
  }

  let peakSlamG = 0;
  for (let i = 0; i < 200; i++) {
    stepDinghyPhysics(sFlat, flatSetup, inputs, 0.025, { enableDynamicWind: false });
    stepDinghyPhysics(sChop, chopSetup, inputs, 0.025, { enableDynamicWind: false });
    peakSlamG = Math.max(peakSlamG, sChop.bowSlamG);
  }

  assert.ok(
    peakSlamG > 0.25,
    `Blunt pram bow punching into 1.45m upwind chop should register wave slamming (bowSlamG=${peakSlamG.toFixed(2)})`,
  );
  assert.ok(
    sChop.swampedWaterKg > 0.1,
    `Heavy upwind chop spray should splash water into the open cockpit (got ${sChop.swampedWaterKg.toFixed(2)} kg)`,
  );
});

test('auto-trim targets depower upwind in heavy breeze and ease off for downwind power', () => {
  const setupHeavy = makeSetup({ weightKg: 44, baseWindKnots: 19 });
  const setupLight = makeSetup({ weightKg: 44, baseWindKnots: 6 });

  const lightUpwind = runSteps(
    setupLight,
    (s) => {
      s.heading = (312 * Math.PI) / 180;
      s.autoTrim = { vang: true, sprit: true, outhaul: true, cunningham: true };
    },
    100,
  );

  const heavyUpwind = runSteps(
    setupHeavy,
    (s) => {
      s.heading = (312 * Math.PI) / 180;
      s.autoTrim = { vang: true, sprit: true, outhaul: true, cunningham: true };
    },
    100,
  );

  const heavyDownwind = runSteps(
    setupHeavy,
    (s) => {
      s.heading = (165 * Math.PI) / 180;
      s.autoTrim = { vang: true, sprit: true, outhaul: true, cunningham: true };
    },
    100,
  );

  assert.ok(
    heavyUpwind.controls.cunningham > lightUpwind.controls.cunningham + 0.3,
    'Heavy upwind auto-trim should pull significantly more cunningham than light air',
  );
  assert.ok(
    heavyUpwind.controls.sprit > lightUpwind.controls.sprit + 0.2,
    'Heavy upwind auto-trim should pull firmer sprit halyard than light air',
  );
  assert.ok(
    heavyUpwind.controls.outhaul > lightUpwind.controls.outhaul + 0.25,
    'Heavy upwind auto-trim should pull much flatter outhaul than light air',
  );
  assert.ok(
    heavyUpwind.controls.vang > heavyDownwind.controls.vang + 0.2,
    'Auto-trim should ease vang downwind to prevent death-rolls and open twist',
  );
  assert.ok(
    heavyDownwind.controls.outhaul < 0.35 && heavyDownwind.controls.cunningham < 0.15,
    'Downwind auto-trim should ease outhaul and cunningham for full sail power',
  );
});

test('wave field scales amplitude and slope linearly with waveHeightM and induces hull pitch in coastal chop', () => {
  const flatH = Math.abs(sampleWaveHeight(12, -24, 3.2, 0.05));
  const chopH = Math.abs(sampleWaveHeight(12, -24, 3.2, 1.5));
  assert.ok(chopH > flatH * 20, `Expected 1.5m chop height (${chopH}) >> 0.05m flat (${flatH})`);

  const flatSlope = sampleWaveSlope(12, -24, 3.2, 0.05);
  const chopSlope = sampleWaveSlope(12, -24, 3.2, 1.5);
  const flatMag = Math.hypot(flatSlope.dhdx, flatSlope.dhdz);
  const chopMag = Math.hypot(chopSlope.dhdx, chopSlope.dhdz);
  assert.ok(chopMag > flatMag * 20, 'Coastal chop slope gradient should scale directly with waveHeightM');

  const flatSetup = makeSetup({ waveHeightM: 0.05, baseWindKnots: 13 });
  const chopSetup = makeSetup({ waveHeightM: 1.4, baseWindKnots: 13 });
  const inputs = createEmptyInputs();
  const sFlat = createInitialBoatState(flatSetup);
  const sChop = createInitialBoatState(chopSetup);
  let maxPitchDiff = 0;
  for (let i = 0; i < 160; i++) {
    stepDinghyPhysics(sFlat, flatSetup, inputs, 0.025, { enableDynamicWind: false });
    stepDinghyPhysics(sChop, chopSetup, inputs, 0.025, { enableDynamicWind: false });
    maxPitchDiff = Math.max(maxPitchDiff, Math.abs(sChop.pitchAngle - sFlat.pitchAngle));
  }
  assert.ok(maxPitchDiff > 0.06, `Expected significant pitch motion in 1.4m chop, got max diff ${maxPitchDiff.toFixed(3)} rad`);
});

test('Olympic Triangle course progresses through all 5 legs and finishes cleanly across the Finish Line', () => {
  const setup = makeSetup({ courseMode: 'olympic' });
  const state = createInitialBoatState(setup);
  const inputs = createEmptyInputs();

  assert.equal(state.racePhase, 'prestart');
  assert.equal(state.startCountdownSec, 300);
  assert.equal(state.classFlagUp, true);
  assert.equal(state.totalLegs, OLYMPIC_TRIANGLE_LEGS.length);
  assert.equal(state.activeLegIndex, 0);
  assert.equal(state.raceFinished, false);

  jumpStartCountdown(state, 0);
  assert.equal(state.racePhase, 'racing');
  assert.equal(state.isOcs, false);

  let finishCrossed = false;
  for (let legIdx = 0; legIdx < OLYMPIC_TRIANGLE_LEGS.length; legIdx++) {
    const mark = COURSE_MARKS[OLYMPIC_TRIANGLE_LEGS[legIdx].markIndex];
    state.x = mark.x;
    state.z = mark.z;
    const res = stepDinghyPhysics(state, setup, inputs, 0.025, { enableDynamicWind: false });
    if (legIdx === OLYMPIC_TRIANGLE_LEGS.length - 2) {
      assert.equal(state.finishFlagUp, true, 'Final leg to Finish Line should raise Finish Flag on Committee Boat');
    }
    if (res.crossedFinish) {
      finishCrossed = true;
    }
    assert.equal(state.marksRounded, legIdx + 1);
  }

  assert.equal(finishCrossed, true, 'Crossing Finish Line on final leg should signal crossedFinish');
  assert.equal(state.racePhase, 'finished');
  assert.equal(state.raceFinished, true, 'Completing leg 5 should mark raceFinished');
  assert.ok(state.raceFinishTimeSec !== null && state.raceFinishTimeSec > 0);
});

test('fleet junior competitors respect <=55kg / <=155cm bounds, sail upwind cleanly, and scale by difficulty', () => {
  const runFleetForDifficulty = (fleetDifficulty: 'beginner' | 'intermediate' | 'expert') => {
    const setup = makeSetup({
      courseMode: 'fleet',
      fleetDifficulty,
      baseWindKnots: 13,
      waveHeightM: 0.55,
    });
    const competitors = createFleetCompetitors(setup);
    assert.equal(competitors.length, 5, 'Fleet mode should spawn 5 fleet competitors');
    for (const comp of competitors) {
      assert.ok(comp.setup.weightKg <= 55 && comp.setup.heightCm <= 155, 'Junior fleet competitors must obey max 55 kg / 155 cm limits');
      assert.ok(
        comp.state.z > START_FINISH_LINE.z,
        `Fleet competitor should spawn leeward of start line (z=${comp.state.z.toFixed(1)} > ${START_FINISH_LINE.z})`,
      );
      jumpStartCountdown(comp.state, 0);
    }

    for (let step = 0; step < 360; step++) {
      for (const comp of competitors) {
        stepFleetCompetitor(comp, setup, 0.05, false);
      }
    }
    const avgDistToMark1 =
      competitors.reduce((sum, c) => sum + c.state.distanceToMarkM, 0) / competitors.length;
    const avgSpeed =
      competitors.reduce((sum, c) => sum + c.state.speedKnots, 0) / competitors.length;
    return { competitors, avgDistToMark1, avgSpeed, setup };
  };

  const beg = runFleetForDifficulty('beginner');
  const int = runFleetForDifficulty('intermediate');
  const exp = runFleetForDifficulty('expert');

  assert.ok(beg.avgSpeed > 2.2, `Beginner fleet boats should sail cleanly forward without stalling, got ${beg.avgSpeed.toFixed(2)} kts`);
  assert.ok(
    exp.avgDistToMark1 < int.avgDistToMark1 && int.avgDistToMark1 < beg.avgDistToMark1,
    `Expected Expert (${exp.avgDistToMark1.toFixed(1)}m) < Intermediate (${int.avgDistToMark1.toFixed(1)}m) < Beginner (${beg.avgDistToMark1.toFixed(1)}m) distance to Mark 1`,
  );

  const playerState = createInitialBoatState(exp.setup);
  jumpStartCountdown(playerState, 0);
  const standings = computeFleetStandings(playerState, exp.competitors);
  assert.equal(standings.length, 6);
  assert.equal(standings[0].rank, 1);
  assert.equal(standings[5].rank, 6);
  assert.ok(playerState.raceRank >= 1 && playerState.raceRank <= 6);
});

test('rudderless sail-trim CE/CLR steering: sheeting IN heads up and easing OUT bears away on both tacks', () => {
  const setup = makeSetup({ weightKg: 42, baseWindKnots: 13, waveHeightM: 0.05 });

  const stbdSheetIn = runSteps(
    setup,
    (s) => {
      s.heading = (285 * Math.PI) / 180;
      s.vx = Math.sin(s.heading) * 2.5;
      s.vz = -Math.cos(s.heading) * 2.5;
      s.controls.mainsheet = 0.96;
      s.controls.centreboard = 0.95;
      s.body.lateral = 0.65;
    },
    120,
  );
  const stbdSheetOut = runSteps(
    setup,
    (s) => {
      s.heading = (285 * Math.PI) / 180;
      s.vx = Math.sin(s.heading) * 2.5;
      s.vz = -Math.cos(s.heading) * 2.5;
      s.controls.mainsheet = 0.08;
      s.controls.centreboard = 0.95;
      s.body.lateral = 0.65;
    },
    120,
  );

  assert.ok(
    Math.abs(stbdSheetIn.twaDeg) < 62,
    `Starboard tack sheeting IN with no rudder should head UP into wind (|TWA| < 62°), got ${Math.abs(stbdSheetIn.twaDeg).toFixed(1)}°`,
  );
  assert.ok(
    Math.abs(stbdSheetOut.twaDeg) > 88,
    `Starboard tack easing OUT with no rudder should bear AWAY from wind (|TWA| > 88°), got ${Math.abs(stbdSheetOut.twaDeg).toFixed(1)}°`,
  );

  const portSheetIn = runSteps(
    setup,
    (s) => {
      s.heading = (75 * Math.PI) / 180;
      s.vx = Math.sin(s.heading) * 2.5;
      s.vz = -Math.cos(s.heading) * 2.5;
      s.controls.mainsheet = 0.96;
      s.controls.centreboard = 0.95;
      s.body.lateral = -0.65;
    },
    120,
  );
  const portSheetOut = runSteps(
    setup,
    (s) => {
      s.heading = (75 * Math.PI) / 180;
      s.vx = Math.sin(s.heading) * 2.5;
      s.vz = -Math.cos(s.heading) * 2.5;
      s.controls.mainsheet = 0.08;
      s.controls.centreboard = 0.95;
      s.body.lateral = -0.65;
    },
    120,
  );

  assert.ok(
    Math.abs(portSheetIn.twaDeg) < 62,
    `Port tack sheeting IN with no rudder should head UP into wind (|TWA| < 62°), got ${Math.abs(portSheetIn.twaDeg).toFixed(1)}°`,
  );
  assert.ok(
    Math.abs(portSheetOut.twaDeg) > 88,
    `Port tack easing OUT with no rudder should bear AWAY from wind (|TWA| > 88°), got ${Math.abs(portSheetOut.twaDeg).toFixed(1)}°`,
  );
});

test('rudderless heel & CLR weight steering: leeward heel heads UP and windward heel bears AWAY', () => {
  const setup = makeSetup({ weightKg: 44, heightCm: 146, baseWindKnots: 12, waveHeightM: 0.05 });

  const leewardHeel = runSteps(
    setup,
    (s) => {
      s.heading = (285 * Math.PI) / 180;
      s.vx = Math.sin(s.heading) * 2.5;
      s.vz = -Math.cos(s.heading) * 2.5;
      s.controls.mainsheet = 0.52;
      s.controls.centreboard = 0.85;
      s.body.lateral = -0.35;
    },
    120,
  );

  const windwardHeel = runSteps(
    setup,
    (s) => {
      s.heading = (285 * Math.PI) / 180;
      s.vx = Math.sin(s.heading) * 2.5;
      s.vz = -Math.cos(s.heading) * 2.5;
      s.controls.mainsheet = 0.52;
      s.controls.centreboard = 0.85;
      s.body.lateral = 1.0;
    },
    120,
  );

  assert.ok(
    leewardHeel.heelAngle < -0.15 && Math.abs(leewardHeel.twaDeg) < 62,
    `Leeward heel should create weather helm and head UP, got heel=${leewardHeel.heelAngle.toFixed(2)}, |TWA|=${Math.abs(leewardHeel.twaDeg).toFixed(1)}°`,
  );
  assert.ok(
    windwardHeel.heelAngle > 0.06 && Math.abs(windwardHeel.twaDeg) > 84,
    `Windward heel should create lee helm and bear AWAY, got heel=${windwardHeel.heelAngle.toFixed(2)}, |TWA|=${Math.abs(windwardHeel.twaDeg).toFixed(1)}°`,
  );
  assert.ok(
    Math.abs(windwardHeel.twaDeg) - Math.abs(leewardHeel.twaDeg) > 28,
    `Weight/heel steering spread should exceed 28°, got ${(Math.abs(windwardHeel.twaDeg) - Math.abs(leewardHeel.twaDeg)).toFixed(1)}°`,
  );
});

test('raising daggerboard and shifting weight aft moves CLR aft (more lee helm than board down + weight forward)', () => {
  const setup = makeSetup({ weightKg: 42, baseWindKnots: 12, waveHeightM: 0.05 });

  const clrForward = runSteps(
    setup,
    (s) => {
      s.heading = (285 * Math.PI) / 180;
      s.vx = Math.sin(s.heading) * 2.5;
      s.vz = -Math.cos(s.heading) * 2.5;
      s.controls.mainsheet = 0.55;
      s.controls.centreboard = 1.0;
      s.body.lateral = 0.5;
      s.body.foreAft = 0.7;
    },
    80,
  );

  const clrAft = runSteps(
    setup,
    (s) => {
      s.heading = (285 * Math.PI) / 180;
      s.vx = Math.sin(s.heading) * 2.5;
      s.vz = -Math.cos(s.heading) * 2.5;
      s.controls.mainsheet = 0.55;
      s.controls.centreboard = 0.2;
      s.body.lateral = 0.5;
      s.body.foreAft = -0.7;
    },
    80,
  );

  assert.ok(
    Math.abs(clrAft.twaDeg) > Math.abs(clrForward.twaDeg) + 4,
    `Board up + weight aft should bear further away than board down + weight forward (aft=${Math.abs(clrAft.twaDeg).toFixed(1)}° vs fwd=${Math.abs(clrForward.twaDeg).toFixed(1)}°)`,
  );
});

test('direct HUD rudderTarget steers smoothly and auto-centers cleanly to 0 on release', () => {
  const setup = makeSetup({ baseWindKnots: 12, waveHeightM: 0.05 });
  const state = createInitialBoatState(setup);
  const inputs = createEmptyInputs();
  inputs.rudderTarget = 0.85;
  for (let i = 0; i < 30; i++) {
    stepDinghyPhysics(state, setup, inputs, 0.025, { enableDynamicWind: false });
  }
  assert.ok(state.rudderAngle > 0.45, `Expected positive rudder angle while holding starboard target, got ${state.rudderAngle.toFixed(3)}`);

  inputs.rudderTarget = null;
  for (let i = 0; i < 40; i++) {
    stepDinghyPhysics(state, setup, inputs, 0.025, { enableDynamicWind: false });
  }
  assert.ok(Math.abs(state.rudderAngle) < 0.02, `Expected rudder to cleanly center to 0 on release, got ${state.rudderAngle.toFixed(4)}`);
});

test('solid collision stops boat from clipping through Martello Island and Granite Skerry Reef', () => {
  const setup = makeSetup({ baseWindKnots: 13, waveHeightM: 0.05 });
  const state = createInitialBoatState(setup);

  const reef = GRANITE_SKERRY_REEFS[0];
  state.x = reef.x + 11.5;
  state.z = reef.z;
  state.heading = (270 * Math.PI) / 180;
  state.vx = -3.8;
  state.vz = 0;

  let hitDetected = false;
  const inputs = createEmptyInputs();
  for (let i = 0; i < 40; i++) {
    const col = stepDinghyPhysics(state, setup, inputs, 0.025, { enableDynamicWind: false });
    if (col.hitRocks) {
      hitDetected = true;
      break;
    }
  }
  assert.equal(hitDetected, true, 'Approaching granite skerry reef should register hitRocks collision');
  assert.ok(state.x > reef.x + 6.5, `Boat must stay outside rock radius without clipping inside (got x=${state.x.toFixed(2)})`);

  const islandState = createInitialBoatState(setup);
  islandState.x = MARTELLO_ISLAND_SPEC.x;
  islandState.z = MARTELLO_ISLAND_SPEC.z;
  const islandCol = resolveDinghyCollisions(islandState, 0);
  assert.equal(islandCol.hitRocks, true, 'Boat overlapping Martello Island should register hitRocks');

  clearDinghyFromHazard(islandState, 'rocks', islandCol.normalX, islandCol.normalZ);
  assert.equal(islandState.vx, 0);
  assert.equal(islandState.isCapsized, false);
});

test('solid collision blocks clipping through moving Humber Safety RIB and clears safely', () => {
  const setup = makeSetup({ baseWindKnots: 12, waveHeightM: 0.05 });
  const state = createInitialBoatState(setup);
  const worldTimeSec = 10.5;
  const rib = sampleSafetyRibKinematics(worldTimeSec);

  const rgtX = Math.cos(rib.heading);
  const rgtZ = Math.sin(rib.heading);
  state.x = rib.x + rgtX * 1.4;
  state.z = rib.z + rgtZ * 1.4;
  state.vx = -rgtX * 3.2;
  state.vz = -rgtZ * 3.2;

  const col = stepDinghyPhysics(state, setup, createEmptyInputs(), 0.025, {
    enableDynamicWind: false,
    worldTimeSec,
  });

  assert.equal(col.hitSafetyRib, true, 'Contacting moving Safety RIB should register hitSafetyRib collision');
  const postDist = Math.hypot(state.x - rib.x, state.z - rib.z);
  assert.ok(postDist >= 1.75, `Boat should be pushed cleanly outside Safety RIB collar (dist=${postDist.toFixed(2)}m)`);

  clearDinghyFromHazard(state, 'safetyRib', col.normalX, col.normalZ);
  const clearedDist = Math.hypot(state.x - rib.x, state.z - rib.z);
  assert.ok(clearedDist > 6.5, `Recovery should place dinghy safely clear of RIB (dist=${clearedDist.toFixed(2)}m)`);
});

test('staying capsized accumulates capsizeDurationSec past WIPEOUT threshold and resets on righting', () => {
  const setup = makeSetup({ weightKg: 32, baseWindKnots: 20 });
  const state = createInitialBoatState(setup);
  state.isCapsized = true;
  state.heelAngle = 1.4;
  const inputs = createEmptyInputs();

  for (let i = 0; i < 140; i++) {
    stepDinghyPhysics(state, setup, inputs, 0.025, { enableDynamicWind: false });
  }
  assert.equal(state.isCapsized, true);
  assert.ok(state.capsizeDurationSec >= 3.4, `Expected sustained capsize duration >= 3.4s, got ${state.capsizeDurationSec.toFixed(2)}s`);

  rightCapsizedBoat(state);
  assert.equal(state.isCapsized, false);
  assert.equal(state.capsizeDurationSec, 0);
});

test('gybing downwind with a slack mainsheet and no tug triggers transom-corner gybe snag', () => {
  const setup = makeSetup({ baseWindKnots: 13, waveHeightM: 0.05 });
  const state = createInitialBoatState(setup);
  state.heading = (205 * Math.PI) / 180;
  state.vx = Math.sin(state.heading) * 2.6;
  state.vz = -Math.cos(state.heading) * 2.6;
  state.boomAngle = -0.9;
  state.prevBoomSide = -1;
  state.controls.mainsheet = 0.14;
  state.sheetTugTimerSec = 0;

  const inputs = createEmptyInputs();
  inputs.steerLeft = true;
  let snagged = false;
  for (let i = 0; i < 120; i++) {
    const res = stepDinghyPhysics(state, setup, inputs, 0.025, { enableDynamicWind: false });
    if (res.hitGybeSnag) {
      snagged = true;
      break;
    }
  }
  assert.equal(snagged, true, 'Slack downwind gybe without sheet tug should catch on transom corner');

  clearGybeSnag(state);
  assert.ok(state.controls.mainsheet >= 0.36);
  assert.ok(state.sheetTugTimerSec > 1.0);
});

test('giving mainsheet an extra tug during downwind gybe clears transom corner without snagging', () => {
  const setup = makeSetup({ baseWindKnots: 13, waveHeightM: 0.05 });
  const state = createInitialBoatState(setup);
  state.heading = (205 * Math.PI) / 180;
  state.vx = Math.sin(state.heading) * 2.6;
  state.vz = -Math.cos(state.heading) * 2.6;
  state.boomAngle = -0.9;
  state.prevBoomSide = -1;
  state.controls.mainsheet = 0.14;

  const inputs = createEmptyInputs();
  inputs.steerLeft = true;
  inputs.sheetIn = true;
  let snagged = false;
  for (let i = 0; i < 120; i++) {
    const res = stepDinghyPhysics(state, setup, inputs, 0.025, { enableDynamicWind: false });
    if (res.hitGybeSnag) {
      snagged = true;
    }
  }
  assert.equal(snagged, false, 'Tugging mainsheet while gybing should prevent transom-corner snag');
});

test('RRS Rule 26 5-4-1-0 sequence triggers exact flag states and horn signals', () => {
  const setup = makeSetup({ courseMode: 'fleet', baseWindKnots: 12, waveHeightM: 0.05 });
  const state = createInitialBoatState(setup);
  const inputs = createEmptyInputs();

  const sig5 = stepDinghyPhysics(state, setup, inputs, 0.025, { enableDynamicWind: false }).rule26Signal;
  assert.equal(sig5?.id, 'warning_5');
  assert.equal(sig5?.sound, 'short');
  assert.equal(state.classFlagUp, true);
  assert.equal(state.prepFlagUp, false);

  jumpStartCountdown(state, 240.02);
  const sig4 = stepDinghyPhysics(state, setup, inputs, 0.04, { enableDynamicWind: false }).rule26Signal;
  assert.equal(sig4?.id, 'prep_4');
  assert.equal(sig4?.sound, 'short');
  assert.equal(state.classFlagUp, true);
  assert.equal(state.prepFlagUp, true);

  jumpStartCountdown(state, 60.02);
  const sig1 = stepDinghyPhysics(state, setup, inputs, 0.04, { enableDynamicWind: false }).rule26Signal;
  assert.equal(sig1?.id, 'one_min_1');
  assert.equal(sig1?.sound, 'long');
  assert.equal(state.classFlagUp, true);
  assert.equal(state.prepFlagUp, false);

  jumpStartCountdown(state, 0.02);
  state.z = START_FINISH_LINE.z + 12;
  const sig0 = stepDinghyPhysics(state, setup, inputs, 0.04, { enableDynamicWind: false }).rule26Signal;
  assert.equal(sig0?.id, 'start_0');
  assert.equal(sig0?.sound, 'short');
  assert.equal(state.racePhase, 'racing');
  assert.equal(state.classFlagUp, false);
  assert.equal(state.isOcs, false);
});

test('OCS over-early detection triggers recall signal, blocks Mark 1 rounding, and clears after dipping back', () => {
  const setup = makeSetup({ courseMode: 'olympic', baseWindKnots: 12, waveHeightM: 0.05 });
  const state = createInitialBoatState(setup);
  const inputs = createEmptyInputs();

  state.x = 0;
  state.z = START_FINISH_LINE.z - 6;
  const ocsSig = jumpStartCountdown(state, 0);
  assert.equal(ocsSig?.id, 'ocs_recall');
  assert.equal(ocsSig?.sound, 'recall');
  assert.equal(state.isOcs, true);

  state.x = COURSE_MARKS[0].x;
  state.z = COURSE_MARKS[0].z;
  stepDinghyPhysics(state, setup, inputs, 0.025, { enableDynamicWind: false });
  assert.equal(state.marksRounded, 0, 'OCS boat must not score Mark 1 until dipping below the start line');

  state.x = 0;
  state.z = START_FINISH_LINE.z + 3;
  stepDinghyPhysics(state, setup, inputs, 0.025, { enableDynamicWind: false });
  assert.equal(state.isOcs, false, 'Dipping back below the start line should clear OCS');
});

test('solid collision stops boat from clipping through Committee Boat and Pin-End Line RIB', () => {
  const setup = makeSetup({ courseMode: 'fleet', baseWindKnots: 12, waveHeightM: 0.05 });

  const cbState = createInitialBoatState(setup);
  cbState.x = COMMITTEE_BOAT_SPEC.x;
  cbState.z = COMMITTEE_BOAT_SPEC.z;
  const cbCol = resolveDinghyCollisions(cbState, 0);
  assert.equal(cbCol.hitSafetyRib, true);
  assert.equal(cbCol.obstacleLabel, 'Committee Boat');

  const pinRibState = createInitialBoatState(setup);
  pinRibState.x = PIN_END_RIB_SPEC.x;
  pinRibState.z = PIN_END_RIB_SPEC.z;
  const pinCol = resolveDinghyCollisions(pinRibState, 0);
  assert.equal(pinCol.hitSafetyRib, true);
  assert.equal(pinCol.obstacleLabel, 'Pin-End Line RIB');
});
