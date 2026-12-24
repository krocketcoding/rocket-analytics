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

const DIR = path.join(__dirname, '..', 'static');
const SRC = ['fairing.js', 'one-pagers.js']
  .map(name => fs.readFileSync(path.join(DIR, name), 'utf8')).join('\n');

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
    this.__x = {
      onePagerRoute, liftCell, renderPage, renderIndex, pagePhoto, renderLift,
      fairingDiagramKind, fairingProfilePoints, fairingSymmetricPath,
      fairingLayout, fairingSvg, renderFairing,
    };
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

test('the Updates index does not call itself a watchlist', () => {
  const {renderIndex} = load({meta: {}, images: [], rockets: {}, one_pagers: []});
  const html = renderIndex();
  assert.match(html, /<h2>Updates<\/h2>/);
  assert.match(html, /Short AI analyst briefs on the next wave of US launch vehicles\./);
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
  assert.match(html, /Launch Library: 15,000 kg/);
  assert.match(html, /Not published/);
  // Next launch is the first update block, ahead of the dated notes.
  const nextAt = html.indexOf('Next launch');
  const noteAt = html.indexOf('Backlog grew.');
  assert.ok(nextAt !== -1 && nextAt < noteAt);
  assert.match(html, /2027/);
  assert.match(html, /Payload not published/);
  assert.match(html, /Market demand/);
  assert.match(html, /Sixteen missions, eight of them named/);
  assert.match(html, /class="op-back" href="#\/one-pagers" aria-label="Back to rocket list">← Back</);
  assert.doesNotMatch(html, /data-dashboard/);
  assert.doesNotMatch(html, /<th[^>]*>Customer/);
  assert.doesNotMatch(html, /DoNotRender/);
  const table = html.slice(html.indexOf('<table'), html.indexOf('</table>'));
  const body = table.slice(table.indexOf('<tbody'));
  assert.match(table, /<th>Source<\/th>/);
  assert.match(body, /class="op-src" href="https:\/\/example.com\/n" target="_blank" rel="noopener" aria-label="Source"/);
  assert.doesNotMatch(body, />Source</);
});

// Keep in sync with pipeline/one_pagers.py index_sort_key.
function expectedSortParts(value) {
  if (/^\d{4}$/.test(value)) {
    return [`${value}-12-31`, 3];
  }
  const q = /^(\d{4})-Q([1-4])$/.exec(value);
  if (q) {
    const startMonth = (Number(q[2]) - 1) * 3 + 1;
    return [`${q[1]}-${String(startMonth).padStart(2, '0')}-01`, 2];
  }
  if (value.length === 7) {
    return [`${value}-01`, 1];
  }
  return [value, 0];
}

function indexSortKey(page) {
  const name = page.name || '';
  const nfl = page.next_flight;
  if (nfl && nfl.expected) {
    const [d, p] = expectedSortParts(nfl.expected);
    return [d, p, name];
  }
  const fl = page.first_launch || {};
  if (fl.kind === 'projected' && fl.expected) {
    const [d, p] = expectedSortParts(fl.expected);
    return [d, p, name];
  }
  return ['9999-99-99', 9, name];
}

function compareSortKeys(ka, kb) {
  for (let i = 0; i < 3; i++) {
    if (ka[i] < kb[i]) return -1;
    if (ka[i] > kb[i]) return 1;
  }
  return 0;
}

function loadPages() {
  const dir = path.join(__dirname, '..', 'one-pagers');
  return fs.readdirSync(dir)
    .filter(name => name.endsWith('.json'))
    .map(name => JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8')))
    .sort((a, b) => compareSortKeys(indexSortKey(a), indexSortKey(b)));
}

test('year-only expected sorts after a specific month in the same year', () => {
  const jan = {
    name: 'New Glenn',
    next_flight: {expected: '2027-01'},
    first_launch: {kind: 'actual'},
  };
  const yearOnly = {
    name: 'Neutron',
    first_launch: {kind: 'projected', expected: '2027'},
  };
  assert.ok(compareSortKeys(indexSortKey(jan), indexSortKey(yearOnly)) < 0);
});

test('month expected sorts before quarter at the same calendar anchor', () => {
  const jan = {
    name: 'Starship',
    next_flight: {expected: '2027-01'},
    first_launch: {kind: 'actual'},
  };
  const q1 = {
    name: 'Rocket 4',
    first_launch: {kind: 'projected', expected: '2027-Q1'},
  };
  assert.ok(compareSortKeys(indexSortKey(jan), indexSortKey(q1)) < 0);
  const [, monthPrec] = expectedSortParts('2027-01');
  const [, quarterPrec] = expectedSortParts('2027-Q1');
  assert.ok(monthPrec < quarterPrec);
});

test('the Updates index lists rockets soonest flight first', () => {
  const pages = loadPages();
  const slugs = pages.map(p => p.slug);
  assert.deepEqual(slugs, [
    'new-glenn', 'starship', 'terran-r', 'nova', 'astra-rocket-4', 'neutron', 'blacklift', 'big-iron', 'vulcan',
  ]);
});

test('the Updates index shows each rocket first-launch label', () => {
  const pages = loadPages();
  const {renderIndex} = load({meta: {offline: false}, images: [], rockets: {}, one_pagers: pages});
  const html = renderIndex();
  assert.match(html, /Short AI analyst briefs on the next wave of US launch vehicles\./);
  const names = [...html.matchAll(/class="op-index-name">([^<]+)/g)].map(m => m[1]);
  assert.deepEqual(names, [
    'New Glenn', 'Starship', 'Terran R', 'Nova', 'Rocket 4', 'Neutron', 'Blacklift', 'Big Iron', 'Vulcan',
  ]);
  assert.match(html, /· First launch Jan 16, 2025 · Return to flight Jan 2027 \(Raven-1\)/);
  assert.match(html, /class="op-index-row" href="#\/one-pagers\/new-glenn"/);
  for (const row of html.matchAll(/<a class="op-index-row"[\s\S]*?<\/a>/g)) {
    assert.doesNotMatch(row[0], /href="https:/);
  }
  const debut = html.slice(html.indexOf('op-index-debut'));
  assert.doesNotMatch(debut, /op-index-debut[\s\S]*href="https?:/);
  assert.match(html, /· First launch Late 2026 \(likely 2027\), projected/);
  assert.match(html, /· First launch 2027 \(no date yet\), projected/);
  assert.match(html, /· First launch Early 2027, projected/);
  assert.match(html, /· First launch Late 2028, projected/);
  assert.match(html, /· First launch Dec 2028, projected/);
  assert.match(html, /· First launch Q1 2027, projected/);
  assert.match(html, /href="#\/one-pagers\/blacklift"/);
  assert.match(html, /href="#\/one-pagers\/big-iron"/);
  assert.match(html, /href="#\/one-pagers\/astra-rocket-4"/);
});

test('the rocket report still links the first-launch label when online', () => {
  const pages = loadPages();
  const ng = pages.find(p => p.slug === 'new-glenn');
  const {renderPage} = load({meta: {offline: false}, images: [], rockets: {}, one_pagers: pages});
  const html = renderPage(ng);
  assert.match(html, /class="op-debut-line"[^>]*>[\s\S]*First launch <a href="https:\/\/ll\.thespacedevs\.com\/[^"]+" target="_blank" rel="noopener">Jan 16, 2025<\/a>/);
});

test('starship renders V3 lift and index next-flight line', () => {
  const raw = loadPages().find(p => p.slug === 'starship');
  const starship = {...raw, image: 0};
  const pages = loadPages().map(p => (p.slug === 'starship' ? starship : p));
  const {renderPage, renderIndex} = load({
    meta: {offline: false},
    images: ['static/one-pagers/starship-flight-15.jpg'],
    rockets: {522: {leo_capacity: 100000}},
    one_pagers: pages,
  });
  const html = renderPage(starship);
  assert.match(html, /100,000 kg/);
  assert.match(html, /<th scope="row">GTO<\/th><td>—/);
  assert.match(html, /src="static\/one-pagers\/starship-flight-15\.jpg"/);
  assert.match(html, /SpaceX\. Official mission photo/);
  const index = renderIndex();
  assert.match(index, /· First launch Apr 20, 2023 · Next flight Jan 2027 \(Flight 17\)/);
});

test('vulcan renders VC6 lift table and Launch Library GTO footnote', () => {
  const vulcan = loadPages().find(p => p.slug === 'vulcan');
  const {renderPage} = load({meta: {offline: false}, images: [], rockets: {479: {leo_capacity: 27200, gto_capacity: 15300}}});
  const html = renderPage(vulcan);
  assert.match(html, /27,200 kg/);
  assert.match(html, /14,500 kg/);
  assert.match(html, /Launch Library: 15,300 kg/);
  assert.match(html, /First launch <a[^>]+>Jan 8, 2024<\/a>/);
  assert.match(html, /U\.S\. Space Force photo/);
  const {renderIndex} = load({meta: {offline: false}, images: [], rockets: {}, one_pagers: loadPages()});
  const index = renderIndex();
  assert.match(index, /· First launch Jan 8, 2024 · Return to flight No date yet/);
});

test('the Updates index shows return-to-flight when next_flight is set', () => {
  const pages = loadPages();
  const ng = pages.find(p => p.slug === 'new-glenn');
  assert.equal(ng.next_flight.kind, 'return_to_flight');
  const terran = pages.find(p => p.slug === 'terran-r');
  assert.equal(terran.next_flight, undefined);
  const {renderIndex} = load({meta: {offline: false}, images: [], rockets: {}, one_pagers: pages});
  const html = renderIndex();
  assert.match(html, /Return to flight Jan 2027 \(Raven-1\)/);
  const terranDebut = html.slice(html.indexOf('terran-r'), html.indexOf('terran-r') + 400);
  assert.doesNotMatch(terranDebut, /Return to flight|Next flight/);
});

test('first-launch sources are plain text when the page is offline', () => {
  const pages = loadPages();
  const {renderIndex} = load({meta: {offline: true}, images: [], rockets: {}, one_pagers: pages});
  const html = renderIndex();
  assert.match(html, /· First launch Jan 16, 2025 · Return to flight Jan 2027 \(Raven-1\)/);
  assert.match(html, /· First launch Late 2026 \(likely 2027\), projected/);
  assert.match(html, /· First launch Q1 2027, projected/);
  assert.doesNotMatch(html, /href="https?:/);
});

test('a rocket with no Launch Library id renders without a footnote', () => {
  const pages = loadPages();
  const blacklift = pages.find(p => p.slug === 'blacklift');
  const bigIron = pages.find(p => p.slug === 'big-iron');
  assert.equal(blacklift.ll2_id, null);
  assert.equal(bigIron.ll2_id, null);
  const {renderPage} = load({
    meta: {offline: false},
    images: [],
    // A populated rocket table must not be consulted for a null id.
    rockets: {138: {leo_capacity: 45000, gto_capacity: 13000}, 526: {leo_capacity: 750}},
  });
  for (const page of [blacklift, bigIron]) {
    const html = renderPage(page);
    assert.match(html, /class="op-photo"|op-photo-missing/);
    assert.match(html, /<th scope="row">LEO<\/th><td>[0-9,]+ kg/);
    assert.match(html, /<th scope="row">GTO<\/th><td>—/);
    assert.match(html, /<th scope="row">GEO<\/th><td>—/);
    assert.match(html, /<th scope="row">TLI<\/th><td>—/);
    assert.doesNotMatch(html, /Launch Library/);
    assert.match(html, /Next launch/);
    assert.match(html, /AI analyst take/);
    assert.match(html, /Market demand/);
    assert.match(html, /First launch/);
    assert.match(html, /no open license/);
    assert.doesNotMatch(html, /CONFLICT:/);
    assert.doesNotMatch(html, /<th[^>]*>Customer/);
  }
});

test('Rocket 4 footnotes Launch Library only where the figures disagree', () => {
  const rocket4 = loadPages().find(p => p.slug === 'astra-rocket-4');
  const {renderPage} = load({meta: {offline: false}, images: [], rockets: {}});
  const html = renderPage(rocket4);
  assert.match(html, /1,000 kg/);
  assert.match(html, /Q1 2027/);
  assert.match(html, /, projected/);
  const table = html.slice(html.indexOf('<table'), html.indexOf('</table>'));
  assert.match(table, /Launch Library: 750 kg/);
  assert.equal((table.match(/Launch Library/g) || []).length, 1);
  assert.match(table, /<th scope="row">GTO<\/th><td>—/);
  assert.doesNotMatch(html, /CONFLICT:/);
  assert.doesNotMatch(html, /DoNotRender/);
});

test('lift table notes do not repeat the cell or Launch Library kg figures', () => {
  const pages = loadPages();
  const {renderLift} = load({meta: {offline: false}, images: [], rockets: {}});
  const rows = {leo: 'LEO', gto: 'GTO', geo: 'GEO', tli: 'TLI'};
  for (const page of pages) {
    const html = renderLift(page);
    const body = html.slice(html.indexOf('<tbody'));
    for (const [orbit, label] of Object.entries(rows)) {
      const cell = page.payloads_kg[orbit];
      const row = new RegExp(`<th scope="row">${label}</th><td>([\\s\\S]*?)</td>`).exec(body);
      assert.ok(row, `${page.slug} ${orbit} row`);
      const td = row[1];
      if (cell.value != null) {
        const kg = Number(cell.value).toLocaleString('en-US') + ' kg';
        const hits = td.match(new RegExp(kg.replace(/,/g, ','), 'g')) || [];
        assert.equal(hits.length, 1, `${page.slug} ${orbit} cell kg should appear once`);
      }
      const ll2 = page.ll2_capacity && page.ll2_capacity[orbit];
      if (cell.value != null && ll2 != null && Number(cell.value) !== Number(ll2)) {
        const ll2kg = Number(ll2).toLocaleString('en-US') + ' kg';
        assert.ok(td.includes(`Launch Library: ${ll2kg}`));
        const note = cell.note || '';
        assert.doesNotMatch(note, new RegExp(ll2kg.replace(/,/g, ',')), `${page.slug} ${orbit} note`);
        assert.doesNotMatch(note, new RegExp(String(ll2)), `${page.slug} ${orbit} note`);
      }
    }
  }
});

test('fairing diagram kinds match published numbers', () => {
  const pages = loadPages();
  const {fairingDiagramKind, fairingProfilePoints} = load({meta: {offline: false}, images: []});
  const kinds = Object.fromEntries(pages.map(p => [p.slug, fairingDiagramKind(p.fairing)]));
  assert.deepEqual(kinds, {
    'new-glenn': 'envelope',
    'terran-r': 'outer',
    neutron: 'envelope',
    nova: 'envelope',
    blacklift: 'text',
    'big-iron': 'outer',
    'astra-rocket-4': 'envelope',
    starship: 'envelope',
    vulcan: 'envelope',
  });
  const nPts = fairingProfilePoints(pages.find(p => p.slug === 'neutron').fairing);
  assert.equal(nPts.length, 6);
  const rocket = pages.find(p => p.slug === 'astra-rocket-4').fairing;
  assert.equal(rocket.ogive_stations.length, 4);
});

test('fairing sections render inline SVG or a text-only note', () => {
  const pages = loadPages();
  const {renderPage, renderFairing, fairingSvg} = load({meta: {offline: false}, images: []});
  const neutronPage = pages.find(p => p.slug === 'neutron');
  const full = renderPage(neutronPage);
  const liftAt = full.indexOf('<h3>Lift mass</h3>');
  const fairAt = full.indexOf('<h3>Fairing</h3>');
  const takeAt = full.indexOf('<h3>AI analyst take</h3>');
  const updatesAt = full.indexOf('<h3>Recent updates</h3>');
  assert.ok(fairAt > liftAt && fairAt < takeAt, 'Fairing sits between lift and AI analyst take');
  assert.ok(takeAt < updatesAt, 'AI analyst take sits above recent updates');
  const blacklift = pages.find(p => p.slug === 'blacklift');
  const ng = pages.find(p => p.slug === 'new-glenn');
  const neutron = pages.find(p => p.slug === 'neutron');
  const tr = pages.find(p => p.slug === 'terran-r');
  const bl = renderFairing(blacklift);
  assert.match(bl, /<h3>Fairing<\/h3>/);
  assert.doesNotMatch(bl, /op-fairing-svg/);
  assert.match(bl, /not published/i);
  const ngHtml = renderFairing(ng);
  assert.match(ngHtml, /October 2018 Payload User/);
  assert.match(ngHtml, /Envelope Ø 6\.35 m/);
  assert.match(ngHtml, /Height 18\.5 m/);
  assert.doesNotMatch(ngHtml, /Cone /);
  const nSvg = fairingSvg(neutron.fairing);
  assert.match(nSvg, /Cylinder 6\.319 m|6\.3187 m|6\.319 m/);
  assert.match(nSvg, /class="op-fairing-env"/);
  assert.match(nSvg, /op-fairing-split/);
  assert.equal((nSvg.match(/op-fairing-shell/g) || []).length, 2);
  const {fairingSymmetricPath, fairingLayout} = load({meta: {offline: false}, images: []});
  const layout = fairingLayout(neutron.fairing, 'envelope');
  const sym = fairingSymmetricPath(layout.envPts, 100, 10, y => 200 - y);
  assert.match(sym, /L 1[0-9]{2}(\.[0-9]+)? /);
  assert.match(sym, /L [0-9]{1,2}(\.[0-9]+)? /);
  const cylText = /op-fairing-dim-label-left[^>]*>Cylinder [\d.]+ m/.exec(nSvg);
  assert.ok(cylText, 'cylinder dimension label on the left');
  assert.match(nSvg, /op-fairing-dim-label-right[^>]*>Height [\d.]+ m/);
  assert.ok(layout.toY(neutron.fairing.total_height_m) >= layout.padT, 'tip inside viewBox');
  const r4 = fairingSvg(pages.find(p => p.slug === 'astra-rocket-4').fairing);
  assert.match(r4, /Envelope Ø 1\.715 m/);
  const ngSvg = fairingSvg(ng.fairing);
  const vb = /viewBox="0 0 ([\d.]+) ([\d.]+)"/.exec(ngSvg);
  assert.ok(vb);
  assert.ok(Number(vb[2]) > 200);
  const trHtml = renderFairing(tr);
  assert.match(trHtml, /Outer Ø 5\.4 m/);
  assert.match(trHtml, /interior envelope/i);
});

test('fairing caption source icons lose hrefs offline', () => {
  const neutron = loadPages().find(p => p.slug === 'neutron');
  const {renderFairing} = load({meta: {offline: true}, images: []});
  const html = renderFairing(neutron);
  assert.match(html, /Payload User Guide/);
  assert.match(html, /aria-label="Source"/);
  assert.doesNotMatch(html, /href="https?:/);
});

test('next launch note cites with source icons, not inline URLs', () => {
  const ng = loadPages().find(p => p.slug === 'new-glenn');
  const {renderPage} = load({meta: {offline: false}, images: [], rockets: {138: {leo_capacity: 45000}}});
  const html = renderPage(ng);
  const block = html.slice(html.indexOf('class="update op-next"'), html.indexOf('</div>', html.indexOf('class="update op-next"')) + 6);
  assert.match(block, /CEO Dave Limp/);
  const note = block.slice(block.indexOf('The January 2027'));
  const noteText = note.slice(0, note.indexOf('<a class="op-src"'));
  assert.doesNotMatch(noteText, /https:\/\//);
  assert.match(block, /class="op-src"/);
  const icons = block.match(/class="op-src"/g) || [];
  assert.ok(icons.length >= 2);
});

test('one-pager JSON prose fields do not embed raw URLs', () => {
  const proseKeys = new Set([
    'take', 'status', 'company_note', 'manifest_total_source', 'manifest_total_note',
    'note', 'text', 'caption', 'outcome', 'booster_reuse',
  ]);
  const skipKeys = new Set(['source_url', 'source_urls', 'url', 'image_url', 'image_alt_urls']);
  const urlRe = /https?:\/\//;
  function walk(obj, keyPath) {
    const hits = [];
    if (Array.isArray(obj)) {
      for (let i = 0; i < obj.length; i++) hits.push(...walk(obj[i], keyPath.concat(String(i))));
    } else if (obj && typeof obj === 'object') {
      for (const [k, v] of Object.entries(obj)) {
        if (skipKeys.has(k)) continue;
        hits.push(...walk(v, keyPath.concat(k)));
      }
    } else if (typeof obj === 'string' && keyPath.length && proseKeys.has(keyPath[keyPath.length - 1]) && urlRe.test(obj)) {
      hits.push(keyPath.join('.'));
    }
    return hits;
  }
  for (const name of fs.readdirSync(path.join(__dirname, '..', 'one-pagers')).filter(f => f.endsWith('.json'))) {
    const data = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'one-pagers', name), 'utf8'));
    const hits = walk(data, []);
    assert.deepEqual(hits, [], `${name} inline URL fields: ${hits.join(', ')}`);
  }
});

test('market demand cites with source icons, not inline URLs', () => {
  const pages = loadPages();
  const neutronPage = pages.find(p => p.slug === 'neutron');
  const {renderPage} = load({meta: {offline: false}, images: [], rockets: {}});
  const html = renderPage(neutronPage);
  const start = html.indexOf('<h3>Market demand</h3>');
  const end = html.indexOf('</div>', html.indexOf('<div class="op-prose">', start));
  const demand = html.slice(start, end);
  assert.match(demand, /class="op-src"/);
  assert.doesNotMatch(demand, />https:\/\//);
});

test('goUpdates always opens the list from analytics or a report', () => {
  const sandbox = {
    DATA: {images: [], meta: {}},
    esc: s => s,
    num: (v, u) => v + u,
    isWebUrl: () => true,
    imgSrc: () => null,
    location: {hash: '#/one-pagers/neutron'},
    document: {title: '', querySelector: () => null},
    localStorage: {getItem: () => '#/one-pagers/neutron', setItem: () => {}},
    $: () => null,
    STORAGE_KEY: 'x',
    DEFAULT_VIEWS: ['a', 'b'],
  };
  vm.createContext(sandbox);
  vm.runInContext(SRC + '; this.__go = goUpdates;', sandbox);
  sandbox.__go();
  assert.equal(sandbox.location.hash, '#/one-pagers');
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
