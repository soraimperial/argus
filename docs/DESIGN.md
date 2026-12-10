# Design notes

- Design canvas (screens): https://claude.ai/artifact/PN5Ck8Mw6Pde7D7hNXdDKD
- One-page summary, data sources, calibration plan and README draft: https://claude.ai/artifact/1qpZTZzdY1b3uF8god5hNR

## Known open items
- Wind sensitivity in the engine is wrong until calibrated against real fires (the calibration script enforces a monotone wind response).
- The browser (JavaScript) engine is not written. Only the Python prototype and calibration engine exist.
- The Behave-style intensity class table has no source yet.
- Treated-ground speed (25%) and line-building rates are assumptions.
- Smoke is a screening estimate. Prescription limits are placeholders, not official.
