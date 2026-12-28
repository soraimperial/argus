# Satellite hotspots and perimeters

Makes the two small files with the newest satellite hotspots of mainland Portugal and the experimental perimeters drawn from them
(formats in [docs/FORMATS.md](../../docs/FORMATS.md), method in [PERIMETERS.md](../../PERIMETERS.md)). Node only, no packages.

```
node tools/hotspots/make.mjs     # writes hotspots.json and perimeters.json into sources/live (needs FIRMS_MAP_KEY)
```

- `.github/workflows/hotspots.yml` runs about once an hour, with the key from the repository's secrets, and puts the two files alone on the branch
  `data`. Each run replaces that branch, so it never grows. It publishes only from the main branch.
- GitHub delays or drops many scheduled runs (gaps of 4 to 10 hours in December 2026). So each run starts the next one: its second job
  waits for the timer of the environment `hotspot-wait` (50 minutes; Settings, Environments) and then runs `next.mjs`. Only the newest run goes
  on, so two lines of runs become one. A run that did not wait starts nothing and fails, so that a missing timer cannot make an endless round.
  The timetable stays as a backup, for when the line breaks.
- Kept: VIIRS 375 m hotspots (NOAA-20 and NOAA-21) of the last 48 hours, of nominal or high confidence, in mainland Portugal or
  within 5 km of it. Left out, and counted in the file: low confidence, and groups of hotspots that all lie
  on the permanent heat sources of `static-sites.json`.
- Perimeters: worked out anew in each run from the hotspots of the last 30 days, asked for in six pieces of 5 days per satellite. Fires that ended more than 5 days
  ago go in a list of their own (`older`): the page shows one only while an occurrence near it is open.
- If part of a satellite's table does not come, the files say so. If the newest days of both are missing, nothing is written and the previous files stay, with their true age.
- If the outlines cannot be worked out, the hotspots are still published and the last perimeters stay, with their true age.
- A table with more than 3 rows, and more than 2 % of its rows, that cannot be read counts as not received.
- GitHub switches off scheduled jobs of a public repository after 60 days without activity in it: start the job again under Actions.
- A hotspot is heat seen by a satellite, not a confirmed fire.
