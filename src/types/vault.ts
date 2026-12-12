import type { SlotCategory } from './component';
import type { ActiveReconstructedModel } from './image-to-3d';
import type { FinishId, PlatformId } from './platform';

export type VaultFirearmStatus = 'stored' | 'range-ready' | 'cleaning' | 'maintenance';

export type VaultFirearmCondition = 'Factory New' | 'Excellent' | 'Good' | 'Needs Service';

export const VAULT_STATUS_LABELS: Record<VaultFirearmStatus, string> = {
  stored: 'Stored in Safe',
  'range-ready': 'Range Ready',
  cleaning: 'Cleaning Queue',
  maintenance: 'Maintenance',
};

export const VAULT_LOCATIONS = [
  'Main Safe · Rack A',
  'Main Safe · Rack B',
  'Quick-Access Lockbox',
  'Range Bag',
  'Armorers Workbench',
] as const;

export const COMMON_CALIBERS = [
  '9mm Luger',
  '.40 S&W',
  '.45 ACP',
  '.22 LR',
  '10mm Auto',
  '.380 ACP',
  '5.56 NATO',
  '.300 BLK',
] as const;

export interface VaultFirearm {
  id: string;
  nickname: string;
  manufacturer: string;
  modelName: string;
  caliber: string;
  serialNumber?: string;
  storageLocation: string;
  status: VaultFirearmStatus;
  condition: VaultFirearmCondition;
  roundCount: number;
  purchasePrice?: number;
  acquiredDate?: string;
  lastCleanedAt?: string;
  notes?: string;
  isFavorite: boolean;
  thumbnailDataUrl?: string | null;
  reconstructedModel?: ActiveReconstructedModel | null;
  platformId: PlatformId;
  globalFinish: FinishId;
  equipped: Record<SlotCategory, string | null>;
  slotFinishes: Partial<Record<SlotCategory, FinishId>>;
  createdAt: string;
  updatedAt: string;
}

export interface VaultFirearmDraft {
  id?: string;
  nickname: string;
  manufacturer: string;
  modelName: string;
  caliber: string;
  serialNumber?: string;
  storageLocation: string;
  status: VaultFirearmStatus;
  condition: VaultFirearmCondition;
  roundCount: number;
  purchasePrice?: number;
  acquiredDate?: string;
  lastCleanedAt?: string;
  notes?: string;
  isFavorite?: boolean;
  thumbnailDataUrl?: string | null;
  reconstructedModel?: ActiveReconstructedModel | null;
  platformId: PlatformId;
  globalFinish: FinishId;
  equipped: Record<SlotCategory, string | null>;
  slotFinishes: Partial<Record<SlotCategory, FinishId>>;
}
