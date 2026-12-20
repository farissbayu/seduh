# 03 — Auth Google (GIS + Session Cookie)

Tujuan step ini: user bisa login dengan Google Sign-In, Worker memverifikasi `id_token`
sendiri, membuat sesi di tabel `sessions`, memasang cookie `seduh_session`, dan semua route
`/api/*` yang bukan publik menolak request tanpa sesi dengan `401`. Frontend menampilkan
tombol Google dan layar login.

Referensi: [`00-overview.md`](00-overview.md), [`01b-guideline-architecture.md`](01b-guideline-architecture.md),
[`02-database-schema.md`](02-database-schema.md), [`docs/decisions.md`](../decisions.md) §1 & §7,
[`docs/prd.md`](../prd.md) §3.

## Kondisi codebase saat ini (hasil analisa)

Yang sudah ada dan dipakai di step ini:

- `worker/db/schema.ts` + `migrations/0000_init.sql`: tabel `users` (soft delete + aktor),
  `sessions` (`id_session`, `user_id`, `token_hash` unik, `expires_at`, `created_at`),
  `audit_logs` (append-only). Semua kolom siap, **tidak ada migrasi baru** di step ini.
- `worker/lib/db.ts`: `getDb(d1)` → Drizzle; `worker/env.ts`: `AppEnv` sudah mendefinisikan
  `Variables: { userId: string }`, tapi `worker/index.ts` masih `new OpenAPIHono()` tanpa
  generic env — harus diubah ke `new OpenAPIHono<AppEnv>()` agar `c.env` dan `c.get('userId')` bertipe.
- `worker/index.ts`: `/api/health`, `/api/openapi.json`, `/api/docs` sudah lewat `createRoute`.
  Belum ada `onError` konsisten, belum ada middleware.
- `shared/ulid.ts` (+ test), `shared/schemas/health.ts`. Belum ada `shared/errors.ts` dan
  `shared/schemas/auth.ts`.
- `worker/lib/http.ts`, `worker/middleware/`, `worker/features/`, `worker/lib/google.ts`:
  **belum ada** (dibuat di step ini).
- `wrangler.jsonc` belum punya `vars`; `worker-configuration.d.ts` hanya `DB`. `.dev.vars`
  sudah di-`.gitignore`, belum ada.
- Frontend: `src/main.tsx` belum memasang `QueryClientProvider`; `src/lib/api.ts`,
  `src/features/auth/`, `src/stores/` belum ada. `src/routes/__root.tsx` hanya `<Outlet />`.
- `@tanstack/react-query`, `zustand`, `hono` (beserta `hono/cookie`), Web Crypto sudah tersedia.
  **Tidak ada dependency baru** (tanpa `jose`, tanpa auth library).

## Alur auth

```text
Browser                    Worker (/api/auth/google)                 Google
  │ GIS renderButton → id_token (JWT RS256)
  ├─ POST { idToken } ──────▶│
  │                          ├─ fetch JWKS oauth2/v3/certs (cache) ──▶│
  │                          ├─ verify signature, iss, aud, exp
  │                          ├─ upsert users by google_sub (revive deleted_at)
  │                          ├─ insert sessions (token acak 32B → SHA-256 hex disimpan)
  │                          ├─ batch: upsert user + session + audit auth.login
  │◀─ 200 { user } + Set-Cookie seduh_session=token; HttpOnly; Secure; SameSite=Lax ──┤
  │
  ├─ GET /api/auth/me (cookie) ─▶ middleware: cookie → sha256 → lookup sessions (belum expired,
  │                               users.deleted_at IS NULL) → c.set('userId', ...)
  │                               → 200 { user } | 401 UNAUTHENTICATED
  │
  ├─ POST /api/auth/logout ───▶ hapus baris sesi + audit auth.logout + Set-Cookie Max-Age=0
```

Keputusan yang mengikat (dari `decisions.md`):

- Token sesi = 32 byte random (base64url) di cookie; DB hanya menyimpan hash SHA-256 hex
  di `sessions.token_hash`. `id_session` tetap ULID.
- Cookie: nama `seduh_session`, `HttpOnly; Secure; SameSite=Lax; Path=/`, `Max-Age` =
  `SESSION_TTL_DAYS * 86400` (default 30). Sesi expired dihapus *lazy* saat lookup.
- `GOOGLE_CLIENT_ID` bukan rahasia (boleh `vars`), **tidak perlu** `GOOGLE_CLIENT_SECRET`.
- Semua query di-scope `user_id` dari session — tidak pernah dari input client.
- Mutasi (upsert user, buat/hapus sesi) ditulis bersama audit log dalam `db.batch()` yang sama;
  audit tidak boleh memuat token/`id_token`/hash.
- Verifikasi JWT dengan Web Crypto native (RSASSA-PKCS1-v1_5 + SHA-256), tanpa library.

## Langkah

### 1. Env vars & tipe binding

Tambahkan `vars` di [`wrangler.jsonc`](../../wrangler.jsonc):

```jsonc
"vars": {
  "GOOGLE_CLIENT_ID": "",
  "SESSION_TTL_DAYS": "30",
  "APP_URL": "http://localhost:5274"
}
```

- Nilai `vars` di wrangler adalah string. `SESSION_TTL_DAYS` di-parse `Number(...)` di service
  dengan fallback 30 bila kosong/NaN.
- `GOOGLE_CLIENT_ID` asli diisi di `.dev.vars` (lokal) dan di set sebagai `vars`/secret saat
  deploy step 10. Jangan commit nilainya.
- Jalankan `bunx wrangler types` agar `__BaseEnv_Env` di `worker-configuration.d.ts` memuat
  ketiga variabel (`GOOGLE_CLIENT_ID: string; SESSION_TTL_DAYS: string; APP_URL: string;`).
- `worker/env.ts` tetap: `Bindings: Env`, `Variables: { userId: string }`.
- Frontend butuh variabel sendiri (Vite hanya mengekspos `VITE_*`): `.env.local` berisi
  `VITE_GOOGLE_CLIENT_ID=<client id yang sama>` (`.env.local` sudah tertutup pola `*.local`
  di `.gitignore`). Catatan: origin yang didaftarkan di Google Cloud Console adalah
  `http://localhost:5274` (dev) dan domain produksi; bukan `127.0.0.1`.

### 2. Skema bersama `shared/errors.ts` + `shared/schemas/auth.ts`

`shared/errors.ts` — bentuk error konsisten untuk semua endpoint (dipakai juga di step 04+):

```ts
import { z } from 'zod'

export const errorResponseSchema = z.object({
  error: z.object({ code: z.string(), message: z.string() }),
})
export type ErrorResponse = z.infer<typeof errorResponseSchema>
```

`shared/schemas/auth.ts` — kontrak HTTP (camelCase):

```ts
import { z } from 'zod'

export const authUserSchema = z.object({
  id: z.string(),
  email: z.string(),
  name: z.string().nullable(),
})
export const googleLoginRequestSchema = z.object({ idToken: z.string().min(1) })
export const authResponseSchema = z.object({ user: authUserSchema })
```

- `authResponseSchema` dipakai untuk respons `POST /api/auth/google` dan `GET /api/auth/me`.
- Error 401/400 memakai `errorResponseSchema` di `responses` agar Swagger lengkap.
- Tipe respons di frontend diambil dari `z.infer` skema ini, bukan ditulis ulang.

### 3. Verifikasi `id_token` — `worker/lib/google.ts`

Tanpa dependency. Fungsi utama:

```ts
export type GoogleClaims = { sub: string; email: string; name?: string; picture?: string }
export async function verifyGoogleIdToken(
  idToken: string,
  opts: { clientId: string; fetchJwks?: () => Promise<{ keys: JsonWebKey[] }>; now?: number },
): Promise<GoogleClaims>
```

Detail yang wajib:

1. Split `idToken` jadi 3 bagian; decode header & payload dengan base64url (`atob` + padding,
   atau helper `decodeBase64Url`). Tolak bila format salah / `header.alg !== 'RS256'`.
2. Ambil JWKS dari `https://www.googleapis.com/oauth2/v3/certs` (via `fetchJwks` yang bisa
   di-inject untuk test). Cari key dengan `kid` = `header.kid`.
3. Cache JWKS di memori modul (`let cache: { keys; expiresAt }`) — baca `Cache-Control: max-age`
   dari respons (fallback 3600 detik). Bila `kid` tidak ditemukan, refetch **sekali** (rotasi key).
   Cache di level modul aman: 1 isolate Worker, tidak menyimpan data user.
4. `crypto.subtle.importKey('jwk', jwk, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify'])`
   lalu `crypto.subtle.verify(...)` atas `header.payload` (bytes UTF-8). Gagal → tolak.
5. Cek klaim:
   - `iss` ∈ `['accounts.google.com', 'https://accounts.google.com']`
   - `aud` = `clientId` (string; bila array, harus memuat `clientId`)
   - `exp * 1000 > now` (beri toleransi clock skew kecil, mis. 60 detik)
   - `sub` non-kosong; `email` non-kosong; `email_verified === true` (tolak akun Google
     yang emailnya belum terverifikasi)
6. Lempar error domain `INVALID_TOKEN` (bukan `Error` generik) bila salah satu gagal; pesan
   error tidak membocorkan detail kriptografis (cukup `"Invalid Google token"`).

Tulis test kecil `worker/lib/google.test.ts` (`bun test`): generate pasangan kunci RSA via
`crypto.subtle.generateKey` di test, buat JWT RS256 sendiri, panggil
`verifyGoogleIdToken(jwt, { clientId, fetchJwks: async () => ({ keys: [publicJwk] }), now })`.
Kasus: token valid → claims benar; signature diganti → tolak; `aud` salah → tolak;
`exp` lewat → tolak; `email_verified` false → tolak; `kid` tidak dikenal → refetch JWKS
sekali lalu cocokkan. Test memakai import relatif (`./google`).

### 4. Helper cookie, error HTTP, dan audit

`worker/lib/http.ts`:

```ts
export class ApiError extends Error {
  constructor(readonly status: 400 | 401 | 403 | 404 | 409, readonly code: string, message: string) {
    super(message)
  }
}
```

`worker/index.ts` memasang satu `app.onError`:

```ts
app.onError((err, c) => {
  if (err instanceof ApiError) {
    return c.json({ error: { code: err.code, message: err.message } }, err.status)
  }
  console.error(err)
  return c.json({ error: { code: 'INTERNAL', message: 'Internal server error' } }, 500)
})
```

Handler melempar `new ApiError(401, 'UNAUTHENTICATED', '...')`, tanpa try/catch berulang.
(tanpa `ApiError` → 500 + log; jangan bocorkan stack ke client).

`worker/features/audit/service.ts` — **dibuat di step ini** (koreksi kecil terhadap step 02
yang menulis "step 04", karena mutasi pertama sudah ada di auth). Isinya helper
`auditInsert(db, input)` persis seperti di step 02 (mengembalikan query `insert` untuk
dimasukkan ke `db.batch`), ditambah `redact()` yang menghapus key sensitif (`token`,
`tokenHash`, `token_hash`, `idToken`, `id_token`, `password`, `secret`, `cookie`) dari
`before`/`after`/`metadata`. Action yang dipakai di step ini: `auth.login`, `auth.logout`
(`entityType: 'user'` / `'session'`).

### 5. Service auth — `worker/features/auth/service.ts`

Fungsi (semua menerima `db` + `env` yang dibutuhkan, tanpa baca `c.env` sendiri):

- `hashToken(token: string): Promise<string>` — `crypto.subtle.digest('SHA-256', ...)` → hex
  (64 char). Dipakai saat simpan & lookup.
- `createSessionToken()` — 32 byte `crypto.getRandomValues` → base64url (tanpa padding).
- `loginWithGoogle(db, env, claims)` → `{ user, token, maxAgeSec }`:
  1. `select` user by `google_sub` (tanpa filter `deleted_at` — akun soft-deleted harus bisa
     di-revive). Bila ada: `update` `email`, `name`, `deleted_at = null`, `deleted_by = null`,
     `updated_by = id_user`, `updated_at = now`. Bila belum ada: `insert` user dengan
     `id_user = ulid()`, `created_by = updated_by = id_user` (self-FK), timestamps `now`.
  2. Buat token + `token_hash`, `id_session = ulid()`, `expires_at = now + ttl`.
  3. `db.batch([...])` berisi: query upsert/insert user → insert `sessions` → `auditInsert`
     (`auth.login`, metadata `{ provider: 'google' }`). Untuk user baru, statement user harus
     lebih dulu di array batch (FK `sessions.user_id`), D1 mengeksekusi batch berurutan.
  4. `maxAgeSec = ttlDays * 86400`.
  - Efek samping race: dua login bersamaan dengan `google_sub` baru bisa bentrok unique —
    tangkap error unique lalu `select` ulang lalu update (cukup satu retry; jangan sampai login
    gagal karena race kecil).
  - Jangan taruh `id_token`/token/hash di audit.
- `getSessionUser(db, token)`: hash → `select` join `sessions` + `users` by `token_hash`, syarat
  `users.deleted_at IS NULL`. Bila tidak ada / `expires_at <= now`:
  - bila ada tapi expired → `delete` baris sesi yang expired (lazy cleanup), kembalikan `null`;
  - bila tidak ada → `null`.
  Kembalikan `{ userId, idSession, email, name, expiresAt }`.
- `logout(db, token)`: `getSessionUser` (tanpa filter expired; cukup lookup by hash) →
  bila ada `db.batch([delete sessions where token_hash, auditInsert('auth.logout', entityType
  'session', entityId id_session, userId)])`; bila tidak ada → no-op (tetap sukses).

`worker/lib/crypto.ts` (opsional, bila `hashToken`/`createSessionToken` ingin dipakai ulang):
boleh taruh fungsi token di sini, atau langsung di `auth/service.ts` — pilih satu, yang penting
tidak diduplikasi di route/middleware (middleware cukup panggil `getSessionUser` atau helper
hash yang diekspor).

### 6. Middleware sesi — `worker/middleware/session.ts`

```ts
export async function sessionMiddleware(c: Context<AppEnv>, next: Next) {
  // 1. skip route publik (lihat daftar di bawah) → return next()
  // 2. const token = getCookie(c, 'seduh_session') (dari 'hono/cookie')
  // 3. !token → throw ApiError(401, 'UNAUTHENTICATED', 'Authentication required')
  // 4. const user = await getSessionUser(getDb(c.env.DB), token)
  // 5. !user → throw ApiError(401, 'UNAUTHENTICATED', ...)
  // 6. c.set('userId', user.userId); c.set('sessionId', user.idSession); return next()
}
```

- Route publik yang di-skip (exact match, method sesuai):
  `GET /api/health`, `GET /api/openapi.json`, `GET /api/docs`, `POST /api/auth/google`,
  `POST /api/auth/logout`. **`GET /api/auth/me` tetap wajib sesi.**
- Dipasang di `worker/index.ts` sebelum route: `app.use('/api/*', sessionMiddleware)`.
  Docs & health yang terdaftar sesudahnya tetap terlewati lewat skip list.
- `Variables` di `AppEnv` boleh ditambah `sessionId?: string` bila diperlukan, atau cukup
  `userId` (lazy: cukup `userId`; logout cari sesi lewat token).
- Db dibuat per request: `getDb(c.env.DB)` di dalam middleware/service, tidak di level modul.

### 7. Route auth — `worker/features/auth/routes.ts`

Semua lewat `createRoute` + `app.openapi`, sub-app `new OpenAPIHono<AppEnv>()`, path penuh
`/api/auth/...`, di-mount `app.route('/', authRoutes)` di `worker/index.ts`.

1. `POST /api/auth/google`
   - request json `googleLoginRequestSchema`; response 200 `authResponseSchema`, 400/401
     `errorResponseSchema`.
   - handler: `verifyGoogleIdToken(idToken, { clientId: c.env.GOOGLE_CLIENT_ID })` →
     `loginWithGoogle(...)` → `setCookie(c, 'seduh_session', token, { httpOnly: true, secure: true, sameSite: 'Lax', path: '/', maxAge: maxAgeSec })` → `c.json({ user }, 200)`.
   - `user` di respons di-map camelCase: `{ id: id_user, email, name }`; jangan kirim kolom lain.
   - Bila `GOOGLE_CLIENT_ID` kosong → 500/`CONFIG` (jangan terima token tanpa cek aud).
2. `POST /api/auth/logout`
   - baca cookie `seduh_session` (boleh kosong); `logout(db, token)`; `deleteCookie(c, 'seduh_session', { path: '/', secure: true, httpOnly: true, sameSite: 'Lax' })` (atribut sama dengan saat set);
     response 200 `{ ok: true }`. Idempoten.
3. `GET /api/auth/me`
   - middleware sudah memastikan sesi valid; `c.get('userId')` → ambil user (email, name) dari
     DB lewat service (`getUserById(db, userId)`) → `c.json({ user }, 200)`; tanpa sesi 401
     ditangani middleware/`onError`.

Catatan cookie & dev:
- Selalu `Secure` sesuai decisions. Browser modern (Chrome/Firefox) memperlakukan `localhost`
  sebagai secure context dan tetap menerima cookie `Secure` di `http://localhost:5274`.
  Developer yang membuka lewat IP LAN http biasa akan gagal login — pakai `localhost` atau https.
- Untuk `curl` lokal, cookie `Secure` tidak dikirim otomatis lewat http; smoke test eksplisit
  kirim header `Cookie: seduh_session=...`.
- Tidak perlu CORS: dev lewat proxy Vite (same-origin `localhost:5274`) dan produksi satu origin.
  Proxy Vite sudah meneruskan `Set-Cookie`/`Cookie` apa adanya.
- CSRF: `SameSite=Lax` + endpoint mutasi memakai JSON (`Content-Type: application/json`,
  bukan simple request) mencegah form cross-site; tidak perlu token CSRF tambahan di MVP.

### 8. Frontend: Query provider, `apiFetch`, fitur auth, layar login

1. `src/lib/query-client.ts`: `new QueryClient({ defaultOptions: { queries: { retry: 1, staleTime: 30_000 } } })`;
   `src/main.tsx` membungkus `<QueryClientProvider client={queryClient}>`.
2. `src/lib/api.ts`:
   ```ts
   export class ApiError extends Error { constructor(readonly status: number, readonly code: string, message: string) { ... } }
   export async function apiFetch<T>(path: string, init: RequestInit = {}): Promise<T>
   ```
   - `base '/api'`, `credentials: 'include'`, set `Content-Type: application/json` bila ada body,
     parse JSON, non-2xx → `ApiError(status, body.error.code, body.error.message)`.
   - 401 pada selain `/auth/google` → set cache sesi jadi `null`
     (`queryClient.setQueryData(['auth', 'me'], null)`) supaya UI langsung pindah ke layar login.
   - Tidak ada `fetch` mentah di komponen.
3. `src/features/auth/api.ts`: `loginGoogle(idToken)` (`POST /api/auth/google`),
   `fetchMe()` (`GET /api/auth/me` — 401 diperlakukan sebagai `null`, bukan error),
   `logout()` (`POST /api/auth/logout`). Tipe `AuthUser` dari `shared/schemas/auth.ts`.
4. `src/features/auth/hooks/useSession.ts` (TanStack Query, key `['auth', 'me']`):
   - `useSession()` → `{ user, isLoading }` (query `staleTime: Infinity`-ish; 401 → `null`);
   - `useLogin()` → mutation: `loginGoogle` → `queryClient.setQueryData(['auth','me'], data.user)`;
   - `useLogout()` → mutation: `logout()` → `setQueryData(['auth','me'], null)` + `queryClient.clear()`.
5. `src/features/auth/components/GoogleSignInButton.tsx`:
   - load script GIS sekali (`https://accounts.google.com/gsi/client`, promise guard di
     level modul); `google.accounts.id.initialize({ client_id: import.meta.env.VITE_GOOGLE_CLIENT_ID, callback: ({ credential }) => login.mutate(credential) })`;
     `renderButton(ref, { theme: 'outline', size: 'large', text: 'signin_with', shape: 'pill' })`.
   - deklarasi tipe minimal untuk `window.google` (atau `declare global` di file ini).
   - Tampilkan pesan error (dari `ApiError.message`) bila login gagal; loading state saat mutasi.
   - Alternatif lebih sederhana: tambahkan `<script src="https://accounts.google.com/gsi/client" async defer>`
     di `index.html`; pilih salah satu (disarankan dynamic load agar tidak memblokir first paint).
6. `src/routes/__root.tsx` — gerbang login (sementara sampai AppShell di step 05):
   - `useSession()` → `isLoading` tampilkan placeholder; `user == null` tampilkan layar login
     (judul Seduh, tombol Google, teks singkat); `user != null` tampilkan header minimal
     (nama/email + tombol "Keluar" memanggil `useLogout`) dan `<Outlet />`.
   - Semua route app otomatis terlindungi karena cek di root; tidak ada route publik lain
     selain layar login.
   - Gunakan token desain step 01a (`bg-cream`, `text-espresso`, `font-display`, `bg-paper`,
     `border-line`, `shadow-card`, dst.); tombol aksi minimal `h-12`.
7. `src/stores/` belum perlu auth store: status sesi adalah server state → cukup TanStack Query
   (`['auth','me']`). Tambahkan Zustand hanya bila ada konsumen non-query yang butuh (mis.
   toast/offline); jangan buat store duplikat.

## Verifikasi

1. `bun run typecheck` dan `bun run build` sukses (termasuk `worker-configuration.d.ts` baru).
2. `bun run test` sukses: test `shared/ulid.test.ts` + `worker/lib/google.test.ts`.
3. Tanpa sesi:
   - `curl -i http://127.0.0.1:8787/api/auth/me` → `401` body `{"error":{"code":"UNAUTHENTICATED",...}}`.
   - `curl -i http://127.0.0.1:8787/api/health` → `200`.
   - `curl -i http://127.0.0.1:8787/api/openapi.json` → memuat `/api/auth/google`,
     `/api/auth/logout`, `/api/auth/me`; Swagger `/api/docs` tampil.
4. Token invalid:
   `curl -i -X POST http://127.0.0.1:8787/api/auth/google -H 'content-type: application/json' -d '{"idToken":"bukan-token"}'`
   → `401` `{"error":{"code":"INVALID_TOKEN",...}}`; tidak ada baris baru di `users`/`sessions`.
5. Browser (`http://localhost:5274`): buka → layar login → tombol Google tampil → login →
   masuk ke `/`; reload tetap login; DevTools → cookie `seduh_session` `HttpOnly`, `Secure`,
   `SameSite=Lax`, `Path=/`, `Max-Age=2592000`; `GET /api/auth/me` 200.
6. Logout: klik "Keluar" → cookie hilang → `GET /api/auth/me` 401 → layar login tampil.
7. DB lokal:
   - `bun run db:sql:local "SELECT id_user, google_sub, email, name, created_at, deleted_at FROM users"`
     menunjukkan user hasil login;
   - `bun run db:sql:local "SELECT id_session, user_id, length(token_hash), expires_at FROM sessions"`
     menunjukkan `token_hash` 64 char hex (bukan token asli), `expires_at` ≈ now + 30 hari;
   - `bun run db:sql:local "SELECT action, entity_type, entity_id, metadata FROM audit_logs ORDER BY created_at"`
     memuat `auth.login` dan `auth.logout`, tanpa token/`id_token`/hash.
8. Hapus baris sesi (atau set `expires_at` ke masa lalu) lewat `db:sql:local` → `GET /api/auth/me`
   menjadi 401 dan baris sesi expired terhapus saat lookup (lazy cleanup).
9. Soft-delete user (`UPDATE users SET deleted_at = ...`) lalu login ulang dengan Google yang
   sama → user di-revive (`deleted_at` NULL) dan sesi baru dibuat; sesi lama tidak berlaku lagi.
10. `bun run lint` 0 error; tidak ada `fetch` mentah di komponen.

## Acceptance checklist

- [x] `wrangler.jsonc` `vars`: `GOOGLE_CLIENT_ID`, `SESSION_TTL_DAYS`, `APP_URL`; `wrangler types` diperbarui; `.dev.vars`/`.env.local` tidak ter-commit
- [x] `shared/errors.ts` + `shared/schemas/auth.ts` mengunci kontrak `{ user: { id, email, name } }` dan bentuk error
- [x] `worker/lib/google.ts`: verifikasi RS256 via Web Crypto + JWKS cache (fetch ulang saat `kid` baru), cek `iss`/`aud`/`exp`/`email_verified`/`sub`, test `bun test` lulus
- [x] `POST /api/auth/google`: verifikasi token → upsert user by `google_sub` (revive soft delete) → insert `sessions` (token acak 32B, simpan hash SHA-256) → audit `auth.login` dalam satu `db.batch()` → set cookie `seduh_session` (`HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age`)
- [x] Middleware `worker/middleware/session.ts`: cookie → hash → lookup sesi belum expired + user tidak soft-deleted → `c.set('userId', ...)`; tidak ada → 401 `UNAUTHENTICATED`; cleanup sesi expired lazy
- [x] Route publik tepat: `/api/health`, `/api/openapi.json`, `/api/docs`, `/api/auth/google`, `/api/auth/logout`; `/api/auth/me` dan seluruh `/api/*` lain wajib sesi
- [x] `POST /api/auth/logout`: hapus sesi + audit `auth.logout` + hapus cookie; idempoten
- [x] `GET /api/auth/me`: 200 `{ user }` dengan sesi valid; 401 tanpa sesi
- [x] Tidak ada `id_token`, token sesi, `token_hash` di log/audit/respons; error konsisten `{ error: { code, message } }`
- [x] Frontend: `QueryClientProvider`, `src/lib/api.ts` (`credentials: 'include'`, `ApiError`, 401 → cache sesi null), `src/features/auth/` (api, hooks, tombol GIS), layar login di `__root.tsx` + tombol keluar
- [x] `bun run typecheck`, `bun run build`, `bun run test`, `bun run lint` sukses
- [x] Tidak ada route CRUD resep/beans/grinders/logs (masuk step 04+)

## Di luar scope step ini

- CRUD resep, step, duplicate (step 04) dan seluruh fitur produk lain
- Provider login lain / magic link / refresh token / manajemen multi-device sesi
- Rotasi sesi, remember-me, rate limiting login
- Halaman profil / ganti nama / avatar (media lewat `files`, step 07)
- CORS khusus API cross-origin (tidak perlu: satu origin dev via proxy & produksi)
- Remote deploy, `GOOGLE_CLIENT_ID` produksi, pendaftaran domain di Google Cloud Console (step 10)
- PWA/offline untuk layar login (step 06)
