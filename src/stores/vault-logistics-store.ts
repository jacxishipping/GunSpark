import { create } from 'zustand';
import { auth, authFetch } from '../lib/firebase';
import type {
  VaultAmmoLot,
  VaultMaintenanceLog,
  VaultMaintenanceLogType,
} from '../types/vault-logistics';

const AMMO_STORAGE_KEY = 'tp3d_vault_ammo_v1';
const MAINT_STORAGE_KEY = 'tp3d_vault_maintenance_v1';

const STARTER_AMMO_LOTS: VaultAmmoLot[] = [
  {
    id: 'ammo-starter-9mm-fmj',
    caliber: '9mm Luger',
    brand: 'Federal American Eagle',
    grain: 124,
    bulletType: 'FMJ',
    roundsOnHand: 650,
    costPerBox: 14.5,
    boxSize: 50,
    storageLocation: 'Ammo Can A — Range Shelf',
    notes: 'Primary range practice lot',
    updatedAt: '2025-02-15T12:00:00.000Z',
  },
  {
    id: 'ammo-starter-9mm-jhp',
    caliber: '9mm Luger',
    brand: 'Speer Gold Dot',
    grain: 124,
    bulletType: 'JHP',
    roundsOnHand: 150,
    costPerBox: 32.0,
    boxSize: 50,
    storageLocation: 'Main Safe — Top Shelf',
    notes: 'Carry & defensive stock',
    updatedAt: '2025-02-10T12:00:00.000Z',
  },
  {
    id: 'ammo-starter-22lr',
    caliber: '.22 LR',
    brand: 'CCI Mini-Mag',
    grain: 40,
    bulletType: 'CPRN',
    roundsOnHand: 1000,
    costPerBox: 10.5,
    boxSize: 100,
    storageLocation: 'Ammo Can B — Rimfire',
    notes: 'Reliable target & suppressor training',
    updatedAt: '2025-02-01T12:00:00.000Z',
  },
];

const STARTER_MAINT_LOGS: VaultMaintenanceLog[] = [
  {
    id: 'maint-starter-optic-1',
    firearmId: 'vault-starter-duty-compact',
    logType: 'optic-battery',
    loggedDate: '2025-01-12',
    nextDueDate: '2026-01-12',
    roundCountAtLog: 420,
    notes: 'Installed fresh Energizer CR2032 cell; verified 15m zero.',
    createdAt: '2025-01-12T10:00:00.000Z',
  },
  {
    id: 'maint-starter-spring-1',
    firearmId: 'vault-starter-race-full',
    logType: 'recoil-spring',
    loggedDate: '2025-01-28',
    nextDueDate: '2026-07-01',
    roundCountAtLog: 1250,
    notes: 'Inspected 15 lb recoil spring assembly; replace at 3,000 rounds.',
    createdAt: '2025-01-28T10:00:00.000Z',
  },
  {
    id: 'maint-starter-clean-1',
    firearmId: 'vault-starter-rimfire-target',
    logType: 'cleaning',
    loggedDate: '2025-02-18',
    nextDueDate: '2025-05-18',
    roundCountAtLog: 880,
    notes: 'Cleaned bolt face, chamber, and compensator baffles.',
    createdAt: '2025-02-18T10:00:00.000Z',
  },
];

function loadLocal<T>(key: string, fallback: T[]): T[] {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return fallback;
    return parsed as T[];
  } catch {
    return fallback;
  }
}

function saveLocal<T>(key: string, items: T[]): void {
  try {
    localStorage.setItem(key, JSON.stringify(items));
  } catch {
    // Ignore storage quota errors
  }
}

async function pushAmmoToCloud(lot: VaultAmmoLot): Promise<void> {
  if (!auth.currentUser) return;
  try {
    await authFetch('/api/vault/ammo', {
      method: 'POST',
      body: JSON.stringify(lot),
    });
  } catch {
    // Local persistence still succeeds
  }
}

async function deleteAmmoFromCloud(id: string): Promise<void> {
  if (!auth.currentUser) return;
  try {
    await authFetch(`/api/vault/ammo/${encodeURIComponent(id)}`, { method: 'DELETE' });
  } catch {
    // Non-blocking
  }
}

async function pushMaintToCloud(log: VaultMaintenanceLog): Promise<void> {
  if (!auth.currentUser) return;
  try {
    await authFetch('/api/vault/maintenance', {
      method: 'POST',
      body: JSON.stringify(log),
    });
  } catch {
    // Local persistence still succeeds
  }
}

async function deleteMaintFromCloud(id: string): Promise<void> {
  if (!auth.currentUser) return;
  try {
    await authFetch(`/api/vault/maintenance/${encodeURIComponent(id)}`, { method: 'DELETE' });
  } catch {
    // Non-blocking
  }
}

interface VaultLogisticsState {
  ammoLots: VaultAmmoLot[];
  maintenanceLogs: VaultMaintenanceLog[];
  syncing: boolean;
  syncFromCloud: () => Promise<void>;
  upsertAmmoLot: (input: Omit<VaultAmmoLot, 'id' | 'updatedAt'> & { id?: string }) => VaultAmmoLot;
  adjustAmmoRounds: (id: string, delta: number) => void;
  deleteAmmoLot: (id: string) => void;
  addMaintenanceLog: (input: {
    firearmId: string;
    logType: VaultMaintenanceLogType;
    loggedDate: string;
    nextDueDate?: string;
    roundCountAtLog: number;
    notes?: string;
  }) => VaultMaintenanceLog;
  deleteMaintenanceLog: (id: string) => void;
}

export const useVaultLogisticsStore = create<VaultLogisticsState>((set, get) => ({
  ammoLots: loadLocal<VaultAmmoLot>(AMMO_STORAGE_KEY, STARTER_AMMO_LOTS),
  maintenanceLogs: loadLocal<VaultMaintenanceLog>(MAINT_STORAGE_KEY, STARTER_MAINT_LOGS),
  syncing: false,

  syncFromCloud: async () => {
    if (!auth.currentUser) return;
    set({ syncing: true });
    try {
      const [ammoRes, maintRes] = await Promise.all([
        authFetch('/api/vault/ammo'),
        authFetch('/api/vault/maintenance'),
      ]);

      if (ammoRes.ok) {
        const data = (await ammoRes.json()) as { ammoLots?: VaultAmmoLot[] };
        const remoteLots = Array.isArray(data.ammoLots) ? data.ammoLots : [];
        const localLots = get().ammoLots;
        const map = new Map<string, VaultAmmoLot>();
        for (const l of localLots) map.set(l.id, l);
        for (const r of remoteLots) map.set(r.id, r);
        const merged = Array.from(map.values());
        saveLocal(AMMO_STORAGE_KEY, merged);
        set({ ammoLots: merged });

        if (remoteLots.length === 0 && localLots.length > 0) {
          await Promise.all(localLots.map((l) => pushAmmoToCloud(l)));
        }
      }

      if (maintRes.ok) {
        const data = (await maintRes.json()) as { logs?: VaultMaintenanceLog[] };
        const remoteLogs = Array.isArray(data.logs) ? data.logs : [];
        const localLogs = get().maintenanceLogs;
        const map = new Map<string, VaultMaintenanceLog>();
        for (const l of localLogs) map.set(l.id, l);
        for (const r of remoteLogs) map.set(r.id, r);
        const merged = Array.from(map.values()).sort((a, b) =>
          b.loggedDate.localeCompare(a.loggedDate)
        );
        saveLocal(MAINT_STORAGE_KEY, merged);
        set({ maintenanceLogs: merged });

        if (remoteLogs.length === 0 && localLogs.length > 0) {
          await Promise.all(localLogs.map((l) => pushMaintToCloud(l)));
        }
      }
    } catch {
      // Fall back silently to local storage
    } finally {
      set({ syncing: false });
    }
  },

  upsertAmmoLot: (input) => {
    const now = new Date().toISOString();
    const id = input.id || `ammo-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const record: VaultAmmoLot = {
      id,
      caliber: input.caliber.trim() || '9mm Luger',
      brand: input.brand.trim() || 'Range Ammo',
      grain: Math.max(10, Math.round(input.grain || 124)),
      bulletType: input.bulletType.trim() || 'FMJ',
      roundsOnHand: Math.max(0, Math.round(input.roundsOnHand || 0)),
      costPerBox: Math.max(0, Number(input.costPerBox) || 0),
      boxSize: Math.max(1, Math.round(input.boxSize || 50)),
      storageLocation: input.storageLocation.trim() || 'Main Safe',
      notes: input.notes?.trim() || undefined,
      updatedAt: now,
    };

    set((s) => {
      const exists = s.ammoLots.some((l) => l.id === id);
      const next = exists
        ? s.ammoLots.map((l) => (l.id === id ? record : l))
        : [record, ...s.ammoLots];
      saveLocal(AMMO_STORAGE_KEY, next);
      return { ammoLots: next };
    });

    void pushAmmoToCloud(record);
    return record;
  },

  adjustAmmoRounds: (id, delta) => {
    let updated: VaultAmmoLot | null = null;
    set((s) => {
      const next = s.ammoLots.map((l) => {
        if (l.id !== id) return l;
        updated = {
          ...l,
          roundsOnHand: Math.max(0, l.roundsOnHand + delta),
          updatedAt: new Date().toISOString(),
        };
        return updated;
      });
      saveLocal(AMMO_STORAGE_KEY, next);
      return { ammoLots: next };
    });
    if (updated) void pushAmmoToCloud(updated);
  },

  deleteAmmoLot: (id) => {
    set((s) => {
      const next = s.ammoLots.filter((l) => l.id !== id);
      saveLocal(AMMO_STORAGE_KEY, next);
      return { ammoLots: next };
    });
    void deleteAmmoFromCloud(id);
  },

  addMaintenanceLog: (input) => {
    const now = new Date().toISOString();
    const record: VaultMaintenanceLog = {
      id: `maint-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      firearmId: input.firearmId,
      logType: input.logType,
      loggedDate: input.loggedDate || now.slice(0, 10),
      nextDueDate: input.nextDueDate || undefined,
      roundCountAtLog: Math.max(0, Math.round(input.roundCountAtLog || 0)),
      notes: input.notes?.trim() || undefined,
      createdAt: now,
    };

    set((s) => {
      const next = [record, ...s.maintenanceLogs].sort((a, b) =>
        b.loggedDate.localeCompare(a.loggedDate)
      );
      saveLocal(MAINT_STORAGE_KEY, next);
      return { maintenanceLogs: next };
    });

    void pushMaintToCloud(record);
    return record;
  },

  deleteMaintenanceLog: (id) => {
    set((s) => {
      const next = s.maintenanceLogs.filter((l) => l.id !== id);
      saveLocal(MAINT_STORAGE_KEY, next);
      return { maintenanceLogs: next };
    });
    void deleteMaintFromCloud(id);
  },
}));
