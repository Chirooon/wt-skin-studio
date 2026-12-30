import hashlib
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

import studio_update as update


class StudioUpdateTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.folder = Path(self.temp.name)
        name = "TarmacWT-4.6.0-windows-x64-setup.exe"
        self.asset = dict(name=name, state="uploaded", size=6,
                          digest="sha256:" + hashlib.sha256(b"abcdef").hexdigest(),
                          browser_download_url=f"https://github.com/{update.REPOSITORY}/releases/download/v4.6.0/{name}")
        self.release = dict(tag_name="v4.6.0", draft=False, prerelease=False, assets=[self.asset])

    def test_selects_only_newer_stable_windows_installer(self):
        self.assertEqual(update.installer(self.release, "v4.6.0", "4.5.1")[1], 6)
        for tag in ("v4.5.1", "v4.5.0", "v4.6.0-beta", "v4.6.0/../test", "v4.7.0"):
            with self.subTest(tag=tag), self.assertRaises(ValueError):
                update.installer(self.release, tag, "4.5.1")
        for field in ("draft", "prerelease"):
            with self.assertRaises(ValueError):
                update.installer({**self.release, field: True}, "v4.6.0", "4.5.1")
        for bad in (dict(size=0), dict(size=update.MAX_SIZE+1), dict(digest=None),
                    dict(browser_download_url="https://example.invalid/setup.exe"), dict(state="new")):
            with self.assertRaises(ValueError):
                update.installer({**self.release, "assets": [{**self.asset, **bad}]}, "v4.6.0", "4.5.1")

    @patch("studio_update.subprocess.Popen")
    @patch("studio_update.requests.Session")
    def test_verifies_bytes_before_launch(self, session, launch):
        response = session.return_value.__enter__.return_value.get.return_value.__enter__.return_value
        response.status_code = 200
        response.json.return_value = self.release
        response.url = "https://release-assets.githubusercontent.com/asset"
        for payload in (b"abc", b"abcde!", b"abcdefg"):
            response.iter_content.return_value = [payload]
            with self.assertRaises(ValueError):
                update.install_update("v4.6.0", "4.5.1", self.folder)
            launch.assert_not_called()
            self.assertEqual(list(self.folder.iterdir()), [])
        response.iter_content.return_value = [b"abc", b"def"]
        update.install_update("v4.6.0", "4.5.1", self.folder)
        launch.assert_called_once()
        executable, *flags = launch.call_args.args[0]
        self.assertEqual(Path(executable).read_bytes(), b"abcdef")
        self.assertEqual(flags, ["/P", "/UPDATE", "/R"])
