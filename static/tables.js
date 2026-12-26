// Table views: one column spec per table, shared by the rendered pane
// table and its CSV export so the two can't drift, plus the per-pane
// rocket sort wiring and the table filter controls. A classic script
// sharing DATA/esc/fmtLocal/num from app.js; load order is JS_FILES in
// pipeline/config.py. The filter registration at the bottom needs
// FILTER_BUILDERS from charts.js, which loads first. tables.test.js
// loads this file without the chart scripts and only reads the specs.
//
// A column spec is {head, headHtml?, sort?, net?, opt?, text(rec),
// html?(rec)}: `text` is the cell's plain value — it feeds the CSV
// directly and is HTML-escaped for the <td>; `html` overrides the cell
// markup when the value needs markup (the two-line date, the status
// badge); `sort` names the key a header click orders by (rockets
// only) — the record field by default, or `sortVal(rec)` when the
// cell shows a derived value; `sortAsc` opens a text column A→Z on
// the first click (everything else opens largest/newest first);
// `headHtml` overrides the header text when it needs markup; `net`
// marks the date column so it keeps the data-net
// attribute the stylesheet's nowrap rule hooks. `opt`/`hide` mark
// toggleable columns: `opt` starts hidden, `hide` starts shown — and
// filters.cols holds the keys flipped away from that default.

const launchCols = withStatus => [
  {head: 'Date', net: true,
   text: d => fmtLocal(d.net) || '',
   // Local date over local time on two lines; falls back to the raw
   // net string when it can't be parsed.
   html: d => {
     const t = new Date(d.net);
     return isNaN(t) ? esc(d.net || '')
       : esc(DATE_FMT.format(t)) + '<br>' + esc(TIME_FMT.format(t));
   }},
  {head: 'Mission', text: d => d.name || ''},
  {hide: 'provider', head: 'Provider',
   text: d => DATA.agencies[d.provider_id]?.name ?? '—'},
  {hide: 'pad', head: 'Pad',
   text: d => DATA.pads[d.pad_id]?.name ?? '—'},
  ...(withStatus ? [{
    head: 'Status',
    text: d => DATA.statuses[d.status_id]?.name || 'Unknown',
    html: d => {
      const s = DATA.statuses[d.status_id];
      const cls = (s?.abbrev || 'tbd').toLowerCase().replaceAll(' ', '-');
      return `<span class="status status-${esc(cls)}">${esc(s?.name || 'Unknown')}</span>`;
    },
  }] : []),
  {opt: 'orbit', head: 'Orbit', text: d => d.orbit || '—'},
  {opt: 'program', head: 'Program',
   text: d => (d.program_ids || [])
     .map(id => DATA.programs[id]?.name).filter(Boolean).join(' · ') || '—'},
];

const rocketCols = [
  {head: 'Name', sort: 'name', sortAsc: true, text: r => r.name || '—'},
  // The manufacturer is a row in the merged agencies table — the sort
  // key can't be the record's manufacturer_id (ids don't order), so
  // sortVal resolves the agency name the cell shows.
  {hide: 'provider', head: 'Provider', sort: 'provider', sortAsc: true,
   sortVal: r => DATA.agencies[r.manufacturer_id]?.name,
   text: r => DATA.agencies[r.manufacturer_id]?.name || '—'},
  {hide: 'leo', head: 'LEO capacity', sort: 'leo_capacity',
   text: r => r.leo_capacity != null ? num(r.leo_capacity, 'kg') : '—'},
  {hide: 'launches', head: 'Successful / attempted',
   headHtml: 'Successful /<br>attempted', sort: 'launches',
   text: r => r.launches != null ? `${r.successful || 0} / ${r.launches}` : '—'},
  {opt: 'status', head: 'Status',
   text: r => r.active == null ? '—' : (r.active ? 'Active' : 'Retired')},
  {opt: 'thrust', head: 'Thrust', sort: 'thrust',
   text: r => r.thrust != null ? num(r.thrust, 'kN') : '—'},
  {opt: 'maiden', head: 'Maiden flight', sort: 'maiden_flight',
   sortAsc: true, text: r => r.maiden_flight || '—'},
  {opt: 'streak', head: 'Success streak', headHtml: 'Success<br>streak',
   sort: 'streak', text: r => r.streak != null ? String(r.streak) : '—'},
];

// The columns a pane actually renders. filters.cols holds toggle keys
// flipped away from their default: an `opt` column shows when its key
// is present, a `hide` column when it's absent (a missing set means no
// flips, i.e. the default layout).
const visCols = (spec, pane) => spec.cols.filter(c => {
  if (c.opt) return pane.filters.cols?.has(c.opt);
  if (c.hide) return !pane.filters.cols?.has(c.hide);
  return true;
});

// Default rocket order: launch count, then LEO capacity, then name
// (byName from stats.js — code point, so it's locale-independent).
const defaultRocketRows = () =>
  Object.entries(DATA.rockets)
    .sort(([, a], [, b]) => (b.launches || 0) - (a.launches || 0)
      || (b.leo_capacity || 0) - (a.leo_capacity || 0)
      || byName(a.name || '', b.name || ''))
    .map(([id, rec]) => ({rec, set: 'rockets', key: id}));

// Sort accessors: `sort` is a record key unless the column carries
// sortVal for a derived display value. The key stays a plain string
// either way so it serializes into the workspace hash.
const sortGetter = key => {
  const col = rocketCols.find(c => c.sort === key);
  return col?.sortVal ?? (r => r[key]);
};

// Re-sort from the default order so a stored sort replays
// deterministically; unknowns stay at the bottom in either direction.
function rocketRows(pane) {
  // The 'Active only' toggle keeps just rockets known to be active —
  // stats.js's isActiveRocket is the shared test (a null active flag
  // can't confirm it).
  const rows = defaultRocketRows()
    .filter(r => !pane.filters.activeOnly || isActiveRocket(r.rec));
  const key = pane.filters.sort;
  if (!key) return rows;
  const get = sortGetter(key);
  const mul = (pane.filters.dir || 'desc') === 'desc' ? 1 : -1;
  return rows.sort((a, b) => {
    const va = get(a.rec), vb = get(b.rec);
    if (va == null) return vb == null ? 0 : 1;
    if (vb == null) return -1;
    // Numeric keys compare by value; string keys (maiden_flight's ISO
    // date) fall back to locale order.
    const cmp = typeof va === 'number' && typeof vb === 'number'
      ? vb - va : String(vb).localeCompare(String(va));
    return mul * cmp;
  });
}

// Rows for the past-launches table, scoped to the pane's year pick —
// the all-time scope (chart-defs.js's ALL_TIME) keeps the whole
// fetched window. Keys stay indices into the source list: the
// row-click modal looks launches up by original index, so filter
// after indexing.
const scopedLaunches = (list, set, year) =>
  list.map((d, i) => ({rec: d, set, key: i}))
      .filter(r => year === ALL_TIME || r.rec.net?.startsWith(year));

// The oldest year in the fetched window is partial when the page cap
// truncated the fetch (meta.truncated — the same year stats.js drops
// from the charts). The table keeps its real launches but flags the
// year in the note; the previous list is newest-first, so its last
// launch sits in the partial year.
const PARTIAL_YEAR = DATA.meta.truncated
  ? DATA.previous.at(-1)?.net?.slice(0, 4) : null;

// The dataset's first launch — the previous list is newest-first, so
// it sits at the tail. The rockets note cites its date so "observed"
// reads as a concrete window rather than an open-ended claim. Formatted
// once: date-only, since a note doesn't need the time.
const FIRST_LAUNCH_DATE = (() => {
  const net = DATA.previous.at(-1)?.net;
  return net ? DATE_FMT.format(new Date(net)) : null;
})();

// Each spec produces {rec, set, key} rows: set/key become the
// data-set/data-idx (launches) or data-id (rockets) attributes the
// row-click modal lookup in app.js keys off.
const TABLE_SPECS = {
  upcoming: {
    cols: launchCols(false),
    rows: () => DATA.upcoming.map((d, i) => ({rec: d, set: 'upcoming', key: i})),
    note: (pane, n) => `Showing the next ${n} launches`,
  },
  past: {
    cols: launchCols(true),
    rows: pane => scopedLaunches(DATA.previous, 'past', pane.filters.year),
    note: (pane, n) => pane.filters.year === ALL_TIME
      ? `Showing all ${n} launches` +
        (PARTIAL_YEAR ? " (oldest year partial — older launches weren't fetched)" : '')
      : `Showing ${n} launches in ${pane.filters.year}` +
        (pane.filters.year === PARTIAL_YEAR
          ? " (partial — older launches weren't fetched)" : ''),
  },
  rockets: {
    cols: rocketCols,
    rows: rocketRows,
    note: (pane, n) => `Showing ${n} ${pane.filters.activeOnly ? 'active ' : ''}` +
      `rockets observed in launches` +
      (FIRST_LAUNCH_DATE ? ` since ${FIRST_LAUNCH_DATE}` : ''),
  },
};

// Build a table view's .table-wrap for a pane: thead from the column
// spec, one tr per row. The rockets sort indicators and header clicks
// read/write that pane's own filter state, so the same table can show
// different sorts in the two panes.
function renderTable(pane) {
  const spec = TABLE_SPECS[pane.defId];
  const sortKey = pane.filters.sort || 'launches';
  const sortDir = pane.filters.dir || 'desc';
  const rows = spec.rows(pane);
  const cols = visCols(spec, pane);
  const wrap = document.createElement('div');
  wrap.className = 'table-wrap';
  wrap.innerHTML = `<table><thead><tr>${cols.map(c => {
      const sortable = c.sort ? ` class="sortable" data-sort="${c.sort}"` : '';
      const dir = c.sort && c.sort === sortKey ? ` data-dir="${sortDir}"` : '';
      return `<th${sortable}${dir}>${c.headHtml || esc(c.head)}</th>`;
    }).join('')}</tr></thead><tbody>${rows.map(r => {
      // Provider country for launches, manufacturer country for rockets
      // (comma-separated if multi-country).
      const country = r.set === 'rockets'
        ? DATA.agencies[r.rec.manufacturer_id]?.country || ''
        : DATA.agencies[r.rec.provider_id]?.country || '';
      const attrs = r.set === 'rockets'
        ? `data-set="rockets" data-id="${esc(String(r.key))}" data-country="${esc(country)}" tabindex="0"`
        : `data-set="${r.set}" data-idx="${r.key}" data-country="${esc(country)}" tabindex="0"`;
      return `<tr ${attrs}>${cols.map(c =>
        `<td${c.net ? ` data-net="${esc(r.rec.net || '')}"` : ''}>${c.html ? c.html(r.rec) : esc(c.text(r.rec))}</td>`
      ).join('')}</tr>`;
    }).join('')}</tbody></table><p class="table-note">${esc(spec.note(pane, rows.length))}</p>`;
  if (pane.defId === 'rockets')
    wrap.querySelectorAll('th.sortable').forEach(th =>
      th.addEventListener('click', () => sortPaneTable(pane, th.dataset.sort)));
  return wrap;
}

// Replace a table pane's rendered table with a fresh one, then re-run
// the search filter — shared by the sort header clicks and the year
// scope control, which both rebuild the rows.
function refreshTable(pane) {
  pane.body.querySelector('.table-wrap').replaceWith(renderTable(pane));
  pane.applyFilter?.();
}

// Header click on a sortable rockets column: a new column takes its
// natural first direction — text columns A→Z (sortAsc), numbers and
// dates largest/newest first — and re-clicking flips. The choice is
// per-pane filter state ({sort, dir}) so it serializes into the
// workspace hash and replays on restore; the 'q' filter re-applies
// over the rebuilt rows.
function sortPaneTable(pane, key) {
  const curKey = pane.filters.sort || 'launches';
  const curDir = pane.filters.dir || 'desc';
  pane.filters.sort = key;
  const first = rocketCols.find(c => c.sort === key)?.sortAsc
    ? 'asc' : 'desc';
  const flip = first === 'asc' ? 'desc' : 'asc';
  pane.filters.dir = key === curKey && curDir === first ? flip : first;
  refreshTable(pane);
  saveState();
}

// A leading formula trigger (=, +, -, @, tab, CR) makes Excel/Sheets
// evaluate an imported cell, so those values get a ' text-marker
// prefix inside the quotes. Plain negative numbers stay untouched —
// a spreadsheet should keep reading them as numbers.
const csvCell = v => {
  const s = String(v);
  const safe = /^[=+\-@\t\r]/.test(s) && !/^-\d+(\.\d+)?$/.test(s) ? `'${s}` : s;
  return `"${safe.replaceAll('"', '""')}"`;
};

// CSV mirrors the table exactly: same column spec, same row order the
// pane currently displays (the rockets export follows its sort).
function tableCsv(pane) {
  const spec = TABLE_SPECS[pane.defId];
  const cols = visCols(spec, pane);
  const rows = [cols.map(c => c.head),
    ...spec.rows(pane).map(r => cols.map(c => c.text(r.rec)))];
  return rows.map(r => r.map(csvCell).join(',')).join('\r\n');
}

// Table views join CHART_DEFS in workspace.js — the picker's Tables
// group and each pane's controls come from these defs. 'q' is the
// text-search filter wired below. The same table can be open in both
// panes (independent sorts and searches).
const TABLE_VIEWS = {
  upcoming: {label: 'Upcoming launches', kind: 'Tables',
             filters: ['country', 'q', 'cols']},
  past:     {label: 'Previous launches', kind: 'Tables',
             filters: ['launchYear', 'country', 'q', 'cols']},
  rockets:  {label: 'Rockets',           kind: 'Tables',
             filters: ['country', 'activeOnly', 'q', 'cols']},
};

// Country options for the tables' shared picker — the same
// makeCountryFilter popover the charts use, so every table offers
// multi-select with Exclude. A row's whole country string is the key,
// so compound codes ('FRA,RUS') are one option, not two.
// makeCountryFilter reads only a map's values, so this reduces each
// table's country strings to {string: string} pairs.
// Rockets lists every rocket in DATA, including ones that never flew
// (STATS.rocketCountries is only charted rockets). Upcoming and past
// can differ, so each launch table collects its own provider countries.
const countryStrings = values => Object.fromEntries(
  [...new Set(values.filter(Boolean))].map(c => [c, c]));

const ROCKET_TABLE_COUNTRIES = countryStrings(
  Object.values(DATA.rockets)
    .filter(r => r.name)
    .map(r => DATA.agencies[r.manufacturer_id]?.country));

const launchTableCountries = defId => countryStrings(
  (defId === 'upcoming' ? DATA.upcoming : DATA.previous)
    .map(l => DATA.agencies[l.provider_id]?.country));

// Year scopes for the past-launches table: the distinct launch years
// in its rows, newest first like the chart scopes.
const netYear = d => d.net?.slice(0, 4);
const netYears = list =>
  [...new Set(list.map(netYear).filter(Boolean))].sort();
const LAUNCH_SCOPES = {past: netYears(DATA.previous).reverse()};

// Search text, the chart-style country pick, the optional-column pick,
// plus the year scope for tables that offer one — seeded from a
// carried-over chart year (all time included) when the table has it,
// else the newest.
const freshTableFilters = (defId, year) => {
  const scopes = LAUNCH_SCOPES[defId];
  return {q: '', cols: new Set(),
    country: {codes: new Set(), negate: false},
    ...(scopes ? {year: resolveScope(year, scopes, scopes[0])} : {})};
};

// Chart scripts are absent when the column-spec tests load this file.
// On the page, charts.js has already created FILTER_BUILDERS.
if (typeof FILTER_BUILDERS !== 'undefined') {
  // Chart defs resolve their own countryMap. Table rows filter via the
  // pane's applyFilter (owned by 'q'), so a country change re-filters
  // the visible rows and then persists like any other filter edit.
  const chartCountryFilter = FILTER_BUILDERS.country;
  FILTER_BUILDERS.country = (pane, reload) => pane.defId in CHART_DEFS
    ? chartCountryFilter(pane, reload)
    : makeCountryFilter(pane.filters.country,
        () => { pane.applyFilter?.(); reload(); },
        pane.defId === 'rockets' ? ROCKET_TABLE_COUNTRIES
                                 : launchTableCountries(pane.defId));

  // Search box plus live match count. mountPane re-runs applyFilter
  // after relocating a table or restoring a saved query. It reads the
  // country pick too, so both filters share one match count.
  // countryMatches is the chart predicate (chart-defs.js): the row's
  // whole country string is the key.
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
        const countryOk = countryMatches(sel, tr.dataset.country || '');
        const textOk = q === '' || tr.textContent.toLowerCase().includes(q);
        tr.hidden = !countryOk || !textOk;
      });
      count.textContent = (q || sel.codes.size > 0 || sel.negate)
        ? `${rows.filter(tr => !tr.hidden).length} matches` : '';
    };
    input.addEventListener('input', () => { pane.applyFilter(); onChange(); });
    wrap.append(input, count);
    return wrap;
  };

  // Same drop-down as the chart year picker, scoped to this table's
  // launches. A stale year resets to the newest; all time is always
  // valid. Changing it rebuilds the rows, then the search re-runs.
  FILTER_BUILDERS.launchYear = (pane, onChange) => {
    const scopes = LAUNCH_SCOPES[pane.defId];
    const year = resolveScope(pane.filters.year, scopes, scopes[0]);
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

  // makeToggle from charts.js, but a change also rebuilds the table
  // before persisting — a chart-style reload alone wouldn't.
  FILTER_BUILDERS.activeOnly = (pane, onChange) =>
    makeToggle('Active only', 'activeOnly')(pane,
      () => { refreshTable(pane); onChange(); });

  // Checkbox popover over the spec's opt and hide columns.
  // filters.cols holds keys flipped away from their default, so an opt
  // row is checked when its key is present and a hide row when it's
  // absent. Picks that aren't options for this table are pruned — a
  // hash could name a column another table doesn't have.
  FILTER_BUILDERS.cols = (pane, onChange) => {
    const opts = TABLE_SPECS[pane.defId].cols.filter(c => c.opt || c.hide);
    const sel = pane.filters.cols ??= new Set();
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
    });
    // The 'select a row' hint rides with Columns — filters run 'q'
    // before 'cols', and as one control the pair spills into the ⋯
    // pop together.
    const wrap = document.createElement('div');
    wrap.className = 'pane-cols';
    const hint = document.createElement('span');
    hint.className = 'pane-hint';
    hint.textContent = 'Select a row for details';
    wrap.append(pop, hint);
    return wrap;
  };
}
