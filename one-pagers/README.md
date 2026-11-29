# One-pagers

Analyst summaries for rockets on the watchlist. One JSON file per rocket, named `one-pagers/<slug>.json`.
A later change to a rocket should be a pull request that edits that file and leaves the page code alone.

The build copies these records into the dataset (`pipeline/one_pagers.py`). The dashboard opens them at
`#/one-pagers` and `#/one-pagers/<slug>`. Nothing under `site/one-pagers/` is generated.

The page is a summary, not a second Launch Library. It shows a photo, a four-orbit lift-mass table, dated
updates with the next launch kept at the top of that section, and a short written demand note. It does not
list upcoming launches or booked flights row by row. Say who is buying, and what is public, in `demand`.

## Fields

```json
{
  "name": "Neutron",
  "company": "Rocket Lab",
  "slug": "neutron",
  "ll2_id": 476,
  "status": "In development",
  "status_kind": "development",
  "order": 3,
  "updated": "2026-11-09",
  "image_url": "https://example.com/neutron.jpg",
  "payloads_kg": {
    "leo": {"value": 13000, "ll2": 15000, "source_url": "https://example.com/specs", "note": "Up to 13,000 kg."},
    "gto": {"value": null, "ll2": null, "source_url": null, "note": "Not published."},
    "geo": {"value": null, "ll2": null, "source_url": null, "note": "Not published."},
    "tli": {"value": null, "ll2": null, "source_url": null, "note": "Not published."}
  },
  "next_launch": {
    "when": "2027",
    "payload": null,
    "source_url": "https://example.com/debut",
    "note": "No payload has been named."
  },
  "updates": [
    {"date": "2026-11-09", "text": "What happened, in one paragraph.", "source_url": "https://example.com/news"}
  ],
  "demand": [
    {"text": "One claim, or one cluster of claims, from a single source.", "source_url": "https://example.com/news"}
  ]
}
```

- `slug` matches the filename. `status_kind` is `development`, `limited`, or `operational`. `order` is the watchlist
  sequence.
- `ll2_id` is the Launch Library launcher configuration id. When that rocket is in the built dataset, its photo
  and its `leo_capacity` / `gto_capacity` are used live. `image_url` is the fallback photo for a vehicle with no
  launches in the archive yet.
- `payloads_kg` has `leo`, `gto`, `geo`, and `tli`. `value` is the company figure in kilograms, or `null` when no
  exact figure is published. Do not guess. A non-null `value` needs `source_url`. A null `value` needs `note`
  (for example `Not published.`).
- `ll2` is a snapshot of Launch Library's LEO or GTO kilogram figure for rockets not in the archive yet. `null`
  when Launch Library has no figure. GEO and TLI stay `null` here; Launch Library does not publish them. If the
  rocket later appears in the dataset, the live row replaces this snapshot. When the company figure and Launch
  Library differ, the page shows the company figure and notes the Launch Library number.
- `next_launch.when` is the words you want shown (`January 2027`, `Late 2026`), not a made-up day. `payload` is
  `null` when unpublished. The note should say so.
- `updates` are dated `YYYY-MM-DD`. The build sorts them newest first. Each one needs `source_url`.
- `demand` is the order-book analysis: one paragraph per source, so a claim stays attached to the page it came
  from. Name customers and mission counts in the prose. Do not add a flight-by-flight list.

Every `source_url` is `https`. The offline bundle drops those URLs and keeps the words, same as it drops other
remote links.
