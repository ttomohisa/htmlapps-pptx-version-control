"""Regression contracts for platform-independent distribution ZIP verification."""
import runpy
import tempfile
import unittest
import warnings
from pathlib import Path, PureWindowsPath, PurePosixPath
from zipfile import ZIP_STORED, ZipFile

MODULE = runpy.run_path(str(Path(__file__).with_name("package-release.py")))
verify = MODULE["verify_distribution_zip"]
canonical_paths = MODULE["canonical_paths"]
ENTRIES = {"licenses/ECMA.txt": b"first", "licenses/THIRD.txt": b"last",
           "licenses/mtx.txt": b"middle"}


class ZipParity(unittest.TestCase):
    def test_creation_order_is_platform_independent(self):
        windows = [PureWindowsPath(name) for name in reversed(ENTRIES)]
        posix = [PurePosixPath(name) for name in reversed(ENTRIES)]
        expected = sorted(ENTRIES)
        self.assertEqual([path.as_posix() for path in canonical_paths(windows)], expected)
        self.assertEqual([path.as_posix() for path in canonical_paths(posix)], expected)

    def archive(self, items):
        with warnings.catch_warnings():
            warnings.simplefilter("ignore", UserWarning)
            with ZipFile(self.path, "w", compression=ZIP_STORED) as archive:
                for name, data in items:
                    archive.writestr(name, data)

    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.path = Path(directory.name) / "fixture.zip"

    def test_order_is_not_content(self):
        windows = sorted(ENTRIES, key=str.lower)
        linux = sorted(ENTRIES)
        self.assertNotEqual(windows, linux)
        for order in (windows, linux, list(reversed(linux))):
            with self.subTest(order=order):
                self.archive([(name, ENTRIES[name]) for name in order])
                before = self.path.read_bytes()
                verify(self.path, ENTRIES)
                self.assertEqual(before, self.path.read_bytes())

    def test_missing_member(self):
        self.archive(list(ENTRIES.items())[:-1])
        with self.assertRaises(ValueError):
            verify(self.path, ENTRIES)

    def test_duplicate_member(self):
        self.archive(list(ENTRIES.items()) + [next(iter(ENTRIES.items()))])
        with self.assertRaises(ValueError):
            verify(self.path, ENTRIES)

    def test_extra_member(self):
        self.archive(list(ENTRIES.items()) + [("extra.txt", b"extra")])
        with self.assertRaises(ValueError):
            verify(self.path, ENTRIES)

    def test_changed_content_with_valid_crc(self):
        self.archive([(name, data if index else b"different")
                      for index, (name, data) in enumerate(ENTRIES.items())])
        with self.assertRaises(ValueError):
            verify(self.path, ENTRIES)

    def test_crc_rejects_corrupted_archive(self):
        self.archive(ENTRIES.items())
        raw = self.path.read_bytes()
        # A normal stored file has its bytes verbatim in the archive.
        self.assertEqual(raw.count(b"middle"), 1)
        self.path.write_bytes(raw.replace(b"middle", b"xiddle", 1))
        with self.assertRaises(ValueError):
            verify(self.path, ENTRIES)


if __name__ == "__main__":
    unittest.main()
