# 01a — Inisiasi Desain Sistem

Tujuan step ini: memindahkan design system dari `design/` (referensi visual statis) ke kode app —
token warna, tipografi, radius, shadow — sebagai CSS variables Tailwind v4 + variabel semantik shadcn/ui.
**Belum ada komponen/halaman fitur.**

Referensi:

- [`design/index.html`](../../design/index.html) — galeri token, tipografi, komponen, aturan desain.
- [`design/assets/theme.js`](../../design/assets/theme.js) — definisi token warna/font/shadow asli.
- [`design/assets/theme.css`](../../design/assets/theme.css) — base style (range slider, font smoothing).
- [`design/screens/`](../../design/screens/) — 6 layar acuan (home, recipes, recipe-detail, recipe-new, beans, brew-log).
- [`docs/prd.md`](../prd.md) §7 (NFR aksesibilitas), [`docs/decisions.md`](../decisions.md).

`design/` tetap jadi referensi read-only; **source of truth runtime ada di [`src/index.css`](../../src/index.css)**.
Jangan import file dari `design/`.

## Konsep tema

"Warm espresso & cream", mobile-first + responsif desktop, light-only (desain belum punya varian dark).
Brand token dipakai langsung di class Tailwind (`bg-cream`, `font-display`, `shadow-card`),
variabel semantik shadcn (`--primary`, `--muted-foreground`, dst.) dipetakan ke token brand agar komponen shadcn ikut bertema.

## Token warna

| Token | Hex | Peran di desain | Kelas Tailwind |
| :--- | :--- | :--- | :--- |
| cream | `#FAF6EF` | background halaman | `bg-cream` |
| paper | `#FFFDF9` | surface / card / input | `bg-paper` |
| sand | `#EFE5D8` | subtle fill, ghost button, track segmented | `bg-sand` |
| line | `#E3D7C8` | border, divider | `border-line` |
| espresso | `#2B1B12` | primary ink, tombol primary, kartu rekomendasi | `bg-espresso text-espresso` |
| espresso-700 | `#3D2A1E` | hover tombol primary | `bg-espresso-700` |
| caramel | `#B46A3C` | accent, focus ring | `ring-caramel` |
| caramel-600 | `#9C5A32` | accent hover | `text-caramel-600` |
| caramel-700 | `#874A26` | accent teks link/eyebrow | `text-caramel-700` |
| muted | `#7B6B5D` | teks sekunder / metadata | `text-muted-foreground` (lihat catatan konflik) |
| sage / sage-soft | `#55785D` / `#E7EFE7` | status siap seduh / aktif | `text-sage bg-sage-soft` |
| honey / honey-soft | `#9A6E22` / `#F7EEDD` | warning, hampir habis, resting | `text-honey bg-honey-soft` |
| ice / ice-soft | `#3F6F8A` / `#E5EEF3` | mode Japanese Iced | `text-ice bg-ice-soft` |
| brick / brick-soft | `#A84435` / `#F7E7E3` | habis, destructive/error | `text-brick bg-brick-soft` |
| backdrop | `#E8DFD3` | latar luar frame mobile di galeri/desktop | `bg-backdrop` |

Aturan status: **warna + kata** (tidak warna saja) — lihat `design/index.html` bagian badge status.

## Tipografi

| Peran | Font | Dipakai untuk |
| :--- | :--- | :--- |
| display | **Fraunces** (variable, 500–700) | judul layar, nama resep, angka besar (dose, air, suhu) |
| sans | **Plus Jakarta Sans** (variable, 400–700) | body, label, tombol, metadata |

- Micro label: uppercase, `tracking-[0.18em]`–`[0.2em]`, 10–11px, `font-semibold`.
- Self-host lewat `@fontsource-variable/fraunces` + `@fontsource-variable/plus-jakarta-sans` (bukan Google Fonts CDN — alasan offline-first). Ganti `@fontsource-variable/geist` yang terpasang saat scaffold.
- Angka metrik pakai `tabular-nums`.

## Radius, shadow, spacing

| Token | Nilai | Kelas |
| :--- | :--- | :--- |
| radius-card | 24px (`1.5rem`) | `rounded-card` |
| radius-hero | 28px (`1.75rem`) | `rounded-hero` |
| radius-input | 16px (`1rem`) | `rounded-input` (= `rounded-2xl`) |
| pill | 9999px | `rounded-full` |
| shadow-card | `0 1px 2px rgba(43,27,18,.04), 0 8px 24px -16px rgba(43,27,18,.18)` | `shadow-card` |
| shadow-frame | `0 0 60px rgba(43,27,18,.12)` | `shadow-frame` |

Layout responsif (lihat `design/screens/*.html` terbaru):
- **Mobile (< `lg`)**: konten `max-w-[430px] mx-auto` `px-5`, bottom nav 3 tab fixed (`bg-cream/90 backdrop-blur`, safe-area padding), aksi utama sticky bawah dengan `pb-28` (112px).
- **Desktop (`lg:`)**: sidebar kiri `w-64` `bg-paper` border kanan berisi brand + 3 nav + kartu status offline; konten `lg:max-w-6xl lg:px-10 lg:pt-10`, grid `lg:grid-cols-3` (konten utama `lg:col-span-2` + panel samping), mobile header & bottom nav `lg:hidden`.
- Tinggi tombol minimum 48px (`h-12` di desain, `h-11` untuk tombol sekunder di desktop).
Tidak ada kontrol timer — angka waktu di step hanya referensi statis.

## Langkah implementasi

### 1. Dependensi font

```bash
bun remove @fontsource-variable/geist
bun add @fontsource-variable/fraunces @fontsource-variable/plus-jakarta-sans
```

### 2. Tulis ulang `src/index.css`

Ganti isi `src/index.css` (hasil `shadcn init`) dengan struktur berikut — pertahankan blok `@theme inline` milik shadcn, ubah nilainya:

```css
@import "tailwindcss";
@import "tw-animate-css";
@import "shadcn/tailwind.css";
@import "@fontsource-variable/fraunces";
@import "@fontsource-variable/plus-jakarta-sans";

@custom-variant dark (&:is(.dark *));

@theme {
  /* brand colors — dari design/assets/theme.js */
  --color-cream: #FAF6EF;
  --color-paper: #FFFDF9;
  --color-sand: #EFE5D8;
  --color-line: #E3D7C8;
  --color-espresso: #2B1B12;
  --color-espresso-700: #3D2A1E;
  --color-caramel: #B46A3C;
  --color-caramel-600: #9C5A32;
  --color-caramel-700: #874A26;
  --color-sage: #55785D;
  --color-sage-soft: #E7EFE7;
  --color-honey: #9A6E22;
  --color-honey-soft: #F7EEDD;
  --color-ice: #3F6F8A;
  --color-ice-soft: #E5EEF3;
  --color-brick: #A84435;
  --color-brick-soft: #F7E7E3;
  --color-backdrop: #E8DFD3;

  --font-sans: 'Plus Jakarta Sans Variable', system-ui, sans-serif;
  --font-display: 'Fraunces Variable', Georgia, serif;

  --shadow-card: 0 1px 2px rgba(43, 27, 18, 0.04), 0 8px 24px -16px rgba(43, 27, 18, 0.18);
  --shadow-frame: 0 0 60px rgba(43, 27, 18, 0.12);

  --radius-card: 1.5rem;
  --radius-hero: 1.75rem;
  --radius-input: 1rem;
}

@theme inline {
  /* blok bawaan shadcn dipertahankan, ganti dua baris font/heading jadi: */
  --font-sans: var(--font-sans);
  --font-heading: var(--font-display);
  /* ... variabel --color-* shadcn lainnya tetap ... */
}

:root {
  --background: #FAF6EF;          /* cream */
  --foreground: #2B1B12;          /* espresso */
  --card: #FFFDF9;                /* paper */
  --card-foreground: #2B1B12;
  --popover: #FFFDF9;
  --popover-foreground: #2B1B12;
  --primary: #2B1B12;             /* espresso */
  --primary-foreground: #FAF6EF;  /* cream */
  --secondary: #EFE5D8;           /* sand */
  --secondary-foreground: #2B1B12;
  --muted: #EFE5D8;               /* surface muted = sand */
  --muted-foreground: #7B6B5D;    /* teks sekunder */
  --accent: #EFE5D8;
  --accent-foreground: #2B1B12;
  --destructive: #A84435;         /* brick */
  --destructive-foreground: #FAF6EF;
  --border: #E3D7C8;              /* line */
  --input: #E3D7C8;
  --ring: #B46A3C;                /* caramel */
  --radius: 1rem;
  /* --chart-* dan --sidebar-* dibiarkan default shadcn sampai benar-benar dipakai */
}
```

Catatan penting:

- **Hapus blok `.dark { ... }`** — desain hanya light. `@custom-variant dark` tetap dipertahankan agar kelas `dark:` bawaan komponen shadcn tidak aktif saat OS dark mode.
- **Konflik nama `muted`**: shadcn memakai `--muted` untuk *surface* dan `text-muted-foreground` untuk teks sekunder. Di desain, `muted` (`#7B6B5D`) adalah teks. Jangan definisikan `--color-muted` sebagai hex di `@theme`; gunakan `text-muted-foreground`. Contoh konversi: `text-muted` (desain) → `text-muted-foreground` (app), `bg-paper` → `bg-card` (atau tetap `bg-paper`).
- Di `@theme inline` tambahkan `--font-display` bila `font-display` belum menghasilkan utility; cek dengan `grep font-display` di build.
- Tambahkan aturan base dari `design/assets/theme.css` seperlunya: `-webkit-tap-highlight-color: transparent`, font smoothing, `.range` / `.no-scrollbar` nanti saat komponen slider dipakai (jangan dipindah sekarang jika belum ada pemakai — YAGNI).

### 3. Pakai token di placeholder `/`

`src/routes/index.tsx` (dan `src/routes/__root.tsx`) memakai token untuk bukti visual:
`bg-cream text-espresso font-display` pada judul dan `font-sans` pada body; tidak perlu halaman baru.

### 4. Komponen shadcn

`button.tsx` yang ada tetap dipakai; pemetaan semantik di atas membuat `variant="default"` otomatis espresso/cream. Komponen lain ditambah lewat `bunx shadcn@latest add <component>` saat step UI membutuhkannya — jangan install semua sekarang.

## Verifikasi

1. `bun run typecheck` dan `bun run build` sukses.
2. `bun run dev` → `/` tampil dengan background cream, judul Fraunces, body Plus Jakarta Sans (cek computed font di devtools; font tidak request ke Google Fonts).
3. Utility brand resolve: `bg-cream`, `bg-paper`, `bg-sand`, `text-espresso`, `text-muted-foreground`, `bg-sage-soft`, `text-sage`, `bg-honey-soft`, `bg-ice-soft`, `bg-brick-soft`, `border-line`, `ring-caramel`, `font-display`, `shadow-card`, `rounded-card`, `rounded-hero`.
4. Bandingkan sampel kecil dengan `design/index.html` (warna, font, radius).
5. Tidak ada import/URL `fonts.googleapis.com` di output `dist/`.

## Acceptance checklist

- [x] `@fontsource-variable/geist` dihapus, Fraunces + Plus Jakarta Sans terpasang & di-import di `src/index.css`
- [x] token brand (`cream`, `paper`, `sand`, `line`, `espresso`, `espresso-700`, `caramel` 600/700, `sage`, `honey`, `ice`, `brick` + soft, `backdrop`) ada di `@theme`
- [x] variabel semantik shadcn (`--background` … `--ring`, `--radius`) dipetakan ke token brand di `:root`
- [x] blok `.dark` dihapus; tema light-only
- [x] `font-display` (Fraunces) & `font-sans` (Plus Jakarta Sans) terpakai di `/`
- [x] `bun run build` sukses, tidak ada request font eksternal

## Di luar scope step ini

- Varian dark mode (belum ada desainnya)
- Komponen UI baru (Badge, Card, Input, Segmented, Slider, BottomNav) — dibuat di step UI sesuai kebutuhan
- Halaman `/design` gaya-galeri — `design/index.html` sudah cukup sebagai acuan
- Animasi/transisi khusus
