import { COMPONENT_BY_ID } from './components';
import { PLATFORMS } from './platforms';
import type { SlotCategory } from '../../types/component';
import type { PlatformId } from '../../types/platform';

export interface HolsterFitmentProfile {
  shellStyle: string;
  retentionIndex: string;
  opticCutRequired: boolean;
  openMuzzleRequired: boolean;
  lightBearingRequired: boolean;
  suppressorSightsRecommended: boolean;
  fitmentRating: 'Standard Fit' | 'Optic-Ready Fit' | 'Custom Light-Bearing Fit';
  recommendedHolsters: string[];
  notes: string[];
}

export function analyzeHolsterFitment(
  platformId: PlatformId,
  equipped: Record<SlotCategory, string | null>
): HolsterFitmentProfile {
  const platform = PLATFORMS[platformId];
  const opticComp = equipped.OPTIC ? COMPONENT_BY_ID[equipped.OPTIC] : null;
  const barrelComp = equipped.BARREL ? COMPONENT_BY_ID[equipped.BARREL] : null;
  const muzzleComp = equipped.MUZZLE ? COMPONENT_BY_ID[equipped.MUZZLE] : null;
  const accComp = equipped.ACCESSORY ? COMPONENT_BY_ID[equipped.ACCESSORY] : null;
  const magComp = equipped.MAG ? COMPONENT_BY_ID[equipped.MAG] : null;

  const hasRedDot = Boolean(
    opticComp && opticComp.geometryVariant !== 'optic-iron-sights'
  );
  const hasExtendedMuzzle = Boolean(
    muzzleComp || barrelComp?.geometryVariant === 'barrel-threaded-pro'
  );
  const hasWeaponLight = Boolean(
    accComp &&
      (accComp.geometryVariant === 'acc-compact-light' ||
        accComp.geometryVariant === 'acc-laser-module')
  );
  const hasGasPedal = Boolean(
    accComp && accComp.geometryVariant === 'acc-thumb-rest'
  );
  const hasExtendedMag = Boolean(
    magComp && magComp.geometryVariant !== 'mag-flush'
  );

  const notes: string[] = [];
  if (hasRedDot) {
    notes.push(`Slide-mounted ${opticComp?.name} requires an optic-cut Kydex sweat guard.`);
  } else {
    notes.push('Standard slide top clears classic full-sweat-guard Kydex shells.');
  }

  if (hasExtendedMuzzle) {
    notes.push(
      muzzleComp
        ? `${muzzleComp.name} requires an open-bottom muzzle channel or full-size length shell.`
        : 'Threaded barrel extension requires an open-muzzle Kydex tip.'
    );
  }

  if (hasWeaponLight) {
    notes.push(
      `${accComp?.name} shifts passive retention from the trigger guard to the weapon-light bezel.`
    );
  } else if (hasGasPedal) {
    notes.push(
      'Side thumb ledge requires a heat-relieved competition race holster or thumb-rest relief channel.'
    );
  }

  if (hasExtendedMag) {
    notes.push('Extended magazine basepad benefits from a mid-ride cant or concealment wing claw.');
  }

  let fitmentRating: HolsterFitmentProfile['fitmentRating'] = 'Standard Fit';
  if (hasWeaponLight || hasGasPedal) {
    fitmentRating = 'Custom Light-Bearing Fit';
  } else if (hasRedDot || hasExtendedMuzzle) {
    fitmentRating = 'Optic-Ready Fit';
  }

  const shellStyle =
    platformId === 'rimfire'
      ? 'OWB Range & Field Polymer Mold'
      : hasGasPedal
        ? 'USPSA / Competition Open-Front Race Rig'
        : hasWeaponLight
          ? 'Light-Bearing 0.080" Molded Kydex IWB/OWB'
          : platformId === 'micro' || platformId === 'compact'
            ? 'AIWB / IWB Minimalist Optic-Cut Kydex'
            : 'OWB Duty / Retention Level II Kydex';

  const retentionIndex = hasWeaponLight
    ? 'Weapon-Light Bezel & Rail Clamp'
    : hasGasPedal
      ? 'Trigger Guard Lock Block'
      : 'Positive Trigger-Guard Detent Click';

  const recommendedHolsters: string[] = [];
  if (platformId === 'rimfire') {
    recommendedHolsters.push(`${platform.code} Target OWB Paddle Mold`);
    recommendedHolsters.push('Nylon / Kydex Range Belt Scabbard');
  } else if (hasWeaponLight) {
    recommendedHolsters.push(`${platform.code} Light-Bearing AIWB Sidecar (Optic Cut)`);
    recommendedHolsters.push(`${platform.code} Level-II Duty Light-Bearing OWB`);
  } else if (hasGasPedal) {
    recommendedHolsters.push(`${platform.code} Adjustable Hanger Competition Holster`);
  } else if (hasRedDot || hasExtendedMuzzle) {
    recommendedHolsters.push(`${platform.code} Optic-Ready Open-Muzzle AIWB`);
    recommendedHolsters.push(`${platform.code} Tactical Range OWB (Open Bottom)`);
  } else {
    recommendedHolsters.push(`${platform.code} Classic Molded Kydex IWB`);
    recommendedHolsters.push(`${platform.code} Pancake Range OWB`);
  }

  return {
    shellStyle,
    retentionIndex,
    opticCutRequired: hasRedDot,
    openMuzzleRequired: hasExtendedMuzzle,
    lightBearingRequired: hasWeaponLight,
    suppressorSightsRecommended: hasRedDot,
    fitmentRating,
    recommendedHolsters,
    notes,
  };
}
