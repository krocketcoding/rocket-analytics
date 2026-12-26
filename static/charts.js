// Chart filter controls and shared pane machinery: the per-pane filter
// widgets (FILTER_BUILDERS keyed by the names in each def's `filters`
// list), the chart pager, and the freshFilters state factory. The
// workspace shell — panes, divider, persistence — lives in
// workspace.js. A classic script, not a module, so file:// previews
// and the offline build work — it shares app.js's top-level bindings
// ($, esc, STATS from stats.js) plus the factories and defs from the other chart
// files; load order is JS_FILES in pipeline/config.py.
// Segmented scope control over a `scopes` value list — a button per
// option. Only for two-or-three-option picks (the variant stack
// toggle); the year lists run to dozens of entries and use
// makeScopeSelect instead. Reports the choice via onChange; hides
// itself when there's only one scope to pick.
function makeScopeSeg(scope, onChange, scopes) {
  const el = document.createElement('div');
  el.className = 'seg';
  const btns = [];
  const activate = v =>
    btns.forEach(b => b.classList.toggle('active', b.dataset.scope === v));
  scopes.forEach(v => {
    const b = document.createElement('button');
    b.className = 'seg-btn';
    b.dataset.scope = v;
    b.textContent = v;
    b.addEventListener('click', () => { activate(v); onChange(v); });
    btns.push(b);
    el.append(b);
  });
  activate(scope);
  el.hidden = scopes.length <= 1;
  return el;
}

// Pagination scope control — a segmented control (.seg) with ‹ and › buttons
// flanking a <select> dropdown, used by both year pickers (chart scope and the
// past-launches table). Years are sorted newest-first (index 0 is the newest year).
// Clicking ‹ advances to a newer year (index - 1), clicking › advances to an
// older year (index + 1). The arrow buttons hide when at the bounds — and while
// a topOptions entry is selected, since those [value, label] pairs head the
// drop-down outside the year stepping (the charts' all-time pick).
// Reports the choice via onChange; hides itself when scopes.length <= 1.
function makeScopeSelect(scope, onChange, scopes, topOptions = []) {
  const el = document.createElement('div');
  el.className = 'seg year-pager';

  const prev = document.createElement('button');
  prev.className = 'seg-btn';
  prev.type = 'button';
  prev.setAttribute('aria-label', 'Newer year');
  prev.textContent = '‹';

  const sel = document.createElement('select');
  sel.className = 'pager-select';
  sel.setAttribute('aria-label', 'Year');
  [...topOptions, ...scopes.map(v => [v, v])].forEach(([v, text]) => {
    const o = document.createElement('option');
    o.value = v;
    o.textContent = text;
    sel.append(o);
  });
  sel.value = scope;

  const next = document.createElement('button');
  next.className = 'seg-btn';
  next.type = 'button';
  next.setAttribute('aria-label', 'Older year');
  next.textContent = '›';

  const syncButtons = () => {
    const idx = scopes.indexOf(sel.value);
    prev.hidden = idx <= 0;
    next.hidden = idx < 0 || idx >= scopes.length - 1;
  };

  const pick = v => {
    sel.value = v;
    syncButtons();
    onChange(v);
  };

  prev.addEventListener('click', () => {
    const idx = scopes.indexOf(sel.value);
    if (idx > 0) pick(scopes[idx - 1]);
  });

  next.addEventListener('click', () => {
    const idx = scopes.indexOf(sel.value);
    if (idx >= 0 && idx < scopes.length - 1) pick(scopes[idx + 1]);
  });

  sel.addEventListener('change', () => pick(sel.value));

  syncButtons();
  el.append(prev, sel, next);
  el.hidden = scopes.length <= 1;
  return el;
}

// Scopes every chart offers: the fetched years, newest first — JS
// orders the integer-like year keys of STATS.yearly ascending, so a
// reverse puts the newest year at the front of the drop-down.
const ALL_SCOPES = Object.keys(STATS.yearly).reverse();
// The default and fallback scope is the newest year.
const DEFAULT_SCOPE = ALL_SCOPES[0];

// Search box at the top of a .pick-pop: typing narrows the option rows
// by label text. Extra rows (the country picker's negate toggle) are
// mode controls, not options, so they're exempt from the filter.
function addPopSearch(pop) {
  const input = document.createElement('input');
  input.type = 'search';
  input.className = 'pop-search';
  input.placeholder = 'Filter…';
  input.addEventListener('input', () => {
    const q = input.value.trim().toLowerCase();
    pop.querySelectorAll('.pick-row:not(.pick-negate)')
      .forEach(row => {
        row.hidden = q !== '' && !row.textContent.toLowerCase().includes(q);
      });
  });
  pop.append(input);
  return input;
}

// Checkbox-popover factory shared by the country, rocket, and entity
// pickers: a button that summarizes live state and opens a searchable
// checkbox list, plus a reset button. opts:
//   title      popover heading
//   resetLabel reset button text ('Clear' by default)
//   options    [value, label] pairs, one checkbox row each
//   sel        Set the checkboxes mutate in place
//   summary()  -> {text, title?} for the button
//   active()   -> bool, whether the button shows the has-sel accent
//   onChange   fired after any state change
//   reset      optional custom clear; defaults to clearing sel. It
//              mutates state and returns whether anything changed — the
//              checkboxes re-sync to sel and emit fires only then
//   extraRows  rows inserted between the search box and the options —
//              an array, or a function of emit() for rows that fire
//              changes themselves (the country picker's negate toggle)
//   isOn(v)    checkbox state for a row — defaults to sel.has(v);
//              inverted when "checked" means the key is absent (the
//              column picker's hideable columns)
//   set(v, on) apply a checkbox flip — defaults to add/delete on sel
function makeCheckPopover(opts) {
  const {title, resetLabel = 'Clear', options, sel, summary, active,
         onChange, reset, extraRows = [],
         isOn = v => sel.has(v),
         set = (v, on) => (on ? sel.add(v) : sel.delete(v))} = opts;
  const resetSelection = reset === undefined ? () => {
    if (!sel.size) return false;
    sel.clear();
    return true;
  } : reset;
  const wrap = document.createElement('div');
  wrap.className = 'pick-filter';
  const btn = document.createElement('button');
  btn.className = 'chart-pick';
  btn.type = 'button';
  const pop = document.createElement('div');
  pop.className = 'pick-pop';
  pop.hidden = true;
  const label = () => {
    const s = summary();
    btn.textContent = s.text;
    btn.title = s.title ?? s.text;
    wrap.classList.toggle('has-sel', active());
  };
  const emit = () => { label(); onChange(); };
  const head = document.createElement('div');
  head.className = 'pick-pop-head';
  const clear = document.createElement('button');
  clear.className = 'pick-reset';
  clear.type = 'button';
  clear.textContent = resetLabel;
  // Full-screen pickers on phones have no outside to tap — the ✕ is
  // CSS-hidden everywhere else (charts.js's outside-click closes them).
  const close = document.createElement('button');
  close.className = 'pick-close';
  close.type = 'button';
  close.textContent = '✕';
  close.setAttribute('aria-label', 'Close');
  close.addEventListener('click', () => { pop.hidden = true; });
  const actions = document.createElement('span');
  actions.className = 'pick-pop-actions';
  actions.append(clear, close);
  head.append(title, actions);
  pop.append(head);
  const search = addPopSearch(pop);
  pop.append(...(typeof extraRows === 'function' ? extraRows(emit) : extraRows));
  const cbs = [];
  for (const [v, name] of options) {
    const row = document.createElement('label');
    row.className = 'pick-row';
    const cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.checked = isOn(v);
    cb.addEventListener('change', () => {
      set(v, cb.checked);
      emit();
    });
    // The name sits in a span so CSS can ellipsize it — a bare text
    // node can't take text-overflow inside the flex row. The title
    // keeps the full label reachable on hover.
    const label = document.createElement('span');
    label.className = 'pick-row-label';
    label.textContent = name;
    label.title = name;
    row.append(cb, label);
    pop.append(row);
    cbs.push([v, cb]);
  }
  // A custom reset mutates via the caller's closure; on a real change
  // every option checkbox re-syncs through isOn. Extra-row checkboxes
  // (the negate toggle) sync inside their own reset closure instead — a
  // blanket .pick-row query would desync them.
  clear.addEventListener('click', () => {
    if (!resetSelection()) return;
    cbs.forEach(([v, cb]) => { cb.checked = isOn(v); });
    emit();
  });
  btn.addEventListener('click', () => {
    pop.hidden = !pop.hidden;
    if (!pop.hidden) search.focus();
  });
  label();
  wrap.append(btn, pop);
  return wrap;
}

// Multi-select country picker with an Exclude toggle. Mutates sel
// ({codes, negate}) in place, then fires onChange. `map` (label ->
// code, from the def's countryMap) decides which codes are worth
// listing — only ones that can appear among this grouping.
function makeCountryFilter(sel, onChange, map) {
  // Only codes that actually appear among this grouping are worth
  // listing; names come from the stats build's country names map.
  const codes = [...new Set(Object.values(map))]
    .sort((a, b) => (STATS.countryNames[a] || a)
      .localeCompare(STATS.countryNames[b] || b));
  // Prune saved picks this grouping can't list — e.g. a layout saved by
  // another copy of the site with different data. Like the rocket and
  // entity pickers, so an invisible pick can't filter the chart to
  // nothing; Exclude resets too if no picks survive.
  const listed = new Set(codes);
  const before = sel.codes.size;
  [...sel.codes].forEach(c => { if (!listed.has(c)) sel.codes.delete(c); });
  if (sel.codes.size < before && !sel.codes.size) sel.negate = false;
  // The Exclude row is a mode toggle, not an option, so it rides in
  // extraRows — as a function, since its checkbox needs the emit the
  // popover creates.
  const negRow = document.createElement('label');
  negRow.className = 'pick-row pick-negate';
  const negCb = document.createElement('input');
  negCb.type = 'checkbox';
  negCb.checked = sel.negate;
  negRow.append(negCb, ' Exclude selected');
  return makeCheckPopover({
    title: 'Countries',
    options: codes.map(code => [code, STATS.countryNames[code] || code]),
    sel: sel.codes,
    summary: () => {
      // Show names, not raw codes — '???' and alpha-3 strings are
      // meaningless on the button (and compounds like 'FRA,RUS' read
      // better expanded).
      const picked = [...sel.codes].sort()
        .map(c => STATS.countryNames[c] || c);
      const n = picked.length;
      const text = !n ? 'Country: all'
        : n <= 3 ? `Country: ${sel.negate ? 'not ' : ''}${picked.join(', ')}`
        : `Country: ${sel.negate ? 'all but ' : ''}${n}`;
      return {text};
    },
    active: () => sel.codes.size > 0,
    onChange,
    reset: () => {
      // Selections and exclude mode clear together; nothing to do when
      // already clear.
      if (!sel.codes.size && !sel.negate) return false;
      sel.codes.clear();
      sel.negate = false;
      negCb.checked = false;
      return true;
    },
    extraRows: emit => {
      negCb.addEventListener('change', () => {
        sel.negate = negCb.checked;
        emit();
      });
      return [negRow];
    },
  });
}

// Deletes every sel value not in a def's [value, label] list — picks
// left over from another def in the pane or a build with different
// data. Mutates the Set in place; returns the value->label lookup.
function pruneStalePicks(sel, list) {
  const valid = new Set(list.map(([v]) => v));
  [...sel].forEach(v => { if (!valid.has(v)) sel.delete(v); });
  return new Map(list);
}

// Checkbox popover of the def's `entities` used as a row filter — e.g.
// restrict a launch-site chart to selected rockets. Unlike the entity
// picker an empty selection is legal and filters nothing ("Rocket:
// all"). Mutates sel (a Set) in place, then fires onChange.
function makeRocketFilter(sel, onChange, def) {
  const list = def.entities();
  // Prune picks that aren't in this def's list (stale from another def).
  const nameOf = pruneStalePicks(sel, list);
  return makeCheckPopover({
    title: 'Rockets',
    options: list,
    sel,
    summary: () => {
      const names = [...sel].map(v => nameOf.get(v));
      return {text: !names.length ? 'Rocket: all'
        : names.length <= 3 ? `Rocket: ${names.join(', ')}`
        : `Rocket: ${names.length}`};
    },
    active: () => sel.size > 0,
    onChange,
  });
}

// A click anywhere outside an open picker popover closes it.
document.addEventListener('click', e => {
  document.querySelectorAll('.pick-pop:not([hidden])').forEach(p => {
    if (!p.parentElement.contains(e.target)) p.hidden = true;
  });
});

// Boolean filter toggles share one builder; `key` is the filters-state
// property the checkbox flips.
const makeToggle = (text, key) => (slot, reload) => {
  const label = document.createElement('label');
  label.className = 'success-toggle';
  const cb = document.createElement('input');
  cb.type = 'checkbox';
  cb.checked = slot.filters[key];
  cb.addEventListener('change', () => {
    slot.filters[key] = cb.checked;
    reload();
  });
  label.append(cb, ` ${text}`);
  return label;
};

// Filter builders keyed by the names in each def's `filters` list; each
// returns a control that updates the pane's filter state on change.
// tables.js adds the table controls (search, launch year, columns,
// active-only) and wraps `country` so a table pane lists its own
// countries. `slot` is the pane object — defId, filters, and
// refreshPager are the fields it reads.
// ALL_TIME is always a legal scope even though it is not in the year
// list — it heads the drop-down. Anything else outside `scopes` (a hash
// from a build whose data no longer has that year) falls back. The
// past-launches table uses the same rule with its own year list.
const resolveScope = (year, scopes, fallback) =>
  year === ALL_TIME || scopes.includes(year) ? year : fallback;

const FILTER_BUILDERS = {
  year: (slot, reload) => {
    // A stale scope resets to the newest year. All time stays valid and
    // never joins the ‹/› stepping.
    slot.filters.year = resolveScope(slot.filters.year, ALL_SCOPES, DEFAULT_SCOPE);
    return makeScopeSelect(slot.filters.year, year => {
      slot.filters.year = year;
      reload();
    }, ALL_SCOPES, [[ALL_TIME, 'All time']]);
  },
  country: (slot, reload) => makeCountryFilter(slot.filters.country,
    reload, CHART_DEFS[slot.defId].countryMap ?? ROCKET_COUNTRIES),
  rocket: (slot, reload) => makeRocketFilter(slot.filters.rockets,
    reload, CHART_DEFS[slot.defId]),
  // 'Successes only' — donut defs can't show the failed segment, so
  // this toggle swaps their dataset to success counts instead. Trends
  // share it for the same reason.
  success: makeToggle('Successes only', 'successOnly'),
  // 'Orbit-capable only' — rocket charts drop rows for vehicles that
  // can't reach orbit (no LEO capacity spec and no orbital launch on
  // record). The label names the capability, not the launch category:
  // a kept rocket's suborbital launches still chart.
  orbital: makeToggle('Orbit-capable only', 'orbitCapable'),
  // 'Active only' — the rocket bar chart keeps just rockets with a
  // confirmed active status, the same test the rockets table's
  // Active only checkbox applies.
  active: makeToggle('Active only', 'activeOnly'),
  // 'Cumulative' turns a trend's per-year counts into a running total.
  cumulative: makeToggle('Cumulative', 'cumulative'),
  // The rocket-family chart stacks two ways — launch categories or
  // per-variant segments — so it gets a two-option seg control, not a
  // checkbox: the buttons name both modes and the active one shows the
  // current stack at a glance.
  variant: (slot, reload) => makeScopeSeg(
    slot.filters.variantStack ? 'Rocket variants' : 'Launch categories',
    v => { slot.filters.variantStack = v === 'Rocket variants'; reload(); },
    ['Launch categories', 'Rocket variants']),
  // Rows-per-page select for the paged bar charts. Unlike every other
  // filter it configures the view, not the dataset — data() never reads
  // it — so the builder reslices the mounted instance itself, both on
  // build (a restored pick applies before the mount setData) and on
  // change; reload() only persists.
  pageSize: (slot, reload) => {
    const sel = document.createElement('select');
    sel.className = 'chart-pick';
    sel.setAttribute('aria-label', 'Rows per page');
    PAGE_SIZES.forEach(n => {
      const o = document.createElement('option');
      o.value = n;
      o.textContent = `${n} per page`;
      sel.append(o);
    });
    sel.value = slot.filters.pageSize;
    slot.inst.setPageSize(slot.filters.pageSize);
    sel.addEventListener('change', () => {
      slot.filters.pageSize = +sel.value;
      slot.inst.setPageSize(+sel.value);
      reload();
    });
    return sel;
  },
  // Multi-select entity picker for trend charts: filters.entities
  // starts empty — a trend pane's default state charts no series —
  // so an empty selection is legal and Reset clears back to it.
  // Stale picks from a previous def in this pane are pruned first.
  entity: (slot, reload) => {
    const def = CHART_DEFS[slot.defId];
    const list = def.entities();
    const sel = slot.filters.entities;
    const nameOf = pruneStalePicks(sel, list);
    return makeCheckPopover({
      // The popover heading names what is being picked — the grouping's
      // plural ('Rockets', 'Manufacturers', 'Countries').
      title: def.plural || 'Entities', resetLabel: 'Reset',
      options: list, sel,
      summary: () => {
        const names = [...sel].map(v => nameOf.get(v));
        return {text: !names.length ? 'Select…'
                  : names.length <= 2 ? names.join(', ')
                  : `${names[0]} +${names.length - 1}`,
                title: names.join(', ')};
      },
      active: () => sel.size > 0,
      onChange: reload,
    });
  },
};

// Wire ‹ [n] of N › controls to a chart; returns a refresh that also
// hides the pager when the data fits on one page. getChart is a function
// so the target can change (the pane's mounted chart instance).
function attachPager(els, getChart) {
  const refresh = () => {
    const c = getChart(), n = c.pageCount();
    els.wrap.hidden = n <= 1;
    els.prev.disabled = c.page <= 0;
    els.next.disabled = c.page >= n - 1;
    if (els.select.options.length !== n) {
      els.select.innerHTML = Array.from({length: n},
        (_, i) => `<option value="${i}">${i + 1}</option>`).join('');
    }
    els.select.value = c.page;
    els.total.textContent = `of ${n}`;
  };
  els.prev.addEventListener('click', () => {
    const c = getChart();
    c.setPage(c.page - 1);
    refresh();
  });
  els.next.addEventListener('click', () => {
    const c = getChart();
    c.setPage(c.page + 1);
    refresh();
  });
  els.select.addEventListener('change', () => {
    getChart().setPage(+els.select.value);
    refresh();
  });
  return refresh;
}

// A pane's chart filter state: year scope, the country picker's
// {codes, negate} selection, the boolean toggles, the bar chart's rows
// per page, and two Sets — the trend entity multi-pick and the site
// charts' rocket filter.
const freshFilters = year => ({year,
  country: {codes: new Set(), negate: false}, successOnly: false,
  cumulative: false, variantStack: false, orbitCapable: false,
  activeOnly: false, pageSize: PAGE_SIZE,
  entities: new Set(), rockets: new Set()});
