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
_SERIAL_HEADERS = {"sl", "s.l", "s.l.", "sl.", "sl no", "sl no.", "s.l no", "serial", "serial no", "no", "no.", "#"}
_PER_CASE_RE = re.compile(r"\((?:ctn|carton|case|box|dozen|dz)\b", re.I)
_WEIGHT_GRAM_RE = re.compile(r"(?i)^\s*(\d+(?:\.\d+)?)\s*(?:gm|g)\s*$")
_WEIGHT_KG_RE = re.compile(r"(?i)^\s*(\d+(?:\.\d+)?)\s*kg\s*$")
_VOLUME_RE = re.compile(r"(?i)^\s*(\d+(?:\.\d+)?\s*(?:ml|l|ltr))\s*$")
_INT_FLOAT_RE = re.compile(r"^(\d+)\.0+$")

# Synonyms (normalised lower-case) mapped to canonical template columns.
SYNONYMS: dict[str, tuple[str, ...]] = {
    "name": ("name", "name of products", "product name", "product", "item", "item name", "shop name", "salesman name", "raw material", "material name", "material"),
    "code": ("code", "material code", "rm code", "item code", "sl", "s.l", "s.l."),
    "unit": ("unit", "uom", "measure"),
    "sku": ("sku", "product code", "item code", "code", "sl", "s.l", "s.l."),  # S.L only when it holds codes: see is_serial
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
        v = round(v, 6)  # drops binary noise (47.99999999999), keeps every decimal of a price
        return str(int(v)) if v.is_integer() else repr(v)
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


clean_money = uploads.clean_money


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


def is_serial(values: list[str]) -> bool:
    """True for a running row number: 1, 2, 3, ... (it may start again at 1 in a new section)."""
    nums = [v.strip() for v in values if (v or "").strip()]
    if not nums or not all(re.fullmatch(r"\d+(?:\.0+)?", v) for v in nums):
        return False
    n = [int(float(v)) for v in nums]
    return n[0] == 1 and all(b in (a + 1, 1) for a, b in zip(n, n[1:]))


def _is_serial_column(src: str, headers: list[str], rows: list[list[str]] | None) -> bool:
    """A column headed S.L is a row number unless its values show that it holds codes."""
    if _norm_header(src) not in _SERIAL_HEADERS:
        return False
    i = headers.index(src)
    return rows is None or is_serial([r[i] for r in rows if i < len(r)])


class Row(list):
    """Cells of one row, and the line it has in the file, so a report can point at it."""
    line: int = 0


def _row(cells: list[str], line: int) -> Row:
    out = Row(cells)
    out.line = line
    return out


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
    data = [_row(r, n) for n, r in enumerate(grid[start:], start + 1) if any((c or "").strip() for c in r)]

    # Detect exact side-by-side repeated header blocks (e.g. SL|Product Name|WT|Pack|Ctn repeated twice)
    n = len(raw_headers)
    if n >= 4 and n % 2 == 0:
        half = n // 2
        if [_norm_header(h) for h in raw_headers[:half]] == [_norm_header(h) for h in raw_headers[half:]]:
            lefts = [_row(r[:half], r.line) for r in data if any(c.strip() for c in r[:half])]
            rights = [_row(r[half:n], r.line) for r in data if any(c.strip() for c in r[half:n])]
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


def _loose(h: str) -> str:
    """Header without its unit and dots: 'M.R.P. (Tk)' -> 'mrp'. A price per carton is left alone: it is not a piece price."""
    return h if _PER_CASE_RE.search(h) else re.sub(r"\(.*?\)|[.]", "", h).strip()


def suggest_mapping(headers: list[str], kind: str, rows: list[list[str]] | None = None) -> dict[str, str]:
    """Auto-suggest {template_col: source_header} from exact matches and synonyms, then from headers without their unit.
    With `rows`, a column headed S.L is suggested as the code only when it holds codes."""
    tpl = uploads.TEMPLATES[kind]
    targets = tpl["required"] + tpl["optional"]
    out: dict[str, str] = {}
    for form in (lambda h: h, _loose):
        by_norm = {form(_norm_header(h)): h for h in reversed(headers)}
        for t in targets:
            if t in out:
                continue
            for cand in (t.lower(),) + SYNONYMS.get(t, ()):
                src = by_norm.get(form(cand))
                if src and src not in out.values() and not (t in ("sku", "code") and _is_serial_column(src, headers, rows)):
                    out[t] = src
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


def _ident(name: str, size: object = None) -> str:
    """Name and size as one comparable text: 'Body Lotion' + '200 ML' and 'Body lotion 200 ml' are equal."""
    def norm(x) -> str:
        x = re.sub(r"(?<=\d)\s*(?:gms?|grams?)\b", "g", str(x).lower())
        return re.sub(r"[\W_]+", "", re.sub(r"(?<=\d)\.0+(?=\D|$)", "", x))
    n, z = norm(name), norm(size) if size not in (None, "") else ""
    z = z + "g" if z.isdigit() else z
    return n if z and n.endswith(z) else n + z


def match_existing(name: str, size: str, existing: list[dict]) -> list[str]:
    """Codes of the company's products that this row names. Another size is another product; a size missing on one side fits."""
    full, bare = _ident(name, size), _ident(name)
    same, near = [], []
    for e in existing:
        e_size = e.get("volume") or e.get("weight_g")
        e_full, e_bare = _ident(e["name"], e_size), _ident(e["name"])
        if full == e_full:
            same.append(e["sku"])
        elif full == e_bare or (not e_size and bare == e_full):
            near.append(e["sku"])
    return same or near


def apply_mapping(
    headers: list[str],
    rows: list[list[str]],
    kind: str,
    mapping: dict[str, str],
    existing: list[dict] | tuple = (),
) -> tuple[pd.DataFrame, dict]:
    """Apply validated column mapping and value cleaners, returning canonical DataFrame + import stats.

    `existing` (sku, name, weight_g, volume of the company's products) gives a product without a code the code it
    already has. Stats: `lines` is the file line of each row, `notes` are (check, severity, message, row numbers)."""
    clean_map = validate_mapping(mapping, headers, kind)
    notes: list[tuple[str, str, str, list[int]]] = []
    if kind == "products" and clean_map.get("sku") and _is_serial_column(clean_map["sku"], headers, rows):
        src = clean_map.pop("sku")
        notes.append(("serial_number", "warning", f"Column `{src}` is a row number, not a product code, so it was not used as the code. "
                      "Products are recognised by name and size.", []))
    idx = {h: i for i, h in enumerate(headers)}
    tpl = uploads.TEMPLATES[kind]
    out_cols = list(tpl["required"] + tpl["optional"])
    records: list[dict[str, str]] = []
    lines: list[int] = []
    generated_skus, matched = 0, []

    for n, r in enumerate(rows, 1):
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
        if not any(rec.values()):  # nothing in the mapped columns; a row with only part of its values is kept and reported
            continue
        if kind == "products" and not rec["sku"] and rec["name"]:
            codes = match_existing(rec["name"], raw_weight, existing)
            made = generate_sku(rec["name"], raw_weight, set())
            if made in codes or not codes:
                rec["sku"] = made
                generated_skus += 1
            elif len(codes) == 1:
                rec["sku"] = codes[0]
                matched.append(len(records))
            else:
                notes.append(("ambiguous", "error", f"Your products {', '.join(sorted(codes))} have this name and size: "
                              "add the product code to this row.", [len(records)]))
        records.append(rec)
        lines.append(getattr(r, "line", n) or n)

    if matched:
        notes.append(("matched", "info", "No code in the file: matched to your existing products by name and size.", matched))
    df = pd.DataFrame(records, columns=out_cols)
    return df, {"rows_mapped": len(df), "generated_skus": generated_skus, "matched_existing": len(matched), "lines": lines, "notes": notes}


def to_canonical_csv(df: pd.DataFrame) -> bytes:
    """Serialize canonical mapped DataFrame to UTF-8 CSV bytes for the standard upload validator/worker."""
    return df.to_csv(index=False).encode("utf-8")
