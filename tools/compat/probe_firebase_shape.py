#!/usr/bin/env python3
"""Read-only probe: GET the team's Firebase RTDB smart_cane/ node and check each
record against the as-built shapes in contract v0.3 (section 6A).

It only reads (HTTP GET). It never writes to Firebase. It prints field names and
PASS/FAIL, not coordinates, so the output is safe to paste into evidence files.

Usage:  py tools/compat/probe_firebase_shape.py
"""

import json
import sys
import urllib.request
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "validator"))
from candidate_validator import (  # noqa: E402
    CandidateValidationError, validate_firebase_gps, validate_firebase_latest, validate_firebase_sos,
)

# Same public URL the dashboard proxy reads (dashboard/hosted-site/api/proxy.js).
URL = "https://smart-cane-48bb0-default-rtdb.asia-southeast1.firebasedatabase.app/smart_cane.json"

CHECKS = {
    "latest": validate_firebase_latest,
    "sensors": validate_firebase_latest,
    "gps": validate_firebase_gps,
    "sos": validate_firebase_sos,
}


def main() -> int:
    with urllib.request.urlopen(URL, timeout=10) as response:
        root = json.load(response)
    if not isinstance(root, dict):
        print("FAIL smart_cane/ is empty or not an object")
        return 2
    failures = 0
    for key, check in CHECKS.items():
        record = root.get(key)
        if record is None:
            print(f"MISSING smart_cane/{key}")
            failures += 1
            continue
        try:
            check(record)
            print(f"PASS smart_cane/{key}  fields={sorted(record)}")
        except CandidateValidationError as exc:
            print(f"FAIL smart_cane/{key}: {exc}")
            failures += 1
    extra = sorted(set(root) - set(CHECKS))
    if extra:
        print(f"NOTE keys not in contract v0.3: {extra}")
    return 1 if failures else 0


if __name__ == "__main__":
    sys.exit(main())
