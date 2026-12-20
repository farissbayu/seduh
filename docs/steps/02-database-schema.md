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

`drizzle.config.ts` di root:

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
    "db:seed:local": "wrangler d1 execute seduh-db --local --file=scripts/seed.local.sql",
    "db:sql:local": "wrangler d1 execute seduh-db --local --command"
  }
}
```

(Remote apply baru dijalankan di step 10; script disiapkan dari awal.)

### 4. Tulis schema di `worker/db/schema.ts`

Konvensi (lihat [`01b-guideline-architecture.md`](01b-guideline-architecture.md)):

- **ID**: `text('id').primaryKey()` berisi **ULID** yang dibuat di service dengan `shared/ulid.ts`
  — bukan `sql` default, bukan autoincrement. Jangan pakai ULID library (decisions §2).
  Pengecualian: `sessions.token_hash` = hash SHA-256 dari token acak 32 byte, bukan ULID.
- **Timestamp**: `integer('created_at', { mode: 'timestamp_ms' }).notNull()` → otomatis jadi `Date`
  di TypeScript, tersimpan sebagai unix ms (cocok dengan PRD `INTEGER`).
- **Enum**: `text('brew_mode', { enum: ['hot', 'ice'] }).notNull()` untuk tipe TS; kalau mau
  constraint di DB juga, tambahkan `check()` di argumen ketiga tabel.
- **FK**: `.references(() => users.id, { onDelete: 'cascade' })`; D1 menegakkan FK.
- **Index**: index untuk kolom yang sering difilter (`user_id`, `recipe_id`).
- **Relasi Drizzle** (`relations()`) hanya kalau mau pakai `db.query.*`; untuk query biasa
  (`select`/`join`) tidak wajib. Tidak perlu sekarang.
- Nama kolom snake_case; nama property TS camelCase.

Contoh awal (boleh diubah — lihat catatan di atas):

```ts
import { check, index, integer, real, sqliteTable, text } from 'drizzle-orm/sqlite-core'
import { sql } from 'drizzle-orm'

export const users = sqliteTable('users', {
  id: text('id').primaryKey(),                       // ULID
  googleSub: text('google_sub').notNull().unique(),  // klaim `sub` id_token Google
  email: text('email').notNull().unique(),
  name: text('name'),
  avatarUrl: text('avatar_url'),
  createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
})

export const sessions = sqliteTable(
  'sessions',
  {
    id: text('id').primaryKey(),                     // ULID
    userId: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    tokenHash: text('token_hash').notNull().unique(), // SHA-256 hex dari token cookie (bukan ULID)
    expiresAt: integer('expires_at', { mode: 'timestamp_ms' }).notNull(),
    createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
  },
  (t) => [index('sessions_user_id_idx').on(t.userId)],
)

export const grinders = sqliteTable(
  'grinders',
  {
    id: text('id').primaryKey(),
    userId: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    burrType: text('burr_type', { enum: ['conical', 'flat'] }),
    settingUnit: text('setting_unit', { enum: ['click', 'rotation', 'dial', 'micron'] }).default('click'),
    isPrimary: integer('is_primary', { mode: 'boolean' }).default(false),
    createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
  },
  (t) => [
    index('grinders_user_id_idx').on(t.userId),
    check('grinders_burr_type_check', sql`${t.burrType} in ('conical','flat')`),
    check('grinders_setting_unit_check', sql`${t.settingUnit} in ('click','rotation','dial','micron')`),
  ],
)

export const recipes = sqliteTable(
  'recipes',
  {
    id: text('id').primaryKey(),
    userId: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    grinderId: text('grinder_id').references(() => grinders.id, { onDelete: 'set null' }),
    title: text('title').notNull(),
    brewMode: text('brew_mode', { enum: ['hot', 'ice'] }).notNull(),
    doseG: real('dose_g').notNull(),
    waterG: real('water_g').notNull(),
    iceG: real('ice_g').default(0),
    waterTempC: integer('water_temp_c'),
    grindLabel: text('grind_label'),
    grindSetting: text('grind_setting'),
    dripper: text('dripper').default('Hario V60'),
    createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
  },
  (t) => [index('recipes_user_id_idx').on(t.userId)],
)

export const recipeSteps = sqliteTable(
  'recipe_steps',
  {
    id: text('id').primaryKey(),
    recipeId: text('recipe_id').notNull().references(() => recipes.id, { onDelete: 'cascade' }),
    stepOrder: integer('step_order').notNull(),
    label: text('label').notNull(),
    startSec: integer('start_sec').notNull(),
    endSec: integer('end_sec').notNull(),
    targetWaterG: real('target_water_g').notNull(),
    note: text('note'),
  },
  (t) => [index('recipe_steps_recipe_id_idx').on(t.recipeId)],
)
```

Tabel lain dari PRD (`beans`, `brew_logs`) ditulis dengan pola yang sama saat dibutuhkan
(atau sekalian sekarang bila yakin bentuknya — tidak ada masalah membuat semuanya di migrasi pertama).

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

Contoh query validasi cepat (sementara, bukan endpoint final) di handler `/api/health` tidak
disarankan menambah beban; verifikasi pakai `wrangler d1 execute` di bawah.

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
  untuk ditulis manual, atau pakai SQL seed terpisah (di bawah).

### 7. Seed lokal minimal (opsional)

`scripts/seed.local.sql` — insert 1 user + 1 resep + 2 step dengan ULID tetap (fixture dev).
Jalankan `bun run db:seed:local`. Boleh dilewati; jangan dipakai di production.
Seed hanya jika membantu testing endpoint step 04.

## Verifikasi

1. `bun run db:generate --name=init` menghasilkan `migrations/0000_init.sql` + `migrations/meta/`.
2. `bun run db:migrate:local` sukses; `wrangler d1 migrations list seduh-db --local` menandai migrasi sebagai applied.
3. `bunx wrangler d1 execute seduh-db --local --command "SELECT name FROM sqlite_master WHERE type='table' ORDER BY name"` menampilkan tabel (`users`, `grinders`, `beans`, `recipes`, `recipe_steps`, `brew_logs`, `d1_migrations`).
4. `PRAGMA foreign_key_list(recipes)` (via `d1 execute`) menunjukkan FK ke `users`/`grinders`.
5. `bun run typecheck` dan `bun run build` tetap sukses (`worker-configuration.d.ts` / `@cloudflare/workers-types` dikenali).
6. `worker/lib/db.ts` cast/tipe `getDb(c.env.DB)` lolos typecheck; tidak ada koneksi level modul.
7. `shared/ulid.ts` lolos test (`bun test`): panjang 26, charset Crockford, unik, sortable.

## Acceptance checklist

- [ ] `wrangler.jsonc` punya `d1_databases` binding `DB` + `migrations_dir: migrations`
- [ ] `wrangler types` (atau `@cloudflare/workers-types`) bikin `D1Database` bertipe di Worker
- [ ] `drizzle.config.ts` (`dialect: sqlite`, `schema`, `out`) ada; script `db:generate` / `db:migrate:local` jalan
- [ ] `worker/db/schema.ts` berisi schema awal (ULID text PK, timestamp_ms, FK, index), termasuk `users` (google_sub) & `sessions` (token_hash, expires_at)
- [ ] `worker/lib/db.ts` `getDb(d1)` pakai `drizzle-orm/d1`, tanpa koneksi modul-level
- [ ] `migrations/0000_*.sql` + `meta/` ter-generate dan ter-apply ke D1 lokal
- [ ] `shared/ulid.ts` + test-nya ada
- [ ] `typecheck` & `build` sukses
- [ ] tidak ada CRUD/route/auth yang ditambahkan (masuk step 03/04)

## Di luar scope step ini

- Verifikasi `id_token` Google, upsert `users`, tabel `sessions` dipakai, middleware cookie (step 03)
- Service/route CRUD (step 04, 07, 08)
- Migrasi remote (step 10) — script disiapkan, eksekusi nanti
- Seed production
