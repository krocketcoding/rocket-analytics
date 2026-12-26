"""Tests for main.py's command helpers — disk and network seams mocked.

Run from the repo root with: python -m unittest discover tests
"""

import unittest
from datetime import datetime, timedelta, timezone
from unittest import mock

import main


def _rec(lid, stamp="2020-01-01T00:00:00Z", net="2020-06-01T00:00:00Z"):
    return {"id": lid, "net": net, "last_updated": stamp}


class CacheFreshTest(unittest.TestCase):
    """The cache triple is (upcoming, previous_delta, last_updated) —
    _cache_fresh reads only the ISO stamp at index 2."""

    def test_no_cache_is_stale(self):
        self.assertFalse(main._cache_fresh(None, timedelta(hours=1)))

    def test_no_max_age_is_stale(self):
        cached = ([], [], "2030-01-01T00:00:00+00:00")
        self.assertFalse(main._cache_fresh(cached, None))

    def test_fresh_cache(self):
        cached = ([], [], datetime.now(timezone.utc).isoformat())
        self.assertTrue(main._cache_fresh(cached, timedelta(hours=1)))

    def test_old_cache_is_stale(self):
        cached = ([], [], "2000-01-01T00:00:00+00:00")
        self.assertFalse(main._cache_fresh(cached, timedelta(hours=1)))

    def test_malformed_timestamp_is_stale(self):
        self.assertFalse(main._cache_fresh(([], [], "not-a-date"),
                                           timedelta(hours=1)))


class UpdateArchiveTest(unittest.TestCase):
    """cmd_update_archive with every disk/network seam stubbed: the
    archive, cache, and sweep state loads, both page iterators, the
    count probe, and paced_pages are patched on the `main` namespace so
    the crawl -> incremental -> sweep control flow runs without touching
    launch-archive/ or the API."""

    def _run(self, archive=None, *, cached=None, sweep=None, probe=None,
             before_pages=(), since_pages=()):
        """Run the command; return the installed mocks for assertions.

        `before_pages` feeds iter_previous_before in either of its uses —
        the full crawl and the sweep's id list (mode="list")."""
        mocks = {
            "load_archive": mock.Mock(return_value=archive),
            "save_archive": mock.Mock(return_value=[]),
            "load_cache": mock.Mock(return_value=cached),
            "load_sweep": mock.Mock(return_value=sweep),
            "save_sweep": mock.Mock(),
            "clear_sweep": mock.Mock(),
            "probe_count": probe if probe is not None
                           else mock.Mock(return_value=10**9),
            "paced_pages": mock.Mock(side_effect=lambda pages: pages),
            "iter_previous_before": mock.Mock(
                side_effect=lambda *a, **k: iter(before_pages)),
            "iter_previous_since": mock.Mock(
                side_effect=lambda *a, **k: iter(since_pages)),
            "verify_archive": mock.Mock(return_value=[]),
        }
        with mock.patch.multiple("main", **mocks):
            main.cmd_update_archive(mock.Mock())
        return mocks

    @staticmethod
    def _final_meta(mocks):
        # save_archive persists after every page, so its last call
        # carries the finished meta.json contents.
        return mocks["save_archive"].call_args.args[2]

    def test_no_archive_crawls_to_complete(self):
        mocks = self._run(before_pages=[[_rec(1), _rec(2)]])
        meta = self._final_meta(mocks)
        self.assertTrue(meta["complete"])
        self.assertNotIn("resume_net", meta)
        mocks["verify_archive"].assert_called_once()

    def test_low_probe_count_sweeps_and_prunes(self):
        entities, store = main.new_entities(), {1: _rec(1), 2: _rec(2)}
        mocks = self._run(
            archive=(entities, store, {"complete": True}),
            probe=mock.Mock(return_value=1),
            # The API id list keeps launch 1 only — launch 2 is a
            # deletion the sweep must prune.
            before_pages=[[{"id": 1, "net": "2020-06-01T00:00:00Z"}]])
        self.assertEqual(sorted(store), [1])
        mocks["clear_sweep"].assert_called_once()
        self.assertEqual(self._final_meta(mocks)["api_count"], 1)

    def test_probe_failure_skips_the_sweep(self):
        store = {1: _rec(1), 2: _rec(2)}
        mocks = self._run(
            archive=(main.new_entities(), store, {"complete": True}),
            probe=mock.Mock(side_effect=Exception("no network")))
        self.assertEqual(sorted(store), [1, 2])
        mocks["save_sweep"].assert_not_called()
        mocks["clear_sweep"].assert_not_called()
        self.assertIsNone(self._final_meta(mocks)["api_count"])

    def test_checkpointed_sweep_resumes_without_a_probe(self):
        store = {1: _rec(1), 2: _rec(2)}
        sweep = {"started_at": "2030-01-01T00:00:00Z",
                 "resume_net": None, "seen": []}
        mocks = self._run(
            archive=(main.new_entities(), store, {"complete": True}),
            sweep=sweep,
            before_pages=[[{"id": 1, "net": "2020-06-01T00:00:00Z"}]])
        mocks["probe_count"].assert_not_called()
        self.assertEqual(sorted(store), [1])
        mocks["clear_sweep"].assert_called_once()
        self.assertIsNone(self._final_meta(mocks)["api_count"])


if __name__ == "__main__":
    unittest.main()
