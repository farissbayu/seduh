# 01 — Inisiasi Project

Tujuan step ini: kerangka proyek Seduh bisa dijalankan lokal (frontend + Worker API) dan di-build, **belum ada fitur produk**.

Referensi: [`00-overview.md`](00-overview.md), [`docs/prd.md`](../prd.md) §3, [`docs/decisions.md`](../decisions.md) §4.

## Prasyarat

- Bun ≥ 1.4 (`bun --version`)
- Akun Cloudflare (baru dipakai di step 10; lokal tidak perlu login)
- Wrangler dijalankan via `bunx wrangler` / devDependency, bukan global

## Struktur target

Satu repo, satu `package.json` (bukan pnpm/bun workspaces) — `shared/` di-import oleh frontend dan Worker lewat alias `@shared/*`:

```text
seduh/
├─ src/                      # React SPA
│  ├─ routes/
│  │  ├─ __root.tsx
│  │  └─ index.tsx           # placeholder "/"
│  ├─ main.tsx
│  ├─ router.tsx
│  └─ index.css
├─ worker/
│  ├─ index.ts               # Hono entry
│  └─ tsconfig.json          # tsconfig Worker (termasuk ../shared)
├─ shared/                   # kode dipakai frontend & worker (mis. ULID, skema zod)
│  └─ index.ts
├─ public/
├─ migrations/               # D1 (diisi step 02)
├─ wrangler.jsonc
├─ vite.config.ts
├─ tsconfig.json
└─ package.json
```

## Langkah

### 1. Scaffold React + Vite (TypeScript)

Jalankan di root repo (folder `docs/` sudah ada; jangan timpa):

```bash
bun create vite . --template react-ts
bun install
```

Karena folder sudah berisi `docs/`, bila ditanya soal direktori tidak kosong pilih **Ignore files and continue**; jangan sampai `docs/` terhapus. Template `react-ts` memakai `tsconfig.json` + `tsconfig.app.json` + `tsconfig.node.json` (project references), jadi `tsc -b` sudah mencakup semuanya.

### 2. Dependensi

```bash
bun add react react-dom @tanstack/react-router hono @hono/zod-openapi @hono/swagger-ui zod
bun add -d @tanstack/router-plugin @tailwindcss/vite tailwindcss typescript @types/react @types/react-dom wrangler concurrently
```

- shadcn/ui: inisialisasi setelah alias `@` & Tailwind jalan (`bunx shadcn@latest init`), minimal komponen dasar (button, input, dll.) ditambah sesuai kebutuhan step UI.
- `vite-plugin-pwa` **jangan** dipasang di sini — masuk step 06.
- Dependensi yang sudah terpasang dari keputusan arsitektur (01b): `drizzle-orm` (+ `drizzle-kit` dev), `@tanstack/react-query`, `zustand` — wiring-nya masuk step sesuai kebutuhan (DB di 02, Query client di UI pertama).
- `@hono/zod-openapi` + `@hono/swagger-ui` = padanan **Scramble** di Hono: dokumen OpenAPI digenerate dari definisi route + skema zod, jadi setiap endpoint baru otomatis terdokumentasi. Cek versi zod yang terpasang dan sesuaikan import (`zod` vs `zod/v4`) dengan versi `@hono/zod-openapi`.
- `concurrently` hanya untuk script `dev` (satu perintah menjalankan API + web).

### 3. TypeScript alias & shared

- `tsconfig.app.json`: `paths: { "@/*": ["./src/*"], "@shared": ["./shared/index.ts"], "@shared/*": ["./shared/*"] }` dan `include` mencakup `shared`.
- `worker/tsconfig.json`: konfigurasi sendiri (bukan extends root karena root hanya references), `paths: { "@shared": ["../shared/index.ts"], "@shared/*": ["../shared/*"] }`, `include` `["./**/*.ts", "../shared/**/*.ts"]`.
- TypeScript 7 menghapus opsi `baseUrl`; `paths` di-resolve relatif ke lokasi file tsconfig.
- `tsconfig.json` root: tambahkan reference `{ "path": "./worker" }` agar `tsc -b` ikut mengecek Worker & shared.
- `vite.config.ts`: `resolve.alias` `@` → `./src` dan `@shared` → `./shared`.
- Wrangler (esbuild) membaca `paths` dari `worker/tsconfig.json`, jadi import `@shared/...` di Worker jalan tanpa langkah build tambahan.
- `shared/index.ts`: file placeholder (boleh kosong/export tipe), dipakai di step 02 untuk ULID & skema zod bersama.

### 4. Vite + Tailwind + TanStack Router plugin

`vite.config.ts`:

- plugin `@tailwindcss/vite` dan `tanstackRouter({ target: 'react', autoCodeSplitting: true })` dengan `routesDirectory: 'src/routes'`, `generatedRouteTree: 'src/routeTree.gen.ts'`.
- `server: { port: 5274, strictPort: true, proxy: { '/api': 'http://127.0.0.1:8787' } }` (port 5274 dipakai agar tidak bentrok dengan dev server lain; ganti bila perlu dan update dokumen + `APP_URL`).
- `build.outDir: 'dist'`.

`src/index.css`: `@import "tailwindcss";` + token warna dasar (warm espresso & cream) secukupnya.

`src/routes/__root.tsx`: layout minimal + `createRootRoute`.
`src/routes/index.tsx`: placeholder judul "Seduh".

### 5. Worker Hono + Wrangler

`worker/index.ts` — pakai `OpenAPIHono`, bukan `Hono` biasa, supaya endpoint wajib punya definisi OpenAPI:

```ts
import { OpenAPIHono, createRoute, z } from '@hono/zod-openapi'
import { swaggerUI } from '@hono/swagger-ui'

const app = new OpenAPIHono()

const health = createRoute({
  method: 'get',
  path: '/api/health',
  responses: {
    200: {
      description: 'OK',
      content: { 'application/json': { schema: z.object({ ok: z.boolean() }) } },
    },
  },
})

app.openapi(health, (c) => c.json({ ok: true }, 200))

app.doc('/api/openapi.json', {
  openapi: '3.0.0',
  info: { title: 'Seduh API', version: '1.0.0' },
})
app.get('/api/docs', swaggerUI({ url: '/api/openapi.json' }))

export default app
```

Konvensi: semua endpoint berikutnya ditulis lewat `createRoute` + `app.openapi(...)` dengan skema zod (request & response), sehingga `/api/openapi.json` dan `/api/docs` selalu sinkron tanpa dokumen manual.

`wrangler.jsonc`:

- `name: "seduh"`, `main: "worker/index.ts"`, `compatibility_date` (pakai tanggal hari ini).
- `assets: { directory: "./dist", not_found_handling: "single-page-application", run_worker_first: ["/api/*"] }` — `run_worker_first` wajib agar `/api/*` tidak dibajak SPA fallback.
- D1 & R2 binding **belum** ditambahkan di step ini (masuk step 02 & 07).

### 6. Scripts `package.json`

```json
{
  "scripts": {
    "dev": "concurrently -k -n api,web -c blue,green \"bun run dev:api\" \"bun run dev:web\"",
    "dev:web": "vite",
    "dev:api": "wrangler dev",
    "build": "tsc -b && vite build",
    "typecheck": "tsc -b",
    "lint": "oxlint",
    "deploy": "bun run build && wrangler deploy"
  }
}
```

Dev lokal cukup **satu perintah**: `bun run dev` → API di 8787 + web di 5274. `kill`/Ctrl+C menghentikan keduanya (`-k`). Tetap simpan `dev:api`/`dev:web` untuk debugging satu sisi.

## Verifikasi

1. `bun run dev` → API (8787) dan web (5274) jalan bersamaan dari satu perintah; Ctrl+C mematikan keduanya.
2. `curl http://127.0.0.1:8787/api/openapi.json` mengembalikan dokumen OpenAPI berisi path `/api/health`; buka `http://127.0.0.1:8787/api/docs` menampilkan Swagger UI.
3. `bun run dev:web` → buka `http://localhost:5274`, halaman "Seduh" tampil.
4. `curl http://localhost:5274/api/health` (lewat proxy Vite) juga `{"ok":true}`.
5. `bun run typecheck` dan `bun run build` sukses tanpa error.
6. `bunx wrangler dev --test-scheduled` tidak diperlukan; deploy belum dilakukan di step ini.

## Acceptance checklist

- [x] `bun run dev` satu perintah menjalankan API + web
- [x] `shared/` bisa di-import dari `src/` dan `worker/` via `@shared/*` (typecheck lolos)
- [x] `/api/health` OK langsung (8787) dan via proxy (5274)
- [x] `/api/openapi.json` + Swagger UI `/api/docs` jalan; `/api/*` dikecualikan dari SPA fallback
- [x] routing file-based TanStack Router berfungsi (`/` render)
- [x] `bun run build` menghasilkan `dist/`
- [x] `bun run lint` (oxlint) jalan, 0 error
- [x] README & favicon bukan boilerplate template, `.dev.vars` masuk `.gitignore`
- [x] tidak ada binding D1/R2/auth/fitur produk yang ditambahkan lebih awal

## Di luar scope step ini

- Migrasi D1, ULID, auth Google + session (step 02–03)
- Fitur resep, PWA, R2, deploy produksi (step 04–10)
