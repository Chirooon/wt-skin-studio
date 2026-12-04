from pathlib import Path
import tempfile
import worker as w

with tempfile.TemporaryDirectory() as t:
    temp=Path(t)
    w.STATE=temp/"state"
    w.LEGACY=temp/"legacy"
    game=temp/"game"; game.mkdir()
    (game/"config.blk").write_text("test game folder")
    w.run("set_game",{"path":str(game)},"smoke")
    posts=w.run("feed",{"slug":"a_10a_late","sort":"downloads"},"smoke")["posts"]
    options=sorted((p for p in posts if p["download_url"] and 0<p["file_size"]<=5_000_000),key=lambda p:p["file_size"])
    if not options:
        raise SystemExit("No small WT Live archive in first page")
    p=options[0]
    result=w.run("download",{"url":p["download_url"],"post":p["post_url"],"title":p["title"]},"smoke")
    state=w.run("installed",{},"smoke")
    assert result and state["items"] and state["manifest"][p["post_url"]]
    print("WT Live download and original installer verified in temporary UserSkins:",len(result),"skin folder(s).")
