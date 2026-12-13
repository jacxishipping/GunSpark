import { and, desc, eq, sql } from 'drizzle-orm';
import { db } from './index.ts';
import {
  customComponents,
  customFinishes,
  quoteRequests,
  rangeSessions,
  savedBuilds,
  sharedBuilds,
  users,
  vaultAmmo,
  vaultFirearms,
  vaultMaintenanceLogs,
} from './schema.ts';
import type { SavedBuild } from '../types/build.ts';
import type { CatalogComponent, GeometryVariant, SlotCategory } from '../types/component.ts';
import type { ActiveReconstructedModel } from '../types/image-to-3d.ts';
import type { FinishDefinition, FinishId, PlatformId } from '../types/platform.ts';
import type {
  VaultFirearm,
  VaultFirearmCondition,
  VaultFirearmStatus,
} from '../types/vault.ts';
import type {
  VaultAmmoLot,
  VaultMaintenanceLog,
  VaultMaintenanceLogType,
} from '../types/vault-logistics.ts';
import { calculateBuildStatistics } from '../lib/statistics/calculate-stats.ts';

export async function getOrCreateUser(uid: string, email: string, displayName?: string | null) {
  try {
    const result = await db
      .insert(users)
      .values({
        uid,
        email,
        displayName: displayName ?? null,
      })
      .onConflictDoUpdate({
        target: users.uid,
        set: {
          email,
          ...(displayName !== undefined ? { displayName } : {}),
        },
      })
      .returning();
    return result[0];
  } catch (error) {
    console.error('Database user upsert failed:', error);
    throw new Error('Database request failed. Please try again later.', { cause: error });
  }
}

export async function listUserBuilds(uid: string): Promise<SavedBuild[]> {
  try {
    const rows = await db
      .select({
        id: savedBuilds.id,
        schemaVersion: savedBuilds.schemaVersion,
        name: savedBuilds.name,
        notes: savedBuilds.notes,
        platformId: savedBuilds.platformId,
        globalFinish: savedBuilds.globalFinish,
        equippedJson: savedBuilds.equippedJson,
        slotFinishesJson: savedBuilds.slotFinishesJson,
        presetOrigin: savedBuilds.presetOrigin,
        createdAt: savedBuilds.createdAt,
        updatedAt: savedBuilds.updatedAt,
      })
      .from(savedBuilds)
      .innerJoin(users, eq(savedBuilds.userId, users.id))
      .where(eq(users.uid, uid))
      .orderBy(desc(savedBuilds.updatedAt));

    return rows.map((row) => ({
      schemaVersion: 1,
      id: row.id,
      name: row.name,
      notes: row.notes ?? undefined,
      platformId: row.platformId as PlatformId,
      globalFinish: row.globalFinish as FinishId,
      equipped: row.equippedJson as Record<SlotCategory, string | null>,
      slotFinishes: row.slotFinishesJson as Partial<Record<SlotCategory, FinishId>>,
      presetOrigin: (row.presetOrigin as SavedBuild['presetOrigin']) ?? null,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    }));
  } catch (error) {
    console.error('Failed to list user builds:', error);
    throw new Error('Failed to load saved builds from database.', { cause: error });
  }
}

export async function upsertUserBuild(
  userId: number,
  build: {
    id: string;
    name: string;
    notes?: string;
    platformId: PlatformId;
    globalFinish: FinishId;
    equipped: Record<SlotCategory, string | null>;
    slotFinishes: Partial<Record<SlotCategory, FinishId>>;
    presetOrigin?: SavedBuild['presetOrigin'];
  }
): Promise<SavedBuild> {
  try {
    const stats = calculateBuildStatistics({
      platformId: build.platformId,
      globalFinish: build.globalFinish,
      equipped: build.equipped,
      slotFinishes: build.slotFinishes,
    });

    const now = new Date();
    const existing = await db
      .select({ id: savedBuilds.id, userId: savedBuilds.userId })
      .from(savedBuilds)
      .where(eq(savedBuilds.id, build.id))
      .limit(1);

    if (existing.length > 0 && existing[0].userId !== userId) {
      throw new Error('You do not have permission to modify this build.');
    }

    const result = await db
      .insert(savedBuilds)
      .values({
        id: build.id,
        userId,
        schemaVersion: 1,
        name: build.name,
        notes: build.notes ?? null,
        platformId: build.platformId,
        globalFinish: build.globalFinish,
        equippedJson: build.equipped,
        slotFinishesJson: build.slotFinishes as Record<string, string>,
        presetOrigin: build.presetOrigin ?? null,
        totalMsrp: stats.totalMsrp,
        totalWeightOz: stats.totalWeightOz,
        createdAt: now,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: savedBuilds.id,
        set: {
          name: build.name,
          notes: build.notes ?? null,
          platformId: build.platformId,
          globalFinish: build.globalFinish,
          equippedJson: build.equipped,
          slotFinishesJson: build.slotFinishes as Record<string, string>,
          presetOrigin: build.presetOrigin ?? null,
          totalMsrp: stats.totalMsrp,
          totalWeightOz: stats.totalWeightOz,
          updatedAt: now,
        },
      })
      .returning();

    const row = result[0];
    return {
      schemaVersion: 1,
      id: row.id,
      name: row.name,
      notes: row.notes ?? undefined,
      platformId: row.platformId as PlatformId,
      globalFinish: row.globalFinish as FinishId,
      equipped: row.equippedJson as Record<SlotCategory, string | null>,
      slotFinishes: row.slotFinishesJson as Partial<Record<SlotCategory, FinishId>>,
      presetOrigin: (row.presetOrigin as SavedBuild['presetOrigin']) ?? null,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  } catch (error) {
    if (error instanceof Error && error.message.includes('permission')) {
      throw error;
    }
    console.error('Failed to upsert user build:', error);
    throw new Error('Failed to save build to database.', { cause: error });
  }
}

export async function renameUserBuild(
  userId: number,
  buildId: string,
  newName: string
): Promise<boolean> {
  try {
    const updated = await db
      .update(savedBuilds)
      .set({ name: newName, updatedAt: new Date() })
      .where(and(eq(savedBuilds.id, buildId), eq(savedBuilds.userId, userId)))
      .returning({ id: savedBuilds.id });
    return updated.length > 0;
  } catch (error) {
    console.error('Failed to rename user build:', error);
    throw new Error('Failed to rename build in database.', { cause: error });
  }
}

export async function deleteUserBuild(userId: number, buildId: string): Promise<boolean> {
  try {
    const deleted = await db
      .delete(savedBuilds)
      .where(and(eq(savedBuilds.id, buildId), eq(savedBuilds.userId, userId)))
      .returning({ id: savedBuilds.id });
    return deleted.length > 0;
  } catch (error) {
    console.error('Failed to delete user build:', error);
    throw new Error('Failed to delete build from database.', { cause: error });
  }
}

export async function createRangeSession(
  userId: number,
  session: {
    platformId: PlatformId;
    layout: string;
    distanceM: number;
    totalShots: number;
    totalHits: number;
    accuracyPct: number;
    totalScore: number;
    paperGroupMm: number | null;
  }
) {
  try {
    const inserted = await db
      .insert(rangeSessions)
      .values({
        userId,
        platformId: session.platformId,
        layout: session.layout,
        distanceM: session.distanceM,
        totalShots: session.totalShots,
        totalHits: session.totalHits,
        accuracyPct: session.accuracyPct,
        totalScore: session.totalScore,
        paperGroupMm: session.paperGroupMm,
      })
      .returning();
    return inserted[0];
  } catch (error) {
    console.error('Failed to create range session:', error);
    throw new Error('Failed to record range session in database.', { cause: error });
  }
}

export async function listUserRangeSessions(uid: string) {
  try {
    return await db
      .select({
        id: rangeSessions.id,
        platformId: rangeSessions.platformId,
        layout: rangeSessions.layout,
        distanceM: rangeSessions.distanceM,
        totalShots: rangeSessions.totalShots,
        totalHits: rangeSessions.totalHits,
        accuracyPct: rangeSessions.accuracyPct,
        totalScore: rangeSessions.totalScore,
        paperGroupMm: rangeSessions.paperGroupMm,
        createdAt: rangeSessions.createdAt,
      })
      .from(rangeSessions)
      .innerJoin(users, eq(rangeSessions.userId, users.id))
      .where(eq(users.uid, uid))
      .orderBy(desc(rangeSessions.createdAt))
      .limit(20);
  } catch (error) {
    console.error('Failed to list range sessions:', error);
    throw new Error('Failed to load range history from database.', { cause: error });
  }
}

export async function listUserCustomComponents(uid: string): Promise<CatalogComponent[]> {
  try {
    const rows = await db
      .select({
        id: customComponents.id,
        sku: customComponents.sku,
        name: customComponents.name,
        category: customComponents.category,
        compatiblePlatformsJson: customComponents.compatiblePlatformsJson,
        description: customComponents.description,
        material: customComponents.material,
        defaultFinish: customComponents.defaultFinish,
        price: customComponents.price,
        weightOz: customComponents.weightOz,
        geometryVariant: customComponents.geometryVariant,
        modifiersJson: customComponents.modifiersJson,
        modelDataUrl: customComponents.modelDataUrl,
        modelFileName: customComponents.modelFileName,
      })
      .from(customComponents)
      .innerJoin(users, eq(customComponents.userId, users.id))
      .where(eq(users.uid, uid))
      .orderBy(desc(customComponents.updatedAt));

    return rows.map((row) => ({
      id: row.id,
      sku: row.sku,
      name: row.name,
      category: row.category as SlotCategory,
      compatiblePlatforms: row.compatiblePlatformsJson as PlatformId[],
      description: row.description,
      material: row.material,
      defaultFinish: row.defaultFinish as FinishId,
      price: row.price,
      weightOz: Number(row.weightOz),
      geometryVariant: row.geometryVariant as GeometryVariant,
      modifiers: row.modifiersJson,
      isCustom: true,
      modelDataUrl: row.modelDataUrl ?? null,
      modelFileName: row.modelFileName ?? null,
    }));
  } catch (error) {
    console.error('Failed to list custom catalog components:', error);
    throw new Error('Failed to load custom catalog from database.', { cause: error });
  }
}

export async function upsertUserCustomComponents(
  userId: number,
  items: CatalogComponent[]
): Promise<CatalogComponent[]> {
  try {
    const now = new Date();
    const saved: CatalogComponent[] = [];

    for (const item of items) {
      const existing = await db
        .select({ id: customComponents.id, userId: customComponents.userId })
        .from(customComponents)
        .where(eq(customComponents.id, item.id))
        .limit(1);

      if (existing.length > 0 && existing[0].userId !== userId) {
        throw new Error('You do not have permission to modify one or more catalog items.');
      }

      const [row] = await db
        .insert(customComponents)
        .values({
          id: item.id,
          userId,
          sku: item.sku,
          name: item.name,
          category: item.category,
          compatiblePlatformsJson: item.compatiblePlatforms,
          description: item.description,
          material: item.material,
          defaultFinish: item.defaultFinish,
          price: Math.round(item.price),
          weightOz: item.weightOz,
          geometryVariant: item.geometryVariant,
          modifiersJson: item.modifiers,
          modelDataUrl: item.modelDataUrl ?? null,
          modelFileName: item.modelFileName ?? null,
          createdAt: now,
          updatedAt: now,
        })
        .onConflictDoUpdate({
          target: customComponents.id,
          set: {
            sku: item.sku,
            name: item.name,
            category: item.category,
            compatiblePlatformsJson: item.compatiblePlatforms,
            description: item.description,
            material: item.material,
            defaultFinish: item.defaultFinish,
            price: Math.round(item.price),
            weightOz: item.weightOz,
            geometryVariant: item.geometryVariant,
            modifiersJson: item.modifiers,
            modelDataUrl: item.modelDataUrl ?? null,
            modelFileName: item.modelFileName ?? null,
            updatedAt: now,
          },
        })
        .returning();

      saved.push({
        id: row.id,
        sku: row.sku,
        name: row.name,
        category: row.category as SlotCategory,
        compatiblePlatforms: row.compatiblePlatformsJson as PlatformId[],
        description: row.description,
        material: row.material,
        defaultFinish: row.defaultFinish as FinishId,
        price: row.price,
        weightOz: Number(row.weightOz),
        geometryVariant: row.geometryVariant as GeometryVariant,
        modifiers: row.modifiersJson,
        isCustom: true,
        modelDataUrl: row.modelDataUrl ?? null,
        modelFileName: row.modelFileName ?? null,
      });
    }

    return saved;
  } catch (error) {
    if (error instanceof Error && error.message.includes('permission')) {
      throw error;
    }
    console.error('Failed to upsert custom catalog components:', error);
    throw new Error('Failed to save custom catalog items to database.', { cause: error });
  }
}

export async function deleteUserCustomComponent(
  userId: number,
  componentId: string
): Promise<boolean> {
  try {
    const deleted = await db
      .delete(customComponents)
      .where(and(eq(customComponents.id, componentId), eq(customComponents.userId, userId)))
      .returning({ id: customComponents.id });
    return deleted.length > 0;
  } catch (error) {
    console.error('Failed to delete custom catalog component:', error);
    throw new Error('Failed to delete custom catalog item from database.', { cause: error });
  }
}

// =========================================================================
// Custom PBR Finishes
// =========================================================================

export async function listUserCustomFinishes(uid: string): Promise<FinishDefinition[]> {
  try {
    const rows = await db
      .select({
        id: customFinishes.id,
        name: customFinishes.name,
        shortName: customFinishes.shortName,
        description: customFinishes.description,
        colorHex: customFinishes.colorHex,
        metalness: customFinishes.metalness,
        roughness: customFinishes.roughness,
        clearcoat: customFinishes.clearcoat,
        clearcoatRoughness: customFinishes.clearcoatRoughness,
        anisotropy: customFinishes.anisotropy,
        iridescence: customFinishes.iridescence,
        iridescenceIOR: customFinishes.iridescenceIOR,
        envMapIntensity: customFinishes.envMapIntensity,
        priceDelta: customFinishes.priceDelta,
      })
      .from(customFinishes)
      .innerJoin(users, eq(customFinishes.userId, users.id))
      .where(eq(users.uid, uid))
      .orderBy(desc(customFinishes.updatedAt));

    return rows.map((row) => ({
      id: row.id as FinishId,
      name: row.name,
      shortName: row.shortName,
      description: row.description,
      swatchHex: row.colorHex,
      colorHex: row.colorHex,
      metalness: Number(row.metalness),
      roughness: Number(row.roughness),
      clearcoat: Number(row.clearcoat),
      clearcoatRoughness: Number(row.clearcoatRoughness),
      anisotropy: Number(row.anisotropy),
      iridescence: Number(row.iridescence),
      iridescenceIOR: Number(row.iridescenceIOR),
      envMapIntensity: Number(row.envMapIntensity),
      priceDelta: row.priceDelta,
      isCustom: true,
    }));
  } catch (error) {
    console.error('Failed to list custom finishes:', error);
    throw new Error('Failed to load custom finishes from database.', { cause: error });
  }
}

export async function upsertUserCustomFinish(
  userId: number,
  finish: FinishDefinition
): Promise<FinishDefinition> {
  try {
    const existing = await db
      .select({ id: customFinishes.id, userId: customFinishes.userId })
      .from(customFinishes)
      .where(eq(customFinishes.id, finish.id))
      .limit(1);

    if (existing.length > 0 && existing[0].userId !== userId) {
      throw new Error('You do not have permission to modify this finish.');
    }

    const now = new Date();
    const [row] = await db
      .insert(customFinishes)
      .values({
        id: finish.id,
        userId,
        name: finish.name,
        shortName: finish.shortName,
        description: finish.description,
        colorHex: finish.colorHex,
        metalness: finish.metalness,
        roughness: finish.roughness,
        clearcoat: finish.clearcoat,
        clearcoatRoughness: finish.clearcoatRoughness,
        anisotropy: finish.anisotropy,
        iridescence: finish.iridescence,
        iridescenceIOR: finish.iridescenceIOR,
        envMapIntensity: finish.envMapIntensity,
        priceDelta: Math.round(finish.priceDelta),
        createdAt: now,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: customFinishes.id,
        set: {
          name: finish.name,
          shortName: finish.shortName,
          description: finish.description,
          colorHex: finish.colorHex,
          metalness: finish.metalness,
          roughness: finish.roughness,
          clearcoat: finish.clearcoat,
          clearcoatRoughness: finish.clearcoatRoughness,
          anisotropy: finish.anisotropy,
          iridescence: finish.iridescence,
          iridescenceIOR: finish.iridescenceIOR,
          envMapIntensity: finish.envMapIntensity,
          priceDelta: Math.round(finish.priceDelta),
          updatedAt: now,
        },
      })
      .returning();

    return {
      id: row.id as FinishId,
      name: row.name,
      shortName: row.shortName,
      description: row.description,
      swatchHex: row.colorHex,
      colorHex: row.colorHex,
      metalness: Number(row.metalness),
      roughness: Number(row.roughness),
      clearcoat: Number(row.clearcoat),
      clearcoatRoughness: Number(row.clearcoatRoughness),
      anisotropy: Number(row.anisotropy),
      iridescence: Number(row.iridescence),
      iridescenceIOR: Number(row.iridescenceIOR),
      envMapIntensity: Number(row.envMapIntensity),
      priceDelta: row.priceDelta,
      isCustom: true,
    };
  } catch (error) {
    if (error instanceof Error && error.message.includes('permission')) {
      throw error;
    }
    console.error('Failed to upsert custom finish:', error);
    throw new Error('Failed to save custom finish to database.', { cause: error });
  }
}

export async function deleteUserCustomFinish(userId: number, finishId: string): Promise<boolean> {
  try {
    const deleted = await db
      .delete(customFinishes)
      .where(and(eq(customFinishes.id, finishId), eq(customFinishes.userId, userId)))
      .returning({ id: customFinishes.id });
    return deleted.length > 0;
  } catch (error) {
    console.error('Failed to delete custom finish:', error);
    throw new Error('Failed to delete custom finish from database.', { cause: error });
  }
}

// =========================================================================
// Shareable Build Links
// =========================================================================

export async function createSharedBuildRecord(input: {
  slug: string;
  userId: number | null;
  creatorName: string | null;
  title: string;
  notes?: string;
  platformId: PlatformId;
  globalFinish: FinishId;
  equipped: Record<SlotCategory, string | null>;
  slotFinishes: Partial<Record<SlotCategory, FinishId>>;
  customFinishDefs: FinishDefinition[];
  totalMsrp: number;
  totalWeightOz: number;
}) {
  try {
    const [row] = await db
      .insert(sharedBuilds)
      .values({
        slug: input.slug,
        userId: input.userId,
        creatorName: input.creatorName,
        title: input.title,
        notes: input.notes ?? null,
        platformId: input.platformId,
        globalFinish: input.globalFinish,
        equippedJson: input.equipped,
        slotFinishesJson: input.slotFinishes as Record<string, string>,
        customFinishDefsJson: input.customFinishDefs as unknown as Array<Record<string, unknown>>,
        totalMsrp: Math.round(input.totalMsrp),
        totalWeightOz: input.totalWeightOz,
      })
      .returning();

    return {
      slug: row.slug,
      creatorName: row.creatorName,
      title: row.title,
      notes: row.notes ?? undefined,
      platformId: row.platformId as PlatformId,
      globalFinish: row.globalFinish as FinishId,
      equipped: row.equippedJson as Record<SlotCategory, string | null>,
      slotFinishes: row.slotFinishesJson as Partial<Record<SlotCategory, FinishId>>,
      customFinishDefs: (row.customFinishDefsJson ?? []) as unknown as FinishDefinition[],
      totalMsrp: row.totalMsrp,
      totalWeightOz: Number(row.totalWeightOz),
      views: row.views,
      createdAt: row.createdAt.toISOString(),
    };
  } catch (error) {
    console.error('Failed to create shared build:', error);
    throw new Error('Failed to create shareable link.', { cause: error });
  }
}

export async function getSharedBuildBySlug(slug: string) {
  try {
    const rows = await db
      .select()
      .from(sharedBuilds)
      .where(eq(sharedBuilds.slug, slug))
      .limit(1);

    if (rows.length === 0) return null;

    await db
      .update(sharedBuilds)
      .set({ views: sql`${sharedBuilds.views} + 1` })
      .where(eq(sharedBuilds.slug, slug));

    const row = rows[0];
    return {
      slug: row.slug,
      creatorName: row.creatorName,
      title: row.title,
      notes: row.notes ?? undefined,
      platformId: row.platformId as PlatformId,
      globalFinish: row.globalFinish as FinishId,
      equipped: row.equippedJson as Record<SlotCategory, string | null>,
      slotFinishes: row.slotFinishesJson as Partial<Record<SlotCategory, FinishId>>,
      customFinishDefs: (row.customFinishDefsJson ?? []) as unknown as FinishDefinition[],
      totalMsrp: row.totalMsrp,
      totalWeightOz: Number(row.totalWeightOz),
      views: row.views + 1,
      createdAt: row.createdAt.toISOString(),
    };
  } catch (error) {
    console.error('Failed to fetch shared build:', error);
    throw new Error('Failed to load shared configuration.', { cause: error });
  }
}

// =========================================================================
// Quote & Bill of Materials (BOM) Requests
// =========================================================================

export async function createQuoteRequestRecord(input: {
  referenceCode: string;
  userId: number | null;
  customerName: string;
  customerEmail: string;
  companyName?: string;
  buildName: string;
  platformId: PlatformId;
  quantity: number;
  unitMsrp: number;
  estimatedTotal: number;
  bom: Array<{
    slot: string;
    sku: string;
    name: string;
    finishName: string;
    unitPrice: number;
    finishDelta: number;
    lineTotal: number;
  }>;
  notes?: string;
}) {
  try {
    const [row] = await db
      .insert(quoteRequests)
      .values({
        referenceCode: input.referenceCode,
        userId: input.userId,
        customerName: input.customerName,
        customerEmail: input.customerEmail,
        companyName: input.companyName ?? null,
        buildName: input.buildName,
        platformId: input.platformId,
        quantity: input.quantity,
        unitMsrp: Math.round(input.unitMsrp),
        estimatedTotal: Math.round(input.estimatedTotal),
        bomJson: input.bom,
        notes: input.notes ?? null,
        status: 'Submitted',
      })
      .returning();

    return {
      id: row.id,
      referenceCode: row.referenceCode,
      customerName: row.customerName,
      customerEmail: row.customerEmail,
      companyName: row.companyName,
      buildName: row.buildName,
      platformId: row.platformId,
      quantity: row.quantity,
      unitMsrp: row.unitMsrp,
      estimatedTotal: row.estimatedTotal,
      bom: row.bomJson,
      notes: row.notes,
      status: row.status,
      createdAt: row.createdAt.toISOString(),
    };
  } catch (error) {
    console.error('Failed to create quote request:', error);
    throw new Error('Failed to submit quote request to database.', { cause: error });
  }
}

export async function listUserQuoteRequests(uid: string) {
  try {
    const rows = await db
      .select({
        id: quoteRequests.id,
        referenceCode: quoteRequests.referenceCode,
        customerName: quoteRequests.customerName,
        companyName: quoteRequests.companyName,
        buildName: quoteRequests.buildName,
        platformId: quoteRequests.platformId,
        quantity: quoteRequests.quantity,
        unitMsrp: quoteRequests.unitMsrp,
        estimatedTotal: quoteRequests.estimatedTotal,
        bomJson: quoteRequests.bomJson,
        notes: quoteRequests.notes,
        status: quoteRequests.status,
        createdAt: quoteRequests.createdAt,
      })
      .from(quoteRequests)
      .innerJoin(users, eq(quoteRequests.userId, users.id))
      .where(eq(users.uid, uid))
      .orderBy(desc(quoteRequests.createdAt))
      .limit(20);

    return rows.map((row) => ({
      id: row.id,
      referenceCode: row.referenceCode,
      customerName: row.customerName,
      companyName: row.companyName,
      buildName: row.buildName,
      platformId: row.platformId,
      quantity: row.quantity,
      unitMsrp: row.unitMsrp,
      estimatedTotal: row.estimatedTotal,
      bom: row.bomJson,
      notes: row.notes,
      status: row.status,
      createdAt: row.createdAt.toISOString(),
    }));
  } catch (error) {
    console.error('Failed to list user quote requests:', error);
    throw new Error('Failed to load quote history from database.', { cause: error });
  }
}

// =========================================================================
// Personal Gun Vault Inventory (Owner-Scoped)
// =========================================================================

export async function listUserVaultFirearms(uid: string): Promise<VaultFirearm[]> {
  try {
    const rows = await db
      .select({
        id: vaultFirearms.id,
        nickname: vaultFirearms.nickname,
        manufacturer: vaultFirearms.manufacturer,
        modelName: vaultFirearms.modelName,
        caliber: vaultFirearms.caliber,
        serialNumber: vaultFirearms.serialNumber,
        storageLocation: vaultFirearms.storageLocation,
        status: vaultFirearms.status,
        condition: vaultFirearms.condition,
        roundCount: vaultFirearms.roundCount,
        purchasePrice: vaultFirearms.purchasePrice,
        acquiredDate: vaultFirearms.acquiredDate,
        lastCleanedAt: vaultFirearms.lastCleanedAt,
        notes: vaultFirearms.notes,
        isFavorite: vaultFirearms.isFavorite,
        thumbnailDataUrl: vaultFirearms.thumbnailDataUrl,
        reconstructedModelJson: vaultFirearms.reconstructedModelJson,
        platformId: vaultFirearms.platformId,
        globalFinish: vaultFirearms.globalFinish,
        equippedJson: vaultFirearms.equippedJson,
        slotFinishesJson: vaultFirearms.slotFinishesJson,
        createdAt: vaultFirearms.createdAt,
        updatedAt: vaultFirearms.updatedAt,
      })
      .from(vaultFirearms)
      .innerJoin(users, eq(vaultFirearms.userId, users.id))
      .where(eq(users.uid, uid))
      .orderBy(desc(vaultFirearms.isFavorite), desc(vaultFirearms.updatedAt));

    return rows.map((row) => ({
      id: row.id,
      nickname: row.nickname,
      manufacturer: row.manufacturer,
      modelName: row.modelName,
      caliber: row.caliber,
      serialNumber: row.serialNumber ?? undefined,
      storageLocation: row.storageLocation,
      status: row.status as VaultFirearmStatus,
      condition: row.condition as VaultFirearmCondition,
      roundCount: row.roundCount,
      purchasePrice: row.purchasePrice ?? undefined,
      acquiredDate: row.acquiredDate ?? undefined,
      lastCleanedAt: row.lastCleanedAt ?? undefined,
      notes: row.notes ?? undefined,
      isFavorite: row.isFavorite,
      thumbnailDataUrl: row.thumbnailDataUrl ?? null,
      reconstructedModel:
        (row.reconstructedModelJson as ActiveReconstructedModel | null) ?? null,
      platformId: row.platformId as PlatformId,
      globalFinish: row.globalFinish as FinishId,
      equipped: row.equippedJson as Record<SlotCategory, string | null>,
      slotFinishes: row.slotFinishesJson as Partial<Record<SlotCategory, FinishId>>,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    }));
  } catch (error) {
    console.error('Failed to list user vault firearms:', error);
    throw new Error('Failed to load Gun Vault inventory from database.', { cause: error });
  }
}

export async function upsertUserVaultFirearm(
  userId: number,
  item: VaultFirearm
): Promise<VaultFirearm> {
  try {
    const existing = await db
      .select({ id: vaultFirearms.id, userId: vaultFirearms.userId })
      .from(vaultFirearms)
      .where(eq(vaultFirearms.id, item.id))
      .limit(1);

    if (existing.length > 0 && existing[0].userId !== userId) {
      throw new Error('You do not have permission to modify this vault entry.');
    }

    const now = new Date();
    const [row] = await db
      .insert(vaultFirearms)
      .values({
        id: item.id,
        userId,
        nickname: item.nickname,
        manufacturer: item.manufacturer,
        modelName: item.modelName,
        caliber: item.caliber,
        serialNumber: item.serialNumber ?? null,
        storageLocation: item.storageLocation,
        status: item.status,
        condition: item.condition,
        roundCount: Math.max(0, Math.round(item.roundCount)),
        purchasePrice:
          item.purchasePrice !== undefined ? Math.max(0, Math.round(item.purchasePrice)) : null,
        acquiredDate: item.acquiredDate ?? null,
        lastCleanedAt: item.lastCleanedAt ?? null,
        notes: item.notes ?? null,
        isFavorite: Boolean(item.isFavorite),
        thumbnailDataUrl: item.thumbnailDataUrl ?? null,
        reconstructedModelJson:
          (item.reconstructedModel as unknown as Record<string, unknown> | null) ?? null,
        platformId: item.platformId,
        globalFinish: item.globalFinish,
        equippedJson: item.equipped,
        slotFinishesJson: item.slotFinishes as Record<string, string>,
        createdAt: now,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: vaultFirearms.id,
        set: {
          nickname: item.nickname,
          manufacturer: item.manufacturer,
          modelName: item.modelName,
          caliber: item.caliber,
          serialNumber: item.serialNumber ?? null,
          storageLocation: item.storageLocation,
          status: item.status,
          condition: item.condition,
          roundCount: Math.max(0, Math.round(item.roundCount)),
          purchasePrice:
            item.purchasePrice !== undefined ? Math.max(0, Math.round(item.purchasePrice)) : null,
          acquiredDate: item.acquiredDate ?? null,
          lastCleanedAt: item.lastCleanedAt ?? null,
          notes: item.notes ?? null,
          isFavorite: Boolean(item.isFavorite),
          thumbnailDataUrl: item.thumbnailDataUrl ?? null,
          reconstructedModelJson:
            (item.reconstructedModel as unknown as Record<string, unknown> | null) ?? null,
          platformId: item.platformId,
          globalFinish: item.globalFinish,
          equippedJson: item.equipped,
          slotFinishesJson: item.slotFinishes as Record<string, string>,
          updatedAt: now,
        },
      })
      .returning();

    return {
      id: row.id,
      nickname: row.nickname,
      manufacturer: row.manufacturer,
      modelName: row.modelName,
      caliber: row.caliber,
      serialNumber: row.serialNumber ?? undefined,
      storageLocation: row.storageLocation,
      status: row.status as VaultFirearmStatus,
      condition: row.condition as VaultFirearmCondition,
      roundCount: row.roundCount,
      purchasePrice: row.purchasePrice ?? undefined,
      acquiredDate: row.acquiredDate ?? undefined,
      lastCleanedAt: row.lastCleanedAt ?? undefined,
      notes: row.notes ?? undefined,
      isFavorite: row.isFavorite,
      thumbnailDataUrl: row.thumbnailDataUrl ?? null,
      reconstructedModel:
        (row.reconstructedModelJson as ActiveReconstructedModel | null) ?? null,
      platformId: row.platformId as PlatformId,
      globalFinish: row.globalFinish as FinishId,
      equipped: row.equippedJson as Record<SlotCategory, string | null>,
      slotFinishes: row.slotFinishesJson as Partial<Record<SlotCategory, FinishId>>,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  } catch (error) {
    if (error instanceof Error && error.message.includes('permission')) {
      throw error;
    }
    console.error('Failed to upsert vault firearm:', error);
    throw new Error('Failed to save firearm to Gun Vault.', { cause: error });
  }
}

export async function deleteUserVaultFirearm(
  userId: number,
  firearmId: string
): Promise<boolean> {
  try {
    const deleted = await db
      .delete(vaultFirearms)
      .where(and(eq(vaultFirearms.id, firearmId), eq(vaultFirearms.userId, userId)))
      .returning({ id: vaultFirearms.id });
    return deleted.length > 0;
  } catch (error) {
    console.error('Failed to delete vault firearm:', error);
    throw new Error('Failed to remove firearm from Gun Vault.', { cause: error });
  }
}

// =========================================================================
// Gun Vault Ammunition Inventory (Owner-Scoped)
// =========================================================================

export async function listUserVaultAmmo(uid: string): Promise<VaultAmmoLot[]> {
  try {
    const rows = await db
      .select({
        id: vaultAmmo.id,
        caliber: vaultAmmo.caliber,
        brand: vaultAmmo.brand,
        grain: vaultAmmo.grain,
        bulletType: vaultAmmo.bulletType,
        roundsOnHand: vaultAmmo.roundsOnHand,
        costPerBox: vaultAmmo.costPerBox,
        boxSize: vaultAmmo.boxSize,
        storageLocation: vaultAmmo.storageLocation,
        notes: vaultAmmo.notes,
        updatedAt: vaultAmmo.updatedAt,
      })
      .from(vaultAmmo)
      .innerJoin(users, eq(vaultAmmo.userId, users.id))
      .where(eq(users.uid, uid))
      .orderBy(desc(vaultAmmo.updatedAt));

    return rows.map((row) => ({
      id: row.id,
      caliber: row.caliber,
      brand: row.brand,
      grain: row.grain,
      bulletType: row.bulletType,
      roundsOnHand: row.roundsOnHand,
      costPerBox: Number(row.costPerBox),
      boxSize: row.boxSize,
      storageLocation: row.storageLocation,
      notes: row.notes ?? undefined,
      updatedAt: row.updatedAt.toISOString(),
    }));
  } catch (error) {
    console.error('Failed to list vault ammo:', error);
    throw new Error('Failed to load ammunition inventory from database.', { cause: error });
  }
}

export async function upsertUserVaultAmmo(
  userId: number,
  lot: VaultAmmoLot
): Promise<VaultAmmoLot> {
  try {
    const existing = await db
      .select({ id: vaultAmmo.id, userId: vaultAmmo.userId })
      .from(vaultAmmo)
      .where(eq(vaultAmmo.id, lot.id))
      .limit(1);

    if (existing.length > 0 && existing[0].userId !== userId) {
      throw new Error('You do not have permission to modify this ammo entry.');
    }

    const now = new Date();
    const [row] = await db
      .insert(vaultAmmo)
      .values({
        id: lot.id,
        userId,
        caliber: lot.caliber,
        brand: lot.brand,
        grain: Math.max(1, Math.round(lot.grain)),
        bulletType: lot.bulletType,
        roundsOnHand: Math.max(0, Math.round(lot.roundsOnHand)),
        costPerBox: Math.max(0, lot.costPerBox),
        boxSize: Math.max(1, Math.round(lot.boxSize)),
        storageLocation: lot.storageLocation,
        notes: lot.notes ?? null,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: vaultAmmo.id,
        set: {
          caliber: lot.caliber,
          brand: lot.brand,
          grain: Math.max(1, Math.round(lot.grain)),
          bulletType: lot.bulletType,
          roundsOnHand: Math.max(0, Math.round(lot.roundsOnHand)),
          costPerBox: Math.max(0, lot.costPerBox),
          boxSize: Math.max(1, Math.round(lot.boxSize)),
          storageLocation: lot.storageLocation,
          notes: lot.notes ?? null,
          updatedAt: now,
        },
      })
      .returning();

    return {
      id: row.id,
      caliber: row.caliber,
      brand: row.brand,
      grain: row.grain,
      bulletType: row.bulletType,
      roundsOnHand: row.roundsOnHand,
      costPerBox: Number(row.costPerBox),
      boxSize: row.boxSize,
      storageLocation: row.storageLocation,
      notes: row.notes ?? undefined,
      updatedAt: row.updatedAt.toISOString(),
    };
  } catch (error) {
    if (error instanceof Error && error.message.includes('permission')) {
      throw error;
    }
    console.error('Failed to upsert vault ammo:', error);
    throw new Error('Failed to save ammunition inventory.', { cause: error });
  }
}

export async function deleteUserVaultAmmo(userId: number, ammoId: string): Promise<boolean> {
  try {
    const deleted = await db
      .delete(vaultAmmo)
      .where(and(eq(vaultAmmo.id, ammoId), eq(vaultAmmo.userId, userId)))
      .returning({ id: vaultAmmo.id });
    return deleted.length > 0;
  } catch (error) {
    console.error('Failed to delete vault ammo:', error);
    throw new Error('Failed to remove ammunition lot.', { cause: error });
  }
}

// =========================================================================
// Gun Vault Maintenance & Spring/Battery Logbook (Owner-Scoped)
// =========================================================================

export async function listUserVaultMaintenance(uid: string): Promise<VaultMaintenanceLog[]> {
  try {
    const rows = await db
      .select({
        id: vaultMaintenanceLogs.id,
        firearmId: vaultMaintenanceLogs.firearmId,
        logType: vaultMaintenanceLogs.logType,
        loggedDate: vaultMaintenanceLogs.loggedDate,
        nextDueDate: vaultMaintenanceLogs.nextDueDate,
        roundCountAtLog: vaultMaintenanceLogs.roundCountAtLog,
        notes: vaultMaintenanceLogs.notes,
        createdAt: vaultMaintenanceLogs.createdAt,
      })
      .from(vaultMaintenanceLogs)
      .innerJoin(users, eq(vaultMaintenanceLogs.userId, users.id))
      .where(eq(users.uid, uid))
      .orderBy(desc(vaultMaintenanceLogs.createdAt));

    return rows.map((row) => ({
      id: row.id,
      firearmId: row.firearmId,
      logType: row.logType as VaultMaintenanceLogType,
      loggedDate: row.loggedDate,
      nextDueDate: row.nextDueDate ?? undefined,
      roundCountAtLog: row.roundCountAtLog,
      notes: row.notes ?? undefined,
      createdAt: row.createdAt.toISOString(),
    }));
  } catch (error) {
    console.error('Failed to list vault maintenance logs:', error);
    throw new Error('Failed to load maintenance logbook from database.', { cause: error });
  }
}

export async function upsertUserVaultMaintenance(
  userId: number,
  log: VaultMaintenanceLog
): Promise<VaultMaintenanceLog> {
  try {
    const existing = await db
      .select({ id: vaultMaintenanceLogs.id, userId: vaultMaintenanceLogs.userId })
      .from(vaultMaintenanceLogs)
      .where(eq(vaultMaintenanceLogs.id, log.id))
      .limit(1);

    if (existing.length > 0 && existing[0].userId !== userId) {
      throw new Error('You do not have permission to modify this maintenance log.');
    }

    const now = new Date();
    const [row] = await db
      .insert(vaultMaintenanceLogs)
      .values({
        id: log.id,
        userId,
        firearmId: log.firearmId,
        logType: log.logType,
        loggedDate: log.loggedDate,
        nextDueDate: log.nextDueDate ?? null,
        roundCountAtLog: Math.max(0, Math.round(log.roundCountAtLog)),
        notes: log.notes ?? null,
        createdAt: now,
      })
      .onConflictDoUpdate({
        target: vaultMaintenanceLogs.id,
        set: {
          firearmId: log.firearmId,
          logType: log.logType,
          loggedDate: log.loggedDate,
          nextDueDate: log.nextDueDate ?? null,
          roundCountAtLog: Math.max(0, Math.round(log.roundCountAtLog)),
          notes: log.notes ?? null,
        },
      })
      .returning();

    return {
      id: row.id,
      firearmId: row.firearmId,
      logType: row.logType as VaultMaintenanceLogType,
      loggedDate: row.loggedDate,
      nextDueDate: row.nextDueDate ?? undefined,
      roundCountAtLog: row.roundCountAtLog,
      notes: row.notes ?? undefined,
      createdAt: row.createdAt.toISOString(),
    };
  } catch (error) {
    if (error instanceof Error && error.message.includes('permission')) {
      throw error;
    }
    console.error('Failed to upsert maintenance log:', error);
    throw new Error('Failed to save maintenance record.', { cause: error });
  }
}

export async function deleteUserVaultMaintenance(
  userId: number,
  logId: string
): Promise<boolean> {
  try {
    const deleted = await db
      .delete(vaultMaintenanceLogs)
      .where(and(eq(vaultMaintenanceLogs.id, logId), eq(vaultMaintenanceLogs.userId, userId)))
      .returning({ id: vaultMaintenanceLogs.id });
    return deleted.length > 0;
  } catch (error) {
    console.error('Failed to delete maintenance log:', error);
    throw new Error('Failed to delete maintenance record.', { cause: error });
  }
}

export async function deleteAllUserData(userId: number): Promise<void> {
  try {
    await db.transaction(async (tx) => {
      await tx.delete(savedBuilds).where(eq(savedBuilds.userId, userId));
      await tx.delete(rangeSessions).where(eq(rangeSessions.userId, userId));
      await tx.delete(customComponents).where(eq(customComponents.userId, userId));
      await tx.delete(customFinishes).where(eq(customFinishes.userId, userId));
      await tx.delete(sharedBuilds).where(eq(sharedBuilds.userId, userId));
      await tx.delete(quoteRequests).where(eq(quoteRequests.userId, userId));
      await tx.delete(vaultFirearms).where(eq(vaultFirearms.userId, userId));
      await tx.delete(vaultAmmo).where(eq(vaultAmmo.userId, userId));
      await tx.delete(vaultMaintenanceLogs).where(eq(vaultMaintenanceLogs.userId, userId));
    });
  } catch (error) {
    console.error('Failed to delete all user data:', error);
    throw new Error('Failed to wipe cloud account data.', { cause: error });
  }
}

