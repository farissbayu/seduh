# Decisions (MVP v1)

Keputusan yang mengunci schema & arsitektur sebelum scaffold.

## 1. Auth — anonymous local-first, siap upgrade

- Belum ada email/login di MVP. Frontend membuat **user id ULID** saat pertama buka, disimpan di `localStorage`.
- Setiap request API mengirim header `X-User-Id: <ulid>`. Worker memvalidasi format lalu upsert baris `users` (tanpa email).
- Semua query di-scope ke `user_id` dari header.
- Upgrade path: tukar middleware header dengan session/JWT + magic link; `X-User-Id` jadi `userId` dari session. Schema tidak berubah.

## 2. ID — ULID

- Semua primary key (`users`, `grinders`, `beans`, `recipes`, `recipe_steps`, `brew_logs`) = **ULID** (26 char Crockford, sortable).
- ID dibuat di server untuk data yang dibuat via API; client cukup memakai id dari respons (belum ada sync queue).
- Implementasi: `shared/ulid.ts` (Crockford base32, `crypto.getRandomValues`), tanpa dependency tambahan.

## 3. Offline scope — read-cache resep

- Service Worker (Workbox via `vite-plugin-pwa`) precache app shell + runtime cache `NetworkFirst` untuk `GET /api/recipes*`.
- Tidak ada timer (user sudah punya timbangan dengan timer). `recipe_steps` tetap ada sebagai panduan pour statis (label, rentang waktu referensi, target air kumulatif).
- Antrean tulis (offline create/log) **ditunda** sampai ada kebutuhan nyata.

## 4. Shape deploy — satu Worker

- Satu Cloudflare Worker: Hono menangani `/api/*`; static assets (`dist/`) disajikan oleh Workers Assets dengan SPA fallback.
- Local dev: `wrangler dev` (D1 + R2 lokal, miniflare) di port 8787 + Vite di 5173 dengan proxy `/api`.
- Build: `bun run build` → `wrangler deploy` (menggunakan `wrangler.jsonc`).
- R2 & beans/grinders/logs masuk slice berikutnya; schema sudah disiapkan.

## 5. Perbaikan schema dari PRD

- `users.email` nullable (auth anonymous) + `users.name`.
- `setting_unit` CHECK: `click | rotation | dial | micron` (hapus inkonsistensi `rotation.click`).
- Endpoint CRUD lengkap: `GET/POST /api/recipes`, `GET/PATCH/DELETE /api/recipes/:id`, `POST /api/recipes/:id/duplicate`.
- Tidak ada route `/timer`; panduan pour tampil di halaman detail resep (`/recipes/:id`).
- `beans.status` diturunkan manual di slice beans nanti (aturan: `finished` jika stok ≤ 0, selain itu mengikuti resting window).

## 6. Urutan build

1. **Vertical slice: Recipes** (tanpa timer).
2. Grinders + Beans + R2 upload.
3. Brew logs + pengurangan stok atomik (`UPDATE beans SET remaining_weight_g = MAX(0, remaining_weight_g - ?)`).
