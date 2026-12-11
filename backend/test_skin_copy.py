import os
from pathlib import Path
import subprocess
import tempfile
import unittest
from unittest.mock import patch

import skin_copy as copy


class SkinCopyTests(unittest.TestCase):
    def setUp(self):
        fixture = tempfile.TemporaryDirectory()
        self.addCleanup(fixture.cleanup)
        base = Path(fixture.name)
        self.live = base / "live" / "UserSkins"
        self.dev = base / "dev" / "UserSkins"
        for root in (self.live, self.dev):
            root.mkdir(parents=True)

    def skin(self, root, name="Arctic Raptor", contents=b"texture"):
        path = root / name
        (path / "nested").mkdir(parents=True)
        (path / "nested" / "plane.BLK").write_text('replace_tex { from:t="old" to:t="new" }')
        (path / "skin.tga").write_bytes(contents)
        return path

    def link(self, link, target):
        if os.name == "nt":
            # Directory junctions don't require the privilege needed for file symlinks.
            proc = subprocess.run(["cmd.exe", "/d", "/c", "mklink", "/J", str(link), str(target)],
                                  stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
            if proc.returncode:
                self.skipTest("Windows test filesystem does not permit a test junction")
            self.addCleanup(lambda: link.rmdir() if link.exists() else None)
        else:
            link.symlink_to(target, target_is_directory=True)

    def test_bulk_copies_eligible_subfolders_without_overwriting(self):
        self.skin(self.live, "New")
        self.skin(self.live, "Existing", b"do not replace")
        untouched = self.skin(self.dev, "Existing", b"destination already exists")
        (self.live / "not a skin").mkdir()
        (self.live / "loose.blk").write_text("leave loose files alone")
        result = copy.copy_skin_folders(self.live, self.dev)
        self.assertEqual(result, {"copied": 1, "skipped": 3, "failed": 0, "errors": [], "names": ["New"], "skipped_loose": 1})
        self.assertEqual((self.dev / "New" / "skin.tga").read_bytes(), b"texture")
        self.assertEqual((self.dev / "New" / "nested" / "plane.BLK").read_bytes(),
                         (self.live / "New" / "nested" / "plane.BLK").read_bytes())
        self.assertEqual((untouched / "skin.tga").read_bytes(), b"destination already exists")
        self.assertFalse((self.dev / "loose.blk").exists())

    def test_reverse_direction_and_repeat(self):
        source = self.skin(self.dev)
        self.assertTrue(copy.copy_skin_folder(source, self.live))
        self.assertFalse(copy.copy_skin_folder(source, self.live))
        self.assertTrue(source.is_dir())
        self.assertTrue((self.live / source.name / "nested" / "plane.BLK").is_file())

    def test_no_blk_and_overlapping_roots_are_refused(self):
        with self.assertRaisesRegex(ValueError, "separate"):
            copy.copy_skin_folders(self.live, self.live)
        candidate = self.live / "no config"
        candidate.mkdir()
        (candidate / "file.tga").write_bytes(b"texture")
        with self.assertRaisesRegex(ValueError, r"No \.blk"):
            copy.copy_skin_folder(candidate, self.dev)
        self.assertEqual(list(self.dev.iterdir()), [])

    def test_existing_file_or_empty_folder_is_not_replaced(self):
        for name in ("ExistingFile", "EmptyFolder"):
            source = self.skin(self.dev, name)
            if name == "ExistingFile":
                (self.live / name).write_bytes(b"keep")
            else:
                (self.live / name).mkdir()
            self.assertFalse(copy.copy_skin_folder(source, self.live))
        self.assertEqual((self.live / "ExistingFile").read_bytes(), b"keep")
        self.assertEqual(list((self.live / "EmptyFolder").iterdir()), [])

    def test_junction_or_symlink_is_never_followed(self):
        inside = self.skin(self.live, "Internal link")
        outside = self.skin(self.dev, "Existing")
        self.link(inside / "external", outside)
        self.link(self.live / "Top-level link", outside)
        self.link(self.dev.parent / "LinkedDest", self.dev)
        result = copy.copy_skin_folders(self.live, self.dev)
        self.assertEqual((result["copied"], result["failed"]), (0, 2))
        self.assertTrue(all("reparse" in error for error in result["errors"]))
        with self.assertRaisesRegex(ValueError, "reparse"):
            copy.copy_skin_folder(inside, self.dev.parent / "LinkedDest")
        self.assertEqual({p.name for p in self.dev.iterdir()}, {"Existing"})

    def test_partial_copy_is_cleaned_up(self):
        source = self.skin(self.live)
        with patch.object(copy.shutil, "copyfileobj", side_effect=OSError("test I/O failure")):
            result = copy.copy_skin_folders(self.live, self.dev)
        self.assertEqual((result["copied"], result["failed"]), (0, 1))
        self.assertTrue(source.is_dir())
        self.assertEqual(list(self.dev.iterdir()), [])

    def test_new_collision_during_publication_is_not_overwritten(self):
        source = self.skin(self.live)
        real_publish = copy._publish

        def create_collision(staged, dest):
            dest.mkdir()
            real_publish(staged, dest)

        with patch.object(copy, "_publish", side_effect=create_collision):
            self.assertFalse(copy.copy_skin_folder(source, self.dev))
        self.assertEqual(list((self.dev / source.name).iterdir()), [])
        self.assertEqual({p.name for p in self.dev.iterdir()}, {source.name})


if __name__ == "__main__":
    unittest.main()
