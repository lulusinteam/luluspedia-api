# PRD — Autentikasi Email + OTP (tanpa password)

Status: **diimplementasi (revisi 3)** · Scope: `luluspedia-api` + `lulusin-client`

Revisi 2 (2026-11-30): tambah **import user dari CSV** (§11), **desain email OTP** (§7.5, preview `docs/assets/otp-email-preview.html`), spesifikasi state UI OTP (§7.6), dan perbaikan hasil review (§0).

## 0. Hasil review revisi 1

Yang diubah di plan ini karena revisi 1 punya celah:

| # | Temuan | Perbaikan |
|---|---|---|
| R1 | User `Inactive` otomatis jadi `Active` saat OTP sukses, sehingga admin tidak bisa menonaktifkan user. | **Diputuskan (2026-11-30):** user `Inactive` tetap boleh login OTP (kepemilikan email sudah terbukti), status **tidak diubah** (tetap `Inactive`). Konsekuensi yang diterima: status `Inactive` tidak lagi memblokir login. |
| R2 | Response `otp/request` berisi `isNewUser` → siapa pun bisa cek email mana yang terdaftar (enumeration). | `isNewUser` hanya ada di response `otp/verify`. |
| R3 | Dua `verify` paralel dengan kode benar bisa sama-sama lolos dan membuat 2 session. | Consume atomik: `UPDATE auth_otps SET consumed_at=now() WHERE id=$1 AND consumed_at IS NULL RETURNING id`; `attempts` dinaikkan dengan `attempts = attempts + 1`, bukan read-modify-write. |
| R4 | Batas tebakan: 5 percobaan × 5 OTP / 15 menit = 2.400 tebakan/hari per email (~0,24%/hari, ~7%/bulan untuk satu target yang diserang terus). | Tambah batas **20 verifikasi gagal / email / 24 jam** → `429 otpLocked` sampai jendela lewat (dihitung dari `SUM(attempts)` di `auth_otps`). Peluang tebak turun ke ~0,002%/hari. |
| R5 | SMTP gagal setelah baris OTP di-insert → user kena cooldown 60 detik tanpa pernah dapat email. | Insert → kirim; jika kirim gagal, baris dihapus dan balas `503 mailSendFailed`. |
| R6 | `ApiException` tidak punya helper 429; `translateBEError` di client belum menangani 429. | Tambah `ApiException.tooManyRequests()`; client menampilkan pesan 429 di `helperText` field email/OTP. |
| R7 | Form admin "Add New User" (`UserFormPage`) dan `CreateUserDto` masih mewajibkan `password` (`@MinLength(6)`). Dengan passwordless, admin tidak bisa membuat user tanpa mengarang password. | Field `password` dihapus dari form dan DTO admin; `users.service.create` tidak lagi meng-hash password. |
| R8 | §11 lama menyebut `first_name`/`last_name` "sekarang nullable". Kolom itu **sudah** nullable di entity. | Diperjelas: tidak ada migration untuk `users`. |
| R9 | Template email yang ada (`activation.hbs`) memakai biru `#0ea5e9`, bukan warna app (`lulusin-500 #1e4bd2`). | `otp.hbs` memakai token tema client (§7.5). Template lain di luar scope. |
| R10 | Email tidak dinormalisasi secara eksplisit di endpoint OTP. | DTO OTP memakai `lowerCaseTransformer` + trim, sama dengan `CreateUserDto`. |

## 1. Latar belakang

Autentikasi saat ini memakai email + password (bcrypt) dengan alur register → email konfirmasi link → login password, plus forgot/reset password. Itu menambah friksi (harus ingat password, harus konfirmasi email lewat link) dan menyisakan permukaan serangan (credential stuffing, password reset abuse).

Kita ganti ke **passwordless**: user memasukkan email, menerima **kode OTP 6 digit** di email, memasukkan kode, langsung dapat sesi. Email otomatis menjadi bukti kepemilikan alamat sehingga tidak perlu langkah konfirmasi email terpisah.

Untuk lokal, email dikirim ke **Mailpit** yang sudah jalan di Docker (`local-mailpit`: SMTP `localhost:1025`, UI `localhost:8025`). Bukan Mailtrap — tidak ada container Mailtrap di mesin ini.

## 2. Goals & non-goals

**Goals**

1. Satu mekanisme login untuk **user dan admin**: `email` → `OTP` → `token`.
2. OTP bertahan di Postgres (bisa diaudit lewat `psql`), bukan in-memory/Redis.
3. Email terkirim lewat `MailerService` yang sudah ada, ke Mailpit di lokal.
4. Registrasi tanpa form panjang: cukup email dulu, nama diisi setelah verifikasi.
5. Endpoint password tidak lagi bisa dipakai untuk login.
6. Admin bisa **import banyak user sekaligus dari CSV (kolom email saja)** dengan preview dan laporan per baris.
7. Email OTP rapi, terbaca di Gmail/Outlook/mobile, dan memakai warna/tipografi tema Luluspedia.

**Non-goals**

1. Tidak menyentuh OAuth (Google/Facebook/Apple) — tetap ada, tidak diubah.
2. Tidak menghapus kolom `users.password` (lihat §12 Legacy).
3. Tidak mengubah `auth/refresh`, `auth/logout`, `auth/me`, `PATCH auth/me`.
4. Tidak mengubah domain/host routing (`DomainGuard`, `AdminController`/`UserController`) yang sudah ada.
5. Tidak menyentuh layar tryout/course/dashboard.

## 3. Terminologi

| Konsep | Istilah dipakai | Jangan dipakai |
|---|---|---|
| Kode sekali pakai di email | **OTP** (`otp`, `code`) | token, pin, magic link |
| Permintaan kirim kode | **request OTP** (`otp/request`) | send-link, forgot |
| Verifikasi kode | **verify OTP** (`otp/verify`) | confirm, login/password |
| Sesi login | **session** (tabel `sessions` yang sudah ada) | login-token |
| Kolom kode di DB | `code_hash` (bcrypt) | code (plaintext) |

Semua label UI/API/DB memakai kosakata ini.

## 4. Keputusan produk (sudah disetujui)

| # | Keputusan | Pilihan |
|---|---|---|
| 1 | Admin panel | **OTP juga**, satu mekanisme |
| 2 | Registrasi | **Email saja dulu**, nama setelah verifikasi (`isNewUser`) |
| 3 | Storage OTP | **Tabel Postgres baru `auth_otps`** |
| 4 | Password lama | **Endpoint dihapus**, **kolom disimpan** (nullable, tidak dipakai) |

Konsekuensi #1: di domain admin (`:7000`) hanya akun ber-role `admin` yang boleh minta OTP; email non-admin ditolak dan akun **tidak** dibuat otomatis. Di domain user (`:3002`) email yang belum terdaftar juga ditolak (`emailNotRegistered`) dan akun **tidak** dibuat otomatis; akun user hanya dibuat oleh admin (form atau import CSV).

## 5. Aturan OTP

| Aturan | Nilai | Catatan |
|---|---|---|
| Format kode | 6 digit numerik | `crypto.randomInt(0, 1_000_000)` → pad 6 |
| Penyimpanan | `code_hash` bcrypt (cost 10) | plaintext hanya ada di body email |
| Masa berlaku | **5 menit** (`expires_at`) | dikonfig `AUTH_OTP_TOKEN_EXPIRES_IN=5m` |
| Maks percobaan verifikasi | **5** per baris OTP | lewat itu baris di-`consumed_at`, minta ulang |
| Cooldown kirim ulang | **60 detik** | dihitung dari `last_sent_at` |
| Kuota kirim | **5 OTP / email / 15 menit** | cegah email bombing |
| OTP aktif | hanya **1** per email | request baru → OTP lama di-`consumed_at` |
| Kunci harian | **20** verifikasi gagal / email / 24 jam | `429 otpLocked` (R4) |
| Status user | `Inactive` boleh login, status tidak diubah | (R1) |
| Normalisasi | email lowercase + trim | sebelum semua query (R10) |
| Retensi | baris > 24 jam dihapus oleh job harian | `@nestjs/schedule` sudah aktif |

Alasan 6 digit (bukan 8): UX, dan ditegakkan oleh batas percobaan + expiry + kuota. Bcrypt membuat kebocoran DB tidak langsung membuka kode.

## 6. Alur

### 6.1 User — login pemilik akun

```mermaid
sequenceDiagram
    autonumber
    actor U as User (5173)
    participant C as lulusin-client
    participant A as luluspedia-api :3002
    participant DB as Postgres
    participant M as Mailpit :1025

    U->>C: buka /auth/login
    C->>A: POST /api/v1/auth/email/otp/request {email}
    A->>DB: SELECT user by email
    Note over A: user ada & role user → lanjut<br/>tidak ada → tetap 200 (registrasi saat verify)
    A->>DB: INSERT auth_otps (code_hash, expires_at)
    A->>M: SMTP send otp.hbs
    Note over A: SMTP gagal → DELETE baris, 503 mailSendFailed
    A-->>C: 200 {message, expiresIn, resendAfter}
    C-->>U: layar "Masukkan 6 digit kode"
    U->>C: isi 6 digit
    C->>A: POST /api/v1/auth/email/otp/verify {email, code}
    A->>DB: SELECT auth_otps aktif, bcrypt.compare, cek expiry/attempts
    A->>DB: UPDATE consumed_at WHERE consumed_at IS NULL (atomik)
    A->>A: buat session + token
    A-->>C: 200 {token, refreshToken, tokenExpires, user, isNewUser:false}
    C-->>U: /dashboard
```

### 6.2 User baru (email belum ada)

Bedanya hanya di `verify`: setelah kode valid, backend membuat user (`provider=email`, `role=User`, `status=Active`, `firstName/lastName=null`) lalu membalas `isNewUser: true`. Client mengarahkan ke `/auth/complete-profile` untuk mengisi nama via `PATCH /api/v1/auth/me`.

```mermaid
flowchart LR
  A["Verify OTP valid"] --> B{"user by email ada?"}
  B -- "ada" --> C["isNewUser = nama masih kosong?"]
  B -- tidak --> D["create user: role User, status Active, nama null"]
  D --> E["isNewUser=true"]
  C --> F["buat session + token"]
  E --> F
  F --> G["Client: isNewUser ? /auth/complete-profile : /dashboard"]
```

User `Inactive` boleh login OTP dan statusnya tetap `Inactive` (R1). User hasil import CSV (nama kosong) login dengan `isNewUser=true` dan mengisi namanya di `/auth/complete-profile` (§11).

### 6.3 Admin

Alur identik di domain `:7000` (`AdminAuthController`), dengan perbedaan: email harus sudah ada dan ber-role `admin`; jika tidak → `422 { email: 'adminNotFound' }` dan **tidak** mengirim email/akun.

## 7. Wireframe UI

### 7.1 User login — langkah 1 (email)

```
┌────────────────────────────── AuthCard ──────────────────────────────┐
│  Selamat Datang!                                                     │
│  Masuk untuk melanjutkan perjalanan belajarmu di Luluspedia.          │
│                                                                      │
│  ┌──────────────────────────────────────────────────────────────┐    │
│  │ ✉  Masukkan email kamu                                       │    │
│  └──────────────────────────────────────────────────────────────┘    │
│    ▲ Input: error + helperText tampil di bawah field ini             │
│                                                                      │
│  ┌──────────────────────────────────────────────────────────────┐    │
│  │                    Kirim Kode Verifikasi                     │    │
│  └──────────────────────────────────────────────────────────────┘    │
│             Kami akan mengirim 6 digit kode ke emailmu.              │
└──────────────────────────────────────────────────────────────────────┘
```

### 7.2 User login — langkah 2 (OTP)

```
┌────────────────────────────── AuthCard ──────────────────────────────┐
│  Cek Email Kamu                                                      │
│  Kode 6 digit dikirim ke [user@mail.com]  (ubah)                      │
│                                                                      │
│        ┌───┐ ┌───┐ ┌───┐   ┌───┐ ┌───┐ ┌───┐                         │
│        │ 1 │ │ 2 │ │ 3 │   │ 4 │ │ 5 │ │ 6 │   ← auto-advance       │
│        └───┘ └───┘ └───┘   └───┘ └───┘ └───┘     paste 6 digit oke   │
│                                                                      │
│  ┌───────────────────────────┐  ┌────────────────────────────────┐   │
│  │     Verifikasi & Masuk    │  │ Kirim ulang (60s)   [disabled] │   │
│  └───────────────────────────┘  └────────────────────────────────┘   │
│    Kode berlaku 04:59                                                │
└──────────────────────────────────────────────────────────────────────┘
```

State tombol kirim ulang: **aktif** (`cursor-pointer`, hover beda) vs **disabled** (cooldown, abu). Countdown ditampilkan di label.

### 7.3 User baru — isi nama

```
┌────────────────────────────── AuthCard ──────────────────────────────┐
│  Satu Langkah Lagi                                                   │
│  Email terverifikasi. Lengkapi nama kamu.                            │
│                                                                      │
│  ┌────────────────────────────┐ ┌─────────────────────────────────┐  │
│  │  Nama Depan                │ │  Nama Belakang                  │  │
│  └────────────────────────────┘ └─────────────────────────────────┘  │
│                                                                      │
│  ┌──────────────────────────────────────────────────────────────┐    │
│  │                        Simpan & Lanjut                        │    │
│  └──────────────────────────────────────────────────────────────┘    │
└──────────────────────────────────────────────────────────────────────┘
```

### 7.4 Admin login (varian gelap) — sama 2 langkah

```
┌──────────────────────────── AuthCard(admin) ─────────────────────────┐
│  Admin Access                                                        │
│  Management portal for Luluspedia Team                               │
│                                                                      │
│  ┌──────────────────────────────────────────────────────────────┐    │
│  │ 👤 Admin Email                                               │    │
│  └──────────────────────────────────────────────────────────────┘    │
│  ┌──────────────────────────────────────────────────────────────┐    │
│  │                    Kirim Kode Verifikasi                     │    │
│  └──────────────────────────────────────────────────────────────┘    │
│  (langkah 2: 6 kotak OTP, gaya gelap)                                │
└──────────────────────────────────────────────────────────────────────┘
```

### 7.5 Email OTP

Preview yang bisa dibuka di browser: [`docs/assets/otp-email-preview.html`](assets/otp-email-preview.html). Saat eksekusi file ini dipindah jadi `mail-templates/otp.hbs` dengan placeholder.

```
┌──────────────────────────── 520px, radius 16 ────────────────────────┐
│  Luluspedia                                    [ADMIN PORTAL]*       │
│                                                                      │
│  Kode verifikasi kamu                                                │
│  Masukkan kode di bawah ini di halaman masuk Luluspedia untuk        │
│  melanjutkan.                                                        │
│                                                                      │
│  ┌──────────────────── bg lulusin-50, radius 16 ──────────────┐      │
│  │                    KODE VERIFIKASI                         │      │
│  │                      4 8 2 9 1 5     ← satu teks, mudah copy│      │
│  │          Berlaku 5 menit, sampai pukul 16:35 WIB           │      │
│  └────────────────────────────────────────────────────────────┘      │
│                                                                      │
│  ▌ Jangan bagikan kode ini ke siapa pun, termasuk yang mengaku tim   │
│  ▌ Luluspedia. Kalau kamu tidak sedang masuk, abaikan email ini.     │
│ ──────────────────────────────────────────────────────────────────── │
│  Email otomatis, tidak perlu dibalas.  © 2026 Luluspedia             │
└──────────────────────────────────────────────────────────────────────┘
  * chip hanya muncul untuk OTP dari domain admin ({{#if isAdmin}})
```

| Elemen | Nilai | Sumber token |
|---|---|---|
| Subject | `482915 adalah kode masuk Luluspedia` | kode di depan agar terbaca dari notifikasi |
| Preheader (tersembunyi) | `Kode verifikasi kamu: 482915. Berlaku 5 menit.` | — |
| Logo teks, aksen kiri catatan | `#1e4bd2` | `lulusin-500` |
| Panel kode | bg `#e9edfb`, radius 16, label kecil `#4b6fdb` | `lulusin-50/400` |
| Judul / body / muted | `#121212` / `#414141` / `#606060`, footer `#929292` | `black-500/400/300/200` |
| Font | judul & kode Parkinsans, body Inter; fallback Arial | `--font-family-parkinsans`, `--font-family-sans` |
| Kode | **satu string** `{{code}}`, 40px bold, letter-spacing 10px, `tabular-nums`, `#153595` (`lulusin-700`); mobile ≤480px 34px | double-click / long-press → tersalin 6 digit utuh, tanpa spasi |
| Jam kedaluwarsa | dihitung server, zona `Asia/Jakarta` | `{{expiresAt}}` |

Aturan teknis email:

1. Layout tabel + **style inline** (Gmail membuang `<style>` di sebagian client). Satu-satunya `<style>` adalah media query mobile (padding & ukuran kode); jika dibuang, email tetap muat di 375px. Tidak ada gambar, jadi tidak ada risiko gambar diblokir.
2. Kirim juga **part plain-text** (`text`) berisi kode dan masa berlaku, untuk client tanpa HTML.
3. Lebar maks 520px, padding kartu 20px di layar kecil; tidak ada tombol/link login (OTP, bukan magic link; juga mengurangi kesan phishing).
4. `color-scheme: light` dipaku agar Gmail/Apple Mail dark mode tidak membalik kotak kode jadi tidak terbaca.
5. Bahasa: Indonesia, sapaan "kamu", sama dengan copy halaman login.

### 7.6 State UI langkah OTP (client)

Semua memakai komponen & token yang sudah ada (`AuthCard`, `Button`, `Input`, `lulusin-*`), tanpa warna hardcode baru.

| State | Kotak OTP (user) | Kotak OTP (admin, gelap) | Teks bantu |
|---|---|---|---|
| Kosong | `border-gray-200 bg-white`, 48×56, radius 12 | `border-gray-700 bg-[#1E1E26]` | — |
| Fokus | `border-lulusin-500 ring-4 ring-lulusin-50` | `border-blue-500 ring-blue-500/20` | — |
| Terisi | `border-lulusin-200 text-black-500`, font 24 semibold, Parkinsans | `border-gray-600 text-white` | — |
| Error (`otpInvalid`) | semua slot `border-red-500`, isi dikosongkan, fokus ke slot 1, getar 150ms | sama | merah di bawah grup: "Kode salah. Sisa 4 percobaan." |
| Kedaluwarsa | slot disabled `bg-gray-50` | `bg-gray-800/50` | "Kode sudah kedaluwarsa. Kirim ulang kode." + tombol kirim ulang aktif |
| Memverifikasi | slot disabled, tombol `loading` | sama | — |
| Terkunci (`otpLocked`) | slot disabled | sama | "Terlalu banyak percobaan. Coba lagi besok." |

Perilaku: 6 digit terisi → submit otomatis; paste "482 915" / "482915" diterima (non-digit dibuang); `inputMode="numeric"`, `autoComplete="one-time-code"` (iOS/Android menawarkan kode dari email); `aria-label="Digit 1 dari 6"` per slot. Email di langkah 2 ditampilkan tebal dengan link "ubah" kembali ke langkah 1 tanpa reload.

## 8. Desain database

### 8.1 ERD saat ini

```mermaid
erDiagram
    users {
        uuid id PK
        varchar email UK "nullable"
        varchar password "nullable, bcrypt"
        varchar provider
        varchar social_id
        varchar first_name
        varchar last_name
        uuid photo_id FK
        uuid role_id FK
        uuid status_id FK
        timestamp created_at
        timestamp updated_at
        timestamp deleted_at
    }
    roles ||--o{ users : "role_id"
    statuses ||--o{ users : "status_id"
    users ||--o{ sessions : "user_id"
    sessions {
        uuid id PK
        uuid user_id FK
        varchar hash
        timestamp created_at
        timestamp updated_at
        timestamp deleted_at
    }
```

### 8.2 ERD setelah perubahan

```mermaid
erDiagram
    users {
        uuid id PK
        varchar email UK "nullable"
        varchar password "DEPRECATED, nullable, tetap disimpan"
        varchar provider
        varchar social_id
        varchar first_name "nullable, diisi setelah verify"
        varchar last_name "nullable, diisi setelah verify"
        uuid photo_id FK
        uuid role_id FK
        uuid status_id FK
        timestamp created_at
        timestamp updated_at
        timestamp deleted_at
    }
    auth_otps {
        uuid id PK "NEW"
        varchar email "NEW, tidak FK (email bisa belum terdaftar)"
        varchar code_hash "NEW, bcrypt"
        varchar purpose "NEW, default 'login'"
        timestamptz expires_at "NEW"
        timestamptz consumed_at "NEW, nullable"
        int attempts "NEW, default 0"
        timestamptz last_sent_at "NEW, untuk cooldown"
        timestamp created_at "NEW"
        timestamp updated_at "NEW"
    }
    roles ||--o{ users : "role_id"
    statuses ||--o{ users : "status_id"
    users ||--o{ sessions : "user_id"
    sessions {
        uuid id PK
        uuid user_id FK
        varchar hash
        timestamp created_at
        timestamp updated_at
        timestamp deleted_at
    }
```

Aturan relasi & on-delete:

| Relasi | Kardinalitas | On delete |
|---|---|---|
| `users.role_id → roles.id` | N:1 | tidak diubah |
| `users.status_id → statuses.id` | N:1 | tidak diubah |
| `sessions.user_id → users.id` | N:1 | tidak diubah (repo sudah menangani) |
| `auth_otps.email → users.email` | **bukan FK** | OTP dibersihkan job retensi 24 jam |

Alasan `auth_otps` tidak memakai FK `user_id`: permintaan OTP untuk email baru terjadi **sebelum** akun dibuat. Relasi berbasis email menjaga alur registrasi tetap satu jalur, dan baris OTP tidak punya nilai bisnis setelah dipakai.

### 8.3 Contoh isi data

Contoh baris `auth_otps` (nilai realistis):

```json
{
  "id": "9f1c2d4e-7a3b-4c55-8e21-0b6d7f9a12c3",
  "email": "john.doe@example.com",
  "code_hash": "$2b$10$Q7Zk8v1sJ0mR4tYbWc2xHe9pL3nUvS6dFgH1iKoPqRtYwXzAbCdE",
  "purpose": "login",
  "expires_at": "2026-11-29T09:35:00.000Z",
  "consumed_at": null,
  "attempts": 0,
  "last_sent_at": "2026-11-29T09:30:00.000Z",
  "created_at": "2026-11-29T09:30:00.000Z",
  "updated_at": "2026-11-29T09:30:00.000Z"
}
```

Baris setelah verifikasi gagal 1x, lalu sukses:

```json
{
  "attempts": 1,
  "consumed_at": "2026-11-29T09:31:12.000Z"
}
```

Contoh payload request/response:

```jsonc
// POST /api/v1/auth/email/otp/request
{ "email": "john.doe@example.com" }

// 200
{ "status": "success", "data": {
    "message": "Kode verifikasi telah dikirim ke email Anda",
    "expiresIn": 300,        // detik
    "resendAfter": 60        // detik
} }                          // sengaja tanpa isNewUser (R2)

// 422 kode salah
{ "status": "fail", "message": "validation", "errors": { "code": "otpInvalid", "remainingAttempts": 4 } }

// POST /api/v1/auth/email/otp/verify
{ "email": "john.doe@example.com", "code": "482915" }

// 200
{ "status": "success", "data": {
    "token": "eyJhbGciOiJIUzI1NiIs...",
    "refreshToken": "eyJhbGciOiJIUzI1NiIs...",
    "tokenExpires": 1793900000000,
    "user": { "id": "...", "email": "john.doe@example.com", "role": { "id": "...", "name": "User" }, "...": "..." },
    "isNewUser": false
} }
```

Disengaja **tidak ada** di response/DB: kode plaintext, nama tabel lain, `password`, hash internal.

## 9. Kontrak API

Semua di bawah `API_PREFIX=api`, versi `v1`.

| Method | Path | Domain | Body | Sukses | Gagal |
|---|---|---|---|---|---|
| POST | `auth/email/otp/request` | user & admin | `{email}` | `200` | `422 email` · `429 otpCooldown` / `otpQuotaExceeded` / `otpLocked` · `422 adminNotFound` (admin) · `503 mailSendFailed` |
| POST | `auth/email/otp/verify` | user & admin | `{email, code}` | `200 LoginResponseDto` | `422 code: otpInvalid (+remainingAttempts)/otpExpired/otpAttemptsExceeded` · `429 otpLocked` · `422 email` |
| POST | `users/import` | admin | `{dryRun, rows[]}` | `200 ImportUsersResultDto` | `422 rows` (format/batas) · `403` non-admin |
| POST | `auth/email/login` | — | — | **dihapus** | — |
| POST | `auth/email/register` | — | — | **dihapus** | — |
| POST | `auth/email/confirm` | — | — | **dihapus** | — |
| POST | `auth/forgot/password` | — | — | **dihapus** | — |
| POST | `auth/reset/password` | — | — | **dihapus** | — |
| POST | `auth/refresh` | user & admin | bearer refresh | tetap | tetap |
| POST | `auth/logout` | user & admin | bearer jwt | tetap | tetap |
| GET | `auth/me` | user & admin | bearer jwt | tetap | tetap |
| PATCH | `auth/me` | user & admin | `{firstName?, lastName?}` | tetap (dipakai isi nama) | tetap |

Error mengikuti JSend + `ApiException`, sehingga `translateBEError` di client langsung menampilkan pesan per-field.

## 10. Perubahan per layer

### Backend `luluspedia-api`

1. **Migration baru** `AddAuthOtpsTable`: tabel `auth_otps` + index `(email, created_at DESC)`. Tidak menyentuh `users`.
2. **Modul baru** `src/modules/auth/otp/`:
   - `auth-otp.entity.ts` (relational entity)
   - `auth-otp.repository.ts` (find aktif by email, insert, consume, increment attempts, cleanup)
   - `otp.service.ts` (generate, hash, send email, verify, kuota/cooldown)
3. **DTO**: `auth-otp-request.dto.ts`, `auth-otp-verify.dto.ts`; `login-response.dto.ts` + `isNewUser`.
4. **`AuthService`**: tambah `requestOtp(dto, scope)` dan `verifyOtp(dto, scope)`; `validateLogin`/`register`/`confirmEmail`/`forgotPassword`/`resetPassword` dihapus. Helper `getTokensData` & pembuatan session dipakai ulang.
5. **Controller**: 2 endpoint baru di `AuthController` (user) dan `AdminAuthController` (admin); endpoint password dihapus dari kedua controller.
6. **Mail**: `MailService.sendOtp({to, data:{code, expiresInMinutes}})`, template `mail-templates/otp.hbs` (gaya sama dengan `activation.hbs`, kotak kode besar). `userSignUp`/`forgotPassword`/template terkait dihapus karena tidak dipakai lagi.
7. **Config**: `AUTH_OTP_TOKEN_EXPIRES_IN=5m`, `AUTH_OTP_RESEND_COOLDOWN=60s`, `AUTH_OTP_MAX_ATTEMPTS=5`, `AUTH_OTP_WINDOW_MAX=5`, `AUTH_OTP_WINDOW=15m` di `auth.config.ts` + validator + `.env`.
8. **Job retensi**: `@Cron` harian hapus `auth_otps` dengan `expires_at < now() - 24h`.
9. **`ApiException.tooManyRequests()`** (429) di `utils/exceptions/api.exception.ts` (R6).
10. **Users admin**: `password` dihapus dari `CreateUserDto`/`UpdateUserDto` admin dan dari `users.service.create` (R7); endpoint `POST users/import` (§11).

### Client `lulusin-client`

1. `types.ts`: `RequestOtpPayload`, `VerifyOtpPayload`; `LoginResponse` + `isNewUser`; hapus `LoginPayload`/`RegisterPayload` password.
2. `auth.service.ts`: `requestOtp`, `verifyOtp`, `updateProfile`; hapus `login`, `register`, `forgotPassword`, `resetPassword`, `confirmEmail`.
3. `hooks/useAuth.ts`: `useRequestOtp`, `useVerifyOtp` (set auth store lalu redirect; `isNewUser` → `/auth/complete-profile`), `useUpdateProfile`, `useLogout`, `useCurrentUser` tetap.
4. Halaman: tulis ulang `pages/user/LoginPage.tsx` dan `pages/admin/LoginPage.tsx` jadi 2 langkah; tambah `pages/user/CompleteProfilePage.tsx`; **hapus** `RegisterPage.tsx`, `ForgotPasswordPage.tsx`, `ResetPasswordPage.tsx`, `ConfirmEmailPage.tsx`.
5. `router/AppRouter.tsx`: hapus route register/forgot/reset/confirm-email + redirect lama; tambah `complete-profile`. `AdminRouter.tsx` tidak berubah selain halaman login.
6. `features/auth/index.ts`: sesuaikan export.
7. OTP input: komponen kecil lokal `OtpInput` (6 slot, auto-advance, paste, backspace) — bukan dependency baru.
8. Error: pakai `Input` `error` + `helperText` inline di bawah field (email) dan di bawah grup OTP untuk error kode; `translateBEError` menangani 429 dan `remainingAttempts` (R6).
9. `features/user-management`: field password dihapus dari `UserFormPage` (R7); tombol + modal **Import CSV** di `UserListPage` (§11).

## 11. Import user dari CSV (admin)

Status: **sudah diimplementasi** (revisi 3: CSV hanya kolom `email`).

### 11.1 Ringkasan

Admin di `User Management` (domain `:7000`) upload CSV → client mem-parse dengan `papaparse` (sudah dipakai di import soal `Step3Question.tsx`) → **dry-run** ke backend untuk validasi per baris → preview → **Import** → laporan. Tidak ada password di CSV; user hasil import langsung bisa login lewat OTP dan mengisi namanya sendiri di login pertama (`isNewUser=true` → `/auth/complete-profile`).

Backend tetap sumber kebenaran: semua baris divalidasi ulang di server; preview client hanya untuk UX.

### 11.2 Format CSV

Template: `lulusin-client/public/user-import-template.csv`.

```csv
email
siti.rahma@example.com
budi@example.com
```

| Kolom | Wajib | Aturan |
|---|---|---|
| `email` | ya | format email, lowercase + trim, unik di file & DB |

User yang dibuat selalu `role=User`, `status=Active`, `provider=email`, `password=null`, nama kosong. Kolom lain di file **diabaikan** (tidak ada role/status/nama di CSV, jadi tidak ada jalur memberi akses admin lewat import; admin tetap dibuat lewat form satu per satu).

Batas: maks **1.000 baris**, file maks **1 MB**, `.csv`, header `email` wajib (case-insensitive, BOM Excel dibuang). Baris yang benar-benar kosong dibuang tanpa mengubah nomor baris; baris dengan kolom lain terisi tapi email kosong dilaporkan `emailRequired`.

### 11.3 Perilaku

| Kasus | Hasil baris | Kode |
|---|---|---|
| Valid, email baru | `created` | — |
| Email sudah ada di DB (termasuk user yang di-soft-delete) | `skipped` (tidak ditimpa) | `emailAlreadyExists` |
| Email duplikat di file | baris pertama diproses, sisanya `failed` | `duplicateInFile` |
| Email kosong | `failed` | `emailRequired` |
| Format salah | `failed` | `emailInvalid` |

- **Dry-run** (`dryRun: true`): validasi + cek DB, tidak menulis apa pun.
- **Commit** (`dryRun: false`): baris `created` di-insert dalam **satu transaksi**. Jika email ternyata diambil proses lain di antara dry-run dan commit (unique violation), transaksi di-rollback dan endpoint membalas `409 importConflict`; admin memilih file lagi untuk cek ulang.
- Tidak ada email yang dikirim saat import.

### 11.4 Kontrak API

```jsonc
// POST /api/v1/users/import   (UsersAdminController, domain admin, role admin)
{ "dryRun": true,
  "rows": [
    { "row": 2, "email": "siti.rahma@example.com" },
    { "row": 3, "email": "budi@example" }
] }

// 200
{ "status": "success", "data": {
    "dryRun": true,
    "summary": { "total": 2, "created": 1, "skipped": 0, "failed": 1 },
    "rows": [
      { "row": 2, "email": "siti.rahma@example.com", "result": "created" },
      { "row": 3, "email": "budi@example", "result": "failed", "errors": { "email": "emailInvalid" } }
    ]
} }
```

`row` = nomor baris di file (header = baris 1). Body > 1.000 baris → `422 { rows: 'arrayMaxSize' }`. Proses admin kini memakai `APP_MAX_BODY_SIZE` seperti proses user (sebelumnya default 100 kB).

### 11.5 UI

Tombol sekunder **Import CSV** di samping "Add New User". Modal 3 langkah (Upload → Preview → Selesai), `size="lg"`:

- **Upload**: area drag & drop + "pilih file", batas file, penjelasan kolom, link "Unduh template". Error parse (bukan .csv, header salah, > 1.000 baris, > 1 MB) tampil sebagai `Alert` di langkah ini.
- **Preview**: 3 kartu ringkasan (Baru / Lewati / Gagal) yang juga filter; tabel baris dengan pesan error per baris (merah, di bawah email); "Unduh baris bermasalah" (CSV via `Papa.unparse`); tombol "Ganti file" dan "Import N user" (disabled jika N = 0).
- **Selesai**: ringkasan, "Unduh laporan", "Tutup" (refetch daftar user).

### 11.6 File yang berubah

Backend: `users/dto/import-users.dto.ts`, `users/dto/import-users-result.dto.ts`, `UsersService.importUsers`, `UserRepository.createMany` + `findExistingEmails` (relational & document), `UsersAdminController` `POST import`, `main-admin.ts` (body limit), `users.service.spec.ts`.
Client: `user-management/components/ImportUsersModal.tsx`, `hooks/useUsers.ts` (`useImportUsers`), `services/userService.ts`, `types.ts`, `UserListPage.tsx`, `public/user-import-template.csv`.

## 12. Kompatibilitas legacy

- Kolom `users.password` **tetap** ada (nullable). Tidak ada kode yang menulis/membacanya untuk login. 3 user lokal (`admin@example.com`, `john.doe@example.com`, `rijalsolahudin17@gmail.com`) tetap ada; password mereka diabaikan.
- `provider` tetap `email`; OAuth tidak berubah.
- `users.first_name`/`last_name` **sudah** nullable di entity (tidak perlu migration) — dipakai untuk user baru yang mengisi nama setelah verifikasi. User lama tidak terpengaruh (R8).
- Status: user `Inactive` tetap bisa login OTP; status tidak diubah oleh login (R1).
- Tidak ada data tryout/course/notification yang disentuh. Migration hanya `CREATE TABLE`.

## 13. Acceptance criteria

1. `POST auth/email/otp/request` dengan email user terdaftar → email masuk ke Mailpit UI (`http://localhost:8025`) dengan kode 6 digit.
2. Kode salah → `422 code: otpInvalid`, `attempts` naik; setelah 5x → `otpAttemptsExceeded` dan kode lama tidak bisa dipakai.
3. Kode benar → `200` berisi `token`, `refreshToken`, `user`; `GET auth/me` dengan token itu `200`.
4. Email belum terdaftar di domain user → akun dibuat saat verify, `isNewUser: true`, `auth/me` bisa di-`PATCH` nama.
5. Domain admin: email `admin@example.com` dapat OTP dan login; email user biasa di `:7000` → `422 adminNotFound`, tidak ada email terkirim.
6. Request kedua dalam <60s → `429 otpCooldown`; >5 request dalam 15 menit → `429 otpQuotaExceeded`.
7. Endpoint `auth/email/login`, `register`, `forgot/password`, `reset/password`, `email/confirm` mengembalikan `404`.
8. `auth/refresh` dan `auth/logout` tetap berfungsi dengan sesi hasil OTP.
9. Tidak ada kode OTP plaintext tersimpan di `auth_otps` (semua `code_hash` berawalan `$2b$`).
10. `npm run build` + `npm run lint` hijau di kedua repo; client `tsc` hijau.
11. User `Inactive` bisa request + verify OTP; setelah login `status` tetap `Inactive`.
12. Dua `verify` paralel dengan kode benar → tepat satu `200`, satu `422 otpInvalid`; hanya 1 baris `sessions` baru.
13. 20 verifikasi gagal dalam 24 jam → `429 otpLocked` di request maupun verify.
14. Email OTP di Mailpit: subject diawali kode, ada part HTML **dan** plain-text, warna sesuai §7.5; tampilan dicek di Mailpit desktop + lebar 375px.
15. Admin "Add New User" berhasil tanpa field password.
16. Import CSV dry-run tidak menambah baris `users`; commit menambah tepat sejumlah `summary.created`; email yang sudah ada tidak berubah (`updated_at` sama).
17. CSV dengan duplikat, email invalid, email kosong, header salah, > 1.000 baris → laporan per baris / pesan sesuai §11.3; `POST users/import` dari domain user / token non-admin → `404`/`403`.
18. User hasil import bisa langsung login OTP di `:5173`, `isNewUser=true`, lalu mengisi nama di `/auth/complete-profile`.

## 14. Rencana verifikasi (bukan sekadar build)

1. Backup DB lokal dulu (`pg_dump luluspedia-api`), catat jumlah baris (`users=3`, sessions, tryouts, questions, attempts) sebelum/sesudah; migration dijalankan ke `local-postgres:5432`.
2. Jalankan `luluspedia-api` dua proses (user `:3002`, admin `:7000`) dengan env lokal.
3. Uji HTTP nyata dengan `curl`: request → ambil kode dari Mailpit API (`/api/v1/messages`) → verify → `auth/me` → `refresh` → `logout`. Ulangi untuk jalur admin dan jalur user baru.
4. Uji negatif: kode salah ×5, cooldown, kuota, kunci harian, verify paralel, admin email non-admin, endpoint password 404.
5. Uji UI nyata di browser untuk **kedua sisi**: user (`:5173`) login 2 langkah + complete profile, admin (`:5174`) login 2 langkah; screenshot tiap state di §7.6.
6. Import CSV: siapkan 3 file (valid 50 baris, campuran error, 1.001 baris) → jalankan dry-run + commit dari UI admin; cocokkan `summary` dengan `SELECT count(*) FROM users` sebelum/sesudah; login OTP salah satu user hasil import.
7. Screenshot email OTP dari Mailpit (HTML + tab plain-text), desktop dan 375px.
8. Rekam sesi browser → `docs-demo/auth-otp-flow.mp4` (termasuk import CSV), sebutkan durasi & resolusi.
9. Matikan proses uji setelah selesai dan laporkan apa pun yang belum bisa didorong end-to-end secara jujur.

## 15. Batasan teknis

- Tidak menambah library baru: nodemailer, bcryptjs, jwt, ms, i18n sudah terpasang; `papaparse` sudah ada di client. Backend tidak mem-parse CSV (menerima JSON baris).
- `@nestjs/throttler` **belum** terpasang → kuota/cooldown dihitung dari tabel `auth_otps` (bukan dependency baru).
- Mail lokal → Mailpit; `MAIL_HOST=localhost`, `MAIL_PORT=1025`, `MAIL_IGNORE_TLS=true` (sudah sesuai `.env` saat ini).
- OTP bukan pengganti CSRF/sesi; tidak mengubah mekanisme JWT yang ada.
- Kode OTP dikirim lewat template Handlebars, bukan inline HTML di service.

## 16. Hal yang masih terbuka (perlu keputusan saat eksekusi)

1. **Nama halaman profil** setelah verifikasi: `/auth/complete-profile` (usulan) — atau langsung modal di dashboard.
2. **User baru tanpa nama** yang memakai fitur lain sebelum melengkapi profil: boleh (nama default kosong), atau wajib lengkapi dulu.
3. **Logo/branding** pada `otp.hbs`: logo teks `{{app_name}}` warna `lulusin-500` (usulan, sudah di preview §7.5). Logo gambar bisa menyusul jika ada URL publik.
4. **Email sambutan untuk user hasil import**: diputuskan **tidak** dikirim di versi ini (user cukup login OTP); kalau perlu, tambah checkbox "Kirim email undangan" di langkah 2 import.
5. ~~Import role admin lewat CSV~~: tidak berlaku. CSV hanya kolom `email`, semua user hasil import berrole User (§11.2).
6. ~~R1~~ diputuskan: `Inactive` tidak diblokir, status tidak diubah.
