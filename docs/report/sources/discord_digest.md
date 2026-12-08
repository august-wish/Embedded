# Discord #embedded digest (read 2026-12-08, 28 Oct – 8 Dec 2026)

Source: team Discord channel #embedded. Facts only; credentials omitted. Latest message wins when facts conflict.

## Timeline
- 28 Oct: BOM sheet "Smart Cane-Testing-Plan" (tabs Item, Testing Sheet) + Smart_Cane_Proposal.docx posted.
- 30 Oct: "Embedded System Proposal" docx/pdf posted.
- 10 Nov: INTERFACE_CONTRACT_team_review_v3.docx posted (integrator).
- 11–12 Nov: GitHub repo august-wish/Embedded shared; GrabCAD enclosure references.
- 14 Nov: integration notes, contract v0.2 baseline, checkpoint plan (one distance reading traced Node > Gateway > Cloud > Dashboard by seq).
- 20 Nov: Checkpoint-Smart Cane.pdf submitted. Feedback: show sensor data real-time.
- 4–8 Dec: slides still in progress (no final slide link yet).
- 6 Dec (Gateway dev answer): ESP32-CAM is the Gateway and publishes to Firebase Realtime Database. Gateway has GPS + SOS button. Node > Gateway over ESP-NOW. light = is_dark; tilt_deg = angle sensor; obstacle = ultrasonic threshold; fall_alert = tilt angle threshold. Firebase only (no other cloud).
- 6 Dec: Drive folder "Embed" with test videos: Test_Wifi_Off, Test_SOS, Test_GPS, Test_fall, Test_distance_and_light, Test_BPM (.MOV). No numbers posted.
- 7 Dec: camera and servo DROPPED. Camera could not be controlled reliably; SG90 servo current draw rebooted the board. Project = smart cane for the elderly. Fall-detection AI moved to the web dashboard.
- 7 Dec: Web AI = TensorFlow.js MLP `cane-tilt-synthetic-mlp` in browser, 6 tilt_deg readings, 4 tilt patterns. Caregiver Dashboard (React, login, mobile-friendly) polls Firebase every 5 s (seq, distance, heart rate, light, tilt), Google Maps GPS, SOS alerts, fall alert when model score >= 90 %, pending human confirmation.
- 7 Dec 4:36 PM: test video folder (Test_* .MOV) posted in Discord.
- 8 Dec: dashboard deployed at smart-cane-care.vercel.app. Node code smart_cane_node.ino posted in Drive (latest Node code); it is now also in the repo at node/smart_cane_node.ino.
- 8 Dec: system diagram image "TMR Project · Embedded Systems 2026" (Web Dashboard / Discord / Caregiver flow).

## Roles (8 Dec role list = latest; overrides older repo docs)
- PM / Problem: ออกัส (Discord สิงหาคมม, likely repo owner august-wish). AI: Gemini (timesheet).
- System Architect & Integration: ฐิติ หวังอนุตตร (ฮิม), 6833061721. Python validator, mock Node>Gateway>Cloud, interface contract, integration docs. AI: ChatGPT, Claude.
- Embedded Dev Gateway: พงศิณาชัย ตรีพล (Pongsinachi; Discord handle Peasx07), 6833174021. ESP32-CAM gateway firmware. AI: Gemini (libraries).
- Embedded Dev Node: ชนันท์ภัสส์ ตาเจริญเมือง (Peem), 6833038321. Node firmware. AI: Claude Opus / Gemini Pro (code).
- Website / AI-in-web: บูม (Boom, GitHub Boomudm / "Boom Udomchok"). Dashboard + MLP. AI: OpenAI Codex.
- NOTE: older repo doc 06 had Pongsinachai = Node and Chananphat = Gateway. Discord 8 Dec says the reverse. Confirm with team; use Discord until confirmed.
- PM student ID 6833057221 confirmed (Discord peer-evaluation message, 8 Dec). Names read from screenshots; verify spelling.

## BOM (sheet, 28 Oct; planned, not final)
ESP32 (Node) x1; ESP32-S3 WROOM-CAM (Gateway; built with ESP32-CAM AI-Thinker) x1; HC-SR04 x1; MPU6050 x1; MAX30102 x1; NEO-6M GPS x1; LDR x1; SG90 servo x1 (dropped); player + mini speaker x1 (not in final code); push button x3; 18650 3.7 V x2; TP4056 x2; cane frame x1; jumper wires; protoboard x2; 3D-printed enclosure x1. Total 2,496 THB incl. shipping (sheet). Repo PDF shows 2,056 / 1,864 (older).

## Team doc correction (บท embedded, latest)
- Heart-rate sensor in the build is XD-58C pulse sensor (analog), NOT MAX30102. Node sensors: HC-SR04, LDR, MPU6050, XD-58C. Gateway: NEO-6M GPS + SOS button.
- Thresholds: obstacle < 100 cm; dark = light drops 40 % below baseline captured at power-on; BPM normal 50-120 (<50 slow, >120 fast); MPU6050 measures impact + tilt vs baseline at power-on; cases: fall impact, tilt (about to fall), normal hard put-down, normal angle.
- Group name: TMR Praao (team name; do not expand). Thai elderly 60+ = 21.7 % (needs citation).

## Open contradictions
- Gateway board: BOM ESP32-S3 vs as-built ESP32-CAM (use ESP32-CAM).
- MAX30102 / LDR placement: BOM says Gateway; 6–7 Dec says Node. Confirm from smart_cane_node.ino.
- Fall detection: Gateway uses tilt threshold for Discord fall alert; dashboard uses MLP for "check cane" suspicion. Both exist.
- No measured metrics posted.
- Upperclassman "Smart Home" doc (pinned as Example Docs) is a format reference only; cite it if structure reused.
