import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import { CATALOG_COMPONENTS, COMPONENT_BY_ID } from '../lib/catalog/components.ts';
import { DEFAULT_VARIANT_BY_SLOT, VALID_VARIANTS_BY_SLOT } from '../lib/catalog/import-catalog.ts';
import { PLATFORMS } from '../lib/catalog/platforms.ts';
import { sanitizeBuildCompatibility } from '../lib/validation/build-schema.ts';
import type { SavedBuild } from '../types/build.ts';
import {
  ALL_SLOTS,
  type CatalogComponent,
  type GeometryVariant,
  type SlotCategory,
} from '../types/component.ts';
import type { FinishId, PlatformId } from '../types/platform.ts';
import type { ImageViewAngle } from '../types/image-to-3d.ts';
import type { VaultFirearmCondition, VaultFirearmStatus } from '../types/vault.ts';

export interface MultiViewImageInput {
  imageBase64: string;
  mimeType: string;
  viewAngle?: ImageViewAngle;
}

const MULTI_VIEW_LABELS: Record<ImageViewAngle, string> = {
  'primary-side': 'Primary Side Profile',
  'opposite-side': 'Opposite Side Profile',
  'top-profile': 'Top / Overhead View',
  'front-detail': 'Front / 3-4 Detail View',
};

function normalizeMultiViewInputs(input: {
  imageBase64?: string;
  mimeType?: string;
  images?: MultiViewImageInput[];
}): MultiViewImageInput[] {
  if (Array.isArray(input.images) && input.images.length > 0) {
    return input.images.slice(0, 4);
  }
  if (input.imageBase64 && input.mimeType) {
    return [{ imageBase64: input.imageBase64, mimeType: input.mimeType, viewAngle: 'primary-side' }];
  }
  return [];
}

function buildMultiViewParts(images: MultiViewImageInput[], prompt: string) {
  const parts: Array<{ inlineData: { mimeType: string; data: string } } | { text: string }> = [];
  images.forEach((img, idx) => {
    const label = img.viewAngle ? MULTI_VIEW_LABELS[img.viewAngle] : `Angle ${idx + 1}`;
    parts.push({ text: `[Angle ${idx + 1} — ${label}]` });
    parts.push({
      inlineData: {
        mimeType: img.mimeType,
        data: img.imageBase64,
      },
    });
  });
  parts.push({ text: prompt });
  return parts;
}

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env['GEMINI_API_KEY'];
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured on the server.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function clamp(n: number, min: number, max: number): number {
  if (!Number.isFinite(n)) return min;
  return Math.min(max, Math.max(min, n));
}

const VALID_PLATFORMS = new Set<PlatformId>(['compact', 'fullsize', 'micro', 'rimfire']);
const VALID_FINISHES = new Set<FinishId>([
  'black-nitride',
  'satin-stainless',
  'gold-tin',
  'copper-ticn',
  'spectrum-pvd',
]);
const VALID_SLOTS = new Set<SlotCategory>(ALL_SLOTS);
const VALID_CONDITIONS = new Set<VaultFirearmCondition>([
  'Factory New',
  'Excellent',
  'Good',
  'Needs Service',
]);
const VALID_STATUSES = new Set<VaultFirearmStatus>([
  'stored',
  'range-ready',
  'cleaning',
  'maintenance',
]);

// =============================================================================
// 1. Vault Firearm Generation from Image
// =============================================================================

export interface GeneratedVaultFirearmDraft {
  nickname: string;
  manufacturer: string;
  modelName: string;
  caliber: string;
  condition: VaultFirearmCondition;
  status: VaultFirearmStatus;
  estimatedValue: number;
  storageLocation: string;
  notes: string;
  platformId: PlatformId;
  globalFinish: FinishId;
  equipped: Record<SlotCategory, string | null>;
  slotFinishes: Partial<Record<SlotCategory, FinishId>>;
  detectedSummary: string;
  confidence: number;
}

const VAULT_FROM_IMAGE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    nickname: { type: Type.STRING, description: 'Memorable vault display nickname (max 60 chars).' },
    manufacturer: { type: Type.STRING, description: 'Observed manufacturer or brand name.' },
    modelName: { type: Type.STRING, description: 'Observed firearm model name or designation.' },
    caliber: { type: Type.STRING, description: 'Observed or most likely caliber (e.g., 9mm Luger, .40 S&W, .45 ACP, .22 LR).' },
    condition: {
      type: Type.STRING,
      description: 'One of: Factory New, Excellent, Good, Needs Service',
    },
    estimatedValue: { type: Type.NUMBER, description: 'Estimated retail/collection value in USD.' },
    storageLocation: { type: Type.STRING, description: 'Suggested safe shelf/rack location.' },
    notes: {
      type: Type.STRING,
      description: 'Concise 2-sentence visual breakdown of slide cuts, sights/optic, barrel, finish, and accessories.',
    },
    detectedSummary: {
      type: Type.STRING,
      description: '1-sentence summary of what was recognized in the photo.',
    },
    confidence: { type: Type.NUMBER, description: 'Identification confidence between 0.0 and 1.0.' },
    platformId: {
      type: Type.STRING,
      description: 'Closest modular 3D studio chassis: compact, fullsize, micro, or rimfire.',
    },
    globalFinish: {
      type: Type.STRING,
      description: 'Primary finish: black-nitride, satin-stainless, gold-tin, copper-ticn, or spectrum-pvd.',
    },
    equipped: {
      type: Type.OBJECT,
      properties: {
        MUZZLE: { type: Type.STRING, nullable: true },
        OPTIC: { type: Type.STRING, nullable: true },
        RAIL: { type: Type.STRING, nullable: true },
        MAG: { type: Type.STRING, nullable: true },
        BARREL: { type: Type.STRING, nullable: true },
        SLIDE: { type: Type.STRING, nullable: true },
        TRIGGER: { type: Type.STRING, nullable: true },
        FRAME: { type: Type.STRING, nullable: true },
        ACCESSORY: { type: Type.STRING, nullable: true },
      },
      required: ['MUZZLE', 'OPTIC', 'RAIL', 'MAG', 'BARREL', 'SLIDE', 'TRIGGER', 'FRAME', 'ACCESSORY'],
    },
    slotFinishes: {
      type: Type.OBJECT,
      description: 'Optional finish overrides for contrasting parts (e.g. gold-tin BARREL on black-nitride SLIDE).',
      properties: {
        BARREL: { type: Type.STRING, nullable: true },
        SLIDE: { type: Type.STRING, nullable: true },
        FRAME: { type: Type.STRING, nullable: true },
        TRIGGER: { type: Type.STRING, nullable: true },
        MUZZLE: { type: Type.STRING, nullable: true },
        MAG: { type: Type.STRING, nullable: true },
      },
    },
  },
  required: [
    'nickname',
    'manufacturer',
    'modelName',
    'caliber',
    'condition',
    'estimatedValue',
    'storageLocation',
    'notes',
    'detectedSummary',
    'confidence',
    'platformId',
    'globalFinish',
    'equipped',
  ],
};

export async function generateVaultFirearmFromImage(input: {
  imageBase64?: string;
  mimeType?: string;
  images?: MultiViewImageInput[];
  notes?: string;
}): Promise<{ draft: GeneratedVaultFirearmDraft; model: string }> {
  const ai = getGeminiClient();
  const model = 'gemini-4-hydrogen';
  const images = normalizeMultiViewInputs(input);
  if (images.length === 0) {
    throw new Error('At least one firearm photograph is required.');
  }

  const catalogReference = CATALOG_COMPONENTS.map(
    (c) =>
      `${c.id} [${c.category}] (${c.compatiblePlatforms.join('/')}): ${c.name} — ${c.geometryVariant}`
  ).join('\n');

  const prompt = [
    'You are a precision 3D firearm configurator and vault catalog specialist.',
    `Analyze the uploaded ${images.length} photograph(s) of the SAME handgun/firearm (cross-referencing all angles) and return a complete Gun Vault inventory record AND matching modular 3D Studio build configuration in strict JSON.`,
    'Select the closest platformId from: compact (mid-size Glock 19/P320 compact class), fullsize (duty/competition full-length), micro (slim concealed-carry P365/G43 class), rimfire (tubular/target .22 LR pistol).',
    'For equipped slots, ONLY use exact component IDs from the catalog list below that match the chosen platformId (or null for optional empty slots like MUZZLE or ACCESSORY when none is visible across the photos).',
    'Choose globalFinish and optional slotFinishes from: black-nitride, satin-stainless, gold-tin, copper-ticn, spectrum-pvd.',
    'Focus purely on visual identification, commercial specs, finishes, and 3D configurator part matching.',
    input.notes?.trim() ? `User notes: ${input.notes.trim()}` : '',
    '',
    'Available Studio Component IDs:',
    catalogReference,
  ]
    .filter(Boolean)
    .join('\n');

  const response = await ai.models.generateContent({
    model,
    contents: {
      parts: buildMultiViewParts(images, prompt),
    },
    config: {
      responseMimeType: 'application/json',
      responseSchema: VAULT_FROM_IMAGE_SCHEMA,
      thinkingConfig: {
        thinkingLevel: ThinkingLevel.MEDIUM,
      },
    },
  });

  const rawText = (response.text ?? '').trim();
  if (!rawText) {
    throw new Error('Gemini returned an empty response while analyzing the firearm image.');
  }

  let parsed: Record<string, unknown>;
  try {
    parsed = JSON.parse(rawText) as Record<string, unknown>;
  } catch {
    throw new Error('Gemini returned malformed JSON while analyzing the firearm image.');
  }

  const platformId: PlatformId = VALID_PLATFORMS.has(parsed.platformId as PlatformId)
    ? (parsed.platformId as PlatformId)
    : 'compact';

  const globalFinish: FinishId = VALID_FINISHES.has(parsed.globalFinish as FinishId)
    ? (parsed.globalFinish as FinishId)
    : PLATFORMS[platformId].defaultFinish;

  const rawEquipped = (parsed.equipped ?? {}) as Record<string, unknown>;
  const equippedDraft: Record<SlotCategory, string | null> = {
    MUZZLE: PLATFORMS[platformId].defaultEquipped.MUZZLE ?? null,
    OPTIC: PLATFORMS[platformId].defaultEquipped.OPTIC ?? null,
    RAIL: PLATFORMS[platformId].defaultEquipped.RAIL ?? null,
    MAG: PLATFORMS[platformId].defaultEquipped.MAG ?? null,
    BARREL: PLATFORMS[platformId].defaultEquipped.BARREL ?? null,
    SLIDE: PLATFORMS[platformId].defaultEquipped.SLIDE ?? null,
    TRIGGER: PLATFORMS[platformId].defaultEquipped.TRIGGER ?? null,
    FRAME: PLATFORMS[platformId].defaultEquipped.FRAME ?? null,
    ACCESSORY: PLATFORMS[platformId].defaultEquipped.ACCESSORY ?? null,
  };

  for (const slot of ALL_SLOTS) {
    const val = rawEquipped[slot];
    if (val === null) {
      equippedDraft[slot] = null;
    } else if (typeof val === 'string' && COMPONENT_BY_ID[val]?.category === slot) {
      equippedDraft[slot] = val;
    }
  }

  const rawSlotFinishes = (parsed.slotFinishes ?? {}) as Record<string, unknown>;
  const slotFinishesDraft: Partial<Record<SlotCategory, FinishId>> = {};
  for (const slot of ALL_SLOTS) {
    const val = rawSlotFinishes[slot];
    if (typeof val === 'string' && VALID_FINISHES.has(val as FinishId)) {
      slotFinishesDraft[slot] = val as FinishId;
    }
  }

  const nowIso = new Date().toISOString();
  const sanitized = sanitizeBuildCompatibility({
    schemaVersion: 1,
    id: 'vault-draft',
    name: 'Draft',
    platformId,
    globalFinish,
    equipped: equippedDraft,
    slotFinishes: slotFinishesDraft,
    createdAt: nowIso,
    updatedAt: nowIso,
  } as SavedBuild);

  const condition: VaultFirearmCondition = VALID_CONDITIONS.has(
    parsed.condition as VaultFirearmCondition
  )
    ? (parsed.condition as VaultFirearmCondition)
    : 'Excellent';

  const status: VaultFirearmStatus = VALID_STATUSES.has(parsed.status as VaultFirearmStatus)
    ? (parsed.status as VaultFirearmStatus)
    : 'stored';

  const manufacturer =
    typeof parsed.manufacturer === 'string' && parsed.manufacturer.trim()
      ? parsed.manufacturer.trim().slice(0, 60)
      : 'Custom Studio';

  const modelName =
    typeof parsed.modelName === 'string' && parsed.modelName.trim()
      ? parsed.modelName.trim().slice(0, 60)
      : PLATFORMS[platformId].name;

  const nickname =
    typeof parsed.nickname === 'string' && parsed.nickname.trim()
      ? parsed.nickname.trim().slice(0, 80)
      : `${manufacturer} ${modelName}`.slice(0, 80);

  const draft: GeneratedVaultFirearmDraft = {
    nickname,
    manufacturer,
    modelName,
    caliber:
      typeof parsed.caliber === 'string' && parsed.caliber.trim()
        ? parsed.caliber.trim().slice(0, 32)
        : platformId === 'rimfire'
          ? '.22 LR'
          : '9mm Luger',
    condition,
    status,
    estimatedValue: Math.round(clamp(Number(parsed.estimatedValue ?? 750), 100, 25000)),
    storageLocation:
      typeof parsed.storageLocation === 'string' && parsed.storageLocation.trim()
        ? parsed.storageLocation.trim().slice(0, 64)
        : 'Main Safe — Rack A',
    notes:
      typeof parsed.notes === 'string' && parsed.notes.trim()
        ? parsed.notes.trim().slice(0, 580)
        : 'Created from photo analysis.',
    platformId: sanitized.platformId,
    globalFinish: sanitized.globalFinish,
    equipped: sanitized.equipped,
    slotFinishes: sanitized.slotFinishes,
    detectedSummary:
      typeof parsed.detectedSummary === 'string' && parsed.detectedSummary.trim()
        ? parsed.detectedSummary.trim().slice(0, 220)
        : `Matched ${manufacturer} ${modelName} to ${PLATFORMS[platformId].code} studio chassis.`,
    confidence: clamp(Number(parsed.confidence ?? 0.85), 0.1, 1),
  };

  return { draft, model };
}

// =============================================================================
// 2. Catalog Component(s) Generation from Image
// =============================================================================

export interface GeneratedCatalogResponse {
  summary: string;
  components: CatalogComponent[];
  model: string;
}

const CATALOG_FROM_IMAGE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    summary: {
      type: Type.STRING,
      description: '1-2 sentence overview of the component(s) identified in the uploaded image.',
    },
    components: {
      type: Type.ARRAY,
      description: 'List of 1 to 7 custom modular catalog components extracted from the image.',
      items: {
        type: Type.OBJECT,
        properties: {
          name: { type: Type.STRING, description: 'Clean commercial product name (max 70 chars).' },
          sku: { type: Type.STRING, description: 'Short uppercase alphanumeric SKU code (e.g. IMG-SL-402).' },
          category: {
            type: Type.STRING,
            description: 'One of: MUZZLE, OPTIC, RAIL, MAG, BARREL, SLIDE, TRIGGER, FRAME, ACCESSORY',
          },
          compatiblePlatforms: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
            description: 'Subset of: compact, fullsize, micro, rimfire',
          },
          description: {
            type: Type.STRING,
            description: 'Concise visual, machining, and finish description (max 220 chars).',
          },
          material: {
            type: Type.STRING,
            description: 'Observed alloy or polymer material (e.g. 17-4 PH Stainless, 7075-T6 Aluminum, Reinforced Polymer).',
          },
          defaultFinish: {
            type: Type.STRING,
            description: 'One of: black-nitride, satin-stainless, gold-tin, copper-ticn, spectrum-pvd',
          },
          price: { type: Type.NUMBER, description: 'Realistic aftermarket MSRP in USD.' },
          weightOz: { type: Type.NUMBER, description: 'Realistic component weight in ounces (0.2 to 20).' },
          geometryVariant: {
            type: Type.STRING,
            description: 'Exact closest 3D geometry variant for the slot category.',
          },
          recoilControlDelta: { type: Type.NUMBER, description: 'Fictional recoil control modifier (-5 to +15).' },
          virtualAccuracyDelta: { type: Type.NUMBER, description: 'Fictional accuracy modifier (-5 to +15).' },
          ergonomicsNote: { type: Type.STRING, description: 'Short ergonomic highlight (max 70 chars).' },
        },
        required: [
          'name',
          'sku',
          'category',
          'compatiblePlatforms',
          'description',
          'material',
          'defaultFinish',
          'price',
          'weightOz',
          'geometryVariant',
          'recoilControlDelta',
          'virtualAccuracyDelta',
          'ergonomicsNote',
        ],
      },
    },
  },
  required: ['summary', 'components'],
};

export async function generateCatalogComponentsFromImage(input: {
  imageBase64?: string;
  mimeType?: string;
  images?: MultiViewImageInput[];
  mode: 'single' | 'breakdown';
  notes?: string;
}): Promise<GeneratedCatalogResponse> {
  const ai = getGeminiClient();
  const model = 'gemini-4-hydrogen';
  const images = normalizeMultiViewInputs(input);
  if (images.length === 0) {
    throw new Error('At least one product photograph is required.');
  }

  const variantGuide = ALL_SLOTS.map(
    (slot) => `${slot}: ${VALID_VARIANTS_BY_SLOT[slot].join(', ')}`
  ).join('\n');

  const modeInstruction =
    input.mode === 'single'
      ? `The ${images.length} uploaded angle photo(s) depict a SINGLE aftermarket component or accessory from multiple views. Cross-reference all views and return an array with exactly 1 highly accurate component record matching the item.`
      : `Analyze all ${images.length} uploaded angle photo(s) of the object together and extract ALL clearly visible modular components (e.g. SLIDE, BARREL, OPTIC, MUZZLE, MAG, TRIGGER, FRAME, ACCESSORY) as distinct commercial catalog parts (between 1 and 7 components depending on what is visible across views).`;

  const prompt = [
    'You are an aftermarket firearm parts catalog curator and industrial 3D component classifier.',
    modeInstruction,
    'For every component, choose a valid category from: MUZZLE, OPTIC, RAIL, MAG, BARREL, SLIDE, TRIGGER, FRAME, ACCESSORY.',
    'You MUST pick geometryVariant strictly from the allowed list for that category:',
    variantGuide,
    'Choose defaultFinish from: black-nitride, satin-stainless, gold-tin, copper-ticn, spectrum-pvd.',
    'Choose compatiblePlatforms from: compact, fullsize, micro, rimfire.',
    'Focus solely on commercial cosmetic/ergonomic catalog descriptions and specs.',
    input.notes?.trim() ? `Additional user notes: ${input.notes.trim()}` : '',
  ]
    .filter(Boolean)
    .join('\n');

  const response = await ai.models.generateContent({
    model,
    contents: {
      parts: buildMultiViewParts(images, prompt),
    },
    config: {
      responseMimeType: 'application/json',
      responseSchema: CATALOG_FROM_IMAGE_SCHEMA,
      thinkingConfig: {
        thinkingLevel: ThinkingLevel.MEDIUM,
      },
    },
  });

  const rawText = (response.text ?? '').trim();
  if (!rawText) {
    throw new Error('Gemini returned an empty response while generating catalog components.');
  }

  let parsed: { summary?: unknown; components?: unknown[] };
  try {
    parsed = JSON.parse(rawText) as { summary?: unknown; components?: unknown[] };
  } catch {
    throw new Error('Gemini returned malformed JSON while generating catalog components.');
  }

  const rawList = Array.isArray(parsed.components) ? parsed.components : [];
  const components: CatalogComponent[] = [];
  const ts = Date.now().toString(36);

  for (let i = 0; i < Math.min(rawList.length, 8); i++) {
    const item = rawList[i] as Record<string, unknown>;
    if (!item || typeof item !== 'object') continue;

    const category: SlotCategory = VALID_SLOTS.has(item.category as SlotCategory)
      ? (item.category as SlotCategory)
      : 'SLIDE';

    const validVariants = VALID_VARIANTS_BY_SLOT[category];
    const geometryVariant: GeometryVariant = validVariants.includes(
      item.geometryVariant as GeometryVariant
    )
      ? (item.geometryVariant as GeometryVariant)
      : DEFAULT_VARIANT_BY_SLOT[category];

    const defaultFinish: FinishId = VALID_FINISHES.has(item.defaultFinish as FinishId)
      ? (item.defaultFinish as FinishId)
      : 'black-nitride';

    const rawPlats = Array.isArray(item.compatiblePlatforms) ? item.compatiblePlatforms : [];
    const compatiblePlatforms = Array.from(
      new Set(
        rawPlats.filter((p): p is PlatformId => VALID_PLATFORMS.has(p as PlatformId))
      )
    );
    if (compatiblePlatforms.length === 0) {
      compatiblePlatforms.push('compact', 'fullsize');
    }

    const name =
      typeof item.name === 'string' && item.name.trim().length >= 2
        ? item.name.trim().slice(0, 80)
        : `Custom ${category} Component`;

    const safeSlug = name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 26);

    const sku =
      typeof item.sku === 'string' && item.sku.trim()
        ? item.sku
            .trim()
            .toUpperCase()
            .replace(/[^A-Z0-9_-]/g, '')
            .slice(0, 28) || `IMG-${category.slice(0, 2)}-${100 + i}`
        : `IMG-${category.slice(0, 2)}-${100 + i}`;

    components.push({
      id: `custom-img-${safeSlug || 'part'}-${ts}-${i}`,
      sku,
      name,
      category,
      compatiblePlatforms,
      description:
        typeof item.description === 'string' && item.description.trim()
          ? item.description.trim().slice(0, 260)
          : `Image-generated ${category.toLowerCase()} component.`,
      material:
        typeof item.material === 'string' && item.material.trim()
          ? item.material.trim().slice(0, 80)
          : '17-4 PH Stainless Steel',
      defaultFinish,
      price: Math.round(clamp(Number(item.price ?? 149), 5, 10000)),
      weightOz: Number(clamp(Number(item.weightOz ?? 2.5), 0.1, 40).toFixed(1)),
      geometryVariant,
      modifiers: {
        recoilControlDelta: Math.round(clamp(Number(item.recoilControlDelta ?? 3), -10, 20)),
        virtualAccuracyDelta: Math.round(clamp(Number(item.virtualAccuracyDelta ?? 4), -10, 20)),
        ergonomicsNote:
          typeof item.ergonomicsNote === 'string' && item.ergonomicsNote.trim()
            ? item.ergonomicsNote.trim().slice(0, 80)
            : 'Generated from uploaded product image',
      },
      isCustom: true,
      modelDataUrl: null,
      modelFileName: null,
    });
  }

  if (components.length === 0) {
    throw new Error('No identifiable components could be extracted from that image.');
  }

  const summary =
    typeof parsed.summary === 'string' && parsed.summary.trim()
      ? parsed.summary.trim().slice(0, 280)
      : `Extracted ${components.length} modular component${components.length === 1 ? '' : 's'} from your uploaded image.`;

  return { summary, components, model };
}
