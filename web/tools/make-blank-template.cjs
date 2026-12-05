// 現場報告ブックの雛形から、見本の入力値を消した「空の雛形」を作る（式・書式・入力規則は残す）
//   node tools/make-blank-template.cjs <元の雛形.xlsx> <出力先.xlsx>
const ExcelJS = require("exceljs");
const COLS = s => s.split("");
(async () => {
  const [src, dst] = process.argv.slice(2);
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(src);
  const clear = (sheet, addrs) => { const ws = wb.getWorksheet(sheet); for (const a of addrs) ws.getCell(a).value = null; };
  const grid = (cols, r0, r1) => { const out = []; for (let r = r0; r <= r1; r++) for (const c of cols) out.push(c + r); return out; };
  clear("現場データ", ["H3", "J3", "B6", "B7", "B8", "B9", "B10", "B11", "E11", "H11", "B17", "B18", "B19", "B20", "B21",
    ...grid(COLS("ABCDEFI"), 27, 36), ...grid(COLS("ABDEFGI"), 40, 54)]);
  clear("是正・追加台帳", grid(COLS("ABCDEFGHIJKLMNOPQS"), 5, 104));
  clear("見積フロー", grid(COLS("ACDEFGHIJKLMN"), 20, 119));
  clear("見積内訳", ["B4", "B5", "B7", "B8", ...grid(COLS("BCDEFH"), 12, 23)]);
  clear("提出②完了報告", ["B2", "B5", "D5", "B13", "B29", "E29"]);
  clear("写真アルバム", ["B4", ...[20, 37, 54].flatMap(r => grid(["B", "E"], r, r + 3))]);
  // 見本の計算結果（キャッシュ）を消し、開いたときに必ず計算し直させる
  wb.eachSheet(ws => ws.eachRow({ includeEmpty: false }, row => row.eachCell({ includeEmpty: false }, cell => {
    if (cell.type === ExcelJS.ValueType.Formula && !cell.value.sharedFormula) cell.value = { formula: cell.value.formula };
  })));
  wb.calcProperties.fullCalcOnLoad = true;
  await wb.xlsx.writeFile(dst);
  console.log("空の雛形を作りました:", dst);
})();
