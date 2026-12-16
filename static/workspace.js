// Workspace shell: two panes, each holding any view — a chart from
// CHART_DEFS or a table rendered by tables.js. Owns the pane skeleton
// (view picker, per-view controls, pager, export, maximize), the
// draggable divider, the split/focused display modes, CSV export, and
// URL-hash + localStorage persistence. A classic script sharing the
// earlier files' top-level bindings ($, esc, DATA, STATS,
// FILTER_BUILDERS, attachPager, freshFilters, rowTotal, renderTable,
// tableCsv); load order is JS_FILES in pipeline/config.py.

// Table views and their filter controls live in tables.js, next to the
// column specs. The picker merges them with the charts.
const VIEW_DEFS = {...CHART_DEFS, ...TABLE_VIEWS};
const isChart = id => id in CHART_DEFS;

// Kinds are plural for the picker's optgroup headers, but the pane's
// kind tag describes one view — the tag reads the singular form.
const KIND_TAGS = {Bars: 'Bar', Donuts: 'Donut', Trends: 'Trend',
                   Tables: 'Table'};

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
// The same string is kept in localStorage (STORAGE_KEY, app.js) so the
// layout survives between visits; the hash wins on load.
//
// Writers are listed in the order saved URLs already use, so a reload
// doesn't rewrite a hash just because a filter was added to the table.
// Readers run exact flags before prefixes: `cm` must not be parsed as a
// country code. `cc` is read-only — the pre-picker single-country token
// migrates into the shared {codes, negate} pick.
const encList = set => [...set].map(encodeURIComponent).join(',');
const decList = s =>
  s.split(',').filter(Boolean).map(v => decodeURIComponent(v));

const countryToken = c => {
  if (!c || (!c.codes.size && !c.negate)) return null;
  return 'c' + (c.negate ? '!' : '') + encList([...c.codes].sort());
};
const flagToken = (key, token) => p => p.filters[key] ? token : null;

const CHART_TOKEN_WRITES = [
  p => (p.filters.year && p.filters.year !== DEFAULT_SCOPE) ? 'y' + p.filters.year : null,
  p => countryToken(p.filters.country ?? {codes: new Set(), negate: false}),
  flagToken('successOnly', 'so'),
  flagToken('cumulative', 'cm'),
  flagToken('variantStack', 'vs'),
  flagToken('orbitCapable', 'oc'),
  flagToken('activeOnly', 'ao'),
  p => p.filters.entities?.size ? 'e' + encList(p.filters.entities) : null,
  p => p.filters.rockets?.size ? 'r' + encList(p.filters.rockets) : null,
  p => (p.filters.pageSize && p.filters.pageSize !== PAGE_SIZE) ? 'ps' + p.filters.pageSize : null,
];
const TABLE_TOKEN_WRITES = [
  p => countryToken(p.filters.country),
  p => p.filters.q ? 'q' + encodeURIComponent(p.filters.q) : null,
  // Past-launches year. Default is the newest year in that table, not
  // the chart default, so a chart and a table can both omit `y` and
  // still mean different years.
  p => {
    const scopes = LAUNCH_SCOPES[p.defId];
    return scopes && p.filters.year !== scopes[0] ? 'y' + p.filters.year : null;
  },
  // tables.js writes {sort, dir} on each rockets header click.
  p => (p.defId === 'rockets' && p.filters.sort)
    ? 't' + p.filters.sort + '.' + (p.filters.dir || 'desc') : null,
  p => (p.defId === 'rockets' && p.filters.activeOnly) ? 'ao' : null,
  p => p.filters.cols?.size ? 'k' + encList([...p.filters.cols].sort()) : null,
];

const paneTokens = p =>
  (isChart(p.defId) ? CHART_TOKEN_WRITES : TABLE_TOKEN_WRITES)
    .map(write => write(p)).filter(Boolean);

// First match wins. Exact flags precede the `c` prefix so `cm` stays
// the cumulative toggle. A size outside PAGE_SIZES is ignored like any
// other stale token.
const FILTER_TOKEN_READS = [
  {test: t => t === 'so', apply: f => { f.successOnly = true; }},
  {test: t => t === 'cm', apply: f => { f.cumulative = true; }},
  {test: t => t === 'vs', apply: f => { f.variantStack = true; }},
  {test: t => t === 'oc', apply: f => { f.orbitCapable = true; }},
  {test: t => t === 'ao', apply: f => { f.activeOnly = true; }},
  {test: t => /^y(?:\d{4}|all)$/.test(t), apply: (f, t) => { f.year = t.slice(1); }},
  {test: t => t.startsWith('cc'), apply: (f, t) => {
    const code = decodeURIComponent(t.slice(2));
    (f.country ??= {codes: new Set(), negate: false}).codes.add(code);
  }},
  {test: t => t.startsWith('c'), apply: (f, t) => {
    const neg = t[1] === '!';
    f.country = {codes: new Set(decList(t.slice(neg ? 2 : 1))), negate: neg};
  }},
  {test: t => t[0] === 'e', apply: (f, t) => { f.entities = new Set(decList(t.slice(1))); }},
  {test: t => t[0] === 'r', apply: (f, t) => { f.rockets = new Set(decList(t.slice(1))); }},
  {test: t => /^ps\d+$/.test(t) && PAGE_SIZES.includes(+t.slice(2)),
   apply: (f, t) => { f.pageSize = +t.slice(2); }},
  {test: t => t[0] === 'q', apply: (f, t) => { f.q = decodeURIComponent(t.slice(1)); }},
  {test: t => t[0] === 'k', apply: (f, t) => { f.cols = new Set(decList(t.slice(1))); }},
  {test: t => /^t\w+\.(asc|desc)$/.test(t), apply: (f, t) => {
    const [k, d] = t.slice(1).split('.');
    f.sort = k;
    f.dir = d;
  }},
];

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
      const spec = FILTER_TOKEN_READS.find(s => s.test(t));
      if (spec) spec.apply(f, t);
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
