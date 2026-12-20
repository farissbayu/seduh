# 00 — Overview Rencana Implementasi

Dokumen ini adalah peta rencana implementasi **Seduh** dari inisiasi proyek sampai build & deployment.
Sumber kebenaran produk & keputusan teknis:

- [`docs/prd.md`](../prd.md) — scope MVP, fitur, schema awal, route, NFR.
- [`docs/decisions.md`](../decisions.md) — keputusan yang mengunci schema & arsitektur (auth Google GIS + session cookie sendiri, ULID, offline read-cache, satu Worker, urutan build).

Rencana ini dikerjakan **bertahap**: satu dokumen step = satu unit kerja yang diminta terpisah.
Jangan mulai step berikutnya sebelum step aktif selesai & diverifikasi.

## Prinsip yang mengikat semua step

- Tanpa fitur timer (user memakai timer di timbangan). `recipe_steps` tetap ada sebagai panduan pour statis.
- Satu Cloudflare Worker: Hono untuk `/api/*`, Workers Assets menyajikan `dist/` dengan SPA fallback.
- Satu repo & satu `package.json`; kode bersama (ULID, skema zod) di `shared/`, di-import dari frontend & Worker via `@shared/*`.
- Dev lokal satu perintah: `bun run dev` menjalankan wrangler (8787) + vite (5274) sekaligus.
- Auth Google Sign-In (GIS `id_token` → verifikasi JWKS di Worker → upsert `users` → cookie sesi `HttpOnly`), tanpa auth library. Semua query di-scope `user_id` dari session.
- Semua primary key ULID, dibuat di server.
- Offline-first tahap MVP: precache app shell + cache baca `GET /api/recipes*`; antrean tulis ditunda.
- Semua endpoint API ditulis dengan `OpenAPIHono` + `createRoute` + skema zod sehingga terdokumentasi otomatis di `/api/openapi.json` dan Swagger UI `/api/docs`.
- Data domain user memakai **soft delete** (`deleted_at`) + **audit trail** append-only (`audit_logs`) ditulis dalam batch yang sama dengan mutasi (lihat `decisions.md` §7 dan step 02).
- Setiap step berakhir dengan verifikasi yang bisa dijalankan (typecheck/build/test/curl).

## Daftar Step

| File | Scope | Output utama | Bergantung pada |
| :--- | :--- | :--- | :--- |
| [`01-inisiasi-project.md`](01-inisiasi-project.md) | Scaffold Bun + React/Vite + TanStack Router + Tailwind/shadcn + Hono + Wrangler; `shared/` di-import dua sisi; `bun run dev` satu perintah; OpenAPI docs (`@hono/zod-openapi` + Swagger UI) | Proyek bisa dijalankan (`vite` 5274 + `wrangler` 8787), `/api/health` OK, `/api/docs` tampil, build sukses | — |
| [`01a-inisiasi-desain-sistem.md`](01a-inisiasi-desain-sistem.md) | Pindahkan token `design/` ke `src/index.css`: warna brand, font Fraunces + Plus Jakarta Sans (self-host), radius, shadow, pemetaan variabel semantik shadcn, tema light-only | Token Tailwind & variabel shadcn bertema espresso/cream, `/` tampil dengan font & warna desain | 01 |
| [`01b-guideline-architecture.md`](01b-guideline-architecture.md) | Guideline arsitektur: keputusan tanpa repository pattern (route tipis → service berisi SQL → D1), struktur folder `shared/`, `worker/features/*`, `src/features/*`, arah dependency, konvensi Hono/React/D1 | Dokumen pedoman yang mengikat step 02–10 | 01 |
| [`02-database-schema.md`](02-database-schema.md) | D1 binding + Drizzle (`drizzle-orm` + `drizzle-kit`): `wrangler.jsonc`, `drizzle.config.ts`, `worker/db/schema.ts` (9 tabel: users, sessions, grinders, beans, files, recipes, recipe_steps, brew_logs, audit_logs; media polimorfik di `files`; soft delete + timestamps + actionBy + check/unique), `worker/lib/db.ts`, generate/apply migrasi via wrangler, helper ULID | Migrasi lokal jalan, tabel terbentuk, koneksi Drizzle bertipe | 01, 01b |
| `03-auth-google.md` | Google Sign-In: endpoint `POST /api/auth/google` (verifikasi `id_token` via JWKS Google, upsert `users`), tabel `sessions` + cookie `seduh_session`, middleware session, `POST /api/auth/logout`; frontend tombol GIS + `apiFetch` `credentials: include` | Login Google, sesi cookie, route protegée 401 tanpa sesi | 02 |
| `04-recipe-api.md` | CRUD `/api/recipes` beserta `recipe_steps` + `POST /api/recipes/:id/duplicate` | Endpoint resep lengkap + test/curl contract | 03 |
| `05-recipe-ui.md` | Halaman `/`, `/recipes`, `/recipes/$id`: list, filter hot/ice, auto-scale, form edit step, duplicate, panduan pour | Vertical slice Resep selesai di browser | 04 |
| `06-offline-pwa.md` | `vite-plugin-pwa` (app shell precache + `NetworkFirst` `GET /api/recipes*`), manifest & ikon | Resep tersimpan bisa dibuka offline | 05 |
| `07-grinders-beans-r2.md` | CRUD grinders & beans, upload foto ke R2 (`POST /api/upload`), umur `H+X`, status beans, halaman `/beans` | Inventori & equipment selesai | 03 |
| `08-brew-logs.md` | `POST/GET /api/logs` + pengurangan stok atomik beans, form log hasil seduhan | Log seduhan & stok otomatis berkurang | 05, 07 |
| `09-home-dashboard.md` | Beranda: ringkasan seduhan pagi, stok kopi, 5 log terakhir | `/` final | 06, 08 |
| `10-build-test-deploy.md` | Verifikasi akhir (typecheck, build, test), migrasi D1 remote, buat R2 bucket, deploy Worker + assets, smoke test produksi | Aplikasi live di Cloudflare, checklist rilis | semua |

## Dependency cepat

```text
01 inisiasi ─ 01a design system
           └─ 01b guideline arsitektur
                └─ 02 schema ─ 03 auth ─ 04 recipe api ─ 05 recipe ui ─ 06 offline pwa
                              │                         │
                              └─ 07 grinders/beans/r2 ─ 08 brew logs ─ 09 home
                                                          └────────────┘
                                                                └─ 10 deploy
```

## Status

- [x] 00 — Overview
- [x] 01 — Inisiasi Project
- [x] 01a — Inisiasi Desain Sistem
- [ ] 01b — Guideline Arsitektur
- [x] 02 — Database Schema
- [x] 03 — Auth Google OAuth
- [ ] 04 — Recipe API
- [ ] 05 — Recipe UI
- [ ] 06 — Offline PWA
- [ ] 07 — Grinders, Beans & R2
- [ ] 08 — Brew Logs
- [ ] 09 — Home Dashboard
- [ ] 10 — Build, Test & Deploy

> Nama file step 02–10 adalah rencana; masing-masing baru dibuat saat diminta.
