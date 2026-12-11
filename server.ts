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
  deleteUserBuild,
  deleteUserCustomComponent,
  deleteUserCustomFinish,
  getOrCreateUser,
  getSharedBuildBySlug,
  listUserBuilds,
  listUserCustomComponents,
  listUserCustomFinishes,
  listUserQuoteRequests,
  listUserRangeSessions,
  renameUserBuild,
  upsertUserBuild,
  upsertUserCustomComponents,
  upsertUserCustomFinish,
} from './src/db/queries.ts';
import { adminAuth } from './src/lib/firebase-admin.ts';
import { requireAuth, type AuthRequest } from './src/middleware/auth.ts';
import { runSmartSearch } from './src/server/smart-search.ts';
import { customComponentSchema } from './src/lib/catalog/import-catalog.ts';
import { savedBuildSchema, sanitizeBuildCompatibility } from './src/lib/validation/build-schema.ts';
import type { SavedBuild } from './src/types/build.ts';
import type { CatalogComponent, SlotCategory } from './src/types/component.ts';
import type { FinishDefinition, FinishId, PlatformId } from './src/types/platform.ts';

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

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '12mb' }));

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
