import { create } from 'zustand';
import type {
  PaperHitPoint,
  RangeDistanceM,
  TargetLayoutId,
  VirtualShotRecord,
} from '../types/simulation';

interface RangeState {
  layout: TargetLayoutId;
  distanceM: RangeDistanceM;
  reticleStyle: 'dot' | 'crosshair' | 'ring';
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
