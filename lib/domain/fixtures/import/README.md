# Synthetic import v1 fixtures

**DRAFT — NOT RECONCILED WITH PRODUCTION SCHEMA**

- `valid-korea.json`: valid candidate, fictional 範例咖啡廳 / 예시 카페, KRW 6,000, example.org source. No day/time/transport required.
- `invalid-sensitive.json`: rejected actor spoof, booking code, coordinate, timezone and non-HTTPS URL. All values synthetic.

JSON files intentionally contain only contract fields; this label covers their draft mappings. Source of truth: docs/phases/phase-2/IMPORT_CONTRACT_v1.md. Tests read fixtures locally; domain functions do no I/O.
