# Evaluation: PT Metrodata Electronics, Tbk — System Analyst

**Date:** 2026-12-14
**URL:** https://www.kalibrr.com/c/metrodata/jobs/275827/system-analyst-5
**Via:** —
**Archetype:** Not a target — closest default: Full-Stack Web Developer
**Score:** 2.5/5
**Decision:** Skip
**Legitimacy:** High Confidence
**Work Auth:** ➖ Not needed
**PDF:** pending
**Verification:** unconfirmed (batch mode)

**Skip.** The role is not one of your target archetypes, the posting's board location is overridden by a mandatory placement in Tanjung Enim, South Sumatra, and the FSD/UML/ERPNext deliverables are not evidenced in your CV.

---

## A) Role Summary

| Field | Finding |
|---|---|
| Archetype detected | System Analyst — not a target. Closest default row: Full-Stack Web Developer (adjacent systems-design work) |
| Domain | Enterprise IT / systems integration (ICT solutions provider, public listed) |
| Function | Consult / design — requirements analysis, documentation, system design and upgrades |
| Seniority | Entry Level / Junior, Apprentice (board job level) with a stated 2-year minimum |
| Remote | Onsite — **"Would be placed at Tanjung Enim, Sumatera Selatan"**, while the board field shows West Jakarta |
| Team size | Not stated; "internal developer team" is referenced without size, reporting line or structure |
| Culture screen | **caution** — no reporting line, team composition, or interview-process evidence in the posting; engagement is explicitly contractual (`Contractual CONTRACTOR`) with no benefits, PTO or end date stated; the work site in the body contradicts the board's location field |
| Employment type | Contract / contractor engagement, 4 openings |
| TL;DR | Design-and-documentation analyst seat at a large Indonesian ICT integrator, contract-based, actually sited in South Sumatra despite a Jakarta board tag. |

## B) Match with CV

| Requirement | Importance | Match | JD signal | Evidence / gap |
|---|---|---|---|---|
| Placement at Tanjung Enim, Sumatera Selatan | critical (stated) | ❌ Missing | "Would be placed at Tanjung Enim, Sumatera Selatan." | Candidate is based in Pasuruan, East Java; `modes/_profile.md` → Location Policy covers Surabaya, Sidoarjo, Malang, Gresik, Pasuruan, Jakarta, Bekasi — no South Sumatra. Relocation is mandatory and moves them away from family. |
| At least 2 years as System Analyst | critical (stated) | ⚠️ Partial | "At least 2 year of working experience as System Analyst" | `cv.md` shows 2+ years as **Application Development Staff** (developer), not an analyst-titled tenure. Design-shaped deliverables exist (CCS2/OCPP-to-CSMS architecture, ERD, database design) but no BA/analyst role history. |
| FSD, Use Case, ERD, ERPNext | critical (stated) | ⚠️ Partial | "Have experience in making FSD, Use Case, ERD, ERPNext" | ERD and schema design are evidenced (`cv.md`: warehouse traceability app, ticketing system, "database design to real-time UI"). No FSD, use-case specification or ERPNext evidence anywhere in `cv.md`. |
| DFD and UML business-process analysis | critical (stated) | ⚠️ Partial | "Have experience in analyzing and designing business processes using data flow diagrams and UML" | `cv.md` shows process design (FIFO ticket prioritisation, AMR request flow, 8+ department workflows) but never names DFD or UML as a deliverable. |
| Bachelor's Degree Computer Science / Information Technology | critical (stated) | ⚠️ Partial | "Bachelor's Degree Computer Science/Information Technology" | `cv.md`: Applied Bachelor's in **Electronics Engineering**, PENS — engineering, not CS/IT. Adjacent (embedded, software-heavy curriculum) but not the stated field. |
| Deep RDBMS knowledge, SQL Server included | critical (stated) | ✅ Strong | "Have deep knowledge in RDBMS but not limited to SQL Server." | `cv.md` skills: "MySQL, PostgreSQL, Redis, **SQL Server**, ElasticSearch"; schema ownership across Laravel systems used by 1000+ operators. |
| Design and upgrade information systems | high (structural) | ✅ Strong | "Perform design an upgrades of information system to meet the business and client needs." | `cv.md`: "Defined the CCS2/OCPP-to-CSMS architecture for EV charging stations"; "Centralized finished-goods warehouse transactions ... Laravel app used by 1000+ operators". |
| Project development life cycle (Agile or Iterative) | high (structural) | ✅ Strong | "Have deep knowledge in the field of project development life cycle (Agile or Iterative)" | `cv.md`: multiple systems shipped end-to-end, "from database design to real-time UI", across two employers and 8+ stakeholder departments. |
| Documentation of all processes | high (structural) | ⚠️ Partial | "Provide documentation of all processes as needed." | `cv.md` names one design deliverable (CCS2/OCPP architecture), but no documentation artifacts, FSD-style specs or process manuals are listed. |
| Business Analysis (required skill) | meaningful (structural) | ⚠️ Partial | "Required Skills — Business Analysis" | Requirements-shaped work is visible (SLA workflow design, supplier forecast automation for 50+ suppliers), but no BA method, elicitation or modelling evidence. |
| Coordinate with internal developer team | meaningful (inferred) | ✅ Strong | — | `cv.md`: built the AMR operations system "with R&D"; maintained 96%+ SLA resolution "across 8+ departments". |

### Gaps

**1. Mandatory placement in Tanjung Enim, Sumatera Selatan (critical, ❌ Missing).** Hard blocker for the current location policy — this is relocation to South Sumatra, not a Jakarta commute. *Interview risk:* the first screening question will be willingness to relocate, and a vague answer ends the process. *Mitigation:* decide before applying. If relocation is genuinely acceptable for a fixed contract term, say so plainly and ask for the rotation/leave policy in the same breath; otherwise do not apply. There is no CV change that closes this gap.

**2. No analyst-titled tenure (critical, ⚠️ Partial).** *Interview risk:* "You are a developer — why are you applying for a System Analyst role?" and probing on requirement elicitation you have not formally done. *Mitigation:* reframe the Application Development Staff role around its analysis content — SLA workflow design across 8+ departments, FIFO prioritisation rules, the CCS2/OCPP-to-CSMS architecture deliverable — and describe yourself as a developer who owns the design phase. Prepare one requirements-elicitation story (supplier forecast automation: 50+ suppliers, 100+ materials each).

**3. No FSD / Use Case / ERPNext evidence (critical, ⚠️ Partial).** *Interview risk:* a document-writing exercise or a "walk me through an FSD you wrote" question. *Mitigation:* write one compact sample FSD for an existing system (the ticket/SLA portal is the best candidate — clear actors, flows, states) and bring it as a work sample. State ERPNext honestly as unexposed but note the transferable model (document-centric ERP workflow, master data, approvals).

**4. No named DFD/UML artifacts (critical, ⚠️ Partial).** *Interview risk:* a whiteboard modelling task. *Mitigation:* convert the AMR request flow into a level-0/level-1 DFD and a use-case diagram before the interview, and be ready to narrate the ticketing system as UML use case + activity diagrams.

**5. Degree field mismatch (critical, ⚠️ Partial).** *Interview risk:* low — most Indonesian ICT employers accept applied engineering degrees for analyst roles. *Mitigation:* lead with the PENS software-engineering track and the shipped systems; do not raise it unprompted.

**6. Documentation habit not evidenced (high, ⚠️ Partial).** *Interview risk:* "How do you document?" *Mitigation:* describe the actual artifacts you produce (schema docs, API contracts, deployment notes) and add a "Documentation" line to the CV skills block.

## C) Level and Strategy

1. **Level detected:** the board labels the job level "Entry Level / Junior, Apprentice" while the qualifications demand 2 years as a System Analyst, FSD authorship and ERPNext exposure. That is a mid-level ask priced at junior framing. **Your natural level for this archetype:** mid-level builder (2+ years, two internal awards, architecture ownership) — above the board label, below the stated analyst requirement.
2. **Sell senior without lying:** lead with the design deliverables, not the code — "I defined the CCS2/OCPP-to-CSMS architecture", "I designed the FIFO prioritisation and SLA rules used across 8+ departments", "I designed the AMR request flow operators use on 10+ production lines". Then the metric pair: 96%+ SLA resolution, forecast prep cut from ~1 day to ~30 minutes for 50+ suppliers. Frame the developer background as an advantage: "I write the spec and then live with it in production."
3. **If they downlevel me:** accept only if the contract rate is at the top of your band and the placement question is settled in writing; ask for a 6-month review with named promotion criteria (ownership of at least one FSD end to end, one system upgrade delivered) and a written confirmation of contract length, renewal basis and site allowance.

## D) Comp and Demand

**Demand trend:** Indonesian ICT integrators routinely staff System Analyst seats on client deployment projects — the "4 openings" and the named placement site point to an active project ramp rather than a speculative req. No live market data was queried in this headless run, so treat the trend as directional only.

- **Company type:** Enterprise / traditional corporate — public listed ICT company (Tbk) with a structured HR process; medium confidence, based on the posting's own company description ("the only national ICT company listed on the stock exchange").
- **Compensation reliability:** Unknown — no advertised salary figure; skip component split, detailed market rows, and HR verification questions.

## E) Customization Plan

| # | Section | Current status | Proposed change | Why |
|---|---------|---------------|------------------|-----|
| 1 | Summary | "Full-stack developer (Laravel, Flutter)" | Add a second sentence: analysis and system-design ownership — ERD/schema design, process and state modelling, architecture deliverables | The JD buys analysis and documentation, not framework skill |
| 2 | Experience — Dharma Electrindo | Delivery/feature framing | Re-frame the CCS2/OCPP-to-CSMS bullet as an architecture/design deliverable with modelling artifacts named | Only direct evidence of design-phase ownership |
| 3 | Experience — ticketing system | "Maintained 96%+ SLA" | Lead with process design: FIFO prioritisation rules, department workflows, SLA definitions | Maps to "analyzing and designing business processes" |
| 4 | Skills | Framework-heavy list | Add "Documentation: FSD-style specs, ERD, API contracts, process flows"; move SQL Server up | Matches the two hardest JD keywords you actually own |
| 5 | Projects | Award list | Add one line per award naming the design artifact produced | Turns awards into evidence of specification work |

**Top 5 CV changes:** (1) analyst-oriented summary sentence; (2) architecture bullet re-framed with named artifacts; (3) process-design framing for the SLA system; (4) documentation line in Skills; (5) SQL Server promoted above the NoSQL entries.

**Top 5 LinkedIn changes:** (1) headline → "Software Engineer / System Design — Laravel, Flutter, SQL Server"; (2) About section rewritten around design ownership; (3) add the two KID awards as separate entries with artifact descriptions; (4) add SQL Server and ERD/modelling to Skills so recruiter search surfaces the profile; (5) add the portfolio link (https://asal.my.id) to the contact block.

## F) Interview Plan

| # | JD Requirement | STAR+R Story | S | T | A | R | Reflection |
|---|---|---|---|---|---|---|---|
| 1 | Analyze and design business processes | SLA ticketing redesign | IT support requests logged inconsistently across 8+ departments | Standardise intake and resolution tracking | Modelled request types, FIFO prioritisation and SLA clocks in a Laravel/Flutter/MySQL system with real-time WebSocket alerts | 96%+ tickets resolved within target; KID PORTAL-IT 2025 award | The process model mattered more than the code — the first version failed because department priorities differed |
| 2 | Documentation of all processes | CCS2/OCPP-to-CSMS architecture | EV charging stations had no defined backend contract | Produce a design deliverable before build | Researched OCPP/CCS2, mapped charge-point to CSMS flows and documented the architecture | Design deliverable accepted as the project's reference | Writing the interface contract first would have saved a research cycle; do the sequence diagram before the prose |
| 3 | Design and upgrade information systems | Warehouse traceability and assembly judgement | Finished-goods transactions were scattered; no assembly traceability | Centralise and make it auditable | Designed schema and transaction model, built the Laravel app | Used by 1000+ operators | Designing for 1000 operators means designing the error path, not the happy path |
| 4 | Coordinate with internal developer team | AMR calling system | Production lines needed material transport without manual signalling | Give operators a request path the robots can consume | Built the TCP calling system for 2+ AMRs, then with R&D a web operations system across 10+ lines | KID AMR-Solution 2026 award | Cross-team delivery needs a shared diagram, not a shared chat thread |
| 5 | Business Analysis | Supplier forecast automation | 50+ suppliers × 100+ materials prepared by hand, ~1 day each cycle | Remove the manual step | Analysed the document flow, automated generation and distribution | Cycle cut from ~1 day to ~30 minutes | The real requirement was distribution, not generation — ask what happens after the file exists |
| 6 | RDBMS / SQL Server | Sales monitoring migration | Excel crashed on the full dataset | Keep the analysis while fixing the platform | Moved the dataset into a Laravel web app with proper indexes and pagination | Full-dataset monitoring without crashes | Porting a spreadsheet 1:1 imports its bad schema; normalise first |
| 7 | Working with engineers on system consistency | AMR monitor at Panasonic | Two test units, no live robot status | Provide real-time visibility | Built a Flutter desktop monitor on ESP32 over TCP and RS485 | Communication errors cut 65% | Instrumentation changes behaviour — operators trusted the system once they could see state |

**Recommended case study:** the AMR operations system. Present it as an analysis story — who the actors are, what the request states are, what the failure modes are, what you modelled before writing code — not as a TCP/Flutter story.

**Red-flag questions and answers:**
- *"You're a developer, why System Analyst?"* → "Because the last two years were mostly design work: schema, process rules, architecture. I want the phase where the design is decided, not only built."
- *"Are you willing to relocate to Tanjung Enim?"* → answer honestly and specifically; a hedge here is what loses the process.
- *"Have you written FSDs or used ERPNext?"* → "Not formally titled FSDs — my specs were schema and interface documents plus process flows. ERPNext I have not used; the model I know is document-centric workflows with approvals."
- *"This is a contract role."* → "Understood. What is the contract length, renewal basis and site allowance?"

## G) Posting Legitimacy

**Integrity:** not run (no page fetch in this batch; posting text supplied server-side).

| Signal | Finding | Weight |
|---|---|---|
| 1. Posting freshness | "Posted 7 days ago", deadline **15 Feb 2027**, "Recruiter was hiring 4 days ago", Apply button active | Positive |
| 2. Description quality | Names specific tooling (UML, DFD, ERD, FSD, ERPNext, SQL Server, Agile) and a real placement site; but contradicts itself — board location West Jakarta vs "Would be placed at Tanjung Enim", and job level "Entry Level / Junior" vs a 2-year analyst requirement. No salary, no team size, no reporting line | Neutral |
| 3. Company hiring signals | Not researched — no search tooling in this headless run. Company is a long-established listed ICT firm and the req carries 4 openings | Neutral |
| 4. Reposting detection | Scan history unavailable in this run | Neutral |
| 5. Role market context | System Analyst is a common, fast-filling requisition at Indonesian integrators; 4 concurrent openings fit a project ramp | Positive |
| 6. Employment classification | Explicit contractor wording present with no benefits/PTO/end-date language | Concerning (see note) |
| 9. Board location tag vs posting location | Board field says "West Jakarta, Indonesia"; the JD body says the hire "would be placed at Tanjung Enim, Sumatera Selatan" | Concerning (see note) |
| 19. Vacancy status | "Vacancy 4 openings" — states an existing vacancy | Positive |

**Assessment: High Confidence.** The opening is real, fresh, actively recruiting, and comes from an identifiable public company; the concerns are about *terms*, not about whether the job exists.

**Context notes.** Two mismatches need resolving before any commitment: the board's Jakarta location is overridden in the body by a South Sumatra placement, and the junior job level sits under a mid-level qualification list. Both are ordinary for project-staffing requisitions, where the board header describes the recruiting office and the body describes the deployment. Ask which site the contract names.

⚠️ **Employment classification signal:** This posting uses language associated with contractor/services status rather than standard employee status — e.g. "Contractual CONTRACTOR". If eligibility for programs like CEC/PR depends on employee status, or if you want statutory benefits, deductions, and protections, confirm classification directly with the employer before accepting.

## Verdict (lead)

**Skip.** The role is not one of your target archetypes, the posting's board location is overridden by a mandatory placement in Tanjung Enim, South Sumatra, and the FSD/UML/ERPNext deliverables are not evidenced in your CV.

## Risk Summary

| Signal | Status |
|--------|--------|
| Posting legitimacy | ✅ High Confidence |
| Employment classification | ⚠️ contractor-style language: "Contractual CONTRACTOR" |
| Culture screen | ⚠️ caution — no reporting line, team size or interview process stated; contract engagement with no benefits or end date |
| Interview red flags | — no interview sessions yet |
| AI claims vs. infrastructure | — not evaluated |
| AI-screening disclosure | — not evaluated |
| Fixed-term contract | ℹ️ fixed term — "Contractual CONTRACTOR" |
| Relocation purchasing power | — not evaluated |
| Vacancy-status disclosure | ℹ️ states an existing vacancy — "Vacancy 4 openings" |
| Unpaid placement | — not evaluated |
| Candidate-paid fee | — not evaluated |
| Accommodation notice | — not evaluated |

## Score Evidence

| Dimension | Status | Evidence | Unresolved question |
|---|---|---|---|
| CV match | partial | `cv.md` supports RDBMS/SQL Server, ERD and design ownership strongly; FSD, Use Case, ERPNext, DFD and UML are absent, and the degree is Electronics Engineering | Whether unlabelled design work would be accepted in place of named analyst artifacts |
| North Star alignment | supported | `modes/_profile.md` target table lists Full-Stack Web Developer, Mobile & App Developer, R&D/Automation Specialist only — no analyst archetype | None — the mismatch is explicit in the profile |
| Compensation | unknown | No salary figure in the posting or any source consulted | Whether the contract rate clears 7,000,000 IDR/month and whether allowances apply for the South Sumatra site |
| Cultural signals | partial | Public listed employer visible from the posting's own company description; no team, reporting or process data | Team structure, documentation culture, contract length |
| Red flags | partial | Board location contradicts stated placement site; junior board level vs 2-year analyst requirement; explicit contractor status | Whether relocation is non-negotiable for all 4 openings |

**Evidence confidence:** Medium — the JD text is complete and current, but no market, salary or company research could run, and no machine checks (freshness, keyword, role-clarity) were executed in this batch.

**Verification priorities:** (1) confirm the actual work site and whether relocation is contractual; (2) confirm contract length, renewal basis and site allowance; (3) confirm how much of the role is documentation versus build.

**Positioning band:** out_of_scope — System Analyst is not among the three target archetypes in `modes/_profile.md`, and the mandatory placement in Tanjung Enim, Sumatera Selatan falls outside the stated location policy.

---

## Keywords extracted

System Analyst, Business Analysis, UML, Data Flow Diagram, DFD, ERD, FSD, Use Case, ERPNext, SQL Server, RDBMS, SDLC, Agile, Iterative, project development life cycle, system design, information system upgrade, documentation, internal developer team, user experience, Tanjung Enim, contract.

## Keyword Coverage

Not machine-computed in this run (`keyword-match.mjs` unavailable in a headless batch; no filesystem access). Manual read of `cv.md` against the extracted keywords:

- **Present:** SQL Server, RDBMS, ERD, SDLC, system design, information system, documentation, internal developer team, Agile (implicit through delivery practice).
- **Missing:** FSD, Use Case, ERPNext, UML, DFD, Business Analysis, Iterative.

Add only what is real: the ERD/design vocabulary is genuine; FSD, UML and ERPNext are not, and should stay out of the CV.

## Job Description (archived verbatim)

Posted: 2026-12-07 (shown as "Posted 7 days ago")

System Analyst  
PT Metrodata Electronics, Tbk
 
West Jakarta, Indonesia
37, RT09/RW05, Podomoro City, Tanjung Duren Selatan Kel., Grogol Petamburan, West Jakarta, DKI Jakarta, Indonesia
West Jakarta
DKI Jakarta
Indonesia
Indonesia
Contractual CONTRACTOR
Posted 7 days ago and deadline of application is on 15 Feb
Recruiter was hiring 4 days ago
2026-12-07T08:00:04.081150+00:00 2027-02-15T17:00:00+00:00
Apply Now
Save Share
Job Description
We are looking for an experienced System Analyst to join our team. As a System Analyst, you'll work closely with our engineers to ensure system consistency and improve user experience. System Analyst roles and responsibilities include:
Perform design an upgrades of information system to meet the business and client needs.
Provide documentation of all processes as needed.
Implement best practices for supportability
Coordinate and communicate effectively with the internal developer team.
Minimum Qualifications
PT Metrodata Electronics, Tbk (Digital Solution Provider & Technology Innovator) would like to invite you to be part of the company to develop yourself and your skills. If you are:
Bachelor's Degree Computer Science/Information Technology
At least 2 year of working experience as System Analyst
Have deep knowledge in the field of project development life cycle (Agile or Iterative)
Have experience in analyzing and designing business processes using data flow diagrams and UML
Have experience in making FSD, Use Case, ERD, ERPNext
Have deep knowledge in RDBMS but not limited to SQL Server.
Would be placed at Tanjung Enim, Sumatera Selatan.
Required Skills
Business Analysis
Jobs Summary
Job Level Entry Level / Junior, Apprentice Job Category IT and Software Educational Requirement Bachelor's degree graduate Recruiter response to application Once in a while
Office Address Podomoro City, Tanjung Duren Selatan Kel., Grogol Petamburan
Industry Information Technology / IT Vacancy 4 openings Website https://www.metrodata.co.id/
Feel secure when applying: look for the verified icon and always do your research on a company. Avoid and report situations when employers require payment or work without compensation as part of their application process.
Report this job
About PT Metrodata Electronics, Tbk
PT. Metrodata Electronics, Tbk is one of the leading Information & Communications Technology (ICT) companies in Indonesia. Over the course of nearly five decades, the Company has been forging strategic alliances with world-class information & communications technology & digital companies across the globe. It continues to allocate its resources to discover, develop, & deliver new & boldly promising innovative businesses, to accelerate Indonesia's digital transformation & usher in the fourth industrial revolution. The Company is the only national ICT company listed on the stock exchange, & it has received prestigious awards from numerous media outlets.
Apply Now
People also applied to
Home

## Machine Summary

```yaml
company: "PT Metrodata Electronics, Tbk"
role: "System Analyst"
score: 2.5
legitimacy_tier: "high_confidence"
archetype: "Not a target - closest default: Full-Stack Web Developer"
final_decision: "skip"
work_auth: "not_needed"
advertised_comp: null
posting_location: "West Jakarta, Indonesia (board field); actual placement Tanjung Enim, Sumatera Selatan"
risk_level: "medium"
confidence: "medium"
next_action: "skip_unless_willing_to_relocate_to_south_sumatra"
hard_stops: []
soft_gaps:
  - "Mandatory placement at Tanjung Enim, Sumatera Selatan - outside the location policy"
  - "No analyst-titled tenure; 2+ years are as Application Development Staff"
  - "No evidenced FSD, Use Case or ERPNext deliverables"
  - "No named DFD or UML artifacts in cv.md"
  - "Degree is Electronics Engineering, not CS/IT"
top_strengths:
  - "SQL Server / MySQL / PostgreSQL RDBMS ownership"
  - "ERD and database design across multiple shipped systems"
  - "Cross-department process work spanning 8+ departments"
  - "Design deliverable: CCS2/OCPP-to-CSMS architecture"
risk_summary:
  posting_legitimacy: "high_confidence"
  employment_classification: "contractor_style"
  culture_screen: "caution"
  interview_redflags: "not_evaluated"
  ai_claims_vs_infrastructure: "not_evaluated"
  ai_screening_disclosure: "not_evaluated"
  fixed_term_contract: "fixed_term"
  relocation_purchasing_power: "not_evaluated"
  vacancy_status_disclosure: "states_existing_vacancy"
  unpaid_placement: "not_evaluated"
  candidate_paid_fee: "not_evaluated"
  accommodation_notice: "not_evaluated"
score_evidence:
  cv_match: "partial"
  north_star_alignment: "supported"
  compensation: "unknown"
  cultural_signals: "partial"
  red_flags: "partial"
confidence_gaps:
  - "No company or salary research available in this run"
  - "Contract length, renewal basis and site allowance unstated"
  - "No machine freshness or keyword checks executed"
evidence_freshness: "not_evaluated"
positioning_band: "out_of_scope"
positioning_band_reason: "Archetype is not among the candidate's target roles and the mandatory work site is outside the location policy."
positioning_band_evidence: "modes/_profile.md target table lists Full-Stack Web Developer, Mobile & App Developer, R&D/Automation Specialist; location policy lists East Java plus Jakarta and Bekasi only."
requirement_importance:
  - requirement: "Placement at Tanjung Enim, Sumatera Selatan"
    importance: "critical"
    evidence: "stated"
    match: "missing"
  - requirement: "At least 2 years as System Analyst"
    importance: "critical"
    evidence: "stated"
    match: "partial"
  - requirement: "FSD, Use Case, ERD, ERPNext"
    importance: "critical"
    evidence: "stated"
    match: "partial"
  - requirement: "DFD and UML business-process analysis"
    importance: "critical"
    evidence: "stated"
    match: "partial"
  - requirement: "Bachelor's Degree CS/IT"
    importance: "critical"
    evidence: "stated"
    match: "partial"
  - requirement: "Deep RDBMS knowledge incl. SQL Server"
    importance: "critical"
    evidence: "stated"
    match: "strong"
  - requirement: "Documentation of all processes"
    importance: "high"
    evidence: "structural"
    match: "partial"
  - requirement: "Design and upgrade information systems"
    importance: "high"
    evidence: "structural"
    match: "strong"
  - requirement: "Project development life cycle (Agile/Iterative)"
    importance: "high"
    evidence: "structural"
    match: "strong"
  - requirement: "Business Analysis"
    importance: "meaningful"
    evidence: "structural"
    match: "partial"
  - requirement: "Coordinate with internal developer team"
    importance: "meaningful"
    evidence: "inferred"
    match: "strong"
```