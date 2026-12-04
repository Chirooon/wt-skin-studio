from pathlib import Path
import tempfile
import worker as w

with tempfile.TemporaryDirectory() as t:
    w.STATE=Path(t)
    print("WT Local:",w.run("hangar",{},"smoke"),flush=True)
    fleet=w.run("catalog",{},"smoke")
    print("WT Live catalog:",len(fleet),"vehicles",flush=True)
    slug=next(x["slug"] for x in fleet if x["slug"] in ("f_16a_block_10","a_10a_late"))
    result=w.run("feed",{"slug":slug,"page":0,"sort":"downloads"},"smoke")
    from urllib.parse import urlparse
    print("WT Live feed:",slug,len(result["posts"]),"posts",flush=True)
    print("Images:",sorted({urlparse(p["thumbnail_url"]).hostname for p in result["posts"] if p["thumbnail_url"]}),flush=True)
    print("Download hosts:",sorted({urlparse(p["download_url"]).hostname for p in result["posts"] if p["download_url"]}),flush=True)
    assert result["posts"],"Expected at least one WT Live result"
