# One-pagers

Analyst summaries for rockets on the watchlist. One JSON file per rocket, named `one-pagers/<slug>.json`.
A later change to a rocket should be a pull request that edits that file and leaves the page code alone.

The build copies these records into the dataset (`pipeline/one_pagers.py`). The dashboard opens them at
`#/one-pagers` and `#/one-pagers/<slug>`. Nothing under `site/one-pagers/` is generated.

The page is a summary, not a second Launch Library. It shows a photo, a four-orbit lift-mass table, fairing
when published, the `take` block as **AI analyst take**, then dated updates with the next launch kept at the
top of that section, then `demand_analysis`. It does not
list booked flights. `manifest` stays in the file as background and is not rendered.

## Fields

```json
{
  "name": "Neutron",
  "company": "Rocket Lab",
  "slug": "neutron",
  "ll2_id": 476,
  "status": "in development",
  "order": 3,
  "updated": "2026-11-29",
  "first_launch": {
    "label": "2027 (no date yet)",
    "kind": "projected",
    "expected": "2027-01",
    "source_url": "https://example.com/debut",
    "as_of": "2026-12-05"
  },
  "next_flight": {
    "label": "Jan 2027 (Blue Ring-1)",
    "kind": "return_to_flight",
    "expected": "2027-01",
    "source_url": "https://example.com/rtf",
    "as_of": "2026-12-05"
  },
  "image_url": "https://example.com/neutron.jpg",
  "image_credit": "Rocket Lab. Company image; no open license stated.",
  "payloads_kg": {
    "leo": {"value": 13000, "source_url": "https://example.com/specs", "note": "Up to 13,000 kg."},
    "gto": {"value": null, "source_url": null, "note": "Not published."},
    "geo": {"value": null, "source_url": null, "note": "Not published."},
    "tli": {"value": null, "source_url": null, "note": "Not published."}
  },
  "ll2_capacity": {"leo": 15000, "gto": null, "source_url": "https://ll.thespacedevs.com/2.2.0/config/launcher/476/"},
  "next_launch": {
    "name": "Maiden flight",
    "net": null,
    "net_precision": "Year (NET 2027)",
    "payload": null,
    "source_url": "https://example.com/debut",
    "note": "No payload has been named."
  },
  "take": "Two or three sentences.",
  "updates": [
    {"date": "2026-11-09", "text": "What happened.",
     "source_url": "https://example.com/news", "source_label": "Rocket Lab"}
  ],
  "demand_analysis": [
    {
      "text": "One paragraph without raw URLs in the prose.",
      "source_urls": ["https://example.com/news"]
    }
  ]
}
```

- `slug` matches the filename. `order` is the watchlist sequence.
- `ll2_id` is the Launch Library 2 launcher configuration id, or `null` when Launch Library has no
  configuration. A null id is not an error. The page has no launcher row to join and shows no Launch Library
  footnote.
- `first_launch` is shown beside the name on the Updates index and under the title on the rocket page.
  `label` is the words (`Jan 16, 2025`, `Late 2026 (likely 2027)`). `kind` is `actual` or `projected`; only a
  projected debut adds the word "projected". `source_url` is the https page the label came from; the rocket
  report links `label` to it. The Updates index shows the label as plain text. `as_of` is the `YYYY-MM-DD` the
  label was checked. The offline bundle drops `source_url` and keeps the words. Optional `expected` is machine-readable
  sort metadata (`YYYY-MM-DD`, `YYYY-MM`, `YYYY-Q1` through `YYYY-Q4`, or year-only `YYYY` when the label names a year
  but no month): the earliest realistic date the `label` implies (for projected debuts, required). It is not shown on the
  page.
- `next_flight` is optional. Use it on the Updates index only, after `first_launch`, for vehicles that have
  already flown and are grounded or recovering (omit or leave absent for unflown rockets). `label` is the phrase
  (`Jan 2027 (Blue Ring-1)`). `kind` is `return_to_flight` or `next_flight` and sets the prefix words. Same
  `source_url` and `as_of` rules as `first_launch`. Optional `expected` sorts the Updates index when ULA or another
  source has published a realistic month; omit it when the label is "no date yet" and grounded vehicles sort last. The
  index shows plain text; the rocket report does not render `next_flight` yet. The build orders watchlist rockets
  soonest upcoming flight first (`next_flight.expected`, else projected `first_launch.expected`, else last). At the same
  calendar window, more specific `expected` values sort before vaguer ones (day, then month, then quarter, then
  year-only). Ties break alphabetically by name.
- `image_credit` is the optional photo credit under the picture. Company renders often have no open license;
  keep the credit with the URL.
- `payloads_kg` has `leo`, `gto`, `geo`, and `tli`. `value` is the company figure in kilograms, or `null`.
  A non-null `value` needs `source_url`. A null `value` needs `note`. The table shows an em dash for null.
  It does not fill the cell from Launch Library. `note` is one short context line only (reusable vs
  expendable, stage caveat, unit ambiguity): do not repeat the cell kilograms or Launch Library's figure.
- `ll2_capacity` is Launch Library's LEO and GTO snapshot. When it disagrees with a company figure, the page
  adds `Launch Library: N kg` under the cell. A later launch in the dataset replaces the snapshot with the live
  row. GEO and TLI are not Launch Library fields.
- `fairing` drives the Fairing section after the lift table. Dimensions are meters; use `null` when the company
  did not publish a figure. `outer_diameter_m`, `envelope_diameter_m`, `cylinder_height_m`, `total_height_m`, and
  `cone_height_m` are the published scalars. Optional `cylinder_steps` (Neutron stepped cylinder) and
  `ogive_stations` (Nova Block 2, Rocket 4 nose profile) trace the usable envelope in the inline SVG.
  `generic_cone` means only total height and envelope diameter are known (draw an undimensioned nose sketch).
  `outer_only` means only a shell diameter is published (Terran R, Big Iron). `diagram: "none"` skips the SVG
  when nothing is published (Blacklift). `caption` is the short basis line under the diagram, and `sources` is a
  list of `{label, url}` entries shown as source icons (`url` is https).
- `next_launch.net_precision` is the words to show (`Month (January 2027)`). Do not rely on `net`: a month
  is often stored as the last day of that month, and the page must not present that as a real day.
  Optional `next_launch.note` is short prose after the payload line; do not paste raw URLs into `note`.
  Put extra citations in `next_launch.source_urls` (https list) and the page appends source icons, same
  as market-demand paragraphs. `source_url` stays the primary launcher listing or company page for the
  "Source" cite under the block.
- `updates` use `YYYY-MM-DD`, or `YYYY-MM` when the day was not published. The build sorts newest first.
- `take` is the short analyst note. `demand_analysis` is the market-demand prose: each paragraph is
  `{"text": "...", "source_urls": ["https://..."]}` (several icons per paragraph are fine). Do not
  paste raw URLs into `text`. `manifest` is not shown. No other prose field (`take`, `status`,
  `updates[].text`, lift `note`, fairing `caption`, `manifest_total_source`, and similar) should contain
  `http://` or `https://`; use structured URL fields (`source_urls`, `manifest_total_source_urls`, and so on).

Every `source_url` is `https`. The offline bundle drops citation URL fields and keeps the words.

`image_url` is normally `https://…`. For sources that block hotlinking in the offline bundle, commit a file under
`static/one-pagers/` and set `image_url` to that repo-relative path (for example `static/one-pagers/starship-flight-15.jpg`).
