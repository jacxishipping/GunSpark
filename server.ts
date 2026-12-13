import 'dotenv/config';
import crypto from 'crypto';
import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { z } from 'zod';
import { createServer as createViteServer } from 'vite';
import {
  createQuoteRequestRecord,
  createRangeSession,
  createSharedBuildRecord,
  deleteAllUserData,
  deleteUserBuild,
  deleteUserCustomComponent,
  deleteUserCustomFinish,
  deleteUserVaultAmmo,
  deleteUserVaultFirearm,
  deleteUserVaultMaintenance,
  getOrCreateUser,
  getSharedBuildBySlug,
  listUserBuilds,
  listUserCustomComponents,
  listUserCustomFinishes,
  listUserQuoteRequests,
  listUserRangeSessions,
  listUserVaultAmmo,
  listUserVaultFirearms,
  listUserVaultMaintenance,
  renameUserBuild,
  upsertUserBuild,
  upsertUserCustomComponents,
  upsertUserCustomFinish,
  upsertUserVaultAmmo,
  upsertUserVaultFirearm,
  upsertUserVaultMaintenance,
} from './src/db/queries.ts';
import { adminAuth } from './src/lib/firebase-admin.ts';
import { requireAuth, type AuthRequest } from './src/middleware/auth.ts';
import { runGunsmithAdvisor } from './src/server/gunsmith-advisor.ts';
import {
  generateCatalogComponentsFromImage,
  generateVaultFirearmFromImage,
} from './src/server/image-generator.ts';
import { analyzeImageFor3DReconstruction } from './src/server/image-to-3d.ts';
import { detectAutoCropBounds } from './src/server/photo-auto-crop.ts';
import { runSmartSearch } from './src/server/smart-search.ts';
import { customComponentSchema } from './src/lib/catalog/import-catalog.ts';
import { savedBuildSchema, sanitizeBuildCompatibility } from './src/lib/validation/build-schema.ts';
import type { SavedBuild } from './src/types/build.ts';
import type { CatalogComponent, SlotCategory } from './src/types/component.ts';
import type { FinishDefinition, FinishId, PlatformId } from './src/types/platform.ts';
import type { VaultFirearm } from './src/types/vault.ts';
import type { VaultAmmoLot, VaultMaintenanceLog } from './src/types/vault-logistics.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const ALLOWED_MEDIA_MIMES = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'audio/mpeg',
  'audio/wav',
  'audio/webm',
  'audio/ogg',
]);

const smartSearchRequestSchema = z.object({
  query: z.string().max(400).optional(),
  mediaBase64: z.string().max(6_500_000).optional(), // ~4.8MB raw file limit
  mediaMimeType: z
    .string()
    .refine((m) => ALLOWED_MEDIA_MIMES.has(m), 'Unsupported media MIME type')
    .optional(),
  platformId: z.enum(['compact', 'fullsize', 'micro', 'rimfire']).default('compact'),
  limit: z.number().int().min(1).max(24).optional(),
  customComponents: z
    .array(
      z.object({
        id: z.string().min(1).max(80),
        name: z.string().min(1).max(80),
        category: z.string().min(1).max(32),
        material: z.string().min(1).max(80),
        price: z.number().finite().min(0).max(50000),
        description: z.string().min(1).max(260),
        defaultFinish: z.string().min(1).max(40),
        compatiblePlatforms: z.array(z.enum(['compact', 'fullsize', 'micro', 'rimfire'])).min(1),
      })
    )
    .max(60)
    .optional(),
});

const ALLOWED_IMAGE_TO_3D_MIMES = new Set(['image/png', 'image/jpeg', 'image/webp']);

const imageAngleEnum = z.enum(['primary-side', 'opposite-side', 'top-profile', 'front-detail']);

const singleImageItemSchema = z.object({
  imageBase64: z
    .string()
    .min(128, 'Image payload is too small.')
    .max(8_000_000, 'Image exceeds the 6MB upload limit.')
    .regex(/^[A-Za-z0-9+/=\s]+$/, 'Invalid base64 image encoding.'),
  mimeType: z
    .string()
    .refine((m) => ALLOWED_IMAGE_TO_3D_MIMES.has(m), 'Upload a PNG, JPEG, or WebP image.'),
  viewAngle: imageAngleEnum.optional(),
});

const imageTo3DRequestSchema = z
  .object({
    imageBase64: singleImageItemSchema.shape.imageBase64.optional(),
    mimeType: singleImageItemSchema.shape.mimeType.optional(),
    images: z.array(singleImageItemSchema).min(1).max(4).optional(),
    detailPreset: z
      .enum(['photoreal-studio', 'high-relief', 'modular-cad'])
      .default('photoreal-studio'),
    notes: z.string().trim().max(300).optional(),
  })
  .refine((d) => (d.images && d.images.length > 0) || (d.imageBase64 && d.mimeType), {
    message: 'Upload 1 to 4 PNG, JPEG, or WebP images.',
  });

const vaultFromImageRequestSchema = z
  .object({
    imageBase64: singleImageItemSchema.shape.imageBase64.optional(),
    mimeType: singleImageItemSchema.shape.mimeType.optional(),
    images: z.array(singleImageItemSchema).min(1).max(4).optional(),
    notes: z.string().trim().max(300).optional(),
  })
  .refine((d) => (d.images && d.images.length > 0) || (d.imageBase64 && d.mimeType), {
    message: 'Upload 1 to 4 PNG, JPEG, or WebP images.',
  });

const catalogFromImageRequestSchema = z
  .object({
    imageBase64: singleImageItemSchema.shape.imageBase64.optional(),
    mimeType: singleImageItemSchema.shape.mimeType.optional(),
    images: z.array(singleImageItemSchema).min(1).max(4).optional(),
    mode: z.enum(['single', 'breakdown']).default('breakdown'),
    notes: z.string().trim().max(300).optional(),
  })
  .refine((d) => (d.images && d.images.length > 0) || (d.imageBase64 && d.mimeType), {
    message: 'Upload 1 to 4 PNG, JPEG, or WebP images.',
  });

const autoCropRequestSchema = z.object({
  images: z.array(singleImageItemSchema).min(1).max(4),
});

const catalogImportRequestSchema = z.object({
  components: z.array(customComponentSchema).min(1).max(100),
});

const customFinishSchema = z.object({
  id: z.string().regex(/^custom-[a-zA-Z0-9_-]{2,64}$/),
  name: z.string().trim().min(2).max(50),
  shortName: z.string().trim().min(1).max(20),
  description: z.string().trim().min(2).max(180),
  swatchHex: z.string().regex(/^#[0-9A-Fa-f]{6}$/).optional(),
  colorHex: z.string().regex(/^#[0-9A-Fa-f]{6}$/),
  metalness: z.number().min(0).max(1),
  roughness: z.number().min(0.04).max(1),
  clearcoat: z.number().min(0).max(1),
  clearcoatRoughness: z.number().min(0.04).max(1),
  anisotropy: z.number().min(0).max(1),
  iridescence: z.number().min(0).max(1),
  iridescenceIOR: z.number().min(1).max(2.33),
  envMapIntensity: z.number().min(0.4).max(2.5),
  priceDelta: z.number().int().min(0).max(5000),
});

const shareCreateSchema = z.object({
  title: z.string().trim().min(1).max(90),
  notes: z.string().trim().max(280).optional(),
  platformId: z.enum(['compact', 'fullsize', 'micro', 'rimfire']),
  globalFinish: z.string().min(2).max(80),
  equipped: z.record(z.string(), z.string().nullable()),
  slotFinishes: z.record(z.string(), z.string()).default({}),
  customFinishDefs: z.array(customFinishSchema).max(10).default([]),
  totalMsrp: z.number().finite().min(0).max(500000),
  totalWeightOz: z.number().finite().min(0).max(500),
});

const quoteCreateSchema = z.object({
  customerName: z.string().trim().min(2).max(80),
  customerEmail: z.string().trim().email().max(120),
  companyName: z.string().trim().max(90).optional(),
  buildName: z.string().trim().min(1).max(90),
  platformId: z.enum(['compact', 'fullsize', 'micro', 'rimfire']),
  quantity: z.number().int().min(1).max(500),
  unitMsrp: z.number().finite().min(0).max(500000),
  estimatedTotal: z.number().finite().min(0).max(250_000_000),
  bom: z
    .array(
      z.object({
        slot: z.string().min(1).max(24),
        sku: z.string().min(1).max(40),
        name: z.string().min(1).max(90),
        finishName: z.string().min(1).max(60),
        unitPrice: z.number().finite().min(0).max(50000),
        finishDelta: z.number().finite().min(0).max(5000),
        lineTotal: z.number().finite().min(0).max(55000),
      })
    )
    .min(1)
    .max(20),
  notes: z.string().trim().max(500).optional(),
});

async function resolveOptionalUser(req: express.Request): Promise<{ id: number; displayName: string | null } | null> {
  const header = req.headers.authorization;
  if (!header?.startsWith('Bearer ')) return null;
  try {
    const decoded = await adminAuth.verifyIdToken(header.slice(7));
    const user = await getOrCreateUser(
      decoded.uid,
      decoded.email ?? '',
      (decoded.name as string | undefined) ?? null
    );
    return { id: user.id, displayName: user.displayName ?? decoded.email ?? null };
  } catch {
    return null;
  }
}

const renameBuildSchema = z.object({
  name: z.string().trim().min(1).max(80),
});

const rangeSessionCreateSchema = z.object({
  platformId: z.enum(['compact', 'fullsize', 'micro', 'rimfire']),
  layout: z.enum(['standard', 'precision-paper', 'speed-steel', 'moving-drill']),
  distanceM: z.union([z.literal(10), z.literal(15), z.literal(25)]),
  totalShots: z.number().int().min(1).max(1000),
  totalHits: z.number().int().min(0).max(1000),
  accuracyPct: z.number().int().min(0).max(100),
  totalScore: z.number().int().min(0).max(50000),
  paperGroupMm: z.number().min(0).max(1000).nullable(),
});

const vaultFirearmPayloadSchema = z.object({
  id: z.string().regex(/^[a-zA-Z0-9_-]{4,80}$/, 'Invalid vault entry ID.'),
  nickname: z.string().trim().min(1).max(80),
  manufacturer: z.string().trim().min(1).max(60),
  modelName: z.string().trim().min(1).max(60),
  caliber: z.string().trim().min(1).max(32),
  serialNumber: z.string().trim().max(48).optional(),
  storageLocation: z.string().trim().min(1).max(64),
  status: z.enum(['stored', 'range-ready', 'cleaning', 'maintenance']),
  condition: z.enum(['Factory New', 'Excellent', 'Good', 'Needs Service']),
  roundCount: z.number().int().min(0).max(500_000),
  purchasePrice: z.number().int().min(0).max(250_000).optional(),
  acquiredDate: z.string().trim().max(32).optional(),
  lastCleanedAt: z.string().trim().max(32).optional(),
  notes: z.string().trim().max(600).optional(),
  isFavorite: z.boolean().default(false),
  thumbnailDataUrl: z
    .string()
    .max(2_800_000)
    .regex(/^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/, 'Invalid thumbnail image format.')
    .nullable()
    .optional(),
  reconstructedModel: z
    .object({
      id: z.string().min(1).max(80),
      title: z.string().min(1).max(90),
      imageDataUrl: z
        .string()
        .max(2_800_000)
        .regex(/^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/),
      viewImages: z
        .array(
          z.object({
            dataUrl: z
              .string()
              .max(2_800_000)
              .regex(/^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/),
            viewAngle: imageAngleEnum,
            label: z.string().max(48).optional(),
          })
        )
        .max(4)
        .optional(),
      detailPreset: z.enum(['photoreal-studio', 'high-relief', 'modular-cad']),
      reliefMultiplier: z.number().finite().min(0.4).max(2.0).optional(),
      blueprint: z.record(z.string(), z.unknown()),
      modelUsed: z.string().min(1).max(80),
      createdAt: z.string().max(48),
    })
    .nullable()
    .optional(),
  platformId: z.enum(['compact', 'fullsize', 'micro', 'rimfire']),
  globalFinish: z.string().min(1).max(64),
  equipped: z.record(z.string(), z.string().nullable()),
  slotFinishes: z.record(z.string(), z.string()).default({}),
  createdAt: z.string().max(40).optional(),
  updatedAt: z.string().max(40).optional(),
});

const gunsmithAdvisorRequestSchema = z.object({
  platformId: z.enum(['compact', 'fullsize', 'micro', 'rimfire']),
  globalFinish: z.string().min(1).max(64),
  equipped: z.record(z.string(), z.string().nullable()),
  slotFinishes: z.record(z.string(), z.string()).default({}),
  buildName: z.string().trim().max(90).optional(),
  intendedRole: z
    .enum(['edc', 'competition', 'range-precision', 'home-defense'])
    .default('range-precision'),
  roundCount: z.number().int().min(0).max(500_000).optional(),
});

const vaultAmmoPayloadSchema = z.object({
  id: z.string().regex(/^[a-zA-Z0-9_-]{4,80}$/, 'Invalid ammo lot ID.'),
  caliber: z.string().trim().min(1).max(32),
  brand: z.string().trim().min(1).max(60),
  grain: z.number().int().min(15).max(500),
  bulletType: z.string().trim().min(1).max(32),
  roundsOnHand: z.number().int().min(0).max(1_000_000),
  costPerBox: z.number().finite().min(0).max(5000),
  boxSize: z.number().int().min(1).max(2000),
  storageLocation: z.string().trim().min(1).max(64),
  notes: z.string().trim().max(300).optional(),
  updatedAt: z.string().max(40).optional(),
});

const vaultMaintenancePayloadSchema = z.object({
  id: z.string().regex(/^[a-zA-Z0-9_-]{4,80}$/, 'Invalid log ID.'),
  firearmId: z.string().regex(/^[a-zA-Z0-9_-]{4,80}$/, 'Invalid firearm ID.'),
  logType: z.enum(['cleaning', 'optic-battery', 'recoil-spring', 'inspection']),
  loggedDate: z.string().trim().min(4).max(32),
  nextDueDate: z.string().trim().max(32).optional(),
  roundCountAtLog: z.number().int().min(0).max(500_000),
  notes: z.string().trim().max(400).optional(),
  createdAt: z.string().max(40).optional(),
});

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '24mb' }));

  // =========================================================================
  // 1. Smart Semantic & Multimodal Search (gemini-embedding-2, server-side)
  // =========================================================================
  app.post('/api/smart-search', async (req, res) => {
    const parsed = smartSearchRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid search payload.', details: parsed.error.flatten() });
      return;
    }

    try {
      const result = await runSmartSearch(parsed.data);
      res.json(result);
    } catch (error: unknown) {
      console.error('Smart search error:', error);
      const message =
        error instanceof Error
          ? error.message
          : 'Smart search request failed. Verify GEMINI_API_KEY configuration.';
      res.status(502).json({ error: message });
    }
  });

  // =========================================================================
  // 1b. Image-to-3D Photorealistic Reconstruction Blueprint (gemini-4-hydrogen)
  // =========================================================================
  app.post('/api/ai/image-to-3d', async (req, res) => {
    const parsed = imageTo3DRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: 'Please upload a valid PNG, JPEG, or WebP image under 6MB.',
        details: parsed.error.flatten(),
      });
      return;
    }

    try {
      const result = await analyzeImageFor3DReconstruction({
        imageBase64: parsed.data.imageBase64?.replace(/\s+/g, ''),
        mimeType: parsed.data.mimeType,
        images: parsed.data.images?.map((img) => ({
          imageBase64: img.imageBase64.replace(/\s+/g, ''),
          mimeType: img.mimeType,
          viewAngle: img.viewAngle,
        })),
        detailPreset: parsed.data.detailPreset,
        notes: parsed.data.notes,
      });
      res.json(result);
    } catch (error: unknown) {
      console.error('Image-to-3D analysis error:', error);
      res.status(502).json({
        error: 'Unable to analyze these images right now. Please try another photo set or try again shortly.',
      });
    }
  });

  // =========================================================================
  // 1c. AI Gunsmith Compatibility & Loadout Advisor (gemini-4-hydrogen)
  // =========================================================================
  app.post('/api/ai/gunsmith-advisor', async (req, res) => {
    const parsed = gunsmithAdvisorRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid build payload for Gunsmith Advisor.' });
      return;
    }

    try {
      const advice = await runGunsmithAdvisor({
        platformId: parsed.data.platformId as PlatformId,
        globalFinish: parsed.data.globalFinish as FinishId,
        equipped: parsed.data.equipped as Record<SlotCategory, string | null>,
        slotFinishes: parsed.data.slotFinishes as Partial<Record<SlotCategory, FinishId>>,
        buildName: parsed.data.buildName,
        intendedRole: parsed.data.intendedRole,
        roundCount: parsed.data.roundCount,
      });
      res.json({ advice });
    } catch (error: unknown) {
      console.error('AI Gunsmith Advisor failed:', error);
      res.status(502).json({ error: 'Unable to generate gunsmith recommendations right now.' });
    }
  });

  // =========================================================================
  // 1d. Create Vault Firearm from Image (gemini-4-hydrogen)
  // =========================================================================
  app.post('/api/ai/vault-from-image', async (req, res) => {
    const parsed = vaultFromImageRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: 'Please upload a valid PNG, JPEG, or WebP photo under 6MB.',
      });
      return;
    }

    try {
      const result = await generateVaultFirearmFromImage({
        imageBase64: parsed.data.imageBase64?.replace(/\s+/g, ''),
        mimeType: parsed.data.mimeType,
        images: parsed.data.images?.map((img) => ({
          imageBase64: img.imageBase64.replace(/\s+/g, ''),
          mimeType: img.mimeType,
          viewAngle: img.viewAngle,
        })),
        notes: parsed.data.notes,
      });
      res.json(result);
    } catch (error: unknown) {
      console.error('POST /api/ai/vault-from-image failed:', error);
      const message =
        error instanceof Error
          ? error.message
          : 'Unable to identify a firearm from those photos right now.';
      res.status(502).json({ error: message });
    }
  });

  // =========================================================================
  // 1e. Generate Catalog Component(s) from Image(s) (gemini-4-hydrogen)
  // =========================================================================
  app.post('/api/ai/catalog-from-image', async (req, res) => {
    const parsed = catalogFromImageRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: 'Please upload 1 to 4 valid PNG, JPEG, or WebP photos under 6MB each.',
      });
      return;
    }

    try {
      const result = await generateCatalogComponentsFromImage({
        imageBase64: parsed.data.imageBase64?.replace(/\s+/g, ''),
        mimeType: parsed.data.mimeType,
        images: parsed.data.images?.map((img) => ({
          imageBase64: img.imageBase64.replace(/\s+/g, ''),
          mimeType: img.mimeType,
          viewAngle: img.viewAngle,
        })),
        mode: parsed.data.mode,
        notes: parsed.data.notes,
      });
      res.json(result);
    } catch (error: unknown) {
      console.error('POST /api/ai/catalog-from-image failed:', error);
      const message =
        error instanceof Error
          ? error.message
          : 'Unable to generate components from those images right now.';
      res.status(502).json({ error: message });
    }
  });

  // =========================================================================
  // 1f. AI Auto-Crop Subject Framing Bounds (gemini-4-hydrogen)
  // =========================================================================
  app.post('/api/ai/auto-crop', async (req, res) => {
    const parsed = autoCropRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: 'Upload 1 to 4 valid PNG, JPEG, or WebP photos for AI auto-crop.',
      });
      return;
    }

    try {
      const result = await detectAutoCropBounds(
        parsed.data.images.map((img) => ({
          imageBase64: img.imageBase64.replace(/\s+/g, ''),
          mimeType: img.mimeType,
          viewAngle: img.viewAngle,
        }))
      );
      res.json(result);
    } catch (error: unknown) {
      console.error('POST /api/ai/auto-crop failed:', error);
      const message =
        error instanceof Error
          ? error.message
          : 'AI auto-crop could not detect subject bounds right now.';
      res.status(502).json({ error: message });
    }
  });

  // =========================================================================
  // 2. Cloud SQL Saved Builds API (Firebase Auth Protected)
  // =========================================================================
  app.get('/api/builds', requireAuth, async (req: AuthRequest, res) => {
    try {
      const uid = req.user!.uid;
      const email = req.user!.email ?? '';
      const displayName = (req.user!.name as string | undefined) ?? null;
      await getOrCreateUser(uid, email, displayName);
      const builds = await listUserBuilds(uid);
      res.json({ builds });
    } catch (error: unknown) {
      console.error('GET /api/builds failed:', error);
      const message = error instanceof Error ? error.message : 'Failed to fetch saved builds.';
      res.status(500).json({ error: message });
    }
  });

  app.post('/api/builds', requireAuth, async (req: AuthRequest, res) => {
    const parsed = savedBuildSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid build data.', details: parsed.error.flatten() });
      return;
    }

    try {
      const uid = req.user!.uid;
      const email = req.user!.email ?? '';
      const displayName = (req.user!.name as string | undefined) ?? null;
      const user = await getOrCreateUser(uid, email, displayName);
      const sanitized = sanitizeBuildCompatibility(parsed.data as SavedBuild);
      const saved = await upsertUserBuild(user.id, {
        id: sanitized.id,
        name: sanitized.name,
        notes: sanitized.notes,
        platformId: sanitized.platformId,
        globalFinish: sanitized.globalFinish,
        equipped: sanitized.equipped,
        slotFinishes: sanitized.slotFinishes,
        presetOrigin: sanitized.presetOrigin,
      });
      res.status(200).json({ build: saved });
    } catch (error: unknown) {
      console.error('POST /api/builds failed:', error);
      const message = error instanceof Error ? error.message : 'Failed to save build.';
      const status = message.includes('permission') ? 403 : 500;
      res.status(status).json({ error: message });
    }
  });

  app.patch('/api/builds/:id', requireAuth, async (req: AuthRequest, res) => {
    const parsed = renameBuildSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid build name.' });
      return;
    }

    try {
      const user = await getOrCreateUser(
        req.user!.uid,
        req.user!.email ?? '',
        (req.user!.name as string | undefined) ?? null
      );
      const buildId = String(req.params['id'] || '');
      const ok = await renameUserBuild(user.id, buildId, parsed.data.name);
      if (!ok) {
        res.status(404).json({ error: 'Build not found.' });
        return;
      }
      res.json({ ok: true });
    } catch (error: unknown) {
      console.error('PATCH /api/builds/:id failed:', error);
      const message = error instanceof Error ? error.message : 'Failed to rename build.';
      res.status(500).json({ error: message });
    }
  });

  app.delete('/api/builds/:id', requireAuth, async (req: AuthRequest, res) => {
    try {
      const user = await getOrCreateUser(
        req.user!.uid,
        req.user!.email ?? '',
        (req.user!.name as string | undefined) ?? null
      );
      const buildId = String(req.params['id'] || '');
      const ok = await deleteUserBuild(user.id, buildId);
      if (!ok) {
        res.status(404).json({ error: 'Build not found.' });
        return;
      }
      res.json({ ok: true });
    } catch (error: unknown) {
      console.error('DELETE /api/builds/:id failed:', error);
      const message = error instanceof Error ? error.message : 'Failed to delete build.';
      res.status(500).json({ error: message });
    }
  });

  // =========================================================================
  // 3. Cloud SQL Virtual Range Sessions API (Firebase Auth Protected)
  // =========================================================================
  app.get('/api/range/sessions', requireAuth, async (req: AuthRequest, res) => {
    try {
      await getOrCreateUser(
        req.user!.uid,
        req.user!.email ?? '',
        (req.user!.name as string | undefined) ?? null
      );
      const sessions = await listUserRangeSessions(req.user!.uid);
      res.json({ sessions });
    } catch (error: unknown) {
      console.error('GET /api/range/sessions failed:', error);
      const message = error instanceof Error ? error.message : 'Failed to load range history.';
      res.status(500).json({ error: message });
    }
  });

  app.post('/api/range/sessions', requireAuth, async (req: AuthRequest, res) => {
    const parsed = rangeSessionCreateSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid range session payload.' });
      return;
    }

    try {
      const user = await getOrCreateUser(
        req.user!.uid,
        req.user!.email ?? '',
        (req.user!.name as string | undefined) ?? null
      );
      const session = await createRangeSession(user.id, parsed.data);
      res.status(201).json({ session });
    } catch (error: unknown) {
      console.error('POST /api/range/sessions failed:', error);
      const message = error instanceof Error ? error.message : 'Failed to save range session.';
      res.status(500).json({ error: message });
    }
  });

  // =========================================================================
  // 4. Cloud SQL Custom Catalog API (Firebase Auth Protected)
  // =========================================================================
  app.get('/api/catalog', requireAuth, async (req: AuthRequest, res) => {
    try {
      await getOrCreateUser(
        req.user!.uid,
        req.user!.email ?? '',
        (req.user!.name as string | undefined) ?? null
      );
      const components = await listUserCustomComponents(req.user!.uid);
      res.json({ components });
    } catch (error: unknown) {
      console.error('GET /api/catalog failed:', error);
      const message = error instanceof Error ? error.message : 'Failed to load custom catalog.';
      res.status(500).json({ error: message });
    }
  });

  app.post('/api/catalog/import', requireAuth, async (req: AuthRequest, res) => {
    const parsed = catalogImportRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid catalog payload.', details: parsed.error.flatten() });
      return;
    }

    try {
      const user = await getOrCreateUser(
        req.user!.uid,
        req.user!.email ?? '',
        (req.user!.name as string | undefined) ?? null
      );
      const saved = await upsertUserCustomComponents(
        user.id,
        parsed.data.components as CatalogComponent[]
      );
      res.status(200).json({ components: saved });
    } catch (error: unknown) {
      console.error('POST /api/catalog/import failed:', error);
      const message = error instanceof Error ? error.message : 'Failed to import catalog items.';
      const status = message.includes('permission') ? 403 : 500;
      res.status(status).json({ error: message });
    }
  });

  app.delete('/api/catalog/:id', requireAuth, async (req: AuthRequest, res) => {
    try {
      const user = await getOrCreateUser(
        req.user!.uid,
        req.user!.email ?? '',
        (req.user!.name as string | undefined) ?? null
      );
      const componentId = String(req.params['id'] || '');
      const ok = await deleteUserCustomComponent(user.id, componentId);
      if (!ok) {
        res.status(404).json({ error: 'Catalog item not found.' });
        return;
      }
      res.json({ ok: true });
    } catch (error: unknown) {
      console.error('DELETE /api/catalog/:id failed:', error);
      const message = error instanceof Error ? error.message : 'Failed to delete catalog item.';
      res.status(500).json({ error: message });
    }
  });

  // =========================================================================
  // 5. Cloud SQL Custom PBR Finishes API (Firebase Auth Protected)
  // =========================================================================
  app.get('/api/finishes', requireAuth, async (req: AuthRequest, res) => {
    try {
      await getOrCreateUser(
        req.user!.uid,
        req.user!.email ?? '',
        (req.user!.name as string | undefined) ?? null
      );
      const finishes = await listUserCustomFinishes(req.user!.uid);
      res.json({ finishes });
    } catch (error: unknown) {
      console.error('GET /api/finishes failed:', error);
      res.status(500).json({ error: 'Failed to load custom finishes.' });
    }
  });

  app.post('/api/finishes', requireAuth, async (req: AuthRequest, res) => {
    const parsed = customFinishSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid finish specification.', details: parsed.error.flatten() });
      return;
    }
    try {
      const user = await getOrCreateUser(
        req.user!.uid,
        req.user!.email ?? '',
        (req.user!.name as string | undefined) ?? null
      );
      const saved = await upsertUserCustomFinish(user.id, {
        ...parsed.data,
        id: parsed.data.id as FinishId,
        swatchHex: parsed.data.colorHex,
        isCustom: true,
      });
      res.status(200).json({ finish: saved });
    } catch (error: unknown) {
      console.error('POST /api/finishes failed:', error);
      const message = error instanceof Error ? error.message : 'Failed to save custom finish.';
      res.status(message.includes('permission') ? 403 : 500).json({ error: message });
    }
  });

  app.delete('/api/finishes/:id', requireAuth, async (req: AuthRequest, res) => {
    try {
      const user = await getOrCreateUser(
        req.user!.uid,
        req.user!.email ?? '',
        (req.user!.name as string | undefined) ?? null
      );
      const ok = await deleteUserCustomFinish(user.id, String(req.params['id'] || ''));
      if (!ok) {
        res.status(404).json({ error: 'Custom finish not found.' });
        return;
      }
      res.json({ ok: true });
    } catch (error: unknown) {
      console.error('DELETE /api/finishes/:id failed:', error);
      res.status(500).json({ error: 'Failed to delete custom finish.' });
    }
  });

  // =========================================================================
  // 6. Shareable Build Links API (PostgreSQL-backed read-only snapshots)
  // =========================================================================
  app.post('/api/shares', async (req, res) => {
    const parsed = shareCreateSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid build snapshot for sharing.' });
      return;
    }
    try {
      const optionalUser = await resolveOptionalUser(req);
      const slug = crypto.randomBytes(9).toString('base64url');
      const created = await createSharedBuildRecord({
        slug,
        userId: optionalUser?.id ?? null,
        creatorName: optionalUser?.displayName ?? null,
        title: parsed.data.title,
        notes: parsed.data.notes,
        platformId: parsed.data.platformId as PlatformId,
        globalFinish: parsed.data.globalFinish as FinishId,
        equipped: parsed.data.equipped as Record<SlotCategory, string | null>,
        slotFinishes: parsed.data.slotFinishes as Partial<Record<SlotCategory, FinishId>>,
        customFinishDefs: parsed.data.customFinishDefs.map((f) => ({
          ...f,
          id: f.id as FinishId,
          swatchHex: f.colorHex,
          isCustom: true,
        })) as FinishDefinition[],
        totalMsrp: parsed.data.totalMsrp,
        totalWeightOz: parsed.data.totalWeightOz,
      });
      res.status(201).json({ share: created });
    } catch (error: unknown) {
      console.error('POST /api/shares failed:', error);
      res.status(500).json({ error: 'Failed to generate shareable link.' });
    }
  });

  app.get('/api/shares/:slug', async (req, res) => {
    const slug = String(req.params['slug'] || '');
    if (!/^[A-Za-z0-9_-]{8,32}$/.test(slug)) {
      res.status(400).json({ error: 'Invalid share link identifier.' });
      return;
    }
    try {
      const share = await getSharedBuildBySlug(slug);
      if (!share) {
        res.status(404).json({ error: 'Shared build not found.' });
        return;
      }
      res.json({ share });
    } catch (error: unknown) {
      console.error('GET /api/shares/:slug failed:', error);
      res.status(500).json({ error: 'Failed to load shared build.' });
    }
  });

  // =========================================================================
  // 7. Quote & Bill of Materials (BOM) Requests API
  // =========================================================================
  app.get('/api/quotes', requireAuth, async (req: AuthRequest, res) => {
    try {
      await getOrCreateUser(
        req.user!.uid,
        req.user!.email ?? '',
        (req.user!.name as string | undefined) ?? null
      );
      const quotes = await listUserQuoteRequests(req.user!.uid);
      res.json({ quotes });
    } catch (error: unknown) {
      console.error('GET /api/quotes failed:', error);
      res.status(500).json({ error: 'Failed to load quote history.' });
    }
  });

  app.post('/api/quotes', async (req, res) => {
    const parsed = quoteCreateSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Please complete all required quote fields accurately.' });
      return;
    }
    try {
      const optionalUser = await resolveOptionalUser(req);
      const referenceCode = `TPQ-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
      const quote = await createQuoteRequestRecord({
        referenceCode,
        userId: optionalUser?.id ?? null,
        customerName: parsed.data.customerName,
        customerEmail: parsed.data.customerEmail,
        companyName: parsed.data.companyName,
        buildName: parsed.data.buildName,
        platformId: parsed.data.platformId,
        quantity: parsed.data.quantity,
        unitMsrp: parsed.data.unitMsrp,
        estimatedTotal: parsed.data.estimatedTotal,
        bom: parsed.data.bom,
        notes: parsed.data.notes,
      });
      res.status(201).json({ quote });
    } catch (error: unknown) {
      console.error('POST /api/quotes failed:', error);
      res.status(500).json({ error: 'Failed to submit quote request.' });
    }
  });

  // =========================================================================
  // 7b. Personal Gun Vault API (Firebase Auth Protected, Owner-Scoped)
  // =========================================================================
  app.get('/api/vault', requireAuth, async (req: AuthRequest, res) => {
    try {
      await getOrCreateUser(
        req.user!.uid,
        req.user!.email ?? '',
        (req.user!.name as string | undefined) ?? null
      );
      const firearms = await listUserVaultFirearms(req.user!.uid);
      res.json({ firearms });
    } catch (error: unknown) {
      console.error('GET /api/vault failed:', error);
      res.status(500).json({ error: 'Failed to load Gun Vault inventory.' });
    }
  });

  app.post('/api/vault', requireAuth, async (req: AuthRequest, res) => {
    const parsed = vaultFirearmPayloadSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Please complete all required Gun Vault fields accurately.' });
      return;
    }

    try {
      const user = await getOrCreateUser(
        req.user!.uid,
        req.user!.email ?? '',
        (req.user!.name as string | undefined) ?? null
      );

      const nowIso = new Date().toISOString();
      const normalized = sanitizeBuildCompatibility({
        schemaVersion: 1,
        id: parsed.data.id,
        name: parsed.data.nickname,
        platformId: parsed.data.platformId,
        globalFinish: parsed.data.globalFinish as FinishId,
        equipped: parsed.data.equipped as Record<SlotCategory, string | null>,
        slotFinishes: parsed.data.slotFinishes as Partial<Record<SlotCategory, FinishId>>,
        createdAt: parsed.data.createdAt ?? nowIso,
        updatedAt: nowIso,
      });

      const saved = await upsertUserVaultFirearm(user.id, {
        ...parsed.data,
        globalFinish: normalized.globalFinish,
        equipped: normalized.equipped,
        slotFinishes: normalized.slotFinishes,
        createdAt: parsed.data.createdAt ?? nowIso,
        updatedAt: nowIso,
      } as VaultFirearm);

      res.status(200).json({ firearm: saved });
    } catch (error: unknown) {
      if (error instanceof Error && error.message.includes('permission')) {
        res.status(403).json({ error: error.message });
        return;
      }
      console.error('POST /api/vault failed:', error);
      res.status(500).json({ error: 'Failed to store firearm in Gun Vault.' });
    }
  });

  app.delete('/api/vault/:id', requireAuth, async (req: AuthRequest, res) => {
    const firearmId = String(req.params['id'] || '');
    if (!/^[a-zA-Z0-9_-]{4,80}$/.test(firearmId)) {
      res.status(400).json({ error: 'Invalid vault entry ID.' });
      return;
    }

    try {
      const user = await getOrCreateUser(
        req.user!.uid,
        req.user!.email ?? '',
        (req.user!.name as string | undefined) ?? null
      );
      const deleted = await deleteUserVaultFirearm(user.id, firearmId);
      if (!deleted) {
        res.status(404).json({ error: 'Vault entry not found.' });
        return;
      }
      res.json({ deleted: true });
    } catch (error: unknown) {
      console.error('DELETE /api/vault/:id failed:', error);
      res.status(500).json({ error: 'Failed to remove firearm from Gun Vault.' });
    }
  });

  // =========================================================================
  // 7c. Gun Vault Ammunition Inventory & Maintenance Logbook API
  // =========================================================================
  app.get('/api/vault/ammo', requireAuth, async (req: AuthRequest, res) => {
    try {
      await getOrCreateUser(
        req.user!.uid,
        req.user!.email ?? '',
        (req.user!.name as string | undefined) ?? null
      );
      const ammoLots = await listUserVaultAmmo(req.user!.uid);
      res.json({ ammoLots });
    } catch (error: unknown) {
      console.error('GET /api/vault/ammo failed:', error);
      res.status(500).json({ error: 'Failed to load ammunition inventory.' });
    }
  });

  app.post('/api/vault/ammo', requireAuth, async (req: AuthRequest, res) => {
    const parsed = vaultAmmoPayloadSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Please complete all required ammunition fields accurately.' });
      return;
    }
    try {
      const user = await getOrCreateUser(
        req.user!.uid,
        req.user!.email ?? '',
        (req.user!.name as string | undefined) ?? null
      );
      const saved = await upsertUserVaultAmmo(user.id, {
        ...parsed.data,
        updatedAt: new Date().toISOString(),
      } as VaultAmmoLot);
      res.status(200).json({ ammoLot: saved });
    } catch (error: unknown) {
      if (error instanceof Error && error.message.includes('permission')) {
        res.status(403).json({ error: error.message });
        return;
      }
      console.error('POST /api/vault/ammo failed:', error);
      res.status(500).json({ error: 'Failed to save ammunition inventory.' });
    }
  });

  app.delete('/api/vault/ammo/:id', requireAuth, async (req: AuthRequest, res) => {
    const ammoId = String(req.params['id'] || '');
    if (!/^[a-zA-Z0-9_-]{4,80}$/.test(ammoId)) {
      res.status(400).json({ error: 'Invalid ammo lot ID.' });
      return;
    }
    try {
      const user = await getOrCreateUser(
        req.user!.uid,
        req.user!.email ?? '',
        (req.user!.name as string | undefined) ?? null
      );
      const deleted = await deleteUserVaultAmmo(user.id, ammoId);
      if (!deleted) {
        res.status(404).json({ error: 'Ammo lot not found.' });
        return;
      }
      res.json({ deleted: true });
    } catch (error: unknown) {
      console.error('DELETE /api/vault/ammo/:id failed:', error);
      res.status(500).json({ error: 'Failed to delete ammunition lot.' });
    }
  });

  app.get('/api/vault/maintenance', requireAuth, async (req: AuthRequest, res) => {
    try {
      await getOrCreateUser(
        req.user!.uid,
        req.user!.email ?? '',
        (req.user!.name as string | undefined) ?? null
      );
      const logs = await listUserVaultMaintenance(req.user!.uid);
      res.json({ logs });
    } catch (error: unknown) {
      console.error('GET /api/vault/maintenance failed:', error);
      res.status(500).json({ error: 'Failed to load maintenance logs.' });
    }
  });

  app.post('/api/vault/maintenance', requireAuth, async (req: AuthRequest, res) => {
    const parsed = vaultMaintenancePayloadSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Please complete all maintenance log fields accurately.' });
      return;
    }
    try {
      const user = await getOrCreateUser(
        req.user!.uid,
        req.user!.email ?? '',
        (req.user!.name as string | undefined) ?? null
      );
      const saved = await upsertUserVaultMaintenance(user.id, {
        ...parsed.data,
        createdAt: parsed.data.createdAt ?? new Date().toISOString(),
      } as VaultMaintenanceLog);
      res.status(200).json({ log: saved });
    } catch (error: unknown) {
      if (error instanceof Error && error.message.includes('permission')) {
        res.status(403).json({ error: error.message });
        return;
      }
      console.error('POST /api/vault/maintenance failed:', error);
      res.status(500).json({ error: 'Failed to save maintenance record.' });
    }
  });

  app.delete('/api/vault/maintenance/:id', requireAuth, async (req: AuthRequest, res) => {
    const logId = String(req.params['id'] || '');
    if (!/^[a-zA-Z0-9_-]{4,80}$/.test(logId)) {
      res.status(400).json({ error: 'Invalid maintenance log ID.' });
      return;
    }
    try {
      const user = await getOrCreateUser(
        req.user!.uid,
        req.user!.email ?? '',
        (req.user!.name as string | undefined) ?? null
      );
      const deleted = await deleteUserVaultMaintenance(user.id, logId);
      if (!deleted) {
        res.status(404).json({ error: 'Maintenance record not found.' });
        return;
      }
      res.json({ deleted: true });
    } catch (error: unknown) {
      console.error('DELETE /api/vault/maintenance/:id failed:', error);
      res.status(500).json({ error: 'Failed to delete maintenance record.' });
    }
  });

  // =========================================================================
  // 7d. Full Account Data Wipe (Firebase Auth Protected)
  // =========================================================================
  app.delete('/api/user/data', requireAuth, async (req: AuthRequest, res) => {
    try {
      const user = await getOrCreateUser(
        req.user!.uid,
        req.user!.email ?? '',
        (req.user!.name as string | undefined) ?? null
      );
      await deleteAllUserData(user.id);
      res.json({ ok: true });
    } catch (error: unknown) {
      console.error('DELETE /api/user/data failed:', error);
      res.status(500).json({ error: 'Failed to delete user data from database.' });
    }
  });

  // =========================================================================
  // 8. Vite Dev Middleware / Production Static Assets
  // =========================================================================
  const isProd = process.env['NODE_ENV'] === 'production';
  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const port = Number(process.env['PORT'] || 3000);
  app.listen(port, '0.0.0.0', () => {
    console.log(`True Precision 3D Pro server running on http://0.0.0.0:${port}`);
  });
}

startServer().catch((err) => {
  console.error('Fatal server startup error:', err);
  process.exit(1);
});
