import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import type { ImageViewAngle } from '../types/image-to-3d.ts';

export interface AutoCropImageInput {
  imageBase64: string;
  mimeType: string;
  viewAngle?: ImageViewAngle;
}

export interface DetectedSubjectCrop {
  index: number;
  xMin: number;
  yMin: number;
  xMax: number;
  yMax: number;
  suggestedAspect: 'side-16-10' | 'side-16-9' | 'top-3-1' | 'top-4-1' | 'front-1-1' | '4-3';
  backgroundType: 'studio-solid' | 'textured-surface' | 'cluttered-scene' | 'transparent';
  subjectLabel: string;
  confidence: number;
}

const VALID_ASPECTS = new Set<DetectedSubjectCrop['suggestedAspect']>([
  'side-16-10',
  'side-16-9',
  'top-3-1',
  'top-4-1',
  'front-1-1',
  '4-3',
]);

const VALID_BG_TYPES = new Set<DetectedSubjectCrop['backgroundType']>([
  'studio-solid',
  'textured-surface',
  'cluttered-scene',
  'transparent',
]);

const VIEW_ANGLE_DESCRIPTIONS: Record<ImageViewAngle, string> = {
  'primary-side': 'Primary Side Profile (+Z)',
  'opposite-side': 'Opposite Side Profile (-Z)',
  'top-profile': 'Top / Overhead Spine Profile',
  'front-detail': 'Front / 3-4 Muzzle Detail',
};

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

function sanitizeNormalizedBox(
  raw: Partial<DetectedSubjectCrop>,
  fallbackAngle?: ImageViewAngle
): DetectedSubjectCrop {
  let xMin = clamp(Number(raw.xMin ?? 0.06), 0, 0.85);
  let yMin = clamp(Number(raw.yMin ?? 0.08), 0, 0.85);
  let xMax = clamp(Number(raw.xMax ?? 0.94), 0.15, 1);
  let yMax = clamp(Number(raw.yMax ?? 0.92), 0.15, 1);

  // If Gemini returned 0..1000 scale coordinates accidentally, normalize cleanly
  if (
    Number(raw.xMax ?? 0) > 1.5 ||
    Number(raw.yMax ?? 0) > 1.5 ||
    Number(raw.xMin ?? 0) > 1.5 ||
    Number(raw.yMin ?? 0) > 1.5
  ) {
    xMin = clamp(Number(raw.xMin ?? 60) / 1000, 0, 0.85);
    yMin = clamp(Number(raw.yMin ?? 80) / 1000, 0, 0.85);
    xMax = clamp(Number(raw.xMax ?? 940) / 1000, 0.15, 1);
    yMax = clamp(Number(raw.yMax ?? 920) / 1000, 0.15, 1);
  }

  if (xMax - xMin < 0.12) {
    const cx = (xMin + xMax) / 2;
    xMin = clamp(cx - 0.25, 0, 0.88);
    xMax = clamp(cx + 0.25, 0.12, 1);
  }
  if (yMax - yMin < 0.12) {
    const cy = (yMin + yMax) / 2;
    yMin = clamp(cy - 0.2, 0, 0.88);
    yMax = clamp(cy + 0.2, 0.12, 1);
  }

  const defaultAspect: DetectedSubjectCrop['suggestedAspect'] =
    fallbackAngle === 'top-profile'
      ? 'top-3-1'
      : fallbackAngle === 'front-detail'
        ? 'front-1-1'
        : 'side-16-10';

  const suggestedAspect = VALID_ASPECTS.has(raw.suggestedAspect as DetectedSubjectCrop['suggestedAspect'])
    ? (raw.suggestedAspect as DetectedSubjectCrop['suggestedAspect'])
    : defaultAspect;

  const backgroundType = VALID_BG_TYPES.has(raw.backgroundType as DetectedSubjectCrop['backgroundType'])
    ? (raw.backgroundType as DetectedSubjectCrop['backgroundType'])
    : 'textured-surface';

  return {
    index: Math.max(0, Math.round(Number(raw.index ?? 0))),
    xMin,
    yMin,
    xMax,
    yMax,
    suggestedAspect,
    backgroundType,
    subjectLabel:
      typeof raw.subjectLabel === 'string' && raw.subjectLabel.trim()
        ? raw.subjectLabel.trim().slice(0, 64)
        : 'Subject Profile',
    confidence: clamp(Number(raw.confidence ?? 0.85), 0.1, 1),
  };
}

export async function detectAutoCropBounds(
  images: AutoCropImageInput[]
): Promise<{ crops: DetectedSubjectCrop[]; model: string }> {
  const ai = getGeminiClient();
  const model = 'gemini-4-hydrogen';

  const parts: Array<{ inlineData: { mimeType: string; data: string } } | { text: string }> = [];
  images.slice(0, 4).forEach((img, idx) => {
    const label = img.viewAngle ? VIEW_ANGLE_DESCRIPTIONS[img.viewAngle] : `Photo ${idx + 1}`;
    parts.push({ text: `[Image index=${idx} — ${label}]` });
    parts.push({
      inlineData: {
        mimeType: img.mimeType,
        data: img.imageBase64,
      },
    });
  });

  parts.push({
    text: `Analyze each image (index 0..${images.length - 1}) to detect the exact outer silhouette bounding box of the primary physical object/firearm/part, excluding tables, hands, mats, shadows, and background clutter.
Return normalized coordinates from 0.0 to 1.0 relative to full image width and height:
- xMin: left edge of object (0.0 = left edge)
- yMin: top edge of object (0.0 = top edge)
- xMax: right edge of object (1.0 = right edge)
- yMax: bottom edge of object (1.0 = bottom edge)
Include all protruding sights, muzzle, grip heel, magazine baseplate, optic, or rail accessories, with roughly 2-4% clean margin around the object.
Pick the closest suggestedAspect for framing: "side-16-10", "side-16-9", "top-3-1", "top-4-1", "front-1-1", or "4-3".`,
  });

  const response = await ai.models.generateContent({
    model,
    contents: { parts },
    config: {
      systemInstruction:
        'You are a precision computer-vision object framing engine. Return tight, accurate normalized [0..1] subject bounding boxes for multi-angle 3D photogrammetry preprocessing.',
      thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          crops: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                index: { type: Type.INTEGER },
                xMin: { type: Type.NUMBER },
                yMin: { type: Type.NUMBER },
                xMax: { type: Type.NUMBER },
                yMax: { type: Type.NUMBER },
                suggestedAspect: { type: Type.STRING },
                backgroundType: { type: Type.STRING },
                subjectLabel: { type: Type.STRING },
                confidence: { type: Type.NUMBER },
              },
              required: ['index', 'xMin', 'yMin', 'xMax', 'yMax', 'suggestedAspect'],
            },
          },
        },
        required: ['crops'],
      },
    },
  });

  const rawText = (response.text ?? '').trim();
  if (!rawText) {
    throw new Error('AI auto-crop returned an empty response.');
  }

  let parsed: { crops?: Partial<DetectedSubjectCrop>[] };
  try {
    parsed = JSON.parse(rawText) as { crops?: Partial<DetectedSubjectCrop>[] };
  } catch {
    throw new Error('AI auto-crop returned malformed framing data.');
  }

  const rawCrops = Array.isArray(parsed.crops) ? parsed.crops : [];
  const crops: DetectedSubjectCrop[] = images.slice(0, 4).map((img, idx) => {
    const matched = rawCrops.find((c) => Number(c.index) === idx) ?? rawCrops[idx] ?? { index: idx };
    return {
      ...sanitizeNormalizedBox(matched, img.viewAngle),
      index: idx,
    };
  });

  return { crops, model };
}
