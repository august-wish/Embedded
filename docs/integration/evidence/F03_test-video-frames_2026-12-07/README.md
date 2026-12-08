# F03: test video frames (7 Dec 2026 tests)

Frames captured on 8 Dec 2026 from the Google Drive preview of the team's test videos
(recorded 7 Dec 2026). They are still frames from a phone video of the Dashboard on a laptop,
so image quality is limited. Used in `docs/report/final/04_results.md` (Table 4.1, Figure 4.1).

| File | Source video | What the frame shows | Result |
|---|---|---|---|
| `fig_test_distance.png` | Test_distance_and_light | Dashboard shows "Obstacle detected", distance 10.7 cm | PASS |
| `fig_test_distance_setup.png` | Test_distance_and_light | Test setup (obstacle in front of the HC-SR04) | context |
| `fig_test_light.png` | Test_distance_and_light | Dashboard shows light 59 % and state Dark | PASS |
| `fig_test_bpm.png` | Test_BPM | Dashboard shows 87 bpm, seq 1326 | PASS |
| `fig_test_bpm_before.png`, `fig_test_bpm_setup.png` | Test_BPM | Earlier frame (seq 1321) and setup; used for the ~1.6 s per packet estimate | context |
| `fig_test_gps.png` | Test_GPS | Position shown on the map | PASS |
| `fig_test_sos.png` | Test_SOS | Discord shows the SOS alert (latency cannot be measured from the video) | PASS |
| `fig_test_fall.png` | Test_fall | Fall alert on the Dashboard, appears between fetches 15:32:28 and 15:32:33 | PASS |
| `fig_test_fall_before.png`, `fig_test_fall_setup.png` | Test_fall | Frame before the alert and the setup | context |
| (no frame kept) | Test_Wifi_Off | Only the Firebase console is visible; turning Wi-Fi off is not visible | NOT TESTED |

Note: Wi-Fi-off frames were not kept because they show the Firebase console address bar. The frames here show no credentials.
