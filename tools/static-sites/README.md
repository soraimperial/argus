# Permanent heat sources

Scripts behind `regions/portugal/static-sites.json` (format in [docs/FORMATS.md](../../docs/FORMATS.md)). Node only, no packages; run from the repository root.

```
node tools/static-sites/fetch.mjs     # one year of archived VIIRS hotspots into sources/firms-archive (needs FIRMS_MAP_KEY)
node tools/static-sites/build.mjs     # writes regions/portugal/static-sites.json
```

- NASA's near-real-time hotspot file does not say what kind of heat source a hotspot is; the archive does (column `type`).
- Rule (`find-sites.mjs`): hotspots of type 2 (other static land source) or 3 (offshore) and of nominal or high confidence, joined up
  to 750 m apart; a place counts when seen on at least 10 different days in at least 6 different months. The circle
  holds 95 % of the hotspots, plus half a pixel. The limits are a choice of this project.
- `confirmed.json`: places recognised on satellite imagery. They give the sites their kind, and add places the archive labels as
  vegetation: all hotspots within 750 m of the place then count.
- A site that starts or stops working is only seen when the list is made again. The archive files are not kept in the repository.
