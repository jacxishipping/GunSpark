import { relations } from 'drizzle-orm';
import {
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

export const usersRelations = relations(users, ({ many }) => ({
  savedBuilds: many(savedBuilds),
  rangeSessions: many(rangeSessions),
  customComponents: many(customComponents),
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
