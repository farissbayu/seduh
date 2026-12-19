# Product Requirements Document (PRD) — Seduh

**Nama Produk:** Seduh  
**Tagline:** V60 Manual Brew Journal & Recipe Manager  
**Platform:** Progressive Web App (PWA) — Mobile-First  
**Versi Dokumen:** 1.0 (MVP)  
**Status:** Draft

---

## 1. Latar Belakang & Masalah

Banyak _home brewer_ dan penggemar _specialty coffee_ (khususnya V60) mengalami kesulitan berikut:

1. **Lupa resep terbaik (_dial-in_):** Sulit mengingat kombinasi _grind size_, suhu air, rasio, dan waktu seduh yang menghasilkan rasa paling enak dari biji kopi tertentu.
2. **Aplikasi yang ada terlalu rumit:** Sebagian besar aplikasi jurnal kopi dipenuhi parameter teknis berlebihan sehingga malas digunakan setiap pagi.
3. **Standar _grind size_ tidak konsisten:** Istilah subjektif seperti _medium-fine_ berbeda jauh antar merek grinder. Pengguna butuh pencatatan presisi (jumlah klik/rotasi/mikron) sekaligus label umum agar resep tetap mudah dipahami orang lain.
4. **Manajemen stok & _resting time_ manual:** Pengguna sering lupa sudah berapa hari sejak tanggal _roasting_ (`H+X`) atau berapa gram sisa biji kopi di rumah.

**Solusi:** Membangun **Seduh**, PWA _offline-first_ yang ringan, cepat, estetik, dan siap dipakai tepat di samping timbangan saat menyeduh.

---

## 2. Target Pengguna

1. **Home Brewer Pemula–Menengah:** Ingin panduan pour V60 _step-by-step_ yang jelas agar konsisten saat menyeduh (timer sudah ada di timbangan mereka).
2. **Coffee Enthusiast (Multi-Grinder):** Memiliki lebih dari satu grinder dan banyak koleksi _beans_ lokal, butuh pencatatan presisi per klik dan manajemen inventori.
3. **Komunitas Kopi:** Ingin berbagi resep Hot maupun Japanese Iced Coffee dengan format yang mudah dibaca dan di-_scale_ ulang.

---

## 3. Tech Stack & Arsitektur

| Layer                         | Teknologi                      | Keterangan                                                                      |
| :---------------------------- | :----------------------------- | :------------------------------------------------------------------------------ |
| **Runtime & Package Manager** | **Bun**                        | _Fast package manager_, _script runner_, dan _local dev_                        |
| **Frontend Framework**        | **React + Vite**               | SPA ringan dengan dukungan plugin PWA (`vite-plugin-pwa`)                       |
| **Routing**                   | **TanStack Router**            | _Type-safe routing_ dengan dukungan _file-based routing_                        |
| **Styling & UI Kit**          | **Tailwind CSS + shadcn/ui**   | Komponen aksesibel, _customizable_, dan tema _warm espresso & cream_            |
| **Backend API**               | **Hono**                       | _Edge-first framework_ super ringan yang jalan di **Cloudflare Workers**        |
| **Database**                  | **Cloudflare D1**              | SQLite serverless untuk data relasional (users, grinders, beans, recipes, logs) |
| **Object Storage**            | **Cloudflare R2**              | Penyimpanan foto kemasan biji kopi & _brew card_ (_zero egress fee_)            |
| **Offline-First / Sync**      | **Service Worker + IndexedDB** | Cache _app shell_ & antrean draf log saat sinyal lemah                          |

---

## 4. Fitur Inti (MVP Scope)

### 4.1 Manajemen Equipment (`Grinders`)

- Pengguna dapat menambah, mengubah, dan menghapus daftar grinder yang dimiliki (multi-grinder).
- Atribut grinder: Nama/merek (mis. _Comandante C40_, _Timemore C2_), tipe burr (`conical` / `flat`), format pengaturan default (`click`, `rotation.click`, `dial`, `micron`), dan penanda grinder utama.

### 4.2 Inventori Biji Kopi (`Beans`)

- CRUD data biji kopi: Nama kopi, _roastery_, origin, proses (`Washed`, `Natural`, `Honey`, `Anaerobic`, dll.), varietas, dan _tasting notes_.
- **Foto Kemasan:** Upload gambar langsung ke Cloudflare R2.
- **Kesegaran (_Resting Time_):** Input tanggal _roasting_ dan tampilkan umur otomatis (`H+X sejak roast`).
- **Stok Otomatis:** Input berat awal (gram); sisa stok otomatis berkurang setiap kali pengguna menyimpan _brew log_ dengan biji tersebut.
- Status biji: `active`, `rested`, `finished`.

### 4.3 Model Resep (`Recipes`) & Auto-Scale

- Mendukung 2 mode seduh:
    - **Hot Brew:** `dose_g`, `water_g`, `water_temp_c`.
    - **Japanese Iced Coffee:** `dose_g`, `water_g` (air panas), `ice_g` (es batu), `water_temp_c`.
- **Dual Grind Size System:**
    - `grind_label` (umum): `Extra Fine`, `Fine`, `Medium-Fine`, `Medium`, `Medium-Coarse`, `Coarse`.
    - `grind_setting` (presisi): String/angka spesifik grinder (contoh: `24`, `1.5.2`, `600µm`).
- **Auto-Scale Kalkulator:** Slider/input berat kopi yang secara otomatis mengalikan takaran air panas, es batu, dan seluruh target air di setiap _step_ pour secara proporsional.
- **Duplicate / Clone Recipe:** Salin resep lama untuk memudahkan eksperimen _dial-in_.

### 4.4 Panduan Pour Step-by-Step (tanpa Timer)

- Tahapan seduh terstruktur (`recipe_steps`): Label (_Blooming_, _Pour 1_, _Pour 2_, _Drawdown_), rentang waktu referensi (`start_sec` – `end_sec`), target air kumulatif (`target_water_g`), dan catatan instruksi singkat.
- Indikator visual _step_ aktif dan _step_ selesai saat pengguna mengikuti panduan; kontrol _Start / Pause / Reset_ dan timer tidak disediakan karena pengguna memakai timer pada timbangan.
- Tidak ada suara _beep_ / _haptic_ (fitur timer dihapus).

### 4.5 Brew Logger (Catatan Hasil Seduhan)

- Menyimpan hasil aktual dari seduhan (terpisah dari template resep):
    - Total waktu selesai aktual (_actual finish time_).
    - Rating (1–5 bintang).
    - Evaluasi rasa sederhana (slider: _Terlalu Asam ↔ Seimbang ↔ Terlalu Pahit_).
    - Catatan pribadi & rencana perubahan untuk seduhan berikutnya.

---

## 5. Struktur Database (Cloudflare D1 / SQLite)

```sql
-- Pengguna
CREATE TABLE users (
  id TEXT PRIMARY KEY,
  email TEXT UNIQUE NOT NULL,
  name TEXT,
  created_at INTEGER NOT NULL
);

-- Daftar Grinder (Multi-Grinder)
CREATE TABLE grinders (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  name TEXT NOT NULL,
  burr_type TEXT CHECK(burr_type IN ('conical', 'flat')),
  setting_unit TEXT DEFAULT 'click', -- click | rotation | dial | micron
  is_primary INTEGER DEFAULT 0,
  created_at INTEGER NOT NULL
);

-- Inventori Biji Kopi
CREATE TABLE beans (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  name TEXT NOT NULL,
  roastery TEXT,
  origin TEXT,
  process TEXT,
  tasting_notes TEXT,
  roast_date TEXT, -- YYYY-MM-DD
  initial_weight_g REAL NOT NULL,
  remaining_weight_g REAL NOT NULL,
  image_key TEXT, -- R2 object key
  status TEXT DEFAULT 'active', -- active | rested | finished
  created_at INTEGER NOT NULL
);

-- Resep V60
CREATE TABLE recipes (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  grinder_id TEXT REFERENCES grinders(id),
  title TEXT NOT NULL,
  brew_mode TEXT CHECK(brew_mode IN ('hot', 'ice')) NOT NULL,
  dose_g REAL NOT NULL,
  water_g REAL NOT NULL,
  ice_g REAL DEFAULT 0,
  water_temp_c INTEGER,
  grind_label TEXT, -- Medium-Fine, Medium, dll
  grind_setting TEXT, -- 24, 1.5.2, dll
  dripper TEXT DEFAULT 'Hario V60',
  created_at INTEGER NOT NULL
);

-- Tahapan Pour Resep
CREATE TABLE recipe_steps (
  id TEXT PRIMARY KEY,
  recipe_id TEXT NOT NULL REFERENCES recipes(id) ON DELETE CASCADE,
  step_order INTEGER NOT NULL,
  label TEXT NOT NULL,
  start_sec INTEGER NOT NULL,
  end_sec INTEGER NOT NULL,
  target_water_g REAL NOT NULL,
  note TEXT
);

-- Log Hasil Seduhan Aktual
CREATE TABLE brew_logs (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  recipe_id TEXT REFERENCES recipes(id),
  bean_id TEXT REFERENCES beans(id),
  grinder_id TEXT REFERENCES grinders(id),
  dose_g REAL NOT NULL,
  water_g REAL NOT NULL,
  ice_g REAL DEFAULT 0,
  grind_setting TEXT,
  actual_time_sec INTEGER,
  rating REAL,
  taste_balance INTEGER, -- -2 (asam) s/d +2 (pahit)
  notes TEXT,
  brewed_at INTEGER NOT NULL
);
```

---

## 6. Rancangan Route & API Endpoint

### Frontend Routes (TanStack Router)

- `/` — **Beranda:** Ringkasan seduhan pagi, stok kopi, dan 5 log seduhan terakhir.
- `/recipes` — **Resep:** Daftar resep, toggle Hot/Ice, filter, dan fitur _Auto-Scale_.
- `/recipes/$id` — **Detail Resep:** Edit tahapan _step_, tombol duplikat resep, dan panduan pour _step-by-step_.
- `/beans` — **Inventori:** Daftar biji kopi (`H+X` & sisa gram) serta manajemen multi-grinder.

### Backend API (Hono on Cloudflare Workers)

- `GET /api/beans` & `POST /api/beans` — Kelola inventori kopi.
- `POST /api/upload` — Upload foto kemasan ke Cloudflare R2 (_return_ `image_key`).
- `GET /api/grinders` & `POST /api/grinders` — Kelola multi-grinder.
- `GET /api/recipes` & `POST /api/recipes` — Ambil & simpan resep beserta `recipe_steps`.
- `POST /api/logs` — Simpan hasil seduhan sekaligus **kurangi `remaining_weight_g`** pada tabel `beans`.

---

## 7. Non-Functional Requirements

- **Performa:** Waktu muat awal (_First Contentful Paint_) < 1.5 detik di jaringan 4G.
- **Offline-First:** Aplikasi tetap dapat membuka resep tersimpan dan melihat panduan pour meskipun tidak ada koneksi internet.
- **Aksesibilitas Layar Bar:** Kontras teks tinggi dan ukuran teks target air/step besar agar mudah dibaca sekilas saat tangan basah atau memegang _kettle_.
