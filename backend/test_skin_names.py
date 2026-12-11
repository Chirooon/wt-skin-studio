import unittest

from skin_names import skin_folder_name


class SkinFolderNameTests(unittest.TestCase):
    def test_title_and_accent_are_readable(self):
        self.assertEqual(skin_folder_name("  ¡Überflieger! – Polar/Star ✨ "), "Überflieger - Polar Star")
        self.assertEqual(skin_folder_name("Ｆ－１６: Cafe\u0301, ‘Blue’"), "F-16 Café 'Blue'")

    def test_readable_non_latin_scripts_are_not_replaced(self):
        self.assertEqual(skin_folder_name("零戦 / Зимний камуфляж"), "零戦 Зимний камуфляж")
        self.assertEqual(skin_folder_name("جناح ٢"), "جناح ٢")

    def test_no_traversal_or_unsafe_win32_characters(self):
        self.assertEqual(skin_folder_name(r'..\..\night<?>|"*:\camouflage.'), 'night camouflage')
        self.assertEqual(skin_folder_name('.night\x00\u202Efalcon.  '), 'night falcon')
        self.assertFalse(any(c in skin_folder_name(r'<a/b\c:d|e?f*>') for c in '<>:"/\\|?*'))

    def test_windows_device_names_even_with_extensions(self):
        for title in ("NUL", "con.txt", "prn .jpg", "COM¹", "lPt9.tar.gz", "LPT0"):
            with self.subTest(title=title):
                self.assertTrue(skin_folder_name(title).startswith("Skin "))
        self.assertEqual(skin_folder_name("AUX Super Sabre"), "AUX Super Sabre")
        self.assertEqual(skin_folder_name("COM9", part=1), "COM9 - 1")

    def test_invalid_symbols_fall_back_to_post_and_then_default(self):
        self.assertEqual(skin_folder_name("✨✨..///", "WT Live 123"), "WT Live 123")
        self.assertEqual(skin_folder_name("\ud800\x00\u202f", "⚡"), "Skin")
        self.assertEqual(skin_folder_name("⚡", "WT Live 123", 2), "WT Live 123 - 2")

    def test_part_suffix_and_storage_length_caps(self):
        a = skin_folder_name("Night Falcon " * 50, part=1)
        b = skin_folder_name("Night Falcon " * 50, part=2)
        self.assertNotEqual(a,b)
        self.assertTrue(a.endswith(" - 1"))
        self.assertLessEqual(len(a.encode("utf-16-le")) // 2, 76)
        for char in ("零", "\U0002000b"):
            result = skin_folder_name(char * 250, part=22)
            self.assertTrue(result.endswith(" - 22"))
            self.assertLessEqual(len(result.encode("utf-8")), 150)
            self.assertLessEqual(len(result.encode("utf-16-le")) // 2, 76)
        for bad in (0,-1,'1', True, 1000000):
            with self.subTest(bad=bad), self.assertRaises(ValueError):
                skin_folder_name("Test", part=bad)


if __name__ == "__main__":
    unittest.main()
