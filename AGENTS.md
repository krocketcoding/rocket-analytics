# Agent notes

Before committing, run the full test suite and make sure it passes:
`python -m unittest discover tests` and `node --test` — the same suites CI
runs. `node --test` reads `site/index.html`, so run `python main.py` first
if no build exists yet.

## Comments

- Explain the *why*, not the *what*: non-obvious data shapes, format
  conventions (with a concrete example), edge cases, and API quirks.
  A reader new to the codebase should follow the data flow without
  guesswork. Skip comments that restate the code.
- Jinja comments use `{# ... #}` so they don't reach the rendered HTML.

## Style

- Wrap Python and prose at ~120 characters; never split links, code
  spans, or hyphenated words across a line break.

## README

- Describe purpose, not mechanism — don't duplicate in-file docstrings.
- Keep path references (e.g. constants in `pipeline/config.py`), module
  names, and usage examples matching the actual code when refactoring.

## Naming

- The build produces two outputs; qualify "bundle" wording as the
  *offline* build (`pipeline/offline_bundle.py`, `OFFLINE_FILE`).
- Directories use kebab case (`launch-archive/`, `image-cache/`).

## Launch data

- `build` never writes `launch-archive/`; `update-archive` never writes
  `launch-cache.json`. (The README documents the merge rules.)
- Slim archive records use `{"id": N}` entity refs — rehydrate before
  passing to `dataset.py`.
- Network access only happens via `build --fetch` and `update-archive`;
  plain `main.py`/`build` is always offline.
- Crawl/sweep state lives in `launch-archive/meta.json` (`complete`,
  `resume_net`) and `sweep.json` — respect these when touching fetch or
  save logic.

## Front end

- `static/*.js` are classic scripts sharing one global scope, loaded in
  `JS_FILES` order from `pipeline/config.py`. A new file must be added
  there; `tests/scripts.test.js` catches top-level name collisions.
- Online scripts load with `defer`; the offline build's inline scripts
  must stay at the END of `<body>` to run after the `data` block.
- Image fields are indices into `DATA.images`; resolve with `imgSrc(i)`
  and skip `null` slots (offline unembedded images) — never test the index.

## Verifying changes

- `python main.py` is an offline smoke test, safe to run repeatedly.
  `python main.py build --fetch` exercises the API path; `update-archive`
  writes `launch-archive/`.
- `node --check` each edited `static/*.js` file.
- After touching the offline build, check `site/rocket-analytics-offline.html`'s
  `images` list: embedded entries are `data:` URIs, the rest `null`.
- Delete `image-cache/` to force processed images to be refetched.
