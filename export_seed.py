#!/usr/bin/env python3
"""Xuat file Excel cong no -> seed JSON cho web (giu gia tri, cong thuc, mau, merge, link).

Cach dung:
    python3 tools/export_seed.py  Quan_ly_cong_no_2026_NEW.xlsx  CONG_NO_WEB_SEED.json

LUU Y: file seed chua toan bo so lieu cong no, STK ngan hang... KHONG commit len GitHub.
Admin nhap file nay vao web (nut "Nhap du lieu") de nap len Firestore.
"""
import json
import re
import sys
from datetime import datetime, date

from openpyxl import load_workbook
from openpyxl.utils import get_column_letter
from openpyxl.utils.datetime import to_excel

SHEET_IDS = {
    "PHẢI THU": "phai_thu",
    "PHẢI TRẢ": "phai_tra",
    "TỔNG HỢP": "tong_hop",
    "LỊCH SỬ THANH TOÁN": "lich_su",
    "Chi phí doanh nghiệp": "chi_phi",
}

def sheet_id(title):
    return SHEET_IDS.get(title)


# Lien ket NOI BO trong file Excel (the thang cua tab LICH SU: location = 'LỊCH SỬ THANH TOÁN'!A14) -> ma dung chung cho web:
#   '#m:202612' = nhay toi khoi thang 12/2026, '#sum' = khoi tom tat. (web khong dung so dong vi co the doi khi dung lai tab)
#   Tab PHẢI THU / PHẢI TRẢ / TỔNG HỢP: the thang tro toi dong tieu de ky "▌  KỲ 1 — 01–15 / 12 / 2026" -> '#m:202612'; the TẤT CẢ tro toi A1 -> '#all'
_LOC_RE = re.compile(r"!\$?[A-Z]+\$?(\d+)$")
_MBAND_RE = re.compile(r"^▌ THÁNG (\d{1,2})/(\d{4})")
_KBAND_RE = re.compile(r"^\s*▌\s*K[ỲY]\s*\d\s*[—–-]+.*?/\s*(\d{1,2})\s*/\s*(\d{4})")


def internal_link(ws, location):
    m = _LOC_RE.search(location or "")
    if not m:
        return None
    row = int(m.group(1))
    if row == 1:
        return "#all"
    a = ws.cell(row, 1).value
    if not isinstance(a, str):
        return None
    mm = _MBAND_RE.match(a)
    if mm:
        return "#m:%s%02d" % (mm.group(2), int(mm.group(1)))
    if a.startswith("▌ TÓM TẮT"):
        return "#sum"
    kk = _KBAND_RE.match(a)
    if kk:
        return "#m:%s%02d" % (kk.group(2), int(kk.group(1)))
    return None


def rgb(color):
    """openpyxl Color -> '#RRGGBB' hoac None."""
    if color is None:
        return None
    try:
        if color.type == "rgb" and isinstance(color.rgb, str) and len(color.rgb) in (6, 8):
            return "#" + color.rgb[-6:].upper()
    except Exception:
        return None
    return None


BORDER_W = {"thin": 1, "hair": 1, "medium": 2, "thick": 3, "double": 3,
            "dotted": 1, "dashed": 1, "mediumDashed": 2, "dashDot": 1, "slantDashDot": 1}
BORDER_KIND = {"dotted": "dotted", "hair": "dotted", "dashed": "dashed", "mediumDashed": "dashed",
               "double": "double"}


def side(s):
    if s is None or not s.style:
        return None
    return [BORDER_W.get(s.style, 1), BORDER_KIND.get(s.style, "solid"), rgb(s.color) or "#000000"]


def style_of(c):
    st = {}
    f = c.fill
    if f is not None and f.fill_type == "solid":
        bg = rgb(f.fgColor)
        if bg and bg != "#000000" or (bg == "#000000" and f.fgColor.rgb not in ("00000000", None)):
            st["bg"] = bg
    fo = c.font
    if fo is not None:
        if fo.b:
            st["b"] = 1
        if fo.i:
            st["i"] = 1
        if fo.u:
            st["u"] = 1
        if fo.sz:
            st["sz"] = float(fo.sz)
        col = rgb(fo.color)
        if col and col != "#000000":
            st["fg"] = col
        if fo.name:
            st["fn"] = fo.name
    al = c.alignment
    if al is not None:
        if al.horizontal:
            st["ha"] = al.horizontal
        if al.vertical:
            st["va"] = al.vertical
        if al.wrap_text:
            st["wr"] = 1
        if al.indent:
            st["in"] = int(al.indent)
    if c.number_format and c.number_format != "General":
        st["nf"] = c.number_format
    bd = c.border
    if bd is not None:
        b = {}
        for k, name in (("l", bd.left), ("r", bd.right), ("t", bd.top), ("b", bd.bottom)):
            v = side(name)
            if v:
                b[k] = v
        if b:
            st["bd"] = b
    return st


def export(path, out):
    wb_f = load_workbook(path)                    # cong thuc
    wb_v = load_workbook(path, data_only=True)    # gia tri da tinh
    styles, style_idx = [], {}
    sheets = {}
    for ws in wb_f.worksheets:
        sid = sheet_id(ws.title)
        if not sid:
            print("Bo qua tab:", ws.title)
            continue
        wv = wb_v[ws.title]
        max_r, max_c = ws.max_row, ws.max_column
        # do rong cot
        dflt = ws.sheet_format.defaultColWidth or 8.43
        widths = {ci: dflt for ci in range(1, max_c + 1)}
        for _, dim in ws.column_dimensions.items():
            if dim.width:
                for ci in range(dim.min, min(dim.max, max_c) + 1):
                    widths[ci] = dim.width
        cols = [round(widths[ci] * 7 + 5) for ci in range(1, max_c + 1)]
        dh = ws.sheet_format.defaultRowHeight or 15
        rows = []
        for r in range(1, max_r + 1):
            h = ws.row_dimensions[r].height if r in ws.row_dimensions and ws.row_dimensions[r].height else dh
            rows.append(round(h * 96 / 72))
        cells = {}
        for row in ws.iter_rows(min_row=1, max_row=max_r, max_col=max_c):
            for c in row:
                st = style_of(c)
                val = c.value
                has_val = val is not None
                if not has_val and not st:
                    continue
                key = json.dumps(st, sort_keys=True, ensure_ascii=False)
                if key not in style_idx:
                    style_idx[key] = len(styles)
                    styles.append(st)
                cell = {}
                if st:
                    cell["s"] = style_idx[key]
                if isinstance(val, str) and val.startswith("="):
                    cv = wv[c.coordinate].value
                    if isinstance(cv, (datetime, date)):
                        cv = to_excel(cv)
                    if "!" in val:
                        # cong thuc tham chieu TAB KHAC (vd SUMIF ... 'TỔNG HỢP'!...): web chua tinh duoc -> chi xuat GIA TRI da tinh
                        if cv is not None:
                            cell["v"] = cv
                    else:
                        cell["f"] = val
                        if cv is not None:
                            cell["v"] = cv
                elif isinstance(val, (datetime, date)):
                    cell["v"] = to_excel(val)
                elif isinstance(val, bool):
                    cell["v"] = int(val)
                elif has_val:
                    cell["v"] = val
                if c.hyperlink is not None:
                    if c.hyperlink.target:
                        cell["l"] = c.hyperlink.target
                    elif c.hyperlink.location:
                        il = internal_link(ws, c.hyperlink.location)
                        if il:
                            cell["l"] = il
                cells[c.coordinate] = cell
        fr = fc = 0
        if ws.freeze_panes:
            from openpyxl.utils.cell import coordinate_from_string, column_index_from_string
            colL, rowN = coordinate_from_string(ws.freeze_panes)
            fr, fc = rowN - 1, column_index_from_string(colL) - 1
        sheets[sid] = {
            "id": sid,
            "name": ws.title,
            "maxRow": max_r,
            "maxCol": max_c,
            "cols": cols,
            "rows": rows,
            "merges": sorted(str(m) for m in ws.merged_cells.ranges),
            "freeze": [fr, fc],
            "cells": cells,
        }
        print("%-22s %3d dong x %2d cot, %4d o, %d merge" % (ws.title, max_r, max_c, len(cells), len(ws.merged_cells.ranges)))
    data = {"version": 1, "exportedAt": datetime.now().isoformat(timespec="seconds"),
            "source": path.split("/")[-1], "styles": styles, "sheets": sheets}
    with open(out, "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, separators=(",", ":"))
    print("styles:", len(styles), "->", out)


if __name__ == "__main__":
    if len(sys.argv) != 3:
        sys.exit(__doc__)
    export(sys.argv[1], sys.argv[2])
