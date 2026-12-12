import { create } from 'zustand';
import { PRESETS } from '../lib/catalog/presets';
import { auth, authFetch } from '../lib/firebase';
import { sanitizeBuildCompatibility } from '../lib/validation/build-schema';
import type { SlotCategory } from '../types/component';
import type { ActiveReconstructedModel } from '../types/image-to-3d';
import type { FinishId, PlatformId } from '../types/platform';
import type {
  VaultFirearm,
  VaultFirearmDraft,
  VaultFirearmStatus,
} from '../types/vault';
import { usePreferencesStore } from './preferences-store';

const VAULT_STORAGE_KEY = 'true_precision_3d_pro_gun_vault_v1';

function createInitialVaultEntries(): VaultFirearm[] {
  const now = new Date();
  const today = now.toISOString().slice(0, 10);
  const weekAgo = new Date(now.getTime() - 7 * 86400_000).toISOString();
  const monthAgo = new Date(now.getTime() - 32 * 86400_000).toISOString();
  const twoMonthsAgo = new Date(now.getTime() - 68 * 86400_000).toISOString();

  return [
    {
      id: 'vault-sample-tp19-edc',
      nickname: 'TP-19 Night Carry',
      manufacturer: 'True Precision',
      modelName: 'TP-19 Compact',
      caliber: '9mm Luger',
      serialNumber: 'TP19-8842',
      storageLocation: 'Quick-Access Lockbox',
      status: 'range-ready',
      condition: 'Excellent',
      roundCount: 640,
      purchasePrice: 1245,
      acquiredDate: '2025-11-14',
      lastCleanedAt: today,
      notes: 'Zeroed micro reflex optic at 15 yards with 124gr FMJ.',
      isFavorite: true,
      thumbnailDataUrl: null,
      platformId: 'compact',
      globalFinish: PRESETS['edc-style'].globalFinish,
      equipped: { ...PRESETS['edc-style'].slotsByPlatform.compact.equipped },
      slotFinishes: { ...PRESETS['edc-style'].slotsByPlatform.compact.finishes },
      createdAt: twoMonthsAgo,
      updatedAt: weekAgo,
    },
    {
      id: 'vault-sample-g23-40',
      nickname: 'Glock 23 · .40 Duty',
      manufacturer: 'Glock',
      modelName: 'Glock 23',
      caliber: '.40 S&W',
      serialNumber: 'GLK23-4109',
      storageLocation: 'Main Safe · Rack A',
      status: 'stored',
      condition: 'Excellent',
      roundCount: 1120,
      purchasePrice: 680,
      acquiredDate: '2024-06-22',
      lastCleanedAt: '2026-01-18',
      notes: 'Austrian matte nitride slide, black textured polymer frame, standard sights.',
      isFavorite: false,
      thumbnailDataUrl: null,
      platformId: 'compact',
      globalFinish: 'black-nitride',
      equipped: { ...PRESETS['night-ops'].slotsByPlatform.compact.equipped, OPTIC: null },
      slotFinishes: {},
      createdAt: monthAgo,
      updatedAt: monthAgo,
    },
    {
      id: 'vault-sample-tp17-match',
      nickname: 'TP-17 Match Gold',
      manufacturer: 'True Precision',
      modelName: 'TP-17 Full-Size',
      caliber: '9mm Luger',
      serialNumber: 'TP17-2095',
      storageLocation: 'Main Safe · Rack B',
      status: 'cleaning',
      condition: 'Factory New',
      roundCount: 350,
      purchasePrice: 1590,
      acquiredDate: '2026-01-05',
      lastCleanedAt: '2026-02-02',
      notes: 'Dual-port compensator setup for USPSA Carry Optics drills; due for bore swab.',
      isFavorite: true,
      thumbnailDataUrl: null,
      platformId: 'fullsize',
      globalFinish: PRESETS['competition-style'].globalFinish,
      equipped: { ...PRESETS['competition-style'].slotsByPlatform.fullsize.equipped },
      slotFinishes: { ...PRESETS['competition-style'].slotsByPlatform.fullsize.finishes },
      createdAt: twoMonthsAgo,
      updatedAt: twoMonthsAgo,
    },
  ];
}

function isSafeImageDataUrl(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length <= 2_800_000 &&
    /^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(value)
  );
}

function sanitizeReconstructedModel(raw: unknown): ActiveReconstructedModel | null {
  if (!raw || typeof raw !== 'object') return null;
  const m = raw as Record<string, unknown>;
  if (typeof m.id !== 'string' || typeof m.title !== 'string') return null;
  if (!isSafeImageDataUrl(m.imageDataUrl)) return null;
  if (!m.blueprint || typeof m.blueprint !== 'object') return null;
  const preset =
    m.detailPreset === 'high-relief' || m.detailPreset === 'modular-cad'
      ? m.detailPreset
      : 'photoreal-studio';
  return {
    id: m.id.slice(0, 80),
    title: m.title.slice(0, 90),
    imageDataUrl: m.imageDataUrl,
    detailPreset: preset,
    reliefMultiplier:
      typeof m.reliefMultiplier === 'number' && Number.isFinite(m.reliefMultiplier)
        ? Math.min(2, Math.max(0.4, m.reliefMultiplier))
        : undefined,
    blueprint: m.blueprint as ActiveReconstructedModel['blueprint'],
    modelUsed: typeof m.modelUsed === 'string' ? m.modelUsed.slice(0, 80) : 'gemini-4-hydrogen',
    createdAt: typeof m.createdAt === 'string' ? m.createdAt.slice(0, 48) : new Date().toISOString(),
  };
}

function sanitizeVaultEntry(raw: unknown): VaultFirearm | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.id !== 'string' || !/^[a-zA-Z0-9_-]{4,80}$/.test(r.id)) return null;
  if (typeof r.nickname !== 'string' || !r.nickname.trim()) return null;

  const platformId: PlatformId =
    r.platformId === 'compact' ||
    r.platformId === 'fullsize' ||
    r.platformId === 'micro' ||
    r.platformId === 'rimfire'
      ? r.platformId
      : 'compact';

  const status: VaultFirearmStatus =
    r.status === 'stored' ||
    r.status === 'range-ready' ||
    r.status === 'cleaning' ||
    r.status === 'maintenance'
      ? r.status
      : 'stored';

  const condition =
    r.condition === 'Factory New' ||
    r.condition === 'Excellent' ||
    r.condition === 'Good' ||
    r.condition === 'Needs Service'
      ? r.condition
      : 'Excellent';

  const nowIso = new Date().toISOString();
  const normalized = sanitizeBuildCompatibility({
    schemaVersion: 1,
    id: r.id,
    name: r.nickname.trim(),
    platformId,
    globalFinish: (typeof r.globalFinish === 'string' ? r.globalFinish : 'black-nitride') as FinishId,
    equipped:
      r.equipped && typeof r.equipped === 'object'
        ? (r.equipped as Record<SlotCategory, string | null>)
        : ({} as Record<SlotCategory, string | null>),
    slotFinishes:
      r.slotFinishes && typeof r.slotFinishes === 'object'
        ? (r.slotFinishes as Partial<Record<SlotCategory, FinishId>>)
        : {},
    createdAt: typeof r.createdAt === 'string' ? r.createdAt : nowIso,
    updatedAt: typeof r.updatedAt === 'string' ? r.updatedAt : nowIso,
  });

  return {
    id: r.id,
    nickname: r.nickname.trim().slice(0, 80),
    manufacturer:
      typeof r.manufacturer === 'string' && r.manufacturer.trim()
        ? r.manufacturer.trim().slice(0, 60)
        : 'Custom Build',
    modelName:
      typeof r.modelName === 'string' && r.modelName.trim()
        ? r.modelName.trim().slice(0, 60)
        : platformId.toUpperCase(),
    caliber:
      typeof r.caliber === 'string' && r.caliber.trim()
        ? r.caliber.trim().slice(0, 32)
        : '9mm Luger',
    serialNumber:
      typeof r.serialNumber === 'string' && r.serialNumber.trim()
        ? r.serialNumber.trim().slice(0, 48)
        : undefined,
    storageLocation:
      typeof r.storageLocation === 'string' && r.storageLocation.trim()
        ? r.storageLocation.trim().slice(0, 64)
        : 'Main Safe · Rack A',
    status,
    condition,
    roundCount: Math.max(0, Math.min(500_000, Math.round(Number(r.roundCount ?? 0) || 0))),
    purchasePrice:
      r.purchasePrice !== undefined && r.purchasePrice !== null && Number.isFinite(Number(r.purchasePrice))
        ? Math.max(0, Math.min(250_000, Math.round(Number(r.purchasePrice))))
        : undefined,
    acquiredDate:
      typeof r.acquiredDate === 'string' && r.acquiredDate.trim()
        ? r.acquiredDate.trim().slice(0, 32)
        : undefined,
    lastCleanedAt:
      typeof r.lastCleanedAt === 'string' && r.lastCleanedAt.trim()
        ? r.lastCleanedAt.trim().slice(0, 32)
        : undefined,
    notes:
      typeof r.notes === 'string' && r.notes.trim() ? r.notes.trim().slice(0, 600) : undefined,
    isFavorite: Boolean(r.isFavorite),
    thumbnailDataUrl: isSafeImageDataUrl(r.thumbnailDataUrl) ? r.thumbnailDataUrl : null,
    reconstructedModel: sanitizeReconstructedModel(r.reconstructedModel),
    platformId: normalized.platformId,
    globalFinish: normalized.globalFinish,
    equipped: normalized.equipped,
    slotFinishes: normalized.slotFinishes,
    createdAt: typeof r.createdAt === 'string' ? r.createdAt : nowIso,
    updatedAt: typeof r.updatedAt === 'string' ? r.updatedAt : nowIso,
  };
}

function loadVaultFromStorage(): VaultFirearm[] {
  if (typeof window === 'undefined') return createInitialVaultEntries();
  try {
    const raw = window.localStorage.getItem(VAULT_STORAGE_KEY);
    if (!raw) {
      const seeded = createInitialVaultEntries();
      window.localStorage.setItem(VAULT_STORAGE_KEY, JSON.stringify(seeded));
      return seeded;
    }
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return createInitialVaultEntries();
    return parsed
      .map((item) => sanitizeVaultEntry(item))
      .filter((item): item is VaultFirearm => item !== null);
  } catch {
    return createInitialVaultEntries();
  }
}

function persistVaultToStorage(firearms: VaultFirearm[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(VAULT_STORAGE_KEY, JSON.stringify(firearms));
  } catch {
    // Ignore localStorage quota exceeded gracefully
  }
}

async function syncVaultUpsertToCloud(firearm: VaultFirearm): Promise<void> {
  if (!auth.currentUser) return;
  try {
    const res = await authFetch('/api/vault', {
      method: 'POST',
      body: JSON.stringify(firearm),
    });
    if (!res.ok) {
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      throw new Error(data.error || 'Could not sync Gun Vault entry to cloud.');
    }
  } catch (error: unknown) {
    usePreferencesStore.getState().pushToast({
      title: 'Vault cloud sync paused',
      description:
        error instanceof Error
          ? error.message
          : 'Stored locally, but could not sync to your account right now.',
      tone: 'error',
    });
  }
}

async function syncVaultDeleteToCloud(id: string): Promise<void> {
  if (!auth.currentUser) return;
  try {
    await authFetch(`/api/vault/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
  } catch {
    // Kept removed locally
  }
}

interface VaultStoreState {
  firearms: VaultFirearm[];
  syncingCloud: boolean;

  syncFromCloud: () => Promise<void>;
  saveFirearm: (draft: VaultFirearmDraft) => VaultFirearm;
  updateStatus: (id: string, status: VaultFirearmStatus) => void;
  addRounds: (id: string, delta: number) => void;
  markCleaned: (id: string) => void;
  toggleFavorite: (id: string) => void;
  deleteFirearm: (id: string) => void;
  importFirearms: (incomingRaw: unknown[]) => number;
}

export const useVaultStore = create<VaultStoreState>((set, get) => ({
  firearms: loadVaultFromStorage(),
  syncingCloud: false,

  syncFromCloud: async () => {
    if (!auth.currentUser) return;
    set({ syncingCloud: true });
    try {
      const res = await authFetch('/api/vault');
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(data.error || 'Unable to load Gun Vault inventory.');
      }
      const data = (await res.json()) as { firearms?: unknown[] };
      const remote = Array.isArray(data.firearms)
        ? data.firearms
            .map((item) => sanitizeVaultEntry(item))
            .filter((item): item is VaultFirearm => item !== null)
        : [];

      if (remote.length > 0) {
        const remoteIds = new Set(remote.map((f) => f.id));
        const localCustom = get().firearms.filter(
          (f) => !remoteIds.has(f.id) && !f.id.startsWith('vault-sample-')
        );
        const merged = [...remote, ...localCustom];
        persistVaultToStorage(merged);
        set({ firearms: merged, syncingCloud: false });
        for (const item of localCustom) {
          void syncVaultUpsertToCloud(item);
        }
      } else {
        const current = get().firearms;
        set({ syncingCloud: false });
        for (const item of current) {
          void syncVaultUpsertToCloud(item);
        }
      }
    } catch {
      set({ syncingCloud: false });
    }
  },

  saveFirearm: (draft) => {
    const now = new Date().toISOString();
    const existing = draft.id ? get().firearms.find((f) => f.id === draft.id) : null;

    const entry: VaultFirearm = {
      id: existing ? existing.id : `vault-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      nickname: draft.nickname.trim().slice(0, 80) || 'Unnamed Firearm',
      manufacturer: draft.manufacturer.trim().slice(0, 60) || 'Custom',
      modelName: draft.modelName.trim().slice(0, 60) || draft.platformId.toUpperCase(),
      caliber: draft.caliber.trim().slice(0, 32) || '9mm Luger',
      serialNumber: draft.serialNumber?.trim() ? draft.serialNumber.trim().slice(0, 48) : undefined,
      storageLocation: draft.storageLocation.trim().slice(0, 64) || 'Main Safe · Rack A',
      status: draft.status,
      condition: draft.condition,
      roundCount: Math.max(0, Math.min(500_000, Math.round(draft.roundCount || 0))),
      purchasePrice:
        draft.purchasePrice !== undefined && Number.isFinite(draft.purchasePrice)
          ? Math.max(0, Math.min(250_000, Math.round(draft.purchasePrice)))
          : undefined,
      acquiredDate: draft.acquiredDate?.trim() || undefined,
      lastCleanedAt: draft.lastCleanedAt?.trim() || undefined,
      notes: draft.notes?.trim() ? draft.notes.trim().slice(0, 600) : undefined,
      isFavorite: draft.isFavorite ?? existing?.isFavorite ?? false,
      thumbnailDataUrl:
        draft.thumbnailDataUrl && isSafeImageDataUrl(draft.thumbnailDataUrl)
          ? draft.thumbnailDataUrl
          : draft.thumbnailDataUrl === null
            ? null
            : existing?.thumbnailDataUrl ?? null,
      reconstructedModel:
        draft.reconstructedModel !== undefined
          ? sanitizeReconstructedModel(draft.reconstructedModel)
          : existing?.reconstructedModel ?? null,
      platformId: draft.platformId,
      globalFinish: draft.globalFinish,
      equipped: { ...draft.equipped },
      slotFinishes: { ...draft.slotFinishes },
      createdAt: existing ? existing.createdAt : now,
      updatedAt: now,
    };

    const next = existing
      ? get().firearms.map((f) => (f.id === existing.id ? entry : f))
      : [entry, ...get().firearms];

    persistVaultToStorage(next);
    set({ firearms: next });
    void syncVaultUpsertToCloud(entry);
    return entry;
  },

  updateStatus: (id, status) => {
    const target = get().firearms.find((f) => f.id === id);
    if (!target) return;
    const updated: VaultFirearm = { ...target, status, updatedAt: new Date().toISOString() };
    const next = get().firearms.map((f) => (f.id === id ? updated : f));
    persistVaultToStorage(next);
    set({ firearms: next });
    void syncVaultUpsertToCloud(updated);
  },

  addRounds: (id, delta) => {
    const target = get().firearms.find((f) => f.id === id);
    if (!target) return;
    const updated: VaultFirearm = {
      ...target,
      roundCount: Math.max(0, Math.min(500_000, target.roundCount + Math.round(delta))),
      updatedAt: new Date().toISOString(),
    };
    const next = get().firearms.map((f) => (f.id === id ? updated : f));
    persistVaultToStorage(next);
    set({ firearms: next });
    void syncVaultUpsertToCloud(updated);
  },

  markCleaned: (id) => {
    const target = get().firearms.find((f) => f.id === id);
    if (!target) return;
    const today = new Date().toISOString().slice(0, 10);
    const updated: VaultFirearm = {
      ...target,
      lastCleanedAt: today,
      status: target.status === 'cleaning' ? 'stored' : target.status,
      updatedAt: new Date().toISOString(),
    };
    const next = get().firearms.map((f) => (f.id === id ? updated : f));
    persistVaultToStorage(next);
    set({ firearms: next });
    void syncVaultUpsertToCloud(updated);
  },

  toggleFavorite: (id) => {
    const target = get().firearms.find((f) => f.id === id);
    if (!target) return;
    const updated: VaultFirearm = {
      ...target,
      isFavorite: !target.isFavorite,
      updatedAt: new Date().toISOString(),
    };
    const next = get().firearms.map((f) => (f.id === id ? updated : f));
    persistVaultToStorage(next);
    set({ firearms: next });
    void syncVaultUpsertToCloud(updated);
  },

  deleteFirearm: (id) => {
    const next = get().firearms.filter((f) => f.id !== id);
    persistVaultToStorage(next);
    set({ firearms: next });
    void syncVaultDeleteToCloud(id);
  },

  importFirearms: (incomingRaw) => {
    const existingIds = new Set(get().firearms.map((f) => f.id));
    const now = new Date().toISOString();
    const valid: VaultFirearm[] = [];

    incomingRaw.forEach((raw, idx) => {
      const clean = sanitizeVaultEntry(raw);
      if (!clean) return;
      valid.push({
        ...clean,
        id: existingIds.has(clean.id) ? `vault-imp-${Date.now()}-${idx}` : clean.id,
        updatedAt: now,
      });
    });

    if (valid.length === 0) return 0;
    const next = [...valid, ...get().firearms];
    persistVaultToStorage(next);
    set({ firearms: next });
    for (const item of valid) {
      void syncVaultUpsertToCloud(item);
    }
    return valid.length;
  },
}));
