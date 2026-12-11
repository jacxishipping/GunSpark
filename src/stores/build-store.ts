import { create } from 'zustand';
import { PRESETS } from '../lib/catalog/presets';
import { savedBuildSchema, sanitizeBuildCompatibility } from '../lib/validation/build-schema';
import type { SavedBuild } from '../types/build';
import type { SlotCategory } from '../types/component';
import type { FinishId, PlatformId } from '../types/platform';

const STORAGE_KEY = 'true_precision_3d_pro_builds_v1';

function createFactorySampleBuilds(): SavedBuild[] {
  const now = new Date();
  const dayAgo = new Date(now.getTime() - 86400_000).toISOString();
  const twoDaysAgo = new Date(now.getTime() - 172800_000).toISOString();
  const threeDaysAgo = new Date(now.getTime() - 259200_000).toISOString();

  return [
    {
      schemaVersion: 1,
      id: 'sample-tp19-edc',
      name: 'TP-19 Copper EDC Spec',
      notes: 'Compact modular setup with Copper TiCN fluted barrel and micro reflex optic.',
      platformId: 'compact',
      globalFinish: PRESETS['edc-style'].globalFinish,
      equipped: { ...PRESETS['edc-style'].slotsByPlatform.compact.equipped },
      slotFinishes: { ...PRESETS['edc-style'].slotsByPlatform.compact.finishes },
      createdAt: dayAgo,
      updatedAt: dayAgo,
      presetOrigin: 'edc-style',
    },
    {
      schemaVersion: 1,
      id: 'sample-tp17-comp',
      name: 'TP-17 Match Gold Edition',
      notes: 'Full-size competition styling with dual-port compensator and Gold TiN highlights.',
      platformId: 'fullsize',
      globalFinish: PRESETS['competition-style'].globalFinish,
      equipped: { ...PRESETS['competition-style'].slotsByPlatform.fullsize.equipped },
      slotFinishes: { ...PRESETS['competition-style'].slotsByPlatform.fullsize.finishes },
      createdAt: twoDaysAgo,
      updatedAt: twoDaysAgo,
      presetOrigin: 'competition-style',
    },
    {
      schemaVersion: 1,
      id: 'sample-tp22-sport',
      name: 'TP-22 Spectrum Target',
      notes: 'Precision rimfire-style sporting chassis accented with Spectrum PVD barrel finish.',
      platformId: 'rimfire',
      globalFinish: PRESETS['night-ops'].globalFinish,
      equipped: { ...PRESETS['night-ops'].slotsByPlatform.rimfire.equipped },
      slotFinishes: { ...PRESETS['night-ops'].slotsByPlatform.rimfire.finishes },
      createdAt: threeDaysAgo,
      updatedAt: threeDaysAgo,
      presetOrigin: 'night-ops',
    },
  ];
}

function loadFromStorage(): SavedBuild[] {
  if (typeof window === 'undefined') return createFactorySampleBuilds();
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      const samples = createFactorySampleBuilds();
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(samples));
      return samples;
    }
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return createFactorySampleBuilds();

    const valid: SavedBuild[] = [];
    for (const item of parsed) {
      const res = savedBuildSchema.safeParse(item);
      if (res.success) {
        valid.push(sanitizeBuildCompatibility(res.data as SavedBuild));
      }
    }
    return valid;
  } catch {
    return createFactorySampleBuilds();
  }
}

function persistToStorage(builds: SavedBuild[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(builds));
  } catch {
    // Ignore storage quota errors gracefully
  }
}

interface BuildStoreState {
  builds: SavedBuild[];
  compareIds: [string | null, string | null];

  saveBuild: (payload: {
    id?: string | null;
    name: string;
    notes?: string;
    platformId: PlatformId;
    globalFinish: FinishId;
    equipped: Record<SlotCategory, string | null>;
    slotFinishes: Partial<Record<SlotCategory, FinishId>>;
  }) => SavedBuild;
  duplicateBuild: (id: string) => SavedBuild | null;
  renameBuild: (id: string, newName: string) => void;
  deleteBuild: (id: string) => void;
  importBuilds: (incoming: SavedBuild[]) => number;
  clearAllBuilds: () => void;
  restoreFactorySamples: () => void;
  setCompareSlot: (index: 0 | 1, buildId: string | null) => void;
  toggleCompareBuild: (buildId: string) => void;
}

export const useBuildStore = create<BuildStoreState>((set, get) => ({
  builds: loadFromStorage(),
  compareIds: [null, null],

  saveBuild: (payload) => {
    const now = new Date().toISOString();
    const existing = payload.id ? get().builds.find((b) => b.id === payload.id) : null;

    if (existing) {
      const updated: SavedBuild = {
        ...existing,
        name: payload.name.trim() || existing.name,
        notes: payload.notes,
        platformId: payload.platformId,
        globalFinish: payload.globalFinish,
        equipped: { ...payload.equipped },
        slotFinishes: { ...payload.slotFinishes },
        updatedAt: now,
      };
      const next = get().builds.map((b) => (b.id === existing.id ? updated : b));
      persistToStorage(next);
      set({ builds: next });
      return updated;
    }

    const created: SavedBuild = {
      schemaVersion: 1,
      id: `build-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      name: payload.name.trim() || 'Untitled Studio Build',
      notes: payload.notes,
      platformId: payload.platformId,
      globalFinish: payload.globalFinish,
      equipped: { ...payload.equipped },
      slotFinishes: { ...payload.slotFinishes },
      createdAt: now,
      updatedAt: now,
      presetOrigin: null,
    };

    const next = [created, ...get().builds];
    persistToStorage(next);
    set({ builds: next });
    return created;
  },

  duplicateBuild: (id) => {
    const src = get().builds.find((b) => b.id === id);
    if (!src) return null;
    const now = new Date().toISOString();
    const copy: SavedBuild = {
      ...src,
      id: `build-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      name: `${src.name} (Copy)`,
      createdAt: now,
      updatedAt: now,
    };
    const next = [copy, ...get().builds];
    persistToStorage(next);
    set({ builds: next });
    return copy;
  },

  renameBuild: (id, newName) => {
    const trimmed = newName.trim();
    if (!trimmed) return;
    const next = get().builds.map((b) =>
      b.id === id ? { ...b, name: trimmed, updatedAt: new Date().toISOString() } : b
    );
    persistToStorage(next);
    set({ builds: next });
  },

  deleteBuild: (id) => {
    const next = get().builds.filter((b) => b.id !== id);
    persistToStorage(next);
    const [a, b] = get().compareIds;
    set({
      builds: next,
      compareIds: [a === id ? null : a, b === id ? null : b],
    });
  },

  importBuilds: (incoming) => {
    const now = new Date().toISOString();
    const existingIds = new Set(get().builds.map((b) => b.id));
    const prepared = incoming.map((b, idx) => ({
      ...b,
      id: existingIds.has(b.id) ? `import-${Date.now()}-${idx}` : b.id,
      updatedAt: now,
    }));
    const next = [...prepared, ...get().builds];
    persistToStorage(next);
    set({ builds: next });
    return prepared.length;
  },

  clearAllBuilds: () => {
    persistToStorage([]);
    set({ builds: [], compareIds: [null, null] });
  },

  restoreFactorySamples: () => {
    const samples = createFactorySampleBuilds();
    const existingIds = new Set(get().builds.map((b) => b.id));
    const toAdd = samples.filter((s) => !existingIds.has(s.id));
    const next = [...toAdd, ...get().builds];
    persistToStorage(next);
    set({ builds: next });
  },

  setCompareSlot: (index, buildId) =>
    set((s) => {
      const next: [string | null, string | null] = [...s.compareIds] as [
        string | null,
        string | null,
      ];
      next[index] = buildId;
      return { compareIds: next };
    }),

  toggleCompareBuild: (buildId) =>
    set((s) => {
      const [a, b] = s.compareIds;
      if (a === buildId) return { compareIds: [null, b] };
      if (b === buildId) return { compareIds: [a, null] };
      if (!a) return { compareIds: [buildId, b] };
      if (!b) return { compareIds: [a, buildId] };
      return { compareIds: [b, buildId] };
    }),
}));
