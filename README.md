# Smart Cane for the Elderly — TMR Praao

Embedded Systems (CEDT) Final Project 2026, theme: Smart Devices.

## Idea
A smart cane. A Sensor Node at the cane tip (ESP32 + HC-SR04, tilt sensor, light sensor, MAX30102) sends readings over ESP-NOW to a Gateway at the handle (ESP32-CAM + GPS, SOS button; camera AI and servo dropped 7 Dec). The Gateway writes data to Firebase Realtime Database, and alerts a caregiver (Discord). A dashboard reads Firebase, shows data to the caregiver, and runs a small AI model in the browser on tilt readings. Originally an obstacle-detection cane for visually impaired users; now a smart cane for the elderly. (As built, 7 Dec 2026; see contract v0.3.3 section 0.)

```
Node --ESP-NOW--> Gateway --Wi-Fi--> Firebase --> Dashboard
                    \--HTTPS--> Discord alert
```

## Team and roles
| Member | Role | Folder |
|---|---|---|
| Pongsinachai Treepol | Embedded Developer (Sensor Node) | `node/` |
| Chananphat Tacharoenmuang | Embedded Developer (Gateway & Cloud) | `gateway/` |
| Udomchok Chaikhamrongkul | UI/UX & Dashboard Developer | `dashboard/` |
| Thapanakorn Chitvibulsophon | PM & Test Lead | `docs/test/` |
| Thiti Wanganuttara | System Architect & Integration | `docs/architecture/`, `docs/interface/`, `docs/integration/`, `tools/` |

## New here? Start with `docs/TEAM_START_HERE.md`
Per-role notes, checkpoint goal (20 Nov), how to push, how to ask for a contract change.

## Folder map
- `docs/architecture/` — system design and data flow
- `docs/interface/` — interface contract (message formats) and example packets
- `docs/integration/` — integration plan, evidence of end-to-end tests
- `docs/proposal/` — submitted proposal and diagram
- `tools/` — validator and mock/test scripts
- `node/`, `gateway/`, `dashboard/` — firmware / web code of each owner

## Rules
- **No secrets in Git** (Wi-Fi passwords, API keys, tokens, Discord webhook). Use `secrets.h` (ignored) and commit only `secrets.example.h`.
- Commit often, small commits, clear messages (`docs:`, `feat:`, `fix:`, `test:`).
- Pull before you push.

## Milestones
- 20 Nov 2026: checkpoint video (Node → Gateway → Cloud → Dashboard)
- 8 Dec 2026: final demo, report, code

## AI tool declaration
AI coding/writing assistants (ChatGPT, Claude) were used for documentation drafting and the offline validator. Details per member are in the final report.
