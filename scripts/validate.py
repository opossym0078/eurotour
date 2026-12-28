#!/usr/bin/env python3
"""Eurotour zero-dependency regression & integrity validation suite.

Runs with Python 3.10-3.14 stdlib only (no third-party packages).
Exits 0 on pass, 1 on any invariant violation.
"""

from __future__ import annotations

import json
import math
import re
import sys
from datetime import datetime
from html.parser import HTMLParser
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parent.parent

VALID_CC = {"fr", "de", "ch", "li", "at", "it", "hu", "tr"}
VALID_LIFT_KIND = {"lift", "snow", "boat"}
VALID_WALK_KIND = {"walk", "xfer"}
VALID_SEG_KIND = {"car", "rail", "metro", "bus", "xfer"}
VALID_ELEV_MODE = {"car", "rail", "metro", "bus", "walk", "lift", "boat", "snow"}
KEY_LIFT_KEYWORDS = (
    "sass pordoi",
    "salzbergbahn",
    "dachstein",
    "krippenstein",
)
DRONE_RE = re.compile(r"дрон|drone|mavic|квадрокоптер|бпла", re.IGNORECASE)
CURRENCY_NOTE_RE = re.compile(
    r"валют|обмен\s+валют|курс\s+валют|форинт|наличн[^\n\"']{0,40}франк|франк[^\n\"']{0,40}наличн",
    re.IGNORECASE,
)
ISTANBUL_RELIC_RE = re.compile(
    r"без\s+алкоголя|алкогол\w*\s+запрет|запрет\s+подъём|не\s+более\s+100\s*м|<\s*100\s*м",
    re.IGNORECASE,
)

# Real OSM ground-truth reference anchors (Guard 5 & D7)
OSM_RIEHEN = (47.58331, 7.65195)
OSM_WEIL_AM_RHEIN = (47.59410, 7.60789)
OSM_LOERRACH_STETTEN = (47.60180, 7.65918)
OSM_LOERRACH_SCHWARZWALDSTR = (47.62468, 7.67257)
OSM_BASEL_SBB = (47.54740, 7.58960)
OSM_KELENFOLD = (47.46430, 19.02060)
OSM_KALVIN_TER = (47.48990, 19.06137)
OSM_DEAK_TER = (47.49810, 19.05427)
OSM_BUD_T2 = (47.43209, 19.26070)
OSM_BUD_100E = (47.43259, 19.26135)
OSM_CDG_T1 = (49.01351, 2.54186)
OSM_CDG_T1_RER = (49.00988, 2.56127)
OSM_IST_TERMINAL = (41.25922, 28.74183)
OSM_AYA_YORGI_SUMMIT = (40.84894, 29.11898)
OSM_WENGEN_BHF = (46.60501, 7.92087)
OSM_LAUTERBRUNNEN_BHF = (46.59836, 7.90804)
OSM_GRINDELWALD_TERMINAL_GONDOLA = (46.62470, 8.01855)
OSM_GRINDELWALD_TERMINAL_BOB = (46.62552, 8.01716)

ASSET_DIRS = ("css", "js", "data", "vendor", "fonts")
REQUIRED_DOM_IDS = {
    "map",
    "top",
    "vpBtn",
    "themeBtn",
    "todayBtn",
    "fitBtn",
    "strip",
    "cards",
    "pop",
    "sheet",
    "shd",
    "tabs",
    "sbody",
    "gps",
    "gtoast",
    "a2hs",
    "a2t",
    "a2b",
}
REQUIRED_FONTS = (
    "fonts/onest-cyrillic.woff2",
    "fonts/onest-latin-ext.woff2",
    "fonts/onest-latin.woff2",
)
TRIP_DATA_FILES = (
    "itinerary.json",
    "routes.json",
    "places-extra.json",
    "viewpoints.json",
    "guide.json",
)
DATA_FILES = TRIP_DATA_FILES + ("basemap.json",)


class Validator:
    def __init__(self) -> None:
        self.errors: list[str] = []
        self.warnings: list[str] = []
        self.passed: int = 0

    def check(self, cond: bool, msg: str) -> bool:
        if cond:
            self.passed += 1
            return True
        self.errors.append(msg)
        return False

    def fail(self, msg: str) -> None:
        self.errors.append(msg)

    def warn(self, msg: str) -> None:
        self.warnings.append(msg)


# ---------------------------------------------------------------------------
# Geometry & parsing helpers
# ---------------------------------------------------------------------------


def hv(a: list[float] | tuple[float, float], b: list[float] | tuple[float, float]) -> float:
    """Haversine distance in meters between [lat, lng] points."""
    r = 6371000.0
    p1 = math.radians(a[0])
    p2 = math.radians(b[0])
    dp = math.radians(b[0] - a[0])
    dl = math.radians(b[1] - a[1])
    x = math.sin(dp / 2.0) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2.0) ** 2
    return 2.0 * r * math.asin(math.sqrt(min(1.0, max(0.0, x))))


def in_europe_bbox(pt: Any) -> bool:
    if not isinstance(pt, (list, tuple)) or len(pt) < 2:
        return False
    lat, lng = pt[0], pt[1]
    if not (isinstance(lat, (int, float)) and isinstance(lng, (int, float))):
        return False
    if not (math.isfinite(lat) and math.isfinite(lng)):
        return False
    return 41.0 <= lat <= 52.0 and -2.0 <= lng <= 24.0


def in_trip_bbox(pt: Any, trip_id: str) -> bool:
    if trip_id == "eurotour":
        return in_europe_bbox(pt)
    if not isinstance(pt, (list, tuple)) or len(pt) < 2:
        return False
    lat, lng = pt[0], pt[1]
    if not (isinstance(lat, (int, float)) and isinstance(lng, (int, float))):
        return False
    if not (math.isfinite(lat) and math.isfinite(lng)):
        return False
    if trip_id == "istanbul":
        return 40.4 <= lat <= 41.6 and 28.2 <= lng <= 29.8
    return 30.0 <= lat <= 60.0 and -10.0 <= lng <= 55.0


def decode_poly5(encoded: str) -> list[list[float]]:
    """Decode a Google Polyline5 string (scale 1e5) into [[lat, lng], ...]."""
    if not isinstance(encoded, str) or not encoded:
        raise ValueError("empty polyline string")
    pts: list[list[float]] = []
    idx = 0
    n = len(encoded)
    lat = 0
    lng = 0
    while idx < n:
        for coord_i in range(2):
            shift = 0
            result = 0
            while True:
                if idx >= n:
                    raise ValueError("truncated polyline5 encoding")
                b = ord(encoded[idx]) - 63
                idx += 1
                if b < 0:
                    raise ValueError(f"invalid polyline5 byte at offset {idx - 1}")
                result |= (b & 0x1F) << shift
                shift += 5
                if b < 0x20:
                    break
            delta = ~(result >> 1) if (result & 1) else (result >> 1)
            if coord_i == 0:
                lat += delta
            else:
                lng += delta
        pts.append([lat / 1e5, lng / 1e5])
    return pts


def poly_length_m(pts: list[list[float]]) -> float:
    return sum(hv(pts[i], pts[i + 1]) for i in range(len(pts) - 1))


def max_vertex_hop_m(pts: list[list[float]]) -> float:
    if len(pts) < 2:
        return 0.0
    return max(hv(pts[i], pts[i + 1]) for i in range(len(pts) - 1))


def pt_to_seg_m(
    p: list[float] | tuple[float, float],
    a: list[float] | tuple[float, float],
    b: list[float] | tuple[float, float],
) -> float:
    """Distance in meters from point p to segment a-b via local equirectangular projection."""
    lat0 = math.radians(p[0])
    cos0 = math.cos(lat0)
    m_per_deg = 111194.9266
    px, py = p[1] * cos0 * m_per_deg, p[0] * m_per_deg
    ax, ay = a[1] * cos0 * m_per_deg, a[0] * m_per_deg
    bx, by = b[1] * cos0 * m_per_deg, b[0] * m_per_deg
    dx, dy = bx - ax, by - ay
    denom = dx * dx + dy * dy
    if denom < 1e-12:
        return math.hypot(px - ax, py - ay)
    t = max(0.0, min(1.0, ((px - ax) * dx + (py - ay) * dy) / denom))
    cx, cy = ax + t * dx, ay + t * dy
    return math.hypot(px - cx, py - cy)


def pt_to_poly_m(
    p: list[float] | tuple[float, float],
    pts: list[list[float]],
) -> float:
    """Minimum distance in meters from point p to polyline pts (vertices and edges)."""
    if not pts:
        return 999999.0
    if len(pts) == 1:
        return hv(p, pts[0])
    best = min(hv(p, pt) for pt in pts)
    for i in range(len(pts) - 1):
        d = pt_to_seg_m(p, pts[i], pts[i + 1])
        if d < best:
            best = d
    return best


def find_sharp_reversals(
    pts: list[list[float]],
    cos_thresh: float = 0.85,
    min_leg_m: float = 40.0,
) -> list[tuple[int, float, float, float, list[float]]]:
    """Return (idx, cos_back, leg1_m, leg2_m, pt) for sharp ~180 deg U-turn spurs.

    Vectors point outward from vertex pts[i] along both adjacent legs (prev - cur
    and next - cur) in local equirectangular meters; a 180 deg reversal yields +1.0.
    """
    hits: list[tuple[int, float, float, float, list[float]]] = []
    for i in range(1, len(pts) - 1):
        a, b, c = pts[i - 1], pts[i], pts[i + 1]
        leg1 = hv(a, b)
        leg2 = hv(b, c)
        if leg1 <= min_leg_m or leg2 <= min_leg_m:
            continue
        cos0 = math.cos(math.radians(b[0]))
        v1x, v1y = (a[1] - b[1]) * cos0, a[0] - b[0]
        v2x, v2y = (c[1] - b[1]) * cos0, c[0] - b[0]
        n1 = math.hypot(v1x, v1y)
        n2 = math.hypot(v2x, v2y)
        if n1 < 1e-12 or n2 < 1e-12:
            continue
        cos_back = (v1x * v2x + v1y * v2y) / (n1 * n2)
        if cos_back > cos_thresh:
            hits.append((i, cos_back, leg1, leg2, b))
    return hits


def extract_xf_ll(item: Any) -> list[float] | None:
    """Extract [lat, lng] from either a bare coordinate pair or an xfer dict."""
    if isinstance(item, dict):
        ll = item.get("ll")
        return ll if isinstance(ll, list) and len(ll) >= 2 else None
    if isinstance(item, list) and len(item) >= 2:
        return [item[0], item[1]]
    return None


def check_no_passthrough(
    v: Validator,
    owner: str,
    pts: list[list[float]],
    xll: list[float] | tuple[float, float],
    xf_label: str,
) -> None:
    """Guard 2: ensure interior of pts does not pass within < 60 m of xll without splitting."""
    n = len(pts)
    if n < 2:
        return
    starts_at_xf = hv(pts[0], xll) <= 60.0
    ends_at_xf = hv(pts[-1], xll) <= 60.0
    if n == 2:
        if not starts_at_xf and not ends_at_xf:
            d_seg = pt_to_seg_m(xll, pts[0], pts[1])
            v.check(
                d_seg >= 60.0,
                f"D[G2]: {owner} passes through {xf_label} without splitting (segment {d_seg:.1f} m < 60 m)",
            )
        return

    lo = 1
    if starts_at_xf:
        lo = 0
        while lo < n and hv(pts[lo], xll) < 60.0:
            lo += 1
    hi = n - 1
    if ends_at_xf:
        hi = n
        while hi > 0 and hv(pts[hi - 1], xll) < 60.0:
            hi -= 1
    if lo >= hi:
        return

    min_v = min(hv(pts[i], xll) for i in range(lo, hi))
    v.check(
        min_v >= 60.0,
        f"D[G2]: {owner} passes through {xf_label} without splitting (interior vertex {min_v:.1f} m < 60 m)",
    )
    if hi - lo >= 2:
        min_seg = min(pt_to_seg_m(xll, pts[i], pts[i + 1]) for i in range(lo, hi - 1))
        v.check(
            min_seg >= 55.0,
            f"D[G2]: {owner} passes through {xf_label} without splitting (interior edge {min_seg:.1f} m < 55 m)",
        )


def parse_leg_km(text: Any) -> float | None:
    if not isinstance(text, str):
        return None
    m = re.search(r"(\d+(?:[.,]\d+)?)\s*км", text)
    if not m:
        return None
    return float(m.group(1).replace(",", "."))


def parse_leg_min(text: Any) -> int | None:
    if not isinstance(text, str):
        return None
    m_hm = re.search(r"(\d+)\s*ч(?:\s*(\d+))?", text)
    if m_hm:
        hrs = int(m_hm.group(1))
        mins = int(m_hm.group(2)) if m_hm.group(2) else 0
        return hrs * 60 + mins
    m_m = re.search(r"(\d+)\s*мин", text)
    if m_m:
        return int(m_m.group(1))
    return None


def is_external_ref(ref: str) -> bool:
    low = ref.strip().lower()
    return (
        not low
        or low.startswith(("http://", "https://", "//", "data:", "mailto:", "tel:", "blob:", "#"))
    )


# ---------------------------------------------------------------------------
# HTML / JS static inspection helpers
# ---------------------------------------------------------------------------


class ShellHTMLParser(HTMLParser):
    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.ids: set[str] = set()
        self.inline_handlers: list[tuple[str, str]] = []
        self.local_refs: list[tuple[str, str, str]] = []
        self.has_bundler_template = False

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        t = tag.lower()
        attr_map: dict[str, str] = {}
        for k, v in attrs:
            kl = k.lower()
            val = v or ""
            attr_map[kl] = val
            if kl == "id" and val:
                self.ids.add(val)
            if kl.startswith("on") and len(kl) > 2:
                self.inline_handlers.append((t, kl))
        if t == "template" and attr_map.get("id") == "__bundler_thumbnail":
            self.has_bundler_template = True
        if t == "link" and "href" in attr_map:
            self.local_refs.append(("link", "href", attr_map["href"]))
        if t == "script" and "src" in attr_map:
            self.local_refs.append(("script", "src", attr_map["src"]))


_REGEX_PREV_KEYWORDS = {
    "return",
    "case",
    "throw",
    "in",
    "of",
    "typeof",
    "void",
    "delete",
    "else",
    "do",
    "yield",
    "await",
}
_REGEX_PREV_CHARS = set("=(,[!&|?:;{~+-*%^<>")


def strip_js_comments(src: str) -> str:
    """Strip // and /* */ comments from JS while preserving strings, templates, and regexes."""
    out: list[str] = []
    i = 0
    n = len(src)
    last_sig = ""
    last_word = ""
    tmpl_brace_stack: list[int] = []

    def prev_allows_regex() -> bool:
        if not last_sig:
            return True
        if last_sig in _REGEX_PREV_CHARS:
            return True
        if last_word in _REGEX_PREV_KEYWORDS:
            return True
        return False

    while i < n:
        ch = src[i]
        nxt = src[i + 1] if i + 1 < n else ""

        # Line comment
        if ch == "/" and nxt == "/":
            i += 2
            while i < n and src[i] != "\n":
                i += 1
            continue

        # Block comment
        if ch == "/" and nxt == "*":
            i += 2
            while i + 1 < n and not (src[i] == "*" and src[i + 1] == "/"):
                if src[i] == "\n":
                    out.append("\n")
                i += 1
            i += 2
            out.append(" ")
            continue

        # Regex literal
        if ch == "/" and prev_allows_regex():
            out.append(ch)
            i += 1
            in_class = False
            while i < n:
                c = src[i]
                out.append(c)
                if c == "\\" and i + 1 < n:
                    i += 1
                    out.append(src[i])
                elif c == "[":
                    in_class = True
                elif c == "]":
                    in_class = False
                elif c == "/" and not in_class:
                    i += 1
                    while i < n and src[i].isalpha():
                        out.append(src[i])
                        i += 1
                    break
                elif c == "\n":
                    i += 1
                    break
                i += 1
            last_sig = "/"
            last_word = ""
            continue

        # Single / double quoted string
        if ch in ("'", '"'):
            quote = ch
            out.append(ch)
            i += 1
            while i < n:
                c = src[i]
                out.append(c)
                if c == "\\" and i + 1 < n:
                    i += 1
                    out.append(src[i])
                elif c == quote:
                    i += 1
                    break
                i += 1
            last_sig = quote
            last_word = ""
            continue

        # Template literal
        if ch == "`":
            out.append(ch)
            i += 1
            while i < n:
                c = src[i]
                out.append(c)
                if c == "\\" and i + 1 < n:
                    i += 1
                    out.append(src[i])
                    i += 1
                elif c == "`":
                    i += 1
                    break
                elif c == "$" and i + 1 < n and src[i + 1] == "{":
                    out.append("{")
                    i += 2
                    tmpl_brace_stack.append(1)
                    last_sig = "{"
                    last_word = ""
                    break
                else:
                    i += 1
            else:
                last_sig = "`"
                last_word = ""
            continue

        # Resume template literal after matching '}'
        if tmpl_brace_stack:
            if ch == "{":
                tmpl_brace_stack[-1] += 1
            elif ch == "}":
                tmpl_brace_stack[-1] -= 1
                if tmpl_brace_stack[-1] == 0:
                    tmpl_brace_stack.pop()
                    out.append("}")
                    i += 1
                    while i < n:
                        c = src[i]
                        out.append(c)
                        if c == "\\" and i + 1 < n:
                            i += 1
                            out.append(src[i])
                            i += 1
                        elif c == "`":
                            i += 1
                            break
                        elif c == "$" and i + 1 < n and src[i + 1] == "{":
                            out.append("{")
                            i += 2
                            tmpl_brace_stack.append(1)
                            last_sig = "{"
                            last_word = ""
                            break
                        else:
                            i += 1
                    last_sig = "`"
                    last_word = ""
                    continue

        out.append(ch)
        if ch.isalnum() or ch in ("_", "$"):
            # Read full identifier word
            start = i
            i += 1
            while i < n and (src[i].isalnum() or src[i] in ("_", "$")):
                out.append(src[i])
                i += 1
            last_word = src[start:i]
            last_sig = last_word[-1]
            continue
        if not ch.isspace():
            last_sig = ch
            last_word = ""
        i += 1

    return "".join(out)


def _extract_binding_names(decl_lhs: str) -> list[str]:
    """Extract bound identifier names from simple, object, or array destructuring LHS."""
    s = decl_lhs.strip()
    if not s:
        return []
    if re.fullmatch(r"[A-Za-z_$][\w$]*", s):
        return [s]
    names: list[str] = []
    if s.startswith("{") and s.endswith("}"):
        inner = s[1:-1]
        for part in _split_top_level(inner, ","):
            part = part.strip()
            if not part:
                continue
            if part.startswith("..."):
                names.extend(_extract_binding_names(part[3:]))
                continue
            part = _strip_default_val(part)
            if ":" in part:
                _, rhs = part.split(":", 1)
                names.extend(_extract_binding_names(rhs))
            else:
                names.extend(_extract_binding_names(part))
        return names
    if s.startswith("[") and s.endswith("]"):
        inner = s[1:-1]
        for part in _split_top_level(inner, ","):
            part = part.strip()
            if not part:
                continue
            if part.startswith("..."):
                part = part[3:]
            part = _strip_default_val(part)
            names.extend(_extract_binding_names(part))
        return names
    return names


def _split_top_level(text: str, sep: str = ",") -> list[str]:
    parts: list[str] = []
    cur: list[str] = []
    depth = 0
    in_str: str | None = None
    i = 0
    while i < len(text):
        c = text[i]
        if in_str:
            cur.append(c)
            if c == "\\" and i + 1 < len(text):
                i += 1
                cur.append(text[i])
            elif c == in_str:
                in_str = None
        else:
            if c in ("'", '"', "`"):
                in_str = c
                cur.append(c)
            elif c in "([{":
                depth += 1
                cur.append(c)
            elif c in ")]}":
                depth = max(0, depth - 1)
                cur.append(c)
            elif c == sep and depth == 0:
                parts.append("".join(cur))
                cur = []
            else:
                cur.append(c)
        i += 1
    if cur:
        parts.append("".join(cur))
    return parts


def _strip_default_val(expr: str) -> str:
    depth = 0
    for i, c in enumerate(expr):
        if c in "([{":
            depth += 1
        elif c in ")]}":
            depth = max(0, depth - 1)
        elif c == "=" and depth == 0:
            return expr[:i].strip()
    return expr.strip()


def parse_js_exports(clean_src: str) -> tuple[set[str], list[tuple[str, list[tuple[str, str]]]], list[str]]:
    """Return (direct_exports, reexports[(spec, [(orig, alias)])], star_reexports[spec])."""
    exports: set[str] = set()
    reexports: list[tuple[str, list[tuple[str, str]]]] = []
    star_reexports: list[str] = []

    # export default ...
    if re.search(r"(?:^|[;\n])\s*export\s+default\b", clean_src):
        exports.add("default")

    # export [async] function[*] name
    for m in re.finditer(r"(?:^|[;\n])\s*export\s+(?:async\s+)?function\s*\*?\s*([A-Za-z_$][\w$]*)", clean_src):
        exports.add(m.group(1))

    # export class Name
    for m in re.finditer(r"(?:^|[;\n])\s*export\s+class\s+([A-Za-z_$][\w$]*)", clean_src):
        exports.add(m.group(1))

    # export const/let/var ...
    for m in re.finditer(r"(?:^|[;\n])\s*export\s+(?:const|let|var)\s+", clean_src):
        pos = m.end()
        # Scan until top-level ';' or newline ending statement
        depth = 0
        in_str: str | None = None
        end = pos
        while end < len(clean_src):
            c = clean_src[end]
            if in_str:
                if c == "\\" and end + 1 < len(clean_src):
                    end += 2
                    continue
                if c == in_str:
                    in_str = None
            else:
                if c in ("'", '"', "`"):
                    in_str = c
                elif c in "([{":
                    depth += 1
                elif c in ")]}":
                    depth = max(0, depth - 1)
                elif c == ";" and depth == 0:
                    break
                elif c == "\n" and depth == 0:
                    # Peek next non-space token; stop if next line starts a new export/import/statement
                    rest = clean_src[end + 1 :].lstrip()
                    if re.match(r"(?:export|import|function|async\s+function|class|const|let|var|if|for|while|switch|try|return)\b", rest):
                        break
            end += 1
        decl_body = clean_src[pos:end]
        for declarator in _split_top_level(decl_body, ","):
            lhs = _strip_default_val(declarator)
            for name in _extract_binding_names(lhs):
                exports.add(name)

    # export * as ns from './x.js' / export * from './x.js'
    for m in re.finditer(
        r"""(?:^|[;\n])\s*export\s+\*\s+(?:as\s+([A-Za-z_$][\w$]*)\s+)?from\s*['"]([^'"]+)['"]""",
        clean_src,
    ):
        alias, spec = m.group(1), m.group(2)
        if alias:
            exports.add(alias)
            reexports.append((spec, []))
        else:
            star_reexports.append(spec)

    # export { a, b as c } [from './x.js']
    for m in re.finditer(
        r"""(?:^|[;\n])\s*export\s*\{([^}]*)\}(?:\s*from\s*['"]([^'"]+)['"])?""",
        clean_src,
        re.DOTALL,
    ):
        body, spec = m.group(1), m.group(2)
        pairs: list[tuple[str, str]] = []
        for item in body.split(","):
            item = item.strip()
            if not item:
                continue
            as_m = re.fullmatch(r"([A-Za-z_$][\w$]*)\s+as\s+([A-Za-z_$][\w$]*)", item)
            if as_m:
                orig, alias = as_m.group(1), as_m.group(2)
            else:
                orig = alias = item
            exports.add(alias)
            pairs.append((orig, alias))
        if spec:
            reexports.append((spec, pairs))

    return exports, reexports, star_reexports


def parse_js_imports(clean_src: str) -> list[tuple[str, list[str]]]:
    """Return list of (module_specifier, required_exported_names)."""
    imports: list[tuple[str, list[str]]] = []

    # Side-effect import: import './x.js'
    for m in re.finditer(r"""(?:^|[;\n])\s*import\s*['"]([^'"]+)['"]""", clean_src):
        imports.append((m.group(1), []))

    # Static import with clause: import <clause> from '<spec>'
    for m in re.finditer(
        r"""(?:^|[;\n])\s*import\s+((?:[^;'"]|\n)+?)\s+from\s*['"]([^'"]+)['"]""",
        clean_src,
        re.DOTALL,
    ):
        clause = m.group(1).strip()
        spec = m.group(2)
        # Skip accidental match spanning dynamic import(...)
        if clause.startswith("(") or "\nexport " in clause:
            continue
        needed: list[str] = []

        # Extract { ... } named imports
        brace_m = re.search(r"\{([^}]*)\}", clause, re.DOTALL)
        if brace_m:
            for item in brace_m.group(1).split(","):
                item = item.strip()
                if not item:
                    continue
                as_m = re.fullmatch(r"([A-Za-z_$][\w$]*)\s+as\s+[A-Za-z_$][\w$]*", item)
                needed.append(as_m.group(1) if as_m else item)
            rest = (clause[: brace_m.start()] + clause[brace_m.end() :]).strip().strip(",").strip()
        else:
            rest = clause

        # Namespace import (* as ns) requires no single named symbol, only valid module
        if rest:
            for part in rest.split(","):
                p = part.strip()
                if not p or p.startswith("*"):
                    continue
                if re.fullmatch(r"[A-Za-z_$][\w$]*", p):
                    needed.append("default")

        imports.append((spec, needed))

    return imports


# ---------------------------------------------------------------------------
# Section A: Asset, PWA & CI Sync
# ---------------------------------------------------------------------------


def validate_section_a(v: Validator) -> None:
    # 1. sw.js SHELL <-> disk sync
    sw_path = ROOT / "sw.js"
    if not v.check(sw_path.is_file(), "A: Missing sw.js"):
        return
    sw_text = sw_path.read_text(encoding="utf-8")

    vm = re.search(r"""const\s+V\s*=\s*['"]([^'"]+)['"]""", sw_text)
    v.check(
        bool(vm and re.fullmatch(r"eurotour-shell-v(\d+)", vm.group(1)) and int(vm.group(1).split("-v")[1]) >= 16),
        f"A: sw.js cache version V must be eurotour-shell-v16+, got {vm.group(1) if vm else None!r}",
    )

    sm = re.search(r"const\s+SHELL\s*=\s*\[(.*?)\]", sw_text, re.DOTALL)
    shell_entries: list[str] = []
    if v.check(sm is not None, "A: Could not locate const SHELL = [...] in sw.js"):
        shell_entries = re.findall(r"""['"]([^'"]+)['"]""", sm.group(1))
        v.check(len(shell_entries) >= 40, f"A: sw.js SHELL expected >= 40 entries, got {len(shell_entries)}")
        v.check(len(shell_entries) == len(set(shell_entries)), "A: Duplicate entries in sw.js SHELL")
        v.check("./data/trips.json" in shell_entries, "A: sw.js SHELL missing './data/trips.json'")
        for entry in shell_entries:
            v.check(entry.startswith("./"), f"A: sw.js SHELL entry must be relative './': {entry!r}")
            if entry != "./":
                target = ROOT / entry[2:]
                v.check(target.is_file(), f"A: sw.js SHELL entry missing on disk: {entry}")

    shell_set = set(shell_entries)
    for folder in ASSET_DIRS:
        dpath = ROOT / folder
        if not v.check(dpath.is_dir(), f"A: Missing asset directory {folder}/"):
            continue
        files = [
            p for p in sorted(dpath.rglob("*"))
            if p.is_file() and not p.name.startswith(".") and p.name != "Thumbs.db"
        ]
        v.check(len(files) > 0, f"A: Asset directory {folder}/ is empty")
        for fp in files:
            rel = "./" + fp.relative_to(ROOT).as_posix()
            v.check(rel in shell_set, f"A: Asset file {rel} is NOT listed in sw.js SHELL")

    # Verify strict cache-first tiles in sw.js (no SWR background refetch on tile hit)
    v.check(
        "if (hit) return hit;" in sw_text or "if(hit)return hit" in sw_text,
        "A: sw.js tile handler should return cached tile hits immediately (strict cache-first)",
    )

    # 2. index.html refs, DOM IDs, zero inline on*=
    idx_path = ROOT / "index.html"
    if v.check(idx_path.is_file(), "A: Missing index.html"):
        idx_text = idx_path.read_text(encoding="utf-8")
        parser = ShellHTMLParser()
        parser.feed(idx_text)
        missing_ids = sorted(REQUIRED_DOM_IDS - parser.ids)
        v.check(not missing_ids, f"A: index.html missing required DOM IDs: {missing_ids}")
        v.check(
            not parser.inline_handlers,
            f"A: index.html contains forbidden inline event attributes: {parser.inline_handlers}",
        )
        v.check(
            not parser.has_bundler_template,
            "A: index.html still contains dead <template id=\"__bundler_thumbnail\">",
        )
        for tag, attr, ref in parser.local_refs:
            if is_external_ref(ref):
                continue
            clean_ref = ref.split("?", 1)[0].split("#", 1)[0]
            v.check(
                not clean_ref.startswith("/"),
                f"A: index.html <{tag} {attr}=\"{ref}\"> must use relative path (no leading '/')",
            )
            if not clean_ref.startswith("/"):
                resolved = (ROOT / clean_ref).resolve()
                v.check(
                    resolved.is_file(),
                    f"A: index.html <{tag} {attr}=\"{ref}\"> target missing on disk",
                )

    # 3. CSS local url() refs & hygiene
    css_dir = ROOT / "css"
    if css_dir.is_dir():
        css_all = ""
        for css_file in sorted(css_dir.glob("*.css")):
            text = css_file.read_text(encoding="utf-8")
            css_all += "\n" + text
            for m in re.finditer(r"""url\(\s*(['"]?)([^)'"]+)\1\s*\)""", text):
                ref = m.group(2).strip()
                if is_external_ref(ref):
                    continue
                clean_ref = ref.split("?", 1)[0].split("#", 1)[0]
                v.check(
                    not clean_ref.startswith("/"),
                    f"A: {css_file.relative_to(ROOT).as_posix()} url({ref}) must be relative (no leading '/')",
                )
                if not clean_ref.startswith("/"):
                    resolved = (css_file.parent / clean_ref).resolve()
                    v.check(
                        resolved.is_file(),
                        f"A: {css_file.relative_to(ROOT).as_posix()} url({ref}) target missing on disk",
                    )
        v.check("var(--sat" in css_all, "A: css/*.css does not read var(--sat) for Android safe-area inset")
        for dead in ("--c-rs", "--c-ba", "--c-me"):
            v.check(dead not in css_all, f"A: css/*.css still contains legacy Balkan token {dead}")
        v.check(not re.search(r"\.cdot\b", css_all), "A: css/*.css still contains dead .cdot selector")

        tokens_css = css_dir / "tokens.css"
        if v.check(tokens_css.is_file(), "A: Missing css/tokens.css"):
            tok_rules = iter_css_rule_blocks(strip_css_comments(tokens_css.read_text(encoding="utf-8")))
            root_bodies = [body for sel, body in tok_rules if re.search(r"(?:^|,)\s*:root\s*(?:$|,)", sel)]
            dark_bodies = [
                body
                for sel, body in tok_rules
                if re.search(r"""(?:^|,)\s*html\[data-theme=["']?dark["']?\]\s*(?:$|,)""", sel)
            ]
            root_text = "\n".join(root_bodies)
            dark_text = "\n".join(dark_bodies)
            for cc in sorted(VALID_CC):
                tok_pat = rf"--c-{re.escape(cc)}\s*:"
                v.check(bool(re.search(tok_pat, root_text)), f"A: css/tokens.css :root missing light token --c-{cc}")
                v.check(
                    bool(re.search(tok_pat, dark_text)),
                    f"A: css/tokens.css html[data-theme=dark] missing dark token --c-{cc}",
                )
                light_ctry = any(
                    re.search(rf"""html\[data-ctry=["']?{re.escape(cc)}["']?\]""", sel)
                    and "data-theme" not in sel
                    for sel, _ in tok_rules
                )
                dark_ctry = any(
                    re.search(
                        rf"""html\[data-theme=["']?dark["']?\]\[data-ctry=["']?{re.escape(cc)}["']?\]""",
                        sel,
                    )
                    for sel, _ in tok_rules
                )
                v.check(light_ctry, f"A: css/tokens.css missing light theme block html[data-ctry={cc}]")
                v.check(
                    dark_ctry,
                    f"A: css/tokens.css missing dark theme block html[data-theme=dark][data-ctry={cc}]",
                )

    # 4. Binary fonts & vendored Leaflet hygiene
    for rel_font in REQUIRED_FONTS:
        fp = ROOT / rel_font
        if v.check(fp.is_file(), f"A: Missing font file {rel_font}"):
            magic = fp.read_bytes()[:4]
            v.check(magic == b"wOF2", f"A: {rel_font} invalid WOFF2 magic bytes: {magic!r}")

    lf_js = ROOT / "vendor" / "leaflet.min.js"
    if v.check(lf_js.is_file(), "A: Missing vendor/leaflet.min.js"):
        lf_js_text = lf_js.read_text(encoding="utf-8", errors="replace")
        v.check(
            "sourceMappingURL" not in lf_js_text,
            "A: vendor/leaflet.min.js still contains sourceMappingURL comment",
        )

    lf_css = ROOT / "vendor" / "leaflet.min.css"
    if v.check(lf_css.is_file(), "A: Missing vendor/leaflet.min.css"):
        lf_css_text = lf_css.read_text(encoding="utf-8", errors="replace")
        png_uris = re.findall(r"data:image/png;base64,[A-Za-z0-9+/=]+", lf_css_text)
        bloated = [u for u in png_uris if len(u) > 500 or "c2pa" in u.lower()]
        v.check(
            not bloated,
            f"A: vendor/leaflet.min.css still contains {len(bloated)} bloated PNG data URI(s)",
        )

    # 5. .github/workflows/android.yml sync
    wf_path = ROOT / ".github" / "workflows" / "android.yml"
    if v.check(wf_path.is_file(), "A: Missing .github/workflows/android.yml"):
        wf_text = wf_path.read_text(encoding="utf-8")
        site_lines = [ln for ln in wf_text.splitlines() if "_site/" in ln and "cp " in ln]
        apk_lines = [ln for ln in wf_text.splitlines() if "assets/www/" in ln and "cp " in ln]
        v.check(bool(site_lines), "A: android.yml missing copy step into _site/")
        v.check(bool(apk_lines), "A: android.yml missing copy step into assets/www/")
        for label, lines in (("_site/", site_lines), ("assets/www/", apk_lines)):
            joined = " ".join(lines)
            for folder in ASSET_DIRS:
                v.check(
                    bool(re.search(rf"\b{re.escape(folder)}\b", joined)),
                    f"A: android.yml copy into {label} missing folder '{folder}'",
                )
        android_java = ROOT / "scripts" / "android" / "MainActivity.java"
        android_src = wf_text + ("\n" + android_java.read_text(encoding="utf-8") if android_java.is_file() else "")
        v.check(android_java.is_file(), "A: Missing scripts/android/MainActivity.java")
        v.check("scripts/android/MainActivity.java" in wf_text, "A: android.yml must copy scripts/android/MainActivity.java")
        v.check("font/woff2" in android_src, "A: MainActivity.mime() missing 'font/woff2'")
        v.check("window.EurotourBack" in android_src, "A: MainActivity.onBackPressed() missing 'window.EurotourBack'")
        v.check("scripts/validate.py" in wf_text, "A: android.yml missing CI validation step running scripts/validate.py")
        v.check("node --check" in wf_text, "A: android.yml missing JS syntax check (node --check)")
        val_pos = wf_text.find("scripts/validate.py")
        gradle_pos = wf_text.find("gradle assembleRelease")
        if val_pos >= 0 and gradle_pos >= 0:
            v.check(val_pos < gradle_pos, "A: android.yml must run scripts/validate.py BEFORE gradle assembleRelease")
        ota_script = ROOT / "scripts" / "build_ota_manifest.py"
        v.check(ota_script.is_file(), "A: Missing scripts/build_ota_manifest.py for Android OTA updates")
        v.check(
            "build_ota_manifest.py" in wf_text and "ota-manifest.json" in wf_text,
            "A: android.yml must generate ota-manifest.json via scripts/build_ota_manifest.py",
        )
        v.check(
            "OtaConfig" in android_src and "applyUpdate" in android_src and "eurotour:update-ready" in android_src,
            "A: MainActivity must implement OTA updater (OtaConfig, applyUpdate, eurotour:update-ready)",
        )
        off_path = ROOT / "js" / "offline.js"
        if off_path.is_file():
            off_txt = off_path.read_text(encoding="utf-8")
            v.check(
                "eurotour:update-ready" in off_txt and "applyUpdate" in off_txt,
                "A: js/offline.js must wire Android OTA 'eurotour:update-ready' and EurotourApp.applyUpdate()",
            )


# ---------------------------------------------------------------------------
# Section B: JS Module Integrity
# ---------------------------------------------------------------------------


def validate_section_b(v: Validator) -> None:
    js_dir = ROOT / "js"
    if not v.check(js_dir.is_dir(), "B: Missing js/ directory"):
        return
    js_files = sorted(js_dir.glob("*.js"))
    if not v.check(len(js_files) >= 12, f"B: Expected >= 12 JS modules in js/, found {len(js_files)}"):
        return

    clean_sources: dict[Path, str] = {}
    exports_map: dict[Path, set[str]] = {}
    reexports_map: dict[Path, list[tuple[str, list[tuple[str, str]]]]] = {}
    star_reexports_map: dict[Path, list[str]] = {}
    imports_map: dict[Path, list[tuple[str, list[str]]]] = {}

    for fp in js_files:
        raw = fp.read_text(encoding="utf-8")
        clean = strip_js_comments(raw)
        clean_sources[fp.resolve()] = clean
        ex, rex, star = parse_js_exports(clean)
        exports_map[fp.resolve()] = ex
        reexports_map[fp.resolve()] = rex
        star_reexports_map[fp.resolve()] = star
        imports_map[fp.resolve()] = parse_js_imports(clean)

    # Resolve export * from './...' transitively
    changed = True
    iters = 0
    while changed and iters < 20:
        changed = False
        iters += 1
        for fp, specs in star_reexports_map.items():
            for spec in specs:
                if not spec.startswith(("./", "../")):
                    continue
                target = (fp.parent / spec).resolve()
                if target in exports_map:
                    before = len(exports_map[fp])
                    exports_map[fp].update(exports_map[target] - {"default"})
                    if len(exports_map[fp]) > before:
                        changed = True

    # Build adjacency graph & verify every import and re-export
    graph: dict[Path, list[Path]] = {fp.resolve(): [] for fp in js_files}

    for fp in js_files:
        rfp = fp.resolve()
        rel = fp.relative_to(ROOT).as_posix()

        # Check imports
        for spec, needed in imports_map[rfp]:
            if not v.check(
                spec.startswith(("./", "../")),
                f"B: {rel} imports non-relative specifier {spec!r}",
            ):
                continue
            target = (rfp.parent / spec).resolve()
            if not v.check(target.is_file(), f"B: {rel} imports missing file {spec!r}"):
                continue
            v.check(target != rfp, f"B: {rel} imports itself ({spec!r})")
            graph[rfp].append(target)
            if target in exports_map:
                for sym in needed:
                    v.check(
                        sym in exports_map[target],
                        f"B: {rel} imports {sym!r} from {spec!r}, but {target.name} does not export it",
                    )

        # Check re-exports
        for spec, pairs in reexports_map[rfp]:
            if not v.check(spec.startswith(("./", "../")), f"B: {rel} re-exports non-relative {spec!r}"):
                continue
            target = (rfp.parent / spec).resolve()
            if not v.check(target.is_file(), f"B: {rel} re-exports missing file {spec!r}"):
                continue
            graph[rfp].append(target)
            if target in exports_map:
                for orig, _alias in pairs:
                    v.check(
                        orig in exports_map[target],
                        f"B: {rel} re-exports {orig!r} from {spec!r}, but {target.name} does not export it",
                    )

        for spec in star_reexports_map[rfp]:
            if not v.check(spec.startswith(("./", "../")), f"B: {rel} export * non-relative {spec!r}"):
                continue
            target = (rfp.parent / spec).resolve()
            if v.check(target.is_file(), f"B: {rel} export * missing file {spec!r}"):
                graph[rfp].append(target)

        # Check no dead clipRange / CTRY references remain
        clean = clean_sources[rfp]
        v.check(not re.search(r"\bclipRange\b", clean), f"B: {rel} still references dead symbol 'clipRange'")
        v.check(not re.search(r"\bCTRY\b", clean), f"B: {rel} still references dead symbol 'CTRY'")

    # Cycle detection (DFS 3-color)
    state: dict[Path, int] = {}  # 0=unvisited, 1=visiting, 2=done
    reported_cycles: set[tuple[str, ...]] = set()

    def dfs(node: Path, stack: list[Path]) -> None:
        state[node] = 1
        stack.append(node)
        for nxt in graph.get(node, []):
            st = state.get(nxt, 0)
            if st == 1:
                cyc = stack[stack.index(nxt) :] + [nxt]
                key = tuple(p.name for p in cyc)
                if key not in reported_cycles:
                    reported_cycles.add(key)
                    v.fail(f"B: Circular ES module import detected: {' -> '.join(key)}")
            elif st == 0 and nxt in graph:
                dfs(nxt, stack)
        stack.pop()
        state[node] = 2

    for node in sorted(graph):
        if state.get(node, 0) == 0:
            dfs(node, [])
    if not reported_cycles:
        v.check(True, "B: No circular ES module imports")

    # window.EurotourBack defined in js/main.js
    main_js = (js_dir / "main.js").resolve()
    if v.check(main_js in clean_sources, "B: Missing js/main.js"):
        v.check(
            bool(re.search(r"\bwindow\.EurotourBack\s*=", clean_sources[main_js])),
            "B: js/main.js must define window.EurotourBack = ...",
        )

    # Guard 3 (JS static checks): .xf zIndexOffset >= 2200, Hub-merging <= 60 m, declutter < 24 px .dn offset
    map_js = (js_dir / "map.js").resolve()
    if v.check(map_js in clean_sources, "B[G3]: Missing js/map.js"):
        map_clean = clean_sources[map_js]
        xf_icon_matches = list(re.finditer(r"""class\s*=\s*["']xf\b""", map_clean))
        v.check(
            bool(xf_icon_matches),
            "B[G3]: js/map.js must render .xf transfer markers",
        )
        xf_z_vals: list[int] = []
        const_ints = {
            cm.group(1): int(cm.group(2))
            for cm in re.finditer(r"\b(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*(\d+)\b", map_clean)
        }
        for m in xf_icon_matches:
            window = map_clean[max(0, m.start() - 250) : m.start() + 500]
            zm = re.search(r"\bzIndexOffset\s*:\s*(\d+|[A-Za-z_$][\w$]*)", window)
            if zm:
                tok = zm.group(1)
                if tok.isdigit():
                    xf_z_vals.append(int(tok))
                elif tok in const_ints:
                    xf_z_vals.append(const_ints[tok])
        v.check(
            bool(xf_z_vals) and all(z >= 2200 for z in xf_z_vals),
            f"B[G3]: js/map.js .xf markers must use zIndexOffset >= 2200 (above .bm 2000), got {xf_z_vals}",
        )
        v.check(
            "&& !hasEnStop" not in map_clean,
            "B[G3]: js/map.js must NOT suppress .xf click interactivity near b.en hubs (found '&& !hasEnStop')",
        )
        has_hub_merge = bool(
            re.search(r"\b0\.06\b", map_clean)
            or re.search(r"\bHUB_MERGE", map_clean)
            or re.search(r"<=?\s*60\b", map_clean)
        )
        v.check(
            has_hub_merge,
            "B[G3]: js/map.js must implement Hub-merging (<= 60 m / 0.06 km) for .dn/.sm near .xf hubs",
        )

    declutter_js = (js_dir / "declutter.js").resolve()
    if v.check(declutter_js in clean_sources, "B[G3]: Missing js/declutter.js"):
        dc_clean = clean_sources[declutter_js]
        v.check(
            not re.search(r"""marginTop\s*=\s*['"]-20px['"]""", dc_clean),
            "B[G3]: js/declutter.js still contains blind marginTop = '-20px' shift without collision check",
        )
        has_xf_dn_offset = (
            ".xf" in dc_clean
            and ".dn" in dc_clean
            and ("translate(" in dc_clean or "transform" in dc_clean)
            and bool(re.search(r"\b2[2-6]\b", dc_clean))
        )
        v.check(
            has_xf_dn_offset,
            "B[G3]: js/declutter.js must offset nearby .dn icons (< 24 px) away from .xf rings using CSS transform translate()",
        )

    # Guard 6 (JS zero-drone check)
    for fp in js_files:
        raw_js = fp.read_text(encoding="utf-8")
        rel = fp.relative_to(ROOT).as_posix()
        drn_hits = DRONE_RE.findall(raw_js)
        v.check(
            not drn_hits,
            f"B[G6]: {rel} contains forbidden drone reference(s): {drn_hits[:5]}",
        )
        v.check(
            not re.search(r"\.\s*drn(?:_t)?\b", strip_js_comments(raw_js)),
            f"B[G6]: {rel} still accesses removed viewpoint drone field (.drn / .drn_t)",
        )


# ---------------------------------------------------------------------------
# Section C & D: Data Schema, Referential Integrity & Transport Invariants
# ---------------------------------------------------------------------------


def load_trip_json_files(v: Validator, data_dir: Path, trip_id: str) -> dict[str, Any]:
    loaded: dict[str, Any] = {}
    rel_dir = data_dir.relative_to(ROOT).as_posix()
    if not v.check(data_dir.is_dir(), f"C[{trip_id}]: Missing trip data directory {rel_dir}/"):
        return loaded
    for fname in TRIP_DATA_FILES:
        fp = data_dir / fname
        if not v.check(fp.is_file(), f"C[{trip_id}]: Missing {rel_dir}/{fname}"):
            continue
        try:
            loaded[fname] = json.loads(fp.read_text(encoding="utf-8"))
            v.check(True, f"C[{trip_id}]: Parsed {rel_dir}/{fname}")
        except json.JSONDecodeError as exc:
            v.fail(f"C[{trip_id}]: Invalid JSON in {rel_dir}/{fname}: {exc}")
    return loaded


def validate_trips_registry(v: Validator) -> list[tuple[dict[str, Any], Path]]:
    """Validate data/trips.json and return list of (trip_dict, resolved_data_dir)."""
    trips_path = ROOT / "data" / "trips.json"
    if not v.check(trips_path.is_file(), "C: Missing data/trips.json"):
        return []
    raw_txt = trips_path.read_text(encoding="utf-8")
    v.check(
        not DRONE_RE.findall(raw_txt),
        f"D[G6]: data/trips.json contains forbidden drone mention(s): {DRONE_RE.findall(raw_txt)[:5]}",
    )
    v.check(
        not CURRENCY_NOTE_RE.findall(raw_txt),
        f"D[G6]: data/trips.json contains forbidden currency-note mention(s): {CURRENCY_NOTE_RE.findall(raw_txt)[:5]}",
    )
    try:
        reg = json.loads(raw_txt)
        v.check(True, "C: Parsed data/trips.json")
    except json.JSONDecodeError as exc:
        v.fail(f"C: Invalid JSON in data/trips.json: {exc}")
        return []

    if not v.check(isinstance(reg, dict), "C: data/trips.json root must be an object"):
        return []
    v.check(reg.get("version") == 1, f"C: data/trips.json version expected 1, got {reg.get('version')!r}")
    trips = reg.get("trips")
    if not v.check(isinstance(trips, list) and len(trips) >= 1, "C: data/trips.json 'trips' must be a non-empty list"):
        return []

    seen_ids: set[str] = set()
    valid_trips: list[tuple[dict[str, Any], Path]] = []
    root_res = ROOT.resolve()

    for ti, trip in enumerate(trips):
        if not v.check(isinstance(trip, dict), f"C: trips[{ti}] must be an object"):
            continue
        tid = trip.get("id")
        ok_id = isinstance(tid, str) and bool(tid.strip()) and tid not in seen_ids
        v.check(ok_id, f"C: trips[{ti}] missing or duplicate id: {tid!r}")
        if isinstance(tid, str) and tid.strip():
            seen_ids.add(tid)
        tag = tid if isinstance(tid, str) and tid.strip() else f"#{ti}"

        for str_key in ("titleLong", "titleShort", "titleMin", "dates", "docTitle", "tz", "chkKey", "offKey", "wxKey"):
            val = trip.get(str_key)
            v.check(
                isinstance(val, str) and bool(val.strip()),
                f"C[trips.{tag}]: missing/empty string field {str_key!r}",
            )
        v.check(trip.get("cc") in VALID_CC, f"C[trips.{tag}]: invalid cc {trip.get('cc')!r}")
        tz_off = trip.get("tzOffset")
        v.check(
            isinstance(tz_off, (int, float)) and not isinstance(tz_off, bool) and -12 <= tz_off <= 14,
            f"C[trips.{tag}]: invalid tzOffset {tz_off!r}",
        )
        off_mb = trip.get("offEstMb")
        v.check(
            isinstance(off_mb, (int, float)) and not isinstance(off_mb, bool) and off_mb > 0,
            f"C[trips.{tag}]: invalid offEstMb {off_mb!r}",
        )
        v.check(isinstance(trip.get("singleBase"), bool), f"C[trips.{tag}]: singleBase must be boolean")

        # Validate startIso < endIso (ISO-8601 with timezone offset)
        s_iso = trip.get("startIso")
        e_iso = trip.get("endIso")
        dt_s = dt_e = None
        if v.check(isinstance(s_iso, str) and bool(s_iso), f"C[trips.{tag}]: missing startIso"):
            try:
                dt_s = datetime.fromisoformat(s_iso)
                v.check(dt_s.tzinfo is not None, f"C[trips.{tag}]: startIso must include timezone offset: {s_iso!r}")
            except ValueError as exc:
                v.fail(f"C[trips.{tag}]: invalid startIso {s_iso!r}: {exc}")
        if v.check(isinstance(e_iso, str) and bool(e_iso), f"C[trips.{tag}]: missing endIso"):
            try:
                dt_e = datetime.fromisoformat(e_iso)
                v.check(dt_e.tzinfo is not None, f"C[trips.{tag}]: endIso must include timezone offset: {e_iso!r}")
            except ValueError as exc:
                v.fail(f"C[trips.{tag}]: invalid endIso {e_iso!r}: {exc}")
        if dt_s is not None and dt_e is not None and dt_s.tzinfo is not None and dt_e.tzinfo is not None:
            v.check(
                dt_s < dt_e,
                f"C[trips.{tag}]: startIso ({s_iso}) must be strictly earlier than endIso ({e_iso})",
            )

        # Validate overview object
        ov = trip.get("overview")
        if v.check(isinstance(ov, dict), f"C[trips.{tag}]: missing overview object"):
            for ov_key in ("title", "statsSub", "inTitle", "inDate", "inSub", "outTitle", "outDate", "outSub"):
                oval = ov.get(ov_key)
                v.check(
                    isinstance(oval, str) and bool(oval.strip()),
                    f"C[trips.{tag}]: overview missing/empty string {ov_key!r}",
                )
            ov_cc = ov.get("countries")
            v.check(
                isinstance(ov_cc, list) and len(ov_cc) > 0 and all(c in VALID_CC for c in ov_cc),
                f"C[trips.{tag}]: overview.countries invalid: {ov_cc!r}",
            )
            ov_nights = ov.get("nights")
            v.check(
                isinstance(ov_nights, int) and not isinstance(ov_nights, bool) and ov_nights > 0,
                f"C[trips.{tag}]: overview.nights must be positive int, got {ov_nights!r}",
            )

        # Validate dataDir and presence of all 5 trip JSON files
        dd_raw = trip.get("dataDir")
        if v.check(
            isinstance(dd_raw, str) and dd_raw.startswith("./"),
            f"C[trips.{tag}]: dataDir must be relative './...': {dd_raw!r}",
        ):
            dd_path = (ROOT / dd_raw[2:]).resolve()
            in_root = dd_path == root_res or root_res in dd_path.parents
            if v.check(in_root and dd_path.is_dir(), f"C[trips.{tag}]: dataDir directory missing: {dd_raw!r}"):
                for fname in TRIP_DATA_FILES:
                    v.check(
                        (dd_path / fname).is_file(),
                        f"C[trips.{tag}]: dataDir {dd_raw!r} missing required file {fname}",
                    )
                valid_trips.append((trip, dd_path))

    v.check("eurotour" in seen_ids, "C: data/trips.json must include 'eurotour' trip")
    v.check("istanbul" in seen_ids, "C: data/trips.json must include 'istanbul' trip")
    return valid_trips


def validate_sections_c_and_d(v: Validator) -> None:
    # Shared offline basemap.json
    bm_path = ROOT / "data" / "basemap.json"
    if v.check(bm_path.is_file(), "C: Missing data/basemap.json"):
        bm_raw = bm_path.read_text(encoding="utf-8")
        v.check(
            not DRONE_RE.findall(bm_raw),
            f"D[G6]: data/basemap.json contains forbidden drone mention(s): {DRONE_RE.findall(bm_raw)[:5]}",
        )
        try:
            basemap = json.loads(bm_raw)
            v.check(True, "C: Parsed data/basemap.json")
            for req_key in ("land", "lakes", "rivers"):
                v.check(
                    isinstance(basemap.get(req_key), list) and len(basemap[req_key]) > 0,
                    f"C: basemap.json missing/empty list {req_key!r}",
                )
        except json.JSONDecodeError as exc:
            v.fail(f"C: Invalid JSON in data/basemap.json: {exc}")

    # Registry + full validation of every trip bundle
    trips = validate_trips_registry(v)
    for trip, data_dir in trips:
        validate_trip_bundle(v, trip, data_dir)


def validate_trip_bundle(v: Validator, trip: dict[str, Any], data_dir: Path) -> None:
    trip_id = str(trip.get("id", "unknown"))
    is_eurotour = trip_id == "eurotour"
    is_istanbul = trip_id == "istanbul"
    is_single = bool(trip.get("singleBase"))
    rel_dir = data_dir.relative_to(ROOT).as_posix()

    def in_bbox(pt: Any) -> bool:
        return in_trip_bbox(pt, trip_id)

    data = load_trip_json_files(v, data_dir, trip_id)
    if len(data) < len(TRIP_DATA_FILES):
        return

    itin = data["itinerary.json"]
    routes_doc = data["routes.json"]
    extra = data["places-extra.json"]
    vp_doc = data["viewpoints.json"]
    guide = data["guide.json"]

    # --- C1. itinerary.json ---
    for req_key in ("B", "DAYPLAN", "NAME", "PARK", "PLACE_CC", "MVD", "TRN_DAY", "L_END", "AIR_IN", "AIR_OUT"):
        v.check(req_key in itin, f"C[{trip_id}]: itinerary.json missing key {req_key!r}")
    if "B" not in itin or "DAYPLAN" not in itin:
        return

    bases: list[dict[str, Any]] = itin["B"]
    dayplan: dict[str, dict[str, Any]] = itin["DAYPLAN"]

    v.check(isinstance(bases, list) and len(bases) >= 1, f"C[{trip_id}]: B must be a non-empty list")
    v.check(isinstance(dayplan, dict) and len(dayplan) >= 1, f"C[{trip_id}]: DAYPLAN must be a non-empty object")
    if is_single:
        v.check(len(bases) == 1, f"C[{trip_id}]: singleBase=true trip must have 1 base in B, got {len(bases)}")
    else:
        v.check(len(bases) >= 2, f"C[{trip_id}]: multi-base trip must have >= 2 bases in B, got {len(bases)}")

    if is_eurotour:
        v.check(len(bases) == 8, f"C[{trip_id}]: Expected 8 bases in B, got {len(bases)}")
        v.check(len(dayplan) == 20, f"C[{trip_id}]: Expected 20 days in DAYPLAN, got {len(dayplan)}")
    elif is_istanbul:
        v.check(len(bases) == 1, f"C[{trip_id}]: Expected 1 base in B, got {len(bases)}")
        v.check(len(dayplan) == 5, f"C[{trip_id}]: Expected 5 days in DAYPLAN, got {len(dayplan)}")

    # Verify overview.nights and B[].days coverage
    total_ni = sum(int(b.get("ni", 0)) for b in bases)
    ov_nights = (trip.get("overview") or {}).get("nights")
    if isinstance(ov_nights, int):
        v.check(
            total_ni == ov_nights,
            f"C[{trip_id}]: sum(B[].ni)={total_ni} != trips.json overview.nights={ov_nights}",
        )
    base_days: list[str] = []
    for bi, b in enumerate(bases):
        for dy in b.get("days", []):
            dk = dy.get("d")
            base_days.append(dk)
            v.check(dk in dayplan, f"C[{trip_id}]: B[{bi}].days entry {dk!r} missing from DAYPLAN")
    v.check(
        len(base_days) == len(dayplan),
        f"C[{trip_id}]: total B[].days count ({len(base_days)}) != DAYPLAN count ({len(dayplan)})",
    )

    all_places: set[str] = set()
    place_coords: dict[str, list[float]] = {}
    for bi, b in enumerate(bases):
        v.check(in_bbox(b.get("ll")), f"C[{trip_id}]: B[{bi}] ({b.get('n')}) ll out of bbox: {b.get('ll')}")
        v.check(b.get("cc") in VALID_CC, f"C[{trip_id}]: B[{bi}] ({b.get('n')}) invalid cc: {b.get('cc')!r}")
        for kind in ("pl", "en"):
            for item in b.get(kind, []):
                if not v.check(isinstance(item, list) and len(item) >= 3, f"C[{trip_id}]: B[{bi}].{kind} malformed entry: {item!r}"):
                    continue
                pname, pll = item[0], [item[1], item[2]]
                all_places.add(pname)
                place_coords[pname] = pll
                v.check(in_bbox(pll), f"C[{trip_id}]: Place {pname!r} ll out of bbox: {pll}")

    if is_eurotour:
        v.check(len(all_places) == 175, f"C[{trip_id}]: Expected 175 unique places in B, got {len(all_places)}")
    elif is_istanbul:
        v.check(len(all_places) == 36, f"C[{trip_id}]: Expected 36 unique places in B, got {len(all_places)}")
    else:
        v.check(len(all_places) > 0, f"C[{trip_id}]: Expected > 0 places in B")

    # PLACE_CC check
    place_cc: dict[str, str] = itin.get("PLACE_CC", {})
    missing_cc = sorted(all_places - set(place_cc.keys()))
    orphan_cc = sorted(set(place_cc.keys()) - all_places)
    v.check(not missing_cc, f"C[{trip_id}]: PLACE_CC missing {len(missing_cc)} places: {missing_cc[:5]}")
    v.check(not orphan_cc, f"C[{trip_id}]: PLACE_CC has {len(orphan_cc)} orphan keys: {orphan_cc[:5]}")
    bad_cc = [(k, c) for k, c in place_cc.items() if c not in VALID_CC]
    v.check(not bad_cc, f"C[{trip_id}]: PLACE_CC invalid ISO2 codes: {bad_cc[:5]}")

    # DAYPLAN stop resolution
    unresolved_stops: list[tuple[str, str]] = []
    for d, dp in dayplan.items():
        for raw_stop in dp.get("s", []):
            if raw_stop.startswith("@"):
                idx_str = raw_stop[1:]
                ok = idx_str.isdigit() and 0 <= int(idx_str) < len(bases)
                if not ok:
                    unresolved_stops.append((d, raw_stop))
            else:
                name = raw_stop[1:] if raw_stop.startswith("~") else raw_stop
                if name not in all_places:
                    unresolved_stops.append((d, raw_stop))
    v.check(not unresolved_stops, f"C[{trip_id}]: Unresolved DAYPLAN stops ({len(unresolved_stops)}): {unresolved_stops[:8]}")

    # AIR_IN / AIR_OUT / MVD / L_END
    v.check(in_bbox(itin.get("AIR_IN")), f"C[{trip_id}]: AIR_IN out of bbox: {itin.get('AIR_IN')}")
    v.check(in_bbox(itin.get("AIR_OUT")), f"C[{trip_id}]: AIR_OUT out of bbox: {itin.get('AIR_OUT')}")

    mvd = itin.get("MVD", [])
    expected_mvd = [b["days"][0]["d"] for b in bases[1:]]
    v.check(list(mvd) == expected_mvd, f"C[{trip_id}]: MVD {mvd} does not match B[1..].days[0] {expected_mvd}")

    l_end = itin.get("L_END", {})
    l_end_leg = l_end.get("leg", {}) if isinstance(l_end, dict) else {}
    if is_eurotour:
        v.check(
            l_end_leg.get("bus") == 1 and not l_end_leg.get("trn"),
            f"D[{trip_id}]: L_END.leg must have bus=1 and trn=0 (8.02 is bus, not train), got {l_end_leg!r}",
        )

    # --- C2. places-extra.json & referential integrity ---
    for req_key in ("DESC", "PRICE", "MAPS_URL", "SITE", "SITE_LABEL", "TICKET", "PARK_INFO", "PARK_DATA", "MENU"):
        v.check(req_key in extra, f"C[{trip_id}]: places-extra.json missing key {req_key!r}")

    for full_tbl_name in ("DESC", "PRICE", "MAPS_URL"):
        tbl = extra.get(full_tbl_name, {})
        missing = sorted(all_places - set(tbl.keys()))
        orphans = sorted(set(tbl.keys()) - all_places)
        v.check(not missing, f"C[{trip_id}]: {full_tbl_name} missing {len(missing)} places: {missing[:5]}")
        v.check(not orphans, f"C[{trip_id}]: {full_tbl_name} has {len(orphans)} orphan keys: {orphans[:5]}")

    bad_desc = [
        k
        for k, val in extra.get("DESC", {}).items()
        if not (isinstance(val, list) and len(val) == 3 and all(isinstance(x, str) and bool(x.strip()) for x in val))
    ]
    v.check(not bad_desc, f"C[{trip_id}]: DESC entries must be 3 non-empty strings, invalid: {bad_desc[:5]}")

    orphan_tables = [
        ("NAME", itin.get("NAME", {})),
        ("PARK", itin.get("PARK", {})),
        ("PARK_INFO", extra.get("PARK_INFO", {})),
        ("PARK_DATA", extra.get("PARK_DATA", {})),
        ("MENU", extra.get("MENU", {})),
        ("TICKET", extra.get("TICKET", {})),
        ("SITE", extra.get("SITE", {})),
        ("SITE_LABEL", extra.get("SITE_LABEL", {})),
    ]
    for tname, tbl in orphan_tables:
        orphans = sorted(set(tbl.keys()) - all_places)
        v.check(not orphans, f"C[{trip_id}]: {tname} has {len(orphans)} orphan keys: {orphans[:5]}")

    # --- C3. viewpoints.json ---
    vps = vp_doc.get("VIEWPOINTS")
    if v.check(isinstance(vps, dict), f"C[{trip_id}]: viewpoints.json missing VIEWPOINTS object"):
        if is_eurotour:
            v.check(len(vps) == 14, f"C[{trip_id}]: Expected 14 days in VIEWPOINTS (10 car + 1 Vienna + 3 Budapest), got {len(vps)}")
        elif is_istanbul:
            v.check(len(vps) == 5, f"C[{trip_id}]: Expected 5 days in VIEWPOINTS, got {len(vps)}")
        vp_total = 0
        vp_ids: set[str] = set()
        for d, items in vps.items():
            v.check(d in dayplan, f"C[{trip_id}]: VIEWPOINTS day {d!r} not in DAYPLAN")
            for item in items:
                vp_total += 1
                vid = item.get("id")
                v.check(bool(vid) and vid not in vp_ids, f"C[{trip_id}]: VIEWPOINTS duplicate/missing id: {vid!r}")
                if vid:
                    vp_ids.add(vid)
                v.check(item.get("t") in ("quick", "opt"), f"C[{trip_id}]: VIEWPOINTS {vid} invalid t: {item.get('t')!r}")
                v.check(in_bbox(item.get("ll")), f"C[{trip_id}]: VIEWPOINTS {vid} ll out of bbox: {item.get('ll')}")
                v.check(item.get("cc") in VALID_CC, f"C[{trip_id}]: VIEWPOINTS {vid} invalid cc: {item.get('cc')!r}")
                v.check(
                    "drn" not in item and "drn_t" not in item,
                    f"D[G6][{trip_id}]: VIEWPOINTS[{d}] ({vid}) must NOT contain drn/drn_t keys",
                )
        if is_eurotour:
            v.check(vp_total == 47, f"C[{trip_id}]: Expected 47 viewpoints total, got {vp_total}")
        elif is_istanbul:
            v.check(vp_total == 15, f"C[{trip_id}]: Expected 15 viewpoints total, got {vp_total}")
        else:
            v.check(vp_total > 0, f"C[{trip_id}]: Expected > 0 viewpoints")

    # --- C4. guide.json ---
    for req_key in ("BORDER", "HNOTE", "AM_MAP", "TM_MAP", "BK", "CHECKLIST", "GUIDE_SECS"):
        if req_key == "BORDER" and is_istanbul:
            v.check(
                req_key in guide and isinstance(guide[req_key], dict),
                f"C[{trip_id}]: guide.json missing/invalid key {req_key!r}",
            )
        else:
            v.check(req_key in guide and bool(guide[req_key]), f"C[{trip_id}]: guide.json missing/empty key {req_key!r}")
    chk_ids = [row[0] for row in guide.get("CHECKLIST", []) if isinstance(row, list) and len(row) >= 3]
    v.check(
        len(chk_ids) == len(guide.get("CHECKLIST", [])) and len(chk_ids) == len(set(chk_ids)),
        f"C[{trip_id}]: guide.json CHECKLIST must have unique 3-element rows",
    )
    chk_id_set = set(chk_ids)
    bk_rows = guide.get("BK", [])
    bk_chk_ids = [row[2] for row in bk_rows if isinstance(row, list) and len(row) >= 3 and isinstance(row[2], str) and row[2]]
    v.check(
        len(bk_chk_ids) == len(bk_rows) and len(bk_chk_ids) == len(set(bk_chk_ids)) and all(cid in chk_id_set for cid in bk_chk_ids),
        f"C[{trip_id}]: guide.json BK rows must each map 1:1 to a unique CHECKLIST id",
    )

    # --- C5. routes.json schema, polylines, dedup & country splits ---
    for req_key in ("version", "encoding", "polylines", "routes", "dayr", "stripGrad", "walk", "lift", "legl", "xfer", "elev", "timeline"):
        v.check(req_key in routes_doc, f"C[{trip_id}]: routes.json missing key {req_key!r}")
    if not all(k in routes_doc for k in ("polylines", "routes", "dayr", "walk", "lift", "xfer", "elev", "timeline")):
        return

    v.check(routes_doc["version"] == 1, f"C[{trip_id}]: routes.json version expected 1, got {routes_doc['version']!r}")
    v.check(routes_doc["encoding"] == "polyline5", f"C[{trip_id}]: routes.json encoding expected 'polyline5', got {routes_doc['encoding']!r}")

    polylines: dict[str, str] = routes_doc["polylines"]
    routes_arr: list[dict[str, Any]] = routes_doc["routes"]
    dayr: dict[str, dict[str, Any]] = routes_doc["dayr"]
    strip_grad: dict[str, list[Any]] = routes_doc["stripGrad"]
    walks: list[dict[str, Any]] = routes_doc["walk"]
    lifts: list[dict[str, Any]] = routes_doc["lift"]
    legl: dict[str, list[dict[str, Any]]] = routes_doc["legl"]
    xfer: dict[str, list[dict[str, Any]]] = routes_doc["xfer"]
    elev: dict[str, dict[str, Any]] = routes_doc["elev"]
    timeline: dict[str, list[Any]] = routes_doc["timeline"]

    v.check(len(routes_arr) == len(bases), f"C[{trip_id}]: Expected {len(bases)} routes in routes.json, got {len(routes_arr)}")
    v.check(len(dayr) == len(dayplan), f"C[{trip_id}]: Expected {len(dayplan)} days in dayr, got {len(dayr)}")
    v.check(len(strip_grad) == len(dayplan), f"C[{trip_id}]: Expected {len(dayplan)} days in stripGrad, got {len(strip_grad)}")
    if is_eurotour:
        v.check(len(lifts) >= 11, f"C[{trip_id}]: Expected >= 11 lifts in routes.json (10 lifts + Königssee boat), got {len(lifts)}")
        v.check(len(walks) >= 31, f"C[{trip_id}]: Expected >= 31 walks in routes.json (31 walks + xfer connectors), got {len(walks)}")
    elif is_istanbul:
        v.check(len(lifts) >= 6, f"C[{trip_id}]: Expected >= 6 lifts/ferries in routes.json, got {len(lifts)}")
        v.check(len(walks) >= 20, f"C[{trip_id}]: Expected >= 20 OSRM walks/xfer connectors in routes.json, got {len(walks)}")

    # Decode all polylines & verify zero duplicates
    decoded_polys: dict[str, list[list[float]]] = {}
    seen_encoded: dict[str, str] = {}
    seen_geom: dict[tuple[tuple[int, int], ...], str] = {}

    for ref, enc in polylines.items():
        if enc in seen_encoded:
            v.fail(f"C: Duplicate polyline encoding in routes.json: {ref!r} duplicates {seen_encoded[enc]!r}")
        else:
            seen_encoded[enc] = ref
        try:
            pts = decode_poly5(enc)
        except ValueError as exc:
            v.fail(f"C: polylines[{ref!r}] Polyline5 decode failed: {exc}")
            continue
        if not v.check(len(pts) >= 2, f"C: polylines[{ref!r}] has < 2 points ({len(pts)})"):
            continue
        bad_pts = [pt for pt in pts if not in_bbox(pt)]
        v.check(not bad_pts, f"C[{trip_id}]: polylines[{ref!r}] has {len(bad_pts)} point(s) outside bbox, e.g. {bad_pts[:2]}")
        geom_key = tuple((round(pt[0] * 1e5), round(pt[1] * 1e5)) for pt in pts)
        if geom_key in seen_geom:
            v.fail(f"C: Duplicate decoded polyline geometry in routes.json: {ref!r} duplicates {seen_geom[geom_key]!r}")
        else:
            seen_geom[geom_key] = ref
        decoded_polys[ref] = pts

    def check_seg_list(owner: str, segs: Any) -> None:
        if not v.check(isinstance(segs, list), f"C: {owner}.s must be a list"):
            return
        for si, seg in enumerate(segs):
            if "kind" in seg and seg["kind"] is not None:
                v.check(
                    seg["kind"] in VALID_SEG_KIND,
                    f"C: {owner}.s[{si}] invalid segment kind {seg['kind']!r} (expected one of {sorted(VALID_SEG_KIND)})",
                )
            ref = seg.get("ref")
            if not v.check(ref in decoded_polys, f"C: {owner}.s[{si}] references unknown polyline {ref!r}"):
                continue
            pts = decoded_polys[ref]
            n_pts = len(pts)
            cs = seg.get("cs")
            if not v.check(isinstance(cs, list) and len(cs) > 0, f"C: {owner}.s[{si}] missing/empty cs country segments"):
                continue
            prev_end: int | None = None
            for ci, entry in enumerate(cs):
                if not v.check(isinstance(entry, list) and len(entry) == 3, f"C: {owner}.s[{si}].cs[{ci}] malformed: {entry!r}"):
                    continue
                cc, a, b = entry
                v.check(cc in VALID_CC, f"C: {owner}.s[{si}].cs[{ci}] invalid country code {cc!r}")
                v.check(
                    isinstance(a, int) and isinstance(b, int) and 0 <= a <= b < n_pts,
                    f"C: {owner}.s[{si}].cs[{ci}] invalid index range [{a}, {b}] for len={n_pts}",
                )
                if prev_end is None:
                    v.check(a == 0, f"C: {owner}.s[{si}].cs[0] must start at 0, got {a}")
                else:
                    v.check(
                        a in (prev_end, prev_end + 1),
                        f"C: {owner}.s[{si}].cs[{ci}] gap/overlap between prev_end={prev_end} and a={a}",
                    )
                prev_end = b
            if prev_end is not None:
                v.check(
                    prev_end == n_pts - 1,
                    f"C: {owner}.s[{si}].cs must end at {n_pts - 1}, got {prev_end}",
                )

    for ri, r_obj in enumerate(routes_arr):
        check_seg_list(f"routes[{ri}]", r_obj.get("s"))
        for xi, xf_item in enumerate(r_obj.get("xf", [])):
            xf_ll = extract_xf_ll(xf_item)
            v.check(in_bbox(xf_ll), f"C[{trip_id}]: routes[{ri}].xf[{xi}] out of bbox: {xf_item}")
            if isinstance(xf_item, dict):
                v.check(
                    not xf_item.get("sh"),
                    f"D[G3]: routes[{ri}].xf[{xi}] must NOT have sh:1",
                )

    for d in dayplan:
        v.check(d in dayr, f"C: dayr missing day {d!r}")
        if d in dayr:
            check_seg_list(f"dayr[{d}]", dayr[d].get("s"))
        v.check(d in strip_grad, f"C: stripGrad missing day {d!r}")
        if d in strip_grad:
            sg = strip_grad[d]
            if v.check(isinstance(sg, list) and len(sg) > 0, f"C: stripGrad[{d}] empty"):
                ratio_sum = 0.0
                for item in sg:
                    v.check(
                        isinstance(item, list) and len(item) == 2 and item[0] in VALID_CC and isinstance(item[1], (int, float)) and item[1] > 0,
                        f"C: stripGrad[{d}] malformed entry {item!r}",
                    )
                    if isinstance(item, list) and len(item) == 2 and isinstance(item[1], (int, float)):
                        ratio_sum += item[1]
                v.check(0.95 <= ratio_sum <= 1.05, f"C: stripGrad[{d}] ratio sum={ratio_sum:.3f} not ~1.0")

    # Decode lifts and validate Lift Schema, Guard 3 (sh:1), Guard 4 (kind/mids/parking) & Guard 5
    decoded_lifts: list[tuple[int, dict[str, Any], list[list[float]]]] = []
    for li, lf in enumerate(lifts):
        v.check(lf.get("d") in dayplan, f"D: lift[{li}] invalid day {lf.get('d')!r}")
        v.check(lf.get("s") in all_places, f"D: lift[{li}] stop s={lf.get('s')!r} not in B places")
        lf_kind = lf.get("kind")
        if lf_kind is not None:
            v.check(
                lf_kind in VALID_LIFT_KIND,
                f"D[G4]: lift[{li}] ({lf.get('n')}) invalid kind {lf_kind!r} (expected lift|snow|boat)",
            )
        t_str = lf.get("t")
        v.check(isinstance(t_str, str) and bool(t_str.strip()), f"D: lift[{li}] empty duration t")
        if isinstance(t_str, str):
            v.check(
                "↓" not in t_str and "↑" not in t_str,
                f"D: lift[{li}] ({lf.get('n')}) must not bake arrows into t: {t_str!r}",
            )
        up_val = lf.get("up")
        dn_val = lf.get("dn")
        has_up = isinstance(up_val, (int, float)) and up_val > 0
        has_dn = isinstance(dn_val, (int, float)) and dn_val > 0
        if lf_kind != "boat":
            v.check(
                has_up or has_dn,
                f"D: lift[{li}] ({lf.get('n')}) must have structured up > 0 OR dn > 0 (got up={up_val!r}, dn={dn_val!r})",
            )
        v.check(lf.get("cc") in VALID_CC, f"D: lift[{li}] invalid cc {lf.get('cc')!r}")
        lf_name_low = str(lf.get("n", "")).lower()
        if any(kw in lf_name_low for kw in KEY_LIFT_KEYWORDS):
            v.check(
                not lf.get("sh"),
                f"D[G3]: Key lift[{li}] ({lf.get('n')}, day {lf.get('d')}) must NOT have sh:1",
            )
        try:
            pts = decode_poly5(lf.get("poly", ""))
        except ValueError as exc:
            v.fail(f"D: lift[{li}] invalid Polyline5: {exc}")
            continue
        v.check(len(pts) >= 2, f"D[{trip_id}]: lift[{li}] polyline has < 2 points")
        v.check(all(in_bbox(pt) for pt in pts), f"D[{trip_id}]: lift[{li}] polyline point out of bbox")
        if "mids" in lf and lf["mids"] is not None:
            mids = lf["mids"]
            if v.check(isinstance(mids, list) and len(mids) > 0, f"D[G4][{trip_id}]: lift[{li}] ({lf.get('n')}) mids must be a non-empty list"):
                for mi, mid in enumerate(mids):
                    ok_mid = (
                        isinstance(mid, list)
                        and len(mid) >= 2
                        and in_bbox([mid[0], mid[1]])
                    )
                    v.check(ok_mid, f"D[G4][{trip_id}]: lift[{li}].mids[{mi}] invalid/out-of-bbox entry: {mid!r}")
                    if ok_mid:
                        if len(mid) >= 3:
                            v.check(
                                isinstance(mid[2], str) and bool(mid[2].strip()),
                                f"D[G4][{trip_id}]: lift[{li}].mids[{mi}] name must be non-empty string: {mid!r}",
                            )
                        d_mid = pt_to_poly_m([mid[0], mid[1]], pts)
                        v.check(
                            d_mid <= 120.0,
                            f"D[G4][{trip_id}]: lift[{li}].mids[{mi}] ({mid[2] if len(mid) >= 3 else mi}) is {d_mid:.1f} m off lift polyline (limit <= 120 m)",
                        )
        if "p" in lf and lf["p"] is not None:
            v.check(in_bbox(lf["p"]), f"D[{trip_id}]: lift[{li}] parking p out of bbox")
            dist_p = hv(lf["p"], pts[0])
            v.check(
                dist_p <= 250.0,
                f"D[G4][{trip_id}]: lift[{li}] ({lf.get('n')}) parking p is {dist_p:.1f} m from Talstation c[0] (limit <= 250 m)",
            )
        decoded_lifts.append((li, lf, pts))

    if is_eurotour:
        v.check(
            any(lf.get("d") == "30.01" and lf.get("kind") == "snow" for _, lf, _ in decoded_lifts),
            "D[G4][eurotour]: Missing kind='snow' lift entry on 30.01 (Tre Cime snowmobile)",
        )
        v.check(
            any(lf.get("d") == "2.02" and lf.get("kind") == "boat" for _, lf, _ in decoded_lifts),
            "D[G4][eurotour]: Missing kind='boat' lift entry on 2.02 (Königssee boat)",
        )
    elif is_istanbul:
        buyukada_ferries = [
            lf for _, lf, _ in decoded_lifts if lf.get("d") == "17.01" and lf.get("kind") == "boat"
        ]
        v.check(
            bool(buyukada_ferries) and len(buyukada_ferries[0].get("mids") or []) >= 4,
            "D[G4][istanbul]: Missing 17.01 kind='boat' ferry with >= 4 mids (Kadıköy + Adalar)",
        )
        bosphorus_ferries = [
            lf for _, lf, _ in decoded_lifts if lf.get("d") == "19.01" and lf.get("kind") == "boat"
        ]
        v.check(
            len(bosphorus_ferries) >= 2,
            f"D[G4][istanbul]: Expected >= 2 kind='boat' ferries on 19.01, got {len(bosphorus_ferries)}",
        )

    # Decode walks and validate Walk Snap, kind & declared km accuracy (Guard 4)
    decoded_walks: list[tuple[int, dict[str, Any], list[list[float]]]] = []
    for wi, wk in enumerate(walks):
        v.check(wk.get("d") in dayplan, f"D: walk[{wi}] invalid day {wk.get('d')!r}")
        v.check(wk.get("cc") in VALID_CC, f"D: walk[{wi}] invalid cc {wk.get('cc')!r}")
        wk_kind = wk.get("kind")
        if wk_kind is not None:
            v.check(
                wk_kind in VALID_WALK_KIND,
                f"D[G4]: walk[{wi}] (day {wk.get('d')}) invalid kind {wk_kind!r} (expected walk|xfer)",
            )
        try:
            pts = decode_poly5(wk.get("poly", ""))
        except ValueError as exc:
            v.fail(f"D: walk[{wi}] invalid Polyline5: {exc}")
            continue
        v.check(len(pts) >= 2, f"D[{trip_id}]: walk[{wi}] polyline has < 2 points")
        v.check(all(in_bbox(pt) for pt in pts), f"D[{trip_id}]: walk[{wi}] polyline point out of bbox")
        w_len_m = poly_length_m(pts)
        v.check(w_len_m > 20.0, f"D[{trip_id}]: walk[{wi}] has near-zero length ({w_len_m:.1f} m)")
        decl_km = wk.get("km")
        if isinstance(decl_km, (int, float)) and decl_km >= 0.3:
            poly_km = w_len_m / 1000.0
            rel_diff = abs(poly_km - decl_km) / decl_km
            v.check(
                rel_diff <= 0.20,
                f"D[G4][{trip_id}]: walk[{wi}] (day {wk.get('d')}, {wk.get('t')}) polyline {poly_km:.2f} km differs from declared km={decl_km} by {rel_diff * 100:.1f}% (limit <= 20%)",
            )
        if "p" in wk and wk["p"] is not None:
            v.check(in_bbox(wk["p"]), f"D[{trip_id}]: walk[{wi}] parking p out of bbox")
            dist_p = hv(wk["p"], pts[0])
            v.check(
                dist_p <= 80.0,
                f"D[{trip_id}]: walk[{wi}] (day {wk.get('d')}) parking p is {dist_p:.1f} m from c[0] (limit <= 80 m)",
            )
        decoded_walks.append((wi, wk, pts))

    xfer_walk_count = sum(1 for _, wk, _ in decoded_walks if wk.get("kind") == "xfer")
    if is_eurotour:
        v.check(
            xfer_walk_count >= 5,
            f"D[G4][{trip_id}]: Expected >= 5 kind='xfer' transfer walk connectors in routes.json, got {xfer_walk_count}",
        )
    elif is_istanbul:
        v.check(
            xfer_walk_count >= 4,
            f"D[G4][{trip_id}]: Expected >= 4 kind='xfer' transfer walk connectors in routes.json, got {xfer_walk_count}",
        )

    # Guard 4: When lift parking p is > 60 m from Talstation c[0], require a same-day walk/xfer connector linking the gap
    for li, lf, lpts in decoded_lifts:
        if lf.get("p") is None:
            continue
        dist_p = hv(lf["p"], lpts[0])
        if dist_p > 60.0:
            same_day_walks = [wpts for _, wk, wpts in decoded_walks if wk.get("d") == lf.get("d")]
            has_connector = any(
                pt_to_poly_m(lf["p"], wpts) <= 60.0 and pt_to_poly_m(lpts[0], wpts) <= 60.0
                for wpts in same_day_walks
            )
            v.check(
                has_connector,
                f"D[G4][{trip_id}]: lift[{li}] ({lf.get('n')}, day {lf.get('d')}) parking p is {dist_p:.1f} m (> 60 m) from Talstation c[0] without a linking walk/xfer connector",
            )

    if is_eurotour:
        # Guard 4: 30.01 car route must pass within <= 150 m of Kronplatz 2000 parking/Talstation
        kron_lifts = [
            (li, lf, pts)
            for li, lf, pts in decoded_lifts
            if lf.get("d") == "30.01" and "kronplatz" in str(lf.get("n", "")).lower()
        ]
        if v.check(bool(kron_lifts), "D[G4][eurotour]: Missing Kronplatz 2000 lift on 30.01"):
            _, kron_lf, kron_pts = kron_lifts[0]
            kron_targets = [kron_pts[0]] + ([kron_lf["p"]] if kron_lf.get("p") is not None else [])
            s30_polys = [
                decoded_polys[sg["ref"]]
                for sg in dayr.get("30.01", {}).get("s", [])
                if sg.get("ref") in decoded_polys
            ]
            min_kron_dist = min(
                (pt_to_poly_m(tgt, spts) for tgt in kron_targets for spts in s30_polys),
                default=999999.0,
            )
            v.check(
                min_kron_dist <= 150.0,
                f"D[G4][eurotour]: 30.01 car route misses Kronplatz 2000 parking/Talstation by {min_kron_dist:.1f} m (limit <= 150 m)",
            )

        # Guard 4: DAYPLAN['8.02'].mode == 'bus'
        v.check(
            dayplan.get("8.02", {}).get("mode") == "bus",
            f"D[G4][eurotour]: DAYPLAN['8.02'].mode must be 'bus', got {dayplan.get('8.02', {}).get('mode')!r}",
        )

    # Guard 4b: Every car-day parking (walk[].p, lift[].p, itinerary.PARK) must be within <= 25.0 m of its day's car route
    park_tbl_g4: dict[str, Any] = itin.get("PARK", {})
    for d_pk, dp_pk in dayplan.items():
        car_polys_d = [
            decoded_polys[sg["ref"]]
            for sg in dayr.get(d_pk, {}).get("s", [])
            if sg.get("kind") == "car" and sg.get("ref") in decoded_polys
        ]
        if not car_polys_d:
            continue
        for wi, wk, _ in decoded_walks:
            if wk.get("d") == d_pk and wk.get("p") is not None:
                d_to_car = min(pt_to_poly_m(wk["p"], cp) for cp in car_polys_d)
                v.check(
                    d_to_car <= 25.0,
                    f"D[Park][{trip_id}]: {d_pk} walk[{wi}].p ({wk.get('t')}) is {d_to_car:.1f} m from car route (limit <= 25 m)",
                )
        for li, lf, _ in decoded_lifts:
            if lf.get("d") == d_pk and lf.get("p") is not None:
                d_to_car = min(pt_to_poly_m(lf["p"], cp) for cp in car_polys_d)
                v.check(
                    d_to_car <= 25.0,
                    f"D[Park][{trip_id}]: {d_pk} lift[{li}].p ({lf.get('n')}) is {d_to_car:.1f} m from car route (limit <= 25 m)",
                )
        for raw_st in dp_pk.get("s", []):
            if not isinstance(raw_st, str) or raw_st.startswith("#"):
                continue
            st_n = raw_st[1:] if raw_st.startswith("~") else raw_st
            if st_n in park_tbl_g4 and park_tbl_g4[st_n] is not None:
                d_to_car = min(pt_to_poly_m(park_tbl_g4[st_n], cp) for cp in car_polys_d)
                v.check(
                    d_to_car <= 25.0,
                    f"D[Park][{trip_id}]: {d_pk} PARK[{st_n!r}] is {d_to_car:.1f} m from car route (limit <= 25 m)",
                )

    # Validate legl & xfer coordinates/cc and Guard 3 (.xf must NOT have sh:1)
    for d, items in legl.items():
        v.check(d in dayplan, f"C[{trip_id}]: legl day {d!r} not in DAYPLAN")
        for li, item in enumerate(items):
            v.check(in_bbox(item.get("ll")), f"C[{trip_id}]: legl[{d}][{li}] ll out of bbox")
            v.check(item.get("cc") in VALID_CC, f"C[{trip_id}]: legl[{d}][{li}] invalid cc {item.get('cc')!r}")

    for d, items in xfer.items():
        v.check(d in dayplan, f"C[{trip_id}]: xfer day {d!r} not in DAYPLAN")
        for xi, item in enumerate(items):
            v.check(in_bbox(item.get("ll")), f"C[{trip_id}]: xfer[{d}][{xi}] ll out of bbox")
            v.check(item.get("cc") in VALID_CC, f"C[{trip_id}]: xfer[{d}][{xi}] invalid cc {item.get('cc')!r}")
            v.check(
                not item.get("sh"),
                f"D[G3][{trip_id}]: xfer[{d}][{xi}] ({item.get('n')}) must NOT have sh:1",
            )

    # --- D1. Junction Symmetry & D2. XFER Endpoint Snap ---
    for d, dp in dayplan.items():
        d_segs = [
            (si, seg, decoded_polys[seg["ref"]])
            for si, seg in enumerate(dayr.get(d, {}).get("s", []))
            if seg.get("ref") in decoded_polys
        ]
        d_lifts = [(li, lf, pts) for li, lf, pts in decoded_lifts if lf.get("d") == d]
        d_xfers = xfer.get(d, [])
        mode = dp.get("mode")

        # 1a. Adjacent dayr.s[i] <-> dayr.s[i+1]
        for i in range(len(d_segs) - 1):
            si_a, seg_a, pts_a = d_segs[i]
            si_b, seg_b, pts_b = d_segs[i + 1]
            dist = hv(pts_a[-1], pts_b[0])
            if dist < 250.0:
                v.check(
                    seg_a.get("te") == 1 and seg_b.get("ts") == 1,
                    f"D: Junction {d} dayr.s[{si_a}]->s[{si_b}] ({dist:.0f} m) missing te:1/ts:1 "
                    f"(got te={seg_a.get('te')}, ts={seg_b.get('ts')})",
                )
                near_xf = min(
                    (min(hv(pts_a[-1], x["ll"]), hv(pts_b[0], x["ll"])) for x in d_xfers),
                    default=999999.0,
                )
                v.check(
                    near_xf < 250.0,
                    f"D: Junction {d} dayr.s[{si_a}]->s[{si_b}] ({dist:.0f} m) has no xfer within 250 m (nearest {near_xf:.0f} m)",
                )

        # 1b. Same-day lift[i] <-> lift[j]
        for i in range(len(d_lifts)):
            for j in range(len(d_lifts)):
                if i == j:
                    continue
                li_a, lf_a, pts_a = d_lifts[i]
                li_b, lf_b, pts_b = d_lifts[j]
                dist = hv(pts_a[-1], pts_b[0])
                if dist < 250.0:
                    v.check(
                        lf_a.get("te") == 1 and lf_b.get("ts") == 1,
                        f"D: Junction {d} lift[{li_a}]->lift[{li_b}] ({dist:.0f} m) missing te:1/ts:1 "
                        f"(got te={lf_a.get('te')}, ts={lf_b.get('ts')})",
                    )
                    near_xf = min(
                        (min(hv(pts_a[-1], x["ll"]), hv(pts_b[0], x["ll"])) for x in d_xfers),
                        default=999999.0,
                    )
                    v.check(
                        near_xf < 250.0,
                        f"D: Junction {d} lift[{li_a}]->lift[{li_b}] ({dist:.0f} m) has no xfer within 250 m (nearest {near_xf:.0f} m)",
                    )

        # 1c. Same-day lift <-> dayr.s
        for li, lf, lpts in d_lifts:
            for si, seg, spts in d_segs:
                for l_end, l_pt, l_flag in (("start", lpts[0], "ts"), ("end", lpts[-1], "te")):
                    for s_end, s_pt, s_flag in (("start", spts[0], "ts"), ("end", spts[-1], "te")):
                        # Car driving route (mode != 'trn') ending at base-station parking next to lift start (e.g. 26.01 Congressgarage)
                        if mode != "trn" and l_end == "start" and s_end == "end":
                            continue
                        dist = hv(l_pt, s_pt)
                        # Separate village starts (e.g. 23.01 Firstbahn Talstation vs Skibus stop 94 m apart) are not a transfer junction
                        if l_end == "start" and s_end == "start" and dist > 60.0:
                            continue
                        if dist < 250.0:
                            v.check(
                                lf.get(l_flag) == 1 and seg.get(s_flag) == 1,
                                f"D: Junction {d} lift[{li}].{l_end}<->dayr.s[{si}].{s_end} ({dist:.0f} m) "
                                f"missing {l_flag}:1/{s_flag}:1 (got {lf.get(l_flag)}/{seg.get(s_flag)})",
                            )
                            near_xf = min(
                                (min(hv(l_pt, x["ll"]), hv(s_pt, x["ll"])) for x in d_xfers),
                                default=999999.0,
                            )
                            v.check(
                                near_xf < 250.0,
                                f"D: Junction {d} lift[{li}].{l_end}<->dayr.s[{si}].{s_end} ({dist:.0f} m) "
                                f"has no xfer within 250 m (nearest {near_xf:.0f} m)",
                            )

        # 2a. XFER[day] Endpoint Snap <= 60 m + trim-flag symmetry
        endpoints: list[tuple[str, list[float], Any]] = []
        for si, seg, pts in d_segs:
            endpoints.append((f"dayr[{d}].s[{si}].start", pts[0], seg.get("ts")))
            endpoints.append((f"dayr[{d}].s[{si}].end", pts[-1], seg.get("te")))
        for li, lf, pts in d_lifts:
            endpoints.append((f"lift[{li}].start", pts[0], lf.get("ts")))
            endpoints.append((f"lift[{li}].end", pts[-1], lf.get("te")))

        for xi, x in enumerate(d_xfers):
            if not v.check(bool(endpoints), f"D: xfer[{d}][{xi}] ({x.get('n')}) on day with no route/lift endpoints"):
                continue
            dists = [(hv(x["ll"], pt), lbl, flg) for lbl, pt, flg in endpoints]
            min_dist, best_lbl, _ = min(dists, key=lambda t: t[0])
            v.check(
                min_dist <= 60.0,
                f"D: xfer[{d}][{xi}] ({x.get('n')}) is {min_dist:.1f} m from nearest endpoint {best_lbl} (limit <= 60 m)",
            )
            for dist_ep, lbl, flg in dists:
                if dist_ep <= 60.0:
                    v.check(
                        flg == 1,
                        f"D: xfer[{d}][{xi}] ({x.get('n')}) touches {lbl} ({dist_ep:.1f} m) but trim flag is {flg!r} (expected 1)",
                    )

        # Guard 1 (Converse Trim Guard): EVERY ts:1 / te:1 on dayr & lift MUST have an .xf within <= 60 m
        for lbl, pt, flg in endpoints:
            if flg == 1:
                min_xf_d = min((hv(pt, x["ll"]) for x in d_xfers), default=999999.0)
                v.check(
                    min_xf_d <= 60.0,
                    f"D[G1]: {lbl} has trim flag=1 but nearest xfer[{d}] is {min_xf_d:.1f} m away (limit <= 60 m)",
                )

        # Guard 2 (No Pass-Through XFER Guard): NO dayr segment may pass interior through an .xf (< 60 m) without splitting
        for si, seg, pts in d_segs:
            for xi, x in enumerate(d_xfers):
                check_no_passthrough(
                    v,
                    f"dayr[{d}].s[{si}] ({seg.get('ref')})",
                    pts,
                    x["ll"],
                    f"xfer[{d}][{xi}] ({x.get('n')})",
                )

    # 2b. routes[i].xf Endpoint Snap <= 60 m + Guard 1 (Converse Trim) + Guard 2 (No Pass-Through)
    for ri, r_obj in enumerate(routes_arr):
        r_segs_dec: list[tuple[int, dict[str, Any], list[list[float]]]] = []
        r_eps: list[tuple[str, list[float], Any]] = []
        for si, seg in enumerate(r_obj.get("s", [])):
            pts = decoded_polys.get(seg.get("ref", ""))
            if not pts:
                continue
            r_segs_dec.append((si, seg, pts))
            r_eps.append((f"routes[{ri}].s[{si}].start", pts[0], seg.get("ts")))
            r_eps.append((f"routes[{ri}].s[{si}].end", pts[-1], seg.get("te")))
        r_xf_lls: list[tuple[int, list[float]]] = []
        for xi, xf_item in enumerate(r_obj.get("xf", [])):
            xf_ll = extract_xf_ll(xf_item)
            if xf_ll is None:
                continue
            r_xf_lls.append((xi, xf_ll))
            if not v.check(bool(r_eps), f"D: routes[{ri}].xf[{xi}] has no route endpoints"):
                continue
            dists = [(hv(xf_ll, pt), lbl, flg) for lbl, pt, flg in r_eps]
            min_dist, best_lbl, _ = min(dists, key=lambda t: t[0])
            v.check(
                min_dist <= 60.0,
                f"D: routes[{ri}].xf[{xi}] is {min_dist:.1f} m from nearest endpoint {best_lbl} (limit <= 60 m)",
            )
            for dist_ep, lbl, flg in dists:
                if dist_ep <= 60.0:
                    v.check(
                        flg == 1,
                        f"D: routes[{ri}].xf[{xi}] touches {lbl} ({dist_ep:.1f} m) but trim flag is {flg!r} (expected 1)",
                    )
        # Guard 1 on routes[ri].s
        for lbl, pt, flg in r_eps:
            if flg == 1:
                min_xf_d = min((hv(pt, xll) for _, xll in r_xf_lls), default=999999.0)
                v.check(
                    min_xf_d <= 60.0,
                    f"D[G1]: {lbl} has trim flag=1 but nearest routes[{ri}].xf is {min_xf_d:.1f} m away (limit <= 60 m)",
                )
        # Guard 2 on routes[ri].s
        for si, seg, pts in r_segs_dec:
            for xi, xll in r_xf_lls:
                check_no_passthrough(
                    v,
                    f"routes[{ri}].s[{si}] ({seg.get('ref')})",
                    pts,
                    xll,
                    f"routes[{ri}].xf[{xi}]",
                )

    # --- D5. ROUTES <-> DAYR <-> B.leg Sync ---
    for bi, b in enumerate(bases):
        d0 = b["days"][0]["d"]
        r_segs = routes_arr[bi].get("s", [])
        d_obj = dayr.get(d0, {})
        d_segs = d_obj.get("s", [])
        if v.check(
            len(r_segs) == len(d_segs),
            f"D: routes[{bi}] segment count ({len(r_segs)}) != dayr[{d0}] ({len(d_segs)})",
        ):
            for si, (rs, ds) in enumerate(zip(r_segs, d_segs)):
                v.check(
                    rs.get("ref") == ds.get("ref"),
                    f"D: routes[{bi}].s[{si}].ref ({rs.get('ref')}) != dayr[{d0}].s[{si}].ref ({ds.get('ref')})",
                )
                v.check(
                    bool(rs.get("ts")) == bool(ds.get("ts")) and bool(rs.get("te")) == bool(ds.get("te")),
                    f"D: routes[{bi}].s[{si}] ts/te ({rs.get('ts')}/{rs.get('te')}) != dayr[{d0}].s[{si}] ({ds.get('ts')}/{ds.get('te')})",
                )
        leg = b.get("leg", {})
        leg_km = parse_leg_km(leg.get("k"))
        leg_min = parse_leg_min(leg.get("t"))
        day_km = d_obj.get("km")
        day_min = d_obj.get("min")
        if leg_km is not None and isinstance(day_km, (int, float)):
            tol_km = max(2.0, 0.05 * day_km)
            v.check(
                abs(leg_km - day_km) <= tol_km,
                f"D: B[{bi}].leg.k ({leg_km} km) disagrees with dayr[{d0}].km ({day_km} km, tol {tol_km:.1f})",
            )
        if leg_min is not None and isinstance(day_min, (int, float)):
            tol_min = max(5.0, 0.05 * day_min)
            v.check(
                abs(leg_min - day_min) <= tol_min,
                f"D: B[{bi}].leg.t ({leg_min} min) disagrees with dayr[{d0}].min ({day_min} min, tol {tol_min:.1f})",
            )

    # Also verify L_END agrees with its departure day in dayr (e.g., 8.02 for Eurotour, 20.01 for Istanbul)
    l_end_days = l_end.get("days") if isinstance(l_end, dict) else None
    end_day = (
        l_end_days[0].get("d")
        if isinstance(l_end_days, list) and l_end_days and isinstance(l_end_days[0], dict)
        else ("8.02" if is_eurotour else None)
    )
    if end_day and end_day in dayr:
        end_km = parse_leg_km(l_end_leg.get("k"))
        end_min = parse_leg_min(l_end_leg.get("t"))
        if end_km is not None and isinstance(dayr[end_day].get("km"), (int, float)):
            v.check(
                abs(end_km - dayr[end_day]["km"]) <= 2.0,
                f"D[{trip_id}]: L_END.leg.k ({end_km}) disagrees with dayr[{end_day!r}].km ({dayr[end_day]['km']})",
            )
        if end_min is not None and isinstance(dayr[end_day].get("min"), (int, float)):
            v.check(
                abs(end_min - dayr[end_day]["min"]) <= 5.0,
                f"D[{trip_id}]: L_END.leg.t ({end_min}) disagrees with dayr[{end_day!r}].min ({dayr[end_day]['min']})",
            )

    # --- D6a. Timeline Continuity, Anchors & 100% Active Geometry Coverage ---
    if v.check(isinstance(timeline, dict), f"D[TL][{trip_id}]: routes.json 'timeline' must be an object"):
        tl_missing = sorted(set(dayplan.keys()) - set(timeline.keys()))
        tl_orphans = sorted(set(timeline.keys()) - set(dayplan.keys()))
        v.check(not tl_missing, f"D[TL][{trip_id}]: timeline missing day(s): {tl_missing}")
        v.check(not tl_orphans, f"D[TL][{trip_id}]: timeline has orphan day(s) not in DAYPLAN: {tl_orphans}")

        mvd_set = set(mvd)
        first_day = base_days[0] if base_days else next(iter(dayplan))
        last_day = end_day or (base_days[-1] if base_days else None)

        for d, dp in dayplan.items():
            steps = timeline.get(d)
            if not v.check(isinstance(steps, list) and len(steps) > 0, f"D[TL][{trip_id}]: timeline[{d!r}] must be a non-empty list"):
                continue

            d_segs = [
                decoded_polys[sg["ref"]]
                for sg in dayr.get(d, {}).get("s", [])
                if sg.get("ref") in decoded_polys
            ]
            d_walks = [(wk, wpts) for _, wk, wpts in decoded_walks if wk.get("d") == d]
            d_lifts = [(lf, lpts) for _, lf, lpts in decoded_lifts if lf.get("d") == d]

            cov_s = [set() for _ in d_segs]
            cov_w = [set() for _ in d_walks]
            cov_l = [set() for _ in d_lifts]

            bi = dp.get("b", 0)
            if d == first_day:
                morning_orig = itin["AIR_IN"]
            elif d in mvd_set and bi > 0:
                morning_orig = bases[bi - 1]["ll"]
            else:
                morning_orig = bases[bi]["ll"]
            evening_dest = itin["AIR_OUT"] if d == last_day else bases[bi]["ll"]

            prev_ep: list[float] | None = None
            first_sp: list[float] | None = None
            last_ep: list[float] | None = None

            for si, st in enumerate(steps):
                if not v.check(
                    isinstance(st, list) and len(st) in (2, 3, 4),
                    f"D[TL][{trip_id}]: timeline[{d!r}][{si}] invalid tuple shape: {st!r}",
                ):
                    continue
                kind = st[0]
                idx = st[1]
                if not v.check(
                    kind in ("s", "w", "l") and isinstance(idx, int) and not isinstance(idx, bool),
                    f"D[TL][{trip_id}]: timeline[{d!r}][{si}] invalid ref kind/index: {st!r}",
                ):
                    continue

                if kind == "s":
                    ok_idx = 0 <= idx < len(d_segs)
                    pts = d_segs[idx] if ok_idx else []
                    cov_arr = cov_s
                elif kind == "w":
                    ok_idx = 0 <= idx < len(d_walks)
                    pts = d_walks[idx][1] if ok_idx else []
                    cov_arr = cov_w
                else:
                    ok_idx = 0 <= idx < len(d_lifts)
                    pts = d_lifts[idx][1] if ok_idx else []
                    cov_arr = cov_l

                if not v.check(
                    ok_idx and len(pts) >= 2,
                    f"D[TL][{trip_id}]: timeline[{d!r}][{si}] ref ({kind!r}, {idx}) out of bounds",
                ):
                    continue

                n_pts = len(pts)
                if len(st) == 2:
                    a, b = 0, n_pts - 1
                elif len(st) == 3:
                    if not v.check(
                        isinstance(st[2], int) and not isinstance(st[2], bool) and st[2] == -1,
                        f"D[TL][{trip_id}]: timeline[{d!r}][{si}] 3-tuple flag must be -1, got {st[2]!r}",
                    ):
                        continue
                    a, b = n_pts - 1, 0
                else:
                    a, b = st[2], st[3]
                    ok_slice = (
                        isinstance(a, int)
                        and not isinstance(a, bool)
                        and isinstance(b, int)
                        and not isinstance(b, bool)
                        and 0 <= a < n_pts
                        and 0 <= b < n_pts
                        and a != b
                    )
                    if not v.check(
                        ok_slice,
                        f"D[TL][{trip_id}]: timeline[{d!r}][{si}] slice [{a!r}, {b!r}] invalid for len={n_pts}",
                    ):
                        continue

                lo, hi = min(a, b), max(a, b)
                cov_arr[idx].update(range(lo, hi))

                sp, ep = pts[a], pts[b]
                if first_sp is None:
                    first_sp = sp
                last_ep = ep
                if prev_ep is not None:
                    junc_m = hv(prev_ep, sp)
                    v.check(
                        junc_m <= 30.0,
                        f"D[TL][{trip_id}]: timeline[{d!r}] step {si - 1}->{si} junction gap {junc_m:.1f} m > 30 m",
                    )
                prev_ep = ep

            if first_sp is not None:
                d_start = hv(morning_orig, first_sp)
                v.check(
                    d_start <= 150.0,
                    f"D[TL][{trip_id}]: timeline[{d!r}] start is {d_start:.1f} m from morning origin (limit <= 150 m)",
                )
            if last_ep is not None:
                d_end = hv(evening_dest, last_ep)
                v.check(
                    d_end <= 150.0,
                    f"D[TL][{trip_id}]: timeline[{d!r}] end is {d_end:.1f} m from evening destination (limit <= 150 m)",
                )

            # 100% edge coverage of every non-alt day segment/walk/lift
            for si_g, pts in enumerate(d_segs):
                v.check(
                    len(cov_s[si_g]) == len(pts) - 1,
                    f"D[TL][{trip_id}]: timeline[{d!r}] covers {len(cov_s[si_g])}/{len(pts) - 1} edges of dayr.s[{si_g}]",
                )
            for wi_g, (wk, pts) in enumerate(d_walks):
                # Exempt the documented Grindelwald Terminal BOB<->Männlichenbahn alternative xfer connector on 24.01
                is_alt_24_xfer = (
                    is_eurotour
                    and d == "24.01"
                    and wk.get("kind") == "xfer"
                    and pt_to_poly_m(OSM_GRINDELWALD_TERMINAL_GONDOLA, pts) <= 120.0
                    and pt_to_poly_m(OSM_GRINDELWALD_TERMINAL_BOB, pts) <= 120.0
                )
                if is_alt_24_xfer:
                    continue
                v.check(
                    len(cov_w[wi_g]) == len(pts) - 1,
                    f"D[TL][{trip_id}]: timeline[{d!r}] covers {len(cov_w[wi_g])}/{len(pts) - 1} edges of dayWalks[{wi_g}] ({wk.get('t')})",
                )
            for li_g, (lf, pts) in enumerate(d_lifts):
                v.check(
                    len(cov_l[li_g]) == len(pts) - 1,
                    f"D[TL][{trip_id}]: timeline[{d!r}] covers {len(cov_l[li_g])}/{len(pts) - 1} edges of dayLifts[{li_g}] ({lf.get('n')})",
                )

    # --- D6b. ELEV Sync & Segmented Elevation Profile Validation ---
    for d in dayplan:
        v.check(d in elev, f"D[Elev][{trip_id}]: elev missing day {d!r}")
    if not is_single:
        for bi_leg in range(1, len(bases)):
            lk = f"L{bi_leg}"
            v.check(lk in elev, f"D[Elev][{trip_id}]: elev missing leg {lk!r}")

    for ek, ev in elev.items():
        h_arr = ev.get("h")
        ok_h = (
            isinstance(h_arr, list)
            and len(h_arr) >= 2
            and all(isinstance(x, (int, float)) and not isinstance(x, bool) and math.isfinite(x) for x in h_arr)
        )
        v.check(ok_h, f"D[{trip_id}]: elev[{ek!r}] missing/invalid height profile h")
        ref_day: str | None = None
        exp_ti_len: int | None = None
        if ek in dayr:
            ref_day = ek
            if isinstance(timeline, dict) and isinstance(timeline.get(ek), list):
                exp_ti_len = len(timeline[ek])
        else:
            lm = re.fullmatch(r"L(\d+)", ek)
            if lm and 0 < int(lm.group(1)) < len(bases):
                leg_i = int(lm.group(1))
                ref_day = bases[leg_i]["days"][0]["d"]
                exp_ti_len = len(routes_arr[leg_i].get("s", []))
        if ref_day is not None:
            dk = dayr[ref_day].get("km")
            ek_km = ev.get("km")
            v.check(
                isinstance(ek_km, (int, float)) and not isinstance(ek_km, bool),
                f"D[{trip_id}]: elev[{ek!r}] missing numeric km field (expected ~{dk})",
            )
            if isinstance(ek_km, (int, float)) and isinstance(dk, (int, float)) and dk > 0:
                tol = max(2.0, 0.05 * dk)
                v.check(
                    abs(ek_km - dk) <= tol,
                    f"D[{trip_id}]: elev[{ek!r}].km ({ek_km}) disagrees with dayr[{ref_day}].km ({dk}, tol {tol:.1f})",
                )
        if ok_h:
            mx = ev.get("mx")
            max_h = max(h_arr)
            v.check(
                isinstance(mx, list)
                and len(mx) == 2
                and isinstance(mx[0], int)
                and not isinstance(mx[0], bool)
                and 0 <= mx[0] < len(h_arr)
                and h_arr[mx[0]] == mx[1] == max_h,
                f"D[Elev][{trip_id}]: elev[{ek!r}].mx {mx!r} inconsistent with max(h)={max_h}",
            )
        segs = ev.get("segs")
        if v.check(isinstance(segs, list) and len(segs) > 0, f"D[Elev][{trip_id}]: elev[{ek!r}] missing/empty segs[]"):
            prev_ti_end = -1
            prev_seg_end_h: int | None = None
            sum_seg_up = 0
            for si, sg in enumerate(segs):
                if not v.check(isinstance(sg, dict), f"D[Elev][{trip_id}]: elev[{ek!r}].segs[{si}] must be object"):
                    continue
                v.check(
                    isinstance(sg.get("n"), str) and bool(sg["n"].strip()),
                    f"D[Elev][{trip_id}]: elev[{ek!r}].segs[{si}] missing/empty label n",
                )
                v.check(
                    sg.get("m") in VALID_ELEV_MODE,
                    f"D[Elev][{trip_id}]: elev[{ek!r}].segs[{si}] invalid mode {sg.get('m')!r}",
                )
                v.check(
                    sg.get("cc") in VALID_CC,
                    f"D[Elev][{trip_id}]: elev[{ek!r}].segs[{si}] invalid cc {sg.get('cc')!r}",
                )
                skm = sg.get("km")
                v.check(
                    isinstance(skm, (int, float)) and not isinstance(skm, bool) and skm >= 0,
                    f"D[Elev][{trip_id}]: elev[{ek!r}].segs[{si}] invalid km {skm!r}",
                )
                sup = sg.get("up")
                sdn = sg.get("dn")
                ok_ud = (
                    isinstance(sup, int)
                    and not isinstance(sup, bool)
                    and sup >= 0
                    and isinstance(sdn, int)
                    and not isinstance(sdn, bool)
                    and sdn >= 0
                )
                v.check(ok_ud, f"D[Elev][{trip_id}]: elev[{ek!r}].segs[{si}] invalid up/dn ({sup!r}/{sdn!r})")
                if ok_ud:
                    sum_seg_up += sup

                sh = sg.get("h")
                ok_sh = (
                    isinstance(sh, list)
                    and len(sh) >= 2
                    and all(isinstance(x, int) and not isinstance(x, bool) and -50 <= x <= 4500 for x in sh)
                )
                v.check(ok_sh, f"D[Elev][{trip_id}]: elev[{ek!r}].segs[{si}] h must be >=2 ints in [-50, 4500]")
                if ok_sh:
                    if prev_seg_end_h is not None:
                        seam_diff = abs(prev_seg_end_h - sh[0])
                        v.check(
                            seam_diff <= 10,
                            f"D[Elev][{trip_id}]: elev[{ek!r}] seam gap seg[{si - 1}]->seg[{si}] is {seam_diff} m (limit <= 10 m)",
                        )
                    prev_seg_end_h = sh[-1]
                    if ok_ud:
                        calc_up = sum(max(0, sh[j] - sh[j - 1]) for j in range(1, len(sh)))
                        calc_dn = sum(max(0, sh[j - 1] - sh[j]) for j in range(1, len(sh)))
                        v.check(
                            abs(sup - calc_up) <= 5 and abs(sdn - calc_dn) <= 5,
                            f"D[Elev][{trip_id}]: elev[{ek!r}].segs[{si}] up/dn ({sup}/{sdn}) != h deltas ({calc_up}/{calc_dn})",
                        )

                ti = sg.get("ti")
                ok_ti = (
                    isinstance(ti, list)
                    and len(ti) == 2
                    and isinstance(ti[0], int)
                    and not isinstance(ti[0], bool)
                    and isinstance(ti[1], int)
                    and not isinstance(ti[1], bool)
                    and 0 <= ti[0] <= ti[1]
                )
                if v.check(ok_ti, f"D[Elev][{trip_id}]: elev[{ek!r}].segs[{si}] invalid ti {ti!r}"):
                    v.check(
                        ti[0] == prev_ti_end + 1,
                        f"D[Elev][{trip_id}]: elev[{ek!r}].segs[{si}] ti={ti} not contiguous after {prev_ti_end}",
                    )
                    prev_ti_end = ti[1]

            if exp_ti_len is not None and exp_ti_len > 0:
                v.check(
                    prev_ti_end == exp_ti_len - 1,
                    f"D[Elev][{trip_id}]: elev[{ek!r}].segs ti ends at {prev_ti_end}, expected {exp_ti_len - 1}",
                )
            ev_up = ev.get("up")
            v.check(
                isinstance(ev_up, int) and not isinstance(ev_up, bool) and ev_up == sum_seg_up,
                f"D[Elev][{trip_id}]: elev[{ek!r}].up ({ev_up!r}) != sum(seg.up) ({sum_seg_up})",
            )

    # --- D6c. Schedule Click Integrity, Explicit r[3] Timeline Binding & Zero-Dead-Row Guard ---
    name_map: dict[str, str] = itin.get("NAME", {})
    mvd_set_click = set(mvd)
    pidx_all: list[tuple[str, int, int, str]] = []
    all_by_base: list[list[list[Any]]] = []
    idx_lookup: dict[str, tuple[int, int, list[Any]]] = {}
    for bi_c, b_c in enumerate(bases):
        b_all = list(b_c.get("en", [])) + list(b_c.get("pl", []))
        all_by_base.append(b_all)
        for si_c, s_c in enumerate(b_all):
            if s_c[0] not in idx_lookup:
                idx_lookup[s_c[0]] = (bi_c, si_c, s_c)
            seen_v: set[str] = set()
            for cand in (s_c[0], name_map.get(s_c[0], s_c[0])):
                if isinstance(cand, str) and len(cand) >= 5 and cand not in seen_v:
                    seen_v.add(cand)
                    pidx_all.append((cand, bi_c, si_c, s_c[0]))

    dur_tail_re = re.compile(
        r"\s*·\s*((?:[≈~]?[\d.,–]+\s*(?:ч|мин)[^·]*·\s*)?[≈~]?[\d.,–]+\s*км|[≈~]?[\d.,–]+\s*(?:ч|мин)[^·]*)$"
    )
    hotel_checkin_re = re.compile(r"(?:^|[^а-яёa-z])(?:заселен\w*|размещени\w*|check-?in)", re.I)
    hotel_checkout_re = re.compile(r"(?:^|[^а-яёa-z])(?:выселен\w*|check-?out)", re.I)
    hotel_leave_re = re.compile(
        r"(?:^|[^а-яёa-z])(?:выселен\w*|выезд\w*|выход\s+(?:в|к|на|из|до)(?=$|[^а-яёa-z])|завтрак\s*(?:·|в)\s*отел\w*|check-?out)",
        re.I,
    )
    hotel_base_re = re.compile(
        r"(?:^|[^а-яёa-z])(?:заселен\w*|выселен\w*|размещени\w*|в\s+отел[ьяюе]|к\s+отелю|у\s+отеля|от\s+отеля|из\s+отеля|в\s+отеле|→\s*отел[ьяюе]|отель(?:\s+или|\s*$|\s*[·.,])|квартир[ауые]|апартамент\w*|на\s+баз[уе]|в\s+баз[уе]|из\s+базы|к\s+базе|домой|дома\s+перед|check-?in|check-?out)",
        re.I,
    )
    airport_row_re = re.compile(
        r"(?:^|[^а-яёa-z])(?:прил[её]т\w*|вылет\w*|регистраци\w*\s*(?:\(|и\s+досмотр)|паспортн\w*\s+контрол\w*|cdg|bud|ist)(?=$|[^а-яёa-z])",
        re.I,
    )
    backup_clause_re = re.compile(
        r"(?:запас\w*|альт(?:ернатива|\.)|или\s+(?:прямо|ячейк\w*)|ехать\s+прямо|при\s+плохой)[^·.;)]*",
        re.I,
    )

    def _short_base_n(n_val: str) -> str:
        return str(n_val).split(" · ")[0]

    def _mentions_hotel(plain_low: str, b_obj: dict[str, Any] | None) -> bool:
        if not b_obj:
            return False
        hn_raw = str((b_obj.get("h") or {}).get("n") or "")
        hn = re.split(r"[(:·]", hn_raw)[0].strip().lower()
        return len(hn) >= 5 and hn in plain_low

    def _chipify_mirror(
        tx: str,
        bi_cur: int,
        seen_chips: set[tuple[int, int]],
        skip_spans: list[tuple[int, int]] | None = None,
    ) -> tuple[list[str], str, list[str]]:
        ordered = sorted(pidx_all, key=lambda x: (-len(x[0]), 0 if x[1] == bi_cur else 1))
        used: list[tuple[int, int]] = []
        hits: list[tuple[int, int, int, int, str, str]] = []
        partial_bad: list[str] = []
        for cand, cb, cj, s_name in ordered:
            if (cb, cj) in seen_chips:
                continue
            starts_w = cand[0].isalnum()
            ends_w = cand[-1].isalnum()
            pos = 0
            while pos < len(tx):
                k = tx.find(cand, pos)
                if k < 0:
                    break
                e = k + len(cand)
                if (starts_w and k > 0 and tx[k - 1].isalnum()) or (ends_w and e < len(tx) and tx[e].isalnum()):
                    pos = k + 1
                    continue
                if any(k < u1 and e > u0 for u0, u1 in used):
                    pos = k + 1
                    continue
                if any(h[2] == cb and h[3] == cj for h in hits):
                    break
                used.append((k, e))
                hits.append((k, e, cb, cj, s_name, cand))
                seen_chips.add((cb, cj))
                break
        hits.sort(key=lambda h: h[0])
        matched_names: list[str] = []
        rest_parts: list[str] = []
        p_cur = 0
        for k, e, _cb, _cj, s_name, cand in hits:
            if (cand[0].isalnum() and k > 0 and tx[k - 1].isalnum()) or (cand[-1].isalnum() and e < len(tx) and tx[e].isalnum()):
                partial_bad.append(f"{cand!r} inside {tx[max(0, k - 4):min(len(tx), e + 6)]!r}")
            in_skipped = bool(skip_spans and any(k < sp1 and e > sp0 for sp0, sp1 in skip_spans))
            if not in_skipped:
                matched_names.append(s_name)
                disp_n = name_map.get(s_name, s_name)
                if disp_n and disp_n != s_name:
                    matched_names.append(disp_n)
            rest_parts.append(tx[p_cur:k] + " ")
            p_cur = e
        rest_parts.append(tx[p_cur:])
        return matched_names, "".join(rest_parts), partial_bad

    for bi_c, b_c in enumerate(bases):
        cur_base_n = _short_base_n(b_c.get("n", ""))
        prev_obj_c = bases[bi_c - 1] if bi_c > 0 else None
        prev_base_n = _short_base_n(prev_obj_c.get("n", "")) if prev_obj_c else ""
        base_city_lows = {x.lower() for x in (cur_base_n, prev_base_n) if x}

        for dy in b_c.get("days", []):
            dk = dy.get("d", "")
            tl_steps = timeline.get(dk, [])
            dp_stops = dayplan.get(dk, {}).get("s", [])
            day_stop_objs: list[dict[str, Any]] = []
            rendered_place_names: set[str] = set()
            rendered_base_tokens: set[str] = set()
            for raw_st in dp_stops:
                if not isinstance(raw_st, str) or raw_st.startswith("#"):
                    continue
                st_n = raw_st[1:] if raw_st.startswith("~") else raw_st
                if st_n.startswith("@") and st_n[1:].isdigit():
                    rendered_base_tokens.add(st_n)
                elif st_n in idx_lookup:
                    _bi_s, _si_s, s_arr = idx_lookup[st_n]
                    day_stop_objs.append({"n": st_n, "s": s_arr})
                    rendered_place_names.add(st_n)
                    disp_s = name_map.get(st_n, st_n)
                    if disp_s:
                        rendered_place_names.add(disp_s)
            day_xfers = xfer.get(dk, [])
            for xf_obj in day_xfers:
                xn = str(xf_obj.get("n") or "").strip()
                if xn:
                    rendered_place_names.add(xn)

            rows = dy.get("r", [])
            is_mvd_day = dk in mvd_set_click and bi_c > 0
            row_ti_covered: set[int] = set()
            for ri_c, r_row in enumerate(rows):
                ok_shape = (
                    isinstance(r_row, list)
                    and len(r_row) in (2, 3, 4)
                    and isinstance(r_row[0], str)
                    and bool(r_row[0].strip())
                    and isinstance(r_row[1], str)
                    and bool(r_row[1].strip())
                )
                if not v.check(ok_shape, f"D[Click][{trip_id}]: {dk} r[{ri_c}] malformed schedule tuple"):
                    continue

                tr_flag = bool(r_row[2]) if len(r_row) >= 3 else False
                ti_val = r_row[3] if len(r_row) >= 4 else None
                if ti_val is not None:
                    ok_ti_r = (
                        isinstance(ti_val, list)
                        and len(ti_val) == 2
                        and all(isinstance(x, int) and not isinstance(x, bool) for x in ti_val)
                        and 0 <= ti_val[0] <= ti_val[1] < len(tl_steps)
                    )
                    if v.check(
                        ok_ti_r,
                        f"D[Click][{trip_id}]: {dk} r[{ri_c}] ({r_row[0]}) invalid r[3] ti={ti_val!r} for timeline len={len(tl_steps)}",
                    ):
                        row_ti_covered.update(range(ti_val[0], ti_val[1] + 1))
                if tr_flag:
                    v.check(
                        ti_val is not None,
                        f"D[Click][{trip_id}]: {dk} r[{ri_c}] ({r_row[0]}) has tr=1 without explicit r[3] timeline range",
                    )

                raw_txt = r_row[1]
                lines_r = [ln.strip() for ln in raw_txt.split("\n") if ln.strip()]
                head_r = lines_r[0] if lines_r else ""
                note_r = " · ".join(lines_r[1:])
                if tr_flag:
                    mh_r = dur_tail_re.search(head_r)
                    if mh_r:
                        head_r = head_r[: mh_r.start()].strip()
                    elif note_r:
                        mn_r = dur_tail_re.search(note_r)
                        if mn_r:
                            note_r = note_r[: mn_r.start()].strip()

                seen_chips: set[tuple[int, int]] = set()
                h_m, h_rest, h_part = _chipify_mirror(head_r, bi_c, seen_chips)
                note_skip_spans = [(m.start(), m.end()) for m in backup_clause_re.finditer(note_r)] if note_r else None
                n_m, n_rest, n_part = (
                    _chipify_mirror(note_r, bi_c, seen_chips, note_skip_spans) if note_r else ([], "", [])
                )
                v.check(
                    not (h_part or n_part),
                    f"D[Click][{trip_id}]: {dk} r[{ri_c}] ({r_row[0]}) partial-word chipify match: {h_part + n_part}",
                )

                place_targets: set[str] = set(h_m + n_m)
                plain_lines = [re.sub(r"\s+", " ", re.sub(r"<[^>]+>", "", ln)).strip() for ln in lines_r]
                plain_lines = [ln for ln in plain_lines if ln]
                note_plain_clean = backup_clause_re.sub(" ", " ".join(plain_lines[1:]))
                plain_low = re.sub(r"\s+", " ", f"{plain_lines[0] if plain_lines else ''} {note_plain_clean}").strip().lower()
                head_low = (plain_lines[0] if plain_lines else "").lower()
                n_rest_clean = backup_clause_re.sub(" ", n_rest)
                rest_low = re.sub(r"\s+", " ", re.sub(r"<[^>]+>", " ", f"{h_rest} {n_rest_clean}")).strip().lower()

                want_air = bool(airport_row_re.search(head_low))
                for st_obj in day_stop_objs:
                    bn = st_obj["n"]
                    dn = name_map.get(bn, bn)
                    cn = re.split(r"\s*[(:·]", dn)[0].strip()
                    if (
                        (len(bn) >= 4 and bn.lower() in rest_low)
                        or (len(dn) >= 4 and dn.lower() in rest_low)
                        or (len(cn) >= 4 and cn.lower() not in base_city_lows and cn.lower() in rest_low)
                        or (want_air and st_obj["s"][3] == "pln")
                    ):
                        place_targets.add(bn)
                        if dn and dn != bn:
                            place_targets.add(dn)
                for xf_obj in day_xfers:
                    xn = str(xf_obj.get("n") or "").strip()
                    xc = re.split(r"\s*[(:·]", xn)[0].strip()
                    if (len(xn) >= 4 and xn.lower() in plain_low) or (
                        len(xc) >= 5 and xc.lower() not in base_city_lows and xc.lower() in rest_low
                    ):
                        place_targets.add(xn)

                if is_mvd_day:
                    if prev_obj_c and (
                        (prev_base_n and prev_base_n.lower() in rest_low)
                        or _mentions_hotel(plain_low, prev_obj_c)
                        or hotel_checkout_re.search(plain_low)
                        or (ri_c == 0 and hotel_leave_re.search(plain_low) and not hotel_checkin_re.search(plain_low))
                    ):
                        place_targets.add(f"@{bi_c - 1}")
                    if (
                        (cur_base_n and cur_base_n.lower() in rest_low)
                        or _mentions_hotel(plain_low, b_c)
                        or hotel_checkin_re.search(plain_low)
                        or (ri_c >= 2 and hotel_base_re.search(plain_low) and not hotel_checkout_re.search(plain_low))
                    ):
                        place_targets.add(f"@{bi_c}")
                else:
                    if (
                        (cur_base_n and cur_base_n.lower() in rest_low)
                        or _mentions_hotel(plain_low, b_c)
                        or hotel_base_re.search(plain_low)
                        or (ri_c == 0 and not place_targets and hotel_leave_re.search(plain_low))
                    ):
                        place_targets.add(f"@{bi_c}")
                    if prev_obj_c and ((prev_base_n and prev_base_n.lower() in rest_low) or _mentions_hotel(plain_low, prev_obj_c)):
                        place_targets.add(f"@{bi_c - 1}")

                if is_mvd_day and ri_c > 0 and prev_obj_c:
                    explicit_prev = bool(
                        (prev_base_n and prev_base_n.lower() in rest_low)
                        or _mentions_hotel(plain_low, prev_obj_c)
                        or hotel_checkout_re.search(plain_low)
                    )
                    if hotel_leave_re.search(plain_low) and not explicit_prev:
                        v.check(
                            f"@{bi_c - 1}" not in place_targets,
                            f"D[Click][{trip_id}]: {dk} r[{ri_c}] ({head_r!r}) cross-base bleed @{bi_c - 1} from HOTEL_LEAVE_RE at rowIdx > 0",
                        )

                if is_eurotour:
                    if dk == "27.01" and ri_c == 2:
                        v.check(
                            "@2" not in place_targets,
                            f"D[Click][eurotour]: 27.01 r[2] (Abbazia di Novacella) must NOT include @2 (Längenfeld), got {sorted(place_targets)}",
                        )
                    elif dk == "26.01" and ri_c == 7:
                        v.check(
                            "Restaurant Dorfwirt" not in place_targets,
                            f"D[Click][eurotour]: 26.01 r[7] backup note must NOT bleed 'Restaurant Dorfwirt' into data-sp ({sorted(place_targets)})",
                        )
                    elif dk == "3.02" and ri_c == 7:
                        v.check(
                            "Wien Hbf" not in place_targets and "Wien Hbf (прибытие)" not in place_targets,
                            f"D[Click][eurotour]: 3.02 r[7] lunch row must NOT bleed 'Wien Hbf' into data-sp ({sorted(place_targets)})",
                        )
                    elif dk == "6.02" and ri_c == 0:
                        v.check(
                            "Wien Hbf" not in place_targets and "Wien Hbf (прибытие)" not in place_targets,
                            f"D[Click][eurotour]: 6.02 r[0] backup note must NOT bleed 'Wien Hbf' into data-sp ({sorted(place_targets)})",
                        )

                has_rendered_marker = any(
                    (pt in rendered_base_tokens) if pt.startswith("@") else (pt in rendered_place_names)
                    for pt in place_targets
                )
                v.check(
                    has_rendered_marker or (ti_val is not None),
                    f"D[Click][{trip_id}]: {dk} r[{ri_c}] ({r_row[0]} {head_r!r}) is a dead schedule row (no rendered non-VP marker & no r[3] ti)",
                )

            cn_ti_covered: set[int] = set()
            cn_slot_counts: dict[int, int] = {}
            raw_cn = dy.get("cn")
            if raw_cn is not None:
                if v.check(isinstance(raw_cn, list), f"D[Conn][{trip_id}]: {dk} cn must be a list"):
                    for ci_c, cn_row in enumerate(raw_cn):
                        if not v.check(
                            isinstance(cn_row, list) and len(cn_row) in (5, 6),
                            f"D[Conn][{trip_id}]: {dk} cn[{ci_c}] must be a 5- or 6-element tuple [afterRowIdx, [a,b], mode, label, places(, 1)]",
                        ):
                            continue
                        after_idx, cn_ti, cn_mode, cn_label, cn_places = cn_row[:5]
                        is_inline = len(cn_row) == 6
                        if is_inline:
                            v.check(
                                cn_row[5] == 1 and not isinstance(cn_row[5], bool),
                                f"D[Conn][{trip_id}]: {dk} cn[{ci_c}] 6th inline flag must be 1, got {cn_row[5]!r}",
                            )
                        v.check(
                            isinstance(after_idx, int)
                            and not isinstance(after_idx, bool)
                            and 0 <= after_idx < len(rows),
                            f"D[Conn][{trip_id}]: {dk} cn[{ci_c}] invalid afterRowIdx={after_idx!r} (expected 0..{len(rows) - 1}; pre-row-0 connectors are forbidden)",
                        )
                        if not is_inline and isinstance(after_idx, int):
                            cn_slot_counts[after_idx] = cn_slot_counts.get(after_idx, 0) + 1
                            v.check(
                                cn_slot_counts[after_idx] <= 1,
                                f"D[Conn][{trip_id}]: {dk} has multiple stacked between-row cn connectors at slot {after_idx}",
                            )
                        ok_cn_ti = (
                            isinstance(cn_ti, list)
                            and len(cn_ti) == 2
                            and all(isinstance(x, int) and not isinstance(x, bool) for x in cn_ti)
                            and 0 <= cn_ti[0] <= cn_ti[1] < len(tl_steps)
                        )
                        v.check(
                            ok_cn_ti,
                            f"D[Conn][{trip_id}]: {dk} cn[{ci_c}] invalid ti={cn_ti!r} for timeline len={len(tl_steps)}",
                        )
                        v.check(
                            cn_mode in VALID_ELEV_MODE,
                            f"D[Conn][{trip_id}]: {dk} cn[{ci_c}] invalid mode={cn_mode!r} (expected one of {sorted(VALID_ELEV_MODE)})",
                        )
                        v.check(
                            isinstance(cn_label, str) and bool(cn_label.strip()) and len(cn_label.strip()) <= 52,
                            f"D[Conn][{trip_id}]: {dk} cn[{ci_c}] label must be non-empty <= 52 chars, got {cn_label!r}",
                        )
                        ok_cn_pl = (
                            isinstance(cn_places, list)
                            and len(cn_places) >= 1
                            and all(isinstance(p, str) and bool(p.strip()) for p in cn_places)
                        )
                        if v.check(
                            ok_cn_pl,
                            f"D[Conn][{trip_id}]: {dk} cn[{ci_c}] places must be a non-empty list of strings, got {cn_places!r}",
                        ):
                            bad_pl = [
                                p
                                for p in cn_places
                                if not ((p in rendered_base_tokens) if p.startswith("@") else (p in rendered_place_names))
                            ]
                            v.check(
                                not bad_pl,
                                f"D[Conn][{trip_id}]: {dk} cn[{ci_c}] ({cn_label!r}) places not rendered on day {dk}: {bad_pl}",
                            )
                        if ok_cn_ti:
                            cn_steps = set(range(cn_ti[0], cn_ti[1] + 1))
                            ov_row = sorted(cn_steps & row_ti_covered)
                            ov_cn = sorted(cn_steps & cn_ti_covered)
                            v.check(
                                not ov_row,
                                f"D[Conn][{trip_id}]: {dk} cn[{ci_c}] ({cn_label!r}) ti={cn_ti} overlaps r[3] step(s) {ov_row}",
                            )
                            v.check(
                                not ov_cn,
                                f"D[Conn][{trip_id}]: {dk} cn[{ci_c}] ({cn_label!r}) ti={cn_ti} overlaps prior cn step(s) {ov_cn}",
                            )
                            cn_ti_covered.update(cn_steps)

            if tl_steps:
                missing_ti = sorted(set(range(len(tl_steps))) - (row_ti_covered | cn_ti_covered))
                v.check(
                    not missing_ti,
                    f"D[Conn][{trip_id}]: {dk} has uncovered timeline step(s) {missing_ti} (expected 100% coverage of 0..{len(tl_steps) - 1} via r[3] U cn)",
                )

    # --- D6d. Map legl Pill 1st-Click Accuracy & Anti-Collision Guard (EuroTour + Istanbul) ---
    non_speed_km_re = re.compile(r"(?:^|[^\d.,])(\d+(?:[.,]\d+)?)\s*км(?![/\w])", re.I)

    def _pill_mode_of(p_obj: dict[str, Any]) -> str:
        ico = p_obj.get("ico")
        if ico == "bus":
            return "bus"
        if ico == "metro":
            return "metro"
        if p_obj.get("trn") or ico == "trn":
            return "rail"
        return "car"

    def _parse_pill_km(txt: Any) -> float | None:
        if not txt:
            return None
        last_v: float | None = None
        for m in non_speed_km_re.finditer(str(txt)):
            val = float(m.group(1).replace(",", "."))
            if val > 0:
                last_v = val
        return last_v

    def _is_mode_compat(seg_m: str | None, want_m: str | None) -> bool:
        if not want_m or not seg_m:
            return True
        if seg_m == want_m:
            return True
        return want_m in ("rail", "metro") and seg_m in ("rail", "metro")

    def _match_legl_seg_idx(p_obj: dict[str, Any], s_list: list[dict[str, Any]]) -> int:
        if not s_list:
            return -1
        if len(s_list) == 1:
            return 0
        want_m = _pill_mode_of(p_obj)
        best_ci, best_cd = -1, float("inf")
        best_ai, best_ad = -1, float("inf")
        for idx_s, sg in enumerate(s_list):
            pts = decoded_polys.get(sg.get("ref", ""))
            if not pts or len(pts) < 2:
                continue
            d_km = pt_to_poly_m(p_obj["ll"], pts) / 1000.0
            k_m = sg.get("kind") or "car"
            if d_km < best_ad:
                best_ad, best_ai = d_km, idx_s
            if _is_mode_compat(k_m, want_m) and d_km < best_cd:
                best_cd, best_ci = d_km, idx_s
        return best_ci if best_ci >= 0 else best_ai

    def _resolve_elev_seg_for_pill(
        p_obj: dict[str, Any],
        s_list: list[dict[str, Any]],
        tl_list: list[Any],
        e_segs: list[dict[str, Any]],
    ) -> tuple[int, int]:
        ref_idx = _match_legl_seg_idx(p_obj, s_list)
        if not e_segs:
            return -1, ref_idx
        if len(e_segs) == 1:
            return 0, ref_idx
        pm = _pill_mode_of(p_obj)
        pkm = _parse_pill_km(p_obj.get("t"))
        cands: list[tuple[int, float, str, float]] = []
        for si_e, seg_e in enumerate(e_segs):
            ti_e = seg_e.get("ti")
            if not isinstance(ti_e, list) or len(ti_e) < 2:
                continue
            a_e, b_e = min(ti_e[0], ti_e[1]), max(ti_e[0], ti_e[1])
            matched_e = False
            best_d_e = float("inf")
            for k_e in range(a_e, min(b_e + 1, len(tl_list))):
                st_e = tl_list[k_e]
                if st_e[0] == "s" and st_e[1] == ref_idx:
                    matched_e = True
                    pts_e = decoded_polys.get(s_list[ref_idx].get("ref", ""))
                    if pts_e and len(pts_e) >= 2:
                        lo_e, hi_e = (
                            (0, len(pts_e) - 1)
                            if len(st_e) <= 3
                            else (min(st_e[2], st_e[3]), max(st_e[2], st_e[3]))
                        )
                        d_e = pt_to_poly_m(p_obj["ll"], pts_e[lo_e : hi_e + 1]) / 1000.0
                        if d_e < best_d_e:
                            best_d_e = d_e
            if matched_e:
                cands.append((si_e, best_d_e, str(seg_e.get("m") or ""), float(seg_e.get("km") or 0.0)))
        if len(cands) == 1:
            return cands[0][0], ref_idx
        if len(cands) > 1:
            min_d_e = min(c[1] for c in cands)
            tied = [c for c in cands if math.isfinite(min_d_e) and abs(c[1] - min_d_e) <= 0.05] or list(cands)
            if len(tied) > 1 and pm:
                exact_m = [c for c in tied if c[2] == pm]
                compat_m = exact_m or [c for c in tied if _is_mode_compat(c[2], pm)]
                if compat_m:
                    tied = compat_m
            if len(tied) > 1 and pkm is not None and pkm > 0:
                wkm = [c for c in tied if c[3] > 0]
                if wkm:
                    min_rel = min(abs(c[3] - pkm) / max(pkm, 1.0) for c in wkm)
                    near_best = [
                        c for c in wkm if abs(abs(c[3] - pkm) / max(pkm, 1.0) - min_rel) <= 0.05
                    ]
                    if near_best:
                        tied = near_best
            return tied[0][0], ref_idx
        return 0, ref_idx

    for dk_p in dayplan:
        pills_d = legl.get(dk_p, [])
        if not pills_d:
            continue
        day_s_p = dayr.get(dk_p, {}).get("s", [])
        tl_p = timeline.get(dk_p, [])
        esegs_p = elev.get(dk_p, {}).get("segs", [])
        used_seg_pills: dict[int, list[tuple[int, float | None, str]]] = {}
        for pi_p, p_obj in enumerate(pills_d):
            si_hit, ref_hit = _resolve_elev_seg_for_pill(p_obj, day_s_p, tl_p, esegs_p)
            if not v.check(
                0 <= ref_hit < len(day_s_p) and 0 <= si_hit < len(esegs_p),
                f"D[Pill][{trip_id}]: {dk_p} legl[{pi_p}] ({p_obj.get('t')!r}) failed to resolve (ref={ref_hit}, seg={si_hit})",
            ):
                continue
            pm_p = _pill_mode_of(p_obj)
            pkm_p = _parse_pill_km(p_obj.get("t"))
            seg_hit = esegs_p[si_hit]
            v.check(
                _is_mode_compat(seg_hit.get("m"), pm_p),
                f"D[Pill][{trip_id}]: {dk_p} legl[{pi_p}] ({p_obj.get('t')!r}, mode={pm_p}) resolved to incompatible e[{si_hit}] ({seg_hit.get('n')!r}, m={seg_hit.get('m')!r})",
            )
            if pkm_p is not None:
                tol_p = max(2.0, 0.22 * pkm_p)
                v.check(
                    abs(float(seg_hit.get("km", 0.0)) - pkm_p) <= tol_p,
                    f"D[Pill][{trip_id}]: {dk_p} legl[{pi_p}] ({p_obj.get('t')!r}, {pkm_p} km) resolved to e[{si_hit}] ({seg_hit.get('n')!r}, {seg_hit.get('km')} km, tol {tol_p:.1f})",
                )
            used_seg_pills.setdefault(si_hit, []).append((pi_p, pkm_p, str(p_obj.get("t") or "")))
        for si_hit, p_items in used_seg_pills.items():
            kms_p = [x[1] for x in p_items if x[1] is not None]
            if len(kms_p) >= 2:
                rel_spread = (max(kms_p) - min(kms_p)) / max(max(kms_p), 1e-6)
                v.check(
                    rel_spread <= 0.25,
                    f"D[Pill][{trip_id}]: {dk_p} distinct-km legl pills collided on e[{si_hit}] ({esegs_p[si_hit].get('n')!r}): {p_items}",
                )

    if is_eurotour:
        for li_leg in (1, 6, 7):
            lk_leg = f"L{li_leg}"
            d0_leg = bases[li_leg]["days"][0]["d"]
            r_segs_leg = routes_arr[li_leg].get("s", [])
            tl_leg = [["s", idx_r] for idx_r in range(len(r_segs_leg))]
            esegs_leg = elev.get(lk_leg, {}).get("segs", [])
            for pi_p, p_obj in enumerate(legl.get(d0_leg, [])):
                si_hit, _ = _resolve_elev_seg_for_pill(p_obj, r_segs_leg, tl_leg, esegs_leg)
                pm_p = _pill_mode_of(p_obj)
                v.check(
                    0 <= si_hit < len(esegs_leg) and _is_mode_compat(esegs_leg[si_hit].get("m"), pm_p),
                    f"D[Pill][eurotour]: {lk_leg} ({d0_leg}) legl[{pi_p}] ({p_obj.get('t')!r}, mode={pm_p}) resolved to incompatible e[{si_hit}]",
                )
        # Regression guard: 27.01 Ortisei (August Luxury B&B) / Tubladel split (coordinate-based)
        tl27_chk = timeline.get("27.01", [])
        pts27_chk = decoded_polys.get("27.01_0", [])
        tubladel_ll = place_coords.get("Ristorante Tubladel (Ортизеи)")
        ok_tl27_shape = (
            len(tl27_chk) == 11
            and len(tl27_chk[9]) == 4
            and len(tl27_chk[10]) == 4
            and tl27_chk[9][0] == "s"
            and tl27_chk[9][1] == 0
            and tl27_chk[10][0] == "s"
            and tl27_chk[10][1] == 0
            and tl27_chk[9][3] == tl27_chk[10][2]
            and tl27_chk[10][3] == len(pts27_chk) - 1
        )
        if v.check(
            ok_tl27_shape,
            f"D[Click][eurotour]: timeline['27.01'] tail must split s[0] at Ortisei/Tubladel, got tail {tl27_chk[-2:]!r}",
        ):
            v_ort_chk = tl27_chk[9][3]
            d_ort_chk = hv(pts27_chk[v_ort_chk], bases[3]["ll"])
            v.check(
                d_ort_chk <= 15.0,
                f"D[Click][eurotour]: timeline['27.01'] split v={v_ort_chk} is {d_ort_chk:.1f} m from @3 August Luxury B&B (limit <= 15 m)",
            )
            if v.check(tubladel_ll is not None, "D[Click][eurotour]: Missing 'Ristorante Tubladel (Ортизеи)' in place_coords"):
                d_tub_chk = pt_to_poly_m(tubladel_ll, pts27_chk[v_ort_chk : tl27_chk[10][3] + 1])
                v.check(
                    d_tub_chk <= 15.0,
                    f"D[Click][eurotour]: timeline['27.01'][10] misses Ristorante Tubladel by {d_tub_chk:.1f} m (limit <= 15 m)",
                )
        rows27_chk = bases[3]["days"][0].get("r", [])
        v.check(
            len(rows27_chk) == 12
            and len(rows27_chk[-1]) == 4
            and "Tubladel" in str(rows27_chk[-1][1])
            and rows27_chk[-1][2] == 1
            and rows27_chk[-1][3] == [10, 10],
            f"D[Click][eurotour]: 27.01 last row (Tubladel) must have r[2]=1 and r[3]=[10, 10], got {rows27_chk[-1] if rows27_chk else None!r}",
        )

    if is_eurotour:
        # --- D7. 24.01 (shifted 23.01) Explicit Regression Guard ---
        # Grindelwald evening Bus 122 regression guard (23.01_4 shared on 23.01 & 24.01)
        gw_hotel_ll = bases[1]["ll"]
        for gw_dk in ("23.01", "24.01"):
            gw_bus_segs = [
                seg for seg in dayr.get(gw_dk, {}).get("s", [])
                if seg.get("ref") == "23.01_4" and seg.get("kind") == "bus"
            ]
            if v.check(bool(gw_bus_segs), f"D[Bus122]: dayr[{gw_dk!r}] missing Bus 122 segment ref='23.01_4' (kind='bus')"):
                gw_pts = decoded_polys.get("23.01_4", [])
                if gw_pts:
                    d_gw_end = hv(gw_pts[-1], gw_hotel_ll)
                    v.check(
                        d_gw_end <= 25.0,
                        f"D[Bus122]: 23.01_4 ends {d_gw_end:.1f} m from Boutique Hotel Panorama (limit <= 25 m)",
                    )
        xf23 = xfer.get("24.01", [])
        v.check(len(xf23) >= 5, f"D[24.01]: Expected >= 5 XFER hubs on 24.01, got {len(xf23)}")
        expected_23_hubs = [
            ("Grindelwald Terminal", ("grindelwald terminal",), (46.625, 8.018)),
            ("Männlichen", ("männlichen", "mannlichen"), (46.6131, 7.9409)),
            ("Wengen", ("венген", "wengen"), (46.6056, 7.9224)),
            ("Lauterbrunnen", ("лаутербруннен", "lauterbrunnen"), (46.597, 7.908)),
            ("Zweilütschinen", ("zweilütschinen", "zweilutschinen"), (46.633, 7.900)),
        ]
        for label, keywords, approx_ll in expected_23_hubs:
            found = any(
                any(kw in str(x.get("n", "")).lower() for kw in keywords)
                or hv(x["ll"], approx_ll) < 350.0
                for x in xf23
            )
            v.check(found, f"D[24.01]: Missing required XFER hub {label!r} in xfer['24.01']")

        lifts_23 = [(li, lf, pts) for li, lf, pts in decoded_lifts if lf.get("d") == "24.01"]
        first_lifts = [(li, lf, pts) for li, lf, pts in lifts_23 if "first" in str(lf.get("n", "")).lower()]
        mann_gondolas = [
            (li, lf, pts)
            for li, lf, pts in lifts_23
            if "männlichen" in str(lf.get("n", "")).lower()
            and "венген" not in str(lf.get("n", "")).lower()
            and "wengen" not in str(lf.get("n", "")).lower()
        ]
        mann_wengen = [
            (li, lf, pts)
            for li, lf, pts in lifts_23
            if "männlichen" in str(lf.get("n", "")).lower()
            and ("венген" in str(lf.get("n", "")).lower() or "wengen" in str(lf.get("n", "")).lower())
        ]

        if v.check(bool(first_lifts), "D[G5]: Missing Grindelwald–First gondola on 24.01"):
            _, lf0, pts0 = first_lifts[0]
            v.check(
                len(pts0) >= 5,
                f"D[G5]: Grindelwald–First must have multi-vertex OSM geometry (>= 5 pts), got {len(pts0)}",
            )
            v.check(
                isinstance(lf0.get("mids"), list) and len(lf0["mids"]) >= 2,
                f"D[G5]: Grindelwald–First must declare >= 2 intermediate stations in mids (Bort, Schreckfeld), got {lf0.get('mids')!r}",
            )

        if v.check(bool(mann_gondolas), "D[24.01]: Missing Männlichenbahn gondola on 24.01"):
            _, lf1, pts1 = mann_gondolas[0]
            v.check(
                lf1.get("ts") == 1 and lf1.get("te") == 1,
                f"D[24.01]: Männlichenbahn ({lf1.get('n')}) must have ts=1, te=1 (got ts={lf1.get('ts')}, te={lf1.get('te')})",
            )
            v.check(
                len(pts1) >= 5,
                f"D[G5]: Männlichenbahn must have multi-vertex OSM geometry (>= 5 pts), got {len(pts1)}",
            )
            v.check(
                isinstance(lf1.get("mids"), list) and len(lf1["mids"]) >= 1,
                f"D[G5]: Männlichenbahn must declare >= 1 intermediate station in mids (Holenstein), got {lf1.get('mids')!r}",
            )

        if v.check(bool(mann_wengen), "D[24.01]: Missing Männlichen–Wengen cableway on 24.01"):
            _, lf2, _ = mann_wengen[0]
            v.check(
                lf2.get("ts") == 1
                and lf2.get("te") == 1
                and isinstance(lf2.get("dn"), (int, float))
                and lf2["dn"] > 0,
                f"D[24.01]: Männlichen–Wengen ({lf2.get('n')}) must have ts=1, te=1, dn>0 "
                f"(got ts={lf2.get('ts')}, te={lf2.get('te')}, dn={lf2.get('dn')})",
            )

        s23 = [
            (si, seg, decoded_polys[seg["ref"]])
            for si, seg in enumerate(dayr.get("24.01", {}).get("s", []))
            if seg.get("ref") in decoded_polys
        ]
        wab_segs = [
            (si, seg, pts)
            for si, seg, pts in s23
            if hv(pts[0], OSM_WENGEN_BHF) <= 250.0 and hv(pts[-1], OSM_LAUTERBRUNNEN_BHF) <= 250.0
        ]
        v.check(
            bool(wab_segs) and wab_segs[0][1].get("ts") == 1 and wab_segs[0][1].get("te") == 1,
            f"D[24.01]: Missing WAB train (Wengen Bhf -> Lauterbrunnen Bhf) with ts=1, te=1 in dayr['24.01'].s",
        )
        outbound_term_segs = [
            (si, seg, pts)
            for si, seg, pts in s23
            if min(hv(pts[-1], OSM_GRINDELWALD_TERMINAL_GONDOLA), hv(pts[-1], OSM_GRINDELWALD_TERMINAL_BOB)) <= 200.0
            and pts[0][1] > 8.025
        ]
        v.check(
            bool(outbound_term_segs) and any(seg.get("te") == 1 for _, seg, _ in outbound_term_segs),
            "D[24.01]: Missing outbound segment ending at Grindelwald Terminal with te=1",
        )

        dp23_stops = dayplan.get("24.01", {}).get("s", [])
        v.check(
            "~Лаутербруннен и Штауббах" in dp23_stops and "Лаутербруннен и Штауббах" not in dp23_stops,
            "D[24.01]: DAYPLAN['24.01'].s must prefix 'Лаутербруннен и Штауббах' with '~'",
        )

        # Regression guard for 23.01 (shifted 22.01) Lörrach 175 -> 174 km consistency
        for x in xfer.get("23.01", []):
            v.check(
                "175 км" not in str(x.get("d", "")),
                f"D[23.01]: xfer['23.01'] ({x.get('n')}) still contains stale '175 км': {x.get('d')!r}",
            )

        # --- Guard 5: OSM Geometry & Anti-Coarsening Guard ---
        # 5a. 23.01 S6 Wiesentalbahn: must pass near Riehen (<= 250 m) & Lörrach-Stetten (<= 120 m), end at Lörrach Schwarzwaldstraße (<= 80 m), never S5 Weil am Rhein
        s22_s6 = [
            (si, seg, decoded_polys[seg["ref"]])
            for si, seg in enumerate(dayr.get("23.01", {}).get("s", []))
            if seg.get("ref") in decoded_polys
            and hv(decoded_polys[seg["ref"]][0], OSM_BASEL_SBB) <= 500.0
            and poly_length_m(decoded_polys[seg["ref"]]) < 40000.0
        ]
        if v.check(bool(s22_s6), "D[G5]: Missing 23.01 S6 segment starting at Basel SBB"):
            si_s6, seg_s6, pts_s6 = s22_s6[0]
            d_riehen = pt_to_poly_m(OSM_RIEHEN, pts_s6)
            d_stetten = pt_to_poly_m(OSM_LOERRACH_STETTEN, pts_s6)
            d_schw = hv(pts_s6[-1], OSM_LOERRACH_SCHWARZWALDSTR)
            d_weil = pt_to_poly_m(OSM_WEIL_AM_RHEIN, pts_s6)
            v.check(
                d_riehen <= 250.0,
                f"D[G5]: 23.01 S6 (s[{si_s6}]) misses Riehen by {d_riehen:.1f} m (limit <= 250 m)",
            )
            v.check(
                d_stetten <= 120.0,
                f"D[G5]: 23.01 S6 (s[{si_s6}]) misses Lörrach-Stetten by {d_stetten:.1f} m (limit <= 120 m)",
            )
            v.check(
                d_schw <= 80.0,
                f"D[G5]: 23.01 S6 (s[{si_s6}]) ends {d_schw:.1f} m from Lörrach Schwarzwaldstraße (limit <= 80 m)",
            )
            v.check(
                d_weil > 500.0,
                f"D[G5]: 23.01 S6 (s[{si_s6}]) routes through Weil am Rhein ({d_weil:.1f} m — wrong S5 Gartenbahn line!)",
            )

        # 5b. 6.02 M4 Budapest: must stay on real M4 corridor ending at Kálvin tér (<= 120 m), never continue to Deák
        s6_m4 = [
            (si, seg, decoded_polys[seg["ref"]])
            for si, seg in enumerate(dayr.get("6.02", {}).get("s", []))
            if seg.get("ref") in decoded_polys
            and hv(decoded_polys[seg["ref"]][0], OSM_KELENFOLD) <= 300.0
            and poly_length_m(decoded_polys[seg["ref"]]) < 25000.0
        ]
        if v.check(bool(s6_m4), "D[G5]: Missing 6.02 M4 metro segment starting at Budapest-Kelenföld"):
            si_m4, seg_m4, pts_m4 = s6_m4[0]
            d_kalvin = hv(pts_m4[-1], OSM_KALVIN_TER)
            d_deak = hv(pts_m4[-1], OSM_DEAK_TER)
            v.check(
                d_kalvin <= 120.0,
                f"D[G5]: 6.02 M4 (s[{si_m4}]) ends {d_kalvin:.1f} m from Kálvin tér (limit <= 120 m)",
            )
            v.check(
                d_deak > 400.0,
                f"D[G5]: 6.02 M4 (s[{si_m4}]) erroneously continues to Deák Ferenc tér ({d_deak:.1f} m)",
            )

        # 5c. 8.02 BUD Terminal 2 & AIR_OUT, 20.01 CDG Terminal 1 / CDGVAL / Roissypôle RER B & AIR_IN
        s8_segs = [
            decoded_polys[seg["ref"]]
            for seg in dayr.get("8.02", {}).get("s", [])
            if seg.get("ref") in decoded_polys
        ]
        if v.check(bool(s8_segs), "D[G5]: Missing 8.02 bus segment to BUD"):
            bud_end = s8_segs[-1][-1]
            d_bud_bus = min(hv(bud_end, OSM_BUD_100E), hv(bud_end, OSM_BUD_T2))
            v.check(
                d_bud_bus <= 120.0,
                f"D[G5]: 8.02 bus ends {d_bud_bus:.1f} m from BUD Terminal 2 / 100E stop (limit <= 120 m)",
            )
        d_air_out = hv(itin["AIR_OUT"], OSM_BUD_T2)
        v.check(
            d_air_out <= 150.0,
            f"D[G5]: AIR_OUT is {d_air_out:.1f} m from BUD Terminal 2 (limit <= 150 m)",
        )
        bud_stop_ll = place_coords.get("Аэропорт Будапешт (BUD)")
        if v.check(bud_stop_ll is not None, "D[G5]: Missing 'Аэропорт Будапешт (BUD)' in itinerary places"):
            d_bud_stop = hv(bud_stop_ll, OSM_BUD_T2)
            v.check(
                d_bud_stop <= 150.0,
                f"D[G5]: 'Аэропорт Будапешт (BUD)' pin is {d_bud_stop:.1f} m from BUD Terminal 2 (limit <= 150 m)",
            )

        d_air_in = hv(itin["AIR_IN"], OSM_CDG_T1)
        v.check(
            d_air_in <= 250.0,
            f"D[G5]: AIR_IN is {d_air_in:.1f} m from CDG Terminal 1 (limit <= 250 m)",
        )
        cdg_stop_ll = place_coords.get("Аэропорт Шарль-де-Голль (CDG)")
        if v.check(cdg_stop_ll is not None, "D[G5]: Missing 'Аэропорт Шарль-де-Голль (CDG)' in itinerary places"):
            d_cdg_stop = hv(cdg_stop_ll, OSM_CDG_T1)
            v.check(
                d_cdg_stop <= 250.0,
                f"D[G5]: 'Аэропорт Шарль-де-Голль (CDG)' pin is {d_cdg_stop:.1f} m from CDG Terminal 1 (limit <= 250 m)",
            )
        s20_by_ref = {
            seg["ref"]: decoded_polys[seg["ref"]]
            for seg in dayr.get("20.01", {}).get("s", [])
            if seg.get("ref") in decoded_polys
        }
        if v.check("20.01_cdgval" in s20_by_ref, "D[G5]: Missing 20.01_cdgval segment in dayr['20.01'].s"):
            cdgval_pts = s20_by_ref["20.01_cdgval"]
            d_cdgval_start = hv(cdgval_pts[0], OSM_CDG_T1)
            d_cdgval_end = hv(cdgval_pts[-1], OSM_CDG_T1_RER)
            v.check(
                d_cdgval_start <= 100.0,
                f"D[G5]: 20.01_cdgval starts {d_cdgval_start:.1f} m from CDG Terminal 1 (limit <= 100 m)",
            )
            v.check(
                d_cdgval_end <= 100.0,
                f"D[G5]: 20.01_cdgval ends {d_cdgval_end:.1f} m from Aéroport CDG 1 / Roissypôle RER B (limit <= 100 m)",
            )
        if v.check("20.01_0" in s20_by_ref, "D[G5]: Missing 20.01_0 RER B segment in dayr['20.01'].s"):
            rer_pts = s20_by_ref["20.01_0"]
            d_rer_start = hv(rer_pts[0], OSM_CDG_T1_RER)
            v.check(
                d_rer_start <= 100.0,
                f"D[G5]: 20.01_0 RER B starts {d_rer_start:.1f} m from Aéroport CDG 1 / Roissypôle (limit <= 100 m, must not start at T2)",
            )

    # 5d. Anti-coarsening: transit rail/metro/bus max consecutive vertex hop must be reasonable
    for d, dp in dayplan.items():
        mode = dp.get("mode")
        for si, seg in enumerate(dayr.get(d, {}).get("s", [])):
            ref = seg.get("ref")
            if ref not in decoded_polys:
                continue
            skind = seg.get("kind")
            is_transit = skind in ("rail", "metro", "bus") or (mode in ("trn", "bus") and skind != "car")
            if not is_transit:
                continue
            pts = decoded_polys[ref]
            seg_len = poly_length_m(pts)
            max_hop = max_vertex_hop_m(pts)
            hop_limit = 6000.0 if seg_len >= 50000.0 else 2500.0
            v.check(
                max_hop <= hop_limit,
                f"D[G5][{trip_id}]: Transit segment dayr[{d}].s[{si}] ({ref}, {seg_len / 1000:.1f} km) has coarse vertex hop {max_hop:.0f} m (limit <= {hop_limit:.0f} m)",
            )

    # 5e. Istanbul real-OSM anti-coarsening, airport anchor, anti-spur & zero-teleportation stop proximity guard
    if is_istanbul:
        d_ist_in = hv(itin["AIR_IN"], OSM_IST_TERMINAL)
        v.check(
            d_ist_in <= 250.0,
            f"D[G5][istanbul]: AIR_IN is {d_ist_in:.1f} m from IST Terminal (limit <= 250 m)",
        )
        d_ist_out = hv(itin["AIR_OUT"], OSM_IST_TERMINAL)
        v.check(
            d_ist_out <= 250.0,
            f"D[G5][istanbul]: AIR_OUT is {d_ist_out:.1f} m from IST Terminal (limit <= 250 m)",
        )
        ist_stop_ll = place_coords.get("Аэропорт Стамбул (IST)")
        if v.check(ist_stop_ll is not None, "D[G5][istanbul]: Missing 'Аэропорт Стамбул (IST)' in itinerary places"):
            d_ist_stop = hv(ist_stop_ll, OSM_IST_TERMINAL)
            v.check(
                d_ist_stop <= 250.0,
                f"D[G5][istanbul]: 'Аэропорт Стамбул (IST)' pin is {d_ist_stop:.1f} m from IST Terminal (limit <= 250 m)",
            )

        for hwy_ref in ("16.01_0", "20.01_0"):
            hpts = decoded_polys.get(hwy_ref, [])
            v.check(
                len(hpts) >= 80,
                f"D[G5][istanbul]: Highway polyline {hwy_ref!r} must have dense OSRM geometry (>= 80 pts), got {len(hpts)}",
            )
            hwy_spurs = find_sharp_reversals(hpts, cos_thresh=0.85, min_leg_m=40.0)
            v.check(
                not hwy_spurs,
                f"D[G5][istanbul]: Highway polyline {hwy_ref!r} has {len(hwy_spurs)} sharp 180° U-turn spur(s) "
                f"(cos > 0.85, legs > 40 m): "
                f"{[(idx, round(c, 3), round(l1, 1), round(l2, 1), pt) for idx, c, l1, l2, pt in hwy_spurs[:3]]}",
            )

        buyukada_main_walks = [
            (wi, wk, wpts)
            for wi, wk, wpts in decoded_walks
            if wk.get("d") == "17.01" and isinstance(wk.get("km"), (int, float)) and wk["km"] > 5.0
        ]
        if v.check(
            bool(buyukada_main_walks),
            "D[G5][istanbul]: Missing 17.01 Büyükada main walk (km > 5)",
        ):
            for wi, wk, wpts in buyukada_main_walks:
                bad_spurs = [
                    hit
                    for hit in find_sharp_reversals(wpts, cos_thresh=0.85, min_leg_m=10.0)
                    if hv(hit[4], OSM_AYA_YORGI_SUMMIT) > 150.0
                ]
                v.check(
                    not bad_spurs,
                    f"D[G5][istanbul]: Büyükada 17.01 walk[{wi}] (km={wk.get('km')}) has {len(bad_spurs)} dead-end spur(s) "
                    f"outside Aya Yorgi summit (> 150 m): "
                    f"{[(idx, round(c, 3), round(l1, 1), round(l2, 1), pt) for idx, c, l1, l2, pt in bad_spurs[:3]]}",
                )

        for wi, wk, wpts in decoded_walks:
            w_hop = max_vertex_hop_m(wpts)
            v.check(
                w_hop <= 500.0,
                f"D[G5][istanbul]: walk[{wi}] (day {wk.get('d')}) has coarse hop {w_hop:.0f} m (limit <= 500 m)",
            )
        for d, dp in dayplan.items():
            day_polys = [
                decoded_polys[sg["ref"]]
                for sg in dayr.get(d, {}).get("s", [])
                if sg.get("ref") in decoded_polys
            ]
            day_polys.extend(wpts for _, wk, wpts in decoded_walks if wk.get("d") == d)
            day_polys.extend(lpts for _, lf, lpts in decoded_lifts if lf.get("d") == d)
            for raw_stop in dp.get("s", []):
                if raw_stop.startswith("@"):
                    bi_idx = int(raw_stop[1:])
                    sll = bases[bi_idx]["ll"]
                    sname = f"@{bi_idx}"
                else:
                    sname = raw_stop[1:] if raw_stop.startswith("~") else raw_stop
                    sll = place_coords.get(sname)
                if sll is None or not day_polys:
                    continue
                d_stop = min(pt_to_poly_m(sll, poly) for poly in day_polys)
                v.check(
                    d_stop <= 60.0,
                    f"D[G5][istanbul]: Stop {sname!r} on {d} is {d_stop:.1f} m off routed geometry (limit <= 60 m)",
                )

    # --- Guard 5b: Viewpoint Route Proximity Guard (all trips, every viewpoint <= 1.0 km from its day's route/stops) ---
    if isinstance(vps, dict):
        for d, vp_items in vps.items():
            d_polys = [
                decoded_polys[sg["ref"]]
                for sg in dayr.get(d, {}).get("s", [])
                if sg.get("ref") in decoded_polys
            ]
            d_polys.extend(wpts for _, wk, wpts in decoded_walks if wk.get("d") == d)
            d_polys.extend(lpts for _, lf, lpts in decoded_lifts if lf.get("d") == d)
            d_stops = []
            for raw_stop in dayplan.get(d, {}).get("s", []):
                if raw_stop.startswith("@"):
                    bi_idx = int(raw_stop[1:])
                    if 0 <= bi_idx < len(bases):
                        d_stops.append(bases[bi_idx]["ll"])
                else:
                    sname = raw_stop[1:] if raw_stop.startswith("~") else raw_stop
                    if sname in place_coords:
                        d_stops.append(place_coords[sname])
            for vp_item in vp_items:
                vll = vp_item.get("ll")
                if not vll or (not d_polys and not d_stops):
                    continue
                d_poly = min((pt_to_poly_m(vll, poly) for poly in d_polys), default=999999.0)
                d_stop = min((hv(vll, sp) for sp in d_stops), default=999999.0)
                d_vp = min(d_poly, d_stop)
                v.check(
                    d_vp <= 1000.0,
                    f"D[VP][{trip_id}]: Viewpoint {vp_item.get('id')} ({vp_item.get('n')}) on {d} is {d_vp:.0f} m off routed geometry/stops (limit <= 1000 m)",
                )

    # --- Guard 6: Zero Drone & Zero Currency Notes Guard (<trip dataDir>/*.json) ---
    for fname in TRIP_DATA_FILES:
        raw_txt = (data_dir / fname).read_text(encoding="utf-8")
        drn_hits = DRONE_RE.findall(raw_txt)
        v.check(
            not drn_hits,
            f"D[G6][{trip_id}]: {rel_dir}/{fname} contains forbidden drone mention(s): {drn_hits[:5]}",
        )
        if is_istanbul:
            rel_hits = ISTANBUL_RELIC_RE.findall(raw_txt)
            v.check(
                not rel_hits,
                f"D[G6][{trip_id}]: {rel_dir}/{fname} contains forbidden legacy disclaimer(s): {rel_hits[:5]}",
            )
    for fname in ("guide.json", "viewpoints.json", "itinerary.json", "places-extra.json"):
        raw_txt = (data_dir / fname).read_text(encoding="utf-8")
        cur_hits = CURRENCY_NOTE_RE.findall(raw_txt)
        v.check(
            not cur_hits,
            f"D[G6][{trip_id}]: {rel_dir}/{fname} contains forbidden currency-note mention(s): {cur_hits[:5]}",
        )


# ---------------------------------------------------------------------------
# Section E: Performance & Smooth-Zoom Regression Guards (see AGENTS.md)
# ---------------------------------------------------------------------------


def strip_css_comments(src: str) -> str:
    return re.sub(r"/\*.*?\*/", "", src, flags=re.DOTALL)


def extract_braced_block(src: str, open_idx: int) -> str | None:
    """Return inner contents of balanced {...} starting at src[open_idx] == '{'."""
    if open_idx < 0 or open_idx >= len(src) or src[open_idx] != "{":
        return None
    depth = 0
    in_str: str | None = None
    i = open_idx
    n = len(src)
    while i < n:
        c = src[i]
        if in_str:
            if c == "\\" and i + 1 < n:
                i += 2
                continue
            if c == in_str:
                in_str = None
        else:
            if c in ("'", '"', "`"):
                in_str = c
            elif c == "{":
                depth += 1
            elif c == "}":
                depth -= 1
                if depth == 0:
                    return src[open_idx + 1 : i]
        i += 1
    return None


def iter_css_rule_blocks(css_clean: str) -> list[tuple[str, str]]:
    """Return list of (selector, declarations_body) pairs, recursing into @media/@supports/@container."""
    rules: list[tuple[str, str]] = []
    i = 0
    n = len(css_clean)
    while i < n:
        while i < n and css_clean[i].isspace():
            i += 1
        if i >= n:
            break
        start = i
        while i < n and css_clean[i] not in "{;":
            i += 1
        if i >= n:
            break
        if css_clean[i] == ";":
            i += 1
            continue
        header = css_clean[start:i].strip()
        body = extract_braced_block(css_clean, i)
        if body is None:
            break
        i += len(body) + 2
        low_hdr = header.lower()
        if low_hdr.startswith(("@media", "@supports", "@container", "@layer")):
            rules.extend(iter_css_rule_blocks(body))
        elif not low_hdr.startswith("@"):
            rules.append((header, body))
    return rules


def has_active_backdrop_filter(body: str) -> bool:
    for m in re.finditer(r"(?:^|[;\s])(?:-webkit-)?backdrop-filter\s*:\s*([^;]+)", body, re.I):
        val = m.group(1).strip().lower()
        if val and not val.startswith("none"):
            return True
    return False


def validate_section_e(v: Validator) -> None:
    # 1. js/map.js smooth-zoom, tileLayer, Tooltip patch, map-moving & GPU #pop guards
    map_path = ROOT / "js" / "map.js"
    if v.check(map_path.is_file(), "E: Missing js/map.js"):
        map_clean = strip_js_comments(map_path.read_text(encoding="utf-8"))

        v.check(
            not re.search(r"\b(?:flyTo|flyToBounds)\s*\(", map_clean),
            "E[Perf]: js/map.js must not call flyTo()/flyToBounds() (use GPU-composited setView/fitBounds; see AGENTS.md)",
        )

        zm = re.search(r"\bzoomAnimationThreshold\s*:\s*(\d+)", map_clean)
        v.check(
            bool(zm and int(zm.group(1)) >= 12),
            f"E[Perf]: js/map.js L.map must set zoomAnimationThreshold >= 12, got {zm.group(1) if zm else None!r} (see AGENTS.md)",
        )

        tl_m = re.search(r"\bL\.tileLayer\s*\(", map_clean)
        tl_win = map_clean[tl_m.start() : tl_m.start() + 600] if tl_m else ""
        v.check(
            bool(re.search(r"\bupdateWhenIdle\s*:\s*true\b", tl_win))
            and bool(re.search(r"\bupdateWhenZooming\s*:\s*false\b", tl_win)),
            "E[Perf]: js/map.js L.tileLayer must set updateWhenIdle: true and updateWhenZooming: false (see AGENTS.md)",
        )

        v.check(
            bool(re.search(r"\bfunction\s+patchLeaflet\b", map_clean))
            and len(re.findall(r"\bpatchLeaflet\s*\(", map_clean)) >= 2,
            "E[Perf]: js/map.js must define and invoke patchLeaflet() to cache Tooltip dimensions (see AGENTS.md)",
        )
        v.check(
            bool(re.search(r"\bfunction\s+stopMapAnim\b", map_clean))
            and len(re.findall(r"\bstopMapAnim\s*\(", map_clean)) >= 2,
            "E[Perf]: js/map.js must define and invoke stopMapAnim() before setView/fitBounds (see AGENTS.md)",
        )

        has_map_moving = (
            bool(re.search(r"""classList\.add\(\s*['"]map-moving['"]\s*\)""", map_clean))
            and bool(re.search(r"""classList\.remove\(\s*['"]map-moving['"]\s*\)""", map_clean))
        )
        v.check(
            has_map_moving,
            "E[Perf]: js/map.js must toggle body 'map-moving' class on zoom/move start & end (see AGENTS.md)",
        )

        v.check(
            not re.search(r"\bvoid\s+pop\.offsetWidth\b", map_clean),
            "E[Perf]: js/map.js must not trigger forced reflow via 'void pop.offsetWidth' (see AGENTS.md)",
        )
        v.check(
            bool(re.search(r"translate3d\s*\(", map_clean)),
            "E[Perf]: js/map.js must position desktop #pop using GPU transform translate3d(...) (see AGENTS.md)",
        )

        pp_m = re.search(r"\bexport\s+function\s+placePop\s*\([^)]*\)\s*\{", map_clean)
        pp_body = extract_braced_block(map_clean, pp_m.end() - 1) if pp_m else None
        v.check(
            pp_body is not None and not re.search(r"\bpop\.style\.(?:left|top)\s*=", pp_body),
            "E[Perf]: js/map.js placePop() must not mutate pop.style.left/top (use translate3d; see AGENTS.md)",
        )
        v.check(
            not re.search(r"\bL\.svg\s*\(", map_clean),
            "E[Perf]: js/map.js must not instantiate L.svg() routes (use S.rdStatic L.Canvas; see AGENTS.md)",
        )
        v.check(
            bool(re.search(r"\bexport\s+function\s+highlightTimelineRange\b", map_clean)),
            "E[Perf]: js/map.js must export highlightTimelineRange() on S.rdStatic Canvas",
        )
        v.check(
            "_segMeta" in map_clean and "_segForceShow" in map_clean,
            "E[Perf]: js/map.js must attach _segMeta and _segForceShow on route pills for zoom-proportional culling",
        )
        v.check(
            "opts.legTi" in map_clean and "Number(seg.km)" in map_clean and "seg.d" not in map_clean,
            "E[Click]: js/map.js must consume explicit opts.legTi and use seg.km (never stale seg.d) in matchScheduleLegTi()",
        )

    # 1b. js/route-anim.js & js/elev-chart.js Canvas animation & elevation guards
    ra_path = ROOT / "js" / "route-anim.js"
    if v.check(ra_path.is_file(), "E: Missing js/route-anim.js"):
        ra_clean = strip_js_comments(ra_path.read_text(encoding="utf-8"))
        for sym in ("animateRoutePlan", "cancelRouteAnim", "finishRouteAnim", "onRouteAnimProgress", "getRouteAnimState"):
            v.check(
                bool(re.search(rf"\bexport\s+function\s+{sym}\b", ra_clean)),
                f"E[Perf]: js/route-anim.js must export {sym}()",
            )
        v.check(
            "overlayPane" in ra_clean and "requestAnimationFrame" in ra_clean,
            "E[Perf]: js/route-anim.js must animate on an ephemeral Canvas in overlayPane via requestAnimationFrame",
        )

    ec_path = ROOT / "js" / "elev-chart.js"
    if v.check(ec_path.is_file(), "E: Missing js/elev-chart.js"):
        ec_clean = strip_js_comments(ec_path.read_text(encoding="utf-8"))
        for sym in ("elevMarkup", "mountElevCharts", "cleanupElevCharts", "syncElevActiveView"):
            v.check(
                bool(re.search(rf"\bexport\s+function\s+{sym}\b", ec_clean)),
                f"E[Perf]: js/elev-chart.js must export {sym}()",
            )
        st_m = re.search(r"\bsetTip\s*\([^)]*\)\s*\{", ec_clean)
        st_body = extract_braced_block(ec_clean, st_m.end() - 1) if st_m else None
        v.check(
            st_body is not None and not re.search(r"\boffset(?:Width|Height)\b", st_body),
            "E[Perf]: js/elev-chart.js setTip() must not trigger per-frame forced layout reflow via offsetWidth/offsetHeight",
        )

    # 2. js/declutter.js GPU translate, zoom-proportional pill culling & cancellation guards
    dc_path = ROOT / "js" / "declutter.js"
    if v.check(dc_path.is_file(), "E: Missing js/declutter.js"):
        dc_clean = strip_js_comments(dc_path.read_text(encoding="utf-8"))
        v.check(
            bool(re.search(r"\.style\.translate\b", dc_clean)),
            "E[Perf]: js/declutter.js must shift pills via GPU .style.translate (see AGENTS.md)",
        )
        v.check(
            not re.search(r"\.style\.margin(?:Left|Top)\b", dc_clean),
            "E[Perf]: js/declutter.js must not write .style.marginLeft/.style.marginTop for pill shifts (see AGENTS.md)",
        )
        v.check(
            bool(re.search(r"\bexport\s+function\s+cancelDeclutter\b", dc_clean)),
            "E[Perf]: js/declutter.js must export cancelDeclutter() (see AGENTS.md)",
        )
        v.check(
            "passesZoomSpan" in dc_clean and "_segMeta" in dc_clean and "_segForceShow" in dc_clean,
            "E[Perf]: js/declutter.js must implement zoom-proportional route pill culling (_segMeta / _segForceShow / passesZoomSpan)",
        )

    # 3. css/layout.css & css/tokens.css backdrop-filter guards
    layout_path = ROOT / "css" / "layout.css"
    if v.check(layout_path.is_file(), "E: Missing css/layout.css"):
        layout_clean = strip_css_comments(layout_path.read_text(encoding="utf-8"))
        layout_rules = iter_css_rule_blocks(layout_clean)

        cards_clip_rules = [
            sel
            for sel, body in layout_rules
            if re.search(r"(?:^|[\s,+>~])#cards\b", sel)
            and re.search(r"(?:^|[;\s])clip-path\s*:\s*(?!none\b)", body, re.I)
        ]
        v.check(
            not cards_clip_rules,
            f"E[Perf]: css/layout.css must not apply clip-path to #cards (creates Backdrop Root blocking .card2 blur; found in {cards_clip_rules}; see AGENTS.md)",
        )

        peek_blur_rules = [
            sel
            for sel, body in layout_rules
            if re.search(r"(?:^|[\s,+>~])\.trip-peek(?:-[lr])?\b", sel) and has_active_backdrop_filter(body)
        ]
        v.check(
            not peek_blur_rules,
            f"E[Perf]: css/layout.css must not apply live backdrop-filter to .trip-peek* tabs (found in {peek_blur_rules}; see AGENTS.md)",
        )

        moving_blur_blink_rules = [
            sel
            for sel, body in layout_rules
            if "body.map-moving" in sel
            and (
                re.search(r"(?:^|[;\s])(?:-webkit-)?backdrop-filter\s*:\s*none\b", body, re.I)
                or "--lg-moving" in body
            )
        ]
        v.check(
            not moving_blur_blink_rules,
            f"E[Perf]: css/layout.css must not disable backdrop-filter or swap to --lg-moving under body.map-moving (causes window opacity blink; found in {moving_blur_blink_rules}; see AGENTS.md)",
        )

        v.check(
            ":has(" not in layout_clean,
            "E[Perf]: css/layout.css must not use :has() selectors (use explicit class toggles; see AGENTS.md)",
        )

        top_wc_rules = [
            sel
            for sel, body in layout_rules
            if re.search(r"(?:^|[\s,+>~])#top(?:\b|\[)", sel)
            and re.search(r"(?:^|[;\s])will-change\s*:", body, re.I)
        ]
        v.check(
            not top_wc_rules,
            f"E[Perf]: css/layout.css must not apply permanent will-change to #top (found in {top_wc_rules}; toggle dynamically only during drag)",
        )

    tokens_path = ROOT / "css" / "tokens.css"
    if v.check(tokens_path.is_file(), "E: Missing css/tokens.css"):
        tokens_clean = strip_css_comments(tokens_path.read_text(encoding="utf-8"))
        blur_decls = re.findall(r"--lg-blur\s*:\s*([^;]+);", tokens_clean)
        v.check(
            bool(blur_decls) and all("saturate(" not in d.lower() for d in blur_decls),
            f"E[Perf]: css/tokens.css --lg-blur must not include saturate() (got {blur_decls!r}; see AGENTS.md)",
        )

    # 4. css/components.css @keyframes lgpop & .elv blur guard
    comp_path = ROOT / "css" / "components.css"
    if v.check(comp_path.is_file(), "E: Missing css/components.css"):
        comp_clean = strip_css_comments(comp_path.read_text(encoding="utf-8"))
        comp_rules = iter_css_rule_blocks(comp_clean)
        comp_elv_blur = [
            sel
            for sel, body in comp_rules
            if re.search(r"(?:^|[\s,+>~])\.elv(?:-[\w-]+)?\b", sel) and has_active_backdrop_filter(body)
        ]
        v.check(
            not comp_elv_blur,
            f"E[Perf]: css/components.css must not apply live backdrop-filter to .elv* (found in {comp_elv_blur}; see AGENTS.md)",
        )

        comp_elv_trans_all = [
            sel
            for sel, body in comp_rules
            if re.search(r"(?:^|[\s,+>~])\.elv(?:-[\w-]+)?\b", sel)
            and re.search(r"(?:^|[;\s])transition\s*:[^;]*\ball\b", body, re.I)
        ]
        v.check(
            not comp_elv_trans_all,
            f"E[Perf]: css/components.css must not use 'transition: all' on .elv* elements (found in {comp_elv_trans_all}; see AGENTS.md)",
        )

        comp_peek_blur = [
            sel
            for sel, body in comp_rules
            if re.search(r"(?:^|[\s,+>~])\.trip-peek(?:-[lr])?\b", sel) and has_active_backdrop_filter(body)
        ]
        v.check(
            not comp_peek_blur,
            f"E[Perf]: css/components.css must not apply live backdrop-filter to .trip-peek* (found in {comp_peek_blur}; see AGENTS.md)",
        )

        comp_moving_blur_blink = [
            sel
            for sel, body in comp_rules
            if "body.map-moving" in sel
            and (
                re.search(r"(?:^|[;\s])(?:-webkit-)?backdrop-filter\s*:\s*none\b", body, re.I)
                or "--lg-moving" in body
            )
        ]
        v.check(
            not comp_moving_blur_blink,
            f"E[Perf]: css/components.css must not disable backdrop-filter or swap to --lg-moving under body.map-moving (causes window opacity blink; found in {comp_moving_blur_blink}; see AGENTS.md)",
        )

        v.check(
            ":has(" not in comp_clean,
            "E[Perf]: css/components.css must not use :has() selectors (use explicit class toggles; see AGENTS.md)",
        )

        kf_m = re.search(r"@keyframes\s+lgpop\s*\{", comp_clean)
        kf_body = extract_braced_block(comp_clean, kf_m.end() - 1) if kf_m else None
        v.check(
            kf_body is not None
            and not re.search(r"(?<![\w-])transform\s*:", kf_body, re.I)
            and bool(re.search(r"(?<![\w-])scale\s*:", kf_body, re.I))
            and bool(re.search(r"(?<![\w-])opacity\s*:", kf_body, re.I)),
            "E[Perf]: css/components.css @keyframes lgpop must animate independent scale/opacity (never transform; see AGENTS.md)",
        )

    # 5. css/map.css zoom transition, reduced-motion override, text-stroke halo & .sm.sel
    map_css_path = ROOT / "css" / "map.css"
    if v.check(map_css_path.is_file(), "E: Missing css/map.css"):
        map_css_clean = strip_css_comments(map_css_path.read_text(encoding="utf-8"))
        map_css_rules = iter_css_rule_blocks(map_css_clean)

        has_zoom_trans = any(
            ".leaflet-zoom-anim" in sel
            and ".leaflet-zoom-animated" in sel
            and re.search(r"\btransition\s*:[^;]*\btransform\b", body, re.I)
            for sel, body in map_css_rules
        )
        v.check(
            has_zoom_trans,
            "E[Perf]: css/map.css must define .leaflet-zoom-anim .leaflet-zoom-animated transform transition (see AGENTS.md)",
        )

        rm_blocks = [
            extract_braced_block(map_css_clean, m.end() - 1) or ""
            for m in re.finditer(r"@media\s*\([^)]*prefers-reduced-motion\s*:\s*reduce[^)]*\)\s*\{", map_css_clean, re.I)
        ]
        has_rm_zoom = any(
            ".leaflet-zoom-anim" in blk
            and ".leaflet-zoom-animated" in blk
            and bool(re.search(r"transition(?:-duration)?\s*:\s*(?:0m?s|none)\b", blk, re.I))
            for blk in rm_blocks
        )
        v.check(
            has_rm_zoom,
            "E[Perf]: css/map.css must override .leaflet-zoom-anim .leaflet-zoom-animated under prefers-reduced-motion: reduce (see AGENTS.md)",
        )

        lb_bodies = [
            body
            for sel, body in map_css_rules
            if re.fullmatch(r"\.leaflet-tooltip\.lb", sel.strip())
        ]
        has_lb_stroke = any(
            re.search(r"-webkit-text-stroke\s*:", body, re.I)
            and re.search(r"paint-order\s*:\s*stroke\s+fill\b", body, re.I)
            for body in lb_bodies
        )
        v.check(
            has_lb_stroke,
            "E[Perf]: css/map.css .leaflet-tooltip.lb must use -webkit-text-stroke + paint-order: stroke fill (see AGENTS.md)",
        )

        v.check(
            bool(re.search(r"\.sm\.sel\b", map_css_clean)),
            "E[Perf]: css/map.css must define .sm.sel selection highlight rule (see AGENTS.md)",
        )

    # 6. js/ui-cards.js, js/state.js & js/main.js hot-path & interaction guards
    cards_path = ROOT / "js" / "ui-cards.js"
    if v.check(cards_path.is_file(), "E: Missing js/ui-cards.js"):
        cards_clean = strip_js_comments(cards_path.read_text(encoding="utf-8"))
        # Locate desktop card click guard excluding action buttons from triggering focus()
        excl_matches = re.findall(r"""!\s*e\.target\.closest\(\s*['"]([^'"]+)['"]\s*\)""", cards_clean)
        has_card_excl = any(
            all(tok in sel for tok in ("[data-day]", "[data-sh]", "[data-guide]"))
            for sel in excl_matches
        )
        v.check(
            has_card_excl,
            "E[Perf]: js/ui-cards.js desktop card click guard must exclude [data-day], [data-sh], and [data-guide] (see AGENTS.md)",
        )

        boc_m = re.search(r"\bexport\s+function\s+buildOverviewCards\s*\([^)]*\)\s*\{", cards_clean)
        boc_body = extract_braced_block(cards_clean, boc_m.end() - 1) if boc_m else None
        v.check(
            boc_body is not None and "animateCards(" not in boc_body,
            "E[Perf]: js/ui-cards.js buildOverviewCards() must not call animateCards() stagger (collides with map/trip animations; see AGENTS.md)",
        )

    state_path = ROOT / "js" / "state.js"
    if v.check(state_path.is_file(), "E: Missing js/state.js"):
        state_clean = strip_js_comments(state_path.read_text(encoding="utf-8"))
        ae_m = re.search(r"\bexport\s+function\s+animateEl\s*\([^)]*\)\s*\{", state_clean)
        ae_body = extract_braced_block(state_clean, ae_m.end() - 1) if ae_m else None
        v.check(
            ae_body is not None and not re.search(r"\boffsetWidth\b", ae_body),
            "E[Perf]: js/state.js animateEl() must not trigger forced reflow via offsetWidth (see AGENTS.md)",
        )

    main_path = ROOT / "js" / "main.js"
    if v.check(main_path.is_file(), "E: Missing js/main.js"):
        main_clean = strip_js_comments(main_path.read_text(encoding="utf-8"))
        ovc_m = re.search(r"\bconst\s+onViewportChange\s*=\s*\(\s*\)\s*=>\s*\{", main_clean)
        ovc_body = extract_braced_block(main_clean, ovc_m.end() - 1) if ovc_m else None
        v.check(
            ovc_body is not None and bool(re.search(r"\belse\s+if\s*\(\s*crossed\s*\)", ovc_body)),
            "E[Perf]: js/main.js onViewportChange() must only re-focus map when crossing the 760px breakpoint (see AGENTS.md)",
        )

    # 7. v25 Material 3, in-place reveal, schedule sync, EuroTour dropdown, M3 overview/base & MENU/SITE guards
    sw_path = ROOT / "sw.js"
    if sw_path.is_file():
        sw_txt = sw_path.read_text(encoding="utf-8")
        sw_v_m = re.search(r"""const\s+V\s*=\s*['"]eurotour-shell-v(\d+)['"]""", sw_txt)
        v.check(
            bool(sw_v_m and int(sw_v_m.group(1)) >= 28),
            f"E[v28]: sw.js cache version must be eurotour-shell-v28+ (got {sw_v_m.group(0) if sw_v_m else None!r})",
        )
        v.check(
            "self.skipWaiting()" in sw_txt and "self.clients.claim()" in sw_txt,
            "E[v25]: sw.js must call self.skipWaiting() and self.clients.claim() for immediate update activation",
        )

    idx_path = ROOT / "index.html"
    if idx_path.is_file():
        idx_txt = idx_path.read_text(encoding="utf-8")
        v.check(
            '<span class="ht">' in idx_txt and "trip-chv" not in idx_txt,
            "E[v39]: index.html must use plain <span class=\"ht\"> header without trip chevron",
        )
        for dead_id in ("tripPrev", "tripNext", "tripDots", "tripBtn", "tripMenu", "tripPeekL", "tripPeekR"):
            v.check(
                dead_id not in idx_txt,
                f"E[v39]: index.html must not contain removed #{dead_id}",
            )
        v.check(
            "EuroTour" in idx_txt,
            "E[v25]: index.html must use 'EuroTour' display branding",
        )

    ra_path = ROOT / "js" / "route-anim.js"
    if ra_path.is_file():
        ra_clean = strip_js_comments(ra_path.read_text(encoding="utf-8"))
        for sym in ("drawModeBadge", "renderRouteScrub", "clearRouteScrubCanvas"):
            v.check(
                bool(re.search(rf"\bexport\s+function\s+{sym}\b", ra_clean)),
                f"E[v25]: js/route-anim.js must export {sym}()",
            )
        v.check(
            "drawSilkPulse" in ra_clean
            and "drawWaveUnderglow" in ra_clean
            and "drawWaveStaticSheen" in ra_clean
            and not re.search(r"\bdrawWave(?:Chevron|StaticChevrons)\b", ra_clean),
            "E[Silk]: js/route-anim.js must render Silk Pulse (drawSilkPulse/drawWaveUnderglow/drawWaveStaticSheen) with ZERO chevrons",
        )

    map_path = ROOT / "js" / "map.js"
    if map_path.is_file():
        map_raw = map_path.read_text(encoding="utf-8")
        map_clean = strip_js_comments(map_raw)
        for sym in (
            "setRouteScrub",
            "clearRouteScrub",
            "focusTimelineRange",
            "restoreViewBounds",
            "highlightScheduleTargets",
            "clearScheduleHighlight",
        ):
            v.check(
                bool(re.search(rf"\bexport\s+function\s+{sym}\b", map_clean)),
                f"E[v25]: js/map.js must export {sym}()",
            )
        v.check(
            "eurotour:elev-zoom" in map_clean,
            "E[v25]: js/map.js must dispatch 'eurotour:elev-zoom' on route pill click",
        )
        v.check(
            "function parkDirHref" in map_clean and "travelmode=driving" in map_clean,
            "E[v25]: js/map.js must build Google Maps driving directions via parkDirHref()",
        )
        v.check(
            "function stripPopFreeBadge" in map_clean,
            "E[v25]: js/map.js must omit 'Бесплатно' badges in #pop via stripPopFreeBadge()",
        )
        v.check(
            "function setupProgressiveReveal" in map_clean and "mk-wait" in map_clean and "mk-pop" in map_clean,
            "E[v25]: js/map.js must implement progressive marker reveal with .mk-wait / .mk-pop",
        )
        v.check(
            all(tok in map_clean for tok in ("pop-in", "pop-rows", "pop-acts", "pop-btn-p")),
            "E[v25]: js/map.js #pop builders must emit the redesigned .pop-in / .pop-rows / .pop-acts DOM",
        )
        v.check(
            bool(re.search(r"pop-pill[^`\n]*is-bk-btn", map_clean))
            and not re.search(r"['\"]\s*на\s+двоих\s*['\"]", map_clean, re.I),
            "E[Dock]: js/map.js must keep #pop clickable pop-pill.is-bk-btn and must never synthesize ' на двоих' in prices",
        )
        v.check(
            len(re.findall(r"Render clickable route pills for active Leg view", map_raw)) <= 1,
            "E[v25]: js/map.js must not duplicate the active Leg route pill block outside Leg render()",
        )
        # Fallback matcher & pill resolution guards (v78)
        dsm_m = re.search(r"\bfunction\s+detectScheduleMode\s*\([^)]*\)\s*\{", map_clean)
        dsm_body = extract_braced_block(map_clean, dsm_m.end() - 1) if dsm_m else None
        if v.check(dsm_body is not None, "E[Click]: js/map.js missing detectScheduleMode()"):
            v.check(
                "санк|" not in dsm_body and "санк\\" not in dsm_body,
                "E[Click]: js/map.js detectScheduleMode() must not use bare 'санк' (matches Санкт-Гильген / Санкт-Вольфганг)",
            )
            lift_re_m = re.search(r"/([^/\n]*канат[^/\n]*)/[a-z]*\.test", dsm_body)
            if v.check(lift_re_m is not None, "E[Click]: js/map.js detectScheduleMode() missing lift regex"):
                lift_py = re.compile(lift_re_m.group(1), re.I)
                v.check(
                    not lift_py.search("Санкт-Гильген") and not lift_py.search("Санкт-Вольфганг"),
                    "E[Click]: js/map.js lift regex must NOT match 'Санкт-Гильген' or 'Санкт-Вольфганг'",
                )
                v.check(
                    bool(lift_py.search("санки")) and bool(lift_py.search("на санках")),
                    "E[Click]: js/map.js lift regex must still match 'санки' / 'на санках'",
                )
            car_verb_pos = dsm_body.find("переезд|выезд|подъезд|возврат")
            lift_pos = dsm_body.find("канат|гондол")
            v.check(
                car_verb_pos >= 0 and lift_pos >= 0 and car_verb_pos < lift_pos,
                "E[Click]: js/map.js detectScheduleMode() must check car verbs (переезд|выезд|подъезд|возврат) before lift keywords",
            )
        km_re_m = re.search(r"const\s+NON_SPEED_KM_RE\s*=\s*/(.+?)/[a-z]*;", map_clean)
        if v.check(km_re_m is not None, "E[Click]: js/map.js missing NON_SPEED_KM_RE"):
            km_py = re.compile(km_re_m.group(1), re.I)
            v.check(
                not km_py.findall("IG-L 100 км/ч · 80 км/ч") and km_py.findall("A12 100 км/ч · 146 км") == ["146"],
                "E[Click]: js/map.js NON_SPEED_KM_RE must ignore 'км/ч' speed limits and capture real distances",
            )
        mls_m = re.search(r"\bfunction\s+matchLeglSegIdx\s*\([^)]*\)\s*\{", map_clean)
        mls_body = extract_braced_block(map_clean, mls_m.end() - 1) if mls_m else None
        v.check(
            mls_body is not None and "isModeCompatible" in mls_body,
            "E[Click]: js/map.js matchLeglSegIdx() must filter candidate segments by mode compatibility",
        )
        res_m = re.search(r"\bfunction\s+resolveElevSegForPill\s*\([^)]*\)\s*\{", map_clean)
        res_body = extract_braced_block(map_clean, res_m.end() - 1) if res_m else None
        v.check(
            res_body is not None and "meta.pillMode" in res_body and "meta.pillKm" in res_body,
            "E[Click]: js/map.js resolveElevSegForPill() must break distance ties using meta.pillMode and meta.pillKm",
        )
        v.check(
            len(re.findall(r"pillMeta\.pillMode\s*=", map_clean)) >= 3
            and len(re.findall(r"pillMeta\.pillKm\s*=", map_clean)) >= 3,
            "E[Click]: js/map.js must attach pillMode and pillKm to pillMeta at all 3 D.LEGL registerRoutePill() sites",
        )

    elev_path = ROOT / "js" / "elev-chart.js"
    if elev_path.is_file():
        elev_clean = strip_js_comments(elev_path.read_text(encoding="utf-8"))
        for token in (
            "drawModeBadge",
            "eurotour:elev-zoom",
            "setRouteScrub",
            "clearRouteScrub",
            "focusTimelineRange",
            "restoreViewBounds",
        ):
            v.check(
                token in elev_clean,
                f"E[v25]: js/elev-chart.js must wire {token!r}",
            )
        v.check(
            "baseY + 0.5" not in elev_clean,
            "E[v25]: js/elev-chart.js must not draw a bottom horizontal baseline rule along baseY + 0.5",
        )
        v.check(
            not re.search(r"\boffset(?:Width|Height)\b", elev_clean),
            "E[v25]: js/elev-chart.js must not trigger layout reflow via offsetWidth/offsetHeight",
        )

    if cards_path.is_file():
        v.check(
            all(tok in cards_clean for tok in ("ov-card", "ov-ctry", "ov-cseg", "ov-io", "base-card")),
            "E[v25]: js/ui-cards.js must render M3 overview (.ov-card/.ov-ctry/.ov-io) and .base-card structure",
        )

    sheet_path = ROOT / "js" / "ui-sheet.js"
    if v.check(sheet_path.is_file(), "E: Missing js/ui-sheet.js"):
        sheet_clean = strip_js_comments(sheet_path.read_text(encoding="utf-8"))
        v.check(
            "function parkDirUrl" in sheet_clean
            and "https://www.google.com/maps/dir/?api=1&destination=" in sheet_clean
            and "travelmode=driving" in sheet_clean,
            "E[v25]: js/ui-sheet.js must build Google Maps driving directions via parkDirUrl()",
        )
        v.check(
            "vpParkUrl" not in sheet_clean,
            "E[v25]: js/ui-sheet.js must not use legacy vpParkUrl() search links for parking",
        )
        v.check(
            "pl-tkt free" not in sheet_clean and "meta-site-gap" not in sheet_clean and "vp-det" in sheet_clean,
            "E[v25]: js/ui-sheet.js must omit 'pl-tkt free' and obsolete .meta-site-gap while keeping .vp-det",
        )
        v.check(
            "pl-dock" in sheet_clean
            and len(
                re.findall(
                    r'dockBtns\.push\(\s*`<a class="pl-dk is-gm"[^`]*`\s*\);\s*const dockHtml = `<span class="pl-dock">\$\{dockBtns\.join\(\'\'\)\}</span>`;',
                    sheet_clean,
                )
            )
            >= 2,
            "E[v25]: js/ui-sheet.js must place Google Maps (.pl-dk.is-gm) rightmost inside .pl-dock in both plRow() and vpRow()",
        )
        v.check(
            bool(re.search(r'dockBtns\.push\(\s*`<button[^>]*class="pl-dk is-tkt', sheet_clean))
            and not re.search(r"pl-tkt[^`\n]*is-bk-btn", sheet_clean)
            and "pl-tkts" not in sheet_clean
            and "is-dual" not in sheet_clean
            and not re.search(r"['\"]\s*на\s+двоих\s*['\"]", sheet_clean, re.I),
            "E[Dock]: js/ui-sheet.js must emit .pl-dk.is-tkt booking button in dockBtns with no .pl-tkt.is-bk-btn, .pl-tkts, .is-dual, or ' на двоих' replacement",
        )
        v.check(
            '<div class="curb">' not in sheet_clean,
            "E[v25]: js/ui-sheet.js sDay() must move D.BORDER out of .sdh .curb header into 'С утра'",
        )
        v.check(
            "Фототочки по дороге (" not in sheet_clean and "5–15 мин (" not in sheet_clean and "по возможности (" not in sheet_clean,
            "E[v25]: js/ui-sheet.js vpSection() headings must omit parenthetical item counts",
        )
        v.check(
            "highlightScheduleTargets" in sheet_clean and "clearScheduleHighlight" in sheet_clean,
            "E[v25]: js/ui-sheet.js must wire highlightScheduleTargets() and clearScheduleHighlight()",
        )
        v.check(
            all(tok in sheet_clean for tok in ("sr-t", "sr-h", "sr-sub", "sr-meta", '<div class="stl">')),
            "E[v28]: js/ui-sheet.js must render the 2-level vertical timeline (.stl, .sr-t, .sr-h, .sr-sub, .sr-meta)",
        )
        v.check(
            "data-ti=" in sheet_clean and "WORD_CHAR_RE" in sheet_clean,
            "E[Click]: js/ui-sheet.js must emit data-ti for explicit r[3] binding and enforce WORD_CHAR_RE boundaries in chipifyWithHits()",
        )
        v.check(
            "data-sm=" in sheet_clean and "data-skm=" in sheet_clean and "BACKUP_CLAUSE_RE" in sheet_clean,
            "E[Click]: js/ui-sheet.js must emit data-sm & data-skm and strip BACKUP_CLAUSE_RE from row-level data-sp",
        )
        v.check(
            "rowIdx === 0 && HOTEL_LEAVE_RE.test" in sheet_clean
            and not re.search(r"rowIdx\s*<=\s*1\s*&&\s*HOTEL_LEAVE_RE", sheet_clean),
            "E[Click]: js/ui-sheet.js must restrict MVD HOTEL_LEAVE_RE to rowIdx === 0 (no cross-base bleed on rowIdx >= 1)",
        )
        v.check(
            "sr-conn" in sheet_clean and "sr-cpill" in sheet_clean and "CONN_ICO" in sheet_clean,
            "E[Conn]: js/ui-sheet.js must render clickable .sr-conn / .sr-cpill timeline connector pills with CONN_ICO icons",
        )

    if layout_path.is_file() and tokens_path.is_file():
        v.check(
            any(
                "#top" in sel and "var(--lg-card)" in body
                for sel, body in layout_rules
            ),
            "E[v25]: css/layout.css #top must share var(--lg-card) surface parity with .card2",
        )
        for css_name, css_txt in (
            ("css/tokens.css", tokens_clean),
            ("css/layout.css", layout_clean),
            ("css/components.css", comp_clean if comp_path.is_file() else ""),
        ):
            v.check(
                "--lg-hi" not in css_txt,
                f"E[v25]: {css_name} must not use glossy Liquid Glass --lg-hi gradient",
            )

    if comp_path.is_file():
        elv_bodies = [body for sel, body in comp_rules if re.fullmatch(r"\.elv", sel.strip())]
        v.check(
            any(
                re.search(r"background\s*:\s*var\(--lg-chip\)", b, re.I)
                and re.search(r"box-shadow\s*:\s*none\b", b, re.I)
                for b in elv_bodies
            ),
            "E[v25]: css/components.css .elv must use flat tonal var(--lg-chip) fill matching info tiles (box-shadow: none)",
        )
        v.check(
            "meta-site-gap" not in comp_clean and ".vp-det" in comp_clean,
            "E[v25]: css/components.css must remove obsolete .meta-site-gap and keep .vp-det",
        )
        v.check(
            all(tok in comp_clean for tok in (".pop-in", ".pop-rows", ".pop-acts", ".pop-btn-p", ".ov-ctry", ".trip-menu", ".stl", ".sr-h", ".sr-sub", ".sr-conn", ".sr-cpill")),
            "E[v28]: css/components.css must style redesigned #pop, .ov-ctry, .trip-menu, .stl/.sr-h/.sr-sub timeline, and .sr-conn/.sr-cpill connector pills",
        )
        comp_conn_bad_trans = [
            sel
            for sel, body in comp_rules
            if re.search(r"(?:^|[\s,+>~])\.sr-(?:conn|cpill)\b", sel)
            and re.search(r"(?:^|[;\s])transition\s*:[^;]*(?:\ball\b|box-shadow)", body, re.I)
        ]
        v.check(
            not comp_conn_bad_trans,
            f"E[Conn]: css/components.css must not use 'transition: all' or box-shadow transitions on .sr-conn/.sr-cpill ({comp_conn_bad_trans})",
        )
        v.check(
            ".pl-dk.is-tkt" in comp_clean
            and ".pl-dk.is-tkt.is-ok" in comp_clean
            and ".pl-dk.is-tkt.is-pend" in comp_clean,
            "E[Dock]: css/components.css must style .pl-dk.is-tkt (.is-ok and .is-pend)",
        )
        v.check(
            any(
                re.fullmatch(r"\.pl-tkt", sel.strip())
                and re.search(r"margin-left\s*:\s*auto\b", body, re.I)
                for sel, body in comp_rules
            ),
            "E[Dock]: css/components.css .pl-tkt must set margin-left: auto",
        )
        v.check(
            any(
                "button.pl-dk" in sel
                and re.search(r"padding\s*:\s*0\b", body, re.I)
                and re.search(r"border\s*:\s*0\b", body, re.I)
                and re.search(r"background\s*:\s*transparent\b", body, re.I)
                for sel, body in comp_rules
            ),
            "E[Dock]: css/components.css must include button.pl-dk reset (padding: 0; border: 0; background: transparent)",
        )
        comp_tkt_bad_trans = [
            sel
            for sel, body in comp_rules
            if ".pl-dk.is-tkt" in sel
            and re.search(r"(?:^|[;\s])transition\s*:[^;]*(?:\ball\b|box-shadow)", body, re.I)
        ]
        v.check(
            not comp_tkt_bad_trans,
            f"E[Dock]: css/components.css must not use 'transition: all' or box-shadow transitions on .pl-dk.is-tkt ({comp_tkt_bad_trans})",
        )
        v.check(
            ".pl-row-b.is-dual" not in comp_clean
            and ".pl-tkts" not in comp_clean
            and ".pl-tkt.is-bk-btn" not in comp_clean,
            "E[Dock]: css/components.css must remove obsolete .pl-row-b.is-dual, .pl-tkts, and .pl-tkt.is-bk-btn rules",
        )

    if map_css_path.is_file():
        v.check(
            any(
                ".leaflet-tooltip.lb.lleg" in sel and re.search(r"pointer-events\s*:\s*auto\b", body, re.I)
                for sel, body in map_css_rules
            ),
            "E[v25]: css/map.css must enable pointer-events: auto on clickable route pills",
        )
        v.check(
            ".mk-wait" in map_css_clean
            and "@keyframes mkfade" in map_css_clean
            and "@keyframes mkpop-in" in map_css_clean
            and ".mk-sch-hi" in map_css_clean,
            "E[v25]: css/map.css must define in-place .mk-wait/@keyframes mkfade/@keyframes mkpop-in and .mk-sch-hi",
        )
        # Ensure outer .leaflet-marker-icon.mk-pop / .mk-sch-hi NEVER sets scale/transform (would scale Leaflet translate3d!)
        outer_scale_bad = [
            sel
            for sel, body in map_css_rules
            if re.search(r"\.leaflet-(?:marker-icon|tooltip)\b[^\n,>]*\.(?:mk-pop|mk-sch-hi)\s*(?:$|,)", sel)
            and ">" not in sel
            and re.search(r"(?<![\w-])(?:scale|transform)\s*:", body, re.I)
        ]
        v.check(
            not outer_scale_bad,
            f"E[v25]: css/map.css must NEVER animate scale/transform on outer .leaflet-marker-icon/.leaflet-tooltip ({outer_scale_bad})",
        )
        v.check(
            any(
                ".mpill" in blk
                and ".mk-pop" in blk
                and ".mk-sch-hi" in blk
                and re.search(r"transition\s*:\s*none\b", blk, re.I)
                and re.search(r"animation\s*:\s*none\b", blk, re.I)
                for blk in rm_blocks
            ),
            "E[v25]: css/map.css must disable .mpill, .mk-pop, and .mk-sch-hi motion under prefers-reduced-motion: reduce",
        )

    # Data copy & URL hygiene guards: EuroTour branding, <=24-char day titles, zero EEA, zero MENU==SITE, zero /2 prices
    trips_p = ROOT / "data" / "trips.json"
    if trips_p.is_file():
        trips_obj = json.loads(trips_p.read_text(encoding="utf-8"))
        eu_trips = [t for t in trips_obj.get("trips", []) if t.get("id") == "eurotour"]
        v.check(
            bool(eu_trips)
            and eu_trips[0].get("titleMin") == "EuroTour"
            and eu_trips[0].get("overview", {}).get("title") == "EuroTour",
            "E[v25]: data/trips.json eurotour titleMin & overview.title must be 'EuroTour'",
        )

    for_two_price_re = re.compile(
        r"(?:(?:на|за)\s+двоих|(?:€|CHF|₺|Ft|HUF|TL|TRY|\d)\s*/\s*2(?=$|[\s,;·)]|\.(?!\d))(?!\s*(?:ч(?:ас|\.)?|мин|дн|сут|км|м\b|чел)))",
        re.I,
    )
    for trip_dir, label in ((ROOT / "data", "eurotour"), (ROOT / "data" / "istanbul", "istanbul")):
        itin_p = trip_dir / "itinerary.json"
        if itin_p.is_file():
            itin_txt = itin_p.read_text(encoding="utf-8")
            itin = json.loads(itin_txt)
            for b in itin.get("B", []):
                for dy in b.get("days", []):
                    t = str(dy.get("t", ""))
                    v.check(
                        len(t) <= 24,
                        f"E[v25][{label}]: day {dy.get('d')} title too long ({len(t)} > 24 chars): {t!r}",
                    )
            v.check(
                not re.search(r"(?:€|CHF|₺)\s*\d[\d.,–-]*\s*/\s*2(?:\b|$)", itin_txt),
                f"E[v25][{label}]: itinerary.json must not contain '/2' shorthand in prices",
            )
        px_p = trip_dir / "places-extra.json"
        if px_p.is_file():
            px_txt = px_p.read_text(encoding="utf-8")
            px_obj = json.loads(px_txt)
            v.check(
                not re.search(r"\bEEA\b", px_txt),
                f"E[v25][{label}]: places-extra.json must not contain cryptic 'EEA' abbreviation",
            )
            menu_d = px_obj.get("MENU", {})
            site_d = px_obj.get("SITE", {})
            dup_menu = [
                k for k, u in menu_d.items()
                if site_d.get(k, "").rstrip("/").lower() == str(u).rstrip("/").lower()
            ]
            v.check(
                not dup_menu,
                f"E[v25][{label}]: places-extra.json MENU must not duplicate SITE homepages ({dup_menu[:5]})",
            )
            price_for_two = [
                k for k, val in px_obj.get("PRICE", {}).items()
                if for_two_price_re.search(str(val))
            ]
            v.check(
                not price_for_two,
                f"E[Dock][{label}]: places-extra.json PRICE must not contain 'на двоих'/'за двоих'/'/2' ({price_for_two[:5]})",
            )
            tkt_for_two = [
                k for k, tkt in px_obj.get("TICKET", {}).items()
                if isinstance(tkt, dict) and for_two_price_re.search(str(tkt.get("p", "")))
            ]
            v.check(
                not tkt_for_two,
                f"E[Dock][{label}]: places-extra.json TICKET[*].p must not contain 'на двоих'/'за двоих'/'/2' ({tkt_for_two[:5]})",
            )
        vp_p = trip_dir / "viewpoints.json"
        if vp_p.is_file():
            vp_obj = json.loads(vp_p.read_text(encoding="utf-8"))
            vp_tkt_for_two = [
                f"{dk}:{item.get('id', item.get('n', '?'))}"
                for dk, items in vp_obj.get("VIEWPOINTS", {}).items()
                if isinstance(items, list)
                for item in items
                if isinstance(item, dict)
                and isinstance(item.get("tkt"), dict)
                and for_two_price_re.search(str(item["tkt"].get("p", "")))
            ]
            v.check(
                not vp_tkt_for_two,
                f"E[Dock][{label}]: viewpoints.json tkt.p must not contain 'на двоих'/'за двоих'/'/2' ({vp_tkt_for_two[:5]})",
            )


def main() -> int:
    v = Validator()
    validate_section_a(v)
    validate_section_b(v)
    validate_sections_c_and_d(v)
    validate_section_e(v)

    for w in v.warnings:
        print(f"WARN: {w}")
    if v.errors:
        print(f"\nFAIL: {len(v.errors)} error(s), {v.passed} check(s) passed:\n", file=sys.stderr)
        for err in v.errors:
            print(f"  - {err}", file=sys.stderr)
        return 1

    print(f"OK: All {v.passed} validation checks passed ({len(v.warnings)} warnings).")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
