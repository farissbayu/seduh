# 02 — Database Schema (D1 + Drizzle)

Tujuan step ini: database D1 terhubung ke Worker lewat Drizzle, schema awal ada di kode, dan alur
**ubah schema → generate migrasi → apply lokal** jalan. Belum ada CRUD/API/UI.

Referensi: [`00-overview.md`](00-overview.md), [`01b-guideline-architecture.md`](01b-guideline-architecture.md),
[`docs/prd.md`](../prd.md) §5, [`docs/decisions.md`](../decisions.md).

> **Schema di dokumen ini cuma titik awal.** Schema final bebas berubah sesuai pemikiranmu —
> yang penting alur kerjanya benar. Selama migrasi belum di-apply ke remote, schema boleh
> dirombak bebas.

## Stack yang dipakai

- `drizzle-orm` (query + tipe) — sudah terpasang
- `drizzle-kit` (generate SQL migrasi dari schema) — sudah terpasang
- **Wrangler D1** (apply migrasi + eksekusi SQL) — bukan `drizzle-kit migrate`
- `shared/ulid.ts` — generator ULID server-side (dibuat di step ini)

Pembagian tugas:

| Tool | Tugas |
| :--- | :--- |
| `drizzle-kit generate` | bandingkan `worker/db/schema.ts` dengan migrasi sebelumnya → tulis file `.sql` baru ke `migrations/` |
| `wrangler d1 migrations apply` | apply file `.sql` yang belum jalan ke D1 lokal / remote (dicatat di tabel `d1_migrations`) |
| `drizzle(env.DB)` | koneksi saat runtime Worker untuk query |

`drizzle-kit migrate` / `push` tidak dipakai: keduanya butuh kredensial `d1-http` remote.
Jalur resmi Cloudflare untuk D1 adalah file SQL di folder `migrations/` + wrangler.

## Keputusan desain data: soft delete + audit trail

Meskipun ini project kecil, dua hal ini murah dipasang sekarang dan mahal ditambal belakangan:
data user tidak hilang karena salah tap, dan jejak perubahan bisa ditelusuri.

### Safe delete — apa yang di-soft delete dan apa yang di-hard delete

| Tabel | Strategi | Alasan |
| :--- | :--- | :--- |
| `users` | **soft delete** (`deleted_at`) | Akun dihapus → data tetap ada untuk pemulihan; login ulang Google dengan `google_sub` yang sama me-revive akun (`deleted_at = NULL`). |
| `sessions` | **hard delete** | Token sesi bersifat sementara; logout/expired memang harus dibuang. Soft delete justru menyimpan jejak token. |
| `grinders` | **soft delete** | Masih direferensikan resep & log lama; nama grinder tetap bisa ditampilkan dari histori. |
| `beans` | **soft delete** | Stok/riwayat restock; biji habis ≠ dihapus. Jangan tampil di `GET /api/beans`. |
| `recipes` | **soft delete** | Resep hasil dial-in berharga; referensi dari `brew_logs` tetap valid. |
| `recipe_steps` | **tanpa `deleted_at`** | Milik resep; saat resep di-soft delete, step ikut tersembunyi lewat parent. Saat edit resep, step diganti (`delete` + `insert` dalam `batch`) — bukan data independen. |
| `brew_logs` | **soft delete** | Catatan historis seduhan; jangan pernah hilang karena salah tap. |
| `files` | **soft delete** | Metadata media (foto kemasan, avatar, brew card) — object R2 tidak dihapus otomatis; bersihkan object bila baris di-purge. |
| `audit_logs` | **append-only** | Tidak boleh di-update/delete oleh aplikasi; retensi diatur manual (mis. hapus > 12 bulan). |

### Media — polymorphic `files`

Tabel pemilik **tidak** punya kolom media (tidak ada `image_key` di `beans`, tidak ada `avatar_url` di `users`).
Satu tabel `files` melayani semua media:

| Kolom | Isi |
| :--- | :--- |
| `id_file` | ULID |
| `entity_type` | pemilik: `bean`, `user`, `brew_log`, ... (nilai baru cukup di kode, tanpa migrasi) |
| `entity_id` | id pemilik (`id_bean`, `id_user`, ...) |
| `kind` | jenis media: `package_photo`, `avatar`, `brew_card`, ... |
| `object_key` | key object di R2 (unik) |
| `mime_type`, `size_bytes`, `width`, `height` | metadata file |
| `sort_order` | urutan bila satu entity punya banyak media |
| timestamps + actors | sama dengan tabel domain lain (soft delete, `created_by`/`updated_by`/`deleted_by`) |

Aturan:
- Query media: `WHERE entity_type = ? AND entity_id = ? AND kind = ? AND deleted_at IS NULL ORDER BY sort_order`.
- Validasi `entity_type`/`kind` di service (allowlist), karena SQLite tidak bisa FK polimorfik.
- R2 object tidak ikut terhapus saat soft delete baris `files`; purge media = hapus object R2 lalu baris `files`.
- Satu media utama per entity (mis. `bean` + `package_photo`) dijaga di service (transaksi `batch`), bukan unique index.
- Future-proof: menambah entity baru (mis. brew card) tidak perlu `ALTER TABLE` tabel manapun.

Aturan implementasi soft delete:

1. Tabel yang di-soft delete punya `deleted_at INTEGER` (timestamp_ms, nullable) + `updated_at`.
   Tabel domain (yang punya `timestamps`) juga punya **`actionBy`**: `created_by`, `updated_by`, `deleted_by`
   — `TEXT` nullable, FK ke `users.id_user` `ON DELETE SET NULL` (jejak tetap ada walau user di-purge).
   - `created_by`: diisi saat insert (untuk `users` = `id` dirinya sendiri).
   - `updated_by`: diisi setiap update/soft delete/restore.
   - `deleted_by`: diisi saat soft delete (`deleted_at`), di-`NULL`-kan saat restore.
   - `user_id` tetap pemilik data (scope/otorisasi); `*_by` adalah aktor yang melakukan aksi (di MVP nilainya sama, dipisah agar siap multi-aktor/admin).
   - Tabel tanpa `timestamps` (`sessions`, `recipe_steps`, `audit_logs`) tidak memakai kolom ini; `audit_logs.user_id` adalah aktornya.
2. **Semua query baca wajib `isNull(tabel.deletedAt)`** — termasuk join/list/aggregate dan
   pengecekan unik aplikasi. Detail: `brew_logs` yang mereferensikan resep soft-deleted tetap
   ditampilkan; hanya baris yang `deleted_at`-nya terisi yang disembunyikan.
3. DELETE endpoint = `UPDATE recipes SET deleted_at = now, deleted_by = ?, updated_by = ?, updated_at = now WHERE id_recipe = ? AND user_id = ? AND deleted_at IS NULL`.
   Tidak ketemu (sudah dihapus / bukan milik user) → 404.
4. Operasi atomik stok: tambahkan `AND deleted_at IS NULL` pada `UPDATE beans ... WHERE id_bean = ?`
   (biji soft-deleted tidak boleh dikurangi stoknya).
5. FK `ON DELETE` dipilih untuk skenario *purge* (hard delete setelah retensi):
   - `recipe_steps.recipe_id` → `cascade`
   - `brew_logs.recipe_id` / `bean_id` / `grinder_id` → `set null` (log tetap ada, snapshot kolomnya sudah cukup)
   - `sessions.user_id` → `cascade`, `audit_logs.user_id` → `set null`
   - kolom `user_id` milik data domain (`grinders`, `beans`, `recipes`, `brew_logs`) → `cascade`
     (purge akun menghapus datanya)
   - kolom aktor `created_by` / `updated_by` / `deleted_by` → `set null` (jejak baris tetap ada;
     `users.created_by` self-FK juga `set null`)
6. Unique constraint dengan soft delete: `users.google_sub`/`email` tetap `unique` penuh (revive
   saat login ulang). Kalau suatu saat nama harus bisa dipakai ulang setelah dihapus, pakai
   **partial unique index**:
   `uniqueIndex('x').on(t.user_id, t.name).where(sql\`${t.deletedAt} is null\`)`.
7. **Retensi/purge** bukan bagian MVP: soft-deleted rows dibiarkan. Bila nanti perlu, script
   manual/scheduled menghapus baris `deleted_at < now - 30 hari` lalu `VACUUM`/`PRAGMA optimize`
   — jangan dijalankan dari request path.

### Audit trail (`audit_logs`)

Kebutuhan: tahu **siapa** melakukan **apa** ke **entitas mana**, **kapan**, dan **nilai sebelum/sesudah**.
Ini bukan pengganti domain history (`brew_logs` adalah data produk; `audit_logs` adalah jejak teknis).

Kolom:

- `id_audit_log` ULID, `user_id` (actor, nullable FK `users.id_user` `onDelete: set null` — audit tetap ada setelah purge user)
- `action` — string terstruktur `entity.verb`, mis. `auth.login`, `auth.logout`, `user.update`,
  `user.delete`, `recipe.create`, `recipe.update`, `recipe.delete`, `recipe.duplicate`,
  `grinder.*`, `bean.*`, `brew_log.*`
- `entity_type` (`recipe`, `bean`, `grinder`, `brew_log`, `user`, `session`), `entity_id` (nullable
  untuk event auth)
- `before` / `after` — JSON snapshot field domain (atau `null` untuk create/delete)
- `metadata` — JSON kecil: mis. `{ "provider": "google" }`, `{ "source": "api" }`
- `created_at`

Aturan:

1. **Tulis di batch yang sama dengan mutasi** — D1 tidak punya transaksi interaktif, jadi
   `db.batch([update/insert domain, insert auditLogs])` menjamin keduanya komit atau gagal bersama.
   Helper di `worker/features/audit/service.ts`:
   `auditInsert(db, { userId, action, entityType, entityId, before, after, metadata })`
   mengembalikan query `insert` yang tinggal dimasukkan ke `batch`.
2. **Jangan simpan rahasia**: token sesi/`token_hash`, `id_token` Google, secret, cookie tidak
   boleh masuk `before`/`after`/`metadata`. Redact/hapus field sensitif sebelum snapshot.
3. `before` diambil dari row **sebelum** update (query dulu di service), `after` dari payload
   yang akan ditulis / hasil `RETURNING`.
4. Untuk `DELETE` (soft): `before` = snapshot row, `after` = `null`, action = `*.delete`;
   untuk soft delete juga catat `deleted_at` di `before`/`after` sepakat.
5. Tidak ada endpoint read/update/delete untuk `audit_logs` di MVP (tabel tetap ada, query manual
   via wrangler bila perlu investigasi). Bila nanti ada halaman audit, tambahkan endpoint read-only.
6. Append-only juga berarti tidak ada FK cascade dari `users` yang menghapus baris audit —
   `onDelete: set null` menjaga jejak.

## Langkah

### 1. Buat database D1 & binding di `wrangler.jsonc`

Buat database di Cloudflare (sekaligus dapat `database_id`) — atau isi placeholder dulu bila
belum mau login ke Cloudflare; dev lokal memakai SQLite miniflare dan tidak butuh `database_id` asli:

```bash
bunx wrangler d1 create seduh-db
```

Tambahkan hasilnya ke [`wrangler.jsonc`](../../wrangler.jsonc):

```jsonc
{
  // ... konfigurasi yang sudah ada ...
  "d1_databases": [
    {
      "binding": "DB",                       // jadi env.DB di Worker
      "database_name": "seduh-db",
      "database_id": "<id-dari-output-wrangler-atau-placeholder>",
      "migrations_dir": "migrations"
    }
  ]
}
```

Catatan:
- Nama binding (`DB`) ikut menentukan tipe yang digenerate `wrangler types`.
- Folder `migrations/` di root repo sudah ada dan kosong — dipakai bersama oleh drizzle-kit dan wrangler.

### 2. Tipe binding Worker (`wrangler types`)

Saat ini `worker/tsconfig.json` ber-`types: []`, jadi `D1Database` belum dikenal TypeScript.
Generate tipe dari `wrangler.jsonc`:

```bash
bunx wrangler types
```

Ini membuat `worker-configuration.d.ts` (berisi `interface Env { DB: D1Database }`) di root.
Lalu di `worker/tsconfig.json` tambahkan file itu ke `include` (dan `types: []` tetap boleh):

```jsonc
"include": ["./**/*.ts", "../shared/**/*.ts", "../worker-configuration.d.ts"]
```

Env yang akan dipakai auth di step 03 (tambahkan ke `worker-configuration.d.ts` hasil
`wrangler types` lewat `vars` di `wrangler.jsonc`, dan `.dev.vars` untuk lokal):

- `GOOGLE_CLIENT_ID` — OAuth Client ID Web (bukan rahasia)
- `SESSION_TTL_DAYS` — mis. `30` (opsional, default 30)
- `APP_URL` — origin aplikasi (`http://localhost:5274` saat dev)

`.dev.vars` masuk `.gitignore`.

> Alternatif tanpa `wrangler types`: `bun add -d @cloudflare/workers-types` lalu
> `"types": ["@cloudflare/workers-types"]` di `worker/tsconfig.json`. `wrangler types` lebih
> disarankan karena binding di `wrangler.jsonc` jadi satu-satunya sumber.

`worker/env.ts`:

```ts
import type { Env as CfEnv } from '../worker-configuration'

export type AppEnv = {
  Bindings: CfEnv // { DB: D1Database; ... }
  Variables: { userId: string } // diisi middleware di step 03
}
```

### 3. Konfigurasi Drizzle Kit

`worker/drizzle.config.ts` (sudah ada). Karena config ada di `worker/` sementara path
`schema`/`out`-nya relatif terhadap root, drizzle-kit harus dipanggil dari root dengan `--config`:

```json
"db:generate": "drizzle-kit generate --config=worker/drizzle.config.ts"
```

Isi config:

```ts
import { defineConfig } from 'drizzle-kit'

export default defineConfig({
  dialect: 'sqlite',
  schema: './worker/db/schema.ts',
  out: './migrations',
})
```

Tidak perlu `dbCredentials` / `driver` — drizzle-kit hanya membaca schema dan menulis file SQL;
apply-nya dilakukan wrangler. Jangan set `driver: 'd1-http'` kecuali nanti mau pakai
`drizzle-kit push/studio` langsung ke remote (butuh `CLOUDFLARE_ACCOUNT_ID` + `CLOUDFLARE_D1_TOKEN`).

Script di `package.json`:

```json
{
  "scripts": {
    "db:generate": "drizzle-kit generate",
    "db:migrate:local": "wrangler d1 migrations apply seduh-db --local",
    "db:migrate:remote": "wrangler d1 migrations apply seduh-db --remote",
    "db:sql:local": "wrangler d1 execute seduh-db --local --command",
    "test": "bun test"
  }
}
```

(Remote apply baru dijalankan di step 10; script disiapkan dari awal.)

### 4. Tulis schema di `worker/db/schema.ts`

Konvensi (lihat [`01b-guideline-architecture.md`](01b-guideline-architecture.md)):

- **Penamaan ID (konvensi di `worker/db/schema.ts`)**:
  - Primary key → `id_<table singular>`: `users.id_user`, `sessions.id_session`,
    `grinders.id_grinder`, `beans.id_bean`, `recipes.id_recipe`,
    `recipe_steps.id_recipe_step`, `brew_logs.id_brew_log`, `audit_logs.id_audit_log`.
  - Foreign key → `<table singular>_id`: `user_id`, `grinder_id`, `recipe_id`, `bean_id`.
  - Di property TS, kolom FK mengikuti nama kolomnya (`user_id`, `recipe_id`, dst.) agar konsisten
    dengan SQL; kolom non-ID yang multi-kata memakai camelCase (`tokenHash`, `roastDate`).
  - Tipe: `text('id_user').primaryKey()` berisi **ULID** yang dibuat di service dengan
    `shared/ulid.ts` — bukan `sql` default, bukan autoincrement. Jangan pakai ULID library (decisions §2).
  - Pengecualian: `sessions.token_hash` = hash SHA-256 dari token acak 32 byte, bukan ULID.
- **Timestamp**: `integer('created_at', { mode: 'timestamp_ms' }).notNull()` → otomatis jadi `Date`
  di TypeScript, tersimpan sebagai unix ms (cocok dengan PRD `INTEGER`).
- **Mutable columns**: tiap tabel domain punya `created_at`, `updated_at` (`mode: 'timestamp_ms'`),
  dan (kecuali sesi/steps/audit) `deleted_at` nullable. Set `updatedAt` eksplisit di service
  (`updatedAt: new Date()`), atau Drizzle `$onUpdate(() => new Date())` — ingat `$onUpdate` hanya
  jalan lewat Drizzle, bukan SQL mentah.
- **Actor columns (actionBy)**: `created_by`, `updated_by`, `deleted_by` nullable `TEXT` FK
  `users.id_user` `onDelete: 'set null'`; diisi dari `userId` session oleh service. Untuk tabel `users`
  (self-FK) pakai `(): AnySQLiteColumn => users.id_user` agar referensi diri valid di Drizzle.
- **Enum**: `text('brew_mode', { enum: ['hot', 'ice'] }).notNull()` untuk tipe TS; tambahkan
  `check()` di argumen ketiga tabel untuk constraint DB.
- **FK**: `.references(() => users.id_user, { onDelete: 'cascade' })`; D1 menegakkan FK.
- **Index**: index untuk kolom yang sering difilter (`user_id`, `recipe_id`); unique index
  (`uniqueIndex`) untuk constraint bisnis (mis. `(recipe_id, step_order)`).
- **JSON**: `text('before', { mode: 'json' }).$type<Record<string, unknown>>()` — SQLite menyimpan
  teks JSON; D1 punya fungsi JSON bila perlu query.
- **Relasi Drizzle** (`relations()`) hanya kalau mau pakai `db.query.*`; untuk query biasa
  (`select`/`join`) tidak wajib. Tidak perlu sekarang.
- Nama kolom snake_case; nama property TS camelCase.

Schema di [`worker/db/schema.ts`](../../worker/db/schema.ts) (sudah lengkap untuk 9 tabel, termasuk `files`):

```ts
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
```



Catatan: `timestamps` + `actors` dipakai ulang di semua tabel domain (`users` memakai kolom aktor
self-FK karena `users` didefinisikan sebelum helper `actors`). `sessions` sengaja tanpa
`updatedAt`/`deletedAt`/aktor (hard delete). `recipe_steps` tanpa timestamps/deletedAt/aktor
(diganti total saat update resep; aktornya terekam di `recipes.updated_by` + audit log).
`audit_logs` hanya `createdAt` (append-only); aktornya `user_id`.

`shared/ulid.ts` minimal (Crockford base32, 26 char, pakai `crypto.getRandomValues`, tanpa
dependency): time 48-bit (10 char) + random 80-bit (16 char), URL/DB-safe. Implementasi ada di
step ini + satu test kecil (`bun test`). ULID dipakai service mulai step 03/04.

### 5. Koneksi Drizzle di Worker

`worker/lib/db.ts`:

```ts
import { drizzle } from 'drizzle-orm/d1'
import * as schema from '../db/schema'

export function getDb(d1: D1Database) {
  return drizzle(d1, { schema })
}
```

Aturan:
- **jangan** buat koneksi di level modul (`const db = drizzle(env.DB)`) — `env` hanya ada per-request.
  Buat `getDb(c.env.DB)` di handler/service yang membutuhkan.
- `drizzle(d1)` tanpa `schema` juga jalan untuk query `db.select().from(tabel)`; `{ schema }` hanya
  diperlukan bila memakai `db.query.*` (relasional). Tetap sertakan agar siap.
- Service menerima `db` sebagai parameter (bukan baca `env` sendiri), sesuai guideline 01b:

  ```ts
  const db = getDb(c.env.DB)
  const rows = await listRecipes(db, userId)
  ```

- Service bertanggung jawab menegakkan `isNull(t.deletedAt)` pada baca, dan menulis audit dalam
  `db.batch()` yang sama dengan mutasi (lihat contoh di bawah).

Contoh pola soft delete + audit (implementasi nyata di step 04):

```ts
import { and, eq, isNull } from 'drizzle-orm'
import { auditLogs, recipes } from '../db/schema'

const [before] = await db.select().from(recipes)
  .where(and(eq(recipes.id_recipe, id), eq(recipes.user_id, userId), isNull(recipes.deletedAt)))
if (!before) return null

const now = new Date()
await db.batch([
  db.update(recipes).set({ deletedAt: now, deletedBy: userId, updatedBy: userId, updatedAt: now })
    .where(and(eq(recipes.id_recipe, id), eq(recipes.user_id, userId), isNull(recipes.deletedAt))),
  db.insert(auditLogs).values({
    id_audit_log: ulid(),
    user_id: userId,
    action: 'recipe.delete',
    entityType: 'recipe',
    entityId: id,
    before, // redact kalau ada field sensitif
    after: null,
    metadata: null,
    createdAt: now,
  }),
])
```

Helper audit (dibuat di step 04 saat mutasi pertama ada, `worker/features/audit/service.ts`):

```ts
export function auditInsert(db: Db, input: {
  userId: string | null
  action: string
  entityType: string
  entityId?: string | null
  before?: Record<string, unknown> | null
  after?: Record<string, unknown> | null
  metadata?: Record<string, unknown> | null
  at?: Date
}) {
  return db.insert(auditLogs).values({
    id_audit_log: ulid(),
    user_id: input.userId,
    action: input.action,
    entityType: input.entityType,
    entityId: input.entityId ?? null,
    before: redact(input.before),
    after: redact(input.after),
    metadata: input.metadata ?? null,
    createdAt: input.at ?? new Date(),
  })
}
```

### 6. Generate & apply migrasi

```bash
# 1) generate SQL dari schema (tidak butuh koneksi DB)
bun run db:generate --name=init

# 2) cek file yang dihasilkan
ls migrations           # 0000_init.sql + meta/_journal.json

# 3) apply ke D1 lokal
bun run db:migrate:local

# 4) cek tabel
bunx wrangler d1 execute seduh-db --local --command "SELECT name FROM sqlite_master WHERE type='table' ORDER BY name"
```

Yang perlu diketahui:

- **Selalu review SQL hasil generate** sebelum apply — drizzle-kit kadang menghasilkan `ALTER TABLE`
  bertahap untuk perubahan kolom. D1 menerima SQLite DDL standar.
- **Jangan edit file `.sql` yang sudah di-apply** (terutama ke remote). Perubahan schema berikutnya:
  ubah `worker/db/schema.ts` → `bun run db:generate --name=<perubahan>` → apply.
  Drizzle-kit membandingkan dengan `migrations/meta/` (journal + snapshot).
- File migrasi yang belum pernah di-apply boleh dihapus & di-generate ulang (mis. selama
  masih mendesain schema): hapus `migrations/0000_*.sql` + `migrations/meta/`, atau reset total:
  `rm -rf .wrangler/state` (lokal) lalu generate ulang.
- Jangan expose `migrations/` ke publik; tidak ada runtime migrate di Worker.
- Data seed / backfill: `bunx drizzle-kit generate --custom --name=seed` membuat file SQL kosong
  untuk ditulis manual bila suatu saat perlu — **tidak ada seed lokal** di MVP ini.

## Verifikasi

1. `bun run db:generate --name=init` menghasilkan `migrations/0000_init.sql` + `migrations/meta/`.
2. `bun run db:migrate:local` sukses; `wrangler d1 migrations list seduh-db --local` menandai migrasi sebagai applied.
3. `bunx wrangler d1 execute seduh-db --local --command "SELECT name FROM sqlite_master WHERE type='table' ORDER BY name"` menampilkan tabel (`users`, `sessions`, `grinders`, `beans`, `recipes`, `recipe_steps`, `brew_logs`, `audit_logs`, `files`, `d1_migrations`).
4. `PRAGMA foreign_key_list(recipes)` (via `d1 execute`) menunjukkan FK `user_id` → `users.id_user` cascade, `grinder_id` → `grinders.id_grinder` set null, serta `created_by`/`updated_by`/`deleted_by` → `users.id_user` set null; `PRAGMA foreign_key_list(brew_logs)` menunjukkan `on delete set null` untuk `recipe_id`/`bean_id`/`grinder_id`; `PRAGMA foreign_key_list(audit_logs)` menunjukkan `set null` untuk `user_id`.
5. `PRAGMA index_list(recipe_steps)` menunjukkan unique index `(recipe_id, step_order)`; `PRAGMA index_list(audit_logs)` menunjukkan index; `PRAGMA table_info(recipes)` menunjukkan `id_recipe`, `updated_at`, `deleted_at`, `created_by`, `updated_by`, `deleted_by`; `PRAGMA table_info(beans)` tidak memuat `image_key`, `PRAGMA table_info(users)` tidak memuat `avatar_url`
6. `bun run typecheck` dan `bun run build` tetap sukses (`worker-configuration.d.ts` / `@cloudflare/workers-types` dikenali).
7. `worker/lib/db.ts` cast/tipe `getDb(c.env.DB)` lolos typecheck; tidak ada koneksi level modul.
8. `bun run test` (bun test) untuk `shared/ulid.test.ts` lolos: panjang 26, charset Crockford, unik, sortable.

## Acceptance checklist

- [x] `wrangler.jsonc` punya `d1_databases` binding `DB` + `migrations_dir: migrations`
- [x] `wrangler types` (atau `@cloudflare/workers-types`) bikin `D1Database` bertipe di Worker
- [x] `worker/drizzle.config.ts` (`dialect: sqlite`, `schema`, `out`) ada; script `db:generate` / `db:migrate:local` jalan
- [x] `worker/db/schema.ts` berisi schema awal: `users`, `sessions`, `grinders`, `beans`, `files`, `recipes`, `recipe_steps`, `brew_logs`, `audit_logs` (ULID text PK, `timestamp_ms`, FK, index, check)
- [x] tabel domain punya `created_at`, `updated_at`, `deleted_at` + `created_by`, `updated_by`, `deleted_by` (FK `users.id_user` `set null`); `sessions` tanpa soft delete; `recipe_steps` tanpa soft delete; `audit_logs` append-only (`created_at` saja)
- [x] media polimorfik: tabel `files` ada (`entity_type`, `entity_id`, `kind`, `object_key`, mime/size, index entity+kind); `beans` tidak punya `image_key`; `users` tidak punya `avatar_url`
- [x] FK `onDelete` sesuai matriks soft/purge (`set null` untuk referensi histori, `cascade` untuk milik parent)
- [x] `uniqueIndex(recipe_steps.recipe_id, recipe_steps.step_order)` ada
- [x] `worker/lib/db.ts` `getDb(d1)` pakai `drizzle-orm/d1`, tanpa koneksi modul-level
- [x] `migrations/0000_*.sql` + `meta/` ter-generate dan ter-apply ke D1 lokal
- [x] `shared/ulid.ts` + test-nya ada
- [x] `typecheck` & `build` sukses
- [x] `bun run test` (3 test ULID) sukses
- [x] tidak ada CRUD/route/auth yang ditambahkan (masuk step 03/04)

## Di luar scope step ini

- Verifikasi `id_token` Google, upsert `users`, tabel `sessions` dipakai, middleware cookie (step 03)
- Helper `auditInsert` + penulisan audit di service mutasi (step 04+; tabel sudah disiapkan)
- Soft delete di endpoint & query `isNull(deletedAt)` (step 04+); pengisian `createdBy`/`updatedBy`/`deletedBy` dari `userId` session dilakukan service
- Purge data soft-deleted berdasarkan retensi (ditunda; script manual bila perlu)
- Service/route CRUD (step 04, 07, 08)
- Migrasi remote (step 10) — script disiapkan, eksekusi nanti
- Seed production
