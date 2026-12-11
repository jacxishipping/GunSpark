import type { FinishId, PlatformId } from './platform';
import type { SlotCategory } from './component';

export type PresetId =
  | 'classic'
  | 'edc-style'
  | 'competition-style'
  | 'night-ops'
  | 'tactical-elite'
  | 'minimalist-titanium'
  | 'bronze-artisan'
  | 'spectrum-showcase';

export interface PresetDefinition {
  id: PresetId;
  name: string;
  description: string;
  globalFinish: FinishId;
  slotsByPlatform: Record<
    PlatformId,
    {
      equipped: Record<SlotCategory, string | null>;
      finishes: Partial<Record<SlotCategory, FinishId>>;
    }
  >;
}

export interface SavedBuild {
  schemaVersion: 1;
  id: string;
  name: string;
  notes?: string;
  platformId: PlatformId;
  globalFinish: FinishId;
  equipped: Record<SlotCategory, string | null>;
  slotFinishes: Partial<Record<SlotCategory, FinishId>>;
  createdAt: string;
  updatedAt: string;
  presetOrigin?: PresetId | null;
}

export interface BuildStatistics {
  totalMsrp: number;
  totalWeightOz: number;
  equippedCount: number;
  totalSlots: number;
  completenessPercent: number;
  fictionalRecoilRating: number; // 0-100
  virtualAccuracyRating: number; // 0-100
  finishSummary: string;
}
