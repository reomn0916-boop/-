#!/usr/bin/env python3
"""伐採工事の写真分類表（CSV）を決まった順に並べ替え、抜け・重複・要確認を点検する。

使い方:
    python3 sort_check.py 分類表.csv -o 並べ替え済み.csv -r 点検結果.md

分類表の列（1行目は見出し）:
    ファイル, 木番号, ホール, 写真区分, 工種, カット, 写真タイトル, 撮影箇所, 要確認, 備考
    - 木番号: 6-12 など。作業状況（施工状況）の写真は空でよい（そのかわり ホール を入れる）。
    - ホール: 空なら木番号の先頭の数字から決める。
    - 写真区分: 着手前 / 施工状況 / 完成（作業状況・着工前・完了 などの言い方も読める）
    - 工種: 桜伐採 / 伐採根処理
    - カット: 遠景 / 近景 / 番号札 / 伐倒 / 搬出 / 集積・片付け
    - 写真タイトル・撮影箇所: 空なら自動で入れる。
    - 要確認: 判断できなかった理由を書く。空でない行は点検結果の「要確認」に載る。
"""
import argparse
import csv
import re
import sys
import unicodedata
from collections import Counter, defaultdict

COLUMNS = ["順番", "ファイル", "木番号", "ホール", "写真区分", "工種", "カット",
           "写真タイトル", "撮影箇所", "要確認", "備考"]

KUBUN_ALIASES = {
    "着手前": "着手前", "着工前": "着手前", "施工前": "着手前",
    "施工状況": "施工状況", "作業状況": "施工状況", "施工中": "施工状況",
    "完成": "完成", "完了": "完成", "竣工": "完成", "施工後": "完成",
}
KOUSHU_ALIASES = {
    "桜伐採": "桜伐採", "伐採": "桜伐採", "樹木伐採": "桜伐採",
    "伐採根処理": "伐採根処理", "根処理": "伐採根処理", "抜根": "伐採根処理",
}
CUT_ALIASES = {
    "遠景": "遠景", "切株遠景": "遠景", "全景": "遠景",
    "近景": "近景", "切株近景": "近景", "アップ": "近景",
    "番号札": "番号札", "番号札アップ": "番号札", "札": "番号札",
    "伐倒": "伐倒", "搬出": "搬出",
    "集積・片付け": "集積・片付け", "集積": "集積・片付け", "片付け": "集積・片付け",
    "集積片付け": "集積・片付け",
}

# 木1本の中の並び（工種, 写真区分, カット）→ 順位。作業状況は別扱い。
TREE_ORDER = [
    ("桜伐採", "着手前", "遠景"),
    ("桜伐採", "着手前", "近景"),
    ("桜伐採", "着手前", "番号札"),
    ("桜伐採", "完成", "遠景"),
    ("桜伐採", "完成", "近景"),
    ("桜伐採", "完成", "番号札"),
    ("伐採根処理", "*", "遠景"),
    ("伐採根処理", "*", "近景"),
    ("伐採根処理", "*", "番号札"),
]
WORK_ORDER = ["伐倒", "搬出", "集積・片付け"]

# 必ず揃っていてほしいカット
REQUIRED_TREE = [("桜伐採", "着手前", "遠景"), ("桜伐採", "着手前", "番号札"),
                 ("桜伐採", "完成", "遠景"), ("桜伐採", "完成", "近景"),
                 ("桜伐採", "完成", "番号札")]
ROOT_SET = [("伐採根処理", "遠景"), ("伐採根処理", "近景")]

TITLE = {
    ("桜伐採", "着手前", "遠景"): "伐採前 遠景",
    ("桜伐採", "着手前", "近景"): "伐採前 近景",
    ("桜伐採", "着手前", "番号札"): "伐採前 番号札確認",
    ("桜伐採", "完成", "遠景"): "伐採後 切株遠景",
    ("桜伐採", "完成", "近景"): "伐採後 切株近景",
    ("桜伐採", "完成", "番号札"): "伐採後 番号札確認",
    ("伐採根処理", "遠景"): "伐採根処理 ブルーシート養生 遠景",
    ("伐採根処理", "近景"): "伐採根処理 ブルーシート養生 近景",
    ("伐採根処理", "番号札"): "伐採根処理 番号札確認",
    ("施工状況", "伐倒"): "伐倒状況",
    ("施工状況", "搬出"): "搬出状況",
    ("施工状況", "集積・片付け"): "集積・片付け状況",
}


def clean(text):
    """全角英数を半角に、前後の空白を除く。"""
    return unicodedata.normalize("NFKC", (text or "")).strip()


def norm_tree(text):
    """'No.６－１２' '6ー12' '6_12' などを '6-12' にそろえる。"""
    t = clean(text)
    t = re.sub(r"(?i)^no\.?\s*", "", t)
    t = re.sub(r"[‐‑‒–—―−ーｰ_~〜/・\s]+", "-", t)
    m = re.fullmatch(r"(\d+)-(\d+)([A-Za-z]?)", t)
    return f"{int(m.group(1))}-{int(m.group(2))}{m.group(3)}" if m else t


def tree_key(tree):
    """6-2 < 6-9 < 6-12 となるよう数字として比べる。読めない番号は最後。"""
    m = re.fullmatch(r"(\d+)-(\d+)([A-Za-z]?)", tree)
    return (0, int(m.group(1)), int(m.group(2)), m.group(3)) if m else (1, 0, 0, tree)


def fix_hall_typo(text, fixes, where):
    """「○番ボール」などの打ち間違いを「○番ホール」に直し、直した箇所を記録する。"""
    new = re.sub(r"(\d+)\s*番?\s*(ボール|ホ－ル|ホ一ル|ほーる)", r"\1番ホール", text)
    if new != text:
        fixes.append(f"{where}: 「{text}」→「{new}」")
    return new


def load(path):
    with open(path, encoding="utf-8-sig", newline="") as f:
        return list(csv.DictReader(f))


def normalize_rows(rows):
    fixes, problems, out = [], [], []
    for i, raw in enumerate(rows, start=2):
        r = {c: clean(raw.get(c, "")) for c in COLUMNS}
        where = f"{i}行目（{r['ファイル'] or 'ファイル名なし'}）"
        r["木番号"] = norm_tree(r["木番号"])
        for col in ("ホール", "撮影箇所", "写真タイトル", "備考"):
            r[col] = fix_hall_typo(r[col], fixes, f"{where} {col}")
        r["写真区分"] = KUBUN_ALIASES.get(r["写真区分"], r["写真区分"])
        r["工種"] = KOUSHU_ALIASES.get(r["工種"], r["工種"])
        r["カット"] = CUT_ALIASES.get(r["カット"].replace(" ", ""), r["カット"])

        hall = re.sub(r"\D", "", r["ホール"])
        if not hall and re.match(r"\d+-", r["木番号"]):
            hall = r["木番号"].split("-")[0]
        r["ホール"] = str(int(hall)) if hall else ""

        reasons = []
        if r["写真区分"] not in ("着手前", "施工状況", "完成"):
            reasons.append(f"写真区分が不明（{r['写真区分'] or '空'}）")
        if r["工種"] not in ("桜伐採", "伐採根処理"):
            reasons.append(f"工種が不明（{r['工種'] or '空'}）")
        if r["写真区分"] == "施工状況":
            if not r["ホール"]:
                reasons.append("作業状況なのにホール番号がない")
            if r["カット"] not in WORK_ORDER:
                reasons.append(f"作業状況のカットが不明（{r['カット'] or '空'}）")
        else:
            if not re.fullmatch(r"\d+-\d+[A-Za-z]?", r["木番号"]):
                reasons.append(f"木番号が読めない（{r['木番号'] or '空'}）")
            if r["カット"] not in ("遠景", "近景", "番号札"):
                reasons.append(f"カットが不明（{r['カット'] or '空'}）")
        if reasons:
            r["要確認"] = "／".join(filter(None, [r["要確認"]] + reasons))
        if r["要確認"]:
            problems.append(f"{where}: {r['要確認']}")

        if not r["写真タイトル"]:
            if r["写真区分"] == "施工状況":
                r["写真タイトル"] = TITLE.get(("施工状況", r["カット"]), "")
            elif r["工種"] == "伐採根処理":
                r["写真タイトル"] = TITLE.get(("伐採根処理", r["カット"]), "")
            else:
                r["写真タイトル"] = TITLE.get((r["工種"], r["写真区分"], r["カット"]), "")
        if not r["撮影箇所"]:
            r["撮影箇所"] = (f"{r['ホール']}番ホール" if r["写真区分"] == "施工状況"
                          else r["木番号"])
        out.append(r)
    return out, fixes, problems


def tree_rank(r):
    for n, (k, kb, cut) in enumerate(TREE_ORDER):
        if r["工種"] == k and (kb == "*" or r["写真区分"] == kb) and r["カット"] == cut:
            return n
    return len(TREE_ORDER)


def sort_rows(rows):
    """要確認の行は並べ替えに入れず、最後にまとめる。"""
    ok = [r for r in rows if not r["要確認"]]
    pending = [r for r in rows if r["要確認"]]
    work = defaultdict(list)
    trees = defaultdict(lambda: defaultdict(list))
    for r in ok:
        if r["写真区分"] == "施工状況":
            work[r["ホール"]].append(r)
        else:
            trees[r["ホール"]][r["木番号"]].append(r)

    result = []
    halls = sorted(set(work) | set(trees), key=lambda h: int(h))
    for h in halls:
        tree_list = sorted(trees[h], key=tree_key)
        work_rows = sorted(work[h], key=lambda r: (WORK_ORDER.index(r["カット"]), r["ファイル"]))
        if not tree_list:  # 木の写真がないホールは作業状況だけ並べる
            result += work_rows
        for n, t in enumerate(tree_list):
            photos = sorted(trees[h][t], key=lambda r: (tree_rank(r), r["ファイル"]))
            before = [p for p in photos if p["工種"] == "桜伐採" and p["写真区分"] == "着手前"]
            after = [p for p in photos if p not in before]
            result += before
            if n == 0:  # 作業状況はホールの最初の木の着手前の直後に1回だけ
                result += work_rows
            result += after
    for n, r in enumerate(result, start=1):
        r["順番"] = str(n)
    return result, pending, trees, work


def check(trees, work):
    missing, dupes, no_root = [], [], []
    for h in sorted(trees, key=int):
        for t in sorted(trees[h], key=tree_key):
            photos = trees[h][t]
            have = Counter((p["工種"], p["写真区分"], p["カット"]) for p in photos)
            root = Counter(p["カット"] for p in photos if p["工種"] == "伐採根処理")
            lack = [f"{kb}{cut}" for (k, kb, cut) in REQUIRED_TREE if not have[(k, kb, cut)]]
            if root:
                lack += [f"根処理{cut}" for (_, cut) in ROOT_SET if not root[cut]]
            else:
                no_root.append(t)
            if lack:
                missing.append(f"{t}: {'、'.join(lack)} がない")
            for key, c in have.items():
                if c > 1 and key[0] == "桜伐採":
                    files = [p["ファイル"] for p in photos
                             if (p["工種"], p["写真区分"], p["カット"]) == key]
                    dupes.append(f"{t} {key[1]}{key[2]}: {c}枚（{'、'.join(files)}）")
            for cut, c in root.items():
                if c > 1:
                    files = [p["ファイル"] for p in photos
                             if p["工種"] == "伐採根処理" and p["カット"] == cut]
                    dupes.append(f"{t} 根処理{cut}: {c}枚（{'、'.join(files)}）")
    for h in sorted(set(trees) | set(work), key=int):
        cuts = {r["カット"] for r in work.get(h, [])}
        lack = [c for c in WORK_ORDER if c not in cuts]
        if lack:
            missing.append(f"{h}番ホール 作業状況: {'、'.join(lack)} がない")
    return missing, dupes, no_root


def write_csv(path, rows):
    with open(path, "w", encoding="utf-8-sig", newline="") as f:
        w = csv.DictWriter(f, fieldnames=COLUMNS, extrasaction="ignore")
        w.writeheader()
        w.writerows(rows)


def section(title, items, empty="なし"):
    lines = [f"## {title}（{len(items)}件）"]
    lines += [f"- {x}" for x in items] or [f"- {empty}"]
    return "\n".join(lines)


def main():
    ap = argparse.ArgumentParser(description=__doc__,
                                 formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("csv", help="分類表 CSV")
    ap.add_argument("-o", "--out", default="並べ替え済み.csv")
    ap.add_argument("-r", "--report", default="点検結果.md")
    a = ap.parse_args()

    rows, fixes, problems = normalize_rows(load(a.csv))
    result, pending, trees, work = sort_rows(rows)
    missing, dupes, no_root = check(trees, work)
    write_csv(a.out, result + pending)

    halls = sorted(set(trees) | set(work), key=int)
    report = "\n\n".join([
        "# 写真の点検結果",
        f"- 写真 {len(rows)}枚（並べ替え済み {len(result)}枚、要確認 {len(pending)}枚）\n"
        f"- ホール {len(halls)}か所（{'、'.join(h + '番' for h in halls)}）、"
        f"木 {sum(len(v) for v in trees.values())}本",
        section("要確認（並べ替えに入れていない写真）", problems),
        section("足りない写真", missing),
        section("同じカットが複数ある写真（どれを使うか選ぶ）", dupes),
        section("伐採根処理の写真がない木（処理しない木なら問題なし）", no_root),
        section("表記を直した箇所", fixes),
    ]) + "\n"
    with open(a.report, "w", encoding="utf-8") as f:
        f.write(report)
    print(report)
    return 0


if __name__ == "__main__":
    sys.exit(main())
