"""Excel (.xls/.xlsx) and raw-file import: grid reader, header detection, value cleaning, and column mapping (A5).

Pure module: bytes/lists in, canonical DataFrames/CSV bytes out; no database or HTTP access.
"""
from __future__ import annotations

import csv
from datetime import date, datetime
import hashlib
import io
import re

import openpyxl
import pandas as pd
import xlrd

from app import uploads

SPREADSHEET_EXTS = (".xls", ".xlsx")
_SUBHEADER_TOKENS = {"pcs", "pack", "ctn", "per pcs", "gm", "g", "kg", "ml", "l", "bdt", "tk", "unit", "qty"}
_CURRENCY_RE = re.compile(r"(?i)^\s*(?:tk\.?|bdt|৳)\s*")
_WEIGHT_GRAM_RE = re.compile(r"(?i)^\s*(\d+(?:\.\d+)?)\s*(?:gm|g)\s*$")
_WEIGHT_KG_RE = re.compile(r"(?i)^\s*(\d+(?:\.\d+)?)\s*kg\s*$")
_VOLUME_RE = re.compile(r"(?i)^\s*(\d+(?:\.\d+)?\s*(?:ml|l|ltr))\s*$")
_INT_FLOAT_RE = re.compile(r"^(\d+)\.0+$")

# Synonyms (normalised lower-case) mapped to canonical template columns.
SYNONYMS: dict[str, tuple[str, ...]] = {
    "name": ("name", "name of products", "product name", "product", "item", "item name", "shop name", "salesman name", "raw material", "material name", "material"),
    "code": ("code", "material code", "rm code", "item code", "sl", "s.l", "s.l."),
    "unit": ("unit", "uom", "measure"),
    "sku": ("sku", "product code", "item code", "code", "sl", "s.l", "s.l."),
    "weight_g": ("weight_g", "weight (pcs)", "weight", "wt", "size"),
    "case_size": ("case_size", "pack (pcs)", "pack", "pack size", "pcs/ctn", "pieces per carton"),
    "ptr": ("ptr", "trade price (pcs)", "trade price pcs", "trade price", "tp"),
    "mrp": ("mrp", "m.r.p (per pcs)", "m.r.p", "m.r.p.", "retail price"),
    "cogs": ("cogs", "effective ex-fac price (pcs)", "ex-fac price (pcs)", "ex-fac price"),
    "category": ("category", "group", "brand"),
    "pack_type": ("pack_type", "pack type"),
    "qty": ("qty", "quantity", "ctn", "cartons", "units"),
    "value": ("value", "amount", "total"),
    "shop_id": ("shop_id", "shop code", "outlet id", "outlet code"),
    "salesman_id": ("salesman_id", "sr id", "sr code", "emp id"),
    "week_start": ("week_start", "date", "week", "day"),
    "day": ("day", "date", "stock date", "delivery date"),
    "cartons": ("cartons", "ctn", "qty", "quantity", "opening", "opening stock", "damaged", "damaged stock", "delivered", "delivery"),
    "dealer_code": ("dealer_code", "dealer code", "dealer id", "distributor code", "party code"),
    "amount": ("amount", "value", "total", "total amount", "net amount"),
    "note": ("note", "notes", "remarks", "remark", "reason"),
    "lat": ("lat", "latitude"),
    "lon": ("lon", "lng", "longitude"),
}

_MONEY_COLS = {"mrp", "ptr", "cogs", "value", "amount", "qty", "qty_on_hand", "qty_on_order", "lines", "lat", "lon", "cartons"}
_INT_CODE_COLS = {"sku", "code", "shop_id", "salesman_id", "case_size", "dealer_code"}


def is_spreadsheet(filename: str | None) -> bool:
    return bool(filename) and filename.lower().endswith(SPREADSHEET_EXTS)


def _cell_str(v) -> str:
    if v is None:
        return ""
    if isinstance(v, bool):
        return "true" if v else "false"
    if isinstance(v, datetime):
        return v.date().isoformat() if (v.hour, v.minute, v.second, v.microsecond) == (0, 0, 0, 0) else v.isoformat(sep=" ")
    if isinstance(v, date):
        return v.isoformat()
    if isinstance(v, int):
        return str(v)
    if isinstance(v, float):
        return str(int(v)) if v.is_integer() else f"{v:g}"
    return str(v).strip()


def read_raw_grid(raw: bytes, filename: str, sheet: str | None = None) -> tuple[list[str], str, list[list[str]]]:
    """Read .xls, .xlsx, or UTF-8 CSV bytes into (sheet_names, active_sheet, 2D string grid)."""
    if not raw:
        raise ValueError("The uploaded file is empty.")
    low = (filename or "").lower()
    if low.endswith(".xls"):
        try:
            wb = xlrd.open_workbook(file_contents=raw)
        except Exception as e:
            raise ValueError(f"Could not read .xls workbook: {e}") from e
        names = wb.sheet_names()
        if not names:
            raise ValueError("The workbook has no sheets.")
        active = sheet if sheet in names else names[0]
        sh = wb.sheet_by_name(active)
        grid = [[_cell_str(sh.cell_value(r, c)) for c in range(sh.ncols)] for r in range(sh.nrows)]
        return names, active, grid
    if low.endswith(".xlsx"):
        try:
            wb = openpyxl.load_workbook(io.BytesIO(raw), read_only=True, data_only=True)
        except Exception as e:
            raise ValueError(f"Could not read .xlsx workbook: {e}") from e
        try:
            names = list(wb.sheetnames)
            if not names:
                raise ValueError("The workbook has no sheets.")
            active = sheet if sheet in names else names[0]
            ws = wb[active]
            raw_rows = [[_cell_str(c) for c in row] for row in ws.iter_rows(values_only=True)]
        finally:
            wb.close()
        width = max((len(r) for r in raw_rows), default=0)
        grid = [r + [""] * (width - len(r)) for r in raw_rows]
        return names, active, grid
    try:
        txt = raw.decode("utf-8-sig")
    except UnicodeDecodeError as e:
        raise ValueError(f"The CSV file is not UTF-8 (bad byte at position {e.start}).") from e
    raw_rows = [[c.strip() for c in row] for row in csv.reader(io.StringIO(txt))]
    if not raw_rows:
        raise ValueError("The CSV file is empty.")
    width = max(len(r) for r in raw_rows)
    grid = [r + [""] * (width - len(r)) for r in raw_rows]
    return ["CSV"], "CSV", grid


def clean_money(raw: str) -> str:
    """Strip 'Tk.'/'BDT'/'৳' currency prefixes and thousands commas ('Tk. 1,234.50' -> '1234.50')."""
    s = _CURRENCY_RE.sub("", (raw or "").strip()).replace(",", "").strip()
    return s


def clean_weight(raw: str) -> tuple[str, str]:
    """Parse weight text into (weight_g, volume_text). Grams/kg -> grams; ml/L -> volume text, weight empty."""
    s = (raw or "").strip()
    if not s:
        return "", ""
    m = _WEIGHT_GRAM_RE.match(s)
    if m:
        val = float(m.group(1))
        return (str(int(val)) if val.is_integer() else f"{val:g}"), ""
    m = _WEIGHT_KG_RE.match(s)
    if m:
        val = float(m.group(1)) * 1000
        return (str(int(val)) if val.is_integer() else f"{val:g}"), ""
    m = _VOLUME_RE.match(s)
    if m:
        return "", m.group(1).strip()
    if re.fullmatch(r"\d+(?:\.\d+)?", s):
        val = float(s)
        return (str(int(val)) if val.is_integer() else f"{val:g}"), ""
    return "", s


def clean_code(raw: str) -> str:
    """Keep leading zeros on text codes ('0227'), strip '.0' from numeric-exported codes ('1501.0' -> '1501')."""
    s = (raw or "").strip()
    if not s:
        return ""
    m = _INT_FLOAT_RE.match(s)
    return m.group(1) if m else s


def generate_sku(name: str, weight_or_vol: str, seen: set[str]) -> str:
    """Deterministic SKU from product name + weight/volume, deduplicated within a file."""
    norm = re.sub(r"\s+", " ", f"{name} {weight_or_vol}".strip().lower())
    base = "SKU-" + hashlib.sha1(norm.encode("utf-8")).hexdigest()[:8].upper()
    code = base
    n = 2
    while code in seen:
        code = f"{base}-{n}"
        n += 1
    seen.add(code)
    return code


def _norm_header(s: str) -> str:
    return re.sub(r"\s+", " ", (s or "").strip().lower())


def _is_subheader_row(row: list[str]) -> bool:
    non_empty = [_norm_header(c) for c in row if (c or "").strip()]
    if len(non_empty) < 2:
        return False
    hits = sum(1 for c in non_empty if c in _SUBHEADER_TOKENS)
    return hits >= max(2, len(non_empty) // 2)


def detect_header_row(grid: list[list[str]], kind: str) -> tuple[int, bool]:
    """Return (0-based header_row_index, has_subheader_row) by scoring known template columns & synonyms."""
    tpl = uploads.TEMPLATES[kind]
    targets = tpl["required"] + tpl["optional"]
    known = {c.lower() for c in targets}
    for t in targets:
        known.update(SYNONYMS.get(t, ()))
    # Common auxiliary headers found in raw client sheets (e.g. price list / order format)
    known.update({"sl", "s.l", "wt", "pack", "ctn", "ex-fac price", "trade price", "m.r.p", "weight"})

    best_row, best_score = 0, -1.0
    limit = min(30, len(grid))
    for i in range(limit):
        cells = [_norm_header(c) for c in grid[i] if (c or "").strip()]
        if len(cells) < 2:
            continue
        numeric_like = sum(1 for c in cells if re.fullmatch(r"[\d\.,]+", c))
        if numeric_like > len(cells) / 2:
            continue
        exact_hits = sum(1 for c in cells if c in known)
        # Prefer rows with multiple header matches and short header labels
        short_text = sum(1 for c in cells if len(c) <= 30)
        score = exact_hits * 10 + short_text * 0.5
        if score > best_score:
            best_score, best_row = score, i

    has_sub = best_row + 1 < len(grid) and _is_subheader_row(grid[best_row + 1])
    return best_row, has_sub


def _build_headers(grid: list[list[str]], header_row: int, subheader_row: bool) -> list[str]:
    top = [c.strip() for c in grid[header_row]]
    if not subheader_row or header_row + 1 >= len(grid):
        return [c or f"Column {i + 1}" for i, c in enumerate(top)]
    sub = [c.strip() for c in grid[header_row + 1]]
    headers: list[str] = []
    parent = ""
    for i, t in enumerate(top):
        s = sub[i] if i < len(sub) else ""
        if t:
            parent = t
        elif s and parent:
            t = parent
        if t and s:
            headers.append(f"{t} ({s})")
        elif t or s:
            headers.append(t or s)
        else:
            headers.append(f"Column {i + 1}")
    return headers


def extract_table(grid: list[list[str]], header_row: int, subheader_row: bool = False) -> tuple[list[str], list[list[str]]]:
    """Slice headers and data rows from `grid`, unstacking side-by-side repeated column blocks if present."""
    if header_row < 0 or header_row >= len(grid):
        raise ValueError(f"Header row {header_row} is out of range (file has {len(grid)} rows).")
    raw_headers = _build_headers(grid, header_row, subheader_row)
    start = header_row + (2 if subheader_row else 1)
    data = [r for r in grid[start:] if any((c or "").strip() for c in r)]

    # Detect exact side-by-side repeated header blocks (e.g. SL|Product Name|WT|Pack|Ctn repeated twice)
    n = len(raw_headers)
    if n >= 4 and n % 2 == 0:
        half = n // 2
        if [_norm_header(h) for h in raw_headers[:half]] == [_norm_header(h) for h in raw_headers[half:]]:
            lefts = [r[:half] for r in data if any(c.strip() for c in r[:half])]
            rights = [r[half:n] for r in data if any(c.strip() for c in r[half:n])]
            return raw_headers[:half], lefts + rights

    # Disambiguate any duplicate header names cleanly
    seen: dict[str, int] = {}
    headers = []
    for h in raw_headers:
        cnt = seen.get(h, 0) + 1
        seen[h] = cnt
        headers.append(h if cnt == 1 else f"{h} ({cnt})")
    return headers, data


def required_targets(kind: str) -> list[str]:
    """Template columns that must be mapped. For `products`, `sku` is optional (FR-DAT-04 auto-generated)."""
    req = list(uploads.TEMPLATES[kind]["required"])
    if kind == "products" and "sku" in req:
        req.remove("sku")
    return req


def suggest_mapping(headers: list[str], kind: str) -> dict[str, str]:
    """Auto-suggest {template_col: source_header} from exact matches and synonyms."""
    tpl = uploads.TEMPLATES[kind]
    targets = tpl["required"] + tpl["optional"]
    by_norm = {_norm_header(h): h for h in headers}
    out: dict[str, str] = {}
    used: set[str] = set()
    for t in targets:
        candidates = (t.lower(),) + SYNONYMS.get(t, ())
        for cand in candidates:
            src = by_norm.get(cand)
            if src and src not in used:
                out[t] = src
                used.add(src)
                break
    return out


def validate_mapping(mapping: dict[str, str], headers: list[str], kind: str) -> dict[str, str]:
    """Validate {template_col: source_header}; returns cleaned mapping or raises ValueError."""
    if kind not in uploads.TEMPLATES:
        raise ValueError(f"Unknown upload kind '{kind}'.")
    tpl = uploads.TEMPLATES[kind]
    allowed = set(tpl["required"] + tpl["optional"])
    header_set = set(headers)
    clean: dict[str, str] = {}
    for target, src in (mapping or {}).items():
        if not src:
            continue
        if target not in allowed:
            raise ValueError(f"Unknown target column '{target}' for {kind}.")
        if src not in header_set:
            raise ValueError(f"Mapped column '{src}' does not exist in the file headers.")
        clean[target] = src
    missing = [c for c in required_targets(kind) if c not in clean]
    if missing:
        raise ValueError(f"Missing required column mapping: {', '.join(missing)}.")
    return clean


def apply_mapping(
    headers: list[str],
    rows: list[list[str]],
    kind: str,
    mapping: dict[str, str],
) -> tuple[pd.DataFrame, dict]:
    """Apply validated column mapping and value cleaners, returning canonical DataFrame + import stats."""
    clean_map = validate_mapping(mapping, headers, kind)
    idx = {h: i for i, h in enumerate(headers)}
    tpl = uploads.TEMPLATES[kind]
    out_cols = list(tpl["required"] + tpl["optional"])
    records: list[dict[str, str]] = []
    seen_skus: set[str] = set()
    generated_skus = 0

    for r in rows:
        rec = {c: "" for c in out_cols}
        raw_weight = ""
        for target, src in clean_map.items():
            pos = idx[src]
            val = r[pos].strip() if pos < len(r) else ""
            if target == "weight_g":
                raw_weight = val
                wg, vol = clean_weight(val)
                rec["weight_g"] = wg
                if "volume" in rec and vol:
                    rec["volume"] = vol
            elif target in _INT_CODE_COLS:
                rec[target] = clean_code(val)
            elif target in _MONEY_COLS:
                rec[target] = clean_money(val)
            else:
                rec[target] = val
        # Skip trailing blank/subtotal rows where required mapped fields are all blank
        if not any(rec[c] for c in required_targets(kind)):
            continue
        if kind == "products":
            if not rec["sku"]:
                rec["sku"] = generate_sku(rec["name"], raw_weight, seen_skus)
                generated_skus += 1
            else:
                seen_skus.add(rec["sku"])
        records.append(rec)

    df = pd.DataFrame(records, columns=out_cols)
    return df, {"rows_mapped": len(df), "generated_skus": generated_skus}


def to_canonical_csv(df: pd.DataFrame) -> bytes:
    """Serialize canonical mapped DataFrame to UTF-8 CSV bytes for the standard upload validator/worker."""
    return df.to_csv(index=False).encode("utf-8")
