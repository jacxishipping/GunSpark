import { create } from 'zustand';

export type RangeBagPurpose = 'range-day' | 'competition' | 'training' | 'home-defense';

export interface RangeBagChecklistItem {
  id: string;
  label: string;
  checked: boolean;
}

export interface RangeBagKit {
  id: string;
  name: string;
  purpose: RangeBagPurpose;
  firearmIds: string[];
  ammoLotId: string | null;
  plannedRounds: number;
  spareMagCount: number;
  checklist: RangeBagChecklistItem[];
  notes?: string;
  updatedAt: string;
}

export const RANGE_BAG_PURPOSE_LABELS: Record<RangeBagPurpose, string> = {
  'range-day': 'Range Day',
  competition: 'Competition Match',
  training: 'Tactical Training',
  'home-defense': 'Ready Kit',
};

const STORAGE_KEY = 'tp3d_vault_range_bags_v1';

export const DEFAULT_GEAR_CHECKLIST: RangeBagChecklistItem[] = [
  { id: 'gear-ear', label: 'Electronic Ear Protection', checked: true },
  { id: 'gear-eye', label: 'ANSI Z87+ Ballistic Eye Pro', checked: true },
  { id: 'gear-targets', label: 'Paper Targets & Staple Gun', checked: false },
  { id: 'gear-timer', label: 'Shot Timer & Mag Loader', checked: false },
  { id: 'gear-battery', label: 'Spare CR2032 Optic Battery & Torx Key', checked: true },
  { id: 'gear-clean', label: 'Field Cleaning Cloth & Bore Snake', checked: false },
  { id: 'gear-ifak', label: 'Range IFAK / Trauma Kit', checked: true },
];

const STARTER_BAGS: RangeBagKit[] = [
  {
    id: 'bag-starter-weekend',
    name: 'Weekend Range Day',
    purpose: 'range-day',
    firearmIds: ['vault-starter-duty-compact', 'vault-starter-rimfire-target'],
    ammoLotId: 'ammo-starter-9mm-fmj',
    plannedRounds: 150,
    spareMagCount: 4,
    checklist: DEFAULT_GEAR_CHECKLIST.map((item) => ({ ...item })),
    notes: 'Zero verification at 15m + rimfire suppressor warm-up.',
    updatedAt: '2025-02-18T12:00:00.000Z',
  },
  {
    id: 'bag-starter-uspsa',
    name: 'USPSA Match Loadout',
    purpose: 'competition',
    firearmIds: ['vault-starter-race-full'],
    ammoLotId: 'ammo-starter-9mm-fmj',
    plannedRounds: 250,
    spareMagCount: 5,
    checklist: [
      { id: 'uspsa-belt', label: 'Competition Rig, Holster & 4 Mag Pouches', checked: true },
      { id: 'uspsa-ear', label: 'Active Ear Pro + Foam Plugs', checked: true },
      { id: 'uspsa-eye', label: 'Clear & Amber Lens Eye Pro', checked: true },
      { id: 'uspsa-chalk', label: 'Grip Chalk & Microfiber Lens Wipe', checked: false },
      { id: 'uspsa-tools', label: 'Optic Witness-Mark Check & Spare Battery', checked: true },
      { id: 'uspsa-water', label: 'Hydration & Match Snacks', checked: false },
    ],
    notes: 'Carry Optics division match kit with 250 rds 124gr FMJ.',
    updatedAt: '2025-02-20T12:00:00.000Z',
  },
];

function loadBags(): RangeBagKit[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return STARTER_BAGS;
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return STARTER_BAGS;
    return parsed as RangeBagKit[];
  } catch {
    return STARTER_BAGS;
  }
}

function saveBags(bags: RangeBagKit[]): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(bags));
  } catch {
    // Ignore storage quota errors
  }
}

interface RangeBagState {
  bags: RangeBagKit[];
  upsertBag: (
    bag: Omit<RangeBagKit, 'id' | 'updatedAt'> & { id?: string }
  ) => RangeBagKit;
  deleteBag: (id: string) => void;
  toggleChecklistItem: (bagId: string, itemId: string) => void;
  addChecklistItem: (bagId: string, label: string) => void;
  removeChecklistItem: (bagId: string, itemId: string) => void;
  resetChecklist: (bagId: string) => void;
}

export const useRangeBagStore = create<RangeBagState>((set) => ({
  bags: loadBags(),

  upsertBag: (input) => {
    const now = new Date().toISOString();
    const record: RangeBagKit = {
      ...input,
      id: input.id ?? `bag-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      updatedAt: now,
    };
    set((state) => {
      const exists = state.bags.some((b) => b.id === record.id);
      const next = exists
        ? state.bags.map((b) => (b.id === record.id ? record : b))
        : [record, ...state.bags];
      saveBags(next);
      return { bags: next };
    });
    return record;
  },

  deleteBag: (id) =>
    set((state) => {
      const next = state.bags.filter((b) => b.id !== id);
      saveBags(next);
      return { bags: next };
    }),

  toggleChecklistItem: (bagId, itemId) =>
    set((state) => {
      const next = state.bags.map((b) => {
        if (b.id !== bagId) return b;
        return {
          ...b,
          updatedAt: new Date().toISOString(),
          checklist: b.checklist.map((item) =>
            item.id === itemId ? { ...item, checked: !item.checked } : item
          ),
        };
      });
      saveBags(next);
      return { bags: next };
    }),

  addChecklistItem: (bagId, label) => {
    const trimmed = label.trim();
    if (!trimmed) return;
    set((state) => {
      const next = state.bags.map((b) => {
        if (b.id !== bagId) return b;
        return {
          ...b,
          updatedAt: new Date().toISOString(),
          checklist: [
            ...b.checklist,
            {
              id: `chk-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
              label: trimmed,
              checked: false,
            },
          ],
        };
      });
      saveBags(next);
      return { bags: next };
    });
  },

  removeChecklistItem: (bagId, itemId) =>
    set((state) => {
      const next = state.bags.map((b) => {
        if (b.id !== bagId) return b;
        return {
          ...b,
          updatedAt: new Date().toISOString(),
          checklist: b.checklist.filter((item) => item.id !== itemId),
        };
      });
      saveBags(next);
      return { bags: next };
    }),

  resetChecklist: (bagId) =>
    set((state) => {
      const next = state.bags.map((b) => {
        if (b.id !== bagId) return b;
        return {
          ...b,
          updatedAt: new Date().toISOString(),
          checklist: b.checklist.map((item) => ({ ...item, checked: false })),
        };
      });
      saveBags(next);
      return { bags: next };
    }),
}));
