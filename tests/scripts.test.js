// Guards against top-level name collisions across the classic scripts.
// They share one global scope — the offline build literally
// concatenates them — so a duplicate top-level const/let in two files is
// a SyntaxError that `node --check` on each file alone never sees.
// Compiling the concatenation with vm.Script surfaces it without running
// any code. A duplicate `function` isn't a SyntaxError — the later one
// silently replaces the earlier (that bug emptied the modal's Updates
// tab), so the second test walks declarations instead. Redeclaration
// errors don't depend on file order, but the list comes from the built
// page's <script defer src> tags anyway so the checks cover exactly what
// the browser loads (and a file missing from JS_FILES isn't flagged).
// Requires a prior `python main.py`.
// Run from the repo root with: node --test

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.join(__dirname, '..');
const HTML = path.join(ROOT, 'site', 'index.html');

// Srcs are relative to site/ ("static/app.js?v=…"); the repo's static/
// has the same layout, so read the current sources, not the build copy.
// External scripts (the opt-in Umami tracker) aren't repo files — the
// collision checks only cover what the build copies from static/.
const scriptSrcs = () => [...fs.readFileSync(HTML, 'utf8')
  .matchAll(/<script defer src="([^"?]+)/g)]
  .map(m => m[1])
  .filter(src => !src.includes('://'));

test('concatenated scripts compile', t => {
  if (!fs.existsSync(HTML)) return t.skip('requires site/index.html — run python main.py first');
  const srcs = scriptSrcs();
  assert.ok(srcs.length, 'no <script defer src> tags found in site/index.html');
  const bundle = srcs.map(src => fs.readFileSync(path.join(ROOT, src), 'utf8')).join('\n');
  assert.doesNotThrow(() => new vm.Script(bundle, {filename: 'bundle.js'}));
});

// Top-level declarations sit at column 0 and declare one name each —
// the scripts use no multi-declarator or destructured top-level
// statements. Duplicate const/let/class also trip the compile test;
// the walk exists to name every collision, function or not.
test('no top-level name is declared in two scripts', t => {
  if (!fs.existsSync(HTML)) return t.skip('requires site/index.html — run python main.py first');
  const declared = new Map();
  for (const src of scriptSrcs()) {
    for (const m of fs.readFileSync(path.join(ROOT, src), 'utf8')
      .matchAll(/^(?:const|let|var|class|(?:async )?function)\s*\*?\s*([A-Za-z_$][\w$]*)/gm)) {
      const files = declared.get(m[1]) ?? [];
      files.push(src);
      declared.set(m[1], files);
    }
  }
  const dupes = [...declared].filter(([, files]) => files.length > 1)
    .map(([name, files]) => `${name} (${files.join(', ')})`);
  assert.deepEqual(dupes, []);
});
