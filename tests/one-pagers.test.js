// Watchlist rendering: company lift-mass figures stay put when Launch
// Library disagrees, blank orbits stay blank, and the page is a photo,
// that table, updates (next launch first), and sourced prose — not a
// second flight table.
// Run from the repo root with: node --test

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const SRC = fs.readFileSync(path.join(__dirname, '..', 'static', 'one-pagers.js'), 'utf8');

function load(data) {
  const sandbox = {
    DATA: data,
    esc: s => String(s).replace(/[&<>"']/g,
      c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c])),
    num: (v, unit) => Number(v).toLocaleString('en-US') + (unit ? ' ' + unit : ''),
    isWebUrl: url => /^https?:\/\//i.test(url || ''),
    imgSrc: i => (data.images || [])[i] ?? null,
    location: {hash: ''},
    document: {title: ''},
    localStorage: {getItem: () => null},
  };
  vm.createContext(sandbox);
  vm.runInContext(SRC + `
    this.__x = {onePagerRoute, modeFromHash, liftCell, renderPage, renderIndex, pagePhoto};
  `, sandbox);
  return sandbox.__x;
}

const neutron = {
  name: 'Neutron', company: 'Rocket Lab', slug: 'neutron', ll2_id: 476,
  status: 'In development', status_kind: 'development', updated: '2026-11-29',
  image: 0,
  payloads_kg: {
    leo: {value: 13000, ll2: 15000, source_url: 'https://example.com/n', note: 'Up to 13,000 kg.'},
    gto: {value: null, ll2: null, note: 'Not published.'},
    geo: {value: null, ll2: null, note: 'Not published.'},
    tli: {value: null, ll2: null, note: 'Not published.'},
  },
  next_launch: {when: '2027', payload: null, source_url: 'https://example.com/n', note: 'No payload named.'},
  updates: [{date: '2026-11-09', text: 'Backlog grew.', source_url: 'https://example.com/n'}],
  demand_analysis: ['Sixteen missions, eight of them named.'],
  manifest: [{customer: 'DoNotRender', mission: 'hidden', source_url: 'https://example.com/m'}],
};

test('the header mode follows the hash', () => {
  const {modeFromHash} = load({images: [], meta: {}});
  assert.equal(modeFromHash('#/one-pagers'), 'updates');
  assert.equal(modeFromHash('#/one-pagers/neutron'), 'updates');
  assert.equal(modeFromHash('#/one-pagers/neutron/'), 'updates');
  assert.equal(modeFromHash('#by-rocket|upcoming'), 'analytics');
  assert.equal(modeFromHash(''), 'analytics');
  assert.equal(modeFromHash('#'), 'analytics');
});

test('the Updates index does not call itself a watchlist', () => {
  const {renderIndex} = load({meta: {}, images: [], rockets: {}, one_pagers: []});
  const html = renderIndex();
  assert.match(html, /<h2>Updates<\/h2>/);
  assert.match(html, /Short analyst briefs on New Glenn, Terran R, Neutron, and Nova\./);
  assert.doesNotMatch(html, /data-dashboard/);
  assert.doesNotMatch(html, /being watched/);
  assert.doesNotMatch(html, /Watchlist/);
});

test('a company figure is kept when Launch Library disagrees', () => {
  const {liftCell} = load({images: [], meta: {}});
  const cell = liftCell({value: 13000, ll2: 15000, source_url: 'https://ex', note: 'up to'}, null);
  assert.equal(cell.value, 13000);
  assert.equal(cell.fromCompany, true);
  assert.equal(cell.differs, true);
  assert.equal(cell.ll2, 15000);
});

test('the live Launch Library number is only a footnote', () => {
  const {liftCell} = load({images: [], meta: {}});
  // Dataset matches the company figure: no difference note.
  const same = liftCell({value: 13000, ll2: 15000}, 13000);
  assert.equal(same.value, 13000);
  assert.equal(same.differs, false);
  // Dataset still disagrees: footnote the live number, keep the company figure.
  const live = liftCell({value: 13000, ll2: 12000}, 15000);
  assert.equal(live.value, 13000);
  assert.equal(live.ll2, 15000);
  assert.equal(live.differs, true);
});

test('an unpublished figure stays blank even when Launch Library has one', () => {
  const {liftCell} = load({images: [], meta: {}});
  // Nova GTO: Stoke publishes nothing, LL2 lists 2,500. The cell stays blank.
  const blank = liftCell({value: null, ll2: 2500, note: 'unsupported'}, 2500);
  assert.equal(blank.value, null);
  assert.equal(blank.differs, false);
});

test('the dataset rocket photo wins over the content snapshot', () => {
  const data = {
    meta: {},
    images: ['https://img/content.jpg', 'https://img/live.jpg'],
    rockets: {476: {image: 1, leo_capacity: 15000}},
  };
  const {pagePhoto} = load(data);
  assert.equal(pagePhoto({ll2_id: 476, image: 0}), 'https://img/live.jpg');
  // No rocket row: the content image still shows.
  const {pagePhoto: fallback} = load({meta: {}, images: ['https://img/content.jpg'], rockets: {}});
  assert.equal(fallback({ll2_id: 476, image: 0}), 'https://img/content.jpg');
});

test('a rocket page is a photo, lift table, next launch, and prose', () => {
  const {renderPage} = load({
    meta: {offline: false},
    images: ['https://img/neutron.jpg'],
    rockets: {},
    one_pagers: [neutron],
  });
  const html = renderPage(neutron);
  assert.match(html, /class="op-photo"/);
  assert.match(html, /src="https:\/\/img\/neutron\.jpg"/);
  assert.equal((html.match(/<table/g) || []).length, 1);
  for (const orbit of ['LEO', 'GTO', 'GEO', 'TLI']) assert.match(html, new RegExp(`>${orbit}<`));
  assert.match(html, /13,000 kg/);
  assert.match(html, /Launch Library/);
  assert.match(html, /15,000 kg/);
  assert.match(html, /Not published/);
  // Next launch is the first update block, ahead of the dated notes.
  const nextAt = html.indexOf('Next launch');
  const noteAt = html.indexOf('Backlog grew.');
  assert.ok(nextAt !== -1 && nextAt < noteAt);
  assert.match(html, /2027/);
  assert.match(html, /Payload not published/);
  assert.match(html, /Market demand/);
  assert.match(html, /Sixteen missions, eight of them named/);
  assert.match(html, /href="#\/one-pagers">Updates</);
  assert.doesNotMatch(html, /data-dashboard/);
  assert.doesNotMatch(html, /<th[^>]*>Customer/);
  assert.doesNotMatch(html, /DoNotRender/);
  const table = html.slice(html.indexOf('<table'), html.indexOf('</table>'));
  const body = table.slice(table.indexOf('<tbody'));
  assert.match(table, /<th>Source<\/th>/);
  assert.match(body, /class="op-src" href="https:\/\/example.com\/n" target="_blank" rel="noopener" aria-label="Source"/);
  assert.doesNotMatch(body, />Source</);
});

test('the offline page keeps the words and drops citation links', () => {
  const {renderPage} = load({
    meta: {offline: true},
    images: ['https://img/neutron.jpg'],
    rockets: {},
  });
  const html = renderPage(neutron);
  assert.match(html, /Backlog grew/);
  // The icon keeps its name. There is no external href once source_url is gone.
  assert.match(html, /aria-label="Source"/);
  assert.doesNotMatch(html, /class="op-src" href=/);
  assert.doesNotMatch(html, /href="https?:/);
});
