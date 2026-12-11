import { create } from 'zustand';
import type {
  PaperHitPoint,
  RangeDistanceM,
  TargetLayoutId,
  VirtualShotRecord,
} from '../types/simulation';

export type CaliberProfile = '9mm' | '40sw' | '22lr';

export interface BallisticOffsetResult {
  dxMm: number;
  dyMm: number;
  dropMm: number;
  velocityFps: number;
}

const CALIBER_BALLISTICS: Record<
  CaliberProfile,
  { velocityMs: number; velocityFps: number; sightHeightMm: number; label: string }
> = {
  '9mm': { velocityMs: 350, velocityFps: 1150, sightHeightMm: 22, label: '9mm 124gr FMJ' },
  '40sw': { velocityMs: 315, velocityFps: 1030, sightHeightMm: 23, label: '.40 S&W 180gr' },
  '22lr': { velocityMs: 326, velocityFps: 1070, sightHeightMm: 18, label: '.22 LR 40gr' },
};

export function getCaliberLabel(profile: CaliberProfile): string {
  return CALIBER_BALLISTICS[profile].label;
}

/**
 * Deterministic simplified sight-over-bore + gravity arc + 1 MOA/click sight-zero offset.
 * Returns point-of-impact offset in millimeters relative to aim point at distanceM.
 */
export function computeBallisticOffsetMm(
  distanceM: RangeDistanceM,
  zeroDistanceM: RangeDistanceM,
  windageClicks: number,
  elevationClicks: number,
  caliberProfile: CaliberProfile
): BallisticOffsetResult {
  const spec = CALIBER_BALLISTICS[caliberProfile];
  const g = 9.81;

  // Free-fall drop at distanceM and zeroDistanceM (in mm)
  const tDist = distanceM / spec.velocityMs;
  const tZero = zeroDistanceM / spec.velocityMs;
  const gravityDropAtDistMm = 0.5 * g * tDist * tDist * 1000;
  const gravityDropAtZeroMm = 0.5 * g * tZero * tZero * 1000;

  // Height relative to line-of-sight (0 at zeroDistanceM, -sightHeightMm at muzzle)
  const lineSlope = (spec.sightHeightMm + gravityDropAtZeroMm) / zeroDistanceM;
  const ballisticArcMm = -spec.sightHeightMm + lineSlope * distanceM - gravityDropAtDistMm;

  // 1 MOA = 0.2909 mm per meter of distance
  const mmPerMoaClick = 0.2909 * distanceM;
  const dxMm = Number((windageClicks * mmPerMoaClick).toFixed(1));
  const dyMm = Number((ballisticArcMm + elevationClicks * mmPerMoaClick).toFixed(1));

  return {
    dxMm,
    dyMm,
    dropMm: Number(ballisticArcMm.toFixed(1)),
    velocityFps: spec.velocityFps,
  };
}

interface RangeState {
  layout: TargetLayoutId;
  distanceM: RangeDistanceM;
  reticleStyle: 'dot' | 'crosshair' | 'ring';
  zeroDistanceM: RangeDistanceM;
  windageClicks: number;
  elevationClicks: number;
  caliberProfile: CaliberProfile;
  linkedVaultFirearmId: string | null;
  cleaningThresholdRounds: number;
  sessionStartedAt: number | null;
  firstShotTimeMs: number | null;
  lastShotAt: number | null;
  lastSplitMs: number | null;
  shots: VirtualShotRecord[];
  paperHits: PaperHitPoint[];
  totalScore: number;
  resetNonce: number;

  // Derived getters via helper or direct state
  recordShot: (params: {
    hit: boolean;
    targetType: 'steel' | 'paper' | 'mover' | 'miss';
    points: number;
    paperHit?: Omit<PaperHitPoint, 'id' | 'timestamp'>;
  }) => void;
  setLayout: (layout: TargetLayoutId) => void;
  setDistanceM: (d: RangeDistanceM) => void;
  setReticleStyle: (style: 'dot' | 'crosshair' | 'ring') => void;
  setZeroDistanceM: (d: RangeDistanceM) => void;
  adjustWindage: (delta: number) => void;
  adjustElevation: (delta: number) => void;
  resetSightZero: () => void;
  setCaliberProfile: (profile: CaliberProfile) => void;
  setLinkedVaultFirearmId: (id: string | null) => void;
  setCleaningThresholdRounds: (rounds: number) => void;
  resetSession: () => void;
}

export function computePaperGroupSizeMm(hits: PaperHitPoint[]): number | null {
  if (hits.length < 2) return null;
  let maxDist = 0;
  for (let i = 0; i < hits.length; i++) {
    for (let j = i + 1; j < hits.length; j++) {
      const dx = hits[i].mmX - hits[j].mmX;
      const dy = hits[i].mmY - hits[j].mmY;
      const d = Math.hypot(dx, dy);
      if (d > maxDist) maxDist = d;
    }
  }
  return Number(maxDist.toFixed(1));
}

export const useRangeStore = create<RangeState>((set, get) => ({
  layout: 'standard',
  distanceM: 15,
  reticleStyle: 'ring',
  zeroDistanceM: 15,
  windageClicks: 0,
  elevationClicks: 0,
  caliberProfile: '9mm',
  linkedVaultFirearmId: null,
  cleaningThresholdRounds: 500,
  sessionStartedAt: null,
  firstShotTimeMs: null,
  lastShotAt: null,
  lastSplitMs: null,
  shots: [],
  paperHits: [],
  totalScore: 0,
  resetNonce: 0,

  recordShot: ({ hit, targetType, points, paperHit }) => {
    const now = performance.now();
    const state = get();
    const sessionStart = state.sessionStartedAt ?? now;
    const firstShotTimeMs =
      state.firstShotTimeMs !== null
        ? state.firstShotTimeMs
        : state.sessionStartedAt !== null
          ? Math.round(now - state.sessionStartedAt)
          : 0;
    const splitMs = state.lastShotAt !== null ? Math.round(now - state.lastShotAt) : null;

    const shot: VirtualShotRecord = {
      id: `shot-${Date.now()}-${state.shots.length}`,
      timestamp: now,
      hit,
      targetType,
      points,
      splitMs,
    };

    const nextPaperHits = paperHit
      ? [
          ...state.paperHits,
          {
            ...paperHit,
            id: `ph-${Date.now()}-${state.paperHits.length}`,
            timestamp: now,
          },
        ]
      : state.paperHits;

    set({
      sessionStartedAt: sessionStart,
      firstShotTimeMs,
      lastShotAt: now,
      lastSplitMs: splitMs,
      shots: [shot, ...state.shots].slice(0, 200),
      paperHits: nextPaperHits,
      totalScore: state.totalScore + points,
    });
  },

  setLayout: (layout) => set({ layout }),
  setDistanceM: (distanceM) => set({ distanceM }),
  setReticleStyle: (reticleStyle) => set({ reticleStyle }),
  setZeroDistanceM: (zeroDistanceM) => set({ zeroDistanceM }),
  adjustWindage: (delta) =>
    set((s) => ({ windageClicks: Math.max(-24, Math.min(24, s.windageClicks + delta)) })),
  adjustElevation: (delta) =>
    set((s) => ({ elevationClicks: Math.max(-24, Math.min(24, s.elevationClicks + delta)) })),
  resetSightZero: () => set({ windageClicks: 0, elevationClicks: 0 }),
  setCaliberProfile: (caliberProfile) => set({ caliberProfile }),
  setLinkedVaultFirearmId: (linkedVaultFirearmId) => set({ linkedVaultFirearmId }),
  setCleaningThresholdRounds: (cleaningThresholdRounds) => set({ cleaningThresholdRounds }),

  resetSession: () =>
    set((s) => ({
      sessionStartedAt: performance.now(),
      firstShotTimeMs: null,
      lastShotAt: null,
      lastSplitMs: null,
      shots: [],
      paperHits: [],
      totalScore: 0,
      resetNonce: s.resetNonce + 1,
    })),
}));
