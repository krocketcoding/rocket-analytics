// Shared vm-sandbox loader for the classic scripts under static/: the
// *.test.js files run subsets of them in isolated contexts with stub
// globals, then pull the bindings under test out of this.__x.

const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const DIR = path.join(__dirname, '..', 'static');

// Runs `files` (static/ basenames, concatenated in the given order)
// inside `sandbox`, then returns the object literal built from
// `exportsBody` — a comma list of shorthand names and getters, e.g.
// 'renderPage, renderIndex'.
function loadScripts(files, sandbox, exportsBody) {
  vm.createContext(sandbox);
  const src = files.map(f => fs.readFileSync(path.join(DIR, f), 'utf8'))
    .join('\n');
  vm.runInContext(src + '\nthis.__x = {' + exportsBody + '};', sandbox);
  return sandbox.__x;
}

// Values returned from the vm carry sandbox-realm prototypes that
// assert/strict's deepEqual rejects — normalize via JSON round-trip.
const norm = v => JSON.parse(JSON.stringify(v));

// Minimal Chart.js stand-in: records the constructor's config and
// satisfies the view contract's update/resize/destroy calls.
function stubChart() {
  function Chart(canvas, config) {
    this.canvas = canvas;
    this.data = config.data;
    this.options = config.options;
  }
  Chart.defaults = {};
  Chart.prototype.update = function () {};
  Chart.prototype.resize = function () {};
  Chart.prototype.destroy = function () {};
  return Chart;
}

module.exports = {loadScripts, norm, stubChart};
