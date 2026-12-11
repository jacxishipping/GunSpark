import { z } from 'zod';
import { COMPONENT_BY_ID } from '../catalog/components';
import type { SavedBuild } from '../../types/build';
import type { SlotCategory } from '../../types/component';

const platformIdSchema = z.enum(['compact', 'fullsize', 'micro', 'rimfire']);

const finishIdSchema = z.union([
  z.enum([
    'black-nitride',
    'gold-tin',
    'copper-ticn',
    'satin-stainless',
    'spectrum-pvd',
  ]),
  z.string().regex(/^custom-[a-zA-Z0-9_-]{2,64}$/),
]);

const presetIdSchema = z.enum([
  'classic',
  'edc-style',
  'competition-style',
  'night-ops',
  'tactical-elite',
  'minimalist-titanium',
  'bronze-artisan',
  'spectrum-showcase',
]);

const slotMapSchema = z.object({
  MUZZLE: z.string().nullable(),
  OPTIC: z.string().nullable(),
  RAIL: z.string().nullable(),
  MAG: z.string().nullable(),
  BARREL: z.string().nullable(),
  SLIDE: z.string().nullable(),
  TRIGGER: z.string().nullable(),
  FRAME: z.string().nullable(),
  ACCESSORY: z.string().nullable(),
});

const slotFinishesSchema = z
  .object({
    MUZZLE: finishIdSchema.optional(),
    OPTIC: finishIdSchema.optional(),
    RAIL: finishIdSchema.optional(),
    MAG: finishIdSchema.optional(),
    BARREL: finishIdSchema.optional(),
    SLIDE: finishIdSchema.optional(),
    TRIGGER: finishIdSchema.optional(),
    FRAME: finishIdSchema.optional(),
    ACCESSORY: finishIdSchema.optional(),
  })
  .default({});

export const savedBuildSchema = z.object({
  schemaVersion: z.literal(1),
  id: z.string().min(1).max(80),
  name: z.string().trim().min(1).max(80),
  notes: z.string().max(280).optional(),
  platformId: platformIdSchema,
  globalFinish: finishIdSchema,
  equipped: slotMapSchema,
  slotFinishes: slotFinishesSchema,
  createdAt: z.string(),
  updatedAt: z.string(),
  presetOrigin: presetIdSchema.nullable().optional(),
});

export const exportBundleSchema = z.union([
  savedBuildSchema,
  z.object({
    schemaVersion: z.literal(1),
    exportedAt: z.string(),
    builds: z.array(savedBuildSchema),
  }),
]);

export function sanitizeBuildCompatibility(build: SavedBuild): SavedBuild {
  const sanitizedEquipped = { ...build.equipped };
  (Object.keys(sanitizedEquipped) as SlotCategory[]).forEach((slot) => {
    const id = sanitizedEquipped[slot];
    if (!id) return;
    const comp = COMPONENT_BY_ID[id];
    if (!comp || comp.category !== slot || !comp.compatiblePlatforms.includes(build.platformId)) {
      sanitizedEquipped[slot] = null;
    }
  });
  return {
    ...build,
    equipped: sanitizedEquipped,
  };
}

export function parseImportedBuildsJson(rawJson: string): {
  builds: SavedBuild[];
  error: string | null;
} {
  try {
    const parsed = JSON.parse(rawJson);
    const result = exportBundleSchema.safeParse(parsed);
    if (!result.success) {
      return {
        builds: [],
        error: 'Invalid build file format or unsupported schema version (expected v1).',
      };
    }

    if ('builds' in result.data) {
      return {
        builds: result.data.builds.map((b) => sanitizeBuildCompatibility(b as SavedBuild)),
        error: null,
      };
    }

    return {
      builds: [sanitizeBuildCompatibility(result.data as SavedBuild)],
      error: null,
    };
  } catch {
    return {
      builds: [],
      error: 'Could not parse JSON file. Ensure the file is valid JSON exported from True Precision 3D Pro.',
    };
  }
}
