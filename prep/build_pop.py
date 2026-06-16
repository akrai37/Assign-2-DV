"""
Combine per-year ACS 5-year county population JSON into one tidy CSV.
For 2024 and 2025 (no ACS released yet), linearly extrapolate from 2022->2023 trend.
Output cols: county, year, population, fips
"""
import json, csv
from pathlib import Path

DATA = Path(__file__).resolve().parents[1] / "data"
YEARS = list(range(2010, 2024))
rows = []
for y in YEARS:
    obj = json.loads((DATA / f"_pop_{y}.json").read_text())
    for r in obj[1:]:
        pop = int(r[0])
        name = r[1].replace(" County, California", "")
        fips = r[2] + r[3]
        rows.append((name, y, pop, fips))

# Extrapolate 2024 + 2025
by_county = {}
for n, y, p, f in rows:
    by_county.setdefault((n, f), {})[y] = p
extra = []
for (n, f), m in by_county.items():
    p22, p23 = m.get(2022), m.get(2023)
    if p22 is None or p23 is None:
        continue
    delta = p23 - p22
    extra.append((n, 2024, p23 + delta, f))
    extra.append((n, 2025, p23 + 2 * delta, f))
rows.extend(extra)

OUT = DATA / "ca_population.csv"
with OUT.open("w", newline="") as f:
    w = csv.writer(f)
    w.writerow(["county", "year", "population", "fips"])
    for r in sorted(rows):
        w.writerow(r)
print(f"Wrote {OUT} ({len(rows)} rows)")
