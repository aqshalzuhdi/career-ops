# Panduan Penggunaan Prompt & AI Pipeline Studio

**Prompt & AI Pipeline Studio** memungkinkan Anda mengatur instruksi AI (*Prompt Template*) dan strategi optimasi eksekusi (*Pipeline Preset*) untuk setiap fitur di **Career Asal.My.ID**, baik melalui Web UI (`/prompts` dan `/admin/prompts`) maupun Public API (`POST /api/v1/tailored-cv`).

---

## 1. Konsep Dasar: Template vs Pipeline Preset

1. **Prompt Template (Apa yang harus ditulis AI)**
   - Mengatur `System Prompt`, `User Prompt Template`, serta variabel dinamis (seperti `{{job_description}}`, `{{cv_text}}`, `{{form_questions}}`).
   - Tersedia **25 template bawaan admin** yang tersebar di **11 slot fitur** (`tailored_cv`, `cover_letter`, `application_kit`, `evaluate`, `cv_studio`, `assistant`, `explore`, `form_answers`, `apply_prefill`, `cv_ingest`, `portal_scanner`).
   - User bisa menduplikasi template bawaan menjadi template **Custom Pribadi** untuk disesuaikan dengan bidang industri atau gaya bahasa masing-masing.

2. **Pipeline Preset (Bagaimana AI memproses & memvalidasi teks)**
   - Mengatur parameter eksekusi sebelum dan sesudah LLM dipanggil:
     - **LLM Guardrails**: Mendeteksi *prompt injection* dan kebocoran *secret*/PII pada input eksternal.
     - **TOON Serializer**: Mengompres array/data tabular JSON agar hemat 30-60% token.
     - **H47 Token Optimizer**: Memadatkan JD atau konteks panjang di CPU secara deterministik tanpa memanggil LLM tambahan.
     - **Zod Strict Schema & Auto-Retry**: Memastikan output JSON valid sesuai skema, dengan retry otomatis hingga 3x.
     - **Grounding Fact Verifier (Anti-Halu)**: Memeriksa silang klaim teknologi, metrik, dan entitas hasil AI terhadap CV master.
     - **Humanizer + Natural Burstiness (`0.84.0`)**: Menghilangkan frasa klise AI (*AI slop*), mengatur variasi panjang kalimat kontras (kalimat pendek 4-8 kata diselingi kalimat 16-24 kata), mencegah awalan kalimat identik berturut-turut, dan meniadakan *em/en dash*.

---

## 2. Daftar 8 Pipeline Preset Bawaan

| Preset | Temp | Humanize | Karakteristik Utama | Cocok Untuk |
| :--- | :---: | :---: | :--- | :--- |
| **Gacor & Hemat Token (Recommended)** | `0.2` | `sanitize` | Guardrails + TOON + H47 balanced + Zod + Anti-Halu | Pemakaian harian yang seimbang antara akurasi dan hemat token |
| **Strict Anti-Halusinasi** | `0.1` | `auto_rewrite` | Akurasi fakta maksimal, H47 mati, Zod retry 3x, Anti-Halu ketat | Tailored CV teknis/manufaktur yang sensitif terhadap nama *tools*/angka |
| **Natural Human Writer** | `0.45` | `auto_rewrite` | Anti-slop agresif + *Natural Burstiness*, bahasa luwes ala manusia | Cover Letter, email ke HR, dan teks yang diuji AI detector (GPTZero) |
| **Executive & Senior Deep Context** | `0.25` | `auto_rewrite` | Membaca seluruh JD & CV tanpa pemangkasan H47 | Posisi Lead/Manager/Architect dengan konteks bisnis kompleks |
| **Storytelling & Cold Outreach** | `0.6` | `auto_rewrite` | Narasi persuasif dan bervariasi | Cold email ke hiring manager, pesan referral LinkedIn, pitch startup |
| **Ultra Hemat Token** | `0.1` | `sanitize` | H47 agresif + TOON | Menekan biaya token seminimal mungkin untuk JD sangat panjang |
| **Fast Bulk Discovery** | `0.1` | `sanitize` | Ringan dan cepat | Memindai puluhan lowongan sekaligus di Explore / Portal Scan |
| **Raw Passthrough (Tanpa Optimasi)** | `0.3` | `off` | Mengirim prompt apa adanya tanpa kompresi atau retry tambahan | Debugging atau membandingkan perilaku mentah model |

---

## 3. Cara Pakai di Menu User (`/prompts`)

Buka sidebar lalu klik **Prompt & Pipeline**.

### A. Mengaktifkan Template & Preset Secara Cepat
1. Pilih tab **Slot Fitur** di bagian atas (misalnya `Tailored CV` atau `Cover Letter`).
2. Di daftar kartu template, klik tombol **Pakai** pada template yang diinginkan.
3. Saat tombol **Pakai** diklik, dropdown **Pipeline Preset Aktif (Optimizer & Guardrails)** otomatis mengikuti `Pipeline Preset Default` milik template tersebut.
4. Anda tetap bisa mengganti **Pipeline Preset Aktif** kapan saja melalui dropdown di bagian atas tanpa mengubah isi prompt template.

### B. Membuat Template Custom Pribadi (`Duplicate & Edit`)
1. Pada kartu template yang paling mendekati kebutuhan Anda, klik **Duplicate & Edit**.
2. Isi kolom pada popup:
   - **Nama Template**: beri nama spesifik, misalnya `IoT Staff Manufaktur Cikarang`.
   - **Deskripsi**: ringkasan fungsi template.
   - **Pipeline Preset Default**: pilih preset bawaan yang paling cocok (misalnya **Strict Anti-Halusinasi** untuk CV teknis atau **Natural Human Writer** untuk Cover Letter).
   - **System Prompt** & **User Prompt Template**: sesuaikan instruksi. Anda dapat mengklik chip variabel (seperti `+ {{job_description}}`) untuk menyisipkan placeholder.
3. Klik **Preview Hasil Nyata** di dalam popup untuk melihat contoh output beserta warna *marking* penjelasan sebelum menyimpan.
4. Klik **Simpan & Aktifkan**. Template tersimpan dengan label **Custom Pribadi** dan langsung aktif untuk slot tersebut.
5. Jika di kemudian hari Anda mengedit ulang **Pipeline Preset Default** pada template yang sedang aktif, **Pipeline Preset Aktif** di dropdown luar otomatis ikut diperbarui.

### C. Membandingkan Hasil Antar Preset (`Bandingkan Preset A vs B`)
1. Pada kotak **Contoh Hasil Nyata Preset Aktif**, klik **Bandingkan Preset (A vs B)**.
2. Pilih **Preset A** dan **Preset B** (misalnya **Strict Anti-Halusinasi** vs **Natural Human Writer**), lalu pilih slot/template yang ingin diuji.
3. Sistem menampilkan kedua hasil berdampingan lengkap dengan **penandaan warna (*text marking*)** dan detail alasan mengapa AI memilih kata, struktur kalimat, atau menjaga metrik tertentu.

### D. Memantau Telemetri Pipeline
Di bagian bawah halaman `/prompts`, tabel **Telemetri Pipeline** menampilkan riwayat eksekusi akun Anda: jumlah token yang dihemat (`Hemat Token`), skor *Grounding* (`G:...`), skor *AI Slop* (`S:...`), serta status *Guardrails*.

---

## 4. Cara Pakai di Menu Admin (`/admin/prompts`)

Admin (memerlukan permission `admin.prompts.*`) dapat mengatur standar global untuk seluruh user:
- **Tab Master Templates**: menambah, mengedit, atau menetapkan template default global untuk setiap slot.
- **Tab Pipeline Presets**: membuat atau mengubah konfigurasi preset (temperature, level H47, retry Zod, mode Humanizer) serta men-generate `sampleOutput` beserta *annotations* agar langsung tampil sebagai cuplikan di kartu preset.
- **Tab Bandingkan Preset**: menguji perbandingan preset langsung dari panel admin.

---

## 5. Penggunaan via Public API (`POST /api/v1/tailored-cv`)

Aplikasi eksternal (seperti n8n, workflow otomatisasi, atau portofolio) dapat memilih preset/template secara eksplisit per request, atau membiarkannya mengikuti pilihan user di `/prompts`.

### Parameter Request Tambahan
- `presetId` *(opsional, string)*: ID preset pipeline (contoh: `"strict-anti-halu"`, `"human-natural-writer"`, `"balanced-recommended"`). Jika diisi, meng-override preset aktif user untuk request tersebut.
- `templateId` *(opsional, string)*: ID master atau custom template milik user untuk slot `tailored_cv`.
- `enablePipeline` *(opsional, boolean, default `true`)*: set `false` untuk melewati optimasi pipeline.

### Contoh Request
```bash
curl -X POST https://domain-anda/api/v1/tailored-cv \
  -H "Authorization: Bearer cops_tok_..." \
  -H "Content-Type: application/json" \
  -d '{
    "jobDescription": "Dibutuhkan IoT Staff untuk integrasi PLC, SCADA, dan monitoring OEE pabrik di Cikarang...",
    "presetId": "strict-anti-halu",
    "enablePipeline": true
  }'
```

### Response Telemetri (`aiTelemetry`)
Response API menyertakan ringkasan eksekusi pipeline pada field `aiTelemetry`, antara lain:
- `presetId` dan `templateId` yang dieksekusi
- `savedTokens` dan `savedPercent`
- `groundingScore` (0-100)
- `slopScore` (0-100, semakin rendah semakin natural)
- `humanized` (`true`/`false`) dan `guardrailBlocked` (`true`/`false`)

---

## 6. Rekomendasi Pengaturan Cepat Berdasarkan Kebutuhan

- **Melamar Posisi Teknis / Manufaktur / Engineering (CV ATS)**:
  - Slot `Tailored CV`: Template **Tech & Engineering Deep-Dive** + Preset **Strict Anti-Halusinasi**.
- **Cover Letter & Email HR (Lolos AI Detector)**:
  - Slot `Cover Letter`: Template **Problem-Solution Case Study** + Preset **Natural Human Writer**.
- **Screening Cepat Banyak Lowongan**:
  - Slot `Explore`: Template **Strict Dealbreaker Filter** + Preset **Fast Bulk Discovery**.
