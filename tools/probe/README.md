# Data access check

Answers, before anything is built on a source: can Argus show it, can it read it, and how fast.

1. Open a terminal in the repository folder (the `Argus` folder, not this one).
2. Run `python -m http.server 8000`
3. Open http://localhost:8000/tools/probe/ in your browser and click **Run all checks**.
4. Click **Download report** and keep the file, or send it to whoever is helping you.
5. Press Ctrl+C in the terminal to stop the server.

The page has to be served (step 2); opening the file directly does not work, because browsers block it from
reading the layer lists. Some services only accept certain websites, so run the check again from the live
GitHub Pages address before a release.

What the verdicts mean:
- **OK**: works directly from the page.
- **NEEDS JOB**: the page can show it but not read it. A scheduled GitHub Action has to fetch it and publish a copy.
- **JOB ONLY**: needs a secret key, so only a scheduled job may use it.
- **BLOCKED**: nothing worked from this browser. Check the address, or the service may refuse outside use.

The run also holds a few weather checks that are not layers (`weather-checks.js`): Open-Meteo upper-air variables
for four models, the names of the ensemble members, whether the ensemble has upper-air levels, and whether ECMWF's
open data (an index file and one byte range of a field) can be read from a page. They use yesterday's 00 UTC run.
