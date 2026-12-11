import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import type {
  ImageTo3DBlueprint,
  ImageTo3DDetailPreset,
  ImageTo3DMaterialZone,
  ImageTo3DSculptedPart,
  ImageTo3DSurfaceType,
} from '../types/image-to-3d.ts';
import type { FinishId, PlatformId } from '../types/platform.ts';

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

function sanitizeHex(hex: unknown, fallback: string): string {
  if (typeof hex === 'string' && /^#[0-9A-Fa-f]{6}$/.test(hex.trim())) {
    return hex.trim().toUpperCase();
  }
  return fallback;
}

const VALID_SURFACES = new Set<ImageTo3DSurfaceType>([
  'matte-nitride',
  'brushed-steel',
  'polymer-stipple',
  'anodized-alloy',
  'cerakote-matte',
  'pvd-gloss',
]);

const VALID_PLATFORMS = new Set<PlatformId>(['compact', 'fullsize', 'micro', 'rimfire']);

const VALID_FINISHES = new Set<FinishId>([
  'black-nitride',
  'satin-stainless',
  'gold-tin',
  'copper-ticn',
  'spectrum-pvd',
]);

function sanitizeMaterial(
  raw: Partial<ImageTo3DMaterialZone> | undefined,
  fallback: ImageTo3DMaterialZone
): ImageTo3DMaterialZone {
  const surface =
    raw?.surfaceType && VALID_SURFACES.has(raw.surfaceType)
      ? raw.surfaceType
      : fallback.surfaceType;
  return {
    name: typeof raw?.name === 'string' && raw.name.trim() ? raw.name.trim().slice(0, 48) : fallback.name,
    colorHex: sanitizeHex(raw?.colorHex, fallback.colorHex),
    metalness: clamp(Number(raw?.metalness ?? fallback.metalness), 0, 1),
    roughness: clamp(Number(raw?.roughness ?? fallback.roughness), 0.08, 0.96),
    clearcoat: clamp(Number(raw?.clearcoat ?? fallback.clearcoat), 0, 1),
    anisotropy: clamp(Number(raw?.anisotropy ?? fallback.anisotropy), 0, 1),
    surfaceType: surface,
  };
}

const VALID_SHAPES = new Set<ImageTo3DSculptedPart['shape']>([
  'chamfered_box',
  'cylinder',
  'tube_ring',
  'sight_blade',
  'optic_hood',
]);

const VALID_ZONES = new Set<ImageTo3DSculptedPart['materialZone']>([
  'primary',
  'secondary',
  'grip',
  'accent',
]);

function sanitizeParts(rawParts: unknown): ImageTo3DSculptedPart[] {
  if (!Array.isArray(rawParts)) return [];
  const cleaned: ImageTo3DSculptedPart[] = [];
  for (const item of rawParts.slice(0, 14)) {
    if (!item || typeof item !== 'object') continue;
    const p = item as Record<string, unknown>;
    const pos = Array.isArray(p.position) ? p.position : [0, 0, 0];
    const dims = Array.isArray(p.dimensions) ? p.dimensions : [0.1, 0.1, 0.1];
    const rot = Array.isArray(p.rotationDeg) ? p.rotationDeg : [0, 0, 0];
    const shape = VALID_SHAPES.has(p.shape as ImageTo3DSculptedPart['shape'])
      ? (p.shape as ImageTo3DSculptedPart['shape'])
      : 'chamfered_box';
    const zone = VALID_ZONES.has(p.materialZone as ImageTo3DSculptedPart['materialZone'])
      ? (p.materialZone as ImageTo3DSculptedPart['materialZone'])
      : 'secondary';

    cleaned.push({
      name: typeof p.name === 'string' && p.name.trim() ? p.name.trim().slice(0, 48) : 'Structural Detail',
      slot: 'DETAIL',
      shape,
      position: [
        clamp(Number(pos[0] ?? 0), -0.55, 0.55),
        clamp(Number(pos[1] ?? 0), -0.55, 0.55),
        clamp(Number(pos[2] ?? 0), -0.25, 0.25),
      ],
      dimensions: [
        clamp(Number(dims[0] ?? 0.08), 0.015, 0.75),
        clamp(Number(dims[1] ?? 0.06), 0.015, 0.55),
        clamp(Number(dims[2] ?? 0.08), 0.015, 0.38),
      ],
      rotationDeg: [
        clamp(Number(rot[0] ?? 0), -180, 180),
        clamp(Number(rot[1] ?? 0), -180, 180),
        clamp(Number(rot[2] ?? 0), -180, 180),
      ],
      materialZone: zone,
    });
  }
  return cleaned;
}

const IMAGE_TO_3D_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    title: { type: Type.STRING, description: 'Concise studio display title for the 3D reconstructed object.' },
    manufacturer: { type: Type.STRING, description: 'Observed manufacturer or brand name, or Generic Studio.' },
    modelName: { type: Type.STRING, description: 'Observed model designation or product name.' },
    summary: { type: Type.STRING, description: '2-sentence photorealistic visual & geometric summary of the object.' },
    subjectType: {
      type: Type.STRING,
      description: 'One of: firearm_platform, component, general_object',
    },
    recommendedPlatformId: {
      type: Type.STRING,
      description: 'Closest modular studio platform: compact, fullsize, micro, or rimfire.',
    },
    confidence: { type: Type.NUMBER, description: 'Visual reconstruction confidence from 0.0 to 1.0.' },
    facingDirection: {
      type: Type.STRING,
      description: 'Which horizontal direction the front/muzzle of the object points in the photo: right or left.',
    },
    backgroundMode: {
      type: Type.STRING,
      description: 'Dominant background brightness: light, dark, or complex.',
    },
    boundingBoxNorm: {
      type: Type.OBJECT,
      properties: {
        xMin: { type: Type.NUMBER, description: 'Normalized left edge 0..1 of the subject.' },
        yMin: { type: Type.NUMBER, description: 'Normalized top edge 0..1 of the subject.' },
        xMax: { type: Type.NUMBER, description: 'Normalized right edge 0..1 of the subject.' },
        yMax: { type: Type.NUMBER, description: 'Normalized bottom edge 0..1 of the subject.' },
      },
      required: ['xMin', 'yMin', 'xMax', 'yMax'],
    },
    thicknessRatio: {
      type: Type.NUMBER,
      description: 'Realistic 3D depth thickness divided by object horizontal length (typically 0.13 to 0.24 for handguns).',
    },
    reliefDepth: {
      type: Type.NUMBER,
      description: 'Bevel/contour depth factor from 0.10 to 0.26.',
    },
    suggestedGlobalFinish: {
      type: Type.STRING,
      description: 'Closest built-in finish: black-nitride, satin-stainless, gold-tin, copper-ticn, or spectrum-pvd.',
    },
    materials: {
      type: Type.OBJECT,
      properties: {
        primary: {
          type: Type.OBJECT,
          properties: {
            name: { type: Type.STRING },
            colorHex: { type: Type.STRING },
            metalness: { type: Type.NUMBER },
            roughness: { type: Type.NUMBER },
            clearcoat: { type: Type.NUMBER },
            anisotropy: { type: Type.NUMBER },
            surfaceType: { type: Type.STRING },
          },
          required: ['name', 'colorHex', 'metalness', 'roughness', 'clearcoat', 'anisotropy', 'surfaceType'],
        },
        secondary: {
          type: Type.OBJECT,
          properties: {
            name: { type: Type.STRING },
            colorHex: { type: Type.STRING },
            metalness: { type: Type.NUMBER },
            roughness: { type: Type.NUMBER },
            clearcoat: { type: Type.NUMBER },
            anisotropy: { type: Type.NUMBER },
            surfaceType: { type: Type.STRING },
          },
          required: ['name', 'colorHex', 'metalness', 'roughness', 'clearcoat', 'anisotropy', 'surfaceType'],
        },
        grip: {
          type: Type.OBJECT,
          properties: {
            name: { type: Type.STRING },
            colorHex: { type: Type.STRING },
            metalness: { type: Type.NUMBER },
            roughness: { type: Type.NUMBER },
            clearcoat: { type: Type.NUMBER },
            anisotropy: { type: Type.NUMBER },
            surfaceType: { type: Type.STRING },
          },
          required: ['name', 'colorHex', 'metalness', 'roughness', 'clearcoat', 'anisotropy', 'surfaceType'],
        },
        accent: {
          type: Type.OBJECT,
          properties: {
            name: { type: Type.STRING },
            colorHex: { type: Type.STRING },
            metalness: { type: Type.NUMBER },
            roughness: { type: Type.NUMBER },
            clearcoat: { type: Type.NUMBER },
            anisotropy: { type: Type.NUMBER },
            surfaceType: { type: Type.STRING },
          },
          required: ['name', 'colorHex', 'metalness', 'roughness', 'clearcoat', 'anisotropy', 'surfaceType'],
        },
      },
      required: ['primary', 'secondary', 'grip', 'accent'],
    },
    detectedFeatures: {
      type: Type.OBJECT,
      properties: {
        hasOptic: { type: Type.BOOLEAN },
        hasAccessoryRail: { type: Type.BOOLEAN },
        hasThreadedBarrel: { type: Type.BOOLEAN },
        hasCompensator: { type: Type.BOOLEAN },
        hasExtendedMag: { type: Type.BOOLEAN },
        hasSlideWindows: { type: Type.BOOLEAN },
        hasFrontSerrations: { type: Type.BOOLEAN },
        isTubularReceiver: { type: Type.BOOLEAN },
      },
      required: [
        'hasOptic',
        'hasAccessoryRail',
        'hasThreadedBarrel',
        'hasCompensator',
        'hasExtendedMag',
        'hasSlideWindows',
        'hasFrontSerrations',
        'isTubularReceiver',
      ],
    },
    markings: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description: 'Clearly visible engraved markings or text labels observed on the object.',
    },
    sculptedParts: {
      type: Type.ARRAY,
      description:
        '6 to 10 physical 3D relief/accent sub-parts (e.g. barrel bore crown, front & rear sights, reflex optic hood, frame cross-pins, magazine baseplate, rail lugs) in normalized subject coordinates where +X is forward (right), +Y is up, and subject width spans [-0.5, +0.5].',
      items: {
        type: Type.OBJECT,
        properties: {
          name: { type: Type.STRING },
          shape: {
            type: Type.STRING,
            description: 'One of: chamfered_box, cylinder, tube_ring, sight_blade, optic_hood',
          },
          position: {
            type: Type.ARRAY,
            items: { type: Type.NUMBER },
            description: '[x, y, z] normalized to subject bounding box.',
          },
          dimensions: {
            type: Type.ARRAY,
            items: { type: Type.NUMBER },
            description: '[widthX, heightY, depthZ] normalized to subject length.',
          },
          rotationDeg: {
            type: Type.ARRAY,
            items: { type: Type.NUMBER },
            description: '[rx, ry, rz] Euler rotation in degrees.',
          },
          materialZone: {
            type: Type.STRING,
            description: 'One of: primary, secondary, grip, accent',
          },
        },
        required: ['name', 'shape', 'position', 'dimensions', 'rotationDeg', 'materialZone'],
      },
    },
  },
  required: [
    'title',
    'manufacturer',
    'modelName',
    'summary',
    'subjectType',
    'recommendedPlatformId',
    'confidence',
    'facingDirection',
    'backgroundMode',
    'boundingBoxNorm',
    'thicknessRatio',
    'reliefDepth',
    'suggestedGlobalFinish',
    'materials',
    'detectedFeatures',
    'markings',
    'sculptedParts',
  ],
};

export interface ImageTo3DRequest {
  imageBase64: string;
  mimeType: string;
  detailPreset: ImageTo3DDetailPreset;
  notes?: string;
}

export async function analyzeImageFor3DReconstruction(
  input: ImageTo3DRequest
): Promise<{ blueprint: ImageTo3DBlueprint; model: string }> {
  const ai = getGeminiClient();
  const model = 'gemini-4-hydrogen';

  const presetGuidance =
    input.detailPreset === 'high-relief'
      ? 'Prioritize deep sculpted bevels, pronounced chamfer relief, and crisp multi-part 3D hardware accents.'
      : input.detailPreset === 'modular-cad'
        ? 'Focus on tight dimensional accuracy and exact mapping to modular studio platform slots and finishes.'
        : 'Maximize photorealistic PBR fidelity: exact sampled surface hex colors, realistic metallic/polymer roughness contrast, accurate tight bounding box, and faithful 3D volume proportions.';

  const userPrompt = [
    'You are a precision 3D photogrammetry and industrial CAD reconstruction specialist.',
    'Analyze the uploaded product photograph and output a complete, physically accurate 3D reconstruction blueprint in strict JSON.',
    'Carefully measure:',
    '1. Exact normalized bounding box (xMin, yMin, xMax, yMax in 0..1) tightly enclosing ONLY the primary object with no empty background padding.',
    '2. Horizontal facing direction ("right" if the front/muzzle points right, "left" if it points left).',
    '3. Dominant background type ("light" for white/bright backdrop, "dark" for black/dark studio, "complex" for textured/scene backgrounds).',
    '4. Physically calibrated PBR material zones sampled directly from the photograph: primary (e.g. metal slide/upper body), secondary (controls/rail/pins/barrel), grip (polymer/matte lower), accent (sights/optic/trim). Match exact observed hex colors, metalness (0.75-0.95 for bare/coated metal, 0.08-0.25 for polymer), and roughness (0.18-0.42 for satin/nitride metal, 0.65-0.88 for matte polymer).',
    '5. 6 to 10 auxiliary 3D sculpted hardware parts (barrel crown cylinder at muzzle front +X, front and rear sight blades on top +Y, frame pins protruding slightly along Z, optic housing if present, magazine baseplate lip, rail lugs) in normalized coordinates AFTER mirroring so +X is forward (right), +Y is up, center is (0,0,0), and total horizontal length spans [-0.5, +0.5].',
    `Reconstruction mode guidance: ${presetGuidance}`,
    input.notes?.trim() ? `Additional user studio notes: ${input.notes.trim()}` : '',
  ]
    .filter(Boolean)
    .join('\n');

  const response = await ai.models.generateContent({
    model,
    contents: {
      parts: [
        {
          inlineData: {
            mimeType: input.mimeType,
            data: input.imageBase64,
          },
        },
        { text: userPrompt },
      ],
    },
    config: {
      responseMimeType: 'application/json',
      responseSchema: IMAGE_TO_3D_SCHEMA,
      thinkingConfig: {
        thinkingLevel: ThinkingLevel.MEDIUM,
      },
    },
  });

  const rawText = (response.text ?? '').trim();
  if (!rawText) {
    throw new Error('Gemini returned an empty 3D reconstruction response.');
  }

  let parsed: Record<string, unknown>;
  try {
    parsed = JSON.parse(rawText) as Record<string, unknown>;
  } catch {
    throw new Error('Gemini returned malformed JSON for 3D reconstruction.');
  }

  const rawBox = (parsed.boundingBoxNorm ?? {}) as Record<string, unknown>;
  const xMin = clamp(Number(rawBox.xMin ?? 0.06), 0, 0.85);
  const yMin = clamp(Number(rawBox.yMin ?? 0.08), 0, 0.85);
  const xMax = clamp(Number(rawBox.xMax ?? 0.94), xMin + 0.1, 1);
  const yMax = clamp(Number(rawBox.yMax ?? 0.92), yMin + 0.1, 1);

  const rawMats = (parsed.materials ?? {}) as Record<string, Partial<ImageTo3DMaterialZone>>;
  const rawFeats = (parsed.detectedFeatures ?? {}) as Record<string, unknown>;

  const recommendedPlatformId: PlatformId = VALID_PLATFORMS.has(
    parsed.recommendedPlatformId as PlatformId
  )
    ? (parsed.recommendedPlatformId as PlatformId)
    : 'compact';

  const suggestedGlobalFinish: FinishId = VALID_FINISHES.has(
    parsed.suggestedGlobalFinish as FinishId
  )
    ? (parsed.suggestedGlobalFinish as FinishId)
    : 'black-nitride';

  const subjectType =
    parsed.subjectType === 'firearm_platform' ||
    parsed.subjectType === 'component' ||
    parsed.subjectType === 'general_object'
      ? parsed.subjectType
      : 'firearm_platform';

  const blueprint: ImageTo3DBlueprint = {
    title:
      typeof parsed.title === 'string' && parsed.title.trim()
        ? parsed.title.trim().slice(0, 72)
        : 'Studio 3D Reconstruction',
    manufacturer:
      typeof parsed.manufacturer === 'string' && parsed.manufacturer.trim()
        ? parsed.manufacturer.trim().slice(0, 48)
        : 'Studio Reference',
    modelName:
      typeof parsed.modelName === 'string' && parsed.modelName.trim()
        ? parsed.modelName.trim().slice(0, 48)
        : 'Custom Model',
    summary:
      typeof parsed.summary === 'string' && parsed.summary.trim()
        ? parsed.summary.trim().slice(0, 320)
        : 'Photorealistic volumetric 3D model reconstructed from uploaded reference photography.',
    subjectType,
    recommendedPlatformId,
    confidence: clamp(Number(parsed.confidence ?? 0.88), 0.1, 1),
    facingDirection: parsed.facingDirection === 'left' ? 'left' : 'right',
    backgroundMode:
      parsed.backgroundMode === 'dark' || parsed.backgroundMode === 'complex'
        ? parsed.backgroundMode
        : 'light',
    boundingBoxNorm: { xMin, yMin, xMax, yMax },
    thicknessRatio: clamp(Number(parsed.thicknessRatio ?? 0.165), 0.09, 0.36),
    reliefDepth: clamp(
      Number(parsed.reliefDepth ?? (input.detailPreset === 'high-relief' ? 0.22 : 0.16)),
      0.08,
      0.28
    ),
    suggestedGlobalFinish,
    materials: {
      primary: sanitizeMaterial(rawMats.primary, {
        name: 'Machined Slide Metal',
        colorHex: '#2E343D',
        metalness: 0.82,
        roughness: 0.32,
        clearcoat: 0.18,
        anisotropy: 0.45,
        surfaceType: 'matte-nitride',
      }),
      secondary: sanitizeMaterial(rawMats.secondary, {
        name: 'Steel Hardware',
        colorHex: '#475569',
        metalness: 0.86,
        roughness: 0.28,
        clearcoat: 0.22,
        anisotropy: 0.5,
        surfaceType: 'brushed-steel',
      }),
      grip: sanitizeMaterial(rawMats.grip, {
        name: 'Textured Matte Polymer',
        colorHex: '#1F242B',
        metalness: 0.12,
        roughness: 0.8,
        clearcoat: 0.04,
        anisotropy: 0,
        surfaceType: 'polymer-stipple',
      }),
      accent: sanitizeMaterial(rawMats.accent, {
        name: 'Sight & Detail Accent',
        colorHex: '#94A3B8',
        metalness: 0.65,
        roughness: 0.26,
        clearcoat: 0.35,
        anisotropy: 0.2,
        surfaceType: 'anodized-alloy',
      }),
    },
    detectedFeatures: {
      hasOptic: Boolean(rawFeats.hasOptic),
      hasAccessoryRail: Boolean(rawFeats.hasAccessoryRail),
      hasThreadedBarrel: Boolean(rawFeats.hasThreadedBarrel),
      hasCompensator: Boolean(rawFeats.hasCompensator),
      hasExtendedMag: Boolean(rawFeats.hasExtendedMag),
      hasSlideWindows: Boolean(rawFeats.hasSlideWindows),
      hasFrontSerrations: Boolean(rawFeats.hasFrontSerrations),
      isTubularReceiver: Boolean(rawFeats.isTubularReceiver),
    },
    markings: Array.isArray(parsed.markings)
      ? parsed.markings
          .filter((m): m is string => typeof m === 'string' && m.trim().length > 0)
          .map((m) => m.trim().slice(0, 48))
          .slice(0, 10)
      : [],
    sculptedParts: sanitizeParts(parsed.sculptedParts),
  };

  return { blueprint, model };
}
