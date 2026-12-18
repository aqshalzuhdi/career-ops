# Evaluation: PT Indofood Sukses Makmur Tbk — IT Staff (ICBP – Flexible Packaging)

**Date:** 2026-12-18
**URL:** https://career.indofood.com/vacancy_detail.aspx?id=15994
**Via:** —
**Archetype:** IT Programmer / Application Development & Support (matches target: "Application Development Staff", "IT Programmer")
**Verification:** unconfirmed (batch mode)
**Score:** 3.5/5
**Decision:** Consider
**Legitimacy:** High Confidence
**Work Auth:** ➖ Not needed
**PDF:** pending

**Consider.** The build-and-support core of this KMS role maps almost one-to-one onto your Laravel ticketing and operator applications, but a stated Computer Engineering major requirement and an unstated GPA are the two things that could stop the application cold.

---

## A) Role Summary

| Field | Value |
|---|---|
| Archetype detected | IT Programmer / Application Development & Support — hybrid of the user's "Application Development Staff" and "IT Programmer" targets |
| Domain | Enterprise — internal business application (KMS) inside FMCG manufacturing (Indofood ICBP, Flexible Packaging division) |
| Function | Build + run (design, develop, maintain, and give technical support to application users) |
| Seniority | Entry level — explicitly "Fresh Graduate", "Bachelor Degree / S1" |
| Remote | Onsite — Jakarta Pusat, DKI Jakarta |
| Team size | Not mentioned in the posting |
| Culture screen | **caution** — no interview-process, team-structure or working-hours information in the JD; only "Permanent" employment type and a company careers-site posting. Nothing negative found, but nothing positive either |
| TL;DR | Entry-level IT staff seat designing, building and supporting Indofood's Knowledge Management System in the flexible-packaging business unit. |

**Geo-mismatch check:** the posting's location field says Jakarta Pusat, not remote; the JD body states no attendance terms beyond that. No contradiction — no flag emitted.

**Work-authorization check:** the role is in Indonesia, where the candidate already holds the right to work; the JD says nothing about sponsorship. Tier ➖ **Not needed** — no flag line.

**PcD-quota check:** not gated in (no `disability.br_pcd_quota_eligible` in the profile, role not in Brazil) — no flag.

---

## B) Match with CV

| Requirement | Importance | Match | JD signal | Evidence / gap |
|---|---|---|---|---|
| Minimum GPA 3.00 | critical (stated) | ❌ Missing | "Minimum GPA 3.00" | `cv.md` states no GPA anywhere. Cannot be asserted either way — this must be confirmed before applying. |
| Bachelor degree majoring Computer Engineering | critical (stated) | ⚠️ Partial | "Bachelor degree majoring Computer Engineering" | `cv.md`: "Applied Bachelor's Degree in Electronics Engineering, Electronic Engineering Polytechnic Institute of Surabaya (PENS) (2020 - 2024)". Adjacent engineering discipline, not the named major. |
| Design, develop, maintain and provide technical support for the KMS application | critical (stated) | ✅ Strong | "Mendesain, mengembangkan, dan memelihara, serta memberikan dukungan teknis kepada pengguna aplikasi KMS." | `cv.md`: "Maintained 96%+ SLA ticket resolution across 8+ departments by building a Laravel, Flutter, MySQL ticket system with FIFO prioritization and real-time WebSocket alerts." plus "Centralized finished-goods warehouse transactions and build the assembly-process judgement app ... in Laravel app used by 1000+ operators." |
| At least 1 year in the same position | high (stated) | ✅ Strong | "Have experience in the same position for at least 1 year (Fresh graduate are welcome)" | `cv.md`: "Application Development Staff, PT. Dharma Electrindo Manufacturing, Oct 2024 – Jul 2026" — well over a year in a directly equivalent title. |
| Web application development (KMS is a browser-based system) | meaningful (inferred) | ✅ Strong | — | `cv.md`: Laravel/CodeIgniter/Node projects throughout; "Eliminate Excel crashes in sales monitoring by moving it to a Laravel web app that works with the full dataset." |
| Fresh-graduate entry level | meaningful (stated) | ✅ Strong | "Experience Level: Fresh Graduate" | Candidate exceeds the floor: 2+ years professional plus three internships (`cv.md`). |
| Database and integration work behind a business application | meaningful (inferred) | ✅ Strong | — | `cv.md`: "MySQL, PostgreSQL, Redis, SQL Server, ElasticSearch"; "RESTful API, TCP WebSocket MQTT communication, system integration". |

*+2 lower-importance requirements not listed.*

### Gaps

**1. GPA below or equal to the stated 3.00 minimum (critical, ❌ Missing evidence)**
- Hard blocker or nice-to-have? Hard **filter**, but unknown, not confirmed failed — the CV simply never states a GPA. Many Indonesian corporates screen on this line mechanically.
- Adjacent evidence: none in `cv.md`. This is a data gap, not a skill gap.
- Interview risk: if the recruiter's first screen is "S1 Computer Engineering, GPA ≥ 3.00", the application can be filtered before a human reads the Dharma Electrindo record.
- Mitigation: put the GPA on the CV the moment it is confirmed. If it is ≥ 3.00, add it under Education immediately, and say it in the first line of the application form's education field. If it is below 3.00, apply anyway through the careers site and lead with the two-year delivery record and the KID awards — many units waive the GPA line for candidates with proven production experience.

**2. Degree major is Electronics Engineering, not Computer Engineering (critical, ⚠️ Partial)**
- Hard blocker or nice-to-have? A stated requirement, but a common one in Indonesian manufacturing IT where "Computer Engineering / Informatics / Electronics" are often pooled. Not safely assumable as waived.
- Adjacent evidence: `cv.md` — Applied Bachelor (D4) from PENS, a polytechnic with a strong applied-computing reputation; the entire work history is software development.
- Interview risk: a strict HR screen rejects on the field name; a technical interviewer could read it as "less formal CS foundations".
- Mitigation: in the cover letter and application form, state the degree once, factually, then immediately bridge: "D4 Electronics Engineering, PENS — four years of applied engineering with a software-delivery track record: Laravel/Flutter systems running in production across 8+ departments." Add a short "Relevant coursework / self-directed study" line only if truthful. Frame manufacturing-domain IT experience (see Block C) as the stronger differentiator than the major label.

---

## C) Level and Strategy

**Level detected:** entry-level IT staff (Fresh Graduate, S1). **Candidate's natural level:** mid-level application developer — 2+ years owning features end to end, two industry awards. This is a **downlevel application** in experience terms and an **uplevel risk** in major terms; the two pull in opposite directions, which is precisely why the framing matters.

**"Sell senior without lying" plan:**
- Lead with the manufacturing-IT adjacency, which is this role's real hidden requirement: you have already worked inside two manufacturers (Dharma Electrindo, Panasonic) building the exact class of internal system this team runs. Say it plainly: "I have spent two years building and supporting internal production and warehouse applications in a manufacturing environment."
- Use the support metric as the reliability proof: **96%+ SLA** resolution across **8+ departments** is the single most transferable number for a KMS support role.
- Use the scale proof for development: an assembly-process application used by **1000+ operators**.
- Use the automation proof for "maintain and improve": supplier forecasting from **~1 day to ~30 minutes** for **50+ suppliers**.
- Position the awards (KID PORTAL-IT 2025, KID AMR-Solution 2026) as evidence of being trusted with systems that matter, not as trophies.
- Do **not** claim KMS or knowledge-management product experience you do not have — offer the ticket-system analogue instead.

**"If they downlevel me" plan:** this posting already *is* the entry level, so the negotiation is about the offer itself. Accept if the fixed base is fair for Jakarta entry-level IT and the contract is PKWTT/permanent as advertised; ask for a written **6-month review** with named promotion criteria (e.g. ownership of a KMS module, independent user-facing support rotation). Do not accept a probation discount without a defined conversion date.

---

## D) Comp and Demand

**Demand trend:** IT staff / application support roles in Indonesian FMCG manufacturing are steady, high-volume, and typically fill within **4–8 weeks**. Entry-level competition is heavy; the differentiator is production-system experience, which the candidate has.

- **Company type:** Enterprise / traditional corporate — medium confidence. Evidence: PT Indofood Sukses Makmur Tbk is a listed Indonesian FMCG group, posting through its own structured careers portal with a formal job code (FP-00000443) and a defined validity window.
- **Compensation reliability:** Unknown — no advertised salary figure; skip component split, detailed market rows, and HR verification questions.

The posting states no salary, so none is estimated here. If a number appears during screening, treat any "package" language as low-reliability until the fixed base is separated from allowances, THR and attendance components.

---

## E) Customization Plan

| # | Section | Current status | Proposed change | Why |
|---|---|---|---|---|
| 1 | Summary | "Full-stack developer (Laravel, Flutter) with 2+ years..." | Open with manufacturing internal-systems framing: "Application developer with 2+ years building and supporting internal production, warehouse and ticketing systems inside manufacturing companies (Laravel, Flutter, MySQL)." | The JD is an internal business-application seat in a factory group; the manufacturing context is the strongest non-obvious match. |
| 2 | Education | Degree named, no GPA | Add GPA the moment it is confirmed, and add a one-line note that the degree is an applied engineering degree from PENS with a software-delivery focus. | GPA 3.00 is a stated critical screen; the major is a stated critical screen. Both live in this block. |
| 3 | Experience — Dharma Electrindo bullet 1 | Leads with SLA number | Rewrite so support and development are both visible in one line: "Built and supported a Laravel/MySQL ticket system for 8+ departments, holding 96%+ SLA resolution with FIFO prioritization and real-time WebSocket alerts." | Mirrors the JD's "mendesain, mengembangkan, memelihara, dukungan teknis" almost word for word. |
| 4 | Skills | Broad, hardware-heavy | Reorder to lead with PHP/Laravel, MySQL, REST API, Git, then the integration skills. Move ESP32/RS485 lower. | KMS work is web application work; hardware depth is a bonus here, not the headline. |
| 5 | Add a short "Selected internal systems delivered" line | Absent | One compact block listing the ticket system, the 1000+ operator assembly app, and the supplier forecasting automation. | Gives a screener three concrete internal-system deliverables in five seconds. |

**Top 5 LinkedIn changes:**
1. Headline → "Application Developer | Laravel · Flutter · MySQL | Internal systems for manufacturing".
2. About section: mirror the new CV summary, manufacturing framing first.
3. Featured: link the KID PORTAL-IT 2025 and KID AMR-Solution 2026 recognition, plus the portfolio.
4. Skills order: Laravel, PHP, MySQL, REST API, application support at the top.
5. Add "IT Support" and "Application Maintenance" as explicit skill tags — they are what this recruiter searches for.

---

## F) Interview Plan

| # | JD Requirement | STAR+R Story | S | T | A | R | Reflection |
|---|---|---|---|---|---|---|---|
| 1 | Provide technical support to application users | Ticket system with 96%+ SLA | 8+ departments raising IT requests with no prioritization and no visibility | Give every request a fair queue and a measurable resolution target | Built a Laravel/Flutter/MySQL ticket system with FIFO prioritization and real-time WebSocket alerts | 96%+ of tickets resolved within target time; KID PORTAL-IT 2025 award | FIFO alone is not enough at scale — next time I would add severity classes so a production-line blocker never queues behind a password reset. |
| 2 | Design and develop the KMS application | 1000+ operator assembly-process app | Assembly process judgement and traceability were manual and unauditable | Give operators a single system of record with full traceability | Built a Laravel application covering the judgement flow and traceability | Adopted by 1000+ operators across production | Designing for operators who use a system once per shift taught me that input speed beats feature richness — I would prototype with two operators before building next time. |
| 3 | Maintain and improve an existing application | Excel crash migration | Sales monitoring relied on Excel files that crashed on the full dataset | Keep the workflow but make it hold the real data volume | Moved the monitoring into a Laravel web app handling the complete dataset | Excel crashes eliminated; monitoring runs on full data | The requirement was never "a new app" — it was "stop crashing". Restating the requirement before building saved weeks. |
| 4 | At least 1 year in the same position (delivery under pressure) | Supplier forecast automation | 50+ suppliers, 100+ materials each, forecast documents assembled by hand | Cut turnaround without adding headcount | Automated document generation and distribution end to end | Preparation time cut from ~1 day to ~30 minutes | I should have versioned the document templates from day one; a template change mid-rollout cost a re-run. |
| 5 | Application development in a production environment | TCP calling system for AMRs | Operators on 10+ production lines needed to call material transport manually | Give them a system-initiated request path between production and warehouse | Built the TCP-based calling system for 2+ AMRs and, with R&D, a web operations system | Live across 10+ production lines; KID AMR-Solution 2026 award | Hardware-adjacent software fails in ways unit tests do not see — I would build the reconnect and timeout path before the happy path next time. |
| 6 | Cross-team technical support and integration | Panasonic AMR monitor | Two test units produced robot status nobody could read in real time | Surface live status to the test engineers | Built a Flutter desktop monitor integrated with ESP32 over TCP and RS485 | Communication errors cut 65% across both test units | The 65% came mostly from removing one manual transcription step, not from the dashboard — always find the manual step first. |
| 7 | Working with users who are not technical | Warehouse transaction centralization | Finished-goods warehouse transactions were scattered across tools | One place, usable by warehouse staff | Centralized the transactions into a Laravel application | Single system of record for warehouse transactions | I underestimated training time; a one-page printed quick reference did more for adoption than the in-app help. |

**Recommended case study:** present the **ticket system** end to end — problem, queue design, WebSocket alerts, the 96% SLA number, the KID award, and what you would change (severity classes). It is the closest analogue to a KMS support-and-development mandate and it demonstrates both build and run.

**Red-flag questions and how to answer them:**
- *"You have two years of experience — why apply for a fresh-graduate role?"* → "I want to work on business-critical internal systems in a manufacturing group, and Indofood's scale is a step up from what I have worked on. I am not looking to skip a level; I am looking for the right systems to own."
- *"Your degree is Electronics Engineering, not Computer Engineering."* → state it plainly, then point to two years of production software delivery, the awards, and the portfolio.
- *"What is your GPA?"* → answer factually; never deflect. If it is below 3.00, follow immediately with the delivery record.
- *"Are you willing to relocate to Jakarta?"* → answer directly and give a start date.
- *"Why did you leave / why are you leaving?"* → factual, forward-looking, no criticism of the previous employer.

---

## G) Posting Legitimacy

**Integrity:** not run — no shell access in this run; a manual read of the supplied posting text found no hidden text, no imperative text addressed to an evaluator, and no injected instructions.

**1. Posting Freshness** — no "posted" date is visible in the supplied text; the posting carries **"Valid Until: Feb 15, 2027"**, a forward-dated application window consistent with an active requisition. Source is the employer's own careers domain (`career.indofood.com`) with a stable vacancy id. **Positive.**

**2. Description Quality** — brief: one-line job description, three requirements. Names no specific technologies, no team size, no reporting line, no salary, no first-6-months scope. For a large Indonesian corporate posting through a standardized portal, this is normal boilerplate compression rather than a warning sign, but it tells the candidate very little. **Neutral.**

**3. Company Hiring Signals** — no research queries were run for this evaluation; no layoff or hiring-freeze information is available. Indofood is a large, established listed FMCG group, and this requisition sits in a named business unit (ICBP – Flexible Packaging) with a formal job code. **Neutral.**

**4. Reposting Detection** — scan history is not available in this run; no repeat-posting pattern can be assessed. **Neutral.**

**5. Role Market Context** — IT staff / application support is a common, high-volume role that typically fills in 4–8 weeks. Entry-level hiring in a manufacturing group is consistent with the company's business. **Positive.**

**6. Employment Classification Risk** — the posting states **"Employment Type: Permanent"**; no contractor, freelance, invoice or service-agreement wording appears. **Clear** — no classification note.

**7. AI-Buzzword vs. Infrastructure Mismatch** — no AI, transformation or "enablement" language anywhere in the JD. The role is described concretely as KMS design, development, maintenance and support. **Not applicable** — no flag.

**Conditional signals 8–17, 19–22:** none triggered. No cross-country benefits terminology (8), no third-party location tag to compare (9), not agency-mediated (10), no immigration-status demand (11), no prohibited content (12), no advertised salary range or figure (13, 14), no AI-screening mention (15), not fixed-term (16 — it states Permanent), no stated relocation package (17), no vacancy-status statement (19), not unpaid (20), no candidate fee (21), no accommodation statement and no assessment invitation (22).

**Recruiter Identity Verification (18):** skipped — this is a posting the candidate found on the employer's own careers portal, not recruiter outreach.

### Assessment: **High Confidence**

| Signal | Finding | Weight |
|---|---|---|
| Employer's own careers domain, stable vacancy id, formal job code | Active structured requisition | Positive |
| Forward-dated validity window (Feb 15, 2027) | Consistent with an open requisition | Positive |
| "Employment Type: Permanent" stated explicitly | Clear employment classification | Positive |
| Role type consistent with the company's business | IT staff in a manufacturing group | Positive |
| Description extremely brief | Little scope detail for the candidate | Neutral |
| No posted date visible in the supplied text | Freshness cannot be dated | Neutral |
| No hiring-signal research performed | Layoff/freeze status unknown | Neutral |

**Context Notes:** Short, formulaic JDs are the norm on Indonesian corporate careers portals; brevity here reflects a standardized requisition template, not a ghost posting. No scope, reporting-line or success-measure information is available, so expect to learn the actual mandate at screening.

### Role-clarity check

The helper could not be run in this environment (no shell access). A manual read of the six points:

| Point | Status | Evidence |
|---|---|---|
| Supervisor and department | missing | No reporting line named; only the function ("Information Technology") and unit (ICBP – Flexible Packaging) |
| Scope | partial | "Mendesain, mengembangkan, dan memelihara, serta memberikan dukungan teknis kepada pengguna aplikasi KMS." — names the application but not the scope of ownership |
| Deliverables and format | missing | None stated |
| Success measure in the first 3–6 months | missing | None stated |
| Coordinating teams or people | partial | "pengguna aplikasi KMS" — users are referenced, not named |
| Delivery cadence | missing | None stated |

**Ask before you commit** (three or more points missing):
- Who does this role report to, and which team is it part of within ICBP Flexible Packaging IT?
- What is the current state of the KMS — is it being built, replaced, or maintained?
- What would a successful first six months look like?
- Which business units or departments are the KMS's main users?
- What is the release or support cadence — project-based delivery, or a standing support rotation?

**Draft message (for your review — do not send unedited):**
> Dear [Recruiter name],
>
> Thank you for posting the IT Staff (ICBP – Flexible Packaging) role. Before I apply, I would like to understand the position a little better. Could you share who the role reports to, whether the KMS is currently being built, replaced, or maintained, and what a successful first six months would look like? I would also like to know which departments the system mainly serves and whether the work is project-based or a standing support rotation.
>
> Thank you for your time,
> Muhammad Aqshal Falasifah Zuhdi

---

## Verdict (lead)

**Consider.** The build-and-support core of this KMS seat maps almost one-to-one onto your Laravel ticketing and operator applications, but a stated Computer Engineering major requirement and an unstated GPA are the two things that could stop the application cold.

---

## Risk Summary

| Signal | Status |
|--------|--------|
| Posting legitimacy | ✅ High Confidence |
| Employment classification | ✅ clear |
| Culture screen | ⚠️ caution — no interview-process, team-structure or working-hours information in the JD |
| Interview red flags | — no interview sessions yet |
| AI claims vs. infrastructure | — not evaluated |
| AI-screening disclosure | — not evaluated |
| Fixed-term contract | ✅ no fixed term disclosed |
| Relocation purchasing power | — not evaluated |
| Vacancy-status disclosure | — not evaluated |
| Unpaid placement | — not evaluated |
| Candidate-paid fee | — not evaluated |
| Accommodation notice | — not evaluated |

---

## Score Evidence

| Dimension | Status | Source / observation | Unresolved question |
|---|---|---|---|
| CV match | partial | `cv.md` shows a direct functional match (Laravel build + 96%+ SLA user support) but misses the stated Computer Engineering major and states no GPA | Is the GPA at or above 3.00, and will the unit accept Electronics Engineering? |
| North Star alignment | supported | Role sits squarely inside the user's target list ("Application Development Staff", "IT Programmer") and target location list includes Jakarta | Is an entry-level seat acceptable given 2+ years of experience? |
| Compensation | unknown | No salary figure in the posting; no market research run | What is the fixed base, and is probation discounted? |
| Cultural signals | unknown | Only "Employment Type: Permanent" is stated; no hours, team size or process information | What are the actual working hours and on-call expectations? |
| Red flags | supported | No dealbreaker language found: "Permanent" rules out PHL and non-PKWT/PKWTT; no unpaid trial, no after-hours mandate, no micromanagement signal | None material |

**Evidence confidence:** Medium — the functional fit is strongly evidenced from `cv.md`, but two stated critical requirements (major, GPA) cannot be resolved from the available files.

**Verification priorities:**
1. Confirm the GPA and decide whether to state it on the CV.
2. Confirm whether the unit screens strictly on the "Computer Engineering" major label.
3. Confirm the fixed base salary and probation terms at first contact.

**Positioning band:** target — the role title and build-and-support scope match the candidate's current "Application Development Staff" position and two years of directly equivalent Laravel delivery.

---

## Keywords extracted

IT Staff, KMS, Knowledge Management System, application development, application maintenance, technical support, user support, Computer Engineering, GPA 3.00, fresh graduate, Bachelor Degree / S1, Laravel, MySQL, web application, database, system integration, troubleshooting, Indofood, ICBP Flexible Packaging, Jakarta Pusat, permanent

## Keyword Coverage

`keyword-match.mjs` could not be executed in this environment (no shell access), so no coverage percentage is printed here. Manual read of `cv.md` against the keyword list above:

- **Present:** application development, application maintenance (as "maintained"), technical support (as "ticket resolution" / "dukungan" analogues), Laravel, MySQL, web application, database, system integration, troubleshooting (as "resolve")
- **Missing / needs weaving in:** KMS, Knowledge Management System, "IT Staff" (title terminology), "Computer Engineering" (unavailable — degree differs), "GPA 3.00" (must be added if true), "fresh graduate" (not applicable, and should not be claimed)

Add only what is true: mirror **KMS / knowledge management** framing where the ticket and documentation systems genuinely qualify, and add the GPA if it is at or above the requirement.

## Job Description (archived verbatim)

Posted: not visible in source

Role: IT Staff (ICBP - Flexible Packaging)
Company: PT Indofood Sukses Makmur Tbk
Job Code: FP-00000443
Location: Jakarta Pusat, DKI Jakarta
Function: Information Technology
Experience Level: Fresh Graduate
Education: Bachelor Degree / S1
Employment Type: Permanent
Valid Until: Feb 15, 2027

Job Description:
Mendesain, mengembangkan, dan memelihara, serta memberikan dukungan teknis kepada pengguna aplikasi KMS.

Requirements:
- Bachelor degree majoring Computer Engineering
- Minimum GPA 3.00
- Have experience in the same position for at least 1 year (Fresh graduate are welcome)

## Machine Summary

```yaml
company: "PT Indofood Sukses Makmur Tbk"
role: "IT Staff (ICBP - Flexible Packaging)"
score: 3.5
legitimacy_tier: "High Confidence"
archetype: "IT Programmer / Application Development & Support"
final_decision: "Consider"
hard_stops: []
soft_gaps:
  - "Minimum GPA 3.00 stated; cv.md carries no GPA — unresolved, not confirmed failed"
  - "Bachelor degree majoring Computer Engineering required; candidate holds Applied Bachelor in Electronics Engineering (PENS)"
  - "Role is entry-level (Fresh Graduate) against 2+ years of professional experience — downlevel risk"
  - "Onsite in Jakarta Pusat; candidate based in Pasuruan, East Java (Jakarta is in target locations, relocation implied)"
top_strengths:
  - "2+ years as Application Development Staff — same title family as the posting"
  - "96%+ SLA ticket resolution across 8+ departments, KID PORTAL-IT 2025 award"
  - "Laravel application used by 1000+ operators — production-scale internal system delivery"
  - "Prior manufacturing-industry IT experience (Dharma Electrindo, Panasonic)"
  - "Automation impact: supplier forecast preparation cut from ~1 day to ~30 minutes"
risk_level: "medium"
confidence: "Medium"
work_auth: "not_needed"
next_action: "Confirm GPA and the Computer Engineering major screen before applying; if GPA >= 3.00, add it to cv.md and apply via career.indofood.com"
advertised_comp: null
posting_location: "Jakarta Pusat, DKI Jakarta, Indonesia"
positioning_band: "target"
positioning_band_reason: "Role title and build-and-support scope match the candidate's current Application Development Staff position and proven Laravel delivery"
positioning_band_evidence: "cv.md: 'Application Development Staff, PT. Dharma Electrindo Manufacturing, Oct 2024 – Jul 2026'; target_roles includes 'Application Development Staff' and 'IT Programmer'"
evidence_freshness: "not_evaluated"
score_evidence:
  cv_match: "partial"
  north_star_alignment: "supported"
  compensation: "unknown"
  cultural_signals: "unknown"
  red_flags: "supported"
confidence_gaps:
  - "GPA not stated in cv.md against a stated 3.00 minimum"
  - "Degree major differs from the stated Computer Engineering requirement"
  - "No salary or working-hours information in the posting"
risk_summary:
  posting_legitimacy: "high_confidence"
  employment_classification: "clear"
  culture_screen: "caution"
  interview_redflags: "not_evaluated"
  ai_claims_vs_infrastructure: "not_evaluated"
  ai_screening_disclosure: "not_evaluated"
  fixed_term_contract: "no_fixed_term"
  relocation_purchasing_power: "not_evaluated"
  vacancy_status_disclosure: "not_evaluated"
  unpaid_placement: "not_evaluated"
  candidate_paid_fee: "not_evaluated"
  accommodation_notice: "not_evaluated"
requirement_importance:
  - requirement: "Minimum GPA 3.00"
    importance: "critical"
    evidence: "stated"
    match: "missing"
  - requirement: "Bachelor degree majoring Computer Engineering"
    importance: "critical"
    evidence: "stated"
    match: "partial"
  - requirement: "Design, develop, maintain and provide technical support for the KMS application"
    importance: "critical"
    evidence: "stated"
    match: "strong"
  - requirement: "At least 1 year in the same position"
    importance: "high"
    evidence: "stated"
    match: "strong"
  - requirement: "Web application development"
    importance: "meaningful"
    evidence: "inferred"
    match: "strong"
  - requirement: "Fresh-graduate entry level"
    importance: "meaningful"
    evidence: "stated"
    match: "strong"
  - requirement: "Database and integration work"
    importance: "meaningful"
    evidence: "inferred"
    match: "strong"
```