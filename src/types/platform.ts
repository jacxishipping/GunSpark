export type PlatformId = 'compact' | 'fullsize' | 'micro' | 'rimfire';

export type BuiltinFinishId =
  | 'black-nitride'
  | 'gold-tin'
  | 'copper-ticn'
  | 'satin-stainless'
  | 'spectrum-pvd';

export type FinishId = BuiltinFinishId | `custom-${string}`;

export interface FinishDefinition {
  id: FinishId;
  name: string;
  shortName: string;
  description: string;
  swatchHex: string;
  swatchGradient?: string;
  colorHex: string;
  metalness: number;
  roughness: number;
  clearcoat: number;
  clearcoatRoughness: number;
  anisotropy: number;
  iridescence: number;
  iridescenceIOR: number;
  envMapIntensity: number;
  priceDelta: number;
  isCustom?: boolean;
}

export interface PlatformDimensions {
  slideLength: number;
  slideHeight: number;
  slideWidth: number;
  barrelLength: number;
  barrelRadius: number;
  gripHeight: number;
  gripAngle: number;
  gripDepth: number;
  gripWidth: number;
  railLength: number;
  isTubularReceiver?: boolean;
}

export interface PlatformDefinition {
  id: PlatformId;
  code: string;
  name: string;
  familyLabel: string;
  tagline: string;
  description: string;
  basePrice: number;
  baseWeightOz: number;
  baseRecoilRating: number; // Fictional 0-100 control score
  baseAccuracyRating: number; // Fictional 0-100 precision score
  defaultFinish: FinishId;
  frameDefaultFinish: FinishId;
  dimensions: PlatformDimensions;
  defaultEquipped: Record<string, string | null>;
}
