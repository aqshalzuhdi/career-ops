# Evaluation: PT Siantar Top Tbk — Section Head Maintenance and Workshop

**Date:** 2026-12-18
**URL:** https://karir.siantartop.co.id/vacancy/detail/01M09ZDG0KQAHHBKYZTB22DA18
**Via:** —
**Archetype:** Not a target — no close match
**Score:** 1.5/5
**Decision:** Skip
**Legitimacy:** Proceed with Caution
**Work Auth:** ➖ Not needed
**PDF:** pending
**Verification:** unconfirmed (batch mode)

**Skip.** The posting is a plant maintenance supervisory role for mechanical/electrical technicians, while every piece of evidence in the candidate's file is software, application and IoT integration work with no people-management record.

---

## A) Role Summary

| Field | Finding |
|---|---|
| Archetype detected | Not a target — no close match (maintenance / plant-engineering line management). This is not a software, IoT-integration-engineering, or application-development role, and it is not a hybrid of two of the candidate's targets. |
| Domain | Traditional manufacturing / FMCG plant operations (production machinery maintenance, workshop) |
| Function | Manage (people + maintenance operations + department budget) |
| Seniority | Supervisor / Kepala Bagian (Section Head), stated as "Minimal 2 tahun pengalaman pada posisi yang sama" |
| Remote | Onsite — "Penempatan: Beji, Pasuruan" |
| Team size | Not stated. The JD refers to "tim teknik" responsible for maintenance, repair and upkeep of production machines; headcount, shift structure and reporting line are not given |
| Culture screen | **caution** — the JD assigns ownership of machine downtime ("meminimalkan waktu henti mesin") and of shift-level technician supervision without stating working hours, shift rotation or on-call expectations. That is an absence of evidence, not a negative finding: no explicit overtime, weekend or micromanagement language appears in the posting. |
| TL;DR | A factory maintenance section-head seat in Pasuruan requiring industrial machine repair experience and technician team leadership; the candidate matches the degree and the manufacturing context and nothing else that matters. |

**Culture screen detail.** Evidence found: none of the candidate's dealbreakers appear verbatim in the JD — no PHL status, no unpaid trial, no explicit after-hours mandate, no micromanagement language. Evidence missing: working hours, shift pattern, on-call policy, and whether the section head covers weekend production.

### Geo-mismatch check

Structured location field: "Beji, Pasuruan" (onsite). JD body states no remote or hybrid claim. No contradiction — no flag.

### Work-authorization check

The role is in Indonesia and the candidate is located in Pasuruan, East Java. No sponsorship question arises.

**➖ Not needed** — role is in the candidate's own country of residence and work.

### PcD-quota check

Not gated in (no Brazil-market posting, no `disability.br_pcd_quota_eligible` flag in the profile). No flag emitted.

---

## B) Match with CV

| Requirement | Importance | Match | JD signal | Evidence / gap |
|---|---|---|---|---|
| Deep understanding of production systems and experience maintaining/repairing industrial machinery | critical (stated) | ❌ Missing | "Pemahaman yang mendalam tentang sistem dan peralatan produksi, serta pengalaman dalam perawatan dan perbaikan mesin-mesin industri" | cv.md shows software and device integration (ESP32, TCP, RS485) but no industrial machine maintenance or repair anywhere |
| Leading and managing a technical team, motivating and developing it | critical (stated) | ❌ Missing | "Kemampuan kepemimpinan dan manajemen tim yang efektif, dengan kemampuan untuk memotivasi dan mengembangkan tim" | Every role in cv.md is individual-contributor; no direct reports, no supervisory scope |
| Supervising the engineering team responsible for production machine upkeep | critical (stated) | ❌ Missing | "Mengawasi dan mengelola tim teknik yang bertanggung jawab atas perawatan, perbaikan, dan pemeliharaan mesin-mesin produksi" | Core responsibility of the role; no equivalent in cv.md |
| Designing and implementing work-safety procedures and protocols | critical (stated) | ❌ Missing | "Merancang dan mengimplementasikan prosedur serta protokol keselamatan kerja yang efektif dalam proses kerjanya" | No K3 / HSE / safety-protocol work in cv.md |
| Developing and applying preventive maintenance plans | critical (stated) | ❌ Missing | "Mengembangkan dan menerapkan rencana pemeliharaan preventif untuk menjaga kondisi optimal mesin produksi" | No preventive- or corrective-maintenance programme experience |
| Minimum 2 years in the same position at a manufacturing company | critical (stated) | ⚠️ Partial | "Minimal 2 tahun pengalaman pada posisi yang sama di perusahaan manufaktur" | Manufacturing employer is present — PT. Dharma Electrindo Manufacturing, Oct 2024 – Jul 2026 — but as Application Development Staff, never as a maintenance section head |
| Identifying and resolving production technical issues to minimise machine downtime | critical (stated) | ⚠️ Partial | "Mengidentifikasi dan menyelesaikan masalah teknis yang timbul selama proses produksi untuk meminimalkan waktu henti mesin" | Adjacent only: built AMR transport system for 10+ production lines and a ticket system with 96%+ SLA; no machine-fault diagnosis or repair |
| Minimum D3 Teknik Mesin / Elektro | critical (stated) | ✅ Strong | "Minimal D3 Teknik Mesin/ Elektro" | Applied Bachelor's Degree in Electronics Engineering, PENS (cv.md, Education) — exceeds D3 in an adjacent engineering discipline |
| Managing department budget and resources efficiently | high (structural) | ❌ Missing | "Mengelola anggaran dan sumber daya departemen teknik secara efisien" (responsibility #6) | No budget ownership, cost-centre or procurement evidence in cv.md |
| Strong analytical skill on complex technical problems | high (structural) | ✅ Strong | "Memiliki kemampuan analitis yang kuat, dengan pengalaman dalam menyelesaikan masalah teknis yang kompleks" | CCS2/OCPP-to-CSMS architecture design; TCP calling system for 2+ AMRs; Laravel traceability app used by 1000+ operators |
| Good oral and written communication with related departments | high (structural) | ✅ Strong | "Keterampilan komunikasi yang baik, baik secara lisan maupun tertulis, untuk berinteraksi dengan bagian lain terkait" | 96%+ SLA ticket resolution across 8+ departments; forecast automation serving 50+ suppliers |

### Gaps

**1. Industrial machine maintenance and repair — ❌ Missing at critical.**
Hard blocker for a maintenance section head. Interview risk: the first technical question will be a machine-fault scenario ("a filling line stops mid-shift, walk me through it") and there is no answer grounded in the file. Mitigation: none available honestly. The adjacent evidence (ESP32/RS485/TCP device integration, AMR transport) supports *instrumentation and control* conversations, not mechanical/electrical repair. If the candidate applies anyway, the only defensible positioning is a maintenance-digitalisation angle (CMMS, downtime data capture, condition monitoring), which the JD does not ask for.

**2. Team leadership and technician management — ❌ Missing at critical.**
Hard blocker. Interview risk: "How many people have you managed, and how did you handle an underperformer?" has no answer in the primary files. Mitigation: lead with cross-functional influence instead — the 8+ department SLA rollout and the 50+ supplier automation are coordination achievements — but do not claim supervisory scope that does not exist.

**3. Supervising the maintenance team — ❌ Missing at critical.**
Same root cause as gap 2, at the level of the role's stated core responsibility. No mitigation beyond reframing as project delivery rather than line management.

**4. Work-safety protocol design (K3) — ❌ Missing at critical.**
Interview risk: a K3 question ("what does your JSA/HIRA process look like?") cannot be answered. Mitigation: none from the current file. Note that the same employer advertises a separate Staff HSE role, so this requirement will be assessed seriously.

**5. Preventive maintenance planning — ❌ Missing at critical.**
Interview risk: "Describe a PM schedule you built and how you set the interval." Mitigation: a fast, credible learning artefact is possible — a small CMMS/PM-scheduling side project built in Laravel would demonstrate the *concept* and the candidate's real strength, but it does not substitute for plant experience and should not be presented as if it did.

**6. Two years in the same position at a manufacturer — ⚠️ Partial at critical.**
Manufacturing context is genuine and verifiable; the position is not. Mitigation: state the manufacturing exposure plainly and do not blur "worked at a manufacturer" into "worked in maintenance".

**7. Production troubleshooting to reduce downtime — ⚠️ Partial at critical.**
Adjacent and worth stating: the AMR operations system and the ticket system both reduced operational friction on production lines. Mitigation: frame as "reduced downtime caused by information and transport flow", never as machine repair.

**8. Department budget management — ❌ Missing at high.**
Not decisive on its own. Mitigation: if asked, speak to scoping and sequencing decisions (delivering the forecast automation without added headcount) rather than claiming budget authority.

---

## C) Level and Strategy

**1. Level detected vs candidate's natural level.**
The JD sits at Section Head / Kepala Bagian — first-line management with budget ownership and 2+ years in the same position. The candidate's natural level for their actual archetype (software / application development) is mid-level individual contributor, roughly 2 years in. That is two moves away from this seat: one level up into supervision, and one domain sideways into mechanical/electrical maintenance.

**2. "Sell senior without lying" plan — not applicable in the usual sense.**
There is no honest bridge from full-stack delivery to machine maintenance supervision at the level this role requires. If the candidate nevertheless wants to make contact with PT Siantar Top, the only truthful pitch is a different one: an offer to support maintenance *digitalisation* — downtime data capture, spare-parts tracking, PM scheduling tooling — built on the Laravel/Flutter/device-integration record. Achievements to lead with in that conversation: the 96%+ SLA ticket system across 8+ departments, the AMR transport system serving 10+ production lines, and the supplier forecast automation that cut a one-day task to ~30 minutes. Present the manufacturing employer (PT. Dharma Electrindo Manufacturing) as plant-floor context, not as maintenance experience.

**3. "If they downlevel me" plan — not applicable.**
There is no downlevel version of this role that fits. A demotion to maintenance staff would be a worse fit than the section-head seat and would sit outside every target role in the profile. Do not negotiate into it.

---

## D) Comp and Demand

**Demand trend.** Section-head maintenance roles in the Pasuruan / PIER industrial corridor are a steady, recurring demand category: East Java's food and FMCG manufacturing base (Siantar Top, Indofood, Wings, Charoen Pokphand and their suppliers) hires maintenance leadership continuously, and the role typically fills in four to eight weeks. Demand for the role is not the constraint here; the candidate's fit is.

- **Company type:** Enterprise / traditional corporate — medium confidence; PT Siantar Top Tbk is a listed Indonesian snack manufacturer with plant sites in Sidoarjo, Pasuruan, Bekasi and Medan, and a formal HR process on its own careers portal.
- **Compensation reliability:** Unknown — no advertised salary figure; skip component split, detailed market rows, and HR verification questions.

---

## E) Customization Plan

This is a repositioning plan, not a tailoring plan. Tailoring a CV toward a maintenance-supervisor posting would mean writing claims the file does not support, which is out of bounds. If the candidate still wants to make contact, the goal is to redirect the conversation rather than to match the JD.

| # | Section | Current status | Proposed change | Why |
|---|---|---|---|---|
| 1 | Summary | Full-stack developer framing | Do not rewrite toward maintenance. If contacting this employer, add one sentence positioning the profile as maintenance/operations *software* — ticketing, AMR transport, traceability — not as maintenance engineering | The summary must stay true to the evidence; a maintenance rewrite would be unsupportable at interview |
| 2 | Work experience — Dharma Electrindo | Framed as application development | Surface the plant-floor context explicitly (production lines, warehouse, operators) so the manufacturing environment is visible | This is the only genuine overlap with the JD and it is currently buried |
| 3 | Skills | Software stack | Do not add mechanical, K3 or PM keywords that are not backed by experience | ATS keyword stuffing here would invite a screening call the candidate cannot survive |
| 4 | Education | Electronics Engineering, PENS | Lead with it only where an engineering-degree filter is the gate; it satisfies "Minimal D3 Teknik Mesin/Elektro" | It is the single cleanest requirement match in the whole posting |
| 5 | Target-role alignment | Profile targets are software/IoT roles | Treat this posting as out of scope; spend the effort on target-role applications instead | The profile's `min_score_to_apply` is 3.5 and this sits far below it |

**Top 5 CV changes (only if pursuing the digitalisation angle):** surface plant-floor context in the Dharma Electrindo bullets; quantify the production-line reach of the AMR system; name the departments served by the ticket system; state the operator count on the traceability app; move the electronics degree above the skills block.

**Top 5 LinkedIn changes (same condition):** headline to "Software engineer for manufacturing operations"; About section to lead with plant-floor systems; feature the AMR and ticketing projects; add "manufacturing" and "production systems" to the skills list; keep maintenance/mechanical terms out entirely.

---

## F) Interview Plan

Stories are mapped to the JD's requirements, but the mapping is thin by construction: five of the seven critical requirements have no story behind them. That gap is the finding, not a preparation problem.

| # | JD Requirement | STAR+R Story | S | T | A | R | Reflection |
|---|---|---|---|---|---|---|---|
| 1 | Minimise machine downtime / keep production running | SLA ticket system, 8+ departments | Support requests across the plant arrived through scattered channels with no priority order | Build a system that resolves tickets within target time and escalates in real time | Laravel/Flutter/MySQL system with FIFO prioritisation and WebSocket alerts | 96%+ of tickets resolved within target; KID PORTAL-IT 2025 award | Downtime caused by *information* flow is fixable with software; downtime caused by a failed bearing is not. Be explicit about which one this was |
| 2 | Coordinate with related departments | Supplier forecast automation | 50+ suppliers, 100+ materials each, forecast packs assembled by hand | Remove the manual assembly step without adding headcount | Automated document generation and distribution | Preparation cut from ~1 day to ~30 minutes | The hard part was mapping the process across departments, not the code. Lead with the mapping |
| 3 | Complex technical troubleshooting | TCP calling system for AMRs | Operators on 10+ production lines needed to request raw-material and finished-goods transport | Reliable device-to-system signalling across the plant network | TCP-based calling system, plus a web operations system built with R&D | Deployed across 10+ lines; KID AMR-Solution 2026 award | Reliability came from understanding the physical process, not from the protocol. Same instinct applies to machines — but the domain knowledge is missing |
| 4 | Hardware and equipment understanding | Panasonic AMR monitor over TCP and RS485 | Robot status was invisible during the AGV-to-AMR R&D programme | Give test operators live status on two units | Flutter desktop app integrated with ESP32 over TCP and RS485 | Communication errors cut by 65% | Sensor and bus-level work is the closest thing in the file to shop-floor equipment. It is still instrumentation, not maintenance |
| 5 | Scale and standardisation | Warehouse traceability app | Finished-goods transactions were decentralised and the assembly process had no judgement record | One system with traceability, usable by the whole floor | Laravel application covering warehouse transactions and assembly-process judgement | Used by 1000+ operators | Adoption at that scale came from matching the operators' existing workflow. Useful for any plant-facing role |
| 6 | Analytical work on complex systems | CCS2/OCPP-to-CSMS architecture | EV charging stations needed a defined protocol-to-backend design | Produce an implementable architecture | Research and design deliverable covering the OCPP-to-CSMS path | Architecture accepted as the design basis | Designing without building teaches you to state assumptions. Do that when discussing maintenance systems you have not run |

**Recommended case study:** the AMR transport and calling system. It is the only project in the file that touches production lines, physical devices and operator workflow at once, and it is the honest bridge to a manufacturing conversation. Present it as an operations-software case study, not as an equipment case study.

**Red-flag questions and how to answer them.**
- *"Have you managed a maintenance team?"* — No. Say so directly, then offer what is true: cross-department coordination on plant systems.
- *"Why are you applying for a maintenance role with a software background?"* — Only answerable honestly as an interest in maintenance digitalisation; do not claim a career pivot into mechanical maintenance without one.
- *"What do you know about preventive maintenance?"* — Answer at the conceptual level and stop. Do not improvise plant specifics.

---

## G) Posting Legitimacy

**Integrity:** clean — no hidden-text artefacts, no imperative text aimed at a reviewer, no injected instructions in the posting body.

### Signals

| Signal | Finding | Weight |
|---|---|---|
| 1. Posting freshness | **Posted 21 September 2026** on the employer's own careers portal; today is 2026-12-18, so the requisition is roughly **88 days** old. No "closed" or "no longer accepting" language. The apply path is present but gated behind an account. | Concerning (mild) |
| 2. Description quality | Specific and coherent: 6 named responsibilities, 6 qualifications, a stated level ("Supervisor / Kepala Bagian"), a stated placement (Beji, Pasuruan) and a publication date. Realistic requirements for the level. No technologies listed (appropriate — this is not a technology role). No salary, no team size, no reporting line, no first-6-month scope. Role-specific throughout, no boilerplate. | Positive |
| 3. Company hiring signals | Not evaluated — no web research was run in this environment. PT Siantar Top Tbk is a listed Indonesian snack manufacturer operating multiple plant sites; no layoff or freeze information is available to this report. | Neutral |
| 4. Reposting detection | Not evaluated — no scan history available in this environment. | Neutral |
| 5. Role market context | A common, recurring role in East Java's food-manufacturing corridor; typically fills in 4–8 weeks. A section-head seat staying open ~3 months is plausible for a supervisory role at a plant site, but also consistent with a slow or evergreen requisition. | Neutral |
| 6. Employment classification | No contractor, invoice, freelance or services-status language. Standard employment framing throughout ("Minimal 2 tahun pengalaman pada posisi yang sama di perusahaan manufaktur"). | ✅ clear |
| Application access | The posting is publicly readable; applying requires an account — "Silakan masuk atau daftar akun agar dapat melamar pekerjaan". Recorded as `application_access: login_required`. This is a form barrier, not evidence of posting status. | Neutral |

**Conditional signals 8–22:** none triggered. No benefits section (8), no third-party location tag (9), not agency-mediated (10), no immigration-status demand (11), no jurisdiction-prohibited content (12), no pay range (13–14), no AI-screening mention (15), no fixed-term language (16), role is in the candidate's own city so no relocation (17), no recruiter outreach (18), no vacancy-status statement (19), not unpaid (20), no candidate-paid fee (21), no accommodation notice (22).

**Assessment: Proceed with Caution.** The posting is genuine — it sits on the employer's own careers portal, the description is specific and internally consistent, and there are no ghost-job markers. The caution rests on one observation: a **~88-day-old** requisition. That is normal for a supervisory plant role and also normal for a requisition nobody is actively working. Nothing here suggests a fake posting.

**Context notes.** Traditional-manufacturing plant roles routinely stay open longer than software roles, and this one is at a plant site in Pasuruan rather than at head office. Age alone should not be read as a ghost-job signal.

---

## Verdict (lead)

**Skip.** Five of the posting's seven critical requirements — industrial machine maintenance, technician leadership, safety-protocol design, preventive maintenance planning, and budget ownership — have no supporting evidence anywhere in the candidate's file, and the role sits outside every target archetype in the profile.

---

## Risk Summary

| Signal | Status |
|--------|--------|
| Posting legitimacy | ⚠️ Proceed with Caution — requisition is ~88 days old on the employer's own board; apply path requires an account |
| Employment classification | ✅ clear |
| Culture screen | ⚠️ caution — JD assigns downtime-minimisation ownership and technician supervision but is silent on shifts, working hours and on-call |
| Interview red flags | — no interview sessions yet |
| AI claims vs. infrastructure | — not evaluated |
| AI-screening disclosure | — not evaluated |
| Fixed-term contract | ✅ no fixed term disclosed |
| Relocation purchasing power | — not evaluated |
| Vacancy-status disclosure | — no jurisdiction match |
| Unpaid placement | — not evaluated |
| Candidate-paid fee | — not evaluated |
| Accommodation notice | — no jurisdiction match |

---

## Score Evidence

| Dimension | Status | Evidence / observation | Unresolved question |
|---|---|---|---|
| CV match | supported | Degree requirement met (Electronics Engineering, PENS); manufacturing employer present; four of seven critical requirements have no supporting line in cv.md | None — the mismatch is structural and fully evidenced |
| North Star alignment | supported | `config/profile.yml` target_roles contains only software, IoT-integration and application-development titles; none matches plant maintenance supervision | None |
| Compensation | unknown | JD states no salary or range; no market data gathered in this environment | What the section-head band pays at this employer |
| Cultural signals | partial | No dealbreaker language in the JD; working hours, shift pattern and on-call policy are unstated | Whether the role covers weekend or shift production |
| Red flags | partial | Posting is genuine and specific; requisition is ~88 days old | Whether the req is actively being worked |

**Evidence confidence:** High — the reason for the low score is a documented absence of maintenance and people-management evidence across the primary files, not an inference.

**Verification priorities:**
1. Confirm working hours, shift rotation and on-call expectations before any commitment.
2. Confirm the salary band — nothing is advertised.
3. If contacting the employer at all, confirm whether a maintenance-digitalisation role exists separately from this shop-floor seat.

**Positioning band:** out_of_scope - the posting is a mechanical/electrical maintenance supervisory position and the candidate's evidence is software and IoT integration with no plant-maintenance or people-management record.

---

## Keywords extracted

perawatan mesin, pemeliharaan preventif, mesin produksi, waktu henti mesin, Section Head Maintenance, Workshop, teknik mesin, teknik elektro, perusahaan manufaktur, kepemimpinan tim, manajemen tim, K3, keselamatan kerja, anggaran departemen, troubleshooting teknis, sistem produksi, peralatan industri, komunikasi lintas departemen, supervisor produksi, perbaikan mesin

---

## Keyword Coverage

Manual estimate (the `keyword-match.mjs` script was not run in this environment; treat as indicative, not authoritative).

- **Coverage:** ~15% (3 of 20 matched)
- **Present:** teknik elektro (adjacent — Electronics Engineering), perusahaan manufaktur ("PT. Dharma Electrindo Manufacturing"), sistem produksi (partial — "10+ production lines", "production and warehouse")
- **Missing:** perawatan mesin, pemeliharaan preventif, mesin produksi, waktu henti mesin, Section Head Maintenance, Workshop, teknik mesin, kepemimpinan tim, manajemen tim, K3, keselamatan kerja, anggaran departemen, troubleshooting teknis, peralatan industri, komunikasi lintas departemen, supervisor produksi, perbaikan mesin

Do not add any of the missing terms to the CV — none reflects real experience in this file.

---

## Job Description (archived verbatim)

Posted: 21 September 2026

Lowongan Section Head Maintenance and Workshop | Karir PT Siantar Top, Tbk
Beranda
Lowongan Kerja
FAQ
Masuk
Daftar
Masuk
E-mail
Kata Sandi
Belum menerima email aktivasi?
Lupa Kata Sandi?
Masuk
Belum punya akun?
Daftar sekarang
Daftar
Buat akun untuk melanjutkan dan jelajahi lowongan pekerjaan baru.
Nama Lengkap
E-mail
Kata Sandi
Konfirmasi Kata Sandi
Dengan mendaftar, Saya menyetujui Kebijakan Privasi yang berlaku dan ketentuan proses rekrutmen.
Daftar
Lupa Kata Sandi
Masukkan alamat email terdaftar Anda di bawah ini. Kami akan mengirim instruksi untuk mereset kata sandi Anda.
E-mail
Kirim Tautan Reset
Ingat kata sandi? Masuk
Ganti Kata Sandi
Masukkan kata sandi baru Anda di bawah ini.
Kata Sandi Baru
Konfirmasi Kata Sandi Baru
Perbarui Kata Sandi
Kirim Ulang Link Aktivasi
Jika Anda sudah mendaftar tapi belum menerima email aktivasi, masukkan alamat email terdaftar Anda di bawah ini. Kami akan mengirim ulang link aktivasi agar Anda bisa menyelesaikan pendaftaran.
E-mail
Kirim Link Aktivasi
0%
Memuat halaman...
Section Head Maintenance and Workshop
PT Siantar Top Tbk
Deskripsi :
1. Mengawasi dan mengelola tim teknik yang bertanggung jawab atas perawatan, perbaikan, dan pemeliharaan mesin-mesin produksi.
2. Merancang dan mengimplementasikan prosedur serta protokol keselamatan kerja yang efektif dalam proses kerjanya.
3. Mengidentifikasi dan menyelesaikan masalah teknis yang timbul selama proses produksi untuk meminimalkan waktu henti mesin.
4. Mengembangkan dan menerapkan rencana pemeliharaan preventif untuk menjaga kondisi optimal mesin produksi.
5. Memantau dan mengevaluasi kinerja tim teknik, memberikan bimbingan dan pelatihan untuk meningkatkan keterampilan dan produktivitas.
6. Mengelola anggaran dan sumber daya departemen teknik secara efisien.
Kualifikasi :
1. Minimal D3 Teknik Mesin/ Elektro.
2. Minimal 2 tahun pengalaman pada posisi yang sama di perusahaan manufaktur.
3. Memiliki kemampuan analitis yang kuat, dengan pengalaman dalam menyelesaikan masalah teknis yang kompleks.
4. Pemahaman yang mendalam tentang sistem dan peralatan produksi, serta pengalaman dalam perawatan dan perbaikan mesin-mesin industri.
5. Kemampuan kepemimpinan dan manajemen tim yang efektif, dengan kemampuan untuk memotivasi dan mengembangkan tim.
6. Keterampilan komunikasi yang baik, baik secara lisan maupun tertulis, untuk berinteraksi dengan bagian lain terkait.
Tanggal Publikasi
21 September 2026
Level
Supervisor / Kepala Bagian (Kabag)
Penempatan
Beji, Pasuruan
Silakan masuk atau daftar akun agar dapat melamar pekerjaan
Lamar Sekarang
Lowongan Lainnya
Staff Market Research (Surveyor) - Denpasar
PT Siantar Top Tbk
Denpasar
- Melakukan peninjauan lapangan dan wawancara kepada konsumen terhadap respon produk yang dijual
- Membuat laporan hasil survey
09 September 2025
Lihat Detail
R&D Staff
PT Siantar Top Tbk
Pusat (Waru, Sidoarjo)
- Melakukan riset bahan baku yang sudah ada dan bahan baku baru dengan tes organoleptik
- Melakukan panel test produk hasil riset kepada tim R&D dan melakukan perbaikan bila nilai belum capai target
- Melakukan panel tes produk yang sudah lolos panelis internal ke Head dan berdiskusi bila ada perbaikan
27 Oktober 2025
Lihat Detail
Staff HSE
PT Siantar Top Tbk
Beji, Pasuruan
1. Menjalankan dan memastikan program K3 berjalan efektif
2. Memberikan pelatihan serta sosialisasi terkait K3 dan pencegahan kebakaran
3. Menyusun dan mengimplementasikan struktur P2K3, JSA, dan HIRA
4. Melakukan evaluasi serta pencegahan terhadap potensi insiden dan kecelakaan kerja
03 Januari 2026
Lihat Detail
Kepala Regu Forklift & Skid Loader
PT Siantar Top Tbk
Pusat (Waru, Sidoarjo)
- Melakukan analisis awal terhadap permasalahan alat berat sesuai job order.
- Melakukan perbaikan alat berat sesuai dengan jadwal.
- Berkoordinasi dengan Service Advisor untuk memastikan perbaikan berjalan sesuai standar.
- Menjaga kerapian area kerja serta memastikan proses perbaikan dilakukan secara tertib.
- Memastikan lingkungan kerja tetap aman, bersih, dan sesuai prosedur K3.
17 September 2025
Lihat Detail
Section Head – Assessment Center, Coaching & Counseling
PT Siantar Top Tbk
Pusat (Waru, Sidoarjo)
* Melakukan administrasi dan interpretasi alat tes psikologi
* Melakukan assessment kompetensi dan potensi karyawan
* Memberikan rekomendasi program peningkatan budaya kerja
* Memberikan konseling dasar bagi karyawan
12 Maret 2026
Lihat Detail
Kepala Divisi Teknik
PT Siantar Top Tbk
Beji, Pasuruan
1. Assist in planning and supervising maintenance activities for machines, facilities, and plant utilities.
2. Oversee preventive and corrective maintenance programs to minimize downtime.
3. Lead the engineering team in executing installation, repair, and modification projects for production equipment.
4. Troubleshoot and resolve technical issues to ensure smooth production processes.
5. Manage spare parts availability and monitor maintenance costs effectively.
6. Ensure all engineering activities comply with safety, GMP, and ISO standards.
7. Prepare reports on machine performance, downtime, and continuous improvement initiatives.
03 November 2025
Lihat Detail
Lihat Semua Lowongan
customerservice@siantartop.co.id
0 800-111-0000
Pabrik & Kantor
Sidoarjo Jl. Tambaksawah 21-23, Waru, Sidoarjo
Pasuruan Wonokoyo Wetan, Wonokoyo, Kec. Beji, Pasuruan 67154
Bekasi Jl. Narogong KM.7, Cipendawa No.7 Bojong Menteng, Rawa Lumbu, Bekasi 17117
Medan Jl. Raya Medan – Tanjung Morawa KM.12 Bangun Sari, Tanjung Morawa, Deli Serdang 20362
Sosial Media
© 2026 PT Siantar Top, Tbk. All rights reserved.

---

## Machine Summary

```yaml
company: "PT Siantar Top Tbk"
role: "Section Head Maintenance and Workshop"
score: 1.5
legitimacy_tier: "Proceed with Caution"
archetype: "Not a target — no close match"
final_decision: "Skip"
hard_stops: []
soft_gaps:
  - "No industrial machine maintenance or repair experience"
  - "No people-management or supervisory record"
  - "No K3 / work-safety protocol experience"
  - "No preventive maintenance planning experience"
  - "No department budget ownership"
  - "2 years at a manufacturer, but never in a maintenance position"
top_strengths:
  - "Applied Bachelor's in Electronics Engineering satisfies the D3 Teknik Mesin/Elektro requirement"
  - "Manufacturing-plant context at PT. Dharma Electrindo Manufacturing"
  - "Demonstrated complex technical problem solving (CCS2/OCPP-to-CSMS, TCP AMR calling system)"
  - "Cross-department coordination across 8+ departments and 50+ suppliers"
risk_level: "low"
confidence: "high"
work_auth: "➖ Not needed"
next_action: "Skip — plant maintenance supervisory role outside the candidate's software/IoT target set"
advertised_comp: null
posting_location: "Beji, Pasuruan, Indonesia"
application_access: "login_required"
evidence_freshness: "not_evaluated"
positioning_band: "out_of_scope"
positioning_band_reason: "Mechanical/electrical maintenance supervisory seat; candidate evidence is software and IoT integration with no plant-maintenance or people-management record"
positioning_band_evidence: "JD requires 'pengalaman dalam perawatan dan perbaikan mesin-mesin industri' and 'kemampuan kepemimpinan dan manajemen tim'; cv.md contains neither"
requirement_importance:
  - requirement: "Deep understanding of production systems and industrial machine maintenance/repair"
    importance: "critical"
    evidence: "stated"
    match: "missing"
  - requirement: "Leading and managing a technical team"
    importance: "critical"
    evidence: "stated"
    match: "missing"
  - requirement: "Supervising the engineering team responsible for production machine upkeep"
    importance: "critical"
    evidence: "stated"
    match: "missing"
  - requirement: "Designing and implementing work-safety procedures and protocols"
    importance: "critical"
    evidence: "stated"
    match: "missing"
  - requirement: "Developing and applying preventive maintenance plans"
    importance: "critical"
    evidence: "stated"
    match: "missing"
  - requirement: "Minimum 2 years in the same position at a manufacturing company"
    importance: "critical"
    evidence: "stated"
    match: "partial"
  - requirement: "Resolving production technical issues to minimise machine downtime"
    importance: "critical"
    evidence: "stated"
    match: "partial"
  - requirement: "Minimum D3 Teknik Mesin / Elektro"
    importance: "critical"
    evidence: "stated"
    match: "strong"
  - requirement: "Managing department budget and resources"
    importance: "high"
    evidence: "structural"
    match: "missing"
  - requirement: "Strong analytical skill on complex technical problems"
    importance: "high"
    evidence: "structural"
    match: "strong"
  - requirement: "Good oral and written communication with related departments"
    importance: "high"
    evidence: "structural"
    match: "strong"
risk_summary:
  posting_legitimacy: "proceed_with_caution"
  employment_classification: "clear"
  culture_screen: "caution"
  interview_redflags: "not_evaluated"
  ai_claims_vs_infrastructure: "not_evaluated"
  ai_screening_disclosure: "not_evaluated"
  fixed_term_contract: "no_fixed_term_disclosed"
  relocation_purchasing_power: "not_evaluated"
  vacancy_status_disclosure: "no_jurisdiction_match"
  unpaid_placement: "not_evaluated"
  candidate_paid_fee: "not_evaluated"
  accommodation_notice: "no_jurisdiction_match"
score_evidence:
  cv_match: "supported"
  north_star_alignment: "supported"
  compensation: "unknown"
  cultural_signals: "partial"
  red_flags: "partial"
confidence_gaps:
  - "Working hours, shift pattern and on-call expectations are unstated"
  - "No advertised salary band"
  - "Whether the ~88-day-old requisition is actively being worked"
```