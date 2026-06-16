/**
 * Two Californias: interactive EV adoption map.
 * Denominator: new EVs per 1,000 residents (county, quarter).
 * Population source: U.S. Census ACS 5-year 2010-2023, 2024-25 extrapolated.
 * EV source: CEC ZEV stats (xlsx → zev_county.csv via prep/prep_data.py).
 */

const CA_FIPS = "06";
const PIN_COLORS = ["#2f7a3a", "#c14a3d", "#2c5282"];
const PIN_LIMIT = 3;
const METHODOLOGY_BREAKS = [
  { year: 2023, label: "CEC methodology change (2023)" },
  { year: 2025, label: "CEC methodology change (2025)" },
];

const state = {
  quarterIdx: 63,            // 0..63, mapping to (2010 Q1) .. (2025 Q4)
  pins: [],                  // [{name, fips, color}]
  brushRange: null,          // [yearQuarterIdxA, yearQuarterIdxB] or null
};

// ---------- helpers ----------
const yqList = (() => {
  const out = [];
  for (let y = 2010; y <= 2025; y++) for (let q = 1; q <= 4; q++) out.push({ y, q });
  return out;
})();
const yqLabel = (i) => `${yqList[i].y} Q${yqList[i].q}`;
const idxOf = (y, q) => (y - 2010) * 4 + (q - 1);

// CEC dataset uses TitleCase county names; topojson uses FIPS.
// US Atlas county feature.id is the 5-digit FIPS as a string.

// ---------- load ----------
Promise.all([
  d3.csv("data/zev_county.csv", (d) => ({
    year: +d.year, quarter: +d.quarter, county: d.county,
    fuel: d.fuel_type, n: +d.vehicles,
  })),
  d3.csv("data/ca_population.csv", (d) => ({
    county: d.county, year: +d.year, pop: +d.population, fips: d.fips,
  })),
  d3.json("data/us-counties-10m.json"),
]).then(([zev, pop, us]) => {
  // FIPS lookup by county name (Census naming).
  const fipsByName = new Map(pop.map((d) => [d.county, d.fips]));
  // Population: (fips, year) -> pop.
  const popByFipsYear = new Map(pop.map((d) => [`${d.fips}|${d.year}`, d.pop]));

  // Aggregate ZEV across fuel types into one number per (fips, year, quarter).
  // (We collapse Electric+PHEV+Hydrogen into total ZEV; the story is "is it electrified?")
  const evByFipsYQ = new Map();
  const unmatched = new Set();
  for (const r of zev) {
    const fips = fipsByName.get(r.county);
    if (!fips) { unmatched.add(r.county); continue; }
    const k = `${fips}|${r.year}|${r.quarter}`;
    evByFipsYQ.set(k, (evByFipsYQ.get(k) || 0) + r.n);
  }
  if (unmatched.size) console.warn("unmatched counties:", [...unmatched]);

  // Per-quarter rate: EVs per 1,000 residents in that quarter.
  // (Population is annual; same value across quarters of a year.)
  const rate = (fips, y, q) => {
    const ev = evByFipsYQ.get(`${fips}|${y}|${q}`) || 0;
    const p = popByFipsYear.get(`${fips}|${y}`);
    if (!p) return null;
    return (ev / p) * 1000;
  };

  // Cumulative window rate: sum EVs across [yqA..yqB] divided by avg pop in span.
  const cumulativeRate = (fips, idxA, idxB) => {
    let evSum = 0;
    let popSum = 0, popN = 0;
    let lastYear = null;
    for (let i = idxA; i <= idxB; i++) {
      const { y, q } = yqList[i];
      evSum += evByFipsYQ.get(`${fips}|${y}|${q}`) || 0;
      if (y !== lastYear) {
        const p = popByFipsYear.get(`${fips}|${y}`);
        if (p) { popSum += p; popN += 1; }
        lastYear = y;
      }
    }
    if (popN === 0) return null;
    return (evSum / (popSum / popN)) * 1000;
  };

  // ---------- map setup ----------
  // Filter US topo to CA counties.
  const caFeatures = topojson.feature(us, us.objects.counties).features
    .filter((f) => String(f.id).startsWith(CA_FIPS));
  const caBorder = topojson.mesh(us, us.objects.counties,
    (a, b) => a !== b && String(a.id).startsWith(CA_FIPS) && String(b.id).startsWith(CA_FIPS));
  const caStateBorder = topojson.mesh(us, us.objects.states,
    (a, b) => a === b && a.id === CA_FIPS);

  const fipsToName = new Map();
  for (const r of pop) fipsToName.set(r.fips, r.county);

  // Color scale: fixed, anchored to max value in 2025.
  const allRates2025 = [];
  for (const f of caFeatures) {
    for (let q = 1; q <= 4; q++) {
      const v = rate(String(f.id), 2025, q);
      if (v != null) allRates2025.push(v);
    }
  }
  const maxRate = d3.quantile(allRates2025.sort(d3.ascending), 0.98) || d3.max(allRates2025);
  // Square-root scale so low/early values are still visible; linear would
  // collapse most counties (rates 0.1-1.0) into a near-invisible band while
  // a few Bay-Area outliers eat the entire ramp. Sqrt expands the low end.
  // Floor the ramp at ~25% saturation so any positive rate reads as "EVs here."
  const colorScale = d3.scaleSequential()
    .domain([0, maxRate])
    .interpolator((t) => d3.interpolateGreens(0.25 + 0.7 * Math.sqrt(t)))
    .clamp(true);

  // ---------- map render ----------
  const mapDiv = document.getElementById("map");
  const W = 600, H = 750;
  const svg = d3.select(mapDiv).append("svg")
    .attr("viewBox", `0 0 ${W} ${H}`)
    .attr("preserveAspectRatio", "xMidYMid meet");

  const projection = d3.geoMercator().fitSize([W, H], { type: "FeatureCollection", features: caFeatures });
  const path = d3.geoPath(projection);

  const tooltip = d3.select("body").append("div").attr("class", "tooltip").style("opacity", 0);

  const counties = svg.append("g")
    .selectAll("path")
    .data(caFeatures)
    .join("path")
    .attr("class", "county")
    .attr("d", path)
    .on("mousemove", function (event, d) {
      const fips = String(d.id);
      const name = fipsToName.get(fips) || `(FIPS ${fips})`;
      const v = currentValue(fips);
      const ev = currentRawCount(fips);
      const p = currentPop(fips);
      tooltip.style("opacity", 1)
        .style("left", `${event.pageX}px`)
        .style("top", `${event.pageY}px`)
        .html(`<div class="name">${name}</div>
          <div class="row"><span>EVs / 1,000 residents</span><span>${v == null ? "n/a" : v.toFixed(2)}</span></div>
          <div class="row"><span>EVs (raw)</span><span>${ev == null ? "n/a" : d3.format(",")(ev)}</span></div>
          <div class="row"><span>Population</span><span>${p == null ? "n/a" : d3.format(",")(p)}</span></div>
          <div class="row"><span>${state.brushRange ? "Window" : "Quarter"}</span><span>${state.brushRange ? `${yqLabel(state.brushRange[0])} – ${yqLabel(state.brushRange[1])}` : yqLabel(state.quarterIdx)}</span></div>`);
    })
    .on("mouseleave", () => tooltip.style("opacity", 0))
    .on("click", function (event, d) { togglePin(String(d.id)); });

  svg.append("path")
    .attr("d", path(caBorder))
    .attr("fill", "none").attr("stroke", "#fff").attr("stroke-width", 0.6).style("pointer-events", "none");
  svg.append("path")
    .attr("d", path(caStateBorder))
    .attr("fill", "none").attr("stroke", "#1a1a1a").attr("stroke-width", 1).style("pointer-events", "none");

  // ---------- legend ----------
  const legendW = 180, legendH = 10;
  const legendSvg = d3.select("#legend").append("svg")
    .attr("width", legendW + 80).attr("height", 26);
  const grad = legendSvg.append("defs").append("linearGradient").attr("id", "grad");
  for (let t = 0; t <= 1; t += 0.05) {
    grad.append("stop").attr("offset", `${t * 100}%`).attr("stop-color", colorScale(t * maxRate));
  }
  legendSvg.append("rect")
    .attr("x", 0).attr("y", 6).attr("width", legendW).attr("height", legendH)
    .attr("fill", "url(#grad)");
  legendSvg.append("text").attr("x", 0).attr("y", 24).attr("class", "legend-label").text("0").attr("font-size", 11).attr("fill", "#666");
  legendSvg.append("text").attr("x", legendW).attr("y", 24).attr("class", "legend-label").attr("text-anchor", "end").text(maxRate.toFixed(1)).attr("font-size", 11).attr("fill", "#666");
  legendSvg.append("text").attr("x", legendW + 8).attr("y", 16).attr("font-size", 10).attr("fill", "#666").text("EVs / 1k");

  // ---------- helpers tied to state ----------
  function currentValue(fips) {
    return state.brushRange
      ? cumulativeRate(fips, state.brushRange[0], state.brushRange[1])
      : rate(fips, yqList[state.quarterIdx].y, yqList[state.quarterIdx].q);
  }
  function currentRawCount(fips) {
    if (state.brushRange) {
      let s = 0; let any = false;
      for (let i = state.brushRange[0]; i <= state.brushRange[1]; i++) {
        const { y, q } = yqList[i];
        const v = evByFipsYQ.get(`${fips}|${y}|${q}`);
        if (v != null) { s += v; any = true; }
      }
      return any ? s : null;
    }
    const { y, q } = yqList[state.quarterIdx];
    return evByFipsYQ.get(`${fips}|${y}|${q}`) ?? null;
  }
  function currentPop(fips) {
    const y = state.brushRange ? yqList[state.brushRange[1]].y : yqList[state.quarterIdx].y;
    return popByFipsYear.get(`${fips}|${y}`) ?? null;
  }

  function repaintMap() {
    counties.attr("fill", (d) => {
      const v = currentValue(String(d.id));
      return v == null ? "var(--land)" : colorScale(v);
    }).attr("stroke", (d) => {
      const pin = state.pins.find((p) => p.fips === String(d.id));
      return pin ? pin.color : "#fff";
    }).attr("stroke-width", (d) => {
      const pin = state.pins.find((p) => p.fips === String(d.id));
      return pin ? 2.2 : 0.5;
    }).classed("pinned", (d) => state.pins.some((p) => p.fips === String(d.id)));

    document.getElementById("quarter-label").textContent =
      state.brushRange
        ? `${yqLabel(state.brushRange[0])} – ${yqLabel(state.brushRange[1])}`
        : yqLabel(state.quarterIdx);
    document.getElementById("mode-label").textContent =
      state.brushRange ? "cumulative window" : "single quarter";
    document.getElementById("clear-range").hidden = !state.brushRange;
  }

  // ---------- slider ----------
  const slider = document.getElementById("slider");
  slider.addEventListener("input", (e) => {
    state.quarterIdx = +e.target.value;
    state.brushRange = null;  // slider takes control back from brush
    repaintMap();
    drawTrend();
  });
  document.getElementById("clear-range").addEventListener("click", () => {
    state.brushRange = null;
    repaintMap();
    drawTrend();
  });
  // ticks
  const ticksDiv = document.getElementById("slider-ticks");
  for (const y of [2010, 2014, 2018, 2022, 2025]) {
    const span = document.createElement("span"); span.textContent = y; ticksDiv.appendChild(span);
  }

  // ---------- pinning ----------
  function togglePin(fips) {
    const i = state.pins.findIndex((p) => p.fips === fips);
    if (i >= 0) {
      state.pins.splice(i, 1);
    } else {
      const usedColors = new Set(state.pins.map((p) => p.color));
      const color = PIN_COLORS.find((c) => !usedColors.has(c)) || PIN_COLORS[0];
      if (state.pins.length >= PIN_LIMIT) state.pins.shift();   // FIFO at cap
      state.pins.push({ fips, name: fipsToName.get(fips) || fips, color });
    }
    renderPinList();
    repaintMap();
    drawTrend();
  }

  function renderPinList() {
    const list = document.getElementById("pin-list");
    list.innerHTML = "";
    for (const pin of state.pins) {
      const chip = document.createElement("span");
      chip.className = "pin-chip";
      chip.innerHTML = `<span class="swatch" style="background:${pin.color}"></span>${pin.name}<button title="unpin">×</button>`;
      chip.querySelector("button").onclick = () => togglePin(pin.fips);
      list.appendChild(chip);
    }
    document.getElementById("clear-pins").hidden = state.pins.length === 0;
    document.getElementById("trend-help").hidden = state.pins.length > 0;
  }
  document.getElementById("clear-pins").onclick = () => {
    state.pins = []; renderPinList(); repaintMap(); drawTrend();
  };

  // ---------- trend panel ----------
  // Build long-form data for Plot. Default: CA-wide rate over time.
  // When pins exist: one line per pinned county.
  const stateTotalEvByYQ = new Map();
  for (const r of zev) {
    const k = `${r.year}|${r.quarter}`;
    stateTotalEvByYQ.set(k, (stateTotalEvByYQ.get(k) || 0) + r.n);
  }
  const statePopByYear = new Map();
  for (const r of pop) {
    statePopByYear.set(r.year, (statePopByYear.get(r.year) || 0) + r.pop);
  }
  function trendForCA() {
    return yqList.map(({ y, q }) => ({
      date: yqDate(y, q), label: "California (all counties)",
      value: ((stateTotalEvByYQ.get(`${y}|${q}`) || 0) / (statePopByYear.get(y) || 1)) * 1000,
      color: "#888",
    }));
  }
  function trendForCounty(pin) {
    return yqList.map(({ y, q }) => ({
      date: yqDate(y, q), label: pin.name, color: pin.color,
      value: rate(pin.fips, y, q) ?? 0,
    }));
  }
  function yqDate(y, q) { return new Date(y, (q - 1) * 3, 15); }

  function drawTrend() {
    const div = document.getElementById("trend");
    div.innerHTML = "";
    const lines = state.pins.length === 0
      ? [trendForCA()]
      : state.pins.map(trendForCounty);
    const flat = lines.flat();

    const colorMap = state.pins.length === 0
      ? { "California (all counties)": "#888" }
      : Object.fromEntries(state.pins.map((p) => [p.name, p.color]));

    const sliderDate = yqDate(yqList[state.quarterIdx].y, yqList[state.quarterIdx].q);

    const yMaxFlat = d3.max(flat, (d) => d.value) || 1;
    const marks = [
      ...METHODOLOGY_BREAKS.map((m) =>
        Plot.ruleX([new Date(m.year, 0, 1)], { stroke: "#bbb", strokeDasharray: "2,3" })),
      ...METHODOLOGY_BREAKS.map((m) =>
        Plot.text(
          [{ x: new Date(m.year, 0, 1), y: yMaxFlat, label: `methodology change ${m.year}` }],
          { x: "x", y: "y", text: "label", fontSize: 9, fill: "#999", textAnchor: "start", dx: 3, dy: 8 }
        )),
      ...(state.brushRange
        ? []
        : [Plot.ruleX([sliderDate], { stroke: "#1a1a1a", strokeWidth: 1.2, strokeOpacity: 0.6 })]),
      Plot.line(flat, {
        x: "date", y: "value", stroke: "label", strokeWidth: 1.6,
        curve: "monotone-x",
      }),
    ];

    const chart = Plot.plot({
      width: Math.max(360, div.clientWidth || 380),
      height: 280,
      marginLeft: 44, marginRight: 12, marginTop: 16, marginBottom: 28,
      x: { label: null, type: "time" },
      y: { label: "EVs / 1,000 residents", grid: true, nice: true },
      color: { domain: Object.keys(colorMap), range: Object.values(colorMap), legend: false },
      style: { fontFamily: "inherit", background: "transparent" },
      marks,
    });

    div.appendChild(chart);

    // Add d3-brush overlay for "drag a date range to set a cumulative window."
    const xScale = chart.scale("x");
    if (!xScale || !xScale.range) return;   // safety: nothing to brush against
    const xMin = xScale.range[0];
    const xMax = xScale.range[1];

    const brush = d3.brushX()
      .extent([[xMin, 16], [xMax, 280 - 28]])
      .on("end", (event) => {
        if (!event.sourceEvent) return;     // ignore programmatic brush.move
        if (!event.selection) {
          if (state.brushRange) {
            state.brushRange = null;
            repaintMap();
            drawTrend();                    // restore slider rule
          }
          return;
        }
        const [x0, x1] = event.selection;
        const idxA = nearestQuarterIdx(xScale.invert(x0));
        const idxB = nearestQuarterIdx(xScale.invert(x1));
        state.brushRange = [Math.min(idxA, idxB), Math.max(idxA, idxB)];
        repaintMap();                       // do NOT redraw chart; brush rect IS the indicator
      });

    const brushG = d3.select(chart).append("g").attr("class", "brush").call(brush);
    // Restore prior brush selection if we redrew (e.g. user pinned a county while brushed).
    if (state.brushRange) {
      const a = xScale.apply(yqDate(yqList[state.brushRange[0]].y, yqList[state.brushRange[0]].q));
      const b = xScale.apply(yqDate(yqList[state.brushRange[1]].y, yqList[state.brushRange[1]].q));
      brushG.call(brush.move, [a, b]);
    }
  }

  function nearestQuarterIdx(date) {
    const t = +date;
    let best = 0, bestDiff = Infinity;
    for (let i = 0; i < yqList.length; i++) {
      const diff = Math.abs(+yqDate(yqList[i].y, yqList[i].q) - t);
      if (diff < bestDiff) { bestDiff = diff; best = i; }
    }
    return best;
  }

  // ---------- initial paint ----------
  repaintMap();
  drawTrend();
  window.addEventListener("resize", () => drawTrend());
}).catch((err) => {
  console.error(err);
  document.getElementById("map").innerHTML = `<p style="color:#c14a3d">Failed to load data: ${err.message}</p>`;
});
