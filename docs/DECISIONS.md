# Decision Log

Owner: Thiti Wanganuttara (System Architect & Integration). One row per decision. Never delete a row; add a new row when a decision changes.

**Baseline rule (since 14 Nov 2026):** `docs/interface/INTERFACE_CONTRACT.md` v0.2 is the **provisional baseline**. It was sent to all owners on 10 Nov with no objection received. "No objection" is **not** the same as "approved". Status stays `NO OBJECTION` until the owners of both sides confirm. Any owner can ask for a change at any time (see Change Requests below).

Status values: `OPEN` (not decided) · `NO OBJECTION` (baseline in use, not confirmed) · `AGREED` (both owners confirmed, with date) · `CHANGED` (new value agreed) · `DEFERRED`.

**Sources of schedule/tests:** the PM keeps the schedule and the formal test plan (T01–T18) in the shared Google Sheet. The decision IDs below (D-01 to D-10) are referenced there.

## Open decisions

| ID | Priority | Decision | Owners | Baseline in use | Status | Date / by |
|---|---|---|---|---|---|---|
| D-01 | P0 | Exact Gateway board (ESP32-S3 vs ESP32-CAM), PSRAM, free GPIO. Audio part: DFPlayer (proposal) vs MAX98357 (BOM) | Chananphat + hardware buyer | As built: ESP32-CAM AI-Thinker. Audio: none in Gateway code | CHANGED (board, as built); audio OPEN | 6 Dec, from repo |
| D-02 | P0 | Packet format: 34-byte telemetry + 21-byte ACK, little-endian, magic `0x5343` (bytes `43 53`). Or a simpler text/JSON packet for the checkpoint | Pongsinachai + Chananphat | As built: raw C `struct_message`, 10 fields, 28 B expected (unmeasured), no ACK, no magic/version (contract §4.0) | CHANGED (as built) | 7 Dec, from `gateway/no_cameraandDB.ino` |
| D-03 | P0 | Sample rate, ACK timeout, retries, backoff, stale limit, buffer size | Pongsinachai + Chananphat | As built (Gateway): no ACK, no retry, no buffer; Firebase `gps` every 5 s; Node send rate in Node code (not in repo) | PARTLY KNOWN; Node rate WAITING | 7 Dec, from `gateway/no_cameraandDB.ino` |
| D-04 | P0 | Cloud platform, protocol, auth, schema, read API for the Dashboard | Chananphat + Udomchok | Candidates: Boom's Cloudflare Worker + D1 in `dashboard/hosted-site/` (POST needs `device_id` + Bearer token, answers 202; not in contract yet) or Firebase (PM sheet). Mock API in `tools/mock/` is not real | CHANGED (as built): Firebase RTDB `smart_cane/` only, written by Gateway ESP32-CAM (contract §6A). Worker + D1 not used | 7 Dec, team answer + live feed |
| D-05 | High | Discord alert: Gateway calls webhook directly or via relay; where the secret is stored | Chananphat + Udomchok | As built: Gateway posts to the webhook directly: SOS (3 s cooldown) and Node fall alert (15 s repeat); no `event_id`, no retry. Webhook is hard-coded in the sketch | CHANGED (as built) | 7 Dec, from `gateway/no_cameraandDB.ino` |
| D-06 | High | UTC time source, GPS valid/stale rule, event de-duplication | Chananphat + Udomchok | `gateway_received_at_utc = null` when no clock; cloud adds `cloud_ingested_at_utc` | NO OBJECTION | 14 Nov, Thiti |
| D-07 | High | What "AI decision" and "suspected fall" mean (a cane sensor can't prove a person fell) | Chananphat + PM | Use wording "suspected fall / cane drop" | OPEN | |
| D-08 | Medium | Multi-node target: software only (1 pt) / 1 real + 2 simulated (2 pts) / 2 real (3 pts) | PM + team | Suggest 2-point option | OPEN | |
| D-09 | P0 | ESP-NOW and hotspot Wi-Fi channel policy, reconnect behaviour | Pongsinachai + Chananphat | Gateway: `WIFI_AP_STA`, joins hotspot first, ESP-NOW on hotspot channel (no channel set). Node side not in repo | PARTLY KNOWN; Node side WAITING | 7 Dec, from Gateway code |
| D-10 | High | MAX30102, GPS, LDR raw fields, units, sample rate, storage policy | Chananphat + Udomchok | As built: light, tilt, MAX30102 on Node; GPS on Gateway; fields per contract §6A. Thresholds for `obstacle`/`is_dark`/`fall_alert` in team sheet, not yet in repo | CHANGED (location); thresholds WAITING | 7 Dec, team answer |

## Decisions made

| Date | ID | Decision | Made by | Notes |
|---|---|---|---|---|
| 7 Dec 2026 | D-07 | Web AI drives a decision: `possible_cane_drop` score ≥ 0.90 raises a Check cane alert in the dashboard automatically; acknowledged per browser; no Discord, no Cloud event | Dashboard owner (code `0c4dd66`, issue #2) | Contract v0.3.5. Threshold not validated on a physical cane |
| 7 Dec 2026 | D-07 | AI runs in the website: Dashboard Web sensor AI classifies cane motion from 6 tilt readings (`possible_cane_drop` = cane, not a confirmed fall). Synthetic training only; display only | Team (relayed by Thiti); code by Dashboard owner (`784e93c`) | Contract v0.3.4. Not validated on a physical cane |
| 7 Dec 2026 | D-01, D-07 | Camera AI + SG90 servo dropped. Camera AI not required. Servo current spike made the ESP32-CAM reboot (already running Wi-Fi + GPS); without it everything works. `Cam_codeesp.ino` is old code, not used. Project becomes a **smart cane for the elderly** | Team (relayed by Thiti) | Contract v0.3.3. IF-02/IF-06 dropped. No actuator or AI left in Gateway code (see RESULTS issue #9) |
| 7 Dec 2026 | D-02, D-03, D-05, D-09 | Gateway code pushed (`no_cameraandDB.ino`): raw-struct ESP-NOW, no ACK, Firebase PUT cadence, Discord SOS + fall | Gateway owner (code) | Contract v0.3.2 |
| 7 Dec 2026 | D-02, D-04, D-10 | Team answers: ESP-NOW Node → Gateway; Gateway ESP32-CAM writes Firebase; Firebase only; light/tilt/MAX30102 on Node | Team (relayed by Thiti) | Contract v0.3.1. Code to be pushed when owner has Windows PC |
| 6 Dec 2026 | – | Real build is the source of truth; docs follow working code (contract v0.3) | Thiti (architect), on team direction | Unknowns marked UNKNOWN, not guessed |
| 14 Nov 2026 | D-02a | Contract text now states magic `0x5343` is sent as bytes `43 53` (ASCII "CS"), not "SC". **Wording only, wire value unchanged.** | Thiti (architect) | Owners still to confirm value vs byte order |
| 14 Nov 2026 | – | Use contract v0.2 as provisional baseline; owners may request changes later | Thiti (architect) | See baseline rule above |
| 14 Nov 2026 | – | Checkpoint scope = one HC-SR04 distance reading Node → Gateway → Cloud → Dashboard | Thiti (proposal to PM) | PM to confirm |

## Change requests

Copy this block for each request.

```text
CR-xx   Date:
Requested by:
Interface (IF-xx) and field:
Old value:
New value:
Reason:
Producer / Consumer affected:
Agreed by (both owners):
Files to update: INTERFACE_CONTRACT.md, GOLDEN_VECTORS.md, candidate_validator.py, tools/mock, tests
New contract version:
Evidence re-run (date, path):
```

| CR | Date | Interface / field | Old → New | Requested by | Status |
|---|---|---|---|---|---|
| CR-03 | 6 Dec 2026 | All interfaces: contract v0.2.1 vs real build | Real build is source of truth; contract v0.3 adds §0 as-built status and §6A Firebase records; validator adds `firebase.*` checks | Thiti, on team-lead direction | APPLIED (docs + tools only). Evidence F-02 |
| CR-02 | 16 Nov 2026 | IF-03 upload shape vs hosted Worker: `device_id` required, distance read from `readings.hc_sr04`, motion in m/s² | Worker should accept the contract shape (4 changes listed in evidence F-01) | Thiti (proposal) | DONE per Boom's commit 6a7c0e6 and BACKEND.md (Worker accepts contract shape; `device_id` optional). Probe not re-run. Was: waiting for Boom + Peem. Evidence: `docs/integration/evidence/F01_worker-vs-contract_2026-11-16.md`, probe `tools/compat/probe_worker_contract.mjs` (2/6 pass) |
| CR-01 | 16 Nov 2026 | IF-04 read model: `source_seq` | absent from minimum envelope → **required nonnegative integer** | Boom (dashboard owner) | APPLIED to contract v0.2.1, validator (22 checks), mock. Cloud owner (Peem) to confirm |

Rule: change the validator first (the mocks import it), then the docs, then run `py tools/validator/candidate_validator.py --self-test` and `py -m unittest discover -s tools/mock`.
