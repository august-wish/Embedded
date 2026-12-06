"""Offline tests for the as-built Firebase record checks (contract v0.3, section 6A)."""

import json
import sys
import unittest
from pathlib import Path

TOOLS = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(TOOLS / "validator"))

from candidate_validator import (  # noqa: E402
    CandidateValidationError, firebase_fixtures, validate_firebase_gps,
    validate_firebase_latest, validate_firebase_sos,
)


class FirebaseShapeTest(unittest.TestCase):
    def test_sample_file_matches_contract(self):
        sample = json.loads((TOOLS / "compat" / "firebase_latest_sample.json").read_text(encoding="utf-8"))
        validate_firebase_latest(sample)

    def test_invalid_distance_string_is_allowed(self):
        latest, _, _ = firebase_fixtures()
        validate_firebase_latest({**latest, "distance_cm": "invalid"})

    def test_zero_bpm_only_allowed_without_pulse(self):
        latest, _, _ = firebase_fixtures()
        validate_firebase_latest(latest)
        with self.assertRaises(CandidateValidationError):
            validate_firebase_latest({**latest, "pulse_ok": True, "bpm": 0})

    def test_gps_and_sos(self):
        _, gps, sos = firebase_fixtures()
        validate_firebase_gps(gps)
        validate_firebase_sos(sos)
        validate_firebase_gps({"valid": False, "simulated": False})


if __name__ == "__main__":
    unittest.main()
