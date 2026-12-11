import { create } from 'zustand';
import { PRESETS } from '../lib/catalog/presets';
import { auth, authFetch } from '../lib/firebase';
import { savedBuildSchema, sanitizeBuildCompatibility } from '../lib/validation/build-schema';
import type { SavedBuild } from '../types/build';
import type { SlotCategory } from '../types/component';
import type { FinishId, PlatformId } from '../types/platform';
import { usePreferencesStore } from './preferences-store';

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

async function syncBuildUpsertToCloud(build: SavedBuild): Promise<void> {
  if (!auth.currentUser) return;
  try {
    const res = await authFetch('/api/builds', {
      method: 'POST',
      body: JSON.stringify(build),
    });
    if (!res.ok) {
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      throw new Error(data.error || 'Could not save build to cloud.');
    }
  } catch (error: unknown) {
    usePreferencesStore.getState().pushToast({
      title: 'Cloud sync paused',
      description:
        error instanceof Error
          ? error.message
          : 'Saved locally, but could not sync to cloud.',
      tone: 'error',
    });
  }
}

async function syncBuildRenameToCloud(id: string, name: string): Promise<void> {
  if (!auth.currentUser) return;
  try {
    await authFetch(`/api/builds/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify({ name }),
    });
  } catch {
    // Kept locally; next full sync will reconcile
  }
}

async function syncBuildDeleteToCloud(id: string): Promise<void> {
  if (!auth.currentUser) return;
  try {
    await authFetch(`/api/builds/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
  } catch {
    // Ignore transient delete errors
  }
}

interface BuildStoreState {
  builds: SavedBuild[];
  compareIds: [string | null, string | null];
  syncingCloud: boolean;

  syncFromCloud: () => Promise<void>;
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
  syncingCloud: false,

  syncFromCloud: async () => {
    if (!auth.currentUser) return;
    set({ syncingCloud: true });
    try {
      const res = await authFetch('/api/builds');
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(data.error || 'Unable to load saved builds.');
      }
      const data = (await res.json()) as { builds?: SavedBuild[] };
      const remoteBuilds = Array.isArray(data.builds) ? data.builds : [];

      if (remoteBuilds.length > 0) {
        // Merge remote cloud builds with any local-only custom builds (excluding sample templates once cloud has builds)
        const remoteIds = new Set(remoteBuilds.map((b) => b.id));
        const localOnly = get().builds.filter(
          (b) => !remoteIds.has(b.id) && !b.id.startsWith('sample-')
        );
        const merged = [...remoteBuilds, ...localOnly];
        persistToStorage(merged);
        set({ builds: merged, syncingCloud: false });

        // Push any local-only custom builds up to the user's cloud account
        for (const localBuild of localOnly) {
          void syncBuildUpsertToCloud(localBuild);
        }
      } else {
        // First-time cloud user: seed their existing local custom/sample builds into their account
        const current = get().builds;
        set({ syncingCloud: false });
        for (const b of current) {
          void syncBuildUpsertToCloud(b);
        }
      }
    } catch (error: unknown) {
      set({ syncingCloud: false });
      usePreferencesStore.getState().pushToast({
        title: 'Sync notice',
        description:
          error instanceof Error ? error.message : 'Using locally cached builds.',
        tone: 'info',
      });
    }
  },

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
      void syncBuildUpsertToCloud(updated);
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
    void syncBuildUpsertToCloud(created);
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
    void syncBuildUpsertToCloud(copy);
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
    void syncBuildRenameToCloud(id, trimmed);
  },

  deleteBuild: (id) => {
    const next = get().builds.filter((b) => b.id !== id);
    persistToStorage(next);
    const [a, b] = get().compareIds;
    set({
      builds: next,
      compareIds: [a === id ? null : a, b === id ? null : b],
    });
    void syncBuildDeleteToCloud(id);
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
    for (const item of prepared) {
      void syncBuildUpsertToCloud(item);
    }
    return prepared.length;
  },

  clearAllBuilds: () => {
    const existing = get().builds;
    persistToStorage([]);
    set({ builds: [], compareIds: [null, null] });
    for (const b of existing) {
      void syncBuildDeleteToCloud(b.id);
    }
  },

  restoreFactorySamples: () => {
    const samples = createFactorySampleBuilds();
    const existingIds = new Set(get().builds.map((b) => b.id));
    const toAdd = samples.filter((s) => !existingIds.has(s.id));
    const next = [...toAdd, ...get().builds];
    persistToStorage(next);
    set({ builds: next });
    for (const item of toAdd) {
      void syncBuildUpsertToCloud(item);
    }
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
