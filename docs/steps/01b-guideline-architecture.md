# 01b — Guideline Arsitektur & Struktur Folder

Pedoman arsitektur mulai step 02 sampai deploy. Dokumen ini menetapkan **batas modul, arah dependency, dan konvensi penulisan** untuk React (Vite) + Hono (Cloudflare Workers) + D1 dalam satu repo.

Referensi riset:

- Hono Best Practices — <https://hono.dev/docs/guides/best-practices> : route per resource di file sendiri + `app.route()`; handler tipis dengan validasi; middleware dekat handler.
- Bulletproof React (struktur proyek) — <https://github.com/alan2207/bulletproof-react/blob/master/docs/project-structure.md> : feature-based, unidirectional (shared → features → app), tanpa barrel file, tanpa cross-feature import.
- Cloudflare D1 — <https://developers.cloudflare.com/d1/best-practices/query-d1/> : tidak ada transaksi interaktif `BEGIN/COMMIT`; pakai `batch()` untuk multi-write, dan `UPDATE ... WHERE ... RETURNING` untuk decrement stok atomik.

Keputusan yang sudah mengikat: [`decisions.md`](../decisions.md) (satu Worker, auth Google GIS + session cookie sendiri, ULID di server, offline read-cache, tanpa timer).

---

## 1. Keputusan: perlu repository pattern?

**Tidak.** Untuk scope Seduh (1 database D1, ±6 tabel, 4 resource, tidak ada rencana ganti storage, test memakai D1 lokal miniflare), repository interface + implementasi adalah lapisan yang tidak membeli apa pun.

Pola yang dipakai, per fitur di backend — **tanpa** lapisan repository, tapi **pakai Drizzle ORM**:

```text
route (validasi + HTTP)  →  service (logika + Drizzle query)  →  D1
```

- **Route** (`routes.ts`): definisi `createRoute` + handler tipis. Tidak ada query di sini.
- **Service** (`service.ts`): fungsi biasa `listRecipes(db, userId)`, `createRecipe(db, userId, input)`, dst. Query ditulis pakai **Drizzle** (`drizzle-orm/d1`) di sini. Parameter `db: D1Database` di-inject eksplisit (atau `drizzle(db)` dibuat di `worker/lib/db.ts`), sehingga service bisa dites terhadap D1 lokal tanpa HTTP.
- **Schema DB** (`worker/db/schema.ts` saat step 02): tabel Drizzle (`sqliteTable`) sebagai sumber tipe model; migrasi digenerate dengan **drizzle-kit** ke folder `migrations/`.
- **Schema API** (`shared/schemas/<resource>.ts`): skema zod input/output dipakai backend (validasi + OpenAPI) dan frontend (tipe & form). Satu sumber kebenaran kontrak HTTP.

Yang **tidak** dibuat (sampai ada bukti butuh):

- Interface `RecipeRepository` + `D1RecipeRepository` — satu implementasi, ganti DB tidak direncanakan. Service adalah satu-satunya pemilik query; tidak perlu abstraksi "repository" di atas Drizzle.
- DI container / dependency injection framework.
- Repository untuk "unit test pakai mock" — lebih baik tes langsung ke D1 lokal (miniflare).
- Barrel `index.ts` re-export — ganggu tree-shaking Vite; import file spesifik.

Aturan D1 yang wajib diikuti service (tetap berlaku meski pakai Drizzle):

1. Multi-write yang harus konsisten (mis. `brew_logs` + kurangi `beans.remaining_weight_g`) → **`db.batch([...])`** dalam satu panggilan (Drizzle D1 mendukung `.batch()`), bukan berurutan dengan `await` terpisah.
2. Cek-sebelum-tulis yang bisa race (decrement stok) → **`UPDATE beans SET remaining_weight_g = remaining_weight_g - ? WHERE id_bean = ? AND user_id = ? AND remaining_weight_g >= ? RETURNING ...`**. Di Drizzle pakai `db.update(beans).set(...).where(...).returning()`; bila tidak perlu tipe, `db.run(sql\`...\`)` tetap boleh untuk query atomik. Hasil tidak ada → 409.
3. Semua query wajib filter `userId` untuk tabel milik user (kecuali join dari parent yang sudah di-scope).
4. `recipe_steps` diambil/ditulis lewat `db.batch()` (insert induk + anak).
5. Semua query baca tabel ber-soft-delete wajib `isNull(tabel.deletedAt)`; DELETE endpoint = update `deletedAt`/`updatedAt`/`deletedBy`/`updatedBy`, bukan hapus baris. Hard delete hanya untuk `sessions` dan `recipe_steps` pengganti.
6. Kolom aktor `createdBy`/`updatedBy`/`deletedBy` selalu diisi dari `userId` session di service (insert/update/soft delete/restore), bukan dari input client.
7. Mutasi menulis ke `audit_logs` dalam `db.batch()` yang sama (helper `worker/features/audit`), dengan `before`/`after` sudah di-redact dari field sensitif (token, secret, id_token).

> Drizzle dipilih karena kebiasaan developer & tipe kolom otomatis dari schema; SQL manual hanya dipakai untuk kasus atomik/kompleks yang tidak nyaman di query builder.

> Kalau nanti ada alasan nyata pindah ke Postgres/Neon atau butuh strategi cache per storage, saat itu baru ekstrak `repository.ts` — jangan sebelumnya.

---

## 2. Struktur folder target

```text
seduh/
├─ docs/                          # PRD, keputusan, step plan (dokumen ini)
├─ design/                        # referensi visual statis (read-only)
├─ public/                        # aset statis Vite
├─ migrations/                    # output drizzle-kit (SQL D1), mis. 0000_init.sql
├─ shared/                        # dipakai frontend & Worker — TANPA import react/hono/D1
│  ├─ index.ts                    # APP_NAME dll. (tetap)
│  ├─ ulid.ts                     # generator ULID
│  ├─ errors.ts                   # kode error & tipe ErrorResponse
│  └─ schemas/
│     ├─ recipe.ts                # Recipe, RecipeStep, CreateRecipe, UpdateRecipe, ...
│     ├─ grinder.ts
│     ├─ bean.ts
│     └─ brew-log.ts
├─ worker/
│  ├─ index.ts                    # rakit app: OpenAPIHono, doc, mount route per fitur
│  ├─ env.ts                      # type Bindings { DB, BUCKET } & Variables { userId }
│  ├─ tsconfig.json
│  ├─ middleware/
│  │  └─ session.ts               # cookie seduh_session → hash → lookup sessions → c.set('userId')
│  ├─ db/
│  │  └─ schema.ts               # tabel Drizzle (step 02)
│  ├─ lib/
│  │  ├─ db.ts                    # drizzle(c.env.DB) + helper kecil
│  │  └─ http.ts                  # helper error response konsisten
│  └─ features/
│     ├─ auth/
│     │  ├─ routes.ts             # POST /api/auth/google, POST /api/auth/logout, GET /api/auth/me
│     │  └─ service.ts            # verifikasi id_token (worker/lib/google.ts), upsert user, sesi
│     ├─ recipes/
│     │  ├─ routes.ts             # createRoute + app.openapi, path /api/recipes*
│     │  └─ service.ts            # query Drizzle + logika resep, steps, duplicate
│     ├─ grinders/
│     │  ├─ routes.ts
│     │  └─ service.ts
│     ├─ beans/
│     │  ├─ routes.ts
│     │  └─ service.ts
│     ├─ files/                   # upload R2 + metadata polymorphic `files` (step 07)
│     │  ├─ routes.ts
│     │  └─ service.ts
│     ├─ audit/
│     │  └─ service.ts            # auditInsert helper (tanpa route di MVP)
│     └─ logs/
│        ├─ routes.ts
│        └─ service.ts
├─ src/                           # React SPA
│  ├─ main.tsx                    # bootstrap React + RouterProvider
│  ├─ router.tsx                  # createRouter
│  ├─ routeTree.gen.ts            # generated TanStack Router (jangan diedit)
│  ├─ index.css                   # token desain (step 01a)
│  ├─ routes/                     # FILE ROUTE TIPIS saja: loader + render feature page
│  │  ├─ __root.tsx
│  │  ├─ index.tsx                # / → features/home
│  │  ├─ recipes/
│  │  │  ├─ index.tsx             # /recipes → features/recipes
│  │  │  └─ $id.tsx               # /recipes/$id → features/recipes/detail
│  │  └─ beans.tsx                # /beans → features/beans
│  ├─ components/                 # komponen generik lintas fitur
│  │  ├─ ui/                      # primitif shadcn (button, input, ...)
│  │  └─ layout/                  # AppShell (sidebar lg + bottom nav mobile), PageHeader
│  ├─ lib/
│  │  ├─ api.ts                   # fetch wrapper: base '/api', credentials: 'include', parse JSON, error
│  │  ├─ query-client.ts          # instance QueryClient TanStack Query
│  │  └─ utils.ts                 # cn() dari shadcn
│  ├─ stores/                     # Zustand store global (mis. UI/offline state)
│  ├─ hooks/                      # hook generik (mis. useLocalStorage) bila perlu
│  └─ features/
│     ├─ auth/                    # komponen tombol Google (GIS), api login/logout/me, hooks sesi
│     ├─ recipes/
│     │  ├─ api.ts                # fungsi fetch khusus resep (list/get/create/update/duplicate)
│     │  ├─ components/           # RecipeCard, RecipeForm, StepList, AutoScale, PourGuide
│     │  ├─ hooks/                # useAutoScale dll.
│     │  └─ lib/                  # perhitungan scale & format (fungsi murni)
│     ├─ beans/
│     ├─ grinders/
│     ├─ brew-logs/
│     └─ home/
└─ scripts/                       # (hanya bila perlu) skrip dev/seed
```

Struktur folder **dibuat saat fiturnya dikerjakan**, bukan sekaligus di awal. Contoh: `worker/features/recipes/` dan `src/features/recipes/` baru muncul di step 04–05.

---

## 3. Arah dependency (unidirectional)

```text
shared  ←  worker/features  ←  worker/index.ts
shared  ←  src/features     ←  src/routes
src/components, src/lib, src/hooks  ←  src/features
```

Aturan:

- `shared/` **tidak** meng-import `hono`, `react`, `@tanstack/*`, atau tipe Cloudflare (`D1Database`). Isinya murni zod + util + konstanta.
- `src/` **tidak** meng-import apa pun dari `worker/`. Kontrak lewat `shared/schemas` + HTTP.
- Antarfolder `src/features/*` **tidak saling import**. Kebutuhan bersama naik ke `src/components`, `src/lib`, atau `src/hooks`. Komposisi lintas fitur terjadi di `src/routes`.
- `src/routes/*` hanya wiring: `loader` memanggil `features/<x>/api`, `component` merender halaman dari `features/<x>/components`. Tidak ada JSX besar di file route.
- Di Worker, `features/*` tidak saling import service. Kebutuhan lintas fitur (mis. logs mengurangi stok beans) lewat service milik fitur pemilik data (`beans/service.ts` mengekspor `decrementStock`) atau SQL di transaksi `batch` fitur logs — pilih satu, konsisten. Default: panggil fungsi service pemilik (`decrementStock`) agar aturan stok hanya satu tempat.
- Jangan pakai barrel file (`index.ts` re-export) di `features/`.

---

## 4. Konvensi backend (Hono)

- App adalah **satu** `OpenAPIHono<AppEnv>` di `worker/index.ts`. Setiap fitur mengekspor `OpenAPIHono` sub-app yang di-mount dengan `app.route('/', recipesRoutes)` (path penuh `/api/...` ditulis di route fitur agar dokumen OpenAPI akurat).
- Semua endpoint memakai `createRoute` dari `@hono/zod-openapi` dengan `request` (params/query/json) dan `responses` zod. Ini yang menggantikan Scramble: `/api/openapi.json` + `/api/docs` selalu sinkron.
- Handler = validasi (otomatis oleh `createRoute`) → `c.get('userId')` → panggil `service(db, userId, input)` → `c.json(result, 200/201)`. Tanpa `try/catch` berulang: error domain dilempar sebagai `HTTPException`/custom error dan ditangani satu `app.onError`.
- `worker/env.ts`:

  ```ts
  export type AppEnv = {
    Bindings: { DB: D1Database; BUCKET?: R2Bucket } // BUCKET ditambah di step 07
    Variables: { userId: string }
  }
  ```

  Semua `OpenAPIHono` fitur memakai tipe env ini agar `c.env.DB` dan `c.get('userId')` bertipe.
- Auth (Google GIS + session sendiri, lihat `decisions.md` §1): `POST /api/auth/google` menerima `{ idToken }`, verifikasi ke JWKS Google (`worker/lib/google.ts`: fetch + cache JWKS, cek signature/`iss`/`aud`/`exp`), upsert `users` by `google_sub`, buat baris `sessions` (token acak 32 byte; simpan SHA-256 `token_hash` + `expires_at`), set cookie `seduh_session` (`HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age`). `POST /api/auth/logout` hapus sesi + cookie. Middleware `worker/middleware/session.ts` baca cookie → hash → lookup sesi belum expired → `c.set('userId', ...)`; tidak ada → 401 `{ error: { code: 'UNAUTHENTICATED' } }`. Dipasang di `/api/*` kecuali `/api/health`, `/api/openapi.json`, `/api/docs`, `/api/auth/*`. Tanpa auth library (tanpa Better Auth); Web Crypto native cukup (fallback `jose` bila verifikasi JWT terasa terlalu manual).
- Bentuk error konsisten: `{ error: { code: string, message: string } }`. Kolom DB `snake_case`; respons API `camelCase` (map di service atau helper `worker/lib/db.ts`).
- Query ditulis lewat Drizzle (`db.select()...`) di service; parameter di-bind otomatis oleh Drizzle. SQL mentah (`sql\`...\``) hanya untuk kasus atomik/kompleks yang tidak nyaman di query builder, dan tetap pakai placeholder — jangan interpolasi string input.
- `shared/schemas/` menyimpan skema zod per resource; `worker/features/<x>/routes.ts` memakainya, `src/features/<x>/api.ts` mengambil tipe `z.infer`-nya untuk response.

## 5. Konvensi frontend (React + TanStack Router)

- **Data fetching / server state:** **TanStack Query** — `QueryClientProvider` dipasang di `src/main.tsx` (query client di `src/lib/query-client.ts`). Setiap fitur mengekspor hook query/mutation di `features/<x>/hooks/` (mis. `useRecipes()`, `useCreateRecipe()`). Loader TanStack Router boleh memanggil `queryClient.ensureQueryData(...)` untuk prefetch, bukan fetch manual terpisah. Setelah mutasi → `queryClient.invalidateQueries({ queryKey: [...] })`. Key query konsisten: `['recipes']`, `['recipes', id]`, `['beans']`, dst.
- **Global state:** **Zustand** (`src/stores/*.ts`) untuk state global UI lintas fitur (mis. preferensi filter, status offline/draft, toast) — bukan untuk server state (server state tetap di TanStack Query). Satu store per domain kecil, pakai selector (`useStore(s => s.field)`) agar tidak re-render berlebihan. State lokal komponen tetap `useState`.
- **HTTP client:** `src/lib/api.ts` — satu fungsi `apiFetch<T>(path, init)` yang: `credentials: 'include'` (cookie sesi), parse JSON, melempar error terstruktur (402/401 memicu state logout di store auth). Semua fungsi `features/<x>/api.ts` memakainya. Tidak ada `fetch` mentah di komponen.
- **Auth frontend:** `src/features/auth/` — load script GIS (`accounts.google.com/gsi/client`), render tombol Google (`renderButton`), callback `credential` → `POST /api/auth/google { idToken }` → invalidate query sesi. `GET /api/auth/me` mengembalikan user aktif (null/401 bila belum login); route app menampilkan layar login bila 401 (kecuali route publik).
- **Komponen:** primitif lintas aplikasi di `src/components/ui` (shadcn), layout di `src/components/layout`; komponen khusus fitur di `src/features/<x>/components`. Jangan menaruh logika fetch di komponen presentasional — lempar ke `api.ts`/hook.
- **Logika murni** (auto-scale, perhitungan rasio, `H+X`, format angka) di `src/features/<x>/lib/` sebagai fungsi tanpa React; bisa dites cepat.
- **State ringkas:** server state = TanStack Query; global UI state = Zustand (mis. `useAuthStore` untuk user aktif / status login); state lokal = `useState`.
- **Styling:** token dari step 01a (`bg-cream`, `text-espresso`, `font-display`, `shadow-card`, dst.) — tidak ada hex ad-hoc di TSX kecuali benar-benar belum ada tokennya (lalu tambahkan tokennya).
- **Aksesibilitas:** tombol aksi ≥ 48px (`h-12`), status selalu warna + teks, `aria-label` pada tombol ikon.

## 6. Test & verifikasi per step

- Belum ada framework test di step 01. Saat step 04 (service recipe) dan step 08 (logika stok atomik) mulai ada logika non-trivial, tambahkan **Vitest** + `@cloudflare/vitest-pool-workers` (atau test service terhadap D1 lokal via miniflare) — satu file test kecil per service yang logikanya berisiko (stok, duplicate resep).
- Setiap step tetap wajib: `bun run typecheck`, `bun run build`, dan smoke `curl` endpoint yang disentuh.
- Sebelum deploy (step 10): uji alur di browser (list → detail → timer tidak ada → log) + cek `/api/openapi.json` memuat semua route.

## 7. Yang sengaja tidak dipakai (dan kapan dipertimbangkan lagi)

| Tidak dipakai | Alasan | Pertimbangkan lagi bila |
| :--- | :--- | :--- |
| Repository pattern / interface | Satu DB, tidak ada rencana ganti storage | Pindah DB atau butuh cache multi-storage |
| Redux | Zustand sudah cukup untuk state global ringan | Butuh devtools/time-travel terstruktur |
| Barrel files | Ganggu tree-shaking Vite | — |
| Feature cross-import | Membuat kopling antar fitur | Kebutuhan bersama naik ke level `components`/`lib` |

## 8. Checklist kesiapan sebelum step 02

- [x] Setiap developer (dan agent) tahu: query Drizzle hanya di `worker/features/*/service.ts` (modul auth boleh di `worker/features/auth/`)
- [x] Semua tipe request/response dari `shared/schemas/*` (`shared/schemas/health.ts` sudah jadi contoh)
- [x] Tidak ada import `src/` di `worker/` dan sebaliknya selain `shared/`
- [x] Route TanStack Router tetap file tipis
- [x] Endpoint baru = `createRoute` + `app.openapi` (OpenAPI otomatis)
- [x] Stack terpasang: `drizzle-orm` + `drizzle-kit`, `@tanstack/react-query`, `zustand`
