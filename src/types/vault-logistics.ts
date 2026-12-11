export interface VaultAmmoLot {
  id: string;
  caliber: string;
  brand: string;
  grain: number;
  bulletType: string;
  roundsOnHand: number;
  costPerBox: number;
  boxSize: number;
  storageLocation: string;
  notes?: string;
  updatedAt: string;
}

export type VaultMaintenanceLogType =
  | 'cleaning'
  | 'optic-battery'
  | 'recoil-spring'
  | 'inspection';

export interface VaultMaintenanceLog {
  id: string;
  firearmId: string;
  logType: VaultMaintenanceLogType;
  loggedDate: string;
  nextDueDate?: string;
  roundCountAtLog: number;
  notes?: string;
  createdAt: string;
}

export interface GunsmithRecommendedPairing {
  slot: string;
  suggestedComponentId: string | null;
  title: string;
  rationale: string;
}

export interface GunsmithAdvisorResponse {
  loadoutSummary: string;
  compatibilityScore: number;
  balanceAssessment: string;
  recommendedPairings: GunsmithRecommendedPairing[];
  holsterFitNotes: string[];
  maintenanceSchedule: Array<{
    interval: string;
    task: string;
  }>;
  ergonomicTips: string[];
}
