import type { BuildStatistics } from '../../types/build';
import { ALL_SLOTS, type SlotCategory } from '../../types/component';
import type { FinishId, PlatformId } from '../../types/platform';
import { COMPONENT_BY_ID } from '../catalog/components';
import { getFinishById } from '../catalog/finishes';
import { PLATFORMS } from '../catalog/platforms';

export interface BuildConfigurationInput {
  platformId: PlatformId;
  globalFinish: FinishId;
  equipped: Record<SlotCategory, string | null>;
  slotFinishes: Partial<Record<SlotCategory, FinishId>>;
}

export function calculateBuildStatistics(config: BuildConfigurationInput): BuildStatistics {
  const platform = PLATFORMS[config.platformId];
  let totalMsrp = 0;
  let totalWeightOz = 2.4; // Base internal cosmetic hardware fasteners
  let equippedCount = 0;
  let recoilScore = platform.baseRecoilRating;
  let accuracyScore = platform.baseAccuracyRating;

  const finishCounts = new Map<FinishId, number>();

  for (const slot of ALL_SLOTS) {
    const componentId = config.equipped[slot];
    if (!componentId) continue;
    const component = COMPONENT_BY_ID[componentId];
    if (!component) continue;

    equippedCount += 1;
    const effectiveFinish: FinishId =
      config.slotFinishes[slot] ?? config.globalFinish ?? component.defaultFinish;
    const finishDef = getFinishById(effectiveFinish);

    totalMsrp += component.price + (finishDef?.priceDelta ?? 0);
    totalWeightOz += component.weightOz;
    recoilScore += component.modifiers.recoilControlDelta;
    accuracyScore += component.modifiers.virtualAccuracyDelta;

    finishCounts.set(effectiveFinish, (finishCounts.get(effectiveFinish) ?? 0) + 1);
  }

  // Clamp fictional ratings between 10 and 99
  const fictionalRecoilRating = Math.max(10, Math.min(99, Math.round(recoilScore)));
  const virtualAccuracyRating = Math.max(10, Math.min(99, Math.round(accuracyScore)));
  const completenessPercent = Math.round((equippedCount / ALL_SLOTS.length) * 100);

  // Summarize dominant finishes
  const sortedFinishes = [...finishCounts.entries()].sort((a, b) => b[1] - a[1]);
  let finishSummary = getFinishById(config.globalFinish).shortName;
  if (sortedFinishes.length === 1) {
    finishSummary = getFinishById(sortedFinishes[0][0]).name;
  } else if (sortedFinishes.length >= 2) {
    finishSummary = `${getFinishById(sortedFinishes[0][0]).shortName} / ${getFinishById(sortedFinishes[1][0]).shortName}`;
  }

  return {
    totalMsrp,
    totalWeightOz: Number(totalWeightOz.toFixed(1)),
    equippedCount,
    totalSlots: ALL_SLOTS.length,
    completenessPercent,
    fictionalRecoilRating,
    virtualAccuracyRating,
    finishSummary,
  };
}
