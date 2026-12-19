"""Load analyst one-pagers and attach them to the shipped dataset.

``one-pagers/<slug>.json`` is the file an editor changes. The build does
not render a separate HTML page for it. ``attach_one_pagers`` copies the
records onto the dataset the dashboard already ships, and interns
``image_url`` into the shared ``images`` list so the offline bundle can
embed the photo the same way it embeds rocket pictures.

Launch Library LEO/GTO on the rocket row, when that launcher id is in
the dataset, is joined in the browser. ``payloads_kg.<orbit>.ll2`` is
only the fallback snapshot for a vehicle that has not flown into the
archive yet. GEO and TLI are not Launch Library fields; they stay in
``value``. ``ll2_id`` may be null when Launch Library has no
configuration (Blacklift, Big Iron): the page still loads, and there
is no row to join and no footnote.

A company ``value`` of null means "no exact kilogram figure was
published", and the page shows an em dash. ``ll2_capacity`` is only a
footnote when it disagrees with a published company figure. A number
without a ``source_url`` is rejected. ``ll2_capacity`` itself is null
when Launch Library has no snapshot.

``first_launch`` is required. ``label`` is the phrase shown beside the
name on the Updates index, ``kind`` is ``actual`` or ``projected``,
``source_url`` is the https page that phrase came from, and ``as_of``
is the ``YYYY-MM-DD`` it was checked.

Optional ``next_flight`` adds a second plain-text phrase on the Updates
index for flown vehicles awaiting their next mission
(``return_to_flight`` or ``next_flight``). ``expected`` on either object is machine-readable sort metadata (not rendered):
``YYYY-MM-DD``, ``YYYY-MM``, ``YYYY-Q1`` through ``YYYY-Q4``, or year-only ``YYYY``
when the label has no month. ``load_pages`` sorts by soonest upcoming flight;
within the same window, more specific ``expected`` values sort before vaguer ones
(day, then month, then quarter, then year-only); no date last; ties by name.

``fairing`` drives the inline SVG after the lift table. Meters only; use
``null`` when unpublished. ``cylinder_steps`` and ``ogive_stations`` are
optional profile overrides (Neutron, Nova Block 2, Rocket 4). Set
``diagram`` to ``"none"`` when no numbers exist (Blacklift). ``sources``
use ``label`` and ``url`` (https). ``sources`` are not stripped in the
offline bundle; the page uses ``meta.offline`` and omits hrefs.

``manifest`` is kept in the file as background for the next edit. The
page does not render it.
"""

import json
import re

from .config import ONE_PAGERS_DIR

_EXPECTED_RE = re.compile(r"^\d{4}(-\d{2}(-\d{2})?|-Q[1-4])?$")
_INLINE_URL_RE = re.compile(r"https?://")

ORBITS = ("leo", "gto", "geo", "tli")


def _require(page, key, path):
    if page.get(key) in (None, ""):
        raise ValueError(f"{path.name}: missing {key}")


def _https(url, path, where):
    if not isinstance(url, str) or not url.startswith("https://"):
        raise ValueError(f"{path.name}: {where} needs an https URL")


_FAIRING_NUMS = (
    "outer_diameter_m",
    "envelope_diameter_m",
    "cylinder_height_m",
    "total_height_m",
    "cone_height_m",
)


def _validate_fairing(page, path):
    fairing = page.get("fairing")
    if not isinstance(fairing, dict):
        raise ValueError(f"{path.name}: fairing object is required")
    caption = fairing.get("caption")
    if not isinstance(caption, str) or not caption.strip():
        raise ValueError(f"{path.name}: fairing.caption is required")
    _validate_date(fairing.get("as_of"), path, "fairing.as_of")
    for key in _FAIRING_NUMS:
        val = fairing.get(key)
        if val is not None and not isinstance(val, (int, float)):
            raise ValueError(f"{path.name}: fairing.{key} must be a number in meters or null")
    for key in ("cylinder_steps", "ogive_stations"):
        arr = fairing.get(key)
        if arr is None:
            continue
        if not isinstance(arr, list):
            raise ValueError(f"{path.name}: fairing.{key} must be a list")
    steps = fairing.get("cylinder_steps") or []
    for i, step in enumerate(steps):
        if not isinstance(step, dict):
            raise ValueError(f"{path.name}: fairing.cylinder_steps[{i}] must be an object")
        for sk in ("diameter_m", "height_m"):
            if not isinstance(step.get(sk), (int, float)):
                raise ValueError(f"{path.name}: fairing.cylinder_steps[{i}].{sk} must be a number")
    og = fairing.get("ogive_stations") or []
    for i, st in enumerate(og):
        if not isinstance(st, dict) or not isinstance(st.get("height_m"), (int, float)):
            raise ValueError(f"{path.name}: fairing.ogive_stations[{i}] needs height_m")
        if st.get("diameter_m") is None and st.get("tip_width_m") is None:
            raise ValueError(f"{path.name}: fairing.ogive_stations[{i}] needs diameter_m or tip_width_m")
    sources = fairing.get("sources")
    if not isinstance(sources, list) or not sources:
        raise ValueError(f"{path.name}: fairing.sources must be a non-empty list")
    for i, src in enumerate(sources):
        if not isinstance(src, dict):
            raise ValueError(f"{path.name}: fairing.sources[{i}] must be an object")
        label = src.get("label")
        if not isinstance(label, str) or not label.strip():
            raise ValueError(f"{path.name}: fairing.sources[{i}] needs label")
        _https(src.get("url"), path, f"fairing.sources[{i}].url")


def _validate_date(as_of, path, where):
    parts = as_of.split("-") if isinstance(as_of, str) else []
    if not (len(parts) == 3 and len(parts[0]) == 4 and all(part.isdigit() for part in parts)):
        raise ValueError(f"{path.name}: {where} must be YYYY-MM-DD")


def _validate_expected(value, path, where):
    if not isinstance(value, str) or not _EXPECTED_RE.match(value):
        raise ValueError(
            f"{path.name}: {where} must be YYYY, YYYY-MM, YYYY-MM-DD, or YYYY-Q1 through YYYY-Q4"
        )


def _reject_inline_urls(text, path, where):
    if isinstance(text, str) and _INLINE_URL_RE.search(text):
        raise ValueError(f"{path.name}: {where} must not contain inline http(s) URLs; use source_urls")


def _validate_prose(page, path):
    """Prose shown on the page (or kept for editors) must not paste raw URLs."""
    for key in ("take", "status", "company_note", "manifest_total_source", "manifest_total_note"):
        _reject_inline_urls(page.get(key), path, key)
    record = page.get("flight_record") or {}
    last = record.get("last_flight") or {}
    _reject_inline_urls(last.get("outcome"), path, "flight_record.last_flight.outcome")
    _reject_inline_urls(record.get("booster_reuse"), path, "flight_record.booster_reuse")
    fairing = page.get("fairing") or {}
    _reject_inline_urls(fairing.get("caption"), path, "fairing.caption")
    nxt = page.get("next_launch") or {}
    _reject_inline_urls(nxt.get("note"), path, "next_launch.note")
    for orbit, cell in (page.get("payloads_kg") or {}).items():
        _reject_inline_urls((cell or {}).get("note"), path, f"payloads_kg.{orbit}.note")
    for i, update in enumerate(page.get("updates") or []):
        _reject_inline_urls((update or {}).get("text"), path, f"updates[{i}].text")
    for i, para in enumerate(page.get("demand_analysis") or []):
        if isinstance(para, dict):
            _reject_inline_urls(para.get("text"), path, f"demand_analysis[{i}].text")
        elif isinstance(para, str):
            _reject_inline_urls(para, path, f"demand_analysis[{i}]")


def _validate_source_urls(urls, path, where):
    if urls is None:
        return
    if not isinstance(urls, list):
        raise ValueError(f"{path.name}: {where} must be a list")
    for j, url in enumerate(urls):
        _https(url, path, f"{where}[{j}]")


def _expected_sort_parts(value):
    """Map expected metadata to (sort_date, precision, name tie-breaker slot).

    precision: 0=day, 1=month, 2=quarter, 3=year-only (larger sorts later at same anchor).
    Year-only labels use end-of-year so month/quarter targets in that year sort first.
    """
    if re.fullmatch(r"\d{4}", value):
        return (f"{value}-12-31", 3)
    quarter = re.fullmatch(r"(\d{4})-Q([1-4])", value)
    if quarter:
        year = quarter.group(1)
        start_month = (int(quarter.group(2)) - 1) * 3 + 1
        return (f"{year}-{start_month:02d}-01", 2)
    if len(value) == 7:
        return (f"{value}-01", 1)
    return (value, 0)


def index_sort_key(page):
    """Soonest upcoming flight first; vague year-only last within the year; no date last; ties by name."""
    name = page.get("name") or ""
    nfl = page.get("next_flight")
    if isinstance(nfl, dict) and nfl.get("expected"):
        d, p = _expected_sort_parts(nfl["expected"])
        return (d, p, name)
    debut = page.get("first_launch") or {}
    if debut.get("kind") == "projected" and debut.get("expected"):
        d, p = _expected_sort_parts(debut["expected"])
        return (d, p, name)
    return ("9999-99-99", 9, name)


def _validate_first_launch(page, path):
    """Index line: label, actual|projected, https source, YYYY-MM-DD as_of."""
    debut = page.get("first_launch")
    if not isinstance(debut, dict):
        raise ValueError(f"{path.name}: first_launch object is required")
    label = debut.get("label")
    if not isinstance(label, str) or not label.strip():
        raise ValueError(f"{path.name}: first_launch.label is required")
    if debut.get("kind") not in ("actual", "projected"):
        raise ValueError(f"{path.name}: first_launch.kind must be 'actual' or 'projected'")
    _https(debut.get("source_url"), path, "first_launch.source_url")
    _validate_date(debut.get("as_of"), path, "first_launch.as_of")
    expected = debut.get("expected")
    if debut.get("kind") == "projected":
        if not expected:
            raise ValueError(f"{path.name}: first_launch.expected is required when kind is projected")
        _validate_expected(expected, path, "first_launch.expected")
    elif expected is not None:
        _validate_expected(expected, path, "first_launch.expected")


def _validate_next_flight(page, path):
    """Optional Updates index line after first launch for flown vehicles awaiting their next trip."""
    nxt = page.get("next_flight")
    if nxt is None:
        return
    if not isinstance(nxt, dict):
        raise ValueError(f"{path.name}: next_flight must be an object or omitted")
    label = nxt.get("label")
    if not isinstance(label, str) or not label.strip():
        raise ValueError(f"{path.name}: next_flight.label is required when next_flight is set")
    if nxt.get("kind") not in ("return_to_flight", "next_flight"):
        raise ValueError(f"{path.name}: next_flight.kind must be 'return_to_flight' or 'next_flight'")
    _https(nxt.get("source_url"), path, "next_flight.source_url")
    _validate_date(nxt.get("as_of"), path, "next_flight.as_of")
    expected = nxt.get("expected")
    if expected is not None:
        _validate_expected(expected, path, "next_flight.expected")


def _validate(page, path):
    for key in ("name", "company", "slug", "status", "updated", "take"):
        _require(page, key, path)
    if page["slug"] != path.stem:
        raise ValueError(f"{path.name}: slug {page['slug']!r} does not match the filename")
    # null is a rocket Launch Library does not list. An omitted id is a
    # mistake; a string id would join the wrong row or none.
    ll2_id = page.get("ll2_id", False)
    if "ll2_id" not in page or not (ll2_id is None or isinstance(ll2_id, int)):
        raise ValueError(f"{path.name}: ll2_id must be an integer launcher configuration id or null")
    _validate_first_launch(page, path)
    _validate_next_flight(page, path)
    _validate_fairing(page, path)
    payloads = page.get("payloads_kg")
    if not isinstance(payloads, dict) or set(payloads) != set(ORBITS):
        raise ValueError(f"{path.name}: payloads_kg must have exactly {', '.join(ORBITS)}")
    for orbit, cell in payloads.items():
        if not isinstance(cell, dict):
            raise ValueError(f"{path.name}: payloads_kg.{orbit} must be an object")
        for num_key in ("value", "ll2"):
            if cell.get(num_key) is not None and not isinstance(cell.get(num_key), int):
                raise ValueError(f"{path.name}: payloads_kg.{orbit}.{num_key} must be an integer kg or null")
        # A company figure has to carry the page it came from. A null
        # value is the em dash (or a Launch Library fallback) and needs
        # a note so the blank is explained rather than looked up.
        if cell.get("value") is not None:
            _https(cell.get("source_url"), path, f"payloads_kg.{orbit}.source_url")
        elif not cell.get("note"):
            raise ValueError(f"{path.name}: payloads_kg.{orbit} is blank and needs a note")
    nxt = page.get("next_launch")
    if not isinstance(nxt, dict):
        raise ValueError(f"{path.name}: next_launch object is required")
    _https(nxt.get("source_url"), path, "next_launch.source_url")
    _validate_source_urls(nxt.get("source_urls"), path, "next_launch.source_urls")
    _validate_source_urls(page.get("manifest_total_source_urls"), path, "manifest_total_source_urls")
    _validate_prose(page, path)
    updates = page.get("updates")
    if not isinstance(updates, list) or not updates:
        raise ValueError(f"{path.name}: updates must be a non-empty list")
    for i, update in enumerate(updates):
        if not isinstance(update, dict) or not update.get("date") or not update.get("text"):
            raise ValueError(f"{path.name}: updates[{i}] needs date and text")
        _https(update.get("source_url"), path, f"updates[{i}].source_url")
    # Prose paragraphs. Each entry is a string or {text, source_urls[]}.
    # Several https citations per paragraph are normal; they render as
    # icon links, not inline URLs. manifest is intentionally not checked.
    analysis = page.get("demand_analysis")
    if not isinstance(analysis, list) or not analysis:
        raise ValueError(f"{path.name}: demand_analysis must be a non-empty list of paragraphs")
    for i, para in enumerate(analysis):
        if isinstance(para, str):
            if not para.strip():
                raise ValueError(f"{path.name}: demand_analysis[{i}] must be a paragraph")
            continue
        if not isinstance(para, dict) or not str(para.get("text") or "").strip():
            raise ValueError(f"{path.name}: demand_analysis[{i}] needs text")
        urls = para.get("source_urls")
        if urls is not None:
            if not isinstance(urls, list):
                raise ValueError(f"{path.name}: demand_analysis[{i}].source_urls must be a list")
            for j, url in enumerate(urls):
                _https(url, path, f"demand_analysis[{i}].source_urls[{j}]")
        if para.get("source_url"):
            _https(para.get("source_url"), path, f"demand_analysis[{i}].source_url")


def load_pages():
    """Validated one-pager records, updates newest-first, index order applied."""
    if not ONE_PAGERS_DIR.is_dir():
        return []
    pages = []
    for path in sorted(ONE_PAGERS_DIR.glob("*.json")):
        try:
            page = json.loads(path.read_text(encoding="utf-8"))
        except json.JSONDecodeError as e:
            raise ValueError(f"{path.name}: {e}") from e
        if not isinstance(page, dict):
            raise ValueError(f"{path.name}: expected an object")
        _validate(page, path)
        # YYYY-MM-DD sorts chronologically. Stable, so two notes on the
        # same day keep the order the editor wrote.
        page["updates"] = sorted(page["updates"], key=lambda u: u.get("date") or "", reverse=True)
        pages.append(page)
    pages.sort(key=index_sort_key)
    return pages


def attach_one_pagers(dataset):
    """Copy one-pagers onto ``dataset`` and intern each ``image_url``.

    The content files keep ``image_url`` because that is what an editor
    pastes. The shipped record stores ``image`` as an index into
    ``dataset['images']``, matching every other photo on the site, and
    drops the raw URL so the offline scrub does not have a second copy
    to miss. Rockets already in the dataset still prefer the rocket
    row's image at render time; this index is the fallback for vehicles
    that have no launches yet.
    """
    images = dataset.setdefault("images", [])
    index = {url: i for i, url in enumerate(images) if url}
    pages = []
    for src in load_pages():
        page = dict(src)
        url = page.pop("image_url", None)
        if url:
            if url not in index:
                index[url] = len(images)
                images.append(url)
            page["image"] = index[url]
        pages.append(page)
    # Always present, even when the directory is empty, so the front
    # end can tell "no watchlist" from "this build forgot the key".
    dataset["one_pagers"] = pages
    return dataset
