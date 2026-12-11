import { z } from 'zod';
import {
  ALL_SLOTS,
  type CatalogComponent,
  type GeometryVariant,
  type SlotCategory,
} from '../../types/component';
import type { FinishId, PlatformId } from '../../types/platform';
import { isVisualObjectAnalysisPayload, parseVisualObjectAnalysis } from './visual-analysis';

export const DEFAULT_VARIANT_BY_SLOT: Record<SlotCategory, GeometryVariant> = {
  MUZZLE: 'muzzle-dual-comp',
  OPTIC: 'optic-micro-reflex',
  RAIL: 'rail-picatinny-ext',
  MAG: 'mag-plus2-billet',
  BARREL: 'barrel-fluted-match',
  SLIDE: 'slide-window-pro',
  TRIGGER: 'trigger-flat-match',
  FRAME: 'frame-stippled-ergo',
  ACCESSORY: 'acc-compact-light',
};

export const VALID_VARIANTS_BY_SLOT: Record<SlotCategory, GeometryVariant[]> = {
  MUZZLE: ['muzzle-thread-protector', 'muzzle-dual-comp', 'muzzle-linear-brake'],
  OPTIC: ['optic-iron-sights', 'optic-micro-reflex', 'optic-enclosed-match'],
  RAIL: ['rail-flush', 'rail-picatinny-ext', 'rail-frame-weight'],
  MAG: ['mag-flush', 'mag-plus2-billet', 'mag-plus5-comp'],
  BARREL: ['barrel-standard', 'barrel-fluted-match', 'barrel-threaded-pro'],
  SLIDE: ['slide-oem', 'slide-window-pro', 'slide-aero-serrated'],
  TRIGGER: ['trigger-curved', 'trigger-flat-match', 'trigger-skeleton-pro'],
  FRAME: ['frame-polymer', 'frame-stippled-ergo', 'frame-alloy-match'],
  ACCESSORY: ['acc-compact-light', 'acc-laser-module', 'acc-thumb-rest'],
};

const ALL_PLATFORMS: PlatformId[] = ['compact', 'fullsize', 'micro', 'rimfire'];
const ALL_FINISHES: FinishId[] = [
  'black-nitride',
  'satin-stainless',
  'gold-tin',
  'copper-ticn',
  'spectrum-pvd',
];

export const MAX_MODEL_FILE_BYTES = 4 * 1024 * 1024; // 4 MB raw file
export const MAX_MODEL_DATA_URL_LENGTH = 5_800_000;

export function isValidModelDataUrl(url: string | null | undefined): boolean {
  if (!url) return true;
  if (url.length > MAX_MODEL_DATA_URL_LENGTH) return false;
  if (url.startsWith('data:model/gltf-binary;base64,')) {
    const b64 = url.slice('data:model/gltf-binary;base64,'.length);
    // "glTF" (0x67 0x6C 0x54 0x46) always base64-encodes starting with "Z2xUR"
    return b64.length >= 16 && b64.startsWith('Z2xUR');
  }
  if (url.startsWith('data:model/gltf+json;base64,')) {
    try {
      const b64 = url.slice('data:model/gltf+json;base64,'.length);
      const jsonText =
        typeof Buffer !== 'undefined'
          ? Buffer.from(b64, 'base64').toString('utf8')
          : atob(b64);
      const parsed = JSON.parse(jsonText) as {
        asset?: { version?: string };
        buffers?: Array<{ uri?: string }>;
        images?: Array<{ uri?: string }>;
      };
      if (!parsed?.asset?.version) return false;
      for (const res of [...(parsed.buffers ?? []), ...(parsed.images ?? [])]) {
        if (res.uri && !res.uri.startsWith('data:')) return false;
      }
      return true;
    } catch {
      return false;
    }
  }
  return false;
}

export const customComponentSchema = z.object({
  id: z
    .string()
    .trim()
    .min(3)
    .max(80)
    .regex(/^[a-zA-Z0-9_-]+$/, 'ID must contain only letters, numbers, hyphens, or underscores'),
  sku: z.string().trim().min(1).max(40),
  name: z.string().trim().min(2).max(80),
  category: z.enum([
    'MUZZLE',
    'OPTIC',
    'RAIL',
    'MAG',
    'BARREL',
    'SLIDE',
    'TRIGGER',
    'FRAME',
    'ACCESSORY',
  ]),
  compatiblePlatforms: z
    .array(z.enum(['compact', 'fullsize', 'micro', 'rimfire']))
    .min(1)
    .max(4),
  description: z.string().trim().min(2).max(260),
  material: z.string().trim().min(2).max(80),
  defaultFinish: z.enum([
    'black-nitride',
    'satin-stainless',
    'gold-tin',
    'copper-ticn',
    'spectrum-pvd',
  ]),
  price: z.number().finite().min(0).max(50000),
  weightOz: z.number().finite().min(0.1).max(60),
  geometryVariant: z.string().min(2).max(60),
  modifiers: z.object({
    recoilControlDelta: z.number().int().min(-20).max(25),
    virtualAccuracyDelta: z.number().int().min(-20).max(25),
    ergonomicsNote: z.string().trim().min(1).max(120),
  }),
  isCustom: z.literal(true).optional(),
  modelDataUrl: z
    .string()
    .max(MAX_MODEL_DATA_URL_LENGTH)
    .refine((v) => isValidModelDataUrl(v), 'Only validated .glb or .gltf model data URLs are allowed')
    .nullable()
    .optional(),
  modelFileName: z.string().trim().max(120).nullable().optional(),
});

export interface CatalogImportResult {
  items: CatalogComponent[];
  errors: string[];
}

function slugify(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 42);
}

function normalizeCategory(raw: unknown): SlotCategory | null {
  if (typeof raw !== 'string') return null;
  const upper = raw.trim().toUpperCase();
  if ((ALL_SLOTS as string[]).includes(upper)) {
    return upper as SlotCategory;
  }
  const aliases: Record<string, SlotCategory> = {
    COMPENSATOR: 'MUZZLE',
    BRAKE: 'MUZZLE',
    SIGHT: 'OPTIC',
    SIGHTS: 'OPTIC',
    RED_DOT: 'OPTIC',
    MAGAZINE: 'MAG',
    BASEPAD: 'MAG',
    UPPER: 'SLIDE',
    LOWER: 'FRAME',
    GRIP: 'FRAME',
    LIGHT: 'ACCESSORY',
  };
  return aliases[upper] ?? null;
}

function normalizeFinish(raw: unknown): FinishId {
  if (typeof raw !== 'string') return 'black-nitride';
  const cleaned = raw.trim().toLowerCase().replace(/[\s_]+/g, '-');
  if ((ALL_FINISHES as string[]).includes(cleaned)) {
    return cleaned as FinishId;
  }
  if (cleaned.includes('gold') || cleaned.includes('tin')) return 'gold-tin';
  if (cleaned.includes('copper') || cleaned.includes('bronze')) return 'copper-ticn';
  if (cleaned.includes('steel') || cleaned.includes('silver') || cleaned.includes('satin') || cleaned.includes('titanium')) {
    return 'satin-stainless';
  }
  if (cleaned.includes('spectrum') || cleaned.includes('rainbow') || cleaned.includes('pvd')) {
    return 'spectrum-pvd';
  }
  return 'black-nitride';
}

function normalizePlatforms(raw: unknown): PlatformId[] {
  let list: string[] = [];
  if (Array.isArray(raw)) {
    list = raw.map((v) => String(v).trim().toLowerCase());
  } else if (typeof raw === 'string' && raw.trim()) {
    list = raw
      .split(/[|;,]/)
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean);
  }

  if (list.length === 0 || list.includes('all')) {
    return [...ALL_PLATFORMS];
  }

  const mapped = new Set<PlatformId>();
  for (const token of list) {
    if (token === 'compact' || token === 'tp-19' || token === 'tp19') mapped.add('compact');
    if (token === 'fullsize' || token === 'full-size' || token === 'tp-17' || token === 'tp17') {
      mapped.add('fullsize');
    }
    if (token === 'micro' || token === 'tp-43' || token === 'tp43') mapped.add('micro');
    if (token === 'rimfire' || token === 'tp-22' || token === 'tp22') mapped.add('rimfire');
  }

  return mapped.size > 0 ? [...mapped] : [...ALL_PLATFORMS];
}

function normalizeVariant(category: SlotCategory, raw: unknown): GeometryVariant {
  const validForSlot = VALID_VARIANTS_BY_SLOT[category];
  if (typeof raw === 'string' && (validForSlot as string[]).includes(raw.trim())) {
    return raw.trim() as GeometryVariant;
  }
  return DEFAULT_VARIANT_BY_SLOT[category];
}

function parseNumber(raw: unknown, fallback: number): number {
  if (typeof raw === 'number' && Number.isFinite(raw)) return raw;
  if (typeof raw === 'string') {
    const cleaned = raw.replace(/[$,\s]/g, '');
    const num = Number(cleaned);
    if (Number.isFinite(num)) return num;
  }
  return fallback;
}

function normalizeRowToComponent(
  row: Record<string, unknown>,
  rowLabel: string,
  index: number
): { item?: CatalogComponent; error?: string } {
  const getField = (...keys: string[]): unknown => {
    for (const k of keys) {
      if (row[k] !== undefined && row[k] !== '') return row[k];
      const lowerKey = Object.keys(row).find((rk) => rk.toLowerCase() === k.toLowerCase());
      if (lowerKey && row[lowerKey] !== undefined && row[lowerKey] !== '') return row[lowerKey];
    }
    return undefined;
  };

  const nameRaw = getField('name', 'title', 'productName', 'product_name');
  const name = typeof nameRaw === 'string' ? nameRaw.trim() : '';
  if (name.length < 2) {
    return { error: `${rowLabel}: Missing valid product name.` };
  }

  const category = normalizeCategory(getField('category', 'slot', 'type'));
  if (!category) {
    return {
      error: `${rowLabel} ("${name}"): Invalid category. Use one of: ${ALL_SLOTS.join(', ')}.`,
    };
  }

  const skuRaw = getField('sku', 'code', 'partNumber', 'part_number');
  const sku =
    typeof skuRaw === 'string' && skuRaw.trim()
      ? skuRaw.trim().slice(0, 40)
      : `CUST-${category.slice(0, 2)}-${100 + index}`;

  const rawId = getField('id');
  const safeIdBase =
    typeof rawId === 'string' && rawId.trim()
      ? `custom-${slugify(rawId)}`
      : `custom-${slugify(sku)}-${slugify(name)}`;
  const id = safeIdBase.length >= 8 ? safeIdBase.slice(0, 68) : `custom-item-${Date.now()}-${index}`;

  const descriptionRaw = getField('description', 'details', 'summary');
  const description =
    typeof descriptionRaw === 'string' && descriptionRaw.trim()
      ? descriptionRaw.trim().slice(0, 260)
      : `Custom ${category.toLowerCase()} component imported into True Precision 3D Pro.`;

  const materialRaw = getField('material', 'alloy');
  const material =
    typeof materialRaw === 'string' && materialRaw.trim()
      ? materialRaw.trim().slice(0, 80)
      : '6061-T6 Billet Aluminum';

  const price = Math.max(0, Math.min(50000, Math.round(parseNumber(getField('price', 'msrp', 'cost'), 99))));
  const weightOz = Number(
    Math.max(0.1, Math.min(60, parseNumber(getField('weightOz', 'weight_oz', 'weight'), 1.5))).toFixed(1)
  );

  const modifiersObj =
    row['modifiers'] && typeof row['modifiers'] === 'object'
      ? (row['modifiers'] as Record<string, unknown>)
      : {};

  const recoilControlDelta = Math.max(
    -20,
    Math.min(
      25,
      Math.round(
        parseNumber(
          getField('recoilControlDelta', 'recoil_delta', 'recoil') ?? modifiersObj['recoilControlDelta'],
          2
        )
      )
    )
  );
  const virtualAccuracyDelta = Math.max(
    -20,
    Math.min(
      25,
      Math.round(
        parseNumber(
          getField('virtualAccuracyDelta', 'accuracy_delta', 'accuracy') ??
            modifiersObj['virtualAccuracyDelta'],
          2
        )
      )
    )
  );
  const ergonomicsRaw =
    getField('ergonomicsNote', 'ergonomics_note', 'note') ?? modifiersObj['ergonomicsNote'];
  const ergonomicsNote =
    typeof ergonomicsRaw === 'string' && ergonomicsRaw.trim()
      ? ergonomicsRaw.trim().slice(0, 120)
      : 'Custom catalog component specification';

  const candidate: CatalogComponent = {
    id,
    sku,
    name: name.slice(0, 80),
    category,
    compatiblePlatforms: normalizePlatforms(
      getField('compatiblePlatforms', 'compatible_platforms', 'platforms', 'platform')
    ),
    description,
    material,
    defaultFinish: normalizeFinish(getField('defaultFinish', 'default_finish', 'finish')),
    price,
    weightOz,
    geometryVariant: normalizeVariant(category, getField('geometryVariant', 'geometry_variant', 'shape')),
    modifiers: {
      recoilControlDelta,
      virtualAccuracyDelta,
      ergonomicsNote,
    },
    isCustom: true,
    modelDataUrl: null,
    modelFileName: null,
  };

  const parsed = customComponentSchema.safeParse(candidate);
  if (!parsed.success) {
    return { error: `${rowLabel} ("${name}"): Failed validation.` };
  }
  return { item: parsed.data as CatalogComponent };
}

/** RFC-4180 CSV parser supporting quoted commas, escaped quotes, and CRLF/LF */
function parseCsvRows(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    const next = text[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cell += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(cell);
      cell = '';
    } else if (ch === '\r' && next === '\n') {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
      i++;
    } else if (ch === '\n' || ch === '\r') {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else {
      cell += ch;
    }
  }

  if (cell.length > 0 || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }

  return rows.filter((r) => r.some((c) => c.trim().length > 0));
}

export function parseCatalogCsv(csvText: string): CatalogImportResult {
  const rows = parseCsvRows(csvText);
  if (rows.length < 2) {
    return {
      items: [],
      errors: ['CSV file must contain a header row and at least one product row.'],
    };
  }

  const headers = rows[0].map((h) => h.trim().replace(/^\uFEFF/, ''));
  const items: CatalogComponent[] = [];
  const errors: string[] = [];

  const maxRows = Math.min(rows.length - 1, 100);
  if (rows.length - 1 > 100) {
    errors.push('Import capped at 100 products per upload.');
  }

  for (let i = 1; i <= maxRows; i++) {
    const values = rows[i];
    const record: Record<string, unknown> = {};
    headers.forEach((header, colIdx) => {
      record[header] = values[colIdx]?.trim() ?? '';
    });

    const res = normalizeRowToComponent(record, `Row ${i + 1}`, i);
    if (res.item) items.push(res.item);
    if (res.error) errors.push(res.error);
  }

  return { items, errors };
}

export function parseCatalogJson(jsonText: string): CatalogImportResult {
  try {
    const parsed = JSON.parse(jsonText);

    if (isVisualObjectAnalysisPayload(parsed)) {
      const analysisRes = parseVisualObjectAnalysis(jsonText);
      if (analysisRes.error || !analysisRes.plan) {
        return {
          items: [],
          errors: [analysisRes.error || 'Could not extract components from visual analysis JSON.'],
        };
      }
      return {
        items: analysisRes.plan.catalogItems,
        errors: [],
      };
    }

    const list: unknown[] = Array.isArray(parsed)
      ? parsed
      : parsed && typeof parsed === 'object' && Array.isArray((parsed as { components?: unknown[] }).components)
        ? (parsed as { components: unknown[] }).components
        : [];

    if (list.length === 0) {
      return {
        items: [],
        errors: [
          'JSON must be an array of products, an object with a "components" array, or a visual_object_analysis record.',
        ],
      };
    }

    const items: CatalogComponent[] = [];
    const errors: string[] = [];
    const capped = list.slice(0, 100);
    if (list.length > 100) {
      errors.push('Import capped at 100 products per upload.');
    }

    capped.forEach((entry, idx) => {
      if (!entry || typeof entry !== 'object') {
        errors.push(`Item ${idx + 1}: Expected a product object.`);
        return;
      }
      const res = normalizeRowToComponent(entry as Record<string, unknown>, `Item ${idx + 1}`, idx + 1);
      if (res.item) items.push(res.item);
      if (res.error) errors.push(res.error);
    });

    return { items, errors };
  } catch {
    return { items: [], errors: ['Invalid JSON syntax. Please check formatting and try again.'] };
  }
}

/**
 * Validates a user-uploaded .glb (binary glTF magic header 0x46546C67) or self-contained .gltf JSON
 * (blocking external network/file URIs so Three.js GLTFLoader never makes outbound requests).
 */
export async function validateAndEncodeModelFile(
  file: File
): Promise<{ dataUrl?: string; fileName?: string; error?: string }> {
  const lower = file.name.toLowerCase();
  if (!lower.endsWith('.glb') && !lower.endsWith('.gltf')) {
    return { error: 'Only .glb or self-contained .gltf 3D model files are supported.' };
  }
  if (file.size === 0) {
    return { error: 'The selected 3D model file is empty.' };
  }
  if (file.size > MAX_MODEL_FILE_BYTES) {
    return { error: '3D model file exceeds the 4 MB limit.' };
  }

  const buffer = await file.arrayBuffer();
  const bytes = new Uint8Array(buffer);

  if (lower.endsWith('.glb')) {
    // Check binary glTF magic header: "glTF" (0x67, 0x6C, 0x54, 0x46)
    if (
      bytes.length < 12 ||
      bytes[0] !== 0x67 ||
      bytes[1] !== 0x6c ||
      bytes[2] !== 0x54 ||
      bytes[3] !== 0x46
    ) {
      return { error: 'Invalid .glb file header. Please export a valid binary glTF (.glb) asset.' };
    }
    const base64 = arrayBufferToBase64(bytes);
    return {
      dataUrl: `data:model/gltf-binary;base64,${base64}`,
      fileName: file.name.slice(0, 120),
    };
  }

  // Validate self-contained .gltf JSON (disallow external http/https/relative URIs)
  try {
    const text = new TextDecoder().decode(bytes);
    const json = JSON.parse(text) as {
      asset?: { version?: string };
      buffers?: Array<{ uri?: string }>;
      images?: Array<{ uri?: string }>;
    };
    if (!json.asset?.version) {
      return { error: 'Invalid .gltf JSON: missing glTF asset header.' };
    }
    const checkUris = [...(json.buffers ?? []), ...(json.images ?? [])];
    for (const resource of checkUris) {
      if (resource.uri && !resource.uri.startsWith('data:')) {
        return {
          error:
            'This .gltf references external files. Please export as a single binary .glb or embedded .gltf.',
        };
      }
    }
    const base64 = arrayBufferToBase64(bytes);
    return {
      dataUrl: `data:model/gltf+json;base64,${base64}`,
      fileName: file.name.slice(0, 120),
    };
  } catch {
    return { error: 'Could not parse .gltf file as valid JSON.' };
  }
}

function arrayBufferToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

export function generateSampleCatalogCsv(): string {
  return [
    'sku,name,category,compatiblePlatforms,price,weightOz,material,defaultFinish,description,recoilControlDelta,virtualAccuracyDelta,ergonomicsNote',
    'MY-BR-001,"Apex Spiral Match Barrel",BARREL,"compact|fullsize",219,3.8,"416R Stainless Steel",gold-tin,"Custom CNC spiral-fluted match barrel with crowned muzzle.",4,8,"Balanced front profile"',
    'MY-SL-002,"Vanguard Ported Upper Slide",SLIDE,"compact",349,10.6,"17-4 PH Billet Steel",black-nitride,"Lightweight competition slide with precision forward serrations.",5,5,"Reduced reciprocating mass"',
    'MY-OP-003,"ClearView Micro Reflex",OPTIC,"compact|fullsize|micro|rimfire",289,1.2,"7075-T6 Aluminum",satin-stainless,"Wide-window studio reflex optic with machined aluminum housing.",1,9,"Fast visual alignment"',
  ].join('\n');
}

export function generateSampleCatalogJson(): string {
  const sample = {
    components: [
      {
        sku: 'MY-BR-001',
        name: 'Apex Spiral Match Barrel',
        category: 'BARREL',
        compatiblePlatforms: ['compact', 'fullsize'],
        price: 219,
        weightOz: 3.8,
        material: '416R Stainless Steel',
        defaultFinish: 'gold-tin',
        description: 'Custom CNC spiral-fluted match barrel with crowned muzzle.',
        recoilControlDelta: 4,
        virtualAccuracyDelta: 8,
        ergonomicsNote: 'Balanced front profile',
      },
      {
        sku: 'MY-MZ-004',
        name: 'Titanium Linear Comp',
        category: 'MUZZLE',
        compatiblePlatforms: ['compact', 'fullsize', 'micro'],
        price: 115,
        weightOz: 1.1,
        material: 'Grade 5 Titanium',
        defaultFinish: 'satin-stainless',
        description: 'Ultralight billet titanium compensator with chamfered vents.',
        recoilControlDelta: 7,
        virtualAccuracyDelta: 3,
        ergonomicsNote: 'Minimal nose weight',
      },
    ],
  };
  return JSON.stringify(sample, null, 2);
}
