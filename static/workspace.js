// Workspace shell: two panes, each holding any view — a chart from
// CHART_DEFS or a table rendered by tables.js. Owns the pane skeleton
// (view picker, per-view controls, pager, export, maximize), the
// draggable divider, the split/focused display modes, CSV export, and
// URL-hash + localStorage persistence. A classic script sharing the
// earlier files' top-level bindings ($, esc, DATA, STATS,
// FILTER_BUILDERS, attachPager, freshFilters, rowTotal, renderTable,
// tableCsv); load order is JS_FILES in pipeline/config.py.

// Table views join CHART_DEFS in one registry — the picker's 'Tables'
// group and each pane's controls come from these defs. 'q' is the
// text-search filter wired below. Tables render per pane from
// TABLE_SPECS in tables.js, so the same table can be open in both
// panes (with independent sorts and searches).
const TABLE_VIEWS = {
  upcoming: {label: 'Upcoming launches', kind: 'Tables',
             filters: ['country', 'q', 'cols']},
  past:     {label: 'Previous launches', kind: 'Tables',
             filters: ['launchYear', 'country', 'q', 'cols']},
  rockets:  {label: 'Rockets',           kind: 'Tables',
             filters: ['country', 'activeOnly', 'q', 'cols']},
};
const VIEW_DEFS = {...CHART_DEFS, ...TABLE_VIEWS};
const isChart = id => id in CHART_DEFS;
const DEFAULT_VIEWS = ['by-rocket', 'upcoming'];

// Kinds are plural for the picker's optgroup headers, but the pane's
// kind tag describes one view — the tag reads the singular form.
const KIND_TAGS = {Bars: 'Bar', Donuts: 'Donut', Trends: 'Trend',
                   Tables: 'Table'};

// Country options for the tables' shared picker — the same
// makeCountryFilter popover the charts use, so every table offers
// multi-select with Exclude and the charts' match semantics: a row's
// whole country string is the key, so compound codes ('FRA,RUS') are
// one option, not two.
//
// makeCountryFilter reads only a map's values, so countryStrings
// reduces each table's country strings to {string: string} pairs.
// ROCKET_TABLE_COUNTRIES covers every rocket in DATA — not just
// charted ones, like STATS.rocketCountries — so rockets that never
// flew still offer their country. launchTableCountries collects one
// launch table's provider countries; upcoming and past can differ.
const countryStrings = values => Object.fromEntries(
  [...new Set(values.filter(Boolean))].map(c => [c, c]));

const ROCKET_TABLE_COUNTRIES = countryStrings(
  Object.values(DATA.rockets)
    .filter(r => r.name)
    .map(r => DATA.agencies[r.manufacturer_id]?.country));

const launchTableCountries = defId => countryStrings(
  (defId === 'upcoming' ? DATA.upcoming : DATA.previous)
    .map(l => DATA.agencies[l.provider_id]?.country));

// The 'country' filter reuses the charts' picker on table panes.
// Chart defs resolve their own countryMap, but table rows filter via
// the pane's applyFilter (owned by 'q'), so a change re-filters the
// visible rows, then persists like any other filter edit.
const chartCountryFilter = FILTER_BUILDERS.country;
FILTER_BUILDERS.country = (pane, reload) => isChart(pane.defId)
  ? chartCountryFilter(pane, reload)
  : makeCountryFilter(pane.filters.country,
      () => { pane.applyFilter?.(); reload(); },
      pane.defId === 'rockets' ? ROCKET_TABLE_COUNTRIES
                               : launchTableCountries(pane.defId));

// The 'q' filter: search box plus live match count for table panes.
// The apply routine is stored on the pane so mountPane can re-run it
// after relocating a table or restoring a saved query — it reads the
// 'country' pick too, so both filters share one match count.
FILTER_BUILDERS.q = (pane, onChange) => {
  const wrap = document.createElement('div');
  wrap.className = 'pane-filter';

  const input = document.createElement('input');
  input.type = 'search';
  input.placeholder = 'Filter…';
  input.value = pane.filters.q || '';
  const count = document.createElement('span');
  count.className = 'pane-filter-count';

  pane.applyFilter = () => {
    pane.filters.q = input.value;
    const q = input.value.trim().toLowerCase();
    const sel = pane.filters.country;
    const rows = [...pane.body.querySelectorAll('tbody tr')];
    rows.forEach(tr => {
      // Chart semantics (applyCountryFilter): the row's whole country
      // string is the key — 'FRA,RUS' is one option, not two.
      const countryMatches = !sel.codes.size
        || sel.codes.has(tr.dataset.country || '') !== sel.negate;
      const textMatches = q === '' || tr.textContent.toLowerCase().includes(q);
      tr.hidden = !countryMatches || !textMatches;
    });
    count.textContent = (q || sel.codes.size > 0 || sel.negate)
      ? `${rows.filter(tr => !tr.hidden).length} matches` : '';
  };

  input.addEventListener('input', () => { pane.applyFilter(); onChange(); });
  wrap.append(input, count);
  return wrap;
};

// Year scopes for the past-launches table: the distinct launch years
// in its rows, newest first like the chart scopes.
const netYear = d => d.net?.slice(0, 4);
const netYears = list =>
  [...new Set(list.map(netYear).filter(Boolean))].sort();
const LAUNCH_SCOPES = {past: netYears(DATA.previous).reverse()};

// The 'launchYear' filter: the same drop-down as the chart year
// picker — all-time pick included — but scoped to the table's own
// launches. A stale scope — a year the table doesn't contain — resets
// to the newest; all time is always valid. Changing it rebuilds the
// rows like a table sort does, so the search filter re-runs over the
// new list.
FILTER_BUILDERS.launchYear = (pane, onChange) => {
  const scopes = LAUNCH_SCOPES[pane.defId];
  const year = pane.filters.year === ALL_TIME
      || scopes.includes(pane.filters.year)
    ? pane.filters.year : scopes[0];
  if (year !== pane.filters.year) {
    pane.filters.year = year;
    refreshTable(pane);
  }
  return makeScopeSelect(year, v => {
    pane.filters.year = v;
    refreshTable(pane);
    onChange();
  }, scopes, [[ALL_TIME, 'All time']]);
};

// The 'activeOnly' filter: an "Active only" checkbox on the rockets
// table — charts.js's makeToggle, but a change also rebuilds the table
// (re-running the search filter over the new rows) before persisting;
// a chart-style reload alone wouldn't.
FILTER_BUILDERS.activeOnly = (pane, onChange) =>
  makeToggle('Active only', 'activeOnly')(pane,
    () => { refreshTable(pane); onChange(); });

// Table filter state: the search text, the chart-style country pick
// ({codes, negate} — every table shares the 'c' hash token), the
// optional-column pick, plus the year scope for tables that offer one
// — seeded from a carried-over chart year (all time included) when the
// table has it, else the newest.
const freshTableFilters = (defId, year) => {
  const scopes = LAUNCH_SCOPES[defId];
  return {q: '', cols: new Set(),
    country: {codes: new Set(), negate: false},
    ...(scopes
      ? {year: year === ALL_TIME || scopes.includes(year)
          ? year : scopes[0]}
      : {})};
};

// The 'cols' filter: a checkbox popover over the table spec's `opt`
// and `hide` columns — filters.cols holds keys flipped away from their
// default, so an `opt` row is checked when its key is present and a
// `hide` row when it's absent. Toggling rebuilds the table (the CSV
// export follows the same visible set). Picks that aren't options for
// this table are pruned, like the entity pickers — a hash could name a
// column another table doesn't have.
FILTER_BUILDERS.cols = (pane, onChange) => {
  const opts = TABLE_SPECS[pane.defId].cols.filter(c => c.opt || c.hide);
  const sel = pane.filters.cols ??= new Set();
  // Toggle key -> 'opt'|'hide'; checked means visible, so a `hide` row
  // reads and writes its membership inverted.
  const kind = new Map(opts.map(c => [c.opt || c.hide, c.opt ? 'opt' : 'hide']));
  [...sel].forEach(v => { if (!kind.has(v)) sel.delete(v); });
  const pop = makeCheckPopover({
    title: 'Columns',
    options: opts.map(c => [c.opt || c.hide, c.head]),
    sel,
    isOn: v => (kind.get(v) === 'hide' ? !sel.has(v) : sel.has(v)),
    set: (v, on) => ((kind.get(v) === 'hide' ? !on : on)
      ? sel.add(v) : sel.delete(v)),
    summary: () => ({text: sel.size ? `Columns: ±${sel.size}` : 'Columns'}),
    active: () => sel.size > 0,
    onChange: () => { refreshTable(pane); onChange(); },
    reset: () => {
      if (!sel.size) return false;
      sel.clear();
      return true;
    },
  });
  // The 'select a row' hint rides with Columns — filters run 'q' before
  // 'cols' so the head reads search, count, columns, hint, and as one
  // control the pair spills into the ⋯ pop together.
  const wrap = document.createElement('div');
  wrap.className = 'pane-cols';
  const hint = document.createElement('span');
  hint.className = 'pane-hint';
  hint.textContent = 'Select a row for details';
  wrap.append(pop, hint);
  return wrap;
};

const workspaceEl = $('workspace');
const divider = document.createElement('div');
divider.className = 'divider';
divider.title = 'Drag to resize · double-click to reset';

// Narrow layout (stacked panes, fixed even split, no drag) is the same
// breakpoint the stylesheet's mobile block uses.
const mqNarrow = matchMedia('(max-width: 800px)');

let panes = [];
let focus = 'split';   // 'split' shows both panes; 0 or 1 maximizes one
let ratio = 0.5;       // pane A's share of the desktop split

// Donut stacking tracks the pane's real width: under ~600px the
// figure+table row can't fit, so 'narrow' flips it to a column. A
// ResizeObserver covers every cause — divider drag, maximize, window
// resize, mobile stacking — no matter how the width got narrow.
const paneSizer = new ResizeObserver(entries => entries.forEach(en => {
  en.target.classList.toggle('narrow', en.contentRect.width < 600);
  const pane = panes.find(p => p.el === en.target);
  if (pane) retestOverflow(pane);
}));

// The ⋯ popover is an overflow menu, not a mode: every reflow pulls
// the controls back inline, then spills them right-to-left until the
// head fits on one line — a lone picker stays inline as long as it
// fits, a crowded head keeps just what fits. The signal is head
// height: one line is about the picker's height, and either wrap mode
// — controls dropping to a second line or wrapping internally —
// roughly doubles it. Hidden controls never overflow (nothing to see).
// Re-runs on resize, view mount, and every saveState — a picker label
// change ('Rocket: a, b, c') can wrap the head after the fact. Skipped
// while the popover is open so a control can't vanish mid-click.
function retestOverflow(pane) {
  const pop = pane.overflowPop;
  const ctrls = pane.controlsEl;
  const head = pane.select.parentElement;
  if (!pop.hidden) return;
  // Everything back inline before measuring — controls keep their
  // order, and the action buttons re-seat tail-first (focus before
  // export inserts) so maximize stays the rightmost chip even when
  // only export overflowed.
  ctrls.append(...[...pop.children]
    .filter(el => el !== pane.exportBtn && el !== pane.focusBtn));
  if (pane.focusBtn.parentElement === pop) head.append(pane.focusBtn);
  if (pane.exportBtn.parentElement === pop) pane.focusBtn.before(pane.exportBtn);
  const wraps = () => head.offsetHeight > pane.select.offsetHeight * 1.4;
  // Spill right-to-left until the head fits one line: controls first,
  // then the icon buttons — maximize is the last thing to leave the
  // head. In the pop they render as labeled rows via attr(aria-label);
  // prepend keeps control order = head order.
  while (wraps()) {
    const el = [...ctrls.children].reverse().find(el => !el.hidden)
      || (pane.exportBtn.parentElement === head ? pane.exportBtn
         : pane.focusBtn.parentElement === head ? pane.focusBtn : null);
    if (!el) break;
    if (el === pane.focusBtn || el === pane.exportBtn) pop.append(el);
    else pop.prepend(el);
  }
  pane.filtersWrap.hidden = !pop.children.length;
}

// Rebuild a pane's view picker, one optgroup per view kind. Every view
// can repeat across panes — charts mount fresh and tables render fresh
// — so nothing is ever disabled.
function refreshPickers() {
  for (const p of panes) {
    const kinds = [...new Set(Object.values(VIEW_DEFS).map(d => d.kind))];
    p.select.innerHTML = kinds.map(kind =>
      `<optgroup label="${esc(kind)}">${Object.entries(VIEW_DEFS)
        .filter(([, d]) => d.kind === kind)
        .map(([id, d]) => `<option value="${id}">${esc(d.label)}</option>`)
        .join('')}</optgroup>`).join('');
    p.select.value = p.defId;
  }
}

function buildControls(pane, reload) {
  pane.controlsEl.replaceChildren(
    ...VIEW_DEFS[pane.defId].filters.map(f => {
      const ctrl = FILTER_BUILDERS[f](pane, reload);
      ctrl.dataset.filter = f;
      return ctrl;
    }));
}

// Re-read a chart pane's dataset from its current def + filters, then
// persist — every filter change is workspace state.
function reloadPane(pane) {
  pane.inst.setData(CHART_DEFS[pane.defId].data(pane.filters));
  pane.refreshPager();
  syncAxes();
  saveState();
}

// Force both chart panes onto the same y-axis when they chart the same
// unit, so bar heights compare honestly. The bound comes from each
// pane's full dataset, not just the visible page. It's a suggestedMax,
// not max: Chart.js still rounds the axis top up to a nice number (a
// hard max produced ugly ticks) while never dropping below it.
function syncAxes() {
  const charts = panes.filter(p => isChart(p.defId) && p.inst);
  // Both axis syncs exist to make side-by-side comparison honest — a
  // maximized pane stands alone, so neither applies outside the split.
  const sharing = focus === 'split';
  const units = charts.map(p => CHART_DEFS[p.defId].unit);
  const shared = sharing && charts.length === 2 && units[0]
    && units[0] === units[1];
  // Defs whose data rows aren't {label: count} (multi-series trends)
  // provide rowMax to say what one row contributes to the bound.
  const max = shared
    ? Math.max(0, ...charts.flatMap(p => {
        const def = CHART_DEFS[p.defId];
        const bound = def.rowMax ?? rowTotal;
        return Object.values(def.data(p.filters)).map(bound);
      }))
    : 0;
  // Two side-by-side trends also share an x-axis: both chart the
  // superset of their trimmed year domains, so a series whose entity
  // started launching later still lines up against the other's years.
  // The union is over each chart's own domain (ownLabels), not the
  // displayed labels — those may still carry padding from a previous
  // sync, which would keep the shared axis from re-shrinking. Any
  // other pairing restores each trend's own domain.
  const trends = charts.filter(p => CHART_DEFS[p.defId].kind === 'Trends');
  const sharedYears = sharing && trends.length === 2
    ? [...new Set(trends.flatMap(p =>
        p.inst.ownLabels ?? p.inst.chart.data.labels))].sort()
    : undefined;
  trends.forEach(p => p.inst.setXLabels?.(sharedYears));
  charts.forEach(p => {
    // Non-cartesian charts (the donuts) have no scales.y to sync.
    const y = p.inst.chart.options.scales?.y;
    if (y) y.suggestedMax = max || undefined;
    p.inst.chart.update();
  });
}

// (Re)build a pane for its current view. Chart views get a fresh
// .chart-pane (defs like the donut replace the pane's contents with
// their own layout, so a leftover canvas would linger) plus that def's
// filter controls; table views render a fresh .table-wrap from
// TABLE_SPECS and get the 'q' search box. Controls are built before
// chart data() runs so they can normalize filters first (the entity
// picker prunes stale picks).
function mountPane(pane) {
  const def = VIEW_DEFS[pane.defId];
  pane.inst?.chart?.destroy();
  pane.inst = null;
  pane.applyFilter = null;
  // buildControls replaces the controls row — stale overflowed elements
  // from the previous def must not linger in the popover.
  pane.overflowPop.replaceChildren();
  pane.overflowPop.hidden = true;
  pane.body.replaceChildren();
  pane.pagerEl.hidden = true;
  pane.kindTag.textContent = KIND_TAGS[def.kind] ?? def.kind;

  if (isChart(pane.defId)) {
    const chartEl = document.createElement('div');
    chartEl.className = 'chart-pane';
    chartEl.innerHTML = '<canvas></canvas>';
    pane.body.append(chartEl);
    pane.inst = def.mount(chartEl);
    buildControls(pane, () => reloadPane(pane));
    pane.inst.setData(def.data(pane.filters));
    pane.refreshPager();
  } else {
    // The table reads pane.filters.sort/dir itself, so a restored
    // rockets sort lands in one render.
    pane.body.append(renderTable(pane));
    buildControls(pane, saveState);
    pane.applyFilter?.();
  }
  const expLabel = isChart(pane.defId)
    ? 'Download chart as PNG' : 'Download table as CSV';
  pane.exportBtn.title = expLabel;
  pane.exportBtn.setAttribute('aria-label', expLabel);
  syncAxes();
  // The new def's controls may be wider or narrower than the last —
  // remeasure what the head can fit inline.
  retestOverflow(pane);
}

// Pane skeleton: head row (kind tag, view picker, per-view controls —
// spilling right-to-left into a ⋯ overflow popover when they don't
// fit — export,
// maximize) over a body holding the view, plus a pager shown only by
// multi-page charts.
function makePane() {
  const el = document.createElement('div');
  el.className = 'pane';
  el.innerHTML = `
    <div class="pane-head">
      <span class="pane-kind"></span>
      <select class="chart-pick" aria-label="View"></select>
      <div class="pane-controls"></div>
      <div class="pick-filter pane-filters" hidden>
        <button class="chart-pick" type="button" aria-label="More controls" title="More controls">⋯</button>
        <div class="pick-pop overflow-pop" hidden></div>
      </div>
      <button class="pane-export" type="button" aria-label="Download" title="Download">↓</button>
      <button class="pane-focus" type="button" aria-label="Maximize" title="Maximize">⛶</button>
    </div>
    <div class="pane-body"></div>
    <div class="seg pager" hidden>
      <button class="seg-btn" type="button" aria-label="Previous page">‹</button>
      <select class="pager-select" aria-label="Page"></select>
      <span class="pager-total"></span>
      <button class="seg-btn" type="button" aria-label="Next page">›</button>
    </div>`;
  const pagerEl = el.querySelector('.pager');
  const pane = {
    el,
    kindTag: el.querySelector('.pane-kind'),
    select: el.querySelector('.chart-pick'),
    controlsEl: el.querySelector('.pane-controls'),
    filtersWrap: el.querySelector('.pane-filters'),
    filtersBtn: el.querySelector('.pane-filters .chart-pick'),
    overflowPop: el.querySelector('.overflow-pop'),
    exportBtn: el.querySelector('.pane-export'),
    focusBtn: el.querySelector('.pane-focus'),
    body: el.querySelector('.pane-body'),
    pagerEl,
    defId: null,
    filters: null,
    inst: null,
    applyFilter: null,
  };
  // attachPager assumes a mounted chart; table panes keep it hidden.
  const refresh = attachPager({
    wrap: pagerEl,
    prev: pagerEl.querySelectorAll('.seg-btn')[0],
    next: pagerEl.querySelectorAll('.seg-btn')[1],
    select: pagerEl.querySelector('.pager-select'),
    total: pagerEl.querySelector('.pager-total'),
  }, () => pane.inst);
  pane.refreshPager = () =>
    pane.inst ? refresh() : (pagerEl.hidden = true);

  pane.select.addEventListener('change', () => {
    pane.defId = pane.select.value;
    trackEvent('view-select', {view: pane.defId});
    // Keep the year scope when swapping between charts — comparing the
    // same year across views is the common case. Table panes get a
    // fresh {q} filter shape instead.
    const keepYear = pane.filters && 'year' in pane.filters
      ? pane.filters.year : DEFAULT_SCOPE;
    pane.filters = isChart(pane.defId) ? freshFilters(keepYear)
      : freshTableFilters(pane.defId, keepYear);
    mountPane(pane);
    refreshPickers();
    saveState();
  });
  // The ⋯ button toggles the overflow popover; outside clicks close it
  // for free via charts.js's pick-pop handler (the button's wrapper is
  // the pop's parent). Nested pick-pops live inside the panel.
  pane.filtersBtn.addEventListener('click', () => {
    const pop = pane.overflowPop;
    pop.hidden = !pop.hidden;
    // Cap the panel at the space actually left below the button — on
    // stacked layouts a lower pane's head sits mid-viewport, and a
    // fixed vh-based cap would let the pop run off the bottom edge
    // with no way to scroll to the last rows (like Maximize).
    if (!pop.hidden)
      pop.style.maxHeight = Math.max(120, Math.min(480,
        Math.floor(window.innerHeight
          - pane.filtersBtn.getBoundingClientRect().bottom) - 8)) + 'px';
  });
  pane.exportBtn.addEventListener('click', () =>
    isChart(pane.defId) ? exportPng(pane) : exportCsv(pane));
  pane.focusBtn.addEventListener('click', () => {
    const i = panes.indexOf(pane);
    setFocus(focus === i ? 'split' : i);
    saveState();
  });
  paneSizer.observe(el);
  return pane;
}

// Split/focused display modes. 'split' shows both panes with the
// divider; 0 or 1 maximizes that pane — the same button, now showing
// the split-panes icon, restores the split.
function setFocus(f) {
  focus = f;
  panes.forEach((p, i) => {
    const focused = f === i;
    p.el.hidden = f !== 'split' && !focused;
    p.focusBtn.textContent = focused ? '◫' : '⛶';
    const label = focused ? 'Back to split view' : 'Maximize';
    p.focusBtn.title = label;
    p.focusBtn.setAttribute('aria-label', label);
  });
  divider.hidden = f !== 'split';
  workspaceEl.classList.toggle('focused', f !== 'split');
  applyRatio();
  // A pane revealed or resized by the mode change needs its chart to
  // reflow — mounted-while-hidden charts stay at 0×0 otherwise.
  panes.forEach(p => { if (!p.el.hidden) p.inst?.chart.resize(); });
  // The axis syncs only apply in split mode — toggling focus has to
  // re-evaluate them, not leave a stale shared bound on a lone pane.
  syncAxes();
}

// Export

// Download a chart pane as a PNG. Chart.js draws on a transparent
// canvas, so the frame is composited over the pane's surface color —
// otherwise the image reads badly on light backgrounds.
function exportPng(pane) {
  const src = pane.inst.chart.canvas;
  const out = document.createElement('canvas');
  out.width = src.width;
  out.height = src.height;
  const ctx = out.getContext('2d');
  const bg = getComputedStyle(pane.el).backgroundColor;
  ctx.fillStyle = bg === 'rgba(0, 0, 0, 0)'
    ? getComputedStyle(document.body).backgroundColor : bg;
  ctx.fillRect(0, 0, out.width, out.height);
  ctx.drawImage(src, 0, 0);
  const a = document.createElement('a');
  a.download = `${pane.defId}.png`;
  a.href = out.toDataURL('image/png');
  a.click();
}

// Table export mirrors the PNG button: tableCsv in tables.js builds the
// CSV from the same column spec and row order the table shows, so the
// export can never drift from the rendered columns.
function exportCsv(pane) {
  const url = URL.createObjectURL(
    new Blob([tableCsv(pane)], {type: 'text/csv'}));
  const a = document.createElement('a');
  a.download = `${pane.defId}.csv`;
  a.href = url;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url));
}

// Persistence: the whole workspace state — view + filters per pane,
// divider ratio, focus mode — as one compact hash string:
//   #<viewA>[;<tok>;<tok>]|<viewB>[;<tok>...][@<paneA-%>][^<focused>]
// e.g. #by-rocket;y2025;so|upcoming;qfalcon@60^1
// Only non-default values are written, so the default layout hashes to
// just #by-rocket|upcoming. Multi-value filters are comma lists of
// percent-encoded names, which keeps ; | @ ^ and , safe as separators.
// Token keys — y: year scope (charts and the past-launches table;
// 'yall' is the all-time pick they share);
// c: country codes (! = exclude; charts and every table);
// cc: legacy table country pick — parses into 'c' on load;
// e: entity picks; r: rocket picks;
// so/cm/vs/oc: successes-only/cumulative/variant/orbit-capable toggles;
// ps: bar-chart rows per page; q: table search; k: optional columns;
// t: rockets sort as <key>.<dir>; ao: active-only toggle (rocket bar
// chart and rockets table). The
// same string is kept in
// localStorage so the layout survives between visits; the hash wins
// on load.
const STORAGE_KEY = 'ra-workspace';

const encList = set => [...set].map(encodeURIComponent).join(',');
const decList = s =>
  s.split(',').filter(Boolean).map(v => decodeURIComponent(v));

// The serialized filter tokens for one pane — shared by the hash
// serializer and the overflow button's active-filter accent.
const paneTokens = p => {
  const f = p.filters, t = [];
  if (isChart(p.defId)) {
    const c = f.country ?? {codes: new Set(), negate: false};
    if (f.year && f.year !== DEFAULT_SCOPE) t.push('y' + f.year);
    if (c.codes.size || c.negate)
      t.push('c' + (c.negate ? '!' : '') + encList([...c.codes].sort()));
    if (f.successOnly) t.push('so');
    if (f.cumulative) t.push('cm');
    if (f.variantStack) t.push('vs');
    if (f.orbitCapable) t.push('oc');
    if (f.activeOnly) t.push('ao');
    if (f.entities?.size) t.push('e' + encList(f.entities));
    if (f.rockets?.size) t.push('r' + encList(f.rockets));
    if (f.pageSize && f.pageSize !== PAGE_SIZE) t.push('ps' + f.pageSize);
  } else {
    // Every table shares the charts' 'c' token — sorted codes, '!'
    // prefix for Exclude.
    const c = f.country;
    if (c && (c.codes.size || c.negate))
      t.push('c' + (c.negate ? '!' : '') + encList([...c.codes].sort()));
    if (f.q) t.push('q' + encodeURIComponent(f.q));
    // The past table carries a year scope too — a non-default pick
    // (default: newest year) serializes like the chart year.
    const scopes = LAUNCH_SCOPES[p.defId];
    if (scopes && f.year !== scopes[0]) t.push('y' + f.year);
    // The rockets table's sort is per-pane filter state — tables.js
    // writes {sort, dir} into it on each header click.
    if (p.defId === 'rockets' && f.sort)
      t.push('t' + f.sort + '.' + (f.dir || 'desc'));
    if (p.defId === 'rockets' && f.activeOnly) t.push('ao');
    if (f.cols?.size) t.push('k' + encList([...f.cols].sort()));
  }
  return t;
};

// The ⋯ button accents when the pane has user-set filters.
function updateFiltersBtn(pane) {
  const n = paneTokens(pane).length;
  pane.filtersBtn.title = n ? `More controls — ${n} set` : 'More controls';
  pane.filtersWrap.classList.toggle('has-sel', n > 0);
}

function serialize() {
  const spec = p => {
    const t = paneTokens(p);
    return p.defId + (t.length ? ';' + t.join(';') : '');
  };
  let s = panes.map(spec).join('|');
  if (Math.round(ratio * 100) !== 50)
    s += '@' + Math.round(ratio * 100);
  if (focus !== 'split') s += '^' + focus;
  return s;
}

// Parse a serialized layout, tolerating bad input: unknown views fall
// back to the defaults and unrecognized tokens are ignored so a hash
// from a newer build degrades gracefully.
function parseState(str) {
  const m = /^([^@^]+?)(?:@(\d+))?(?:\^([01]))?$/.exec(str || '');
  if (!m) return null;
  const specs = m[1].split('|');
  if (specs.length !== 2) return null;
  const views = specs.map((spec, i) => {
    const [id, ...toks] = spec.split(';');
    if (!VIEW_DEFS[id]) return {v: DEFAULT_VIEWS[i], f: {}};
    const f = {};
    for (const t of toks) {
      if (t === 'so') f.successOnly = true;
      else if (t === 'cm') f.cumulative = true;
      else if (t === 'vs') f.variantStack = true;
      else if (t === 'oc') f.orbitCapable = true;
      else if (t === 'ao') f.activeOnly = true;
      else if (/^y(?:\d{4}|all)$/.test(t)) f.year = t.slice(1);
      else if (/^cc/.test(t)) {
        // The pre-picker single-country token — migrate the pick into
        // the shared {codes, negate} shape so it survives the swap.
        const code = decodeURIComponent(t.slice(2));
        (f.country ??= {codes: new Set(), negate: false})
          .codes.add(code);
      }
      else if (/^c/.test(t)) {
        const neg = t[1] === '!';
        f.country = {codes: new Set(decList(t.slice(neg ? 2 : 1))),
                     negate: neg};
      }
      else if (t[0] === 'e') f.entities = new Set(decList(t.slice(1)));
      else if (t[0] === 'r') f.rockets = new Set(decList(t.slice(1)));
      // Sizes outside the offered list are ignored like any other
      // stale token.
      else if (/^ps\d+$/.test(t) && PAGE_SIZES.includes(+t.slice(2)))
        f.pageSize = +t.slice(2);
      else if (t[0] === 'q') f.q = decodeURIComponent(t.slice(1));
      else if (t[0] === 'k') f.cols = new Set(decList(t.slice(1)));
      else if (/^t\w+\.(asc|desc)$/.test(t)) {
        const [k, d] = t.slice(1).split('.');
        f.sort = k;
        f.dir = d;
      }
    }
    return {v: id, f};
  });
  return {
    ratio: Math.min(0.7, Math.max(0.3, (m[2] ? +m[2] : 50) / 100)),
    focus: m[3] ? +m[3] : 'split',
    views,
  };
}

function saveState() {
  const s = serialize();
  // A filter change can change control widths (picker summaries), so
  // the head's fit gets remeasured and the badge count updated.
  panes.forEach(updateFiltersBtn);
  panes.forEach(retestOverflow);
  try { localStorage.setItem(STORAGE_KEY, s); } catch {}
  // #/one-pagers is a page route, not a two-pane layout. Replacing the
  // hash here would bounce the watchlist straight back to the charts.
  // The workspace string still lands in localStorage so Dashboard can
  // return to it. replaceState can throw in sandboxed contexts.
  if (onePagerRoute()) return;
  try { history.replaceState(null, '', '#' + s); } catch {}
}

// URL hash first, then localStorage — either may hold a stale or
// foreign hash, so both go through the tolerant parser.
function loadState() {
  if (location.hash.length > 1) {
    const s = parseState(location.hash.slice(1));
    if (s) return s;
  }
  let stored = '';
  try { stored = localStorage.getItem(STORAGE_KEY) || ''; } catch {}
  return parseState(stored);
}

function defaultState() {
  return {ratio: 0.5, focus: 'split', views: [
    {v: DEFAULT_VIEWS[0], f: {}},
    {v: DEFAULT_VIEWS[1], f: {}},
  ]};
}

function applyState(s) {
  ratio = s.ratio;
  panes.forEach((p, i) => {
    p.defId = s.views[i].v;
    p.filters = isChart(p.defId)
      ? Object.assign(freshFilters(DEFAULT_SCOPE), s.views[i].f)
      : Object.assign(freshTableFilters(p.defId, DEFAULT_SCOPE), s.views[i].f);
    mountPane(p);
  });
  refreshPickers();
  applyRatio();
  setFocus(s.focus);
  saveState();
}

// Divider drag (desktop only — narrow stacked panes are a fixed even
// split). Panes size by flex-grow ratio off a zero basis, so `ratio`
// is pane A's share of the space beside the divider.
function applyRatio() {
  if (mqNarrow.matches) {
    panes.forEach(p => p.el.style.flex = '');
    return;
  }
  panes.forEach((p, i) => {
    // Grow factors under 1 only claim that fraction of the free space —
    // a maximized pane must get grow 1 or it fills just `ratio` of the
    // workspace while its sibling hides.
    p.el.style.flex = focus === 'split'
      ? `${i === 0 ? ratio : 1 - ratio} 1 0`
      : i === focus ? '1 1 0' : '0 1 0';
  });
}

divider.addEventListener('pointerdown', e => {
  if (mqNarrow.matches) return;
  e.preventDefault();
  divider.setPointerCapture(e.pointerId);
  const rect = workspaceEl.getBoundingClientRect();
  const move = ev => {
    ratio = Math.min(0.7, Math.max(0.3, (ev.clientX - rect.left) / rect.width));
    applyRatio();
  };
  const up = () => {
    divider.removeEventListener('pointermove', move);
    divider.removeEventListener('pointerup', up);
    divider.removeEventListener('pointercancel', up);
    saveState();
  };
  divider.addEventListener('pointermove', move);
  divider.addEventListener('pointerup', up);
  divider.addEventListener('pointercancel', up);
});

divider.addEventListener('dblclick', () => {
  if (mqNarrow.matches) return;
  ratio = 0.5;
  applyRatio();
  saveState();
});

// Leaving/entering the narrow breakpoint re-applies sizing — inline
// flex styles set while wide are cleared when the stacked layout is
// fixed at 50/50.
mqNarrow.addEventListener('change', applyRatio);

// A pasted or hand-edited hash re-applies the workspace it describes.
// A watchlist hash does not parse as two panes. Falling through to the
// stored layout would let applyState write the charts hash back over it.
addEventListener('hashchange', () => {
  if (onePagerRoute()) {
    syncOnePager();
    return;
  }
  syncOnePager();
  const s = loadState();
  if (s) applyState(s);
});

// The header's info button toggles its popover — the outside-click
// close comes free from charts.js's pick-pop handler.
$('hdr-info-btn').addEventListener('click', () => {
  $('hdr-pop').hidden = !$('hdr-pop').hidden;
});

// The offline-bundle download is a plain anchor, so a click listener is
// the only hook its event needs. The link doesn't exist in the offline
// build — $('dl-offline') is null there.
$('dl-offline')?.addEventListener('click', () => trackEvent('offline-download'));

$('reset-layout').addEventListener('click', () => {
  try { localStorage.removeItem(STORAGE_KEY); } catch {}
  applyState(defaultState());
  // applyState's saveState writes the default layout to the hash —
  // strip it after so a reset leaves a clean URL.
  try {
    history.replaceState(null, '', location.pathname + location.search);
  } catch {}
  // replaceState does not fire hashchange, so a reset from a one-pager
  // has to show the panes itself.
  syncOnePager();
});

// Boot: hash > remembered layout > default (rocket bars | upcoming).
// A one-pager hash fails parseState and falls through to the stored
// layout, which is applied underneath; syncOnePager then covers it
// without letting saveState rewrite the route.
panes = [makePane(), makePane()];
workspaceEl.append(panes[0].el, divider, panes[1].el);
applyState(loadState() || defaultState());
syncOnePager();
