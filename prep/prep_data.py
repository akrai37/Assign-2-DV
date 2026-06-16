"""
One-shot data prep: read CEC ZEV xlsx (County sheet), filter & aggregate,
write zev_county.csv used by the web viz.

Filters:
  - Data_Year >= 2010 (pre-2010 EV volume is noise; DOF pop also starts 2010)
  - Drop "Out Of State" rows
Aggregation:
  - Sum vehicles by (year, quarter, county, fuel_type), collapsing make/model
"""
import csv
from collections import defaultdict
from pathlib import Path
from openpyxl import load_workbook

ROOT = Path(__file__).resolve().parents[2]
SRC = ROOT / "New_ZEV_Sales_Last_updated_01-15-2026_ada.xlsx"
OUT = ROOT / "viz" / "data" / "zev_county.csv"

print(f"Loading {SRC.name} ...")
wb = load_workbook(SRC, read_only=True, data_only=True)
ws = wb["County"]

rows = ws.iter_rows(values_only=True)
header = next(rows)
print("Header:", header)
# Expected: Data_Year, Quarter, County, FUEL_TYPE, MAKE, MODEL, Number of Vehicles

agg = defaultdict(int)
total_in = 0
for r in rows:
    if r is None or r[0] is None:
        continue
    year, quarter, county, fuel, make, model, n = r
    total_in += 1
    try:
        year = int(year)
        quarter = int(quarter)
        n = int(n)
    except (TypeError, ValueError):
        continue
    if year < 2010:
        continue
    if county is None or county == "Out Of State":
        continue
    if fuel is None:
        continue
    key = (year, quarter, str(county), str(fuel))
    agg[key] += n

print(f"Read {total_in} rows; aggregated to {len(agg)} (year,quarter,county,fuel) groups.")

OUT.parent.mkdir(parents=True, exist_ok=True)
with OUT.open("w", newline="") as f:
    w = csv.writer(f)
    w.writerow(["year", "quarter", "county", "fuel_type", "vehicles"])
    for (y, q, c, fu), n in sorted(agg.items()):
        w.writerow([y, q, c, fu, n])

print(f"Wrote {OUT}")
