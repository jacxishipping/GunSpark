import { create } from 'zustand';
import { syncCustomFinishesIntoRegistry } from '../lib/catalog/finishes';
import { auth, authFetch } from '../lib/firebase';
import { ensureInitialDataWiped } from '../lib/storage-wipe';
import type { FinishDefinition } from '../types/platform';
import { usePreferencesStore } from './preferences-store';

const STORAGE_KEY = 'true_precision_3d_pro_custom_finishes_v1';

function loadLocalCustomFinishes(): FinishDefinition[] {
  if (typeof window === 'undefined') return [];
  ensureInitialDataWiped();
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const valid = parsed.filter(
      (f): f is FinishDefinition =>
        Boolean(f && typeof f.id === 'string' && f.id.startsWith('custom-') && typeof f.colorHex === 'string')
    );
    syncCustomFinishesIntoRegistry(valid);
    return valid;
  } catch {
    return [];
  }
}

function persistLocalCustomFinishes(items: FinishDefinition[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(items));
  } catch {
    // Ignore storage quota errors gracefully
  }
}

async function syncFinishUpsertToCloud(finish: FinishDefinition): Promise<void> {
  if (!auth.currentUser) return;
  try {
    const res = await authFetch('/api/finishes', {
      method: 'POST',
      body: JSON.stringify(finish),
    });
    if (!res.ok) {
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      throw new Error(data.error || 'Could not sync custom finish.');
    }
  } catch (error: unknown) {
    usePreferencesStore.getState().pushToast({
      title: 'Finish saved locally',
      description: error instanceof Error ? error.message : 'Cloud sync paused.',
      tone: 'info',
    });
  }
}

async function syncFinishDeleteToCloud(id: string): Promise<void> {
  if (!auth.currentUser) return;
  try {
    await authFetch(`/api/finishes/${encodeURIComponent(id)}`, { method: 'DELETE' });
  } catch {
    // Non-blocking
  }
}

interface FinishStoreState {
  customFinishes: FinishDefinition[];
  syncFromCloud: () => Promise<void>;
  saveCustomFinish: (finish: FinishDefinition) => Promise<void>;
  registerTemporaryFinishes: (finishes: FinishDefinition[]) => void;
  deleteCustomFinish: (id: string) => void;
  clearAllFinishes: (options?: { skipCloud?: boolean }) => void;
}

export const useFinishStore = create<FinishStoreState>((set, get) => ({
  customFinishes: loadLocalCustomFinishes(),

  syncFromCloud: async () => {
    if (!auth.currentUser) return;
    try {
      const res = await authFetch('/api/finishes');
      if (!res.ok) return;
      const data = (await res.json()) as { finishes?: FinishDefinition[] };
      const remote = Array.isArray(data.finishes) ? data.finishes : [];
      const remoteIds = new Set(remote.map((f) => f.id));
      const localOnly = get().customFinishes.filter((f) => !remoteIds.has(f.id));
      const merged = [...remote, ...localOnly].map((f) => ({ ...f, isCustom: true }));

      syncCustomFinishesIntoRegistry(merged);
      persistLocalCustomFinishes(merged);
      set({ customFinishes: merged });

      for (const item of localOnly) {
        void syncFinishUpsertToCloud(item);
      }
    } catch {
      // Non-blocking
    }
  },

  saveCustomFinish: async (finish) => {
    const prepared: FinishDefinition = { ...finish, swatchHex: finish.colorHex, isCustom: true };
    const next = [prepared, ...get().customFinishes.filter((f) => f.id !== prepared.id)];
    syncCustomFinishesIntoRegistry(next);
    persistLocalCustomFinishes(next);
    set({ customFinishes: next });
    await syncFinishUpsertToCloud(prepared);
  },

  registerTemporaryFinishes: (incoming) => {
    if (incoming.length === 0) return;
    const existingIds = new Set(get().customFinishes.map((f) => f.id));
    const additions = incoming
      .filter((f) => !existingIds.has(f.id))
      .map((f) => ({ ...f, swatchHex: f.colorHex, isCustom: true }));
    if (additions.length === 0) return;
    const merged = [...additions, ...get().customFinishes];
    syncCustomFinishesIntoRegistry(merged);
    set({ customFinishes: merged });
  },

  deleteCustomFinish: (id) => {
    const next = get().customFinishes.filter((f) => f.id !== id);
    syncCustomFinishesIntoRegistry(next);
    persistLocalCustomFinishes(next);
    set({ customFinishes: next });
    void syncFinishDeleteToCloud(id);
  },

  clearAllFinishes: (options) => {
    const existing = get().customFinishes;
    syncCustomFinishesIntoRegistry([]);
    persistLocalCustomFinishes([]);
    set({ customFinishes: [] });
    if (!options?.skipCloud) {
      for (const f of existing) {
        void syncFinishDeleteToCloud(f.id);
      }
    }
  },
}));
