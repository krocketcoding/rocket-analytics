"""One-pager content and the dataset join.

The JSON files are the thing an editor changes, so these tests pin the
shape the page code reads: four orbits, a source on every company
figure, sourced updates and demand paragraphs, and a photo index even
when the rocket has no row in the launch dataset.
"""

import copy
import json
import unittest
from pathlib import Path
from unittest import mock

from pipeline.offline_bundle import offline_dataset
from pipeline.config import ONE_PAGERS_DIR
from pipeline.one_pagers import (
    _INLINE_URL_RE,
    _validate,
    attach_one_pagers,
    index_sort_key,
    _expected_sort_parts,
    load_pages,
)


class ValidatorCharacterizationTest(unittest.TestCase):
    """Pin current invalid-input behavior before consolidating validator scaffolding."""

    def setUp(self):
        self.path = Path("starship.json")
        self.page = json.loads((ONE_PAGERS_DIR / self.path).read_text(encoding="utf-8"))

    def assert_invalid(self, edit, message):
        page = copy.deepcopy(self.page)
        edit(page)
        with self.assertRaises(ValueError) as cm:
            _validate(page, self.path)
        self.assertEqual(str(cm.exception), f"starship.json: {message}")

    def test_projected_first_launch_requires_expected(self):
        def edit(page):
            page["first_launch"]["kind"] = "projected"
        self.assert_invalid(edit, "first_launch.expected is required when kind is projected")

    def test_first_launch_kind_vocabulary(self):
        def edit(page):
            page["first_launch"]["kind"] = "next_flight"
        self.assert_invalid(edit, "first_launch.kind must be 'actual' or 'projected'")

    def test_next_flight_label_required(self):
        def edit(page):
            page["next_flight"]["label"] = ""
        self.assert_invalid(edit, "next_flight.label is required when next_flight is set")

    def test_next_flight_kind_vocabulary(self):
        def edit(page):
            page["next_flight"]["kind"] = "projected"
        self.assert_invalid(edit, "next_flight.kind must be 'return_to_flight' or 'next_flight'")

    def test_next_flight_expected_format(self):
        def edit(page):
            page["next_flight"]["expected"] = "soon"
        self.assert_invalid(
            edit,
            "next_flight.expected must be YYYY, YYYY-MM, YYYY-MM-DD, or YYYY-Q1 through YYYY-Q4",
        )

    def test_demand_source_urls_must_be_a_list(self):
        def edit(page):
            page["demand_analysis"][0]["source_urls"] = "https://example.com"
        self.assert_invalid(edit, "demand_analysis[0].source_urls must be a list")

    def test_demand_source_urls_entries_are_https(self):
        def edit(page):
            page["demand_analysis"][0]["source_urls"] = ["http://example.com"]
        self.assert_invalid(edit, "demand_analysis[0].source_urls[0] needs an https URL")


class OnePagerContentTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.pages = {p["slug"]: p for p in load_pages()}

    def test_the_watchlist_rockets(self):
        self.assertEqual(list(self.pages), [
            "new-glenn", "starship", "nova", "astra-rocket-4", "neutron", "terran-r",
            "blacklift", "big-iron", "vulcan",
        ])
        self.assertEqual(self.pages["nova"]["company"], "Stoke Space")
        self.assertEqual(self.pages["nova"]["ll2_id"], 533)
        self.assertEqual(self.pages["terran-r"]["ll2_id"], 482)
        self.assertEqual(self.pages["astra-rocket-4"]["ll2_id"], 526)
        self.assertEqual(self.pages["blacklift"]["company"], "AST SpaceMobile")
        self.assertEqual(self.pages["big-iron"]["company"], "Cowboy Space")
        # Terran 1 (configuration 180) is a different rocket.
        self.assertNotIn(180, {p["ll2_id"] for p in self.pages.values()})

    def test_missing_launch_library_id_is_valid(self):
        # Blacklift and Big Iron are not in Launch Library. null must load,
        # and must not carry a capacity snapshot that could become a footnote.
        for slug in ("blacklift", "big-iron"):
            page = self.pages[slug]
            self.assertIsNone(page["ll2_id"])
            self.assertIsNone(page["ll2_capacity"])
        rocket4 = self.pages["astra-rocket-4"]
        self.assertEqual(rocket4["payloads_kg"]["leo"]["value"], 1000)
        self.assertEqual(rocket4["ll2_capacity"]["leo"], 750)
        for orbit in ("gto", "geo", "tli"):
            self.assertIsNone(rocket4["payloads_kg"][orbit]["value"])

    def test_index_sorted_by_upcoming_flight(self):
        slugs = [p["slug"] for p in load_pages()]
        self.assertEqual(slugs, [
            "new-glenn", "starship", "nova", "astra-rocket-4", "neutron", "terran-r",
            "blacklift", "big-iron", "vulcan",
        ])
        keys = {p["slug"]: index_sort_key(p) for p in load_pages()}
        self.assertEqual(keys["starship"][:2], ("2027-01-01", 1))
        self.assertEqual(keys["new-glenn"][:2], ("2027-01-01", 1))
        self.assertEqual(keys["neutron"][:2], ("2027-12-31", 3))
        self.assertEqual(keys["terran-r"][:2], ("2027-12-31", 3))
        self.assertEqual(keys["blacklift"][:2], ("2028-10-01", 1))
        self.assertEqual(keys["big-iron"][:2], ("2028-12-01", 1))
        self.assertEqual(keys["vulcan"][0], "9999-99-99")

    def test_year_only_expected_sorts_after_specific_month(self):
        jan_rtf = {
            "name": "New Glenn",
            "next_flight": {"expected": "2027-01"},
            "first_launch": {"kind": "actual"},
        }
        year_only = {
            "name": "Neutron",
            "first_launch": {"kind": "projected", "expected": "2027"},
        }
        self.assertLess(index_sort_key(jan_rtf), index_sort_key(year_only))
        self.assertEqual(_expected_sort_parts("2027"), ("2027-12-31", 3))
        self.assertEqual(_expected_sort_parts("2027-01"), ("2027-01-01", 1))
        self.assertEqual(_expected_sort_parts("2027-Q1"), ("2027-01-01", 2))

    def test_month_expected_sorts_before_quarter_at_same_anchor(self):
        jan = {
            "name": "Starship",
            "next_flight": {"expected": "2027-01"},
            "first_launch": {"kind": "actual"},
        }
        q1 = {
            "name": "Rocket 4",
            "first_launch": {"kind": "projected", "expected": "2027-Q1"},
        }
        self.assertLess(index_sort_key(jan), index_sort_key(q1))
        self.assertLess(_expected_sort_parts("2027-01")[1], _expected_sort_parts("2027-Q1")[1])

    def test_starship_v3_lift_and_dated_next_flight(self):
        ship = self.pages["starship"]
        self.assertEqual(ship["ll2_id"], 522)
        self.assertEqual(ship["payloads_kg"]["leo"]["value"], 100000)
        self.assertIsNone(ship["payloads_kg"]["gto"]["value"])
        self.assertEqual(ship["flight_record"]["flights"], 16)
        nxt = ship["next_flight"]
        self.assertEqual(nxt["kind"], "next_flight")
        self.assertEqual(nxt["label"], "Jan 2027 (Flight 17)")
        self.assertEqual(nxt["expected"], "2027-01")
        self.assertEqual(nxt["as_of"], "2026-12-24")
        self.assertEqual(len(ship["next_launch"]["source_urls"]), 6)
        self.assertTrue(ship["image_url"].startswith("static/one-pagers/"))

    def test_projected_first_launch_requires_expected(self):
        for slug, page in self.pages.items():
            fl = page["first_launch"]
            if fl["kind"] == "projected":
                self.assertRegex(fl["expected"], r"^\d{4}(-\d{2}(-\d{2})?|-Q[1-4])?$", slug)

    def test_new_glenn_next_flight_for_index(self):
        ng = self.pages["new-glenn"]
        nxt = ng["next_flight"]
        self.assertEqual(nxt["label"], "Jan 2027 (Raven-1)")
        self.assertEqual(nxt["kind"], "return_to_flight")
        self.assertTrue(nxt["source_url"].startswith("https://"))
        self.assertEqual(nxt["as_of"], "2026-12-17")
        for slug in ("terran-r", "neutron", "nova", "blacklift", "big-iron", "astra-rocket-4"):
            self.assertNotIn("next_flight", self.pages[slug])
        self.assertEqual(self.pages["starship"]["next_flight"]["kind"], "next_flight")
        vulcan = self.pages["vulcan"]
        self.assertEqual(vulcan["next_flight"]["label"], "No date yet")
        self.assertNotIn("expected", vulcan["next_flight"])

    def test_vulcan_vc6_lift_and_ll2_gto_footnote(self):
        v = self.pages["vulcan"]
        self.assertEqual(v["ll2_id"], 479)
        self.assertEqual(v["first_launch"]["label"], "Jan 8, 2024")
        self.assertEqual(v["payloads_kg"]["leo"]["value"], 27200)
        self.assertEqual(v["payloads_kg"]["gto"]["value"], 14500)
        self.assertEqual(v["ll2_capacity"]["gto"], 15300)
        self.assertEqual(v["flight_record"]["flights"], 5)

    def test_first_launch_labels(self):
        expected = {
            "new-glenn": ("Jan 16, 2025", "actual"),
            "terran-r": ("2027 (no date yet)", "projected"),
            "neutron": ("2027 (no date yet)", "projected"),
            "nova": ("Early 2027", "projected"),
            "blacklift": ("Late 2028", "projected"),
            "big-iron": ("Dec 2028", "projected"),
            "astra-rocket-4": ("Q1 2027", "projected"),
            "starship": ("Apr 20, 2023", "actual"),
            "vulcan": ("Jan 8, 2024", "actual"),
        }
        self.assertEqual(set(expected), set(self.pages))
        for slug, (label, kind) in expected.items():
            debut = self.pages[slug]["first_launch"]
            self.assertEqual(debut["label"], label)
            self.assertEqual(debut["kind"], kind)
            self.assertTrue(debut["source_url"].startswith("https://"))
            if slug == "terran-r":
                expected_as_of = "2026-12-24"
            elif slug == "nova":
                expected_as_of = "2026-12-17"
            elif slug in ("new-glenn", "starship"):
                expected_as_of = "2026-12-08"
            else:
                expected_as_of = "2026-12-05"
            self.assertEqual(debut["as_of"], expected_as_of)

    def test_every_page_has_fairing_data(self):
        for slug, page in self.pages.items():
            f = page["fairing"]
            self.assertIsInstance(f.get("caption"), str)
            self.assertTrue(f["caption"].strip())
            self.assertEqual(f.get("as_of"), "2026-12-05")
            self.assertGreaterEqual(len(f.get("sources") or []), 1)
            for src in f["sources"]:
                self.assertTrue(src["url"].startswith("https://"))
        ng = self.pages["new-glenn"]["fairing"]
        self.assertEqual(ng["envelope_diameter_m"], 6.35)
        self.assertEqual(ng["total_height_m"], 18.5)
        self.assertTrue(ng.get("generic_cone"))
        neutron = self.pages["neutron"]["fairing"]
        self.assertEqual(len(neutron["cylinder_steps"]), 2)
        self.assertEqual(neutron["cylinder_steps"][0]["diameter_m"], 4.7915)
        nova = self.pages["nova"]["fairing"]
        self.assertIn("Pathfinder", nova["caption"])
        self.assertIn("Block 2", nova["caption"])
        self.assertEqual(self.pages["blacklift"]["fairing"].get("diagram"), "none")
        self.assertIsNone(self.pages["blacklift"]["fairing"]["envelope_diameter_m"])
        self.assertTrue(self.pages["terran-r"]["fairing"].get("outer_only"))
        self.assertTrue(self.pages["big-iron"]["fairing"].get("outer_only"))

    def test_new_pages_keep_photo_credits_and_drop_draft_markers(self):
        for slug in ("blacklift", "big-iron", "astra-rocket-4"):
            page = self.pages[slug]
            self.assertIn("no open license", page["image_credit"].lower())
            self.assertTrue(page["image_url"].startswith("https://"))
            blob = json.dumps({
                "take": page["take"],
                "status": page["status"],
                "updates": [u["text"] for u in page["updates"]],
                "demand": page["demand_analysis"],
                "notes": [c.get("note") for c in page["payloads_kg"].values()],
                "next": page["next_launch"].get("note"),
                "credit": page["image_credit"],
            })
            for marker in ("CONFLICT:", "TODO", "FIXME", "I could not"):
                self.assertNotIn(marker, blob, slug)

    def test_neutron_order_book_names_the_published_subset(self):
        def demand_text(paras):
            out = []
            for p in paras:
                if isinstance(p, str):
                    out.append(p)
                else:
                    out.append(p.get("text") or "")
            return " ".join(out)

        text = demand_text(self.pages["neutron"]["demand_analysis"])
        for needle in ("16 missions", "ICEYE", "Muon Space", "Starcloud",
                       "Kepler", "SB-AMTI", "$515", "$70", "$55"):
            self.assertIn(needle, text)
        self.assertIn("have not been itemized", text)
        leo = self.pages["neutron"]["payloads_kg"]["leo"]
        self.assertEqual(leo["value"], 13000)
        self.assertEqual(self.pages["neutron"]["ll2_capacity"]["leo"], 15000)
        for orbit in ("gto", "geo", "tli"):
            self.assertIsNone(self.pages["neutron"]["payloads_kg"][orbit]["value"])

    def test_company_figures_and_the_blanks_the_research_left(self):
        ng = self.pages["new-glenn"]
        self.assertIn("GS3", ng["payloads_kg"]["geo"]["note"])
        self.assertIn("GS3", ng["payloads_kg"]["tli"]["note"])
        self.assertIn("CNBC", ng["next_launch"]["note"])
        self.assertIsNone(self.pages["nova"]["payloads_kg"]["gto"]["value"])
        self.assertIn("unsupported", self.pages["nova"]["payloads_kg"]["gto"]["note"])
        self.assertEqual(self.pages["terran-r"]["payloads_kg"]["leo"]["value"], 23500)
        self.assertIn("33,500", self.pages["terran-r"]["payloads_kg"]["leo"]["note"])
        self.assertIn("1,500 kg to Mars", self.pages["neutron"]["payloads_kg"]["tli"]["note"])

    def test_prose_fields_have_no_inline_urls(self):
        prose_keys = {
            "take",
            "status",
            "company_note",
            "manifest_total_source",
            "manifest_total_note",
            "note",
            "text",
            "caption",
            "outcome",
            "booster_reuse",
        }
        for slug, page in self.pages.items():
            path = ONE_PAGERS_DIR / f"{slug}.json"
            data = json.loads(path.read_text(encoding="utf-8"))

            def at_prose(key_path):
                return key_path and key_path[-1] in prose_keys

            def walk(obj, key_path):
                if isinstance(obj, dict):
                    for k, v in obj.items():
                        if k in ("source_url", "source_urls", "url", "image_url", "image_alt_urls"):
                            continue
                        yield from walk(v, key_path + (k,))
                elif isinstance(obj, list):
                    for i, v in enumerate(obj):
                        yield from walk(v, key_path + (str(i),))
                elif isinstance(obj, str) and at_prose(key_path) and _INLINE_URL_RE.search(obj):
                    yield ".".join(key_path)

            hits = list(walk(data, ()))
            self.assertEqual(hits, [], f"{slug} inline URL in: {hits}")

    def test_new_glenn_next_launch_note_has_source_urls(self):
        ng = self.pages["new-glenn"]
        self.assertNotIn("https://", ng["next_launch"]["note"])
        self.assertGreaterEqual(len(ng["next_launch"]["source_urls"]), 2)

    def test_lift_notes_drop_the_conflict_marker(self):
        for slug, page in self.pages.items():
            for orbit, cell in page["payloads_kg"].items():
                self.assertNotIn("CONFLICT:", cell.get("note") or "", f"{slug} {orbit}")

    def test_blank_orbits_are_null_not_guesses(self):
        for page in self.pages.values():
            for orbit, cell in page["payloads_kg"].items():
                if cell["value"] is None:
                    self.assertTrue(cell.get("note"), f"{page['slug']} {orbit} blank without a note")

    def test_updates_come_back_newest_first(self):
        for page in self.pages.values():
            dates = [u["date"] for u in page["updates"]]
            self.assertEqual(dates, sorted(dates, reverse=True))
            self.assertGreaterEqual(len(dates), 4)

    def test_attach_interns_photos_for_rockets_not_in_the_dataset(self):
        dataset = {"images": [], "rockets": {}}
        attach_one_pagers(dataset)
        by = {p["slug"]: p for p in dataset["one_pagers"]}
        neutron = by["neutron"]
        self.assertNotIn("image_url", neutron)
        self.assertIsInstance(neutron["image"], int)
        self.assertTrue(dataset["images"][neutron["image"]].startswith("https://"))
        self.assertNotIn(482, dataset["rockets"])
        self.assertNotIn(476, dataset["rockets"])

    def test_offline_embeds_the_photo_and_strips_citation_urls(self):
        dataset = {"meta": {}, "images": [], "upcoming": [], "previous": [], "rockets": {}}
        attach_one_pagers(dataset)
        kept = dataset["one_pagers"][0]["updates"][0]["source_url"]
        self.assertTrue(kept.startswith("https://"))
        fake = {url: f"data:image/webp;base64,FAKE{i}" for i, url in enumerate(dataset["images"])}
        with mock.patch("pipeline.offline_bundle.embed_images", return_value=fake):
            offline = offline_dataset(dataset)
        self.assertTrue(offline["meta"]["offline"])
        for page in offline["one_pagers"]:
            self.assertNotIn('"source_url"', json.dumps(page))
            self.assertTrue(offline["images"][page["image"]].startswith("data:"))
        # The online dataset the index page ships is unchanged.
        self.assertEqual(dataset["one_pagers"][0]["updates"][0]["source_url"], kept)
        for url in dataset["images"]:
            self.assertTrue(url.startswith("http") or url.startswith("static/"), url)

    def test_offline_embeds_committed_starship_photo(self):
        from pipeline.offline_bundle import fetch_data_uri

        uri = fetch_data_uri("static/one-pagers/starship-flight-15.jpg", 800)
        self.assertIsNotNone(uri)
        self.assertTrue(uri.startswith("data:image/webp;base64,"))
