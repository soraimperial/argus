# Satellite hotspots

Makes the small file with the newest satellite hotspots of mainland Portugal (format in [docs/FORMATS.md](../../docs/FORMATS.md)). Node only, no packages.

```
node tools/hotspots/make.mjs     # writes sources/hotspots.json (needs FIRMS_MAP_KEY)
```

- `.github/workflows/hotspots.yml` runs it every hour, with the key from the repository's secrets, and puts the file alone on the branch
  `data`. Each run replaces that branch, so it never grows. GitHub starts scheduled jobs only from the main branch, and may start them late.
- Kept: VIIRS 375 m hotspots (NOAA-20, NOAA-21, Suomi NPP) of the last 48 hours, of nominal or high confidence, in mainland Portugal or
  within 5 km of it. Left out, and counted in the file: low confidence, and the permanent heat sources of `static-sites.json`.
- If one satellite's table does not come, the file says so. If none comes, nothing is written and the previous file stays, with its true age.
- A hotspot is heat seen by a satellite, not a confirmed fire.
