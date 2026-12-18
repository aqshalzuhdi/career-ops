# Evaluation: PT Inertia Utama (Dexa Group) — Software Engineer (Junior/Middle)

**Date:** 2026-12-18
**URL:** https://id.jobstreet.com/id/job/96332940
**Via:** —
**Archetype:** Software Engineer / Full Stack Developer — matches your target role
**Score:** 3.0/5
**Decision:** Consider
**Legitimacy:** High Confidence
**Work Auth:** ⚠️ Unstated
**PDF:** pending
**Verification:** unconfirmed (batch mode)

**Consider.** The role and seniority band fit your target, but the required day-to-day stack is TypeScript/React/NestJS while your evidence is PHP/Laravel and Flutter, so the match rests on transferable full-stack work rather than a direct stack hit.

---

## A) Role Summary

| Field | Value |
|---|---|
| Archetype | Software Engineer (Full Stack), product/application engineering |
| Domain | Enterprise web + mobile business applications (manufacturing-adjacent group IT) |
| Function | Build |
| Seniority | Junior/Middle — "Fresh Graduates are welcome to apply, or 1-5+ years experience" |
| Remote | Onsite, full-time — "Willing to work on-site and full-time in Bintaro, South Tangerang" |
| Team size | Not stated |
| Culture screen | **caution** — three specific signals: a pedigree gate ("Bachelor degree in information technology from a **top university**"); a "Strong leadership and mentoring skills" requirement attached to a junior/middle individual-contributor opening, which usually means an unstated senior scope or a copy-pasted requirement; mandatory five-day on-site with no working-hours or overtime language anywhere in the posting. No interview stages are described at all, so the process is unknown rather than concerning. |

**Work authorization:** ⚠️ Unstated — the posting is a domestic Indonesian role in Bintaro and says nothing about sponsorship, and `config/profile.yml` has no `location.authorized_in` / `needs_sponsorship` keys to compare against. This tier is score-neutral; it is not a blocker and no flag line is raised.

**TL;DR:** A real, actively-managed full-stack opening at a Dexa Group member company, asking for a JavaScript/TypeScript stack (NestJS, React, Tailwind) that is adjacent to but not the same as your Laravel/Flutter evidence.

---

## B) Match with CV

| Requirement | Importance | Match | JD signal | Evidence / gap |
|---|---|---|---|---|
| Front-end: "Deep understanding of front-end technologies such as Tailwind, Javascript, Typescript, and popular frameworks like React" | critical (stated) | ⚠️ Partial | "Deep understanding of front-end technologies such as Tailwind, Javascript, Typescript, and popular frameworks like React." | `cv.md` lists JavaScript and Python/PHP/Dart only; TypeScript, React and Tailwind appear nowhere in `cv.md`. Your front-end evidence is Laravel-rendered web UI and Flutter mobile UI, which is genuine UI work in a different toolchain. |
| "Bachelor degree in information technology from a top university" | critical (stated) | ⚠️ Partial | "Bachelor degree in information technology from a top university." | `cv.md`: "Applied Bachelor's Degree in Electronics Engineering, Electronic Engineering Polytechnic Institute of Surabaya (PENS)". PENS is a well-regarded technical polytechnic, but the field is Electronics Engineering, not Information Technology. |
| Back-end: "Deep understanding of back-end technologies such as Node.js and popular frameworks like NestJS" | critical (structural) | ⚠️ Partial | Requirements section, "Deep understanding of back-end technologies such as Node.js and popular frameworks like NestJS." | `cv.md` skills list "Node.js, Express.js" — Node is present and Express is a direct sibling of NestJS conceptually, but no NestJS and no Node project appears in the experience bullets; the shipped back-end work is Laravel/PHP and CodeIgniter. |
| On-site, full-time in Bintaro, South Tangerang | critical (stated) | ⚠️ Partial | "Willing to work on-site and full-time in Bintaro, South Tangerang." | You are in Pasuruan, East Java. Jakarta/Jabodetabek is in your `target_locations`, so this is a relocation you have already declared acceptable — but it is a relocation, not a local commute. |
| "Fresh Graduates are welcome to apply, or 1-5+ years experience" | critical (stated) | ✅ Strong | "Fresh Graduates are welcome to apply, or 1-5+ years experience." | `cv.md`: Application Development Staff Oct 2024 – Jul 2026 plus three internships; roughly 2+ years of relevant professional work. Comfortably inside the band. |
| "Strong leadership and mentoring skills, with the ability to inspire and guide a development team" | high (stated) | ❌ Missing | "Strong leadership and mentoring skills, with the ability to inspire and guide a development team." | No line in `cv.md` describes leading, mentoring, reviewing, or directing other engineers. Your leadership evidence is cross-department coordination (8+ departments) and vendor/R&D collaboration, which is influence, not people management. |
| "Design and develop new features for web and mobile applications" | high (structural) | ✅ Strong | Core responsibility, first bullet under Job Description. | `cv.md`: Laravel web applications (ticketing, sales monitoring, warehouse traceability, assembly judgement) plus Flutter applications (ticket system, AMR monitor) — both web and mobile shipped, just not in React. |
| "Manage and optimize application databases to ensure efficiency and reliability" | high (structural) | ✅ Strong | Core responsibility, fifth bullet. | `cv.md` skills: "MySQL, PostgreSQL, Redis, SQL Server, ElasticSearch"; plus "Eliminate Excel crashes in sales monitoring by moving it to a Laravel web app that works with the full dataset" — a direct performance/scale fix. |
| "Conduct testing and debugging to ensure application quality and security" | high (structural) | ⚠️ Partial | Core responsibility, sixth bullet. | `cv.md` evidences maintenance and stability work ("Maintain and update application source code", 96%+ SLA resolution) but names no test framework, no automated test suite, and no security hardening. The apply form separately asks "Do you have Debugging experience?" — you can answer yes with the SLA/maintenance record. |
| "Collaborate with product and design teams to understand user needs and design effective solutions" | meaningful (structural) | ⚠️ Partial | Core responsibility, seventh bullet. | `cv.md` shows cross-functional delivery with R&D and 8+ departments, and building apps "used by 1000+ operators" — strong user-facing translation, but no named product manager or designer counterpart. |
| "Knowledge of ERP systems such as Manufacturing, Supply Chain Management or Product Lifecycle Management is a plus" | preferred (stated) | ✅ Strong | "Knowledge of ERP systems such as Manufacturing, Supply Chain Management or Product Lifecycle Management is a plus." | `cv.md`: supplier forecast automation for 50+ suppliers, centralized finished-goods warehouse transactions with traceability, production-line material transport system — this is exactly manufacturing/SCM domain exposure, from the operational side rather than an ERP product. |

+2 lower-importance requirements not listed (responsive/visually-appealing UI; source-code maintenance) — both covered in substance by rows above.

### Gaps

1. **React / TypeScript / Tailwind (critical).** Not a hard blocker, but the single biggest interview risk: this is the stack the team writes every day. Adjacent evidence exists — you ship UI in Laravel Blade and Flutter, you know JavaScript, and Flutter's component model maps onto React's mental model closely enough to learn fast. **Mitigation:** before applying, build one small public React + TypeScript + Tailwind app on your portfolio (`asal.my.id` / GitHub) — something that mirrors a real business screen, e.g. a production-line status board. Then the cover letter can say "I built this in React/TS/Tailwind" rather than "I am willing to learn". In the interview, name the transfer explicitly: component composition, state, and props are the same concepts you already use in Flutter widgets.
2. **NestJS (critical).** You have Express and Laravel, both of which give you routing, middleware, DI-adjacent patterns and ORM usage. **Mitigation:** one small NestJS service (module, controller, service, one PostgreSQL entity) alongside the React project closes this convincingly. Do not claim NestJS experience you do not have — claim "Node/Express in production, NestJS architecture understood and prototyped".
3. **Degree field vs "IT from a top university" (critical).** This is an HR filter you cannot change and should not argue with. PENS is a credible technical institution and your degree is engineering, not a soft subject. **Mitigation:** lead with demonstrable output — 2+ years shipping production systems, two internal awards (KID PORTAL-IT 2025, KID AMR-Solution 2026), a public portfolio. If the filter is applied mechanically, no wording fixes it; if a human reads it, the portfolio does.
4. **Leadership and mentoring (high).** You have no direct reports, and claiming otherwise would be caught in one question. **Mitigation:** reframe honestly as technical leadership — you defined the CCS2/OCPP-to-CSMS architecture as a design deliverable, you coordinated across 8+ departments, and you worked alongside R&D to deliver the AMR operations system. Say plainly: "I have led technical decisions and cross-team delivery, not yet a team of engineers — that is the step I am looking for."
5. **Relocation to Bintaro (high).** Not a skills gap but a practical one. **Mitigation:** state availability and a realistic start date up front in the application, since the posting is on-site and the recruiter will screen for it.

---

## C) Level and Strategy

**Level detected:** Junior/Middle, with fresh-graduate entry explicitly allowed. **Your natural level for this archetype:** solid mid-level full-stack (2+ years owning features end-to-end, database design through real-time UI). You sit in the upper half of the advertised band.

**Sell senior without lying:**
- Lead with ownership scope, not years: "owned features from database schema to real-time UI, including WebSocket, MQTT and TCP device communication."
- Quantify relentlessly — these are your strongest cards and they are all real: 96%+ SLA resolution across 8+ departments; supplier forecast preparation cut from ~1 day to ~30 minutes for 50+ suppliers; 1000+ operators on the traceability app; 2+ AMRs on your calling system.
- Position hardware/IoT integration (ESP32, TCP, RS485, OCPP/CCS2) as the differentiator the other candidates for this role will not have. A manufacturing-group IT team values someone who can talk to a machine as well as a database.
- Frame the stack switch as deliberate breadth: "PHP/Laravel and Dart/Flutter today, JavaScript on the backend already, and the front-end toolchain is the next thing I am shipping in." Do not pretend the switch already happened.

**If they downlevel you to junior:** accept only if the fixed base is fair for a Bintaro on-site role, and negotiate in writing a 6-month review with named criteria (owning a feature end-to-end, shipping in React/TS, one cross-team delivery). Get the review date into the offer letter, not just the conversation.

---

## D) Comp and Demand

**Demand trend (qualitative only):** Software Engineer with a JavaScript/TypeScript stack is one of the highest-volume roles in Jabodetabek, and mid-level full-stack candidates are the most contested segment. A manufacturing-group IT subsidiary typically hires in small numbers and fills in 4–8 weeks, often slower than a product startup. No live market research was performed in this run — no web research tooling was available — so treat this as context, not data.

- **Company type:** Enterprise / traditional corporate — medium confidence. The posting is from "PT Inertia Utama (Member of Dexa Group)", a group subsidiary rather than a product startup: formal requirements list, "top university" filter, structured screening questions. Salary bands are typically formal but not publicly published.
- **Compensation reliability:** Unknown — no advertised salary figure; skip component split, detailed market rows, and HR verification questions.

The posting itself declines to show a number: "Masuk dan isi ekspektasi gaji untuk cek kecocokan" (log in and enter your salary expectation to check fit). Budget exists but is gated behind the form, which means your stated expectation will screen you before a human reads the CV. Answer it with a researched range for an on-site mid-level full-stack role in South Tangerang, not with a number below your floor.

---

## E) Customization Plan

| # | Section | Current status | Proposed change | Why |
|---|---|---|---|---|
| 1 | Summary | "Full-stack developer (Laravel, Flutter) with 2+ years…" | Add one clause naming JavaScript/Node and a front-end migration intent: state Laravel/Flutter as primary, Node/Express as production, React/TS as the active next step — only if the React project from Gaps item 1 actually exists | The JD's first screen is stack keywords; the summary is what the recruiter reads first |
| 2 | Skills — Frameworks | "Laravel, CodeIgniter, Node.js, Express.js, Flutter, Django" | Reorder so Node.js/Express.js lead the line, and add React/TypeScript/Tailwind/NestJS only after the portfolio project exists | Keyword order signals primary stack; never list what you cannot defend |
| 3 | Experience bullets | Bullets are dense and run three clauses long | Split the ticketing-system bullet into two: one for the SLA result, one for the real-time WebSocket architecture | The JD asks for back-end depth; splitting exposes the architecture rather than burying it |
| 4 | Add a Projects section | Absent from `cv.md` | Add 1–2 short entries: the React/TS/Tailwind app and the NestJS service, with GitHub links | Directly closes the two critical gaps with evidence rather than claims |
| 5 | Degree line | "Applied Bachelor's Degree in Electronics Engineering, PENS" | Keep as-is; add one line under it noting the software engineering concentration (RPL vocational background) and the portfolio | Do not disguise the field — bridge it, since the "top university IT" filter is the weakest link in the application |

**Top 5 LinkedIn changes:** (1) headline → "Full-Stack Developer — Laravel, Node.js, Flutter | Building for manufacturing & IoT"; (2) About section rewritten around the three quantified outcomes, not the tech list; (3) add React/TypeScript/Tailwind to Skills once demonstrated; (4) pin the AMR and supplier-forecast projects to Featured; (5) set Open-to-work for Software Engineer / Full Stack in Jakarta Raya so you surface in Jabodetabek recruiter searches.

---

## F) Interview Plan

| # | JD Requirement | STAR+R Story | S | T | A | R | Reflection |
|---|---|---|---|---|---|---|---|
| 1 | Back-end services; database management; quality and reliability | Ticketing system with FIFO prioritisation | IT support across 8+ departments had no tracked intake | Replace ad-hoc requests with a system meeting an SLA | Built Laravel + MySQL + Flutter with FIFO queueing and WebSocket real-time alerts | 96%+ of tickets resolved within target; KID PORTAL-IT 2025 award | Queue discipline mattered more than the UI — prioritisation rules were the product |
| 2 | Real-time services and system integration | TCP calling system for AMRs | Operators on 10+ production lines needed to summon material transport | Give operators a reliable call mechanism tied to robot state | Built the TCP calling layer for 2+ AMRs, then a web operations system with R&D | KID AMR-Solution 2026; live across 10+ lines | Protocol timing failures were the real risk, not features — I would instrument earlier next time |
| 3 | Deliver measurable business impact | Supplier forecast automation | 50+ suppliers, 100+ materials each, ~1 day of manual document work | Automate generation and distribution | Automated document generation and delivery inside the existing Laravel stack | Preparation cut from ~1 day to ~30 minutes | I should have involved the purchasing team in design earlier; requirements shifted twice |
| 4 | Database performance and optimisation | Sales monitoring migration off Excel | Excel crashed on the full dataset | Make the full dataset usable | Moved monitoring to a Laravel web app querying the complete dataset | Excel crashes eliminated, full data visible | The fix was query design and indexing, not a rewrite — I now profile before rebuilding |
| 5 | Scale and traceability | Warehouse and assembly judgement app | Finished-goods transactions were scattered; assembly needed traceability | Centralise and make it auditable | Built the Laravel app centralising transactions with assembly-process judgement | Used by 1000+ operators | At that user count, permissions and audit trails are the feature, not the form |
| 6 | Front-end quality; device integration | Panasonic AMR monitor | AGV-to-AMR R&D had no live robot visibility across 2 test units | Real-time status display | Flutter desktop app over TCP and RS485 to ESP32 | Communication errors cut by 65% | Desktop UI over a flaky serial link taught me to design for disconnection first |
| 7 | API design and integration | LinkSmart API endpoints | 3+ internal systems exchanging data manually | Automate the exchange | 15+ REST endpoints in CodeIgniter 3, plus e-Notaris fixes | Data exchange automated across 3+ systems | Contract-first design would have saved two rounds of rework |
| 8 | Architecture and learning new domains | CCS2/OCPP-to-CSMS architecture | EV charging had no defined path from charger to management system | Produce a design deliverable | Researched the protocol family and defined the architecture | Design delivered as the project's foundation | Writing the design down was the value; the protocol details will date, the structure will not |

**Recommended case study to present:** the ticketing system plus the AMR operations system, back to back — the first proves you can own a product end-to-end and hit a measurable SLA, the second proves you can integrate software with physical operations. Together they are exactly the profile of a manufacturing-group software engineer.

**Red-flag questions and answers:**
- *"You don't have React or TypeScript on your CV — why are you applying?"* → Answer with the transfer, the shipped project, and the timeline. Do not bluff; they will open the repo.
- *"You have no team leadership experience — the JD asks for mentoring."* → "I have led technical decisions and cross-team delivery, not a team of engineers. That is the step I am taking, and I would expect to earn it with shipped work."
- *"Your degree is Electronics Engineering, not IT."* → "Correct. I came through software engineering vocational school and then shipped production software for two years — the portfolio is the evidence."
- *"Why leave your current company?"* → Keep it forward-looking: breadth of stack and a bigger engineering team, never a complaint about the current employer.

---

## G) Posting Legitimacy

**Integrity:** not evaluated — the posting guard could not be executed in this headless run (no shell or filesystem tooling). The posting text was read in full and contains no imperative instructions aimed at an evaluator or hidden-scoring text.

**Assessment: High Confidence.**

| Signal | Finding | Weight |
|---|---|---|
| Posting freshness | "Diposting 11 hari yang lalu" (11 days ago); "Aktif merespons lamaran" (actively responding) shown; apply path present with a screening-question set | Positive |
| Description quality | Names concrete technologies (Tailwind, JS/TS, Node.js, NestJS, Express, MySQL, Redis, MongoDB, PostgreSQL), states on-site location precisely, distinguishes requirements from "a plus" items. Missing: team size, reporting line, first-6-months scope, salary. Mild internal tension: "Strong leadership and mentoring skills" attached to a junior/middle posting | Positive / Neutral |
| Company hiring signals | Company research (layoffs, hiring freeze) was not performed — no web research tooling in this run. PT Inertia Utama is presented as a Dexa Group member, an established Indonesian consumer healthcare group, which is a stable-employer context rather than a startup | Unknown |
| Reposting detection | Could not check scan history (no tooling). No duplicate observed in this session | Unknown |
| Role market context | Software Engineer is a high-volume, fast-filling role type in Jabodetabek; the posting's specificity is consistent with a real requisition | Neutral |
| Employment classification | No contractor/services language — no "invoice", "consultant", "freelance", or "service agreement". Full-time employment framing throughout | Positive (clear) |
| AI-buzzword vs. infrastructure | No AI or transformation language anywhere in the posting | N/A |

**Context notes:** No date-of-posting calendar date is shown, only a relative age. The presence of a structured screening-question set ("Apakah kamu memiliki Gelar S1?", "Do you have Debugging experience?") indicates an actively-maintained requisition rather than an evergreen pipeline posting. Signals 8–17 and 19–22 were checked against their triggers and none applied: no country-mismatched employment terminology, no third-party location tag to compare, not agency-mediated, no immigration-status demand, no advertised comp range or fixed figure, no fixed-term language, no AI-screening mention, no vacancy-status statement, not unpaid, no candidate fees, no accommodation statement. Relocation purchasing power could not be computed because no gross salary figure exists.

---

## Verdict (lead)

**Consider.** The role type, seniority band and industry domain all fit, and the posting is clean, but the required React/TypeScript/NestJS stack is not evidenced in your CV, so a portfolio project closes the gap before an application does.

---

## Risk Summary

| Signal | Status |
|--------|--------|
| Posting legitimacy | ✅ High Confidence |
| Employment classification | ✅ clear |
| Culture screen | ⚠️ caution — "top university" pedigree filter, mentoring requirement on a junior/middle IC role, mandatory on-site with no working-hours language |
| Interview red flags | — no interview sessions yet |
| AI claims vs. infrastructure | — not evaluated |
| AI-screening disclosure | — no jurisdiction match |
| Fixed-term contract | ✅ no fixed term disclosed |
| Relocation purchasing power | — not evaluated (no advertised gross salary figure) |
| Vacancy-status disclosure | — no jurisdiction match |
| Unpaid placement | — not evaluated (no unpaid or school-placement statement) |
| Candidate-paid fee | — not evaluated (posting silent on fees) |
| Accommodation notice | — no jurisdiction match |

---

## Score Evidence

| Dimension | Status | Evidence | Unresolved question |
|---|---|---|---|
| CV match | partial | `cv.md` shows strong full-stack breadth, database depth and manufacturing domain fit, but zero React/TypeScript/Tailwind/NestJS evidence against the JD's core stack | How much of the team's daily work is genuinely React/TS vs. maintenance of existing apps? |
| North Star alignment | supported | "Software Engineer" and "Full Stack Developer" are both in `config/profile.yml` → `target_roles`; "Jabodetabek" is in `target_locations`; seniority band (0–5 yrs) matches your 2+ years | Whether an enterprise-group application role still develops the stack you want long-term |
| Compensation | unknown | The posting states no figure — "Masuk dan isi ekspektasi gaji untuk cek kecocokan" | What the fixed base is for an on-site mid-level role in Bintaro |
| Cultural signals | partial | No hours/overtime language, no team size, no interview process described; the pedigree filter and the mentoring requirement both suggest a formal, seniority-conscious environment | Whether five-day on-site is strictly enforced and whether overtime is compensated |
| Red flags | supported | No contractor language, no fees, no unpaid trial, no bond, active posting | — |

**Evidence confidence:** Medium — the CV-to-JD comparison is well-grounded in your actual documents, but compensation, culture and team context are entirely unobserved.

**Verification priorities:** (1) confirm the fixed base and whether the salary expectation form auto-screens; (2) ask which of React/TS/NestJS is actually used daily versus listed aspirationally; (3) ask whether the mentoring requirement reflects an unstated senior scope.

**Positioning band:** target — Software Engineer is an explicit `target_roles` entry, Jabodetabek is an explicit `target_locations` entry, and the advertised 0–5 year band sits around your 2+ years of professional experience.

---

## Keywords extracted

Software Engineer, Full Stack Developer, web and mobile applications, Tailwind, JavaScript, TypeScript, React, Node.js, NestJS, Express.js, backend services, REST, MySQL, Redis, MongoDB, PostgreSQL, database optimization, testing and debugging, responsive UI, ERP, Manufacturing, Supply Chain Management, Product Lifecycle Management, on-site Bintaro

## Keyword Coverage

Coverage check not run — `keyword-match.mjs` requires shell access, which was not available in this headless run. Manual read of `cv.md` against the list above: clearly present are Node.js, Express.js, JavaScript, MySQL, Redis, PostgreSQL, database work, testing/debugging (as maintenance), mobile applications (Flutter) and manufacturing/SCM domain. Clearly absent are TypeScript, React, Tailwind, NestJS and MongoDB. Do not add the absent ones to the CV until the portfolio evidence exists.

## Job Description (archived verbatim)

Posted: not visible as a date in source — shown as "Diposting 11 hari yang lalu" (11 days ago)

Aktif merespons lamaran
Software Engineer (Junior/Middle)
PT Inertia Utama (Member of Dexa Group) 
Lihat semua lowongan kerja
South Tangerang, Banten
Developer/Programmer (Teknologi Informasi & Komunikasi)
Full time
Masuk dan isi ekspektasi gaji untuk cek kecocokan
Diposting 11 hari yang lalu
Lamaran Cepat
Simpan
Job Description:

Design and develop new features for web and mobile applications.

Maintain and update application source code to ensure stability and performance.

Create responsive and visually appealing user interfaces using Tailwind, JavaScript and/or Typescript.

Develop back-end services using programming languages such as Node.js, NestJS, and/or Express.js.

Manage and optimize application databases to ensure efficiency and reliability.

Conduct testing and debugging to ensure application quality and security.

Collaborate with product and design teams to understand user needs and design effective solutions.

Requirements:

Bachelor degree in information technology from a top university.

Fresh Graduates are welcome to apply, or 1-5+ years experience.

Deep understanding of back-end technologies such as Node.js and popular frameworks like NestJS.

Deep understanding of front-end technologies such as Tailwind, Javascript, Typescript, and popular frameworks like React.

Extensive experience with database systems such as MySQL, Redis, MongoDB, or PostgreSQL.

Strong leadership and mentoring skills, with the ability to inspire and guide a development team.

Knowledge of ERP systems such as Manufacturing, Supply Chain Management or Product Lifecycle Management is a plus.

Willing to work on-site and full-time in Bintaro, South Tangerang.

Lihat peluang & kecocokan kamu
Tingkat respons lamaran
Kesesuaian gaji
Jumlah pelamar
Masuk
Daftar
Pertanyaan dari perusahaan
Lamaran kamu akan mencakup pertanyaan-pertanyaan berikut:
Pernyataan mana di bawah ini yang paling mendeskripsikan hakmu bekerja di Indonesia?
Berapa gaji bulanan yang kamu inginkan?
Berapa tahun pengalaman kerjamu sebagai software engineer?
Kualifikasi mana yang kamu miliki?
Apakah kamu memiliki Gelar S1?
Do you have Debugging experience?
Apakah kamu memiliki pengalaman menggunakan Sistem Manajemen Basis Data?
Laporkan iklan lowongan ini
Hati-hati
Jangan berikan detail bank atau kartu kredit kamu saat mengirimkan lamaran kerja.
Pelajari cara melindungi diri kamu
Laporkan iklan lowongan ini⁠
Lowongan pilihan
IT BACKEND DEVELOPER
PT. Pelangi Indodata
South Cikarang, West Java, ID
10 hari yang lalu
Fullstack Developer
PT. LIFETIME DESIGN
South Jakarta, Jakarta, ID
7 hari yang lalu
Full Stack Developer
PT Mitra Inti Solusindo
Tangerang, Banten, ID
16 hari yang lalu
Apa yang bisa saya dapatkan sebagai Software Engineer
Lihat informasi gaji yang lebih mendetail

## Machine Summary

```yaml
company: "PT Inertia Utama (Dexa Group)"
role: "Software Engineer (Junior/Middle)"
score: 3.0
legitimacy_tier: "High Confidence"
archetype: "Software Engineer / Full Stack Developer"
final_decision: "Consider"
hard_stops: []
soft_gaps:
  - "React / TypeScript / Tailwind not evidenced in cv.md — core of the JD's front-end stack"
  - "NestJS not evidenced; Node.js/Express.js only, and no Node project in experience bullets"
  - "Degree is Electronics Engineering (PENS), not IT from a top university"
  - "No people leadership or mentoring evidence for the stated leadership requirement"
  - "Requires relocation from Pasuruan, East Java to Bintaro, South Tangerang"
top_strengths:
  - "0-5 year band matches 2+ years of professional full-stack delivery"
  - "Database breadth matches directly: MySQL, PostgreSQL, Redis, SQL Server, ElasticSearch"
  - "Manufacturing / SCM domain exposure matches the ERP 'plus' requirement"
  - "Shipped both web (Laravel) and mobile (Flutter) applications end to end"
  - "IoT and real-time integration (TCP, WebSocket, MQTT, ESP32) differentiates from typical applicants"
risk_level: "low"
confidence: "medium"
work_auth: "unstated"
next_action: "Build a small React + TypeScript + Tailwind project and a NestJS service for the portfolio, then apply with the tailored CV and a stated salary expectation researched for on-site mid-level South Tangerang roles."
advertised_comp: null
posting_location: "Bintaro, South Tangerang, Banten, Indonesia (on-site, full-time)"
evidence_freshness: "not_evaluated"
positioning_band: "target"
positioning_band_reason: "Software Engineer is an explicit target role, Jabodetabek is an explicit target location, and the advertised 0-5 year band sits around the candidate's 2+ years."
positioning_band_evidence: "config/profile.yml target_roles includes 'Software Engineer' and 'Full Stack Developer'; target_locations includes 'Jabodetabek'; JD states 'Fresh Graduates are welcome to apply, or 1-5+ years experience'."
requirement_importance:
  - requirement: "Front-end: Tailwind, JavaScript/TypeScript, React"
    importance: "critical"
    evidence: "stated"
    match: "partial"
  - requirement: "Bachelor degree in information technology from a top university"
    importance: "critical"
    evidence: "stated"
    match: "partial"
  - requirement: "Back-end: Node.js and frameworks such as NestJS"
    importance: "critical"
    evidence: "structural"
    match: "partial"
  - requirement: "On-site full-time in Bintaro, South Tangerang"
    importance: "critical"
    evidence: "stated"
    match: "partial"
  - requirement: "Fresh graduate or 1-5+ years experience"
    importance: "critical"
    evidence: "stated"
    match: "strong"
  - requirement: "Strong leadership and mentoring skills"
    importance: "high"
    evidence: "stated"
    match: "missing"
  - requirement: "Design and develop features for web and mobile applications"
    importance: "high"
    evidence: "structural"
    match: "strong"
  - requirement: "Manage and optimize application databases"
    importance: "high"
    evidence: "structural"
    match: "strong"
  - requirement: "Conduct testing and debugging"
    importance: "high"
    evidence: "structural"
    match: "partial"
  - requirement: "Collaborate with product and design teams"
    importance: "meaningful"
    evidence: "structural"
    match: "partial"
  - requirement: "ERP / Manufacturing / SCM / PLM knowledge"
    importance: "preferred"
    evidence: "stated"
    match: "strong"
risk_summary:
  posting_legitimacy: "high_confidence"
  employment_classification: "clear"
  culture_screen: "caution"
  interview_redflags: "not_evaluated"
  ai_claims_vs_infrastructure: "not_evaluated"
  ai_screening_disclosure: "no_jurisdiction_match"
  fixed_term_contract: "no_fixed_term_disclosed"
  relocation_purchasing_power: "not_evaluated"
  vacancy_status_disclosure: "no_jurisdiction_match"
  unpaid_placement: "not_evaluated"
  candidate_paid_fee: "not_evaluated"
  accommodation_notice: "no_jurisdiction_match"
score_evidence:
  cv_match: "partial"
  north_star_alignment: "supported"
  compensation: "unknown"
  cultural_signals: "partial"
  red_flags: "supported"
confidence_gaps:
  - "Fixed base salary and whether the expectation form auto-screens candidates"
  - "Which of React/TypeScript/NestJS the team actually uses daily"
  - "Whether the mentoring requirement signals an unstated senior scope"
```<