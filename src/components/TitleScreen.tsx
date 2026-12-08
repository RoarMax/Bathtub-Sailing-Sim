/**
 * @file TitleScreen.tsx
 * @author Ruaidhrí Maxwell
 *
 * First coding project note:
 * I kept the start overlay pinned to the left third over a calm dark gradient scrim so
 * you can watch the 2.31m Bathtub pram dinghy sailing live across the sunlit bay on the right!
 * Built around a single 3.50 m² unstayed sprit rig and junior weight/height bounds (max 55 kg / 155 cm).
 */

import React from 'react';
import {
  CourseMode,
  DINGHY_RIG_SPECS,
  FleetDifficulty,
  SailorGender,
  SailorSetup,
} from '../sim/dinghyTypes';
import { computeMaxHikingLeverM, computeMaxSailorRightingMomentNm } from '../sim/dinghyPhysics';

interface TitleScreenProps {
  setup: SailorSetup;
  onSetupChange: (next: SailorSetup) => void;
  onLaunch: () => void;
}

const COURSE_OPTIONS: Array<{ id: CourseMode; label: string; sub: string }> = [
  { id: 'practice', label: 'Practice', sub: 'Open loop' },
  { id: 'olympic', label: 'Olympic', sub: '5-leg triangle' },
  { id: 'fleet', label: 'Fleet Race', sub: 'vs 5 boats' },
];

const DIFFICULTY_OPTIONS: Array<{ id: FleetDifficulty; label: string }> = [
  { id: 'beginner', label: 'Beginner' },
  { id: 'intermediate', label: 'Intermediate' },
  { id: 'expert', label: 'Expert' },
];

function describeWaveState(waveHeightM: number): string {
  if (waveHeightM <= 0.2) return 'Flat Lake';
  if (waveHeightM <= 0.55) return 'Light Chop';
  if (waveHeightM <= 1.0) return 'Open-Water Chop';
  return 'Steep Sea';
}

export const TitleScreen: React.FC<TitleScreenProps> = ({ setup, onSetupChange, onLaunch }) => {
  const activeRig = DINGHY_RIG_SPECS[setup.rigClass];
  const maxLeverM = computeMaxHikingLeverM(setup.heightCm);
  const maxRmNm = Math.round(computeMaxSailorRightingMomentNm(setup.weightKg, setup.heightCm));
  const [idealMin, idealMax] = activeRig.idealWeightRangeKg;
  const weightFit =
    setup.weightKg < idealMin
      ? 'Light for breeze'
      : setup.weightKg > idealMax
        ? 'Heavy-air helm'
        : 'Ideal junior band';

  return (
    <div className="fixed inset-0 z-20 pointer-events-none flex flex-col justify-between p-3 md:px-6 md:py-4">
      {/* Calm left-side dark scrim keeping controls legible while right 55% showcases the 3D regatta bay */}
      <div
        className="fixed inset-y-0 left-0 w-full md:w-[560px] pointer-events-none"
        style={{
          background:
            'linear-gradient(90deg, rgba(8, 19, 31, 0.94) 0%, rgba(8, 19, 31, 0.82) 72%, rgba(8, 19, 31, 0) 100%)',
        }}
      />

      {/* Main Left-Third Title & Junior Sailor / Sea-State Configurator */}
      <div className="relative z-10 max-w-[462px] w-full pointer-events-auto my-auto flex flex-col gap-2">
        {/* Pram-Bow Sprit Sail Emblem + Title Lockup */}
        <div className="flex items-center gap-3">
          <svg viewBox="0 0 56 56" className="w-11 h-11 shrink-0" aria-hidden="true">
            <rect x="2" y="2" width="52" height="52" rx="10" fill="#0d2238" stroke="#38bdf8" strokeOpacity="0.45" strokeWidth="1.5" />
            {/* Quadrilateral sprit sail */}
            <polygon points="16,38 16,18 41,11 40,38" fill="#f8fafc" />
            {/* Diagonal sprit pole */}
            <line x1="16" y1="31" x2="41" y2="11" stroke="#f59e0b" strokeWidth="2.2" strokeLinecap="round" />
            {/* Flat-bow pram bathtub hull */}
            <polygon points="11,40 44,40 41,45 14,45" fill="#38bdf8" />
            <path d="M 10 47 Q 28 50 46 46" fill="none" stroke="#93c5fd" strokeWidth="1.8" strokeLinecap="round" />
          </svg>
          <div>
            <h1 className="font-display text-[28px] md:text-[32px] font-bold tracking-tight text-white leading-[1.02] hud-text-shadow">
              BATHTUB SAILING SIM
            </h1>
            <p className="text-xs text-sky-200/85 mt-1">
              By <span className="text-amber-300 font-semibold">Ruaidhrí Maxwell</span> · 2.31m Pram-Bow Junior Dinghy Simulator
            </p>
          </div>
        </div>

        {/* Course Mode & Competitor Skill Selector */}
        <section aria-label="Course Mode Selection" className="flex flex-col gap-1">
          <div className="flex items-baseline justify-between">
            <span className="text-[11px] font-semibold tracking-wider uppercase text-slate-300">
              Course &amp; Format
            </span>
            <span className="text-[11px] font-mono-num text-sky-300">
              {setup.courseMode === 'practice'
                ? 'Endless Marks'
                : setup.courseMode === 'olympic'
                  ? 'Solo 5-Leg Olympic'
                  : `6-Boat Fleet · ${setup.fleetDifficulty}`}
            </span>
          </div>
          <div className="grid grid-cols-3 gap-2">
            {COURSE_OPTIONS.map((opt) => {
              const selected = setup.courseMode === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => onSetupChange({ ...setup, courseMode: opt.id })}
                  aria-pressed={selected}
                  className={`py-1.5 px-2.5 rounded-lg text-left transition-colors border cursor-pointer focus-visible:outline-2 focus-visible:outline-amber-400 ${
                    selected
                      ? 'bg-[#12314f] border-sky-400 text-white'
                      : 'bg-[#0b1b2c]/90 border-slate-700/70 text-slate-300 hover:border-slate-500 hover:text-white'
                  }`}
                >
                  <div className="font-display text-base font-bold leading-tight whitespace-nowrap">
                    {opt.label}
                  </div>
                  <div className="text-[10px] text-slate-300 whitespace-nowrap">
                    {opt.sub}
                  </div>
                </button>
              );
            })}
          </div>

          {setup.courseMode === 'fleet' && (
            <div className="grid grid-cols-3 gap-1.5 pt-0.5" role="group" aria-label="Competitor Skill Level">
              {DIFFICULTY_OPTIONS.map((diff) => {
                const selected = setup.fleetDifficulty === diff.id;
                return (
                  <button
                    key={diff.id}
                    type="button"
                    onClick={() => onSetupChange({ ...setup, fleetDifficulty: diff.id })}
                    aria-pressed={selected}
                    className={`py-1 px-2 rounded-md text-xs font-semibold transition-colors border cursor-pointer whitespace-nowrap ${
                      selected
                        ? 'bg-amber-500 text-slate-950 border-amber-400'
                        : 'bg-[#0b1b2c]/90 text-slate-300 border-slate-700/70 hover:text-white'
                    }`}
                  >
                    {diff.label}
                  </button>
                );
              })}
            </div>
          )}
        </section>

        {/* Single One-Design Pram Class Spec Summary */}
        <section aria-label="One-Design Pram Dinghy Specifications" className="flex flex-col gap-1">
          <div className="flex items-baseline justify-between">
            <span className="text-[11px] font-semibold tracking-wider uppercase text-slate-300">
              One-Design Sprit Rig
            </span>
            <span className="text-[11px] font-mono-num text-amber-400">
              {activeRig.sailAreaM2.toFixed(2)} m² ({activeRig.sailAreaSqFt.toFixed(1)} sq ft) · Mast {activeRig.mastHeightM.toFixed(2)}m
            </span>
          </div>
          <div className="rounded-lg bg-[#0d2238]/92 border border-amber-400/50 px-3 py-2 flex items-center justify-between gap-2">
            <div>
              <div className="font-display text-base font-bold text-white leading-tight">
                2.31m × 1.13m Hard-Chine Pram Hull
              </div>
              <div className="text-[10px] text-slate-300 mt-0.5">
                35 kg hull · 3 buoyancy bags · tethered scoop bailers · vertical daggerboard
              </div>
            </div>
            <div className="text-right shrink-0 font-mono-num">
              <div className="text-xs font-bold text-amber-300">{activeRig.label}</div>
              <div className="text-[10px] text-sky-300">4:1 Sheet</div>
            </div>
          </div>
        </section>

        {/* Junior Sailor Gender Toggle */}
        <section aria-label="Sailor Selection" className="flex flex-col gap-1">
          <div className="flex items-baseline justify-between">
            <span className="text-[11px] font-semibold tracking-wider uppercase text-slate-300">
              Junior Helm
            </span>
            <span className="text-[10px] text-sky-300/90">
              Max 55 kg · Max 155 cm
            </span>
          </div>
          <div className="grid grid-cols-2 gap-2">
            {(
              [
                { id: 'female', label: 'Female' },
                { id: 'male', label: 'Male' },
              ] as Array<{ id: SailorGender; label: string }>
            ).map((g) => {
              const selected = setup.gender === g.id;
              return (
                <button
                  key={g.id}
                  type="button"
                  data-testid={`title-gender-${g.id}`}
                  aria-pressed={selected}
                  onClick={() => onSetupChange({ ...setup, gender: g.id })}
                  className={`py-1.5 px-2 rounded-lg text-xs font-semibold border cursor-pointer transition-colors ${
                    selected
                      ? 'bg-[#12314f] border-sky-400 text-white'
                      : 'bg-[#0b1b2c]/90 border-slate-700/70 text-slate-300 hover:text-white'
                  }`}
                >
                  {g.label}
                </button>
              );
            })}
          </div>
        </section>

        {/* Junior Sailor Weight, Height, Wind & Open-Water Chop Sliders */}
        <section
          aria-label="Sailor, Wind, and Sea State Configuration"
          className="flex flex-col gap-1.5 pt-1 border-t border-slate-700/60"
        >
          {/* Weight Slider (max 55 kg) */}
          <div>
            <div className="flex items-baseline justify-between mb-0.5">
              <label htmlFor="setup-weight" className="text-[11px] font-semibold uppercase tracking-wider text-slate-200">
                Sailor Weight
              </label>
              <span className="text-[11px] font-mono-num font-semibold text-white">
                {setup.weightKg} kg · <span className="text-sky-300 font-normal">{weightFit}</span>
              </span>
            </div>
            <input
              id="setup-weight"
              type="range"
              min={28}
              max={55}
              step={1}
              value={setup.weightKg}
              onChange={(e) => onSetupChange({ ...setup, weightKg: Number(e.target.value) })}
              className="w-full marine-slider"
            />
          </div>

          {/* Height Slider (max 155 cm) */}
          <div>
            <div className="flex items-baseline justify-between mb-0.5">
              <label htmlFor="setup-height" className="text-[11px] font-semibold uppercase tracking-wider text-slate-200">
                Sailor Height
              </label>
              <span className="text-[11px] font-mono-num font-semibold text-white">
                {setup.heightCm} cm · <span className="text-slate-300 font-normal">{maxLeverM.toFixed(2)}m · {maxRmNm} N·m</span>
              </span>
            </div>
            <input
              id="setup-height"
              type="range"
              min={115}
              max={155}
              step={1}
              value={setup.heightCm}
              onChange={(e) => onSetupChange({ ...setup, heightCm: Number(e.target.value) })}
              className="w-full marine-slider"
            />
          </div>

          {/* Wind Speed Slider */}
          <div>
            <div className="flex items-baseline justify-between mb-0.5">
              <label htmlFor="setup-wind" className="text-[11px] font-semibold uppercase tracking-wider text-slate-200">
                Base Wind
              </label>
              <span className="text-[11px] font-mono-num font-semibold text-sky-300">
                {setup.baseWindKnots} kts
              </span>
            </div>
            <input
              id="setup-wind"
              type="range"
              min={5}
              max={22}
              step={1}
              value={setup.baseWindKnots}
              onChange={(e) => onSetupChange({ ...setup, baseWindKnots: Number(e.target.value) })}
              className="w-full marine-slider"
            />
          </div>

          {/* Waves / Open-Water Chop Slider */}
          <div>
            <div className="flex items-baseline justify-between mb-0.5">
              <label htmlFor="setup-waves" className="text-[11px] font-semibold uppercase tracking-wider text-slate-200">
                Open-Water Chop
              </label>
              <span className="text-[11px] font-mono-num font-semibold text-amber-300">
                {setup.waveHeightM.toFixed(2)} m · {describeWaveState(setup.waveHeightM)}
              </span>
            </div>
            <input
              id="setup-waves"
              type="range"
              min={0.05}
              max={1.6}
              step={0.05}
              value={setup.waveHeightM}
              onChange={(e) => onSetupChange({ ...setup, waveHeightM: Number(e.target.value) })}
              className="w-full marine-slider"
            />
            <div className="flex justify-between text-[10px] text-slate-400">
              <span>0.05m Flat</span>
              <span>0.65m Chop</span>
              <span>1.60m Steep Swell</span>
            </div>
          </div>
        </section>

        {/* Primary Launch Action */}
        <div className="pt-0.5 flex items-center gap-3">
          <button
            type="button"
            data-start="true"
            onClick={onLaunch}
            className="flex-1 py-2 px-6 rounded-lg bg-amber-500 hover:bg-amber-400 active:bg-amber-600 text-slate-950 font-display text-2xl font-bold tracking-wide uppercase transition-colors cursor-pointer shadow-lg focus-visible:outline-2 focus-visible:outline-white whitespace-nowrap"
          >
            {setup.courseMode === 'fleet'
              ? 'Start Fleet Race'
              : setup.courseMode === 'olympic'
                ? 'Start Olympic Course'
                : 'Launch Bathtub'}
          </button>
        </div>

        {/* Unbranded Independent Project Notice */}
        <p
          data-testid="trademark-disclaimer"
          className="text-[10px] leading-[1.3] text-slate-300/85 bg-[#071320]/85 border border-slate-700/60 rounded-lg px-2.5 py-1.5"
        >
          Bathtub Sailing Sim is an independent, unbranded physics-based open-water simulator for a 2.31m pram-bow junior racing dinghy (3.50 m² sprit sail, 3 buoyancy bags, daggerboard, scoop bailers). Unofficial, non-commercial project not affiliated with any sailing class association.
        </p>
      </div>

      {/* Bottom Safe-Margin Flat Control Hint */}
      <div className="relative z-10 text-[11px] text-slate-200/90 font-mono-num hud-text-shadow truncate">
        A/D or ←/→ Rudder · W/S 4:1 Sheet · Q/E Vang · Z/X Sprit · C/V Outhaul · U/O Cunn · R/F Board · G Bail · I/J/K/L Hike · Space Center · B Cam
      </div>
    </div>
  );
};
