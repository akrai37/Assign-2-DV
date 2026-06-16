# Two Californias of EV Adoption (DV-377 Assignment 2)

Interactive choropleth + linked time series of new EV registrations per
1,000 residents, by California county, quarterly 2010–2025.

## Run locally

```bash
cd viz
python3 -m http.server 8000
# open http://localhost:8000/
```

No build step. Static files only.

## Files

```
index.html               page shell + embedded write-up (also the print target)
app.js                   D3 map + Observable Plot trend panel + interactions
styles.css               layout + print stylesheet (one-page writeup PDF)
data/zev_county.csv      pre-aggregated CEC ZEV data (year, quarter, county, fuel, vehicles)
data/ca_population.csv   ACS 5-year county population, 2010-2023 (2024-25 extrapolated)
data/us-counties-10m.json  US Atlas counties topojson (filtered to CA at runtime)
prep/prep_data.py        xlsx -> zev_county.csv (one-shot, output committed)
prep/build_pop.py        Census ACS API JSON -> ca_population.csv (one-shot)
```

## Generate the 1-page write-up PDF

The page has a print stylesheet that hides the viz and renders only the
hook + rationale, formatted for one US-letter page.

1. Open the page in Chrome/Safari.
2. File → Print → "Save as PDF". Margins: Default. Background graphics: off.
3. Save as `Assign2-AnkushRai-writeup.pdf` next to the `viz/` folder.

## Submission

Zip `viz/` + `Assign2-AnkushRai-writeup.pdf` as `Assign2-AnkushRai.zip`.

## Data sources

- **EV sales:** California Energy Commission, *New ZEV Sales* dashboard
  (updated 2026-01-15). DMV-derived; only low-odometer registrations counted as
  "new sales."
- **Population:** U.S. Census Bureau, ACS 5-year estimates, table B01003,
  variable B01003_001E (total population), 2010–2023. 2024 and 2025 are
  linearly extrapolated from the 2022→2023 trend.
- **County boundaries:** us-atlas v3 `counties-10m.json` (TopoJSON), filtered
  to California (FIPS 06***).
