import { create } from 'zustand';
import { syncCustomComponentsIntoRegistry } from '../lib/catalog/components';
import { customComponentSchema } from '../lib/catalog/import-catalog';
import { auth, authFetch } from '../lib/firebase';
import { ensureInitialDataWiped } from '../lib/storage-wipe';
import type { CatalogComponent } from '../types/component';
import { usePreferencesStore } from './preferences-store';

const STORAGE_KEY = 'true_precision_3d_pro_custom_catalog_v1';

function loadLocalCustomCatalog(): CatalogComponent[] {
  if (typeof window === 'undefined') return [];
  ensureInitialDataWiped();
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const valid: CatalogComponent[] = [];
    for (const item of parsed) {
      const res = customComponentSchema.safeParse(item);
      if (res.success) {
        valid.push({ ...(res.data as CatalogComponent), isCustom: true });
      }
    }
    syncCustomComponentsIntoRegistry(valid);
    return valid;
  } catch {
    return [];
  }
}

function persistLocalCustomCatalog(items: CatalogComponent[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(items));
  } catch {
    // If large GLB models exceed localStorage quota, store metadata locally while keeping full models in memory & cloud
    try {
      const stripped = items.map((item) => ({
        ...item,
        modelDataUrl: null,
      }));
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(stripped));
    } catch {
      // Ignore quota errors gracefully
    }
  }
}

async function pushCustomItemsToCloud(items: CatalogComponent[]): Promise<boolean> {
  if (!auth.currentUser || items.length === 0) return false;
  try {
    const res = await authFetch('/api/catalog/import', {
      method: 'POST',
      body: JSON.stringify({ components: items }),
    });
    if (!res.ok) {
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      throw new Error(data.error || 'Could not sync catalog items to cloud.');
    }
    return true;
  } catch (error: unknown) {
    usePreferencesStore.getState().pushToast({
      title: 'Catalog cloud sync paused',
      description:
        error instanceof Error
          ? error.message
          : 'Saved locally, but could not sync to your account.',
      tone: 'error',
    });
    return false;
  }
}

async function deleteCustomItemFromCloud(id: string): Promise<void> {
  if (!auth.currentUser) return;
  try {
    await authFetch(`/api/catalog/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
  } catch {
    // Ignore transient network errors
  }
}

interface CatalogStoreState {
  customComponents: CatalogComponent[];
  syncingCloud: boolean;

  syncFromCloud: () => Promise<void>;
  importComponents: (incoming: CatalogComponent[]) => Promise<number>;
  attachModelToComponent: (
    id: string,
    modelDataUrl: string | null,
    modelFileName: string | null
  ) => Promise<void>;
  deleteComponent: (id: string) => void;
  clearAllComponents: (options?: { skipCloud?: boolean }) => void;
}

export const useCatalogStore = create<CatalogStoreState>((set, get) => ({
  customComponents: loadLocalCustomCatalog(),
  syncingCloud: false,

  syncFromCloud: async () => {
    if (!auth.currentUser) return;
    set({ syncingCloud: true });
    try {
      const res = await authFetch('/api/catalog');
      if (!res.ok) {
        throw new Error('Unable to load custom catalog.');
      }
      const data = (await res.json()) as { components?: CatalogComponent[] };
      const remote = Array.isArray(data.components) ? data.components : [];
      const remoteIds = new Set(remote.map((c) => c.id));
      const localOnly = get().customComponents.filter((c) => !remoteIds.has(c.id));

      const merged = [...remote, ...localOnly].map((item) => ({
        ...item,
        isCustom: true,
      }));
      syncCustomComponentsIntoRegistry(merged);
      persistLocalCustomCatalog(merged);
      set({ customComponents: merged, syncingCloud: false });

      if (localOnly.length > 0) {
        void pushCustomItemsToCloud(localOnly);
      }
    } catch {
      set({ syncingCloud: false });
    }
  },

  importComponents: async (incoming) => {
    if (incoming.length === 0) return 0;
    const prepared = incoming.map((item) => ({ ...item, isCustom: true }));
    const incomingIds = new Set(prepared.map((c) => c.id));
    const remaining = get().customComponents.filter((c) => !incomingIds.has(c.id));
    const next = [...prepared, ...remaining];

    syncCustomComponentsIntoRegistry(next);
    persistLocalCustomCatalog(next);
    set({ customComponents: next });

    await pushCustomItemsToCloud(prepared);
    return prepared.length;
  },

  attachModelToComponent: async (id, modelDataUrl, modelFileName) => {
    const target = get().customComponents.find((c) => c.id === id);
    if (!target) return;

    const updated: CatalogComponent = {
      ...target,
      modelDataUrl,
      modelFileName,
      isCustom: true,
    };

    const next = get().customComponents.map((c) => (c.id === id ? updated : c));
    syncCustomComponentsIntoRegistry(next);
    persistLocalCustomCatalog(next);
    set({ customComponents: next });

    await pushCustomItemsToCloud([updated]);
  },

  deleteComponent: (id) => {
    const next = get().customComponents.filter((c) => c.id !== id);
    syncCustomComponentsIntoRegistry(next);
    persistLocalCustomCatalog(next);
    set({ customComponents: next });
    void deleteCustomItemFromCloud(id);
  },

  clearAllComponents: (options) => {
    const existing = get().customComponents;
    syncCustomComponentsIntoRegistry([]);
    persistLocalCustomCatalog([]);
    set({ customComponents: [] });
    if (!options?.skipCloud) {
      for (const c of existing) {
        void deleteCustomItemFromCloud(c.id);
      }
    }
  },
}));
