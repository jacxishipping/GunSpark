import type { BuiltinFinishId, FinishDefinition, FinishId } from '../../types/platform';

export const FINISHES: Record<string, FinishDefinition> = {
  'black-nitride': {
    id: 'black-nitride',
    name: 'Black Nitride',
    shortName: 'Nitride',
    description: 'Deep matte-satin charcoal finish with subtle micro-metallic sheen.',
    swatchHex: '#1F242D',
    colorHex: '#232831',
    metalness: 0.78,
    roughness: 0.34,
    clearcoat: 0.14,
    clearcoatRoughness: 0.32,
    anisotropy: 0.35,
    iridescence: 0.0,
    iridescenceIOR: 1.3,
    envMapIntensity: 1.15,
    priceDelta: 0,
  },
  'gold-tin': {
    id: 'gold-tin',
    name: 'Gold TiN',
    shortName: 'Gold TiN',
    description: 'Titanium Nitride-inspired brushed warm gold PVD coating.',
    swatchHex: '#D4A238',
    swatchGradient: 'linear-gradient(135deg, #E8C563 0%, #C69128 55%, #9B6E1A 100%)',
    colorHex: '#D6A63E',
    metalness: 0.94,
    roughness: 0.19,
    clearcoat: 0.32,
    clearcoatRoughness: 0.14,
    anisotropy: 0.72,
    iridescence: 0.04,
    iridescenceIOR: 1.3,
    envMapIntensity: 1.35,
    priceDelta: 35,
  },
  'copper-ticn': {
    id: 'copper-ticn',
    name: 'Copper TiCN',
    shortName: 'Copper',
    description: 'Warm bronze-copper Titanium Carbonitride satin metallic finish.',
    swatchHex: '#B86E48',
    swatchGradient: 'linear-gradient(135deg, #D58B62 0%, #B3643D 55%, #844528 100%)',
    colorHex: '#BD7049',
    metalness: 0.92,
    roughness: 0.22,
    clearcoat: 0.28,
    clearcoatRoughness: 0.18,
    anisotropy: 0.65,
    iridescence: 0.05,
    iridescenceIOR: 1.35,
    envMapIntensity: 1.3,
    priceDelta: 35,
  },
  'satin-stainless': {
    id: 'satin-stainless',
    name: 'Satin Stainless',
    shortName: 'Stainless',
    description: 'Fine bead-blasted brushed stainless steel industrial finish.',
    swatchHex: '#CBD2DC',
    swatchGradient: 'linear-gradient(135deg, #E5E9F0 0%, #BFC7D3 55%, #9BA5B4 100%)',
    colorHex: '#CFD6DF',
    metalness: 0.9,
    roughness: 0.24,
    clearcoat: 0.2,
    clearcoatRoughness: 0.22,
    anisotropy: 0.78,
    iridescence: 0.0,
    iridescenceIOR: 1.3,
    envMapIntensity: 1.25,
    priceDelta: 15,
  },
  'spectrum-pvd': {
    id: 'spectrum-pvd',
    name: 'Spectrum PVD',
    shortName: 'Spectrum',
    description: 'Multi-angle iridescent thin-film PVD aesthetic coating.',
    swatchHex: '#6E78C9',
    swatchGradient:
      'linear-gradient(135deg, #38BDF8 0%, #6366F1 38%, #A855F7 68%, #F59E0B 100%)',
    colorHex: '#6F7DB8',
    metalness: 0.96,
    roughness: 0.14,
    clearcoat: 0.45,
    clearcoatRoughness: 0.08,
    anisotropy: 0.5,
    iridescence: 1.0,
    iridescenceIOR: 1.65,
    envMapIntensity: 1.45,
    priceDelta: 55,
  },
};

export const BUILTIN_FINISH_IDS = new Set<BuiltinFinishId>([
  'black-nitride',
  'satin-stainless',
  'gold-tin',
  'copper-ticn',
  'spectrum-pvd',
]);

export const FINISH_LIST: FinishDefinition[] = [
  FINISHES['black-nitride'],
  FINISHES['satin-stainless'],
  FINISHES['gold-tin'],
  FINISHES['copper-ticn'],
  FINISHES['spectrum-pvd'],
];

export function syncCustomFinishesIntoRegistry(customFinishes: FinishDefinition[]): void {
  for (const key of Object.keys(FINISHES)) {
    if (!BUILTIN_FINISH_IDS.has(key as BuiltinFinishId)) {
      delete FINISHES[key];
    }
  }
  for (const fin of customFinishes) {
    if (!BUILTIN_FINISH_IDS.has(fin.id as BuiltinFinishId)) {
      FINISHES[fin.id] = { ...fin, isCustom: true };
    }
  }
}

export function getFinishById(id: FinishId | string | null | undefined): FinishDefinition {
  if (id && FINISHES[id]) {
    return FINISHES[id];
  }
  return FINISHES['black-nitride'];
}
