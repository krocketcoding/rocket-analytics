"""One-pager content and the dataset join.

The JSON files are the thing an editor changes, so these tests pin the
shape the page code reads: four orbits, a source on every company
figure, sourced updates and demand paragraphs, and a photo index even
when the rocket has no row in the launch dataset.
"""

import json
import unittest
from unittest import mock

from pipeline.offline_bundle import offline_dataset
from pipeline.one_pagers import attach_one_pagers, load_pages


class OnePagerContentTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.pages = {p["slug"]: p for p in load_pages()}

    def test_the_four_watchlist_rockets(self):
        self.assertEqual(list(self.pages), ["new-glenn", "terran-r", "neutron", "nova"])
        self.assertEqual(self.pages["nova"]["company"], "Stoke Space")
        self.assertEqual(self.pages["nova"]["ll2_id"], 533)
        self.assertEqual(self.pages["terran-r"]["ll2_id"], 482)
        # Terran 1 (configuration 180) is a different rocket.
        self.assertNotIn(180, {p["ll2_id"] for p in self.pages.values()})

    def test_neutron_order_book_names_the_published_subset(self):
        text = " ".join(self.pages["neutron"]["demand_analysis"])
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
            self.assertNotIn("source_url", json.dumps(page))
            self.assertTrue(offline["images"][page["image"]].startswith("data:"))
        # The online dataset the index page ships is unchanged.
        self.assertEqual(dataset["one_pagers"][0]["updates"][0]["source_url"], kept)
        self.assertTrue(all(u.startswith("http") for u in dataset["images"]))
