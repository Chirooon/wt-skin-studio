"""Install the latest public Windows build from the project's GitHub releases."""
import hashlib
from pathlib import Path
import re
import subprocess
import tempfile
from urllib.parse import urlparse

import requests

REPOSITORY = "Chirooon/wt-skin-studio"
LATEST = f"https://api.github.com/repos/{REPOSITORY}/releases/latest"
MAX_SIZE = 256 * 1024 * 1024


def version(number):
    if not isinstance(number, str) or not re.fullmatch(r"[0-9]{1,5}\.[0-9]{1,5}\.[0-9]{1,5}", number):
        raise ValueError("Invalid release version.")
    return tuple(map(int, number.split(".")))


def installer(release, tag, current):
    if not isinstance(tag, str) or not tag.startswith("v") or version(tag[1:]) <= version(current):
        raise ValueError("Expected a newer stable release.")
    if release.get("draft") or release.get("prerelease") or release.get("tag_name") != tag:
        raise ValueError("The latest release changed. Check for updates again.")
    name = f"TarmacWT-{tag[1:]}-windows-x64-setup.exe"
    url = f"https://github.com/{REPOSITORY}/releases/download/{tag}/{name}"
    for asset in release.get("assets", []):
        if asset.get("name") != name or asset.get("state") != "uploaded":
            continue
        size, digest = asset.get("size"), asset.get("digest")
        if (asset.get("browser_download_url") == url and isinstance(size, int)
                and 0 < size <= MAX_SIZE and isinstance(digest, str)
                and re.fullmatch("sha256:[0-9a-f]{64}", digest)):
            return url, size, digest[7:]
    raise ValueError("No verifiable Windows installer is available.")


def install_update(tag, current, folder):
    # The WebView supplies only the displayed tag. Resolve the file and digest independently.
    with requests.Session() as session:
        session.trust_env = False
        session.headers["User-Agent"] = "TarmacWT/" + current
        with session.get(LATEST, timeout=(6, 12), allow_redirects=False) as response:
            if response.status_code != 200:
                raise ValueError("GitHub release lookup failed.")
            url, size, expected = installer(response.json(), tag, current)
        folder.mkdir(parents=True, exist_ok=True)
        for previous in folder.glob("studio-*.exe"):
            try:
                previous.unlink()
            except OSError:
                pass
        with session.get(url, stream=True, timeout=(10, 30)) as response:
            response.raise_for_status()
            target = urlparse(response.url)
            if target.scheme != "https" or target.hostname not in ("github.com", "release-assets.githubusercontent.com", "objects.githubusercontent.com"):
                raise ValueError("Unexpected release host.")
            digest = hashlib.sha256()
            with tempfile.NamedTemporaryFile(dir=folder, prefix="studio-", suffix=".exe", delete=False) as file:
                path = Path(file.name)
                try:
                    for chunk in response.iter_content(128 * 1024):
                        if file.tell() + len(chunk) > size:
                            raise ValueError("Unexpected download size.")
                        file.write(chunk)
                        digest.update(chunk)
                    if file.tell() != size or digest.hexdigest() != expected:
                        raise ValueError("The installer did not match the GitHub release.")
                    file.close()
                    # NSIS reuses the registered installation and relaunches after a successful upgrade.
                    subprocess.Popen([str(path), "/P", "/UPDATE", "/R"], cwd=folder,
                                     stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
                except Exception:
                    file.close()
                    path.unlink(missing_ok=True)
                    raise
