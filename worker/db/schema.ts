import {
  type AnySQLiteColumn,
  check,
  index,
  integer,
  real,
  sqliteTable,
  text,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";
import { sql } from "drizzle-orm";

const timestamps = {
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull(),
  deletedAt: integer("deleted_at", { mode: "timestamp_ms" }),
};

const actors = {
  createdBy: text("created_by").references(() => users.id_user, {
    onDelete: "set null",
  }),
  updatedBy: text("updated_by").references(() => users.id_user, {
    onDelete: "set null",
  }),
  deletedBy: text("deleted_by").references(() => users.id_user, {
    onDelete: "set null",
  }),
};

// id naming convention
// primary key -> id_table singular | table = users, primary key should be id_user
// foreign key -> table singular_id | table = users, foreign key in other table should be user_id
export const users = sqliteTable("users", {
  id_user: text("id_user").primaryKey(),
  googleSub: text("google_sub").notNull().unique(), // klaim `sub` id_token Google
  email: text("email").notNull().unique(),
  name: text("name"),
  ...timestamps,
  createdBy: text("created_by").references(
    (): AnySQLiteColumn => users.id_user,
    {
      onDelete: "set null",
    },
  ),
  updatedBy: text("updated_by").references(
    (): AnySQLiteColumn => users.id_user,
    {
      onDelete: "set null",
    },
  ),
  deletedBy: text("deleted_by").references(
    (): AnySQLiteColumn => users.id_user,
    {
      onDelete: "set null",
    },
  ),
});

export const sessions = sqliteTable(
  "sessions",
  {
    id_session: text("id_session").primaryKey(),
    user_id: text("user_id")
      .notNull()
      .references(() => users.id_user, { onDelete: "cascade" }),
    tokenHash: text("token_hash").notNull().unique(), // SHA-256 hex dari token cookie
    expiresAt: integer("expires_at", { mode: "timestamp_ms" }).notNull(),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
  },
  (t) => [index("sessions_user_id_idx").on(t.user_id)],
);

export const grinders = sqliteTable(
  "grinders",
  {
    id_grinder: text("id_grinder").primaryKey(),
    user_id: text("user_id")
      .notNull()
      .references(() => users.id_user, { onDelete: "cascade" }),
    name: text("name").notNull(),
    burrType: text("burr_type", { enum: ["conical", "flat"] }),
    settingUnit: text("setting_unit", {
      enum: ["click", "rotation", "dial", "micron"],
    }).default("click"),
    isPrimary: integer("is_primary", { mode: "boolean" }).default(false),
    ...timestamps,
    ...actors,
  },
  (t) => [
    index("grinders_user_id_idx").on(t.user_id),
    check("grinders_burr_type_check", sql`${t.burrType} in ('conical','flat')`),
    check(
      "grinders_setting_unit_check",
      sql`${t.settingUnit} in ('click','rotation','dial','micron')`,
    ),
  ],
);

export const beans = sqliteTable(
  "beans",
  {
    id_bean: text("id_bean").primaryKey(),
    user_id: text("user_id")
      .notNull()
      .references(() => users.id_user, { onDelete: "cascade" }),
    name: text("name").notNull(),
    roastery: text("roastery"),
    origin: text("origin"),
    process: text("process"),
    tastingNotes: text("tasting_notes"),
    roastDate: text("roast_date"), // YYYY-MM-DD
    initialWeightG: real("initial_weight_g").notNull(),
    remainingWeightG: real("remaining_weight_g").notNull(),
    status: text("status", { enum: ["active", "rested", "finished"] }).default(
      "active",
    ),
    ...timestamps,
    ...actors,
  },
  (t) => [
    index("beans_user_id_idx").on(t.user_id),
    check(
      "beans_weights_non_negative",
      sql`${t.initialWeightG} >= 0 and ${t.remainingWeightG} >= 0`,
    ),
  ],
);

// Media files — polymorphic: satu tabel untuk semua media (foto kemasan, avatar, brew card, ...).
// Tabel pemilik TIDAK punya kolom media (image_key/avatar_url); relasi lewat entity_type + entity_id.
// entity_type: 'bean' | 'user' | 'brew_log' | ... (nilai baru cukup di kode, tanpa migrasi)
// kind: 'package_photo' | 'avatar' | 'brew_card' | ... (bebas, disepakati service)
export const files = sqliteTable(
  "files",
  {
    id_file: text("id_file").primaryKey(),
    entityType: text("entity_type").notNull(),
    entityId: text("entity_id").notNull(),
    kind: text("kind").notNull(),
    objectKey: text("object_key").notNull().unique(), // R2 object key
    mimeType: text("mime_type").notNull(),
    sizeBytes: integer("size_bytes").notNull(),
    width: integer("width"),
    height: integer("height"),
    sortOrder: integer("sort_order").default(0).notNull(),
    ...timestamps,
    ...actors,
  },
  (t) => [
    index("files_entity_idx").on(t.entityType, t.entityId),
    index("files_entity_kind_idx").on(t.entityType, t.entityId, t.kind),
    check("files_size_non_negative", sql`${t.sizeBytes} >= 0`),
  ],
);

export const recipes = sqliteTable(
  "recipes",
  {
    id_recipe: text("id_recipe").primaryKey(),
    user_id: text("user_id")
      .notNull()
      .references(() => users.id_user, { onDelete: "cascade" }),
    grinder_id: text("grinder_id").references(() => grinders.id_grinder, {
      onDelete: "set null",
    }),
    title: text("title").notNull(),
    brewMode: text("brew_mode", { enum: ["hot", "ice"] }).notNull(),
    doseG: real("dose_g").notNull(),
    waterG: real("water_g").notNull(),
    iceG: real("ice_g").default(0),
    waterTempC: integer("water_temp_c"),
    grindLabel: text("grind_label"),
    grindSetting: text("grind_setting"),
    dripper: text("dripper").default("Hario V60"),
    ...timestamps,
    ...actors,
  },
  (t) => [
    index("recipes_user_id_idx").on(t.user_id),
    check("recipes_brew_mode_check", sql`${t.brewMode} in ('hot','ice')`),
  ],
);

export const recipeSteps = sqliteTable(
  "recipe_steps",
  {
    id_recipe_step: text("id_recipe_step").primaryKey(),
    recipe_id: text("recipe_id")
      .notNull()
      .references(() => recipes.id_recipe, { onDelete: "cascade" }),
    stepOrder: integer("step_order").notNull(),
    label: text("label").notNull(),
    startSec: integer("start_sec").notNull(),
    endSec: integer("end_sec").notNull(),
    targetWaterG: real("target_water_g").notNull(),
    note: text("note"),
  },
  (t) => [
    index("recipe_steps_recipe_id_idx").on(t.recipe_id),
    uniqueIndex("recipe_steps_recipe_order_uq").on(t.recipe_id, t.stepOrder),
  ],
);

export const brewLogs = sqliteTable(
  "brew_logs",
  {
    id_brew_log: text("id_brew_log").primaryKey(),
    user_id: text("user_id")
      .notNull()
      .references(() => users.id_user, { onDelete: "cascade" }),
    recipe_id: text("recipe_id").references(() => recipes.id_recipe, {
      onDelete: "set null",
    }),
    bean_id: text("bean_id").references(() => beans.id_bean, {
      onDelete: "set null",
    }),
    grinder_id: text("grinder_id").references(() => grinders.id_grinder, {
      onDelete: "set null",
    }),
    doseG: real("dose_g").notNull(),
    waterG: real("water_g").notNull(),
    iceG: real("ice_g").default(0),
    grindSetting: text("grind_setting"),
    actualTimeSec: integer("actual_time_sec"),
    rating: real("rating"),
    tasteBalance: integer("taste_balance"), // -2 (asam) s/d +2 (pahit)
    notes: text("notes"),
    brewedAt: integer("brewed_at", { mode: "timestamp_ms" }).notNull(),
    ...timestamps,
    ...actors,
  },
  (t) => [
    index("brew_logs_user_id_idx").on(t.user_id),
    index("brew_logs_brewed_at_idx").on(t.brewedAt),
    check(
      "brew_logs_rating_check",
      sql`${t.rating} is null or (${t.rating} >= 1 and ${t.rating} <= 5)`,
    ),
    check(
      "brew_logs_taste_check",
      sql`${t.tasteBalance} is null or (${t.tasteBalance} >= -2 and ${t.tasteBalance} <= 2)`,
    ),
  ],
);

export const auditLogs = sqliteTable(
  "audit_logs",
  {
    id_audit_log: text("id_audit_log").primaryKey(),
    user_id: text("user_id").references(() => users.id_user, {
      onDelete: "set null",
    }), // actor; nullable utk anonim/after purge
    action: text("action").notNull(), // mis. recipe.update, bean.delete, auth.login
    entityType: text("entity_type").notNull(), // recipe | bean | grinder | brew_log | user | session | file
    entityId: text("entity_id"),
    before: text("before", { mode: "json" }).$type<Record<string, unknown>>(),
    after: text("after", { mode: "json" }).$type<Record<string, unknown>>(),
    metadata: text("metadata", { mode: "json" }).$type<Record<string, unknown>>(),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
  },
  (t) => [
    index("audit_logs_user_created_idx").on(t.user_id, t.createdAt),
    index("audit_logs_entity_idx").on(t.entityType, t.entityId),
  ],
);
