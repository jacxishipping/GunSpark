import 'dotenv/config';
import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { z } from 'zod';
import { createServer as createViteServer } from 'vite';
import {
  createRangeSession,
  deleteUserBuild,
  getOrCreateUser,
  listUserBuilds,
  listUserRangeSessions,
  renameUserBuild,
  upsertUserBuild,
} from './src/db/queries.ts';
import { requireAuth, type AuthRequest } from './src/middleware/auth.ts';
import { runSmartSearch } from './src/server/smart-search.ts';
import { savedBuildSchema, sanitizeBuildCompatibility } from './src/lib/validation/build-schema.ts';
import type { SavedBuild } from './src/types/build.ts';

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
});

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
  app.use(express.json({ limit: '8mb' }));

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
  // 4. Vite Dev Middleware / Production Static Assets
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
