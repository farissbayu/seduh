# Decisions (MVP v1)

Keputusan yang mengunci schema & arsitektur sebelum scaffold.

## 1. Auth — Google Sign-In (GIS) + session cookie sendiri

- **Tidak pakai auth library/framework** (Better Auth dsb. dinilai overkill; kebebasan penuh atas schema & flow).
- Frontend: tombol resmi Google Identity Services (`accounts.google.com/gsi/client`) → dapat `id_token` → `POST /api/auth/google { idToken }`.
- Worker (Web Crypto native, tanpa dependency wajib):
  1. Verifikasi `id_token` terhadap JWKS Google (`https://www.googleapis.com/oauth2/v3/certs`): signature, `iss`, `aud` (= client ID), `exp`. Cache JWKS di memori Worker.
  2. Upsert `users` berdasarkan `google_sub` (kolom unik) → update email/name/avatar bila berubah.
  3. Buat sesi: token random 32 byte (base64url), simpan **hash** (SHA-256) di tabel `sessions` + `expires_at`; set cookie `seduh_session`, `HttpOnly; Secure; SameSite=Lax; Path=/`.
  4. Middleware `worker/middleware/session.ts`: baca cookie → hash → lookup `sessions` (belum expired) → `c.set('userId', ...)`; tidak ada → 401 `{ error: { code: 'UNAUTHENTICATED' } }`.
  5. `POST /api/auth/logout`: hapus baris sesi + cookie.
- Semua query di-scope ke `user_id` dari session.
- Env yang dibutuhkan (secret di `wrangler secret`, lokal di `.dev.vars`): `GOOGLE_CLIENT_ID` (bukan rahasia, boleh di `wrangler.jsonc` vars atau `.dev.vars`). Tidak perlu `GOOGLE_CLIENT_SECRET` (flow GIS id_token tidak memakainya).
- Redirect/origin yang didaftarkan di Google Cloud Console: `http://localhost:5274` (dev) dan domain produksi.
- Sesi: `SESSION_TTL_DAYS` (mis. 30), extend/hapus sesi expired secara lazy saat lookup.
- Roadmap upgrade: tambah provider lain / magic link cukup menambah route login yang sama-sama berakhir di "buat sesi".

## 2. ID — ULID

- Semua primary key (`users`, `grinders`, `beans`, `recipes`, `recipe_steps`, `brew_logs`, `sessions`) = **ULID** (26 char Crockford, sortable) untuk `id` barisnya. **Token sesi bukan ULID** — random 32 byte, disimpan sebagai hash SHA-256 di `sessions.token_hash`.
- ID dibuat di server untuk data yang dibuat via API; client cukup memakai id dari respons (belum ada sync queue).
- Implementasi: `shared/ulid.ts` (Crockford base32, `crypto.getRandomValues`), tanpa dependency tambahan.

## 3. Offline scope — read-cache resep

- Service Worker (Workbox via `vite-plugin-pwa`) precache app shell + runtime cache `NetworkFirst` untuk `GET /api/recipes*`.
- Tidak ada timer (user sudah punya timbangan dengan timer). `recipe_steps` tetap ada sebagai panduan pour statis (label, rentang waktu referensi, target air kumulatif).
- Antrean tulis (offline create/log) **ditunda** sampai ada kebutuhan nyata.

## 4. Shape deploy — satu Worker

- Satu Cloudflare Worker: Hono menangani `/api/*`; static assets (`dist/`) disajikan oleh Workers Assets dengan SPA fallback.
- Local dev: `wrangler dev` (D1 + R2 lokal, miniflare) di port 8787 + Vite di 5274 dengan proxy `/api`.
- Build: `bun run build` → `wrangler deploy` (menggunakan `wrangler.jsonc`).
- R2 & beans/grinders/logs masuk slice berikutnya; schema sudah disiapkan.

## 5. Perbaikan schema dari PRD

- `users` (Google): `id` ULID, `google_sub` unik NOT NULL, `email` NOT NULL unik, `name`, `avatar_url`, `created_at`. Tidak ada `email` nullable.
- Tabel `sessions`: `id` ULID, `user_id` FK cascade, `token_hash` unik NOT NULL, `expires_at` INTEGER NOT NULL, `created_at` INTEGER NOT NULL; index `user_id` + `token_hash`.
- `setting_unit` CHECK: `click | rotation | dial | micron` (hapus inkonsistensi `rotation.click`).
- Endpoint CRUD lengkap: `GET/POST /api/recipes`, `GET/PATCH/DELETE /api/recipes/:id`, `POST /api/recipes/:id/duplicate`.
- Tidak ada route `/timer`; panduan pour tampil di halaman detail resep (`/recipes/:id`).
- `beans.status` diturunkan manual di slice beans nanti (aturan: `finished` jika stok ≤ 0, selain itu mengikuti resting window).

## 6. Urutan build

1. **Vertical slice: Recipes** (tanpa timer).
2. Grinders + Beans + R2 upload.
3. Brew logs + pengurangan stok atomik (`UPDATE beans SET remaining_weight_g = MAX(0, remaining_weight_g - ?)`).
