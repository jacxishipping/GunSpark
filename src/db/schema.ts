import { relations } from 'drizzle-orm';
import {
  boolean,
  integer,
  jsonb,
  pgTable,
  real,
  serial,
  text,
  timestamp,
} from 'drizzle-orm/pg-core';

export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  uid: text('uid').notNull().unique(),
  email: text('email').notNull(),
  displayName: text('display_name'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const savedBuilds = pgTable('saved_builds', {
  id: text('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  schemaVersion: integer('schema_version').default(1).notNull(),
  name: text('name').notNull(),
  notes: text('notes'),
  platformId: text('platform_id').notNull(),
  globalFinish: text('global_finish').notNull(),
  equippedJson: jsonb('equipped_json').$type<Record<string, string | null>>().notNull(),
  slotFinishesJson: jsonb('slot_finishes_json').$type<Record<string, string>>().notNull(),
  presetOrigin: text('preset_origin'),
  totalMsrp: integer('total_msrp').default(0).notNull(),
  totalWeightOz: real('total_weight_oz').default(0).notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const rangeSessions = pgTable('range_sessions', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  platformId: text('platform_id').notNull(),
  layout: text('layout').notNull(),
  distanceM: integer('distance_m').notNull(),
  totalShots: integer('total_shots').notNull(),
  totalHits: integer('total_hits').notNull(),
  accuracyPct: integer('accuracy_pct').notNull(),
  totalScore: integer('total_score').notNull(),
  paperGroupMm: real('paper_group_mm'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const customComponents = pgTable('custom_components', {
  id: text('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  sku: text('sku').notNull(),
  name: text('name').notNull(),
  category: text('category').notNull(),
  compatiblePlatformsJson: jsonb('compatible_platforms_json').$type<string[]>().notNull(),
  description: text('description').notNull(),
  material: text('material').notNull(),
  defaultFinish: text('default_finish').notNull(),
  price: integer('price').notNull(),
  weightOz: real('weight_oz').notNull(),
  geometryVariant: text('geometry_variant').notNull(),
  modifiersJson: jsonb('modifiers_json')
    .$type<{ recoilControlDelta: number; virtualAccuracyDelta: number; ergonomicsNote: string }>()
    .notNull(),
  modelDataUrl: text('model_data_url'),
  modelFileName: text('model_file_name'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const customFinishes = pgTable('custom_finishes', {
  id: text('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  name: text('name').notNull(),
  shortName: text('short_name').notNull(),
  description: text('description').notNull(),
  colorHex: text('color_hex').notNull(),
  metalness: real('metalness').notNull(),
  roughness: real('roughness').notNull(),
  clearcoat: real('clearcoat').notNull(),
  clearcoatRoughness: real('clearcoat_roughness').notNull(),
  anisotropy: real('anisotropy').notNull(),
  iridescence: real('iridescence').notNull(),
  iridescenceIOR: real('iridescence_ior').notNull(),
  envMapIntensity: real('env_map_intensity').notNull(),
  priceDelta: integer('price_delta').default(25).notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const sharedBuilds = pgTable('shared_builds', {
  slug: text('slug').primaryKey(),
  userId: integer('user_id').references(() => users.id, { onDelete: 'set null' }),
  creatorName: text('creator_name'),
  title: text('title').notNull(),
  notes: text('notes'),
  platformId: text('platform_id').notNull(),
  globalFinish: text('global_finish').notNull(),
  equippedJson: jsonb('equipped_json').$type<Record<string, string | null>>().notNull(),
  slotFinishesJson: jsonb('slot_finishes_json').$type<Record<string, string>>().notNull(),
  customFinishDefsJson: jsonb('custom_finish_defs_json')
    .$type<Array<Record<string, unknown>>>()
    .default([])
    .notNull(),
  totalMsrp: integer('total_msrp').default(0).notNull(),
  totalWeightOz: real('total_weight_oz').default(0).notNull(),
  views: integer('views').default(0).notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const quoteRequests = pgTable('quote_requests', {
  id: serial('id').primaryKey(),
  referenceCode: text('reference_code').notNull().unique(),
  userId: integer('user_id').references(() => users.id, { onDelete: 'set null' }),
  customerName: text('customer_name').notNull(),
  customerEmail: text('customer_email').notNull(),
  companyName: text('company_name'),
  buildName: text('build_name').notNull(),
  platformId: text('platform_id').notNull(),
  quantity: integer('quantity').default(1).notNull(),
  unitMsrp: integer('unit_msrp').notNull(),
  estimatedTotal: integer('estimated_total').notNull(),
  bomJson: jsonb('bom_json')
    .$type<
      Array<{
        slot: string;
        sku: string;
        name: string;
        finishName: string;
        unitPrice: number;
        finishDelta: number;
        lineTotal: number;
      }>
    >()
    .notNull(),
  notes: text('notes'),
  status: text('status').default('Submitted').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const vaultFirearms = pgTable('vault_firearms', {
  id: text('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  nickname: text('nickname').notNull(),
  manufacturer: text('manufacturer').notNull(),
  modelName: text('model_name').notNull(),
  caliber: text('caliber').notNull(),
  serialNumber: text('serial_number'),
  storageLocation: text('storage_location').notNull(),
  status: text('status').default('stored').notNull(),
  condition: text('condition').default('Excellent').notNull(),
  roundCount: integer('round_count').default(0).notNull(),
  purchasePrice: integer('purchase_price'),
  acquiredDate: text('acquired_date'),
  lastCleanedAt: text('last_cleaned_at'),
  notes: text('notes'),
  isFavorite: boolean('is_favorite').default(false).notNull(),
  thumbnailDataUrl: text('thumbnail_data_url'),
  reconstructedModelJson: jsonb('reconstructed_model_json').$type<Record<string, unknown> | null>(),
  platformId: text('platform_id').notNull(),
  globalFinish: text('global_finish').notNull(),
  equippedJson: jsonb('equipped_json').$type<Record<string, string | null>>().notNull(),
  slotFinishesJson: jsonb('slot_finishes_json').$type<Record<string, string>>().notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const vaultAmmo = pgTable('vault_ammo', {
  id: text('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  caliber: text('caliber').notNull(),
  brand: text('brand').notNull(),
  grain: integer('grain').default(115).notNull(),
  bulletType: text('bullet_type').default('FMJ').notNull(),
  roundsOnHand: integer('rounds_on_hand').default(0).notNull(),
  costPerBox: real('cost_per_box').default(15).notNull(),
  boxSize: integer('box_size').default(50).notNull(),
  storageLocation: text('storage_location').default('Ammo Can A').notNull(),
  notes: text('notes'),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const vaultMaintenanceLogs = pgTable('vault_maintenance_logs', {
  id: text('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  firearmId: text('firearm_id').notNull(),
  logType: text('log_type').notNull(),
  loggedDate: text('logged_date').notNull(),
  nextDueDate: text('next_due_date'),
  roundCountAtLog: integer('round_count_at_log').default(0).notNull(),
  notes: text('notes'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const usersRelations = relations(users, ({ many }) => ({
  savedBuilds: many(savedBuilds),
  rangeSessions: many(rangeSessions),
  customComponents: many(customComponents),
  customFinishes: many(customFinishes),
  sharedBuilds: many(sharedBuilds),
  quoteRequests: many(quoteRequests),
  vaultFirearms: many(vaultFirearms),
  vaultAmmo: many(vaultAmmo),
  vaultMaintenanceLogs: many(vaultMaintenanceLogs),
}));

export const savedBuildsRelations = relations(savedBuilds, ({ one }) => ({
  owner: one(users, {
    fields: [savedBuilds.userId],
    references: [users.id],
  }),
}));

export const rangeSessionsRelations = relations(rangeSessions, ({ one }) => ({
  owner: one(users, {
    fields: [rangeSessions.userId],
    references: [users.id],
  }),
}));

export const customComponentsRelations = relations(customComponents, ({ one }) => ({
  owner: one(users, {
    fields: [customComponents.userId],
    references: [users.id],
  }),
}));

export const customFinishesRelations = relations(customFinishes, ({ one }) => ({
  owner: one(users, {
    fields: [customFinishes.userId],
    references: [users.id],
  }),
}));

export const sharedBuildsRelations = relations(sharedBuilds, ({ one }) => ({
  owner: one(users, {
    fields: [sharedBuilds.userId],
    references: [users.id],
  }),
}));

export const quoteRequestsRelations = relations(quoteRequests, ({ one }) => ({
  owner: one(users, {
    fields: [quoteRequests.userId],
    references: [users.id],
  }),
}));

export const vaultFirearmsRelations = relations(vaultFirearms, ({ one }) => ({
  owner: one(users, {
    fields: [vaultFirearms.userId],
    references: [users.id],
  }),
}));

export const vaultAmmoRelations = relations(vaultAmmo, ({ one }) => ({
  owner: one(users, {
    fields: [vaultAmmo.userId],
    references: [users.id],
  }),
}));

export const vaultMaintenanceLogsRelations = relations(vaultMaintenanceLogs, ({ one }) => ({
  owner: one(users, {
    fields: [vaultMaintenanceLogs.userId],
    references: [users.id],
  }),
}));
