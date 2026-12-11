"""Copy local War Thunder skin folders without crossing links or overwriting another skin."""
from contextlib import contextmanager
import ctypes
import os
from pathlib import Path
import shutil
import stat
import sys
import tempfile


_STAGING_PREFIX = ".wtstudio-copy-"
_REPARSE_POINT = getattr(stat, "FILE_ATTRIBUTE_REPARSE_POINT", 0x400)


class _NoSkin(ValueError):
    pass


def _absolute(path: Path) -> Path:
    return Path(os.path.abspath(os.fspath(path)))


def _reparse(info: os.stat_result) -> bool:
    return stat.S_ISLNK(info.st_mode) or bool(getattr(info, "st_file_attributes", 0) & _REPARSE_POINT)


def _entry(path: Path) -> os.stat_result:
    info = path.lstat()
    if _reparse(info):
        raise ValueError(f"{path.name}: links and reparse points are not copied")
    return info


def _directory(path: Path) -> os.stat_result:
    for folder in (*reversed(path.parents), path):
        info = _entry(folder)
        if not stat.S_ISDIR(info.st_mode):
            raise ValueError(f"{folder.name}: not a folder")
    return info


def _identity(info: os.stat_result) -> tuple:
    return info.st_dev, info.st_ino, stat.S_IFMT(info.st_mode)


def _signature(info: os.stat_result) -> tuple:
    return (*_identity(info), info.st_size, info.st_mtime_ns)


def _roots(source: Path, destination: Path) -> None:
    source_info = _directory(source)
    destination_info = _directory(destination)
    if (source == destination or source.is_relative_to(destination)
            or destination.is_relative_to(source)
            or _identity(source_info) == _identity(destination_info)):
        raise ValueError("Source and destination must be separate, non-nested folders")


def _plan(source: Path) -> tuple[list[Path], list[tuple[Path, os.stat_result]]]:
    folders: list[Path] = []
    files: list[tuple[Path, os.stat_result]] = []
    queue = [source]
    has_blk = False
    while queue:
        folder = queue.pop()
        _directory(folder)
        for child in folder.iterdir():
            info = _entry(child)
            rel = child.relative_to(source)
            if stat.S_ISDIR(info.st_mode):
                folders.append(rel)
                queue.append(child)
            elif stat.S_ISREG(info.st_mode):
                files.append((rel, info))
                has_blk |= child.suffix.casefold() == ".blk"
            else:
                raise ValueError(f"{child.name}: not a regular file or folder")
    if not has_blk:
        raise _NoSkin("No .blk file found")
    return sorted(folders, key=lambda x: (len(x.parts), str(x).casefold())), files


@contextmanager
def _open_source(path: Path, expected: os.stat_result):
    # Recheck the file and its ancestors, and verify the opened file before reading.
    _directory(path.parent)
    if _signature(_entry(path)) != _signature(expected):
        raise ValueError(f"{path.name}: source changed while copying")
    flags = os.O_RDONLY | getattr(os, "O_NOFOLLOW", 0) | getattr(os, "O_BINARY", 0)
    fd = os.open(path, flags)
    with os.fdopen(fd, "rb") as source:
        actual = os.fstat(source.fileno())
        if _reparse(actual) or _signature(actual) != _signature(expected):
            raise ValueError(f"{path.name}: source changed while copying")
        yield source
        if _signature(os.fstat(source.fileno())) != _signature(expected):
            raise ValueError(f"{path.name}: source changed while copying")


def _publish(source: Path, destination: Path) -> None:
    # POSIX rename can overwrite an empty directory; Windows rename cannot.
    if os.name == "nt":
        os.rename(source, destination)
        return
    libc = ctypes.CDLL(None, use_errno=True)
    src, dst = os.fsencode(source), os.fsencode(destination)
    if sys.platform.startswith("linux") and hasattr(libc, "renameat2"):
        rename = libc.renameat2
        rename.argtypes = [ctypes.c_int, ctypes.c_char_p, ctypes.c_int, ctypes.c_char_p, ctypes.c_uint]
        result = rename(-100, src, -100, dst, 1)  # AT_FDCWD, RENAME_NOREPLACE
    elif sys.platform == "darwin" and hasattr(libc, "renamex_np"):
        rename = libc.renamex_np
        rename.argtypes = [ctypes.c_char_p, ctypes.c_char_p, ctypes.c_uint]
        result = rename(src, dst, 4)  # RENAME_EXCL
    else:
        raise OSError("Safe no-overwrite publication is not available on this platform")
    if result != 0:
        code = ctypes.get_errno()
        raise OSError(code, os.strerror(code), str(destination))


def copy_skin_folder(source: Path, destination_root: Path) -> bool:
    """Copy one complete skin to a new name in destination_root, or skip a name collision."""
    source, destination_root = _absolute(source), _absolute(destination_root)
    _roots(source, destination_root)
    if not source.name or source.name.startswith(_STAGING_PREFIX):
        raise ValueError("Not a skin folder")
    folders, files = _plan(source)
    target = destination_root / source.name
    if os.path.lexists(target):
        return False

    original_destination = _identity(_directory(destination_root))
    with tempfile.TemporaryDirectory(prefix=_STAGING_PREFIX, dir=destination_root) as tmp:
        staged = Path(tmp) / "skin"
        staged.mkdir()
        for folder in folders:
            (staged / folder).mkdir()
        for rel, expected in files:
            dest = staged / rel
            with _open_source(source / rel, expected) as src, dest.open("xb") as out:
                shutil.copyfileobj(src, out, length=1024 * 1024)
        if _identity(_directory(destination_root)) != original_destination:
            raise ValueError("Destination changed while copying")
        try:
            _publish(staged, target)
        except FileExistsError:
            return False
    return True


def copy_skin_folders(source_root: Path, destination_root: Path) -> dict:
    """Copy eligible top-level folders; report duplicates, ineligible folders and per-skin errors."""
    source_root, destination_root = _absolute(source_root), _absolute(destination_root)
    _roots(source_root, destination_root)
    result = {"copied": 0, "skipped": 0, "failed": 0, "errors": [], "names": [], "skipped_loose": 0}
    for path in sorted(source_root.iterdir(), key=lambda p: p.name.casefold()):
        if path.name.startswith(_STAGING_PREFIX):
            continue
        try:
            info = _entry(path)
            if not stat.S_ISDIR(info.st_mode):
                if stat.S_ISREG(info.st_mode) and path.suffix.casefold() == ".blk":
                    result["skipped"] += 1
                    result["skipped_loose"] += 1
                continue  # Never guess which textures a loose configuration owns.
            if copy_skin_folder(path, destination_root):
                result["copied"] += 1
                result["names"].append(path.name)
            else:
                result["skipped"] += 1
        except _NoSkin:
            result["skipped"] += 1
        except (ValueError, OSError) as exc:
            result["failed"] += 1
            reason = getattr(exc, "strerror", None) or str(exc)
            result["errors"].append(f"{path.name}: {reason}")
    return result
