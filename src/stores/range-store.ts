import { create } from 'zustand';
import { ensureInitialDataWiped } from '../lib/storage-wipe';
import type {
  PaperHitPoint,
  RangeDistanceM,
  TargetLayoutId,
  VirtualShotRecord,
} from '../types/simulation';

export type CaliberProfile = '9mm' | '40sw' | '22lr';

export type RangeDrillId =
  | 'free'
  | 'bill-drill'
  | 'mozambique'
  | 'steel-challenge'
  | 'el-presidente';

export type DrillStatus = 'idle' | 'countdown' | 'running' | 'complete';

export interface RangeDrillDefinition {
  id: RangeDrillId;
  name: string;
  shortName: string;
  description: string;
  requiredHits: number;
  parTimeSec: number;
  recommendedLayout: TargetLayoutId;
  recommendedDistanceM: RangeDistanceM;
}

export const RANGE_DRILLS: RangeDrillDefinition[] = [
  {
    id: 'free',
    name: 'Free Practice',
    shortName: 'Free',
    description: 'Open range telemetry with no par timer.',
    requiredHits: 0,
    parTimeSec: 0,
    recommendedLayout: 'standard',
    recommendedDistanceM: 15,
  },
  {
    id: 'bill-drill',
    name: 'Bill Drill (6 Hits)',
    shortName: 'Bill Drill',
    description: 'Six rapid hits on target at 10m under 3.50s par.',
    requiredHits: 6,
    parTimeSec: 3.5,
    recommendedLayout: 'precision-paper',
    recommendedDistanceM: 10,
  },
  {
    id: 'mozambique',
    name: 'Failure Drill (3 Hits)',
    shortName: 'Failure 3',
    description: 'Three decisive hits on target at 10m under 2.40s par.',
    requiredHits: 3,
    parTimeSec: 2.4,
    recommendedLayout: 'precision-paper',
    recommendedDistanceM: 10,
  },
  {
    id: 'steel-challenge',
    name: 'Steel Speed 5',
    shortName: 'Steel 5',
    description: 'Five reactive steel impacts at 15m under 4.20s par.',
    requiredHits: 5,
    parTimeSec: 4.2,
    recommendedLayout: 'speed-steel',
    recommendedDistanceM: 15,
  },
  {
    id: 'el-presidente',
    name: 'Precision 6 String',
    shortName: 'Precision 6',
    description: 'Six controlled hits at 15m under 5.20s par.',
    requiredHits: 6,
    parTimeSec: 5.2,
    recommendedLayout: 'standard',
    recommendedDistanceM: 15,
  },
];

export function getDrillById(id: RangeDrillId): RangeDrillDefinition {
  return RANGE_DRILLS.find((d) => d.id === id) ?? RANGE_DRILLS[0];
}

const DRILL_PB_STORAGE_KEY = 'tp3d_range_drill_pbs_v1';

function loadDrillPersonalBests(): Record<string, number> {
  if (typeof window === 'undefined') return {};
  ensureInitialDataWiped();
  try {
    const raw = localStorage.getItem(DRILL_PB_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object') return {};
    return parsed as Record<string, number>;
  } catch {
    return {};
  }
}

function saveDrillPersonalBests(pbs: Record<string, number>): void {
  try {
    localStorage.setItem(DRILL_PB_STORAGE_KEY, JSON.stringify(pbs));
  } catch {
    // Ignore storage quota errors
  }
}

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
  // Ammo Stock Auto-Deduction
  linkedAmmoLotId: string | null;
  autoDeductAmmo: boolean;
  sessionAmmoSpent: number;
  // Timed Drills & Competition Par Timer
  activeDrillId: RangeDrillId;
  drillStatus: DrillStatus;
  drillStartTimeMs: number | null;
  drillElapsedMs: number;
  drillShotsTaken: number;
  drillHitsTaken: number;
  drillPassed: boolean | null;
  drillIsNewPb: boolean;
  drillSplitsMs: number[];
  drillPersonalBests: Record<string, number>;
  // Session Telemetry
  sessionStartedAt: number | null;
  firstShotTimeMs: number | null;
  lastShotAt: number | null;
  lastSplitMs: number | null;
  shots: VirtualShotRecord[];
  paperHits: PaperHitPoint[];
  totalScore: number;
  resetNonce: number;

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
  setLinkedAmmoLotId: (id: string | null) => void;
  setAutoDeductAmmo: (enabled: boolean) => void;
  incrementSessionAmmoSpent: () => void;
  selectDrill: (drillId: RangeDrillId) => void;
  startDrillCountdown: () => void;
  activateDrillBuzzer: () => void;
  cancelDrill: () => void;
  resetSession: () => void;
  clearAllRangeData: () => void;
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
  linkedAmmoLotId: null,
  autoDeductAmmo: true,
  sessionAmmoSpent: 0,
  activeDrillId: 'free',
  drillStatus: 'idle',
  drillStartTimeMs: null,
  drillElapsedMs: 0,
  drillShotsTaken: 0,
  drillHitsTaken: 0,
  drillPassed: null,
  drillIsNewPb: false,
  drillSplitsMs: [],
  drillPersonalBests: loadDrillPersonalBests(),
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

    // Timed Drill progression
    let drillPatch: Partial<RangeState> = {};
    if (
      state.activeDrillId !== 'free' &&
      state.drillStatus === 'running' &&
      state.drillStartTimeMs !== null
    ) {
      const drill = getDrillById(state.activeDrillId);
      const elapsedMs = Math.max(10, Math.round(now - state.drillStartTimeMs));
      const nextShots = state.drillShotsTaken + 1;
      const nextHits = state.drillHitsTaken + (hit ? 1 : 0);
      const prevTotalSplit = state.drillSplitsMs.reduce((a, b) => a + b, 0);
      const thisSplit = Math.max(10, elapsedMs - prevTotalSplit);
      const nextSplits = [...state.drillSplitsMs, thisSplit];

      if (nextHits >= drill.requiredHits) {
        const passed = elapsedMs <= drill.parTimeSec * 1000;
        const prevPb = state.drillPersonalBests[drill.id];
        const isNewPb = typeof prevPb !== 'number' || elapsedMs < prevPb;
        let nextPbs = state.drillPersonalBests;
        if (isNewPb) {
          nextPbs = { ...state.drillPersonalBests, [drill.id]: elapsedMs };
          saveDrillPersonalBests(nextPbs);
        }
        drillPatch = {
          drillStatus: 'complete',
          drillElapsedMs: elapsedMs,
          drillShotsTaken: nextShots,
          drillHitsTaken: nextHits,
          drillPassed: passed,
          drillIsNewPb: isNewPb,
          drillSplitsMs: nextSplits,
          drillPersonalBests: nextPbs,
        };
      } else {
        drillPatch = {
          drillElapsedMs: elapsedMs,
          drillShotsTaken: nextShots,
          drillHitsTaken: nextHits,
          drillSplitsMs: nextSplits,
        };
      }
    }

    set({
      sessionStartedAt: sessionStart,
      firstShotTimeMs,
      lastShotAt: now,
      lastSplitMs: splitMs,
      shots: [shot, ...state.shots].slice(0, 200),
      paperHits: nextPaperHits,
      totalScore: state.totalScore + points,
      ...drillPatch,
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
  setLinkedAmmoLotId: (linkedAmmoLotId) => set({ linkedAmmoLotId }),
  setAutoDeductAmmo: (autoDeductAmmo) => set({ autoDeductAmmo }),
  incrementSessionAmmoSpent: () => set((s) => ({ sessionAmmoSpent: s.sessionAmmoSpent + 1 })),

  selectDrill: (drillId) => {
    const drill = getDrillById(drillId);
    set({
      activeDrillId: drillId,
      drillStatus: 'idle',
      drillStartTimeMs: null,
      drillElapsedMs: 0,
      drillShotsTaken: 0,
      drillHitsTaken: 0,
      drillPassed: null,
      drillIsNewPb: false,
      drillSplitsMs: [],
      ...(drillId !== 'free'
        ? {
            layout: drill.recommendedLayout,
            distanceM: drill.recommendedDistanceM,
          }
        : {}),
    });
  },

  startDrillCountdown: () =>
    set({
      drillStatus: 'countdown',
      drillStartTimeMs: null,
      drillElapsedMs: 0,
      drillShotsTaken: 0,
      drillHitsTaken: 0,
      drillPassed: null,
      drillIsNewPb: false,
      drillSplitsMs: [],
    }),

  activateDrillBuzzer: () =>
    set({
      drillStatus: 'running',
      drillStartTimeMs: performance.now(),
      drillElapsedMs: 0,
      drillShotsTaken: 0,
      drillHitsTaken: 0,
      drillPassed: null,
      drillIsNewPb: false,
      drillSplitsMs: [],
    }),

  cancelDrill: () =>
    set({
      drillStatus: 'idle',
      drillStartTimeMs: null,
      drillElapsedMs: 0,
      drillShotsTaken: 0,
      drillHitsTaken: 0,
      drillPassed: null,
      drillIsNewPb: false,
      drillSplitsMs: [],
    }),

  resetSession: () =>
    set((s) => ({
      sessionStartedAt: performance.now(),
      firstShotTimeMs: null,
      lastShotAt: null,
      lastSplitMs: null,
      shots: [],
      paperHits: [],
      totalScore: 0,
      sessionAmmoSpent: 0,
      drillStatus: 'idle',
      drillStartTimeMs: null,
      drillElapsedMs: 0,
      drillShotsTaken: 0,
      drillHitsTaken: 0,
      drillPassed: null,
      drillIsNewPb: false,
      drillSplitsMs: [],
      resetNonce: s.resetNonce + 1,
    })),

  clearAllRangeData: () => {
    saveDrillPersonalBests({});
    set((s) => ({
      linkedVaultFirearmId: null,
      linkedAmmoLotId: null,
      drillPersonalBests: {},
      sessionStartedAt: null,
      firstShotTimeMs: null,
      lastShotAt: null,
      lastSplitMs: null,
      shots: [],
      paperHits: [],
      totalScore: 0,
      sessionAmmoSpent: 0,
      activeDrillId: 'free',
      drillStatus: 'idle',
      drillStartTimeMs: null,
      drillElapsedMs: 0,
      drillShotsTaken: 0,
      drillHitsTaken: 0,
      drillPassed: null,
      drillIsNewPb: false,
      drillSplitsMs: [],
      resetNonce: s.resetNonce + 1,
    }));
  },
}));
