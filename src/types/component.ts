import type { FinishId, PlatformId } from './platform';

export type SlotCategory =
  | 'MUZZLE'
  | 'OPTIC'
  | 'RAIL'
  | 'MAG'
  | 'BARREL'
  | 'SLIDE'
  | 'TRIGGER'
  | 'FRAME'
  | 'ACCESSORY';

export const ALL_SLOTS: SlotCategory[] = [
  'MUZZLE',
  'OPTIC',
  'RAIL',
  'MAG',
  'BARREL',
  'SLIDE',
  'TRIGGER',
  'FRAME',
  'ACCESSORY',
];

export const SLOT_LABELS: Record<SlotCategory, { label: string; short: string; required: boolean }> = {
  MUZZLE: { label: 'Muzzle Device', short: 'MUZZLE', required: false },
  OPTIC: { label: 'Optic System', short: 'OPTIC', required: false },
  RAIL: { label: 'Rail Interface', short: 'RAIL', required: false },
  MAG: { label: 'Magazine Base', short: 'MAG', required: true },
  BARREL: { label: 'Barrel Profile', short: 'BARREL', required: true },
  SLIDE: { label: 'Upper Slide', short: 'SLIDE', required: true },
  TRIGGER: { label: 'Trigger Shoe', short: 'TRIGGER', required: true },
  FRAME: { label: 'Lower Frame', short: 'FRAME', required: true },
  ACCESSORY: { label: 'Rail Accessory', short: 'ACCESSORY', required: false },
};

export type GeometryVariant =
  | 'muzzle-thread-protector'
  | 'muzzle-dual-comp'
  | 'muzzle-linear-brake'
  | 'optic-iron-sights'
  | 'optic-micro-reflex'
  | 'optic-enclosed-match'
  | 'rail-flush'
  | 'rail-picatinny-ext'
  | 'rail-frame-weight'
  | 'mag-flush'
  | 'mag-plus2-billet'
  | 'mag-plus5-comp'
  | 'barrel-standard'
  | 'barrel-fluted-match'
  | 'barrel-threaded-pro'
  | 'slide-oem'
  | 'slide-window-pro'
  | 'slide-aero-serrated'
  | 'trigger-curved'
  | 'trigger-flat-match'
  | 'trigger-skeleton-pro'
  | 'frame-polymer'
  | 'frame-stippled-ergo'
  | 'frame-alloy-match'
  | 'acc-compact-light'
  | 'acc-laser-module'
  | 'acc-thumb-rest';

export interface CosmeticModifiers {
  recoilControlDelta: number; // Fictional modifier
  virtualAccuracyDelta: number; // Fictional modifier
  ergonomicsNote: string;
}

export interface CatalogComponent {
  id: string;
  sku: string;
  name: string;
  category: SlotCategory;
  compatiblePlatforms: PlatformId[];
  description: string;
  material: string;
  defaultFinish: FinishId;
  price: number;
  weightOz: number;
  geometryVariant: GeometryVariant;
  modifiers: CosmeticModifiers;
  featured?: boolean;
  isCustom?: boolean;
  modelDataUrl?: string | null;
  modelFileName?: string | null;
}
