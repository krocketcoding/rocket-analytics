// Watchlist: analyst one-pagers for a few rockets, opened inside this
// page at #/one-pagers and #/one-pagers/<slug>. The records ride in
// DATA.one_pagers (pipeline/one_pagers.py). This file only renders
// them. It loads before workspace.js, which calls syncOnePager from
// boot and hashchange — a one-pager hash is not a two-pane layout,
// and letting saveState rewrite it drops the reader back on the charts.

const LIFT_ROWS = [
  ['leo', 'LEO', 'leo_capacity'],
  ['gto', 'GTO', 'gto_capacity'],
  ['geo', 'GEO', null],
  ['tli', 'TLI', null],
];

const STATUS_KIND = {development: 'development', limited: 'limited', operational: 'operational'};

// '#/one-pagers' -> {slug: null}; '#/one-pagers/neutron' -> {slug}.
// Anything else, including the workspace hash (#by-rocket|upcoming),
// is null so the two-pane shell keeps the URL. The leading slash is
// what keeps the two grammars apart: a pane spec never starts with one.
function onePagerRoute(hash) {
  const path = (hash == null ? location.hash : hash).replace(/^#/, '').replace(/\/+$/, '');
  if (path === '/one-pagers') return {slug: null};
  const m = /^\/one-pagers\/([a-z0-9-]+)$/.exec(path);
  return m ? {slug: m[1]} : null;
}

// Which segment of the header toggle is selected. Anything that is not
// an Updates hash is the Analytics workspace, including an empty hash.
function modeFromHash(hash) {
  return onePagerRoute(hash) ? 'updates' : 'analytics';
}

// The cell is the company figure, or an em dash when that figure was
// not published. Launch Library is never used to fill the blank: a
// number Stoke or Rocket Lab did not publish must not appear as the
// capacity. It is a footnote only when both sides published a kilogram
// figure and they disagree. `live` is the dataset rocket row when this
// launcher has flown; otherwise the content file's ll2 snapshot.
function liftCell(cited, live) {
  const company = cited && cited.value != null ? cited.value : null;
  const snap = cited && cited.ll2 != null ? cited.ll2 : null;
  const ll2 = live != null ? live : snap;
  const differs = company != null && ll2 != null && Number(company) !== Number(ll2);
  return {
    value: company,
    fromCompany: company != null,
    differs,
    ll2: differs ? ll2 : null,
    sourceUrl: company != null ? (cited.source_url || null) : null,
    note: (cited && cited.note) || null,
  };
}

function pageList() {
  return Array.isArray(DATA.one_pagers) ? DATA.one_pagers : [];
}

function pageBySlug(slug) {
  return pageList().find(p => p.slug === slug) || null;
}

// Dataset rockets are keyed by the launcher configuration id. A vehicle
// with no launches yet is simply absent; the page still renders.
function pageRocket(page) {
  if (!page || page.ll2_id == null || !DATA.rockets) return null;
  return DATA.rockets[page.ll2_id] || DATA.rockets[String(page.ll2_id)] || null;
}

// Prefer the rocket row's photo once the vehicle is in the dataset, so
// a later fetch can replace the snapshot URL in the content file.
// Index 0 is a real image — test the resolved URL, not the index.
function pagePhoto(page) {
  const rocket = pageRocket(page);
  const fromRocket = rocket && rocket.image != null ? imgSrc(rocket.image) : null;
  if (fromRocket) return fromRocket;
  return page.image != null ? imgSrc(page.image) : null;
}

function ll2ConfigUrl(id) {
  return id == null ? null : `https://ll.thespacedevs.com/2.2.0/config/launcher/${id}/`;
}

// Live rocket row when the vehicle is in the dataset; otherwise the
// snapshot on the content file (ll2_capacity, or a per-orbit ll2).
function ll2Figure(page, key, rocket) {
  const field = key === 'leo' ? 'leo_capacity' : key === 'gto' ? 'gto_capacity' : null;
  if (field && rocket && rocket[field] != null) return rocket[field];
  const snap = page.ll2_capacity && page.ll2_capacity[key];
  if (snap != null) return snap;
  const cell = page.payloads_kg && page.payloads_kg[key];
  return cell && cell.ll2 != null ? cell.ll2 : null;
}

function ll2FootnoteUrl(page) {
  const cited = page.ll2_capacity && page.ll2_capacity.source_url;
  return cited || ll2ConfigUrl(page.ll2_id);
}

// Offline bundle sets meta.offline and strips source_url. Either way,
// do not emit an href: the label still shows so the citation is visible.
function cite(label, url) {
  if (DATA.meta && DATA.meta.offline) return esc(label);
  if (!isWebUrl(url)) return esc(label);
  return `<a href="${esc(url)}" target="_blank" rel="noopener">${esc(label)}</a>`;
}

// Date-only strings are UTC midnight if handed to new Date(), which
// moves the calendar day west of Greenwich. Format Y-M-D as a UTC date
// so 2026-11-05 stays 5 November for every reader.
function fmtDay(iso) {
  const day = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || '');
  if (day) {
    // Date-only strings are UTC midnight if handed to new Date(), which
    // moves the calendar day west of Greenwich.
    const t = new Date(Date.UTC(+day[1], +day[2] - 1, +day[3]));
    return esc(new Intl.DateTimeFormat(undefined,
      {dateStyle: 'medium', timeZone: 'UTC'}).format(t));
  }
  // A month with no day ("2026-11") must not become the 1st.
  const month = /^(\d{4})-(\d{2})$/.exec(iso || '');
  if (month) {
    const t = new Date(Date.UTC(+month[1], +month[2] - 1, 1));
    return esc(new Intl.DateTimeFormat(undefined,
      {month: 'short', year: 'numeric', timeZone: 'UTC'}).format(t));
  }
  return iso ? esc(iso) : '';
}

// The research status is a sentence. The pill stays the short category
// so it still fits the header; the full sentence is rendered beside it.
function statusKind(page) {
  if (STATUS_KIND[page.status_kind]) return page.status_kind;
  const s = (page.status || '').toLowerCase();
  if (s.startsWith('limited')) return 'limited';
  if (s.includes('development')) return 'development';
  return '';
}

function shortStatus(page) {
  const kind = statusKind(page);
  if (kind === 'limited') return 'Limited operations';
  if (kind === 'development') return 'In development';
  return page.status || '';
}

function statusPill(page) {
  const kind = statusKind(page);
  const cls = kind ? ` status-${kind}` : '';
  return `<span class="status${cls}">${esc(shortStatus(page))}</span>`;
}

// first_launch.label is the researched phrase ("Jan 16, 2025",
// "Late 2026 (likely 2027)"). An actual debut is just that phrase.
// A projected one adds the word, because the index would otherwise
// read a company target as a date that already happened. The label
// is the citation: cite() links it online and leaves the words once
// the offline bundle has stripped source_url. withSep is the index,
// where the line sits on the same row as the rocket name.
function firstLaunchLine(page, withSep) {
  const f = page && page.first_launch;
  if (!f || !f.label) return '';
  const when = cite(f.label, f.source_url);
  const projected = f.kind === 'projected' ? ', projected' : '';
  const sep = withSep ? '· ' : '';
  return `<span class="op-debut">${sep}First launch ${when}${projected}</span>`;
}

// Demand paragraphs cite by pasting https URLs into the sentence.
function linkify(text) {
  return String(text || '').split(/(https?:\/\/[^\s)]+)/)
    .map((part, i) => i % 2 ? cite(part, part) : esc(part)).join('');
}

// External-link mark for the lift table's Source column. The column
// header already says Source, so the cell is the icon. aria-label keeps
// the name. Offline builds have no source_url, so this must not invent
// an href.
const SRC_ICON = '<svg class="op-src-icon" viewBox="0 0 16 16" width="14" height="14" aria-hidden="true" focusable="false"><path fill="currentColor" d="M10 1h5v5h-1.5V3.56L8.03 9.03 6.97 7.97l5.47-5.47H10V1zM2 3h6v1.5H3.5v8h8V8H13v6H2V3z"/></svg>';

function liftSource(url) {
  if (!(DATA.meta && DATA.meta.offline) && isWebUrl(url)) {
    return `<a class="op-src" href="${esc(url)}" target="_blank" rel="noopener" aria-label="Source">${SRC_ICON}</a>`;
  }
  return `<span class="op-src" role="img" aria-label="Source">${SRC_ICON}</span>`;
}

function renderLift(page) {
  const rocket = pageRocket(page);
  const rows = LIFT_ROWS.map(([key, label]) => {
    const cell = liftCell(page.payloads_kg && page.payloads_kg[key], ll2Figure(page, key, rocket));
    const kg = cell.value == null ? '—' : esc(num(cell.value, 'kg'));
    const note = cell.note ? `<div class="op-note">${esc(cell.note)}</div>` : '';
    const diff = cell.differs
      ? `<div class="op-note">${cite('Launch Library', ll2FootnoteUrl(page))}` +
        ` lists ${esc(num(cell.ll2, 'kg'))}.</div>`
      : '';
    const source = cell.fromCompany ? liftSource(cell.sourceUrl) : '—';
    return `<tr><th scope="row">${label}</th><td>${kg}${note}${diff}</td><td>${source}</td></tr>`;
  }).join('');
  return `<table class="op-lift">
    <thead><tr><th>Orbit</th><th>Capacity</th><th>Source</th></tr></thead>
    <tbody>${rows}</tbody>
  </table>`;
}

// net_precision is the researched label ("January 2027", "NET 2027").
// The stored net is often a month-end placeholder (2027-01-31) and must
// not be shown as a calendar day.
function nextWhen(n) {
  if (n.net_precision) return n.net_precision;
  if (n.when) return n.when;
  return 'Date not published';
}

function renderNext(page) {
  const n = page.next_launch || {};
  const payload = n.payload || 'Payload not published';
  const name = n.name ? `<p>${esc(n.name)}</p>` : '';
  const pad = n.pad ? `<p class="op-note">${esc(n.pad)}</p>` : '';
  const note = n.note ? `<p class="op-note">${esc(n.note)}</p>` : '';
  const src = n.source_url ? `<p class="update-meta">${cite('Source', n.source_url)}</p>` : '';
  return `<div class="update op-next">
    <p class="update-meta">Next launch</p>
    ${name}
    <p><strong>${esc(nextWhen(n))}</strong> · ${esc(payload)}</p>
    ${pad}${note}${src}
  </div>`;
}

function renderUpdates(page) {
  const items = (page.updates || []).map(u => `<div class="update">
    <p class="update-meta">${fmtDay(u.date)} · ${cite(u.source_label || 'Source', u.source_url)}</p>
    <p>${esc(u.text || '')}</p>
  </div>`).join('');
  return `<h3>Recent updates</h3>${renderNext(page)}${items}`;
}

function renderTake(page) {
  if (!page.take) return '';
  return `<h3>Analyst take</h3><div class="op-prose"><p>${esc(page.take)}</p></div>`;
}

function renderDemand(page) {
  // Strings are the research paragraphs. Objects are the older
  // {text, source_url} shape, still accepted so a one-field edit works.
  const paras = page.demand_analysis || page.demand || [];
  const html = paras.map(p => typeof p === 'string'
    ? `<p>${linkify(p)}</p>`
    : `<p>${linkify(p.text || '')} ${cite('Source', p.source_url)}</p>`).join('');
  return `<h3>Market demand</h3><div class="op-prose">${html}</div>`;
}

function renderPage(page) {
  const photo = pagePhoto(page);
  // image_credit stays text. Company renders often have no open license,
  // and the offline bundle must not need the source page to show who made the picture.
  // The line stays even when the photo slot is null (a fetch that did not embed).
  const credit = page.image_credit ? `<p class="op-credit">${esc(page.image_credit)}</p>` : '';
  const img = photo
    ? `<img class="op-photo" alt="${esc(page.name || 'Rocket')}" src="${esc(photo)}">`
    : `<div class="op-photo op-photo-missing">No photo in the dataset.</div>`;
  const updated = page.updated ? `<p class="update-meta">Page updated ${fmtDay(page.updated)}</p>` : '';
  const debut = firstLaunchLine(page);
  return `<article class="op">
    <p class="op-nav"><a href="#/one-pagers">Updates</a></p>
    ${img}
    ${credit}
    <h2>${esc(page.name || '')}</h2>
    ${debut ? `<p class="op-debut-line">${debut}</p>` : ''}
    <p class="op-company">${esc(page.company || '')} ${statusPill(page)}</p>
    ${page.status && page.status !== shortStatus(page)
      ? `<p class="op-status">${esc(page.status)}</p>` : ''}
    ${updated}
    <h3>Lift mass</h3>
    ${renderLift(page)}
    ${renderUpdates(page)}
    ${renderTake(page)}
    ${renderDemand(page)}
  </article>`;
}

function renderIndex() {
  const cards = pageList().map(p => `<li>
    <span class="op-index-title">
      <a href="#/one-pagers/${esc(p.slug)}">${esc(p.name || '')}</a>
      ${firstLaunchLine(p, true)}
    </span>
    <span class="op-company">${esc(p.company || '')}</span>
    ${statusPill(p)}
  </li>`).join('');
  const empty = cards ? '' : `<p class="muted">No rockets yet.</p>`;
  return `<article class="op">
    <h2>Updates</h2>
    <p class="op-lead">Short analyst briefs on the next wave of US launch vehicles.</p>
    <ul class="op-index">${cards}</ul>
    ${empty}
  </article>`;
}

function renderMissing(slug) {
  return `<article class="op">
    <p class="op-nav"><a href="#/one-pagers">Updates</a></p>
    <h2>Not in Updates</h2>
    <p class="muted">No one-pager for ${esc(slug)}.</p>
  </article>`;
}

// workspace.js owns STORAGE_KEY and calls this after both scripts have
// loaded. Reading the key here is safe; reading it at parse time is not.
const UPDATES_HASH_KEY = 'ra-updates';

function goDashboard(event) {
  if (event) event.preventDefault();
  let stored = '';
  try { stored = localStorage.getItem(STORAGE_KEY) || ''; } catch {}
  location.hash = stored || DEFAULT_VIEWS.join('|');
}

// Analytics is a no-op when that mode is already showing, so the
// workspace hash is not rewritten out from under the panes.
function goAnalytics(event) {
  if (event) event.preventDefault();
  if (!onePagerRoute()) return;
  goDashboard(event);
}

// Updates returns to the last one-pager hash when we have one, and to
// the index otherwise. Already being in Updates leaves the hash alone.
function goUpdates(event) {
  if (event) event.preventDefault();
  if (onePagerRoute()) return;
  let stored = '';
  try { stored = localStorage.getItem(UPDATES_HASH_KEY) || ''; } catch {}
  const hash = stored.charAt(0) === '#' ? stored : (stored ? '#' + stored : '');
  location.hash = onePagerRoute(hash) ? hash : '#/one-pagers';
}

function onModeKey(event) {
  const key = event.key;
  if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End'].includes(key)) return;
  event.preventDefault();
  const onUpdates = !!onePagerRoute();
  // Home is Analytics, End is Updates. With two segments, either arrow
  // moves to the other one and wraps.
  let toUpdates = onUpdates;
  if (key === 'Home') toUpdates = false;
  else if (key === 'End') toUpdates = true;
  else toUpdates = !onUpdates;
  if (toUpdates === onUpdates) return;
  if (toUpdates) goUpdates(event);
  else goAnalytics(event);
  const next = $(toUpdates ? 'mode-updates' : 'mode-analytics');
  if (next) next.focus();
}

function syncModeSwitch() {
  const analytics = $('mode-analytics');
  const updates = $('mode-updates');
  if (!analytics || !updates) return;
  const onUpdates = !!onePagerRoute();
  analytics.setAttribute('aria-checked', onUpdates ? 'false' : 'true');
  updates.setAttribute('aria-checked', onUpdates ? 'true' : 'false');
  analytics.tabIndex = onUpdates ? -1 : 0;
  updates.tabIndex = onUpdates ? 0 : -1;
}

function bindModeSwitch() {
  const analytics = $('mode-analytics');
  const updates = $('mode-updates');
  const group = document.querySelector('.mode-switch');
  if (analytics) analytics.addEventListener('click', goAnalytics);
  if (updates) updates.addEventListener('click', goUpdates);
  if (group) group.addEventListener('keydown', onModeKey);
}

function syncOnePager() {
  const panel = $('one-pager');
  if (!panel) return;
  const route = onePagerRoute();
  syncModeSwitch();
  if (!route) {
    panel.hidden = true;
    panel.innerHTML = '';
    if (typeof workspaceEl !== 'undefined') workspaceEl.hidden = false;
    document.title = 'Rocket Analytics';
    return;
  }
  try { localStorage.setItem(UPDATES_HASH_KEY, location.hash); } catch {}
  if (typeof workspaceEl !== 'undefined') workspaceEl.hidden = true;
  panel.hidden = false;
  if (!route.slug) {
    panel.innerHTML = renderIndex();
    document.title = 'Updates — Rocket Analytics';
  } else {
    const page = pageBySlug(route.slug);
    panel.innerHTML = page ? renderPage(page) : renderMissing(route.slug);
    document.title = page ? `${page.name} — Rocket Analytics` : 'Rocket Analytics';
  }
}

// The unit-test sandbox loads this file without a document query API.
// The real page and the app-boot sandbox both have one.
if (typeof $ === 'function' && document.querySelector) bindModeSwitch();
