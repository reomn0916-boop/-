#!/usr/bin/env python3
"""並べ替え済みの CSV から工事写真帳（Excel、A4縦・1ページ3枚）を作る。

使い方:
    python3 make_photobook.py 並べ替え済み.csv 写真フォルダ -o 写真帳.xlsx \
        --koji "○○公園 桜伐採工事" [--pdf] [--copy-dir 提出用写真]

- 左に写真、右に説明欄（写真区分／工種／写真タイトル／撮影箇所）。
- 写真区分か工種が変わったら改ページする。
- 「要確認」が入っている行は写真帳に入れない。
- --pdf: LibreOffice で PDF にし、ページ数が想定どおりか（写真がはみ出していないか）確かめる。
- --copy-dir: 写真を「001_6-02_着手前_遠景.jpg」のような名前で並び順にコピーする。
"""
import argparse
import csv
import io
import os
import shutil
import subprocess
import sys
import tempfile

from openpyxl import Workbook
from openpyxl.drawing.image import Image as XLImage
from openpyxl.drawing.spreadsheet_drawing import AnchorMarker, OneCellAnchor
from openpyxl.drawing.xdr import XDRPositiveSize2D
from openpyxl.styles import Alignment, Border, Font, Side
from openpyxl.utils.units import pixels_to_EMU
from openpyxl.worksheet.pagebreak import Break
from PIL import Image, ImageOps

PER_PAGE = 3
LABELS = ["写真区分", "工種", "写真タイトル", "撮影箇所"]
# A4縦(842pt)から上下余白を引いた高さに3枚が必ず収まる寸法（1枚 246pt × 3 = 738pt）
ROW_PT = 57          # 説明欄1行の高さ。4行で写真1枚分
GAP_PT = 18          # 写真と写真の間
PHOTO_COL_W = 58     # 写真の列の幅（文字数）≒ 411px
LABEL_COL_W = 11
VALUE_COL_W = 24
PX_PER_PT = 96 / 72


def load_rows(path):
    with open(path, encoding="utf-8-sig", newline="") as f:
        rows = list(csv.DictReader(f))
    use = [r for r in rows if not (r.get("要確認") or "").strip()]
    return use, len(rows) - len(use)


def paginate(rows):
    """3枚ごと、または写真区分・工種が変わったところでページを分ける。"""
    pages, cur = [], []
    for r in rows:
        key = (r["写真区分"], r["工種"])
        if cur and (len(cur) == PER_PAGE or key != (cur[0]["写真区分"], cur[0]["工種"])):
            pages.append(cur)
            cur = []
        cur.append(r)
    if cur:
        pages.append(cur)
    return pages


def find_photo(folder, name):
    path = os.path.join(folder, name)
    if os.path.isfile(path):
        return path
    for root, _, files in os.walk(folder):  # サブフォルダにある場合
        if name in files:
            return os.path.join(root, name)
    return None


def photo_image(path, box_w, box_h):
    """向きを直し、枠に収まる大きさ（印刷に足りる2倍の解像度）に縮めた JPEG を返す。"""
    with Image.open(path) as im:
        im = ImageOps.exif_transpose(im).convert("RGB")
        scale = min(box_w / im.width, box_h / im.height)
        w, h = int(im.width * scale), int(im.height * scale)
        im = im.resize((w * 2, h * 2), Image.LANCZOS)
        buf = io.BytesIO()
        im.save(buf, "JPEG", quality=82)
    buf.seek(0)
    xl = XLImage(buf)
    xl.width, xl.height = w, h
    return xl, w, h


def build(rows, folder, out, koji):
    wb = Workbook()
    ws = wb.active
    ws.title = "写真帳"
    ws.column_dimensions["A"].width = PHOTO_COL_W
    ws.column_dimensions["B"].width = LABEL_COL_W
    ws.column_dimensions["C"].width = VALUE_COL_W

    ps = ws.page_setup
    ps.paperSize = ws.PAPERSIZE_A4
    ps.orientation = "portrait"
    ps.scale = 100
    ws.sheet_properties.pageSetUpPr.fitToPage = False
    ws.page_margins.left = ws.page_margins.right = 0.4
    ws.page_margins.top = ws.page_margins.bottom = 0.5
    ws.page_margins.header = ws.page_margins.footer = 0.2
    ws.print_options.horizontalCentered = True
    if koji:
        ws.oddHeader.center.text = koji
    ws.oddFooter.center.text = "&P / &N"

    box_w = int((PHOTO_COL_W * 7 + 5) - 10)          # 列幅(px)から少し余白
    box_h = int(ROW_PT * 4 * PX_PER_PT - 8)
    thin = Side(style="thin")
    border = Border(left=thin, right=thin, top=thin, bottom=thin)
    missing = []
    pages = paginate(rows)
    row = 1
    for p_index, page in enumerate(pages):
        for slot in range(PER_PAGE):
            for k in range(4):
                ws.row_dimensions[row + k].height = ROW_PT
            ws.row_dimensions[row + 4].height = GAP_PT
            if slot < len(page):
                r = page[slot]
                ws.merge_cells(start_row=row, start_column=1, end_row=row + 3, end_column=1)
                for k, label in enumerate(LABELS):
                    b = ws.cell(row=row + k, column=2, value=label)
                    v = ws.cell(row=row + k, column=3, value=r.get(label, ""))
                    b.font = Font(size=9)
                    v.font = Font(size=11)
                    b.alignment = Alignment(vertical="center", horizontal="center")
                    v.alignment = Alignment(vertical="center", wrap_text=True)
                    b.border = v.border = border
                for k in range(4):
                    ws.cell(row=row + k, column=1).border = border
                path = find_photo(folder, r["ファイル"])
                if path:
                    img, w, h = photo_image(path, box_w, box_h)
                    off_x = (box_w + 10 - w) // 2
                    off_y = (int(ROW_PT * 4 * PX_PER_PT) - h) // 2
                    marker = AnchorMarker(col=0, colOff=pixels_to_EMU(off_x),
                                          row=row - 1, rowOff=pixels_to_EMU(off_y))
                    img.anchor = OneCellAnchor(_from=marker, ext=XDRPositiveSize2D(
                        pixels_to_EMU(w), pixels_to_EMU(h)))
                    ws.add_image(img)
                else:
                    missing.append(r["ファイル"])
                    ws.cell(row=row, column=1, value=f"写真が見つからない: {r['ファイル']}")
            row += 5
        if p_index < len(pages) - 1:
            ws.row_breaks.append(Break(id=row - 1))
    ws.print_area = f"A1:C{row - 1}"
    wb.save(out)
    return len(pages), missing


def pdf_check(xlsx, expected):
    soffice = shutil.which("soffice") or shutil.which("libreoffice")
    if not soffice:
        return None, "LibreOffice がないため PDF の確認はしていません。"
    outdir = os.path.dirname(os.path.abspath(xlsx))
    with tempfile.TemporaryDirectory() as profile:
        subprocess.run([soffice, f"-env:UserInstallation=file://{profile}", "--headless",
                        "--convert-to", "pdf", "--outdir", outdir, xlsx],
                       check=True, capture_output=True, timeout=600)
    pdf = os.path.splitext(os.path.abspath(xlsx))[0] + ".pdf"
    with open(pdf, "rb") as f:
        data = f.read()
    import re
    pages = len(re.findall(rb"/Type\s*/Page[^s]", data))
    if pages == expected:
        return pdf, f"PDF {pages}ページ（想定どおり。写真のはみ出しなし）"
    return pdf, f"⚠ PDF が {pages}ページ（想定 {expected}ページ）。写真がはみ出している可能性があります。"


def copy_sorted(rows, folder, dest):
    os.makedirs(dest, exist_ok=True)
    width = max(3, len(str(len(rows))))
    for n, r in enumerate(rows, start=1):
        src = find_photo(folder, r["ファイル"])
        if not src:
            continue
        place = r.get("木番号") or f"{r.get('ホール', '')}H"
        parts = [str(n).zfill(width), place, r["写真区分"], r.get("カット", "")]
        if r["工種"] == "伐採根処理":
            parts.insert(2, "根処理")
        name = "_".join(p for p in parts if p) + os.path.splitext(src)[1].lower()
        shutil.copy2(src, os.path.join(dest, name))


def main():
    ap = argparse.ArgumentParser(description=__doc__,
                                 formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("csv", help="sort_check.py が出した並べ替え済み CSV")
    ap.add_argument("photos", help="写真のフォルダ")
    ap.add_argument("-o", "--out", default="写真帳.xlsx")
    ap.add_argument("--koji", default="", help="ページ上部に入れる工事名")
    ap.add_argument("--pdf", action="store_true", help="PDF も作ってページ数を確かめる")
    ap.add_argument("--copy-dir", help="並び順の名前で写真をコピーする先")
    a = ap.parse_args()

    rows, skipped = load_rows(a.csv)
    pages, missing = build(rows, a.photos, a.out, a.koji)
    print(f"写真帳: {a.out}（{len(rows)}枚、{pages}ページ）")
    if skipped:
        print(f"要確認のため入れなかった写真: {skipped}枚")
    if missing:
        print(f"⚠ フォルダに見つからない写真 {len(missing)}枚: {'、'.join(missing)}")
    if a.pdf:
        pdf, msg = pdf_check(a.out, pages)
        print(msg if not pdf else f"{pdf}\n{msg}")
    if a.copy_dir:
        copy_sorted(rows, a.photos, a.copy_dir)
        print(f"並び順に名前を付けた写真: {a.copy_dir}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
