# F-02: As-built survey vs contract v0.2.1 (6 Dec 2026)

**By:** Thiti (integrator). **Type:** read-only review of repo code + read-only GET of live Firebase. **Not** a hardware test.

## What was checked

1. Repo `main` at commit `8e69fcc` (after `git pull`, 6 Dec 2026). Folders: `gateway/`, `node/`, `dashboard/hosted-site/`.
2. Live Firebase RTDB path `smart_cane/` (the URL already used by `dashboard/hosted-site/api/proxy.js`), HTTP GET only:

```text
py tools/compat/probe_firebase_shape.py
PASS smart_cane/latest  fields=['bpm', 'distance_cm', 'fall_alert', 'is_dark', 'light_pct', 'node_id', 'obstacle', 'pulse_ok', 'seq', 'tilt_deg']
PASS smart_cane/sensors  fields=['bpm', 'distance_cm', 'fall_alert', 'is_dark', 'light_pct', 'node_id', 'obstacle', 'pulse_ok', 'seq', 'tilt_deg']
PASS smart_cane/gps  fields=['lat', 'lng', 'maps_url', 'simulated', 'valid']
PASS smart_cane/sos  fields=['active', 'alert', 'lat', 'lng', 'maps_url', 'simulated', 'updated_ms']
```

Coordinates are deliberately not copied here.

## Findings

| # | Contract v0.2.1 said | Real build | Doc action |
|---|---|---|---|
| 1 | Gateway ESP32-S3 | `gateway/Cam_codeesp.ino` is for ESP32-CAM AI-Thinker | D-01 CHANGED |
| 2 | Node → Gateway ESP-NOW, 34-byte frame + ACK | No ESP-NOW code anywhere; `node/` empty | Marked UNKNOWN |
| 3 | IF-03 JSON with `record_id`, `gateway_id`, boot/seq, time fields | Firebase flat record: `node_id` (int), `seq`, `distance_cm` (number or `"invalid"`), `tilt_deg`, `bpm`+`pulse_ok`, `light_pct`, `is_dark`, `obstacle`, `fall_alert`; no time or schema fields | Contract §6A added; validator `firebase.*` |
| 4 | Discord path TBD, `event_id` dedup | Gateway posts webhook directly; cooldowns 3 s (SOS), 5 s (obstacle), 15 s (heart rate); no `event_id` | IF-05 / D-05 CHANGED |
| 5 | AI result → local action (TBD) | Edge Impulse box score > 0.5 → servo 90° for 500 ms + Discord | Contract §0.1 |
| 6 | Gateway reads LDR, plays audio | Not in gateway code; `light_pct`/`is_dark` exist in Firebase | UNKNOWN |
| 7 | CR-02: Worker should accept contract shape | Boom's commit 6a7c0e6 + `BACKEND.md`: accepted | CR-02 DONE (probe not re-run) |
| 8 | `bpm` invalid must not be 0 | Firebase writes `bpm: 0` when `pulse_ok` is false | Documented rule: read `bpm` only when `pulse_ok` is true |

## Open questions for the team (integrator asks; owners decide)

1. Which board/firmware writes Firebase `smart_cane/`? Can that code be pushed to the repo (without secrets)?
2. Does the Node talk to the Gateway (ESP-NOW or other), or does the Node write Firebase itself?
3. Where do `light_pct`/`is_dark` and `tilt_deg` come from, and what thresholds set `obstacle`, `is_dark`, `fall_alert`?
4. Is the Cloudflare Worker + D1 still part of the final demo, or only Firebase?

## Team answers (7 Dec 2026, relayed by Thiti)

1. The **ESP32-CAM is the Gateway** and writes Firebase Realtime Database. GPS and the SOS button are on it.
2. Node → Gateway uses **ESP-NOW**.
3. Light sensor and tilt sensor are on the **Node**; MAX30102 also **moved to the Node**. `is_dark` = true when light is low; `obstacle` = true when ultrasonic distance is low; `fall_alert` = true when tilt angle looks like a fall. Threshold values are in the team sheet (not in repo yet).
4. The system uses **Firebase only** (Cloudflare Worker not used).
5. Current code is on the owner's Windows PC; it will be pushed later. `gateway/Cam_codeesp.ino` in the repo is an older version.

**Still open:** ESP-NOW packet layout, threshold values, audio module.

## Gateway code check (7 Dec 2026)

Pushed by the Gateway owner: `gateway/no_cameraandDB.ino` (commit `584f16a`). Read-only review; live probe re-run after it: all four `smart_cane/` paths PASS.

- ESP-NOW receive of a raw C `struct_message` (10 fields, 28 bytes expected, not measured); length check only; no ACK, no dedup.
- Firebase: HTTPS `PUT` of `latest` + `sensors` on every Node packet; `gps` every 5 s (`null` coordinates with no fix); `sos` true on press, false after 3 s.
- Discord direct: SOS press, Node `fall_alert` (first rise, then every 15 s), boot message.
- No camera AI and servo is commented out.
- Flags `obstacle`/`is_dark`/`fall_alert`/`pulse_ok` are decided on the Node.

**Still open:** Node code (thresholds, send rate, channel), measured `sizeof(struct_message)`.

## Scope change (team answer, 7 Dec 2026)

- Camera AI is dropped: not required.
- SG90 servo dropped: when it turned, its current spike was more than the ESP32-CAM power could give (board already running Wi-Fi + GPS), so the board rebooted itself. Without the servo everything works normally.
- Use case: smart cane for the elderly; GPS + SOS button + Discord let a caregiver find and help them. Other sensors stay on the cane.
- `gateway/Cam_codeesp.ino` is old code, not used. `gateway/no_cameraandDB.ino` is the only Gateway sketch.
- Project becomes a **smart cane for the elderly**.
- AI is in the website instead (team answer): Dashboard Web sensor AI, `dashboard/hosted-site/src/sensor-ai.js` + `tilt-model.json` (commit `784e93c`). Read-only review: browser MLP, 6 tilt readings, 4 labels, synthetic training only.
- Issue #2 done by Dashboard owner (commits `0c4dd66`, `3577511`, `f3a2b8c`). Read-only review of `src/web-ai-decision.js`: `possible_cane_drop` with score ≥ 0.90 raises a Check cane alert automatically; stays until acknowledged in that browser; expires after 24 h; re-armed by a non-drop result. No Discord, no Cloud event. Window now uses increasing `seq`, polls 2.5–20 s apart. Dashboard also shows Firebase GPS on a map and an SOS banner. Not tested on hardware.
- Effect: IF-02 DROPPED, IF-06 CHANGED to website AI (contract v0.3.4). No actuator in Gateway code; see RESULTS issue #9.
