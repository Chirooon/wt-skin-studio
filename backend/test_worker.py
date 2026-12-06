from pathlib import Path
import tempfile, unittest, zipfile
import worker as w

class BackendTests(unittest.TestCase):
    def setUp(self):
        self.temp=tempfile.TemporaryDirectory()
        self.base=Path(self.temp.name)
        w.STATE=self.base/"state"
        w.LEGACY=self.base/"legacy"
        self.game=self.base/"game";self.game.mkdir()
        (self.game/"config.blk").write_text("test data")
        w.run("set_game",{"path":str(self.game)},"test")

    def tearDown(self):
        self.temp.cleanup()

    def test_creates_userskins_on_start_and_reuses_it(self):
        skins=self.game/"UserSkins"
        self.assertTrue(skins.is_dir())
        skins.rmdir()
        reply=w.run("settings",{},"test")
        self.assertEqual(reply["skins"],str(skins))
        self.assertTrue(skins.is_dir())
        keep=skins/"keep.blk"
        keep.write_text("test")
        self.assertEqual(w.run("settings",{},"test")["skins"],str(skins))
        self.assertTrue(keep.exists())

    def test_conflicting_userskins_file_is_not_overwritten(self):
        skins=self.game/"UserSkins"
        skins.rmdir()
        skins.write_text("keep this")
        result=w.run("settings",{},"test")
        self.assertEqual(result["skins"],"")
        self.assertIn("not a regular folder",result["userskinsError"])
        self.assertEqual(skins.read_text(),"keep this")

    def archive(self):
        path=self.base/"test.zip"
        with zipfile.ZipFile(path,"w") as z:
            z.writestr("Snowhog/skin.blk",'replace_tex { from:t="source*" to:t="skin.dds" }')
            z.writestr("Snowhog/skin.dds",b"DDS test fixture")
        return path

    def test_zip_installs_and_deletes_without_backup(self):
        result=w.run("import",{"paths":[str(self.archive())]},"test")
        self.assertEqual(len(result),1)
        items=w.run("installed",{},"test")["items"]
        self.assertEqual(len(items),1)
        target=self.game/"UserSkins"/result[0]
        self.assertTrue(any(target.rglob("*.dds")))
        self.assertEqual(w.run("delete_skins",{"ids":[items[0]["id"]]},"test"),1)
        self.assertFalse(target.exists())
        self.assertEqual(w.run("installed",{},"test")["items"],[])
        self.assertEqual({p.name for p in self.game.iterdir()},{"config.blk","UserSkins"})

    def test_bulk_delete_validates_selection_and_preserves_unselected_files(self):
        skins=self.game/"UserSkins"
        folder=skins/"One"
        folder.mkdir()
        (folder/"skin.blk").write_text("test")
        loose=skins/"Two.blk"
        loose.write_text("test")
        keep=skins/"keep.txt"
        keep.write_text("keep")
        for invalid in ("Missing","keep.txt","../config.blk"):
            with self.assertRaises(ValueError):
                w.run("delete_skins",{"ids":["One",invalid]},"test")
            self.assertTrue(folder.is_dir())
        self.assertEqual(w.run("delete_skins",{"ids":["One","Two.blk","One"]},"test"),2)
        self.assertEqual(list(skins.iterdir()),[keep])
        self.assertEqual(keep.read_text(),"keep")
        self.assertEqual(w.run("installed",{},"test")["items"],[])
        self.assertEqual({p.name for p in self.game.iterdir()},{"config.blk","UserSkins"})

    def test_installed_infers_vehicle_and_reads_old_and_new_manifest_entries(self):
        skins=self.game/"UserSkins"
        for name in ("Original","Updated"):
            folder=skins/name
            folder.mkdir()
            (folder/"skin.blk").write_text('replace_tex { from:t="b-29_c*" to:t="skin.dds" }')
        w.save("wt_vehicle_catalog.json",{"vehicle":{"variants":[
            {"value":"b-29","name":"B-29A-BN","dep":{"vehicleCountry":["usa"],"vehicleType":["aircraft"]}},
            {"value":"f_16a_block_10","name":"F-16A","dep":{"vehicleCountry":["usa"],"vehicleType":["aircraft"]}}
        ]}})
        old_post="https://live.warthunder.com/post/123/en/"
        new_post="https://live.warthunder.com/post/124/en/"
        thumbnail="https://cdn.gaijin.net/preview.png"
        w.save("manifest.json",{old_post:["Original"],new_post:{"folders":["Updated"],"title":"New Title","thumbnail":thumbnail,"vehicle":"f_16a_block_10"}})
        result=w.run("installed",{},"test")
        original,updated=result["items"]
        self.assertEqual(result["manifest"][old_post],["Original"])
        self.assertEqual(original["post"],old_post)
        self.assertEqual(original["vehicles"][0]["name"],"B-29A-BN")
        self.assertEqual([v["slug"] for v in updated["vehicles"]],["f_16a_block_10","b-29"])
        self.assertEqual(updated["title"],"New Title")
        self.assertEqual(updated["thumbnail"],thumbnail)

    def test_folder_only_import_rejects_archive_before_installing(self):
        with self.assertRaisesRegex(ValueError,"Unpack the ZIP first"):
            w.run("import",{"paths":[str(self.archive())],"folders_only":True},"test")
        self.assertEqual(w.run("installed",{},"test")["items"],[])
        folder=self.base/"Unpacked"
        folder.mkdir()
        (folder/"skin.blk").write_text("test")
        (folder/"skin.dds").write_bytes(b"test texture")
        self.assertEqual(len(w.run("import",{"paths":[str(folder)],"folders_only":True},"test")),1)

    def test_import_folder_and_loose_files(self):
        folder=self.base/"Local"
        folder.mkdir()
        a=folder/"local.blk"; b=folder/"local.tga"
        a.write_text("test blk")
        b.write_bytes(b"test texture")
        self.assertEqual(len(w.run("import",{"paths":[str(folder)]},"test")),1)
        self.assertEqual(len(w.run("import",{"paths":[str(a),str(b)]},"test")),1)
        self.assertEqual(len(w.run("installed",{},"test")["items"]),2)

    def test_feed_parser_and_hangar(self):
        feed=w.old.WTLiveClient()._parse_posts({"data":{"list":[{
            "lang_group":56,"file":{"name":"Arctic.zip","link":"https://live.warthunder.com/example.zip"},
            "description":"Paint","language":"en","images":[{"src":"//cdn.gaijin.net/one.png"}]
        }]}})
        self.assertEqual(w.serialize_post(feed[0])["title"],"Arctic")
        self.assertEqual(w.serialize_post(feed[0])["images"],["https://cdn.gaijin.net/one.png"])
        self.assertEqual(w.old.parse_indicators_type({"state":{"type":"a_10a_late"}}),"a_10a_late")

    def test_all_vehicle_types_in_telemetry(self):
        for raw,slug in [
            ("B-29","b-29"),
            ("sa_313b","sa_313b"),
            ("tankModels/uk_fv721_fox","uk_fv721_fox"),
            ("shipModels/us_destroyer_fletcher.blk","us_destroyer_fletcher"),
            ("tankModels"+chr(92)+"germ_kpz_70","germ_kpz_70"),
        ]:
            with self.subTest(raw=raw):
                self.assertEqual(w.indicator_vehicle({"valid":True,"type":raw}),slug)
                self.assertEqual(w.hangar_slug(f'<li id="ind-type">type={raw}</li>'),slug)

    def test_missing_and_invalid_telemetry_never_guesses(self):
        for payload in [
            {"valid":False,"type":"b-29"}, {"valid":True},
            {"type":"https://example.com/fake"}, {"type":"tankModels/../b-29"},
            {"type":"tankModels/"}, {"type":"Invalid"}, {"type":"unknown"},
            {"instrument":{"type":"speed"}}, None
        ]:
            with self.subTest(payload=payload):
                self.assertIsNone(w.indicator_vehicle(payload))

    def test_safe_paths_and_official_host(self):
        self.assertEqual(w.safe_entry("Snowhog/skin.dds"),["Snowhog","skin.dds"])
        for invalid in ("","CON.dds","Snowhog/","a:b.dds","../"):
            if invalid=="Snowhog/":
                self.assertEqual(w.safe_entry(invalid),["Snowhog"])
            else:
                with self.assertRaises(ValueError):w.safe_entry(invalid)
        self.assertFalse(w.trusted("https://example.com/not-a-skin"))
        self.assertTrue(w.trusted("https://live.warthunder.com/test.zip"))

if __name__=="__main__":unittest.main()
