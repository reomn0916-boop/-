// 現場原価：計算（画面から切り離した純粋な関数。tests/calc.test.mjs で確かめる）

export const HIMOKU = ['材料費', '労務費', '外注費', '機械経費', '経費'];

/** 数値に直す（"1,234" や全角数字も受け付ける）。読めなければ 0 */
export function num(v) {
  if (typeof v === 'number') return Number.isFinite(v) ? v : 0;
  if (v == null) return 0;
  const s = String(v).replace(/[０-９．－]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0)).replace(/[,，円¥\s]/g, '');
  const n = Number(s);
  return Number.isFinite(n) ? n : 0;
}

/** 円に丸める（0.5 は切り上げ。負の値は絶対値で丸める） */
export const yen = (v) => Math.sign(v) * Math.round(Math.abs(v));

/** 予算行・原価行の金額。金額欄があればそれ、なければ 数量×単価 */
export function lineAmount(l) {
  if (l.amount !== undefined && l.amount !== null && l.amount !== '') return yen(num(l.amount));
  return yen(num(l.qty) * num(l.price));
}

const sum = (arr, f) => arr.reduce((a, x) => a + f(x), 0);
export const budgetTotal = (site) => sum(site.budget || [], lineAmount);
export const costTotal = (site) => sum(site.costs || [], lineAmount);

/** 工種がまだ決まっていない行（案件ボードから取り込んだ直後など） */
export const UNASSIGNED = '未振分';
export const isUnassigned = (k) => !k || k === UNASSIGNED || k === '（工種なし）';

/** 割合（分母 0 は null） */
export const ratio = (a, b) => (b ? a / b : null);

/** 集計のキー */
export function keyOf(line, by) {
  if (by === 'himoku') return line.himoku || '経費';
  if (by === 'both') return `${line.kousyu || '（工種なし）'}｜${line.himoku || '経費'}`;
  return line.kousyu || '（工種なし）';
}

/**
 * 予実対比の行を作る。
 * forecast: { [キー]: 残りの見込み額 } … 入っていなければ「予算の残り（マイナスは 0）」を見込みとする
 * 戻り値の各行: key, budget, actual, rest(予算−実績), rate(実績/予算), remain(残見込), final(着地予想), diff(予算−着地)
 */
export function compare(site, by = 'kousyu') {
  const order = [];
  const map = new Map();
  const get = (k) => {
    if (!map.has(k)) { map.set(k, { key: k, budget: 0, actual: 0 }); order.push(k); }
    return map.get(k);
  };
  if (by === 'himoku') HIMOKU.forEach(get);
  for (const l of site.budget || []) get(keyOf(l, by)).budget += lineAmount(l);
  for (const l of site.costs || []) get(keyOf(l, by)).actual += lineAmount(l);
  const fc = (by === 'kousyu' && site.forecast) || {};
  const rows = order.map((k) => {
    const r = map.get(k);
    const rest = r.budget - r.actual;
    const manual = fc[k] !== undefined && fc[k] !== null && fc[k] !== '';
    const remain = manual ? num(fc[k]) : Math.max(rest, 0);
    const final = r.actual + remain;
    return { ...r, rest, rate: ratio(r.actual, r.budget), remain, manual, final, diff: r.budget - final };
  }).filter((r) => by !== 'himoku' || r.budget || r.actual);
  return rows;
}

/** 最新の出来高率（%）。なければ null */
export function latestProgress(site) {
  const p = (site.progress || []).filter((x) => x.month && x.rate !== '' && x.rate != null)
    .sort((a, b) => a.month.localeCompare(b.month));
  return p.length ? num(p[p.length - 1].rate) : null;
}

/** 現場のまとめ */
export function summary(site, opt = {}) {
  const warnRate = opt.warnRate ?? 90;
  const contract = num(site.contract);
  const budget = budgetTotal(site);
  const actual = costTotal(site);
  const rows = compare(site, 'kousyu');
  const final = rows.reduce((a, r) => a + r.final, 0);
  const progress = latestProgress(site);
  const consumption = ratio(actual, budget);
  const s = {
    contract, budget, actual, final,
    plannedProfit: contract - budget,
    plannedProfitRate: ratio(contract - budget, contract),
    consumption,
    rest: budget - actual,
    forecastProfit: contract - final,
    forecastProfitRate: ratio(contract - final, contract),
    progress,
    alerts: [],
  };
  // 工種の中で費目ごとに見る（労務費の超過が機械経費の余りで隠れないように）
  const over = compare(site, 'both').filter((r) => r.budget > 0 && r.actual > r.budget);
  const noBudget = rows.filter((r) => r.budget === 0 && r.actual > 0 && !isUnassigned(r.key));
  const un = (site.costs || []).filter((c) => isUnassigned(c.kousyu));
  if (budget && actual > budget) s.alerts.push({ level: 'bad', text: `予算を ${fmt(actual - budget)} 円超えています` });
  else if (consumption != null && consumption * 100 >= warnRate) s.alerts.push({ level: 'warn', text: `予算の ${pct(consumption)} を使っています` });
  if (over.length) s.alerts.push({ level: 'bad', text: `予算超過：${over.map((r) => r.key).join('、')}` });
  if (un.length) s.alerts.push({ level: 'warn', text: `工種が未振分の原価が ${un.length} 件（${fmt(un.reduce((a, c) => a + lineAmount(c), 0))} 円）あります。「原価入力」でまとめて振り分けられます` });
  if (noBudget.length) s.alerts.push({ level: 'warn', text: `予算のない工種に原価：${noBudget.map((r) => r.key).join('、')}` });
  if (progress != null && consumption != null && consumption * 100 - progress >= 10) {
    s.alerts.push({ level: 'warn', text: `原価が出来高より先に進んでいます（原価 ${pct(consumption)}／出来高 ${progress}%）` });
  }
  if (contract && final > contract) s.alerts.push({ level: 'bad', text: `このままだと赤字の見込み（${fmt(contract - final)} 円）` });
  if (contract && budget > contract) s.alerts.push({ level: 'warn', text: '実行予算が請負金額より大きくなっています' });
  return s;
}

/** 月別の原価（YYYY-MM 順）と累計 */
export function monthly(site) {
  const m = new Map();
  for (const l of site.costs || []) {
    const k = String(l.date || '').slice(0, 7) || '日付なし';
    m.set(k, (m.get(k) || 0) + lineAmount(l));
  }
  let cum = 0;
  return [...m.keys()].sort().map((k) => { cum += m.get(k); return { month: k, amount: m.get(k), cum }; });
}

/* ---------- 表示用 ---------- */
export const fmt = (v) => (v == null ? '—' : yen(v).toLocaleString('ja-JP'));
export const pct = (r, d = 1) => (r == null ? '—' : `${(r * 100).toFixed(d)}%`);

/* ---------- CSV ---------- */
export function toCSV(rows) {
  const q = (v) => {
    const s = v == null ? '' : String(v);
    return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return '﻿' + rows.map((r) => r.map(q).join(',')).join('\r\n') + '\r\n';
}

export function parseCSV(text) {
  text = String(text).replace(/^﻿/, '');
  const rows = []; let row = []; let f = ''; let q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"') { if (text[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += c;
    } else if (c === '"') q = true;
    else if (c === ',') { row.push(f); f = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(f); f = ''; rows.push(row); row = [];
    } else f += c;
  }
  if (f !== '' || row.length) { row.push(f); rows.push(row); }
  return rows.filter((r) => r.some((x) => x.trim() !== ''));
}

export const BUDGET_COLS = ['工種', '費目', '名称', '規格', '数量', '単位', '単価', '金額', '備考'];
export const COST_COLS = ['日付', '工種', '費目', '支払先', '内容', '数量', '単位', '単価', '金額', '備考'];
const FIELD = { 工種: 'kousyu', 費目: 'himoku', 名称: 'name', 内容: 'name', 規格: 'spec', 数量: 'qty', 単位: 'unit', 単価: 'price', 金額: 'amount', 備考: 'note', 日付: 'date', 支払先: 'vendor' };

/** CSV（1行目が見出し）を行オブジェクトにする。見出しの並びは自由。金額が空なら数量×単価 */
export function rowsFromCSV(text) {
  const rows = parseCSV(text);
  if (!rows.length) return [];
  const head = rows[0].map((h) => FIELD[h.trim()] || null);
  if (!head.some(Boolean)) throw new Error('1行目に「工種」「金額」などの見出しがありません');
  return rows.slice(1).map((r) => {
    const o = {};
    head.forEach((k, i) => { if (k) o[k] = (r[i] ?? '').trim(); });
    for (const k of ['qty', 'price', 'amount']) if (o[k] !== undefined && o[k] !== '') o[k] = num(o[k]);
    if (o.amount === '') delete o.amount;
    if (o.himoku && !HIMOKU.includes(o.himoku)) o.himoku = guessHimoku(o.himoku);
    if (o.date) o.date = normDate(o.date);
    return o;
  });
}

export function guessHimoku(s) {
  s = String(s || '');
  if (/材/.test(s)) return '材料費';
  if (/労|人工/.test(s)) return '労務費';
  if (/外注|協力/.test(s)) return '外注費';
  if (/機|重機|リース/.test(s)) return '機械経費';
  return '経費';
}

/** 2026/1/5 や 2026.01.05 を 2026-01-05 に */
export function normDate(s) {
  const m = String(s).trim().match(/^(\d{4})[-/.年](\d{1,2})[-/.月](\d{1,2})/);
  return m ? `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}` : String(s).trim();
}
