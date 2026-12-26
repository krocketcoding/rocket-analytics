"""Unit tests for pipeline.offline_bundle image fetching — no network.

Run from the repo root with: python -m unittest discover tests
"""

import tempfile
import unittest
from io import BytesIO
from pathlib import Path
from unittest import mock

from PIL import Image

from pipeline import offline_bundle


def png_bytes():
    buf = BytesIO()
    Image.new("RGB", (8, 8), (200, 100, 50)).save(buf, "PNG")
    return buf.getvalue()


class FakeResp:
    """Minimal requests.Response stand-in for a streamed download."""

    def __init__(self, body=b"", url="https://img.example/x.png", headers=None):
        self._body = body
        self.url = url
        self.headers = headers or {}

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        return False

    def raise_for_status(self):
        pass

    def iter_content(self, chunk_size):
        for i in range(0, len(self._body), chunk_size):
            yield self._body[i:i + chunk_size]


class FetchDataUriTest(unittest.TestCase):
    # ROOT is patched to a scratch dir so local-path resolution can be
    # exercised without touching the real repo tree.
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.root = Path(self.tmp.name)
        patcher = mock.patch.object(offline_bundle, "ROOT", self.root)
        patcher.start()
        self.addCleanup(patcher.stop)

    def _get(self, resp):
        return mock.patch.object(offline_bundle.requests, "get", return_value=resp)

    def test_local_image_inside_root(self):
        (self.root / "img.png").write_bytes(png_bytes())
        uri = offline_bundle.fetch_data_uri("img.png", 64)
        self.assertTrue(uri.startswith("data:image/webp;base64,"))

    def test_local_path_traversal_rejected(self):
        outside = self.root.parent / "outside.png"
        outside.write_bytes(png_bytes())
        self.addCleanup(outside.unlink)
        self.assertIsNone(offline_bundle.fetch_data_uri("../outside.png", 64))
        self.assertIsNone(offline_bundle.fetch_data_uri("/etc/passwd", 64))

    def test_remote_image_streams_and_embeds(self):
        with self._get(FakeResp(png_bytes())) as get:
            uri = offline_bundle.fetch_data_uri("https://img.example/x.png", 64)
        self.assertTrue(uri.startswith("data:image/webp;base64,"))
        self.assertTrue(get.call_args.kwargs.get("stream"))

    def test_remote_oversize_rejected_by_content_length(self):
        headers = {"Content-Length": str(offline_bundle.MAX_IMAGE_BYTES + 1)}
        with self._get(FakeResp(b"x", headers=headers)):
            uri = offline_bundle.fetch_data_uri("https://img.example/big.png", 64)
        self.assertIsNone(uri)

    def test_remote_oversize_rejected_mid_stream(self):
        # No Content-Length: the streamed cap still stops the download.
        body = b"x" * (offline_bundle.MAX_IMAGE_BYTES + 1)
        with self._get(FakeResp(body)):
            uri = offline_bundle.fetch_data_uri("https://img.example/big.png", 64)
        self.assertIsNone(uri)

    def test_remote_redirect_off_http_rejected(self):
        with self._get(FakeResp(png_bytes(), url="file:///etc/passwd")):
            uri = offline_bundle.fetch_data_uri("https://img.example/x.png", 64)
        self.assertIsNone(uri)


if __name__ == "__main__":
    unittest.main()
