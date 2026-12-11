"""Portable names for the outer folders of WT Live skin downloads."""
from __future__ import annotations

import re
import unicodedata

_MAX_UTF16 = 76
_MAX_UTF8 = 150
_RESERVED = frozenset(
    {"CON", "PRN", "AUX", "NUL"}
    | {f"COM{i}" for i in range(10)}
    | {f"LPT{i}" for i in range(10)}
)
_ASCII_PUNCTUATION = frozenset("-_.()[]+'&")
_PUNCTUATION_MAP = str.maketrans({
    "\u2010": "-", "\u2011": "-", "\u2012": "-", "\u2013": "-", "\u2014": "-",
    "\u2015": "-", "\u2212": "-", "\u2018": "'", "\u2019": "'",
})


def _clean(value: str) -> str:
    pieces: list[str] = []
    after_letter = False
    for ch in unicodedata.normalize("NFKC", value).translate(_PUNCTUATION_MAP):
        kind = unicodedata.category(ch)
        if kind[0] in "LN" or (kind[0] == "M" and after_letter and not _variation_selector(ch)):
            pieces.append(ch)
            after_letter = True
        elif ch in _ASCII_PUNCTUATION:
            pieces.append(ch)
            after_letter = False
        else:
            pieces.append(" ")
            after_letter = False
    cleaned = unicodedata.normalize("NFC", re.sub(r" +", " ", "".join(pieces)).strip(" .-_"))
    return cleaned if any(unicodedata.category(ch)[0] in "LN" for ch in cleaned) else ""


def _variation_selector(ch: str) -> bool:
    cp = ord(ch)
    return 0xFE00 <= cp <= 0xFE0F or 0xE0100 <= cp <= 0xE01EF


def _clip(name: str, suffix: str) -> str:
    end = b8 = u16 = 0
    for i, ch in enumerate(name):
        b8 += len(ch.encode("utf-8"))
        u16 += 2 if ord(ch) > 0xFFFF else 1
        if b8 > _MAX_UTF8 - len(suffix) or u16 > _MAX_UTF16 - len(suffix):
            break
        end = i + 1
    return name[:end].rstrip(" .-_")


def _reserved(value: str) -> bool:
    # Device names are reserved even when followed by an extension.
    return value.split(".", 1)[0].rstrip().upper() in _RESERVED


def skin_folder_name(title: str, fallback: str = "Skin", part: int | None = None) -> str:
    """Return one safe path segment; callers handle uniqueness at the destination."""
    if part is not None and (type(part) is not int or not 1 <= part <= 999999):
        raise ValueError("Invalid skin part number.")
    suffix = f" - {part}" if part is not None else ""
    for candidate in (title, fallback, "Skin"):
        clipped = _clip(_clean(candidate), suffix)
        if any(c.isalnum() for c in clipped):
            break
    result = clipped + suffix
    if _reserved(result):
        # Never prepend '.', which the app treats as a hidden skin.
        result = _clip("Skin " + clipped, suffix) + suffix
    return result
