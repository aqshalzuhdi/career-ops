# Evaluation: PT Indofood Sukses Makmur Tbk — Tech Field (ICBP - Food Ingredient)

**Date:** 2026-12-18
**URL:** https://career.indofood.com/vacancy_detail.aspx?id=15697
**Verification:** unconfirmed (batch mode)
**Via:** —
**Archetype:** Not a target — closest default: Industrial Automation / Hardware Integration
**Score:** 2.5/5
**Decision:** Skip
**Legitimacy:** High Confidence
**Work Auth:** ➖ Not needed
**PDF:** pending

**Skip.** The role is a field maintenance technician for machine repair and instrument calibration, a different job family from the candidate's application-development track, and PLC/HMI plus electrical-panel work are the core requirement he does not have.

---

## A) Role Summary

| Field | Value |
|---|---|
| Archetype detected | Not a target — closest default: Industrial Automation / Hardware Integration (partial adjacency only) |
| Domain | Manufacturing / food ingredient production engineering |
| Function | Maintain (repair, calibrate, troubleshoot on the floor) |
| Seniority | Fresh Graduate, Diploma D4 entry level |
| Remote | Onsite — Pasuruan, Jawa Timur; shift work required |
| Team size | Not mentioned |
| Culture screen | **caution** — posting is gender-restricted ("Laki-Laki"), states shift work without describing shift pattern or allowance, and names no reporting line, team structure, or interview stages. No signal of micromanagement or unpaid trial. |
| Employment type | Temporary (stated in posting) |

**TL;DR:** An entry-level plant maintenance technician seat at an Indofood food-ingredient factory in Pasuruan, repairing machines and calibrating sensors/PLC/HMI on shift — an electrical-engineering hardware job, not a software job.

---

## B) Match with CV

| Requirement | Importance | Match | JD signal | Evidence / gap |
|---|---|---|---|---|
| Machine repair and scheduled maintenance ("Memperbaiki peralatan mesin sesuai jadwal") | critical (stated) | ❌ Missing | "Memperbaiki peralatan mesin sesuai jadwal" | `cv.md` shows no mechanical or plant-equipment maintenance work; all experience is software, application and device-integration development |
| Testing and calibration of instruments, sensors, HMI and PLC | critical (stated) | ⚠️ Partial | "Melakukan pengujian dan kalibrasi instrumen serta peralatan seperti berbagai jenis sensor, HMI dan PLC" | `cv.md`: "hardware integration (ESP32, TCP, RS485)" and Panasonic AMR monitor "integrated with ESP32 over TCP and RS485" — sensor/device work exists, but no PLC programming, no HMI configuration, no calibration procedure ownership |
| Education: min. D4 Teknik Elektro / Kelistrikan | critical (stated) | ⚠️ Partial | "Pendidikan min.D4 Teknik Elektro/Kelistrikan" | `cv.md`: "Applied Bachelor's Degree in Electronics Engineering, Electronic Engineering Polytechnic Institute of Surabaya (PENS)" — D4-level and adjacent (Elektronika, not Elektro/Kelistrikan); an exact-degree filter could reject it |
| Basic electrical troubleshooting | critical (structural) | ⚠️ Partial | "Pencegahan, prediksi dan perbaikan termasuk melakukan pemecahan masalah elektrikal dasar" | `cv.md` device-level wiring and serial protocols (RS485, TCP, ESP32) — software-mediated hardware debugging, not panel, motor, or power-distribution fault finding |
| Willing to work shifts | critical (stated) | ⚠️ Partial | "Bersedia bekerja shift" | Not stated anywhere in `cv.md`; the candidate's current role is a normal-hours office position in Cikarang, ~800 km from Pasuruan |
| Fresh Graduate experience level | high (stated) | ✅ Strong | "Experience Level: Fresh Graduate" | `cv.md`: 2+ years as Application Development Staff plus 3 internships — comfortably within an entry-level band |
| Physically and mentally fit | meaningful (stated) | ➖ N/A | "Sehat jasmani dan rohani" | A health declaration, not a skill claim; not in the candidate's materials |
| Male applicant | high (stated) | ➖ N/A | "Laki-Laki" | Legal/eligibility gate rather than a skill; the profile records no gender field, so treat as unverified and non-scoring |
| Placement location Pasuruan, Jawa Timur | high (structural) | ✅ Strong | "Location: Pasuruan, Jawa Timur" | `cv.md`: "**Location:** Pasuruan, East Java" — zero relocation burden |

**Gaps**

1. **PLC and HMI (critical, hard blocker in practice).** The posting names PLC and HMI alongside sensors. The candidate has never programmed a PLC or configured an HMI. Adjacent proof: ESP32/RS485/TCP device integration and the AMR operations system. Mitigation if ever pursued: a short Siemens TIA Portal or Schneider EcoStruxure ladder-logic certificate plus a small demo (a PLC-driven conveyor or level-control mock-up) would move this from ❌ to ⚠️, but it is a 2-3 month investment for a role on a different career track. Interview risk: "Walk me through a PLC ladder you wrote" would end the conversation immediately.
2. **Plant maintenance mindset (critical).** Repair schedules, spare-part discipline and predictive maintenance are operationally different from building applications. Mitigation: frame the ticketing system's FIFO prioritisation and 96%+ SLA record as preventive-maintenance discipline in spirit — honest but thin. Interview risk: the interviewer probes for mechanical and electrical hands-on repair stories the CV cannot supply.
3. **Degree title filter (critical).** "Teknik Elektro/Kelistrikan" versus the candidate's "Teknik Elektronika". Mitigation: state the D4 equivalence explicitly and lead with the electrical-adjacent coursework and hardware work; some screeners accept it, some do not, and this is outside the candidate's control.
4. **Shift willingness and location (critical).** Both are answerable in one sentence in an application, but the candidate's current position runs to Jul 2026 on a different schedule and city — confirm before applying, not after.

---

## C) Level and Strategy

1. **Level detected:** Fresh Graduate / entry-level technician (D4, temporary contract). **Candidate's natural level for this archetype:** entry-level, i.e. levelled correctly, but in the wrong discipline — he is an early-career software engineer, not an early-career maintenance engineer.
2. **"Sell senior without lying" plan (only relevant if the candidate overrides and applies):** do not claim maintenance seniority. Lead with the transferable, verifiable facts: 96%+ SLA ticket resolution across 8+ departments, the TCP calling system behind 2+ AMRs, and the Panasonic ESP32-over-TCP/RS485 monitor that cut communication errors by 65% across 2 test units. Position the AMR and EV-charging architecture work as evidence of learning unfamiliar electrical domains quickly. Do not oversell PLC.
3. **"If they downlevel me" plan:** not applicable at Fresh Graduate entry. The relevant negotiation here is contract type and shift allowance, not title: confirm whether the Temporary status is PKWT with a defined term and statutory benefits, ask the shift pattern and its allowance, and get the conversion criteria to permanent in writing.

---

## D) Comp and Demand

- **Company type:** Enterprise / traditional corporate — high-confidence; PT Indofood Sukses Makmur Tbk is a listed Indonesian consumer-goods group with a formal HR process and standardised plant-level grades.
- **Compensation reliability:** Unknown — no advertised salary figure; skip component split, detailed market rows, and HR verification questions.

Demand trend: entry-level plant maintenance and instrument technicians are a steady, structural need in Indonesian food manufacturing, and Indofood's ICBP division hires this profile continuously across its plant network. Demand is not the constraint here; fit is.

---

## E) Customization Plan

Only worth executing if the candidate overrides the Skip. Under a normal application, tailoring this CV toward a maintenance-technician posting would dilute the software positioning that his actual target roles need.

| # | Section | Current status | Proposed change | Why |
|---|---------|---------------|------------------|-----|
| 1 | Summary | Full-stack developer framing | Add one sentence naming hardware/electrical work: ESP32, RS485, TCP device integration, sensor-level debugging | The only requirement family he can honestly claim |
| 2 | Work Experience — Dharma Electrindo | "TCP-based calling system for 2+ AMRs" | Reframe as device communication and hardware troubleshooting on the production floor | Moves the AMR work from software to field-adjacent |
| 3 | Work Experience — Panasonic | AMR monitor with ESP32 over TCP/RS485 | Surface sensor integration and the 65% communication-error reduction higher in the bullet | Closest existing evidence to instrument work |
| 4 | Skills | Lists PHP, Laravel, Flutter first | Add a hardware line (ESP32, RS485, sensors, serial/TCP protocols, basic electrical wiring); do not add PLC or HMI | Never fabricate a tool he has not used |
| 5 | Header | Cikarang-based current role | Make Pasuruan residence explicit at the top | Kills the relocation objection in one line |
| 6 | LinkedIn headline | Developer framing | Add "hardware & device integration" to the headline | Brings the profile into the recruiter's keyword set |
| 7 | LinkedIn About | Developer narrative | Add a sentence on embedded and serial-protocol work | Same reason as row 6 |
| 8 | LinkedIn location | Should read Pasuruan, East Java | Verify it does | Local-candidate filter |
| 9 | LinkedIn skills | Software skills only | Add ESP32, RS485, MQTT, TCP | Only if genuinely used, which they are |
| 10 | LinkedIn open-to | Not visible | Add "Technician" and "Field Service" only if truly open to that pivot | Otherwise leave it — an unfocused profile hurts the developer search |

---

## F) Interview Plan

| # | JD Requirement | STAR+R Story | S | T | A | R | Reflection |
|---|---|---|---|---|---|---|---|
| 1 | Testing and calibration of instruments and sensors | Panasonic AMR monitor | Two AMR test units had unreliable robot status reporting during the AGV-to-AMR R&D | Give the engineers live, trustworthy robot status | Built a Flutter desktop monitor linked to ESP32 over TCP and RS485, validating the sensor-to-screen path | Cut communication errors by 65% across 2 test units | The hard part was never the UI; it was proving the reading was real. I would now log raw sensor samples before trusting a derived value |
| 2 | Device communication troubleshooting | TCP calling system for AMRs | Operators on 10+ production lines needed to request material transport | Reliable real-time call routing to 2+ AMRs | Built the TCP-based calling system and, with R&D, a web-based AMR operations system | Deployed across 10+ production lines; KID AMR-Solution 2026 award | Protocol work fails silently, so I would build link-health instrumentation into the design from day one instead of adding it after the first outage |
| 3 | Preventive and scheduled discipline | Ticketing system SLA | 8+ departments had no shared way to track IT issues | Resolve tickets predictably within target time | Built a Laravel/Flutter/MySQL ticket system with FIFO prioritisation and real-time WebSocket alerts | 96%+ of tickets resolved within target; KID PORTAL-IT 2025 award | SLA compliance came from prioritisation rules, not effort. Maintenance schedules work the same way — the queue design is the job |
| 4 | Electrical/embedded debugging under constraint | VIXMO headlamp control | Vehicle system needed centralised lamp control with live status | Deliver intensity, turn signal and status over a limited link | Built an ElectronJS desktop app connected to ESP32 over TCP | Delivered the full control set within a 2-month internship | I underestimated the wiring side relative to the code. That is exactly the balance this maintenance role inverts |
| 5 | Working with production-floor stakeholders | Warehouse and assembly app | 1000+ operators needed traceable assembly judgement and centralised finished-goods transactions | Ship something operators would actually use | Built the Laravel-based traceability app and centralised warehouse transactions | Adopted by 1000+ operators | Shop-floor users reject anything slower than the paper it replaces. Involve them before the first sprint, not at UAT |
| 6 | Working with production-floor R&D teams | Panasonic AMR integration | R&D needed robot status during an AGV-to-AMR transition | Bridge the robot and the engineers | Worked alongside R&D on the serial and network integration | Real-time status delivered across 2 test units | I learned to ask the maintenance technicians how the machine actually fails before writing the monitoring logic — I would do that earlier next time |

**Recommended case study:** the Panasonic ESP32/RS485 AMR monitor. It is the only story where the candidate touches sensors, wiring and real machines, and it is the closest analogue to the calibration work in this JD — present it as a hardware-integration story, not a Flutter story.

**Red-flag questions and how to answer them:**
- *"Why is a software developer applying for a maintenance technician role?"* — Answer honestly: proximity and interest in device-level work, not a claim to be a maintenance engineer. If the honest answer is "I'm not really interested", that is the answer to the whole application.
- *"Have you worked with PLC?"* — No. Say so directly and pivot to the ESP32/RS485/TCP device work and how fast he picks up new hardware protocols. Do not bluff; a technician interviewer will catch it in one follow-up question.
- *"Are you available for shift work in Pasuruan?"* — Answerable only if true. Confirm before the interview, not during it.

---

## G) Posting Legitimacy

**Integrity:** clean.

**1. Posting Freshness:** Not available — the posting text was supplied server-side in batch mode without a rendered page snapshot. The posting states `Valid Until: Jan 03, 2027`, which is a forward-looking validity date and a positive freshness signal for an active requisition.

**2. Description Quality:** Mixed. Positive: specific technologies named (sensor types, HMI, PLC), a clear plant and function, a named job code (FID-00000686), and an explicit validity date. Negative: three bullets total, no reporting line, no team size, no shift pattern, no compensation, and no first-6-months scope. The requirement block is realistic for an entry-level D4 technician. One notable element: an explicit gender restriction ("Laki-Laki"), which is common in Indonesian plant-hiring practice but is a legal-compliance question in its own right, not a legitimacy problem for the posting.

**3. Company Hiring Signals:** PT Indofood Sukses Makmur Tbk is a large, listed, continuously operating manufacturer with a dedicated careers portal at career.indofood.com. No layoff or hiring-freeze signal applies to entry-level plant technician hiring at this scale. The requisition pattern (job code, validity window, structured function/level fields) is consistent with a real, requisition-tracked opening.

**4. Reposting Detection:** No scan history available in this run; not evaluated.

**5. Role Market Context:** Entry-level plant technician roles at large Indonesian manufacturers are common and typically fill within 4-8 weeks. The role makes obvious sense for the business — ICBP food-ingredient plants run continuous shifts and need instrument and machine maintenance on the floor.

**6. Employment Classification Risk:** "Employment Type: Temporary" is stated. In the Indonesian context this usually means PKWT (fixed-term employment contract), which is a legitimate employee status with statutory benefits, not a contractor arrangement. No contractor-status wording ("invoice", "consultant", "freelancer") is present. No flag.

**7. AI-Buzzword vs. Infrastructure Mismatch:** Not applicable — no AI or transformation language in the posting.

**Assessment:** **High Confidence** — a structured requisition from a large listed manufacturer with a job code, a defined plant, a forward validity date, and a coherent role description.

| Signal | Finding | Weight |
|---|---|---|
| Structured job code and validity date (FID-00000686; valid until Jan 03, 2027) | Real requisition tracking | Positive |
| Employer careers portal with dedicated vacancy IDs | Direct employer posting, not aggregator | Positive |
| Large listed manufacturer, continuous plant operations | Role makes obvious business sense | Positive |
| Description thin on team, reporting line, shift pattern | Vague scope, but common for plant-level postings | Neutral |
| No salary disclosed | Standard for Indonesian manufacturing | Neutral |
| Explicit gender restriction ("Laki-Laki") | Common local practice; a compliance question, not a ghost-job signal | Neutral |
| Employment type stated as Temporary | Consistent with PKWT; contract terms unconfirmed | Neutral |

**Context Notes:** Plant-level technician postings at Indonesian manufacturers routinely omit team structure and compensation at the advertising stage; that is convention, not concealment. The Temporary classification should be clarified at offer stage — ask whether it is PKWT with a defined term, and what the permanency pathway looks like.

### Role clarity

| Point | Status | Evidence |
|---|---|---|
| Supervisor and department | missing | No reporting line or department named |
| Scope | partial | Three maintenance bullets; no boundary on which lines or equipment |
| Deliverables and format | present | "Memperbaiki peralatan mesin sesuai jadwal" |
| Success measure in first 3-6 months | missing | No performance criteria stated |
| Coordinating teams or people | missing | No counterpart or stakeholder named |
| Delivery cadence | partial | Shift work stated; shift pattern not described |

**Ask before you commit:** Which equipment and production lines would this role cover? What does the shift pattern look like, and is there a shift allowance? What are the success criteria for the first six months? Is the Temporary contract a PKWT with a defined term, and what is the pathway to permanent status? Who would this role report to?

---

## Verdict (lead)

**Skip.** The role is a plant maintenance technician requiring PLC/HMI and electrical-panel work the candidate has never done, and it sits outside his software and application-development targets despite the perfect Pasuruan location.

---

## Risk Summary

| Signal | Status |
|--------|--------|
| Posting legitimacy | ✅ High Confidence |
| Employment classification | ✅ clear |
| Culture screen | ⚠️ caution — gender-restricted posting, shift work with no pattern or allowance stated, no reporting line or interview stages described |
| Interview red flags | — no interview sessions yet |
| AI claims vs. infrastructure | — not evaluated |
| Fixed-term contract | ℹ️ fixed term — "Employment Type: Temporary" |
| Relocation purchasing power | — not evaluated |
| Vacancy-status disclosure | — not evaluated |
| Unpaid placement | — not evaluated |
| Candidate-paid fee | — not evaluated |
| Accommodation notice | — not evaluated |

---

## Score Evidence

| Dimension | Status | Source or observation | Unresolved question |
|---|---|---|---|
| CV match | partial | `cv.md` shows device-level hardware work (ESP32, RS485, TCP, sensors) but no PLC, HMI, calibration, or plant maintenance; degree is Teknik Elektronika, not Teknik Elektro | Would the employer accept a D4 Teknik Elektronika against the stated Teknik Elektro requirement? |
| North Star alignment | supported | `config/profile.yml` targets Full Stack Developer, Application Development Staff, Software Engineer, Backend, Laravel, Flutter; this role is a maintenance technician, matching none | — |
| Compensation | unknown | No salary figure in the posting; company is a large listed manufacturer | Contract base, shift allowance, and PKWT terms |
| Cultural signals | partial | Posting states gender restriction, shift work, temporary status; no team, reporting line, or process detail | Shift pattern and permanency pathway |
| Red flags | supported | Clean integrity verdict; structured requisition, job code, forward validity date | — |

**Evidence confidence:** Medium — the posting and CV are both fully available, but the role's comp, shift pattern, and contract terms are entirely undisclosed, and the decisive gap (PLC/HMI) is a firm absence rather than an inference.

**Verification priorities:** (1) confirm whether the Temporary status is PKWT with statutory benefits and a defined term; (2) confirm the degree-field filter actually accepts Teknik Elektronika; (3) confirm shift pattern and allowance.

**Positioning band:** out_of_scope - the role is a plant maintenance technician requiring PLC/HMI and electrical repair work, while the candidate's targets and all of his evidence are in software and application development.

---

## Keywords extracted

PLC, HMI, sensor calibration, instrument calibration, preventive maintenance, predictive maintenance, electrical troubleshooting, Teknik Elektro, Kelistrikan, D4, field technician, machine repair, shift work, food ingredient, ICBP, Indofood, Pasuruan, manufacturing, fresh graduate, quality control instruments

---

## Job Description (archived verbatim)

Posted: not visible in source

Role: Tech Field (ICBP - Food Ingredient)
Company: PT Indofood Sukses Makmur Tbk
Job Code: FID-00000686
Location: Pasuruan, Jawa Timur
Function: Engineering
Experience Level: Fresh Graduate
Education: Diploma Degree / D4
Employment Type: Temporary
Valid Until: Jan 03, 2027

Job Description:
- Memperbaiki peralatan mesin sesuai jadwal
- Melakukan pengujian dan kalibrasi instrumen serta peralatan seperti berbagai jenis sensor, HMI dan PLC
- Pencegahan, prediksi dan perbaikan termasuk melakukan pemecahan masalah elektrikal dasar

Requirements:
- Laki-Laki
- Pendidikan min.D4 Teknik Elektro/Kelistrikan
- Sehat jasmani dan rohani
- Bersedia bekerja shift

---

## Machine Summary

```yaml
company: "PT Indofood Sukses Makmur Tbk"
role: "Tech Field (ICBP - Food Ingredient)"
score: 2.5
legitimacy_tier: "high_confidence"
archetype: "none_of_the_above"
final_decision: "skip"
hard_stops: []
soft_gaps:
  - "No PLC programming experience — explicitly required in the JD"
  - "No HMI configuration or instrument calibration ownership"
  - "No plant machine repair or scheduled maintenance experience"
  - "Degree is D4 Teknik Elektronika, JD asks for Teknik Elektro/Kelistrikan"
  - "Shift willingness not stated in CV; current role is in Cikarang"
top_strengths:
  - "Hardware and device integration: ESP32, RS485, TCP, sensor-level debugging"
  - "Lives in Pasuruan — no relocation burden"
  - "D4 applied bachelor's degree from PENS at the right education level"
  - "Proven preventive-discipline track record: 96%+ SLA ticket resolution"
risk_level: "low"
confidence: "medium"
work_auth: "not_needed"
next_action: "skip — role is a different job family (plant maintenance technician) from the candidate's software/application-development targets; if the candidate overrides, first confirm the degree-field filter, the shift pattern, and whether Temporary means PKWT"
advertised_comp: null
posting_location: "Pasuruan, Jawa Timur, Indonesia"
verification: "unconfirmed_batch_mode"
employment_type: "Temporary"
reports_to: null
risk_summary:
  posting_legitimacy: "high_confidence"
  employment_classification: "clear"
  culture_screen: "caution"
  interview_redflags: "not_evaluated"
  ai_claims_vs_infrastructure: "not_evaluated"
  fixed_term_contract: "fixed_term_disclosed"
  relocation_purchasing_power: "not_evaluated"
  vacancy_status_disclosure: "not_evaluated"
  unpaid_placement: "not_evaluated"
  candidate_paid_fee: "not_evaluated"
  accommodation_notice: "not_evaluated"
score_evidence:
  cv_match: "partial"
  north_star_alignment: "supported"
  compensation: "unknown"
  cultural_signals: "partial"
  red_flags: "supported"
confidence_gaps:
  - "Contract base and shift allowance undisclosed"
  - "Whether the Teknik Elektro/Kelistrikan degree filter accepts Teknik Elektronika"
  - "Shift pattern and permanency pathway undisclosed"
positioning_band: "out_of_scope"
positioning_band_reason: "Role is a plant maintenance technician requiring PLC/HMI and electrical repair; candidate targets and evidence are software and application development"
requirement_importance:
  - requirement: "Machine repair and scheduled maintenance"
    importance: "critical"
    evidence: "stated"
    match: "missing"
  - requirement: "Testing and calibration of instruments, sensors, HMI and PLC"
    importance: "critical"
    evidence: "stated"
    match: "partial"
  - requirement: "Education: min. D4 Teknik Elektro/Kelistrikan"
    importance: "critical"
    evidence: "stated"
    match: "partial"
  - requirement: "Basic electrical troubleshooting"
    importance: "critical"
    evidence: "structural"
    match: "partial"
  - requirement: "Willing to work shifts"
    importance: "critical"
    evidence: "stated"
    match: "partial"
  - requirement: "Fresh Graduate experience level"
    importance: "high"
    evidence: "stated"
    match: "strong"
  - requirement: "Male applicant"
    importance: "high"
    evidence: "stated"
    match: "n/a"
  - requirement: "Placement location Pasuruan, Jawa Timur"
    importance: "high"
    evidence: "structural"
    match: "strong"
  - requirement: "Physically and mentally fit"
    importance: "meaningful"
    evidence: "stated"
    match: "n/a"
```