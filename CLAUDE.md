# Argus project rules

Read this first. The project owner is not a programmer: explain changes in plain language.

- Static site on GitHub Pages. No server, no database. The simulator runs in the visitor's browser.
- No keys or passwords in code. Keys come from GitHub Secrets.
- All screen text lives in locale files, English and Portuguese. Nothing hard-coded in the UI.
- Every simulated result shows "SIMULATION ≠ REALITY" and the numbers it used. Edited assumptions are marked.
- Data is refreshed by scheduled GitHub Actions and shown with its run time.
- Independent project: no AGIF branding, no internal or restricted data, nothing uploaded from the user's own layers.
- Licence AGPL-3.0. Every new data source goes into DATA.md with its terms before it is used.
- Calibrated numbers live in `calibration.json`. Do not hard-code spread coefficients in the engine.
- Keep each change small. Ask for a plan first and wait for a yes before changing many files.
- Work on a branch, squash experiments before merging, tag releases. Write supported versions in the README.

## Layout
- `site/` the web app (layers, simulator, PWA)
- `regions/` one folder per country pack (Portugal first)
- `tools/calibration/` Python scripts that fit the spread engine to past fires
- `tests/` regression fires and checks
- `docs/` design notes
