import { z } from 'zod';
import type { SavedBuild } from '../../types/build';
import type { CatalogComponent, GeometryVariant, SlotCategory } from '../../types/component';
import type { FinishDefinition, FinishId, PlatformId } from '../../types/platform';
import type { CameraPreset } from '../../types/simulation';
import { PLATFORMS } from './platforms';

export const SAMPLE_VISUAL_ANALYSIS_RECORD = {
  schema_version: '2.0',
  record_type: 'visual_object_analysis',
  asset: {
    filename: 'image (1).jpg',
    media_type: 'image/jpeg',
    background: 'white',
    image_orientation: 'landscape',
    object_count: 1,
  },
  identification: {
    primary_category: 'firearm',
    secondary_category: 'handgun',
    object_type: 'semi_automatic_pistol',
    manufacturer: {
      name: 'Glock',
      confidence: 0.99,
    },
    model: {
      designation: 'Glock 23',
      generation: 'undetermined',
      confidence: 0.98,
    },
    country_of_origin_marking: 'Austria',
    caliber_marking: '.40',
    identification_confidence: 'high',
  },
  visual_analysis: {
    viewpoint: {
      camera_angle: 'side_profile',
      visible_side: 'left_side',
      perspective: 'near_orthographic',
      object_alignment: 'horizontal',
    },
    appearance: {
      primary_color: 'black',
      secondary_color: 'dark_gray',
      surface_finish: 'matte',
      overall_condition: 'appears_intact',
      visible_wear: 'not_obvious',
    },
    components: [
      {
        name: 'slide',
        material_appearance: 'metal',
        color: 'dark_gray',
        visible_features: [
          'manufacturer marking',
          'model marking',
          'caliber marking',
          'rear serrations',
        ],
      },
      {
        name: 'frame',
        material_appearance: 'polymer',
        color: 'black',
        visible_features: ['textured surface', 'integrated grip', 'accessory rail'],
      },
      {
        name: 'grip',
        material_appearance: 'polymer',
        texture: 'rough_textured',
        visible_features: ['ergonomic contour', 'textured gripping surface', 'manufacturer emblem'],
      },
      {
        name: 'trigger',
        visible: true,
        description: 'Visible trigger with integrated safety tab',
      },
      {
        name: 'sights',
        visible: true,
        description: 'Front and rear sight elements',
      },
      {
        name: 'magazine_base',
        visible: true,
        description: 'Magazine baseplate visible beneath grip',
      },
    ],
  },
  markings_analysis: {
    manufacturer_marking: 'GLOCK',
    model_marking: '23',
    country_marking: 'AUSTRIA',
    caliber_marking: '.40',
    marking_visibility: 'clearly_visible',
    transcription_method: 'visual_observation',
  },
  classification: {
    domain: 'firearms',
    object_family: 'pistols',
    manufacturer: 'Glock',
    model_family: 'Glock 23',
    identification_status: 'visually_identified',
  },
  ai_vision_metadata: {
    detection: {
      objects_detected: 1,
      primary_object: 'handgun',
      occlusion: 'low',
      background_complexity: 'low',
    },
    recognition: {
      brand_recognition: 'high',
      model_recognition: 'high',
      text_recognition: 'high',
      visual_similarity: 'not_calculated',
    },
    image_quality: {
      background: 'clean',
      lighting: 'even',
      sharpness: 'adequate',
      visibility: 'good',
    },
  },
  verification: {
    visually_observed: [
      'Glock manufacturer marking',
      'Model number 23',
      '.40 caliber marking',
      'Austrian marking',
      'Black polymer-style frame',
      'Dark metal-style slide',
    ],
    inferred: ['Polymer frame construction', 'Metal slide construction'],
    not_verified: [
      'Serial number',
      'Manufacturing date',
      'Exact generation',
      'Internal mechanism condition',
      'Authenticity',
      'Functional condition',
      'Ownership history',
      'Maintenance history',
    ],
  },
  data_quality: {
    overall_confidence: 0.97,
    confidence_scale: '0.0_to_1.0',
    limitations: [
      'Analysis is based exclusively on the supplied photograph.',
      'Internal components cannot be examined.',
      'Exact manufacturing specifications cannot be established from this image.',
    ],
  },
  output: {
    format: 'JSON',
    status: 'completed',
    intended_use: [
      'image recognition',
      'visual classification',
      'object cataloging',
      'AI dataset annotation',
      'metadata extraction',
    ],
  },
};

export const SAMPLE_VISUAL_ANALYSIS_JSON = JSON.stringify(SAMPLE_VISUAL_ANALYSIS_RECORD, null, 2);

const visualComponentSchema = z.object({
  name: z.string().trim().min(1).max(60),
  material_appearance: z.string().trim().max(60).optional(),
  color: z.string().trim().max(40).optional(),
  texture: z.string().trim().max(60).optional(),
  visible: z.boolean().optional(),
  description: z.string().trim().max(240).optional(),
  visible_features: z.array(z.string().trim().max(80)).max(16).optional(),
});

export const visualObjectAnalysisSchema = z.object({
  schema_version: z.string().optional(),
  record_type: z.string().optional(),
  asset: z
    .object({
      filename: z.string().optional(),
      media_type: z.string().optional(),
      background: z.string().optional(),
      image_orientation: z.string().optional(),
      object_count: z.number().optional(),
    })
    .optional(),
  identification: z
    .object({
      primary_category: z.string().optional(),
      secondary_category: z.string().optional(),
      object_type: z.string().optional(),
      manufacturer: z
        .object({
          name: z.string().optional(),
          confidence: z.number().optional(),
        })
        .optional(),
      model: z
        .object({
          designation: z.string().optional(),
          generation: z.string().optional(),
          confidence: z.number().optional(),
        })
        .optional(),
      country_of_origin_marking: z.string().optional(),
      caliber_marking: z.string().optional(),
      identification_confidence: z.string().optional(),
    })
    .optional(),
  visual_analysis: z.object({
    viewpoint: z
      .object({
        camera_angle: z.string().optional(),
        visible_side: z.string().optional(),
        perspective: z.string().optional(),
        object_alignment: z.string().optional(),
      })
      .optional(),
    appearance: z
      .object({
        primary_color: z.string().optional(),
        secondary_color: z.string().optional(),
        surface_finish: z.string().optional(),
        overall_condition: z.string().optional(),
        visible_wear: z.string().optional(),
      })
      .optional(),
    components: z.array(visualComponentSchema).min(1).max(24),
  }),
  markings_analysis: z
    .object({
      manufacturer_marking: z.string().optional(),
      model_marking: z.string().optional(),
      country_marking: z.string().optional(),
      caliber_marking: z.string().optional(),
    })
    .optional(),
  verification: z
    .object({
      visually_observed: z.array(z.string()).optional(),
      inferred: z.array(z.string()).optional(),
      not_verified: z.array(z.string()).optional(),
    })
    .optional(),
  data_quality: z
    .object({
      overall_confidence: z.number().min(0).max(1).optional(),
      limitations: z.array(z.string()).optional(),
    })
    .optional(),
});

export type VisualObjectAnalysisRecord = z.infer<typeof visualObjectAnalysisSchema>;

export interface VisualAnalysisImportPlan {
  displayName: string;
  manufacturer: string;
  model: string;
  caliber: string | null;
  country: string | null;
  confidencePct: number | null;
  viewpointLabel: string;
  surfaceSummary: string;
  platformId: PlatformId;
  cameraPreset: CameraPreset;
  build: SavedBuild;
  customFinishes: FinishDefinition[];
  catalogItems: CatalogComponent[];
  observedItems: string[];
  notVerifiedItems: string[];
  limitations: string[];
}

export function isVisualObjectAnalysisPayload(parsed: unknown): boolean {
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return false;
  const obj = parsed as Record<string, unknown>;
  if (obj.record_type === 'visual_object_analysis') return true;
  if (
    obj.visual_analysis &&
    typeof obj.visual_analysis === 'object' &&
    Array.isArray((obj.visual_analysis as Record<string, unknown>).components)
  ) {
    return true;
  }
  return false;
}

function slugify(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32);
}

function formatSnakeLabel(value: string | undefined): string {
  if (!value) return '';
  return value
    .replace(/[_-]+/g, ' ')
    .replace(/\b\w/g, (m) => m.toUpperCase());
}

function inferPlatform(record: VisualObjectAnalysisRecord): PlatformId {
  const haystack = [
    record.identification?.model?.designation,
    record.identification?.caliber_marking,
    record.markings_analysis?.model_marking,
    record.markings_analysis?.caliber_marking,
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();

  if (/\b(22\s*lr|\.22|rimfire|g?44)\b/.test(haystack)) {
    return 'rimfire';
  }
  if (/\b(43|43x|42|26|27|36|micro|subcompact|slim)\b/.test(haystack)) {
    return 'micro';
  }
  if (/\b(17|22|20|21|34|35|full\s*size|duty)\b/.test(haystack)) {
    return 'fullsize';
  }
  // Glock 23, 19, 32, 38 and standard mid-size handguns map to the compact platform
  return 'compact';
}

function inferCameraPreset(cameraAngle: string | undefined): CameraPreset {
  const lower = (cameraAngle ?? '').toLowerCase();
  if (lower.includes('side')) return 'side';
  if (lower.includes('top') || lower.includes('overhead')) return 'top';
  if (lower.includes('front') || lower.includes('muzzle')) return 'front';
  if (lower.includes('detail') || lower.includes('close')) return 'detail';
  return 'iso';
}

function resolveColorHex(colorName: string | undefined, isMetal: boolean): string {
  const c = (colorName ?? '').toLowerCase().replace(/[\s-]+/g, '_');
  const palette: Record<string, string> = {
    black: isMetal ? '#23272F' : '#1E2128',
    matte_black: '#1D2026',
    dark_gray: '#3E444E',
    dark_grey: '#3E444E',
    charcoal: '#323741',
    gray: '#646C77',
    grey: '#646C77',
    silver: '#C9CFD6',
    stainless: '#CFD5DC',
    fde: '#A58B6C',
    tan: '#B29979',
    olive: '#4E5B47',
    od_green: '#4E5B47',
    bronze: '#8C623E',
    copper: '#A86743',
    gold: '#D4A53B',
  };
  return palette[c] ?? (isMetal ? '#3A404A' : '#1E2128');
}

function createMaterialFinish(
  colorName: string | undefined,
  materialAppearance: string | undefined,
  surfaceFinish: string | undefined
): FinishDefinition {
  const isPolymer = (materialAppearance ?? '').toLowerCase().includes('polymer');
  const isMetal = !isPolymer;
  const isMatte = (surfaceFinish ?? 'matte').toLowerCase().includes('matte');
  const colorLabel = formatSnakeLabel(colorName || (isMetal ? 'dark_gray' : 'black'));
  const finishLabel = formatSnakeLabel(surfaceFinish || 'matte');
  const matLabel = isPolymer ? 'Polymer' : 'Metal';
  const hex = resolveColorHex(colorName, isMetal);

  const idSlug = slugify(`${finishLabel}-${colorLabel}-${matLabel}`) || 'studio-finish';
  return {
    id: `custom-va-${idSlug}` as FinishId,
    name: `${finishLabel} ${colorLabel} ${matLabel}`.slice(0, 50),
    shortName: `${colorLabel.split(' ')[0]} ${isPolymer ? 'Poly' : 'Steel'}`.slice(0, 20),
    description: `Extracted from visual analysis: ${finishLabel.toLowerCase()} ${colorLabel.toLowerCase()} ${matLabel.toLowerCase()} surface.`,
    swatchHex: hex,
    colorHex: hex,
    metalness: isPolymer ? 0.08 : isMatte ? 0.72 : 0.88,
    roughness: isPolymer ? (isMatte ? 0.78 : 0.54) : isMatte ? 0.52 : 0.24,
    clearcoat: isPolymer ? 0.04 : isMatte ? 0.1 : 0.35,
    clearcoatRoughness: isMatte ? 0.55 : 0.18,
    anisotropy: isMetal ? 0.28 : 0,
    iridescence: 0,
    iridescenceIOR: 1.3,
    envMapIntensity: isPolymer ? 0.85 : 1.15,
    priceDelta: 0,
    isCustom: true,
  };
}

function mapComponentToSlot(name: string): SlotCategory | null {
  const lower = name.trim().toLowerCase();
  if (lower.includes('slide') || lower.includes('upper')) return 'SLIDE';
  if (lower.includes('frame') || lower.includes('grip') || lower.includes('lower')) return 'FRAME';
  if (lower.includes('barrel')) return 'BARREL';
  if (lower.includes('trigger')) return 'TRIGGER';
  if (lower.includes('sight') || lower.includes('optic') || lower.includes('dot')) return 'OPTIC';
  if (lower.includes('mag')) return 'MAG';
  if (lower.includes('rail')) return 'RAIL';
  if (lower.includes('muzzle') || lower.includes('comp') || lower.includes('brake')) return 'MUZZLE';
  if (lower.includes('light') || lower.includes('laser') || lower.includes('accessory')) return 'ACCESSORY';
  return null;
}

function defaultVariantForSlot(slot: SlotCategory, description: string): GeometryVariant {
  const lower = description.toLowerCase();
  switch (slot) {
    case 'SLIDE':
      if (lower.includes('window') || lower.includes('cut')) return 'slide-window-pro';
      if (lower.includes('front serration') || lower.includes('aero')) return 'slide-aero-serrated';
      return 'slide-oem';
    case 'FRAME':
      if (lower.includes('alloy') || lower.includes('metal')) return 'frame-alloy-match';
      if (lower.includes('rough') || lower.includes('stippl') || lower.includes('textured')) {
        return 'frame-stippled-ergo';
      }
      return 'frame-polymer';
    case 'TRIGGER':
      return lower.includes('flat') ? 'trigger-flat-match' : 'trigger-curved';
    case 'OPTIC':
      if (lower.includes('enclosed')) return 'optic-enclosed-match';
      if (lower.includes('red dot') || lower.includes('reflex') || lower.includes('optic')) {
        return 'optic-micro-reflex';
      }
      return 'optic-iron-sights';
    case 'MAG':
      if (lower.includes('+5') || lower.includes('comp')) return 'mag-plus5-comp';
      if (lower.includes('+2') || lower.includes('extended')) return 'mag-plus2-billet';
      return 'mag-flush';
    case 'RAIL':
      return lower.includes('picatinny') ? 'rail-picatinny-ext' : 'rail-flush';
    case 'BARREL':
      if (lower.includes('thread')) return 'barrel-threaded-pro';
      if (lower.includes('flut')) return 'barrel-fluted-match';
      return 'barrel-standard';
    case 'MUZZLE':
      return lower.includes('comp') ? 'muzzle-dual-comp' : 'muzzle-thread-protector';
    case 'ACCESSORY':
      return lower.includes('laser') ? 'acc-laser-module' : 'acc-compact-light';
  }
}

export function parseVisualObjectAnalysis(rawJson: string): {
  plan?: VisualAnalysisImportPlan;
  error?: string;
} {
  let raw: unknown;
  try {
    raw = JSON.parse(rawJson);
  } catch {
    return { error: 'Invalid JSON syntax. Please check formatting and try again.' };
  }

  if (!isVisualObjectAnalysisPayload(raw)) {
    return {
      error:
        'JSON does not match a visual_object_analysis record (missing "record_type" or "visual_analysis.components").',
    };
  }

  const parsed = visualObjectAnalysisSchema.safeParse(raw);
  if (!parsed.success) {
    return {
      error: 'Visual analysis record is missing required visual_analysis.components fields.',
    };
  }

  const rec = parsed.data;
  const manufacturer =
    rec.identification?.manufacturer?.name ||
    rec.markings_analysis?.manufacturer_marking ||
    'Analyzed Object';
  const model =
    rec.identification?.model?.designation ||
    (rec.markings_analysis?.model_marking
      ? `${manufacturer} ${rec.markings_analysis.model_marking}`
      : 'Studio Reference');
  const caliber =
    rec.identification?.caliber_marking || rec.markings_analysis?.caliber_marking || null;
  const country =
    rec.identification?.country_of_origin_marking ||
    rec.markings_analysis?.country_marking ||
    null;

  const displayName = caliber ? `${model} (${caliber})` : model;
  const platformId = inferPlatform(rec);
  const cameraPreset = inferCameraPreset(rec.visual_analysis.viewpoint?.camera_angle);
  const appearance = rec.visual_analysis.appearance;
  const surfaceFinish = appearance?.surface_finish ?? 'matte';

  const platformDefaults = PLATFORMS[platformId].defaultEquipped;
  const equipped: Record<SlotCategory, string | null> = {
    MUZZLE: null,
    OPTIC: platformDefaults.OPTIC ?? 'optic-iron-std',
    RAIL: null,
    MAG: platformDefaults.MAG ?? 'mag-flush-15',
    BARREL: platformDefaults.BARREL ?? 'barrel-std-compact',
    SLIDE: platformDefaults.SLIDE ?? 'slide-oem-compact',
    TRIGGER: platformDefaults.TRIGGER ?? 'trigger-curved-oem',
    FRAME: platformDefaults.FRAME ?? 'frame-poly-compact',
    ACCESSORY: null,
  };

  // Build derived PBR finishes for metal slide & polymer frame
  const slideComp = rec.visual_analysis.components.find(
    (c) => mapComponentToSlot(c.name) === 'SLIDE'
  );
  const frameComp = rec.visual_analysis.components.find(
    (c) => c.name.toLowerCase().includes('frame')
  );
  const gripComp = rec.visual_analysis.components.find(
    (c) => c.name.toLowerCase().includes('grip')
  );

  const slideFinish = createMaterialFinish(
    slideComp?.color ?? appearance?.secondary_color ?? 'dark_gray',
    slideComp?.material_appearance ?? 'metal',
    surfaceFinish
  );
  const frameFinish = createMaterialFinish(
    frameComp?.color ?? appearance?.primary_color ?? 'black',
    frameComp?.material_appearance ?? 'polymer',
    surfaceFinish
  );

  const customFinishesMap = new Map<string, FinishDefinition>();
  customFinishesMap.set(slideFinish.id, slideFinish);
  customFinishesMap.set(frameFinish.id, frameFinish);

  const slotFinishes: Partial<Record<SlotCategory, FinishId>> = {
    SLIDE: slideFinish.id,
    BARREL: 'black-nitride',
    OPTIC: frameFinish.id,
    FRAME: frameFinish.id,
    TRIGGER: frameFinish.id,
    MAG: frameFinish.id,
    RAIL: frameFinish.id,
  };

  // Inspect observed components to refine equipped geometry & extract catalog items
  const skuPrefix = slugify(model).replace(/-/g, '').toUpperCase().slice(0, 6) || 'VA';
  const catalogItems: CatalogComponent[] = [];
  const seenCatalogSlots = new Set<SlotCategory>();

  for (const comp of rec.visual_analysis.components) {
    const slot = mapComponentToSlot(comp.name);
    if (!slot) continue;

    const featureText = [
      comp.description,
      comp.texture,
      ...(comp.visible_features ?? []),
    ]
      .filter(Boolean)
      .join(', ');
    const lowerText = featureText.toLowerCase();

    // Refine equipped Studio components from observed traits
    if (slot === 'FRAME') {
      if (
        lowerText.includes('rough') ||
        lowerText.includes('textured') ||
        gripComp?.texture?.toLowerCase().includes('textured')
      ) {
        equipped.FRAME = 'frame-stippled-ergo';
      }
      if (lowerText.includes('accessory rail') || lowerText.includes('rail')) {
        equipped.RAIL = 'rail-flush-std';
      }
    } else if (slot === 'OPTIC') {
      if (lowerText.includes('red dot') || lowerText.includes('reflex')) {
        equipped.OPTIC = 'optic-micro-reflex';
      } else {
        equipped.OPTIC = 'optic-iron-std';
      }
    } else if (slot === 'TRIGGER') {
      equipped.TRIGGER = lowerText.includes('flat') ? 'trigger-flat-match' : 'trigger-curved-oem';
    } else if (slot === 'MAG') {
      if (lowerText.includes('extended') || lowerText.includes('+2')) {
        equipped.MAG = 'mag-plus2-billet';
      } else {
        equipped.MAG = platformDefaults.MAG ?? 'mag-flush-15';
      }
    } else if (slot === 'SLIDE') {
      if (lowerText.includes('window') || lowerText.includes('cut')) {
        equipped.SLIDE = 'slide-window-pro';
      } else {
        equipped.SLIDE = platformDefaults.SLIDE ?? 'slide-oem-compact';
      }
    } else if (slot === 'RAIL') {
      equipped.RAIL = 'rail-flush-std';
    } else if (slot === 'MUZZLE') {
      equipped.MUZZLE = lowerText.includes('comp') ? 'muzzle-dual-comp' : 'muzzle-thread-cap';
    } else if (slot === 'ACCESSORY') {
      equipped.ACCESSORY = lowerText.includes('laser') ? 'acc-laser-module' : 'acc-compact-light';
    }

    // Deduplicate frame + grip into one rich FRAME catalog record
    if (seenCatalogSlots.has(slot)) continue;
    seenCatalogSlots.add(slot);

    const isMetal =
      (comp.material_appearance ?? (slot === 'SLIDE' || slot === 'BARREL' ? 'metal' : 'polymer'))
        .toLowerCase()
        .includes('metal');

    const combinedFeatures =
      slot === 'FRAME' && gripComp?.visible_features
        ? [...(comp.visible_features ?? []), ...gripComp.visible_features]
        : (comp.visible_features ?? []);

    const partTitle = `${model} ${formatSnakeLabel(comp.name)}${
      slot === 'SLIDE' && caliber ? ` (${caliber})` : ''
    }`.slice(0, 80);

    const descParts = [
      comp.description,
      combinedFeatures.length > 0 ? `Observed: ${combinedFeatures.slice(0, 4).join(', ')}.` : null,
      country ? `Origin marking: ${country}.` : null,
    ].filter(Boolean);

    const defaultMsrpBySlot: Record<SlotCategory, number> = {
      SLIDE: 265,
      FRAME: 185,
      BARREL: 155,
      OPTIC: 65,
      TRIGGER: 55,
      MAG: 32,
      RAIL: 35,
      MUZZLE: 45,
      ACCESSORY: 120,
    };
    const defaultWeightBySlot: Record<SlotCategory, number> = {
      SLIDE: 11.4,
      FRAME: 6.2,
      BARREL: 3.4,
      OPTIC: 0.5,
      TRIGGER: 0.6,
      MAG: 2.3,
      RAIL: 0.4,
      MUZZLE: 0.8,
      ACCESSORY: 2.1,
    };

    catalogItems.push({
      id: `custom-va-${slugify(model)}-${slot.toLowerCase()}`.slice(0, 68),
      sku: `${skuPrefix}-${slot.slice(0, 2)}-0${catalogItems.length + 1}`,
      name: partTitle,
      category: slot,
      compatiblePlatforms: [platformId],
      description: (
        descParts.join(' ') ||
        `${formatSnakeLabel(surfaceFinish)} ${formatSnakeLabel(comp.color || appearance?.primary_color)} ${slot.toLowerCase()} extracted from visual analysis.`
      ).slice(0, 260),
      material: isMetal
        ? `${formatSnakeLabel(surfaceFinish)} ${formatSnakeLabel(comp.color || 'dark_gray')} Carbon Steel`
        : `${formatSnakeLabel(comp.texture || surfaceFinish)} Reinforced Polymer`,
      defaultFinish: 'black-nitride',
      price: defaultMsrpBySlot[slot],
      weightOz: defaultWeightBySlot[slot],
      geometryVariant: defaultVariantForSlot(slot, featureText),
      modifiers: {
        recoilControlDelta: slot === 'FRAME' ? 3 : slot === 'SLIDE' ? 2 : 1,
        virtualAccuracyDelta: slot === 'OPTIC' || slot === 'TRIGGER' ? 3 : 2,
        ergonomicsNote: `Visual analysis (${Math.round((rec.data_quality?.overall_confidence ?? 0.95) * 100)}% confidence)`,
      },
      isCustom: true,
      modelDataUrl: null,
      modelFileName: null,
    });
  }

  const nowIso = new Date().toISOString();
  const build: SavedBuild = {
    schemaVersion: 1,
    id: `va-${slugify(model)}-${Date.now().toString(36)}`,
    name: displayName,
    notes: `Reconstructed from visual_object_analysis (${rec.asset?.filename ?? 'photo'}). ${
      rec.data_quality?.limitations?.[0] ?? ''
    }`.trim(),
    platformId,
    globalFinish: frameFinish.id,
    equipped,
    slotFinishes,
    createdAt: nowIso,
    updatedAt: nowIso,
    presetOrigin: null,
  };

  const viewpointParts = [
    formatSnakeLabel(rec.visual_analysis.viewpoint?.camera_angle),
    formatSnakeLabel(rec.visual_analysis.viewpoint?.visible_side),
  ].filter(Boolean);

  const surfaceSummary = [
    formatSnakeLabel(appearance?.surface_finish),
    formatSnakeLabel(appearance?.primary_color),
    appearance?.secondary_color ? `/ ${formatSnakeLabel(appearance.secondary_color)}` : null,
  ]
    .filter(Boolean)
    .join(' ');

  return {
    plan: {
      displayName,
      manufacturer,
      model,
      caliber,
      country,
      confidencePct:
        typeof rec.data_quality?.overall_confidence === 'number'
          ? Math.round(rec.data_quality.overall_confidence * 100)
          : null,
      viewpointLabel: viewpointParts.join(' · ') || 'Standard Studio',
      surfaceSummary: surfaceSummary || 'Matte Black / Dark Gray',
      platformId,
      cameraPreset,
      build,
      customFinishes: Array.from(customFinishesMap.values()),
      catalogItems,
      observedItems: rec.verification?.visually_observed ?? [],
      notVerifiedItems: rec.verification?.not_verified ?? [],
      limitations: rec.data_quality?.limitations ?? [],
    },
  };
}
