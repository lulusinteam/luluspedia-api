# PRD — Pembagian Soal per Grup (Passing Grade & Nilai per Grup)

**Status:** Disetujui untuk implementasi
**Tanggal:** 2026-11-27
**Scope repo:** `luluspedia-api` (backend, Postgres), `lulusin-client` (frontend admin + user)

---

## 1. Latar Belakang

Saat ini satu tryout hanya punya **satu** passing grade, yaitu `tryouts.pass_score`, dan satu nilai akhir `user_tryouts.total_score` yang merupakan jumlah mentah poin seluruh soal. Struktur soal tidak punya pengelompokan sama sekali — hanya `tryout_id` dan `order_number`.

Untuk tryout bergaya CPNS (TWK / TIU / TKP), satu nilai total tidak cukup: setiap subtes punya passing grade sendiri, dan user perlu melihat nilai per subtes. Contoh acuan:

| Pelajaran | Passing Grade | Nilai Akhir |
|---|---|---|
| Tes Wawasan Kebangsaan | 65 | 95 |
| Tes Intelegensi Umum | 80 | 105 |
| Tes Karakteristik Pribadi | 166 | 208 |

## 2. Tujuan

1. Admin dapat membagi soal satu tryout ke dalam beberapa **grup**, masing-masing punya **passing grade** sendiri.
2. User melihat **nilai akhir per grup** dan tabel ringkasan passing grade di halaman result.
3. User dapat **memfilter soal per grup** saat review pembahasan.
4. Tryout yang sudah ada (tanpa grup) **tetap berjalan persis seperti sekarang** tanpa migrasi data.

## 3. Non-Tujuan

- Tidak mengubah tampilan saat user **mengerjakan** tryout. User tidak diberi tahu pembagian grup selama ujian berlangsung.
- Tidak menampilkan **nilai maksimum** per grup, baik di admin maupun di user.
- Tidak membuat master grup global. Grup bersifat per-tryout.
- Tidak menyentuh layer persistence MongoDB (`document/`). Hanya `relational/` (Postgres).

## 4. Istilah

Satu istilah dipakai konsisten dari UI sampai DB: **Grup**.

| Konteks | Istilah |
|---|---|
| Label UI (admin & user) | **Grup** — "Tambah Grup", "Nama Grup", kolom `GRUP` |
| Kolom CSV | `grup` |
| Kode / DTO | `group`, `groupId`, `groupKey` |
| Tabel DB | `tryout_groups`, `group_id`, `group_snapshot` |

Kata "pelajaran" dan "kategori" **tidak dipakai** sebagai label grup. `categories` sudah bermakna lain (kategori tryout: Manajerial / Teknis / Sosio Kultural).

## 5. Keputusan Produk

| Topik | Keputusan |
|---|---|
| Model grup | Per-tryout (`tryout_groups`) |
| Opsionalitas | Grup **opsional** per tryout |
| Passing grade grup | **Wajib** bila grup dibuat, `>= 0` |
| Kelulusan total | **Semua grup harus lulus**. `tryouts.pass_score` diabaikan bila tryout punya grup |
| Soal tanpa grup | **Tidak diblok**. Diberi warning di admin; masuk baris "Tanpa Kategori" di result |
| Pengacakan soal | Acak **di dalam** grup; blok grup tetap urut `order_number` |
| Penyimpanan skor grup | **Tidak disimpan**; dihitung saat read dari snapshot |
| Snapshot | `user_tryouts.group_snapshot` diisi saat start-attempt |
| Nilai maksimum | Tidak ditampilkan. Hanya dipakai backend untuk validasi `passingGrade` |
| Poin | Dinamis per soal (`correct_point` / `weight`) |
| Assign grup | Dropdown per soal + bulk assign + "Bagi otomatis" |
| Saat mengerjakan | **Tidak berubah sama sekali** |
| Saat review | Filter grup di dalam sidebar, menyaring grid nomor |
| Halaman result | Tabel ringkasan per grup + filter grup pada grid |

## 6. Perilaku Detail

### 6.1 Admin — Konfigurasi (Step 2)

Section baru "Pembagian Grup" di bawah "Scoring", dengan tombol `+ Tambah Grup`.

Tabel berisi kolom: **GRUP** (input teks, wajib), **PASSING GRADE** (input angka, wajib, `>= 0`), **SOAL** (read-only, jumlah soal per grup), dan tombol hapus per baris.

Aturan validasi:
- Nama grup kosong → error `Nama grup wajib diisi`.
- `passingGrade` melebihi total poin soal grup → error `Passing grade melebihi total nilai soal grup ini` (tanpa menyebut angka maksimum).
- Grup tanpa soal → kolom SOAL `—`, bukan error.
- Bila `groups.length > 0`, field **Passing Score** lama di-disable dengan keterangan "Diabaikan karena tryout memakai passing grade per grup".
- Menghapus grup yang masih punya soal → modal konfirmasi "N soal akan menjadi Tanpa Kategori".

### 6.2 Admin — Daftar Soal (Step 3)

- Tab filter per grup dengan badge jumlah: `[Semua 110] [TWK 30] [TIU 35] [TKP 45] [Tanpa Kategori 5]`.
- Kolom tabel baru **GRUP** menampilkan chip label grup, `—` bila kosong.
- Checkbox per baris + bulk bar: `Assign ke… ▾` dan `Bagi otomatis`.
- "Bagi otomatis" membagi soal berurutan sesuai nomor urut ke jumlah per grup yang diisi admin; sisanya menjadi Tanpa Kategori.
- Warning banner non-blocking bila ada soal tanpa grup.
- Modal tambah/edit soal mendapat dropdown **Grup** (opsional, default grup terakhir dipakai).
- CSV: kolom baru `grup`. Label yang tidak dikenal menghasilkan error per baris di modal review CSV (tidak diam-diam menjadi Tanpa Kategori).

### 6.3 User — Mengerjakan Tryout

**Tidak ada perubahan.** Sidebar tetap grid datar tanpa filter, tanpa header grup, dan area soal tanpa label grup. Komponen `TryoutSidebar` yang dipakai bersama hanya merender filter bila `mode === 'review'`.

### 6.4 User — Review Pembahasan

- Sidebar mendapat dropdown **Grup** di atas grid nomor. Opsi: `Semua`, tiap grup, dan `Tanpa Kategori` (bila ada).
- Default `Semua` → grid identik dengan sekarang.
- Memilih grup menyaring grid; nomor tombol tetap nomor global (tidak di-renumber).
- Memilih grup saat berada di soal grup lain memindahkan tampilan ke soal pertama grup tersebut.
- Label grup kecil tampil di atas `Soal N`.
- Bila tryout tanpa grup → dropdown tidak dirender.

### 6.5 User — Result

- Tabel ringkasan di atas grid pembahasan, tiga kolom: **GRUP**, **PASSING GRADE**, **NILAI AKHIR**.
- Baris `Tanpa Kategori` hanya muncul bila ada soal tanpa grup; kolom PASSING GRADE diisi `—`.
- Bila tryout tanpa grup → tabel tidak dirender.
- Grid nomor diberi filter **Grup** di samping filter status Benar/Salah yang sudah ada, dikombinasikan dengan search (AND).
- Status kelulusan total dan skor total tetap di banner, tidak diduplikasi di tabel.

## 7. Aturan Perhitungan

Nilai per soal diambil dari snapshot saat menjawab:

- Mode `point`: `correct_point` bila jawaban benar, selain itu `0`.
- Mode `weight`: `weight` opsi yang dipilih, selalu ditambahkan.

Nilai grup = jumlah earned seluruh soal di grup itu.
`isPassed` grup = `nilaiGrup >= passing_grade` grup tersebut.
`isPassed` total = semua grup lulus.
`totalScore` = jumlah nilai seluruh grup (termasuk bucket Tanpa Kategori bila ada).

Bucket `Tanpa Kategori` selalu `isPassed = true` dan tidak dihitung sebagai syarat kelulusan.

Bila tryout tanpa grup (`group_snapshot` kosong/null), berlaku aturan lama: `isPassed = totalScore >= tryouts.pass_score`.

## 8. Snapshot

`user_tryouts.group_snapshot` (jsonb, nullable) diisi saat `start-attempt`:

```json
[
  { "id": "8f2b6c1e-...", "label": "Tes Wawasan Kebangsaan", "orderNumber": 1, "passingGrade": 65 },
  { "id": "c47a90d2-...", "label": "Tes Intelegensi Umum", "orderNumber": 2, "passingGrade": 80 },
  { "id": "e91d35f7-...", "label": "Tes Karakteristik Pribadi", "orderNumber": 3, "passingGrade": 166 }
]
```

Manfaat: rename grup atau perubahan passing grade setelah attempt tidak mengubah hasil history. Skor tidak disimpan di snapshot — selalu dihitung dari `user_answers`.

`question_snapshot` pada `user_answers` ditambah `groupId` dan `groupLabel` agar bucket per grup stabil.

## 9. Kompatibilitas & Data Lama

| Kondisi | Perilaku |
|---|---|
| Tryout lama tanpa grup | Semua tampilan identik dengan sebelumnya; `pass_score` tetap berlaku |
| Attempt lama (`group_snapshot` null) pada tryout yang kini punya grup | Fallback ke `tryout.groups`; soal tanpa `groupId` masuk Tanpa Kategori |
| Soal lama (`group_id` null) | Valid; masuk Tanpa Kategori pada tryout bergrup |
| Grup dihapus setelah ada attempt | Aman, attempt memakai snapshot |
| Passing grade diubah setelah ada attempt | History tidak berubah |

Tidak ada backfill data. Migrasi hanya menambah tabel dan kolom nullable.

## 10. Kriteria Penerimaan

1. Admin dapat membuat tryout dengan 3 grup dan passing grade berbeda; tersimpan dan termuat kembali saat edit.
2. Admin tidak dapat menyimpan `passingGrade` yang melebihi total poin grup.
3. Admin tidak dapat menghapus grup yang masih memiliki soal tanpa konfirmasi.
4. Soal dapat di-assign ke grup lewat dropdown, bulk assign, dan "Bagi otomatis"; hasilnya tampil di kolom GRUP.
5. Import CSV dengan kolom `grup` bekerja; label tak dikenal menghasilkan error per baris.
6. User mengerjakan tryout bergrup → tampilan identik dengan tryout tanpa grup.
7. Halaman result menampilkan tabel ringkasan dengan nilai per grup; `isPassed` total hanya benar bila semua grup lulus.
8. Filter grup di halaman result dan review bekerja, dikombinasikan dengan filter status dan search.
9. Tryout lama tanpa grup berjalan tanpa perubahan pada ujian, review, dan result.
10. Tidak ada field nilai maksimum pada respons API mana pun.

## 11. Batasan Teknis

- DB aktif Postgres, hanya layer `relational/` yang diubah.
- Grup adalah sub-resource tryout: disimpan melalui payload create/update tryout, bukan modul/controller terpisah.
- `questions.group_id` memakai `ON DELETE RESTRICT`; grup bersoal tidak bisa dihapus di level DB.
- Referensi grup untuk soal baru memakai `key` sementara di payload, dipetakan backend ke UUID hasil insert; `key` tidak pernah masuk kolom.

## 12. Catatan Hasil Pengujian

Diuji end-to-end pada DB lokal (`local-postgres`, Docker). Bug yang ditemukan saat pengujian dan sudah diperbaiki:

| # | Temuan | Penyebab | Perbaikan |
|---|---|---|---|
| 1 | Grup duplikat tertinggal saat request ditolak | `syncGroups` menulis ke DB sebelum validasi | Validasi penghapusan grup dijalankan sebelum penulisan apa pun |
| 2 | HTTP 500 `null value in column "tryout_id"` saat update | `groups = []` pada entity update dianggap TypeORM sebagai "lepas semua child" → FK di-null-kan | Field `questions`/`groups` di-`delete` dari payload, bukan di-set array kosong |
| 3 | `passingGrade` berlebih lolos validasi | PATCH yang hanya mengirim `groups` tidak membawa `questions` | Validasi ikut menghitung soal yang sudah tersimpan di DB |
| 4 | Halaman admin blank saat klik "Tambah Grup" | `groupStats` dipakai `isStepValid` sebelum deklarasinya (TDZ) | `groupStats` dipindah ke atas `isStepValid` |

Hasil verifikasi:

- Halaman mengerjakan tryout **tidak berubah**: tidak ada filter grup, tidak ada label grup, nomor soal datar (dibuktikan pada UI, bukan hanya API).
- Halaman review: filter grup di sidebar menyaring grid, indikator "Menampilkan N dari M soal", navigasi otomatis ke soal pertama grup terpilih.
- Halaman result: tabel GRUP / PASSING GRADE / NILAI AKHIR terisi benar; total skor = jumlah skor grup.
- Snapshot terbukti: mengubah passing grade setelah attempt tidak mengubah hasil attempt lama.
- Tryout lama tanpa grup: `groups: []`, tanpa group pada soal dan tabel ringkasan.

Rekaman demo: `docs-demo/lulusin-e2e-grup.mp4` (alur admin membuat tryout bergrup sampai validasi passing grade).

## 13. Referensi Implementasi

Rencana teknis lengkap (skema, ERD, sequence diagram, wireframe, urutan pengerjaan):
`~/.commandcode/plans/tryout-group-scoring.md`
