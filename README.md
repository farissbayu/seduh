# Seduh

V60 Manual Brew Journal & Recipe Manager — PWA mobile-first (dan desktop responsif) untuk mencatat resep, biji kopi, grinder, dan hasil seduhan. Tanpa fitur timer (memakai timer timbangan).

## Stack

- Bun + Vite + React 19 + TypeScript
- TanStack Router (file-based) + TanStack Query + Zustand
- Tailwind CSS v4 + shadcn/ui (tema warm espresso & cream)
- Hono + `@hono/zod-openapi` (docs di `/api/docs`)
- Cloudflare Workers + D1 + Drizzle ORM + R2 (slice berikutnya)

## Menjalankan

Prasyarat: Bun ≥ 1.4.

```bash
bun install
bun run dev        # wrangler dev (API :8787) + vite (web :5274) sekaligus
```

- Web: <http://localhost:5274>
- API: <http://127.0.0.1:8787/api/health>
- Swagger UI: <http://127.0.0.1:8787/api/docs> (spesifikasi: `/api/openapi.json`)

Script lain:

```bash
bun run typecheck
bun run lint
bun run build
bun run deploy     # build + wrangler deploy
```

> Catatan sandbox: bila `wrangler` gagal menulis `~/.config/.wrangler`, jalankan dengan
> `XDG_CONFIG_HOME` yang bisa ditulis.

## Struktur

```text
src/        React SPA (routes TanStack, features per fitur, components/ui shadcn)
worker/     Hono API untuk Cloudflare Workers
shared/     kode bersama frontend & worker (konstanta, ULID, skema zod)
migrations/ migrasi D1 (drizzle-kit)
docs/       PRD, keputusan, dan rencana step (mulai dari docs/steps/00-overview.md)
design/     referensi visual statis (read-only)
```

## Dokumen

- [PRD](docs/prd.md)
- [Keputusan teknis](docs/decisions.md)
- [Rencana implementasi](docs/steps/00-overview.md)
- [Guideline arsitektur](docs/steps/01b-guideline-architecture.md)
