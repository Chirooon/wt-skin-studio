from pathlib import Path
import contextlib, io, json, os, tempfile, time, unittest, zipfile
from unittest.mock import patch
import worker as w

class BackendTests(unittest.TestCase):
    def setUp(self):
        self.temp=tempfile.TemporaryDirectory()
        self.base=Path(self.temp.name)
        w.STATE=self.base/"state"
        w.LEGACY=self.base/"legacy"
        self.detect_game=w.detect_game
        mock=patch.object(w,"detect_game",return_value=None)
        mock.start()
        self.addCleanup(mock.stop)
        self.game=self.base/"game";self.game.mkdir()
        (self.game/"config.blk").write_text("test data")
        w.run("set_game",{"path":str(self.game)},"test")

    def tearDown(self):
        self.temp.cleanup()

    def add_dev(self):
        dev=self.base/"WarThunderDev"
        dev.mkdir()
        (dev/"config.blk").write_text("test data")
        return dev

    def test_live_default_and_separate_persisted_paths(self):
        dev=self.add_dev()
        self.assertEqual(w.run("settings",{},"test")["target"],"live")
        with patch.object(w,"detect_game",return_value=None):
            selected=w.run("set_target",{"target":"dev"},"test")
            self.assertEqual((selected["target"],selected["game"]),("dev",""))
            with self.assertRaisesRegex(ValueError,"different game folders"):
                w.run("set_game",{"path":str(self.game)},"test")
            chosen=w.run("set_game",{"path":str(dev)},"test")
            self.assertEqual(chosen["skins"],str(dev/"UserSkins"))
            self.assertEqual(w.run("settings",{},"test")["target"],"dev")
            self.assertEqual(w.run("folder",{},"test"),str(dev/"UserSkins"))
            file=w.run("import",{"paths":[str(self.archive())]},"test")[0]
            self.assertTrue((dev/"UserSkins"/file).is_dir())
            self.assertEqual(len(w.run("installed",{},"test")["items"]),1)
            live=w.run("set_target",{"target":"live"},"test")
            self.assertEqual(live["game"],str(self.game))
            self.assertEqual(w.run("installed",{},"test")["items"],[])
            self.assertTrue((dev/"UserSkins"/file).is_dir())
            with self.assertRaisesRegex(ValueError,"Dev installation"):
                w.run("set_game",{"path":str(dev)},"test")

    def test_steam_fallback_and_manual_target_mismatch(self):
        library=self.base/"SteamLibrary"
        steamapps=library/"steamapps"
        game=steamapps/"common"/"War Thunder"
        game.mkdir(parents=True)
        (game/"config.blk").write_text("test data")
        (steamapps/"appmanifest_236390.acf").write_text("test data")
        with patch.object(w,"fixed_windows_drives",return_value=[self.base]), patch.object(w.old.WarThunderPathDetector,"find_steam_libraries",return_value=[]):
            self.assertEqual(self.detect_game("live"),game)
        w.run("set_target",{"target":"dev"},"test")
        with self.assertRaisesRegex(ValueError,"Steam Live installation"):
            w.run("set_game",{"path":str(game)},"test")

    def test_previous_dev_path_is_not_used_for_live_on_upgrade(self):
        dev=self.add_dev()
        w.save("settings.json",{"wt_dir":str(dev)})
        w.save("manifest.json",{"test":["Legacy skin"]})
        with patch.object(w,"detect_game",return_value=self.game):
            result=w.run("settings",{},"test")
            self.assertEqual((result["target"],result["game"]),("live",str(self.game)))
            self.assertEqual(w.manifest("live"),{})
            selected=w.run("set_target",{"target":"dev"},"test")
            self.assertEqual(selected["game"],str(dev))
            self.assertEqual(w.manifest("dev"),{"test":["Legacy skin"]})

    def test_download_keeps_original_target_when_selection_changes(self):
        dev=self.add_dev()
        w.run("set_target",{"target":"dev"},"test")
        w.run("set_game",{"path":str(dev)},"test")
        fixture=self.archive().read_bytes()
        def response_body(_):
            w.run("set_target",{"target":"live"},"test")
            yield fixture
        with patch.object(w.requests,"Session") as make_session, patch.object(w,"send") as send:
            response=make_session.return_value.__enter__.return_value.get.return_value.__enter__.return_value
            response.is_redirect=False
            response.headers={"content-length":str(len(fixture))}
            response.iter_content.side_effect=response_body
            post="https://live.warthunder.com/post/123/en/"
            args={"target":"dev","url":"https://live.warthunder.com/skin.zip","post":post,"title":"Test"}
            installed=w.run("download",args,"test")
            stages=[e.args[0]["event"] for e in send.call_args_list]
            self.assertEqual([e["stage"] for e in stages],["Downloading","Installing"])
            self.assertTrue(all(e["target"]=="dev" for e in stages))
            self.assertEqual(w.run("settings",{},"test")["target"],"live")
            self.assertFalse((self.game/"UserSkins"/installed[0]).exists())
            self.assertTrue((dev/"UserSkins"/installed[0]).is_dir())
            self.assertEqual(w.run("installed",{"target":"dev"},"test")["manifest"][post],installed)
            self.assertEqual(w.run("installed",{},"test")["manifest"],{})

    def test_browse_cockpit_only_installs_the_finished_skin(self):
        fixture=self.archive().read_bytes()
        post="https://live.warthunder.com/post/123/en/"
        args={"target":"live","url":"https://live.warthunder.com/skin.zip","post":post,"title":"Test","cockpit_stage":True}
        live=self.game/"UserSkins"
        original=live/"Existing"
        original.mkdir()
        (original/"keep.txt").write_text("original")
        with patch.object(w.requests,"Session") as make_session, patch.object(w,"send"):
            response=make_session.return_value.__enter__.return_value.get.return_value.__enter__.return_value
            response.is_redirect=False
            response.headers={"content-length":str(len(fixture))}
            response.iter_content.side_effect=lambda _:iter([fixture])
            cancelled=w.run("download",args,"cancelled")
            stage=self.game/cancelled["stage"]
            self.assertTrue(stage.is_dir())
            self.assertTrue((self.game/cancelled["names"][0]).is_dir())
            self.assertEqual(list(live.iterdir()),[original])
            self.assertNotIn(post,w.manifest("live"))
            self.assertTrue(w.run("finish_cockpit_stage",{"stage":stage.name},"cancel"))
            self.assertFalse(stage.exists())
            self.assertEqual(list(live.iterdir()),[original])
            staged=w.run("download",args,"browse-edit")
            finished=live/"Cockpit + Test"
            finished.mkdir()
            w.run("finish_cockpit_stage",{"stage":staged["stage"],"saved":finished.name},"committed")
            self.assertEqual(set(live.iterdir()),{original,finished})
            self.assertFalse((self.game/staged["stage"]).exists())
            self.assertEqual(w.manifest("live")[post]["folders"],[finished.name])
            normal=w.run("download",{**args,"cockpit_stage":False},"ordinary")
            self.assertTrue((live/normal[0]).is_dir())
            self.assertTrue(finished.is_dir())
            self.assertEqual((original/"keep.txt").read_text(),"original")

    def test_bulk_copy_from_both_directions_preserves_existing_and_status(self):
        def skin(root,name,payload):
            p=root/name
            p.mkdir()
            (p/"skin.blk").write_text(payload)
            return p
        live=self.game/"UserSkins"
        settings=w.run("settings",{},"test")
        self.assertEqual(settings["available"],{"live":True,"dev":False})
        self.assertIs(settings["mirrorEnabled"],False)
        with self.assertRaisesRegex(ValueError,"Dev"):
            w.run("copy_skins",{"source":"live"},"test")
        dev_game=self.add_dev()
        w.run("set_game",{"target":"dev","path":str(dev_game)},"test")
        dev=dev_game/"UserSkins"
        dev.mkdir()
        skin(live,"Blue", "live source")
        skin(live,"Conflict", "live keep")
        skin(dev,"Conflict", "dev keep")
        skin(dev,"Red", "dev source")
        result=w.run("copy_skins",{"source":"live"},"test")
        self.assertEqual((result["copied"],result["skipped"],result["failed"]),(1,1,0))
        self.assertEqual((dev/"Blue"/"skin.blk").read_text(),"live source")
        self.assertEqual((dev/"Conflict"/"skin.blk").read_text(),"dev keep")
        result=w.run("copy_skins",{"source":"dev"},"test")
        self.assertEqual((result["copied"],result["skipped"],result["failed"]),(1,2,0))
        self.assertEqual((live/"Red"/"skin.blk").read_text(),"dev source")
        self.assertEqual((live/"Conflict"/"skin.blk").read_text(),"live keep")
        self.assertIs(w.run("settings",{},"test")["mirrorEnabled"],False)

    def test_copy_only_selected_preserves_duplicates_and_sources(self):
        def skin(root,name,payload):
            p=root/name
            p.mkdir()
            (p/"skin.blk").write_text(payload)
            return p
        live=self.game/"UserSkins"
        dev_game=self.add_dev()
        w.run("set_game",{"target":"dev","path":str(dev_game)},"test")
        dev=dev_game/"UserSkins"
        dev.mkdir()
        skin(live,"One","live one")
        skin(live,"Unselected","live unselected")
        skin(live,"Conflict","live conflict")
        skin(dev,"Conflict","dev conflict")
        skin(dev,"Only Dev","dev source")
        skin(dev,"Unselected Dev","dev unselected")
        (live/"Loosely installed.blk").write_text("loose config")
        post="https://live.warthunder.com/post/321/en/"
        w.save("manifest-live.json",{post:{"folders":["One","Unselected"],"title":"Great skin"}})
        outcome=w.run("copy_selected_skins",{"source":"live","ids":["One","Conflict","One","Loosely installed.blk"]},"test")
        self.assertEqual((outcome["copied"],outcome["skipped"],outcome["failed"],outcome["skipped_loose"]),(1,2,0,1))
        self.assertEqual(outcome["names"],["One"])
        self.assertEqual((dev/"Conflict"/"skin.blk").read_text(),"dev conflict")
        self.assertEqual((dev/"One"/"skin.blk").read_text(),"live one")
        self.assertFalse((dev/"Unselected").exists())
        self.assertEqual(w.manifest("dev")[post]["folders"],["One"])
        self.assertNotIn("Unselected",w.manifest("dev")[post]["folders"])
        reverse=w.run("copy_selected_skins",{"source":"dev","ids":["Only Dev","Conflict","Deleted"]},"test")
        self.assertEqual((reverse["copied"],reverse["skipped"],reverse["failed"]),(1,1,1))
        self.assertTrue((dev/"Only Dev").is_dir())
        self.assertTrue((live/"Only Dev").is_dir())
        self.assertFalse((live/"Unselected Dev").exists())
        self.assertEqual((live/"Conflict"/"skin.blk").read_text(),"live conflict")

    def test_invalid_selected_ids_are_rejected_before_copying(self):
        dev_game=self.add_dev()
        w.run("set_game",{"target":"dev","path":str(dev_game)},"test")
        for bad in ([],[".."],["../config.blk"],["E:/test"],["skin\\nest"],[None]):
            with self.subTest(bad=bad), self.assertRaisesRegex(ValueError,"Select installed camouflage folders"):
                w.run("copy_selected_skins",{"source":"live","ids":bad},"test")
        self.assertFalse((dev_game/"UserSkins").exists())

    def test_auto_install_default_off_and_persisted_bidirectional(self):
        dev_game=self.add_dev()
        w.run("set_game",{"target":"dev","path":str(dev_game)},"test")
        archive=self.archive()
        install=lambda target:w.run("import",{"paths":[str(archive)],"target":target,"details":True},"test")
        live=self.game/"UserSkins"
        dev=dev_game/"UserSkins"
        off=install("live")
        self.assertNotIn("mirror",off)
        self.assertFalse((dev/off["names"][0]).exists())
        self.assertIs(w.run("set_mirror",{"enabled":True},"test")["mirrorEnabled"],True)
        self.assertIs(w.run("set_target",{"target":"dev"},"test")["mirrorEnabled"],True)
        conflict=install("dev")
        self.assertEqual(conflict["mirror"]["skipped"],1)
        self.assertEqual(conflict["mirror"]["target"],"live")
        mirrored=install("dev")
        self.assertEqual(mirrored["mirror"]["copied"],1)
        self.assertTrue((live/mirrored["names"][0]/"Snowhog"/"skin.blk").exists())
        self.assertTrue((dev/mirrored["names"][0]/"Snowhog"/"skin.blk").exists())

    def test_missing_other_install_does_not_fail_primary_import(self):
        w.run("set_mirror",{"enabled":True},"test")
        result=w.run("import",{"paths":[str(self.archive())],"details":True},"test")
        self.assertEqual(result["mirror"]["failed"],1)
        self.assertTrue((self.game/"UserSkins"/result["names"][0]/"Snowhog"/"skin.blk").exists())

    def test_download_uses_titles_instead_of_vehicle_folder_name(self):
        fixture=self.archive().read_bytes()
        dest=self.game/"UserSkins"
        with patch.object(w.requests,"Session") as make_session,patch.object(w,"send"):
            response=make_session.return_value.__enter__.return_value.get.return_value.__enter__.return_value
            response.is_redirect=False
            response.headers={"content-length":str(len(fixture))}
            response.iter_content.side_effect=lambda _:[fixture]
            request={"url":"https://live.warthunder.com/skin.zip","target":"live","details":True}
            blue=w.run("download",{**request,"title":"Blue / Falcons","post":"https://live.warthunder.com/post/1/en/"},"test")
            red=w.run("download",{**request,"title":"Red Falcons","post":"https://live.warthunder.com/post/2/en/"},"test")
            self.assertEqual(blue["names"],["Blue Falcons"])
            self.assertEqual(red["names"],["Red Falcons"])
            self.assertTrue((dest/"Blue Falcons"/"Snowhog"/"skin.blk").is_file())
            self.assertEqual((dest/"Red Falcons"/"Snowhog"/"skin.dds").read_bytes(),b"DDS test fixture")

    def test_bad_title_surrogate_installs_and_persists_utf8_manifest(self):
        fixture=self.archive().read_bytes()
        post="https://live.warthunder.com/post/4123/en/"
        args={"url":"https://live.warthunder.com/skin.zip","target":"live",
              "post":post,"title":"Blue \udc9d Falcons 日本語 🛩"}
        output=io.StringIO()
        with patch.object(w.requests,"Session") as make_session, contextlib.redirect_stdout(output):
            response=make_session.return_value.__enter__.return_value.get.return_value.__enter__.return_value
            response.is_redirect=False
            response.headers={"content-length":str(len(fixture))}
            response.iter_content.return_value=[fixture]
            w.call({"id":"download","cmd":"download","args":args})
        records=[json.loads(line) for line in output.getvalue().splitlines()]
        self.assertEqual(records[-1],{"id":"download","result":["Blue Falcons 日本語"]})
        path=self.game/"UserSkins"/records[-1]["result"][0]/"Snowhog"/"skin.dds"
        self.assertEqual(path.read_bytes(),b"DDS test fixture")
        manifest=json.loads((w.STATE/"manifest-live.json").read_text(encoding="utf-8"))
        self.assertEqual(manifest[post]["title"],"Blue � Falcons 日本語 🛩")
        result=w.run("installed",{},"test")
        self.assertEqual(result["manifest"][post],records[-1]["result"])

    def test_saved_legacy_metadata_can_be_rewritten_and_sent(self):
        legacy={"title":"broken\udc9d","paired":"\ud83d\ude80","valid":"Žlutý"}
        w.save("manifest-live.json",legacy)
        expected={"title":"broken�","paired":"🚀","valid":"Žlutý"}
        self.assertEqual(w.manifest("live"),expected)
        output=io.StringIO()
        with contextlib.redirect_stdout(output):
            w.send({"result":legacy})
        self.assertEqual(json.loads(output.getvalue())["result"],expected)

    def test_short_download_is_retried_without_installing_partial_content(self):
        fixture=self.archive().read_bytes()
        args={"url":"https://live.warthunder.com/skin.zip","target":"live","title":"Retry"}
        with patch.object(w.requests,"Session") as make_session,patch.object(w,"send"):
            get=make_session.return_value.__enter__.return_value.get
            response=get.return_value.__enter__.return_value
            response.is_redirect=False
            response.headers={"content-length":str(len(fixture))}
            response.iter_content.side_effect=[[fixture[:33]],[fixture]]
            self.assertEqual(w.run("download",args,"retry"),["Retry"])
            self.assertEqual(get.call_count,2)
            result=self.game/"UserSkins"/"Retry"/"Snowhog"/"skin.dds"
            self.assertEqual(result.read_bytes(),b"DDS test fixture")

    def test_terminal_http_error_is_explained_without_retry(self):
        args={"url":"https://live.warthunder.com/skin.zip","target":"live","title":"Removed"}
        with patch.object(w.requests,"Session") as make_session,patch.object(w,"send"):
            get=make_session.return_value.__enter__.return_value.get
            response=get.return_value.__enter__.return_value
            response.is_redirect=False
            orig=w.requests.Response()
            orig.status_code=404
            response.raise_for_status.side_effect=w.requests.HTTPError(response=orig)
            with self.assertRaisesRegex(ValueError,"no longer available"):
                w.run("download",args,"removed")
            self.assertEqual(get.call_count,1)
            self.assertEqual(list((self.game/"UserSkins").iterdir()),[])

    def universal_archive(self,unsafe=False):
        path=self.base/"universal.zip"
        with zipfile.ZipFile(path,"w",compression=zipfile.ZIP_DEFLATED) as z:
            blk='replace_tex { from:t="tank_c*" to:t="textures/universal.tga" }'
            z.writestr("Configs/germ_pzkpfw_vi_ausf_h1.blk",blk)
            z.writestr("Configs/ussr_t_34_1942.blk",blk)
            with z.open("textures/universal.tga","w",force_zip64=True) as f:
                f.write(b"shared camouflage")
            z.writestr("variants/irrelevant.dds",b"x"*4096)
            if unsafe:z.writestr("../outside.txt",b"unsafe")
        return path

    def request_universal(self,path,slug):
        payload=path.read_bytes()
        with patch.object(w.requests,"Session") as make_session, patch.object(w,"send"):
            response=make_session.return_value.__enter__.return_value.get.return_value.__enter__.return_value
            response.is_redirect=False
            response.headers={"content-length":str(len(payload))}
            response.iter_content.side_effect=lambda _:[payload]
            return w.run("download",{"url":"https://live.warthunder.com/skin.zip",
                "post":"https://live.warthunder.com/post/123/en/","title":"Universal",
                "vehicle":slug,"target":"live"},"pack")

    def test_large_universal_pack_extracts_only_selected_vehicle_and_shared_texture(self):
        path=self.universal_archive()
        tiger="germ_pzkpfw_vi_ausf_h1"
        t34="ussr_t_34_1942"
        root=self.game/"UserSkins"
        with patch.object(w.old,"MAX_ZIP_SIZE",1024):
            one=self.request_universal(path,tiger)[0]
            two=self.request_universal(path,t34)[0]
            self.assertTrue((root/one/(tiger+".blk")).is_file())
            self.assertTrue((root/two/(t34+".blk")).is_file())
            self.assertEqual((root/one/"textures"/"universal.tga").read_bytes(),b"shared camouflage")
            self.assertFalse(any(root.rglob("irrelevant.dds")))
            self.assertFalse((root/one/(t34+".blk")).exists())
            self.request_universal(path,tiger)
            self.assertTrue((root/two/(t34+".blk")).is_file())
            post="https://live.warthunder.com/post/123/en/"
            info=w.manifest("live")[post]
            self.assertEqual(set(info["variantFolders"]),{tiger,t34})
            self.assertEqual(len(info["folders"]),2)
            w.run("delete_skins",{"ids":[two]},"test")
            self.assertFalse(w.manifest("live")[post]["variantFolders"][t34])

    def test_large_pack_skips_missing_color_and_keeps_available_textures(self):
        path=self.base/"partial-universal.zip"
        blk=('replace_tex { from:t="tank_c*" to:t="missing_c.dds" }\n'
             'replace_tex { from:t="tank_n*" to:t="textures/available.tga" }')
        with zipfile.ZipFile(path,"w",compression=zipfile.ZIP_DEFLATED) as z:
            z.writestr("Configs/germ_pzkpfw_vi_ausf_h1.blk",blk)
            z.writestr("Configs/ussr_t_34_1942.blk",blk)
            z.writestr("textures/available.tga",b"normal texture")
            z.writestr("unrelated.dds",b"x"*4096)
        with patch.object(w.old,"MAX_ZIP_SIZE",1024):
            one=self.request_universal(path,"germ_pzkpfw_vi_ausf_h1")[0]
        dest=self.game/"UserSkins"/one
        self.assertEqual((dest/"textures"/"available.tga").read_bytes(),b"normal texture")
        self.assertEqual((dest/"germ_pzkpfw_vi_ausf_h1.blk").read_text(),blk)
        self.assertFalse((dest/"missing_c.dds").exists())
        self.assertFalse((dest/"unrelated.dds").exists())

    def test_large_pack_rejects_all_missing_and_ambiguous_texture_references(self):
        path=self.base/"missing-universal.zip"
        blk='replace_tex { from:t="tank_c*" to:t="missing_c.dds" }'
        for ambiguous in (False,True):
            with zipfile.ZipFile(path,"w",compression=zipfile.ZIP_DEFLATED) as z:
                z.writestr("Configs/germ_pzkpfw_vi_ausf_h1.blk",blk)
                z.writestr("Configs/ussr_t_34_1942.blk",blk)
                if ambiguous:
                    z.writestr("a/missing_c.dds",b"a")
                    z.writestr("b/missing_c.dds",b"b")
                z.writestr("unrelated.dds",b"x"*4096)
            with patch.object(w.old,"MAX_ZIP_SIZE",1024):
                with self.assertRaisesRegex(ValueError,"unambiguous" if ambiguous else "no available texture"):
                    self.request_universal(path,"germ_pzkpfw_vi_ausf_h1")
        self.assertEqual(list((self.game/"UserSkins").iterdir()),[])

    def test_large_pack_without_selected_match_is_not_installed(self):
        path=self.universal_archive()
        with patch.object(w.old,"MAX_ZIP_SIZE",1024):
            with self.assertRaisesRegex(ValueError,"Pick your vehicle"):
                self.request_universal(path,"")
            with self.assertRaisesRegex(ValueError,"no matching BLK"):
                self.request_universal(path,"unrelated_tank")
        self.assertEqual(list((self.game/"UserSkins").iterdir()),[])

    def test_large_pack_rejects_traversal_even_in_unselected_entries(self):
        with patch.object(w.old,"MAX_ZIP_SIZE",1024):
            with self.assertRaisesRegex(ValueError,"Unsafe archive path"):
                self.request_universal(self.universal_archive(unsafe=True),"germ_pzkpfw_vi_ausf_h1")
        self.assertEqual(list((self.game/"UserSkins").iterdir()),[])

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

    def test_remove_all_selected_folders_regardless_of_configuration(self):
        skins=self.game/"UserSkins"
        for name in ("Manual skin","Incomplete","Empty","Unknown"):
            (skins/name).mkdir()
        (skins/"Manual skin"/"A.BLK").write_text("config")
        (skins/"Incomplete"/"textures").mkdir()
        (skins/"Incomplete"/"textures"/"paint.dds").write_bytes(b"paint")
        (skins/"Unknown"/"notes.txt").write_text("data")
        (skins/"keep").mkdir()
        (skins/"keep"/"skin.blk").write_text("keep")
        (skins/".internal").mkdir()
        (skins/"keep.txt").write_text("keep")
        post="https://live.warthunder.com/post/123/en/"
        w.save("manifest-live.json",{post:{"folders":["Incomplete","keep"],"variantFolders":{"plane":["Incomplete","keep"]}}})
        names={i["id"] for i in w.run("installed",{},"test")["items"]}
        self.assertEqual(names,{"Manual skin","Incomplete","Empty","Unknown","keep"})
        for bad in (".internal","..","../config.blk","keep.txt","Manual skin.","manual skin"):
            with self.assertRaises(ValueError):
                w.run("delete_skins",{"ids":["Manual skin",bad]},"test")
            self.assertTrue((skins/"Manual skin").exists())
        self.assertEqual(w.run("delete_skins",{"ids":["Manual skin","Incomplete","Empty","Unknown"]},"test"),4)
        self.assertEqual({p.name for p in skins.iterdir()},{"keep",".internal","keep.txt"})
        self.assertEqual(w.manifest("live")[post]["folders"],["keep"])
        self.assertEqual(w.manifest("live")[post]["variantFolders"]["plane"],["keep"])
        self.assertTrue((self.game/"config.blk").is_file())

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
        by_id={item["id"]:item for item in result["items"]}
        original,updated=by_id["Original"],by_id["Updated"]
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

    def test_installed_sorts_both_targets_by_most_recent_change(self):
        dev=self.add_dev()
        w.run("set_game",{"target":"dev","path":str(dev)},"test")
        now=time.time_ns()
        for game,target in ((self.game,"live"),(dev,"dev")):
            with self.subTest(target=target):
                skins=game/"UserSkins"
                for name in ("Zulu Latest","Alpha First","Middle Older","Beta Tied"):
                    p=skins/name
                    (p/"textures").mkdir(parents=True)
                    (p/"skin.BLK").write_text("config")
                    (p/"textures"/"skin.DDS").touch()
                files=[("Zulu Latest",40),("Alpha First",30),("Middle Older",10),("Beta Tied",30)]
                for name,offset in files:
                    stamp=now+offset*1_000_000_000
                    os.utime(skins/name/"textures"/"skin.DDS",ns=(stamp,stamp))
                stamp=now+60*1_000_000_000
                unrelated=skins/"Middle Older"/"readme.txt"
                unrelated.touch()
                os.utime(unrelated,ns=(stamp,stamp))
                items=w.run("installed",{"target":target},"test")["items"]
                self.assertEqual([item["id"] for item in items],["Zulu Latest","Alpha First","Beta Tied","Middle Older"])
                self.assertEqual(items[0]["changedAt"],(now+40_000_000_000)//1_000_000)
                self.assertEqual(items[-1]["changedAt"],(now+10_000_000_000)//1_000_000)

    def test_install_birth_time_is_not_lost_when_asset_has_archive_mtime(self):
        with patch.object(w.os,"name","nt"):
            snapshot=type("Info",(),{"st_birthtime_ns":20,"st_ctime_ns":1,"st_mtime_ns":4})()
            self.assertEqual(w.installed_file_times(snapshot),20)

    def test_installed_timestamp_skips_linked_subfolders(self):
        outside=self.base/"out"
        outside.mkdir()
        (outside/"outside.blk").write_text("not a skin")
        inside=self.game/"UserSkins"/"No Skin"
        inside.mkdir()
        try:
            (inside/"link").symlink_to(outside,target_is_directory=True)
        except OSError:
            self.skipTest("directory symlinks are unavailable")
        summary=w.installed_skin_info(inside)
        self.assertEqual(summary[1],0)
        self.assertEqual(summary[3],[])
        with self.assertRaises(ValueError):
            w.run("delete_skins",{"ids":["No Skin/link"]},"test")
        self.assertEqual(w.run("delete_skins",{"ids":["No Skin"]},"test"),1)
        self.assertFalse(inside.exists())
        self.assertEqual((outside/"outside.blk").read_text(),"not a skin")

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

    def test_hangar_distinguishes_flight_data_without_vehicle_id(self):
        def response(data, status=200, markup=""):
            r=w.requests.Response()
            r.status_code=status
            r._content=(markup or w.json.dumps(data)).encode()
            return r
        for replies,expected in [
            ([response({"valid":False}),response({"valid":True,"TAS, km/h":0}),response({},markup="<html></html>")], (True,None,"no_vehicle_id")),
            ([response({"valid":False}),response({"valid":False}),response({},markup="<html></html>")], (True,None,"waiting")),
            ([response({"valid":False}),response({"valid":True,"type":"f_16a_block_10"})], (True,"f_16a_block_10","detected")),
            ([response({"valid":True,"type":"f_16a_block_10"})], (True,"f_16a_block_10","detected")),
            ([response({},403),response({"valid":False}),response({},markup='<li id="ind-type">type=b-29</li>')], (True,"b-29","detected")),
        ]:
            with patch.object(w.requests.Session,"get",side_effect=replies) as get:
                data=w.hangar()
                self.assertEqual((data["online"],data["slug"],data["status"]),expected)
                self.assertFalse(any("map_" in call.args[0] for call in get.call_args_list))
        with patch.object(w.requests.Session,"get",side_effect=w.requests.ConnectionError):
            self.assertEqual(w.hangar()["status"],"offline")

    def test_match_mode_reads_map_metadata_without_image_or_objects(self):
        def reply(data):
            response=w.requests.Response()
            response.status_code=200
            response._content=w.json.dumps(data).encode()
            return response
        for valid in (True,False,None):
            with patch.object(w.requests.Session,"get",side_effect=[reply({"valid":valid}),reply({"valid":True,"type":"f_16a_block_10"})]) as get:
                result=w.run("hangar",{"checkMatch":True},"test")
                self.assertEqual(result["inMatch"],valid)
                self.assertEqual(result["slug"],"f_16a_block_10")
                self.assertEqual([call.args[0].rsplit("/",1)[1] for call in get.call_args_list],["map_info.json","indicators"])

    def test_match_mode_can_detect_map_while_waiting_to_spawn(self):
        def reply(data):
            response=w.requests.Response()
            response.status_code=200
            response._content=w.json.dumps(data).encode()
            return response
        with patch.object(w.requests.Session,"get",side_effect=[reply({"valid":True}),reply({"valid":False}),reply({"valid":False})]) as get:
            result=w.hangar(True)
            self.assertIs(result["inMatch"],True)
            self.assertIsNone(result["slug"])
            self.assertEqual(get.call_count,3)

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
