// 記入する人を楽にする手助け（画面に依存しない。経費の一覧を受け取るのでテストしやすい）
// - 支払先ごとの記憶: 前回の科目・登録番号（インボイス）を、空の欄にだけ入れる
// - 内容・目的の候補、飲食の相手先の候補、よく使う区間（運賃・距離）
// - 会社のルールで必須の欄と、足りないところ
import { payeeKey, checkInvoiceNo } from './parse.js';
import { asPolicy } from './policy.js';

const done = (e) => !!e && e.status !== 'draft';
const stamp = (e) => e.updated || e.created || 0;
const byNew = (a, b) => stamp(b) - stamp(a);
const norm = (s) => String(s ?? '').normalize('NFKC').replace(/\s+/g, '').toLowerCase();
const FOOD = ['会議費', '接待交際費'];
export const isFood = (cat) => FOOD.includes(cat);

// 支払先が同じか。「コメリ」と「コメリ 新潟店」のように、3 文字以上の名前で始まるものも同じとみなす
export function samePayee(a, b) {
  const x = payeeKey(a); const y = payeeKey(b);
  if (!x || !y) return false;
  if (x === y) return true;
  const [s, l] = x.length <= y.length ? [x, y] : [y, x];
  return s.length >= 3 && l.startsWith(s);
}

// 同じ支払先の、これまでの経費から分かること
// 登録番号は「名前がまったく同じ」支払先からだけ使う（チェーン店の別会社を取りちがえないため）
export function payeeMemory(list, payee, { exclude = '' } = {}) {
  const k = payeeKey(payee);
  if (!k) return null;
  const all = (list || []).filter((e) => done(e) && e.payee && e.id !== exclude);
  let same = all.filter((e) => payeeKey(e.payee) === k);
  const exact = same.length > 0;
  if (!exact) same = all.filter((e) => samePayee(e.payee, payee));
  if (!same.length) return null;
  same.sort(byNew);
  const first = (pick) => { for (const e of same) { const v = pick(e); if (v) return { v, e }; } return null; };
  const inv = exact ? first((e) => ((e.kind || 'receipt') === 'receipt' && checkInvoiceNo(e.invoiceNo) ? e.invoiceNo : '')) : null;
  const cat = first((e) => e.category);
  return { count: same.length, exact, category: cat ? cat.v : '', invoiceNo: inv ? inv.v : '', invoiceDate: inv ? inv.e.date || '' : '', last: same[0] };
}

// 支払先の記憶で、空の欄だけを埋める（自分で触った欄・読み取りで入った欄は変えない）
// 戻り値: 入れた欄の名前。入れた欄は target.fromMemory に残す（画面で「前回の番号です」と知らせるため）
// refresh: 支払先を打ち直したとき。前に記憶から入れた登録番号を、いったん外してから入れ直す
export function fillFromMemory(target, list, { touched = null, refresh = false } = {}) {
  if (!target) return [];
  const free = (k) => !(touched && touched.has(k));
  const filled = [];
  if (refresh && (target.fromMemory || []).includes('invoiceNo') && free('invoiceNo')) {
    target.invoiceNo = ''; target.fromMemory = target.fromMemory.filter((k) => k !== 'invoiceNo'); filled.push('invoiceNo');
  }
  const m = target.payee ? payeeMemory(list, target.payee, { exclude: target.id }) : null;
  if (!m) return filled;
  if (m.category && !target.category && free('category')) { target.category = m.category; filled.push('category'); }
  if (m.invoiceNo && (target.kind || 'receipt') === 'receipt' && !target.invoiceNo && free('invoiceNo')) {
    target.invoiceNo = m.invoiceNo; if (!filled.includes('invoiceNo')) filled.push('invoiceNo');
    target.fromMemory = [...new Set([...(target.fromMemory || []), 'invoiceNo'])];
  }
  if (filled.includes('category')) target.fromMemory = [...new Set([...(target.fromMemory || []), 'category'])];
  return filled;
}

// 内容・目的のたたき台（使ったことがないときの候補）
export const MEMO_HINTS = {
  消耗品費: ['養生テープ・軍手', '現場で使う消耗品', '工具・金物', '文房具'],
  旅費交通費: ['現場への移動', '打合せへの移動', '出張'],
  車両費: ['社用車のガソリン', '現場の駐車場', '高速道路'],
  会議費: ['打合せ（飲食）', '施主と打合せ'],
  接待交際費: ['取引先と会食', '手土産'],
  通信費: ['携帯電話の料金', '切手・郵送'],
  荷造運賃: ['資材の送料', '書類の郵送'],
  新聞図書費: ['技術書', '業界紙'],
  租税公課: ['収入印紙', '証明書の手数料'],
  支払手数料: ['振込手数料'],
  福利厚生費: ['現場の飲み物（差し入れ）', '休憩用のお茶'],
};

// 内容・目的の候補: 同じ支払先 → 同じ科目 → 最近使ったもの、の順。新しく、よく使うものほど上
export function memoSuggestions(list, { payee = '', category = '', kind = 'receipt', memo = '', id = '' } = {}, limit = 6, now = Date.now()) {
  const score = new Map();
  const add = (m, s) => { const t = String(m || '').trim(); if (!t || t.length > 40) return; score.set(t, (score.get(t) || 0) + s); };
  for (const e of list || []) {
    if (!done(e) || !e.memo || e.id === id) continue;
    const age = Math.max(0, (now - stamp(e)) / 86400000);
    const fresh = 1 / (1 + age / 30);
    let s = 0.15;
    if (payee && samePayee(e.payee, payee)) s += 6;
    if (category && e.category === category) s += 3;
    if ((e.kind || 'receipt') === kind) s += 0.3;
    add(e.memo, s * (0.5 + fresh));
  }
  for (const m of MEMO_HINTS[category] || []) if (!score.has(m)) score.set(m, 0.01);
  const cur = String(memo || '').trim();
  return [...score.entries()].filter(([m]) => m !== cur).sort((a, b) => b[1] - a[1]).slice(0, limit).map(([m]) => m);
}

// 飲食の相手先の候補（新しい順・同じものは 1 つ）
export function guestSuggestions(list, limit = 6, { except = '' } = {}) {
  const seen = new Set(); const out = [];
  for (const e of [...(list || [])].filter((x) => done(x) && isFood(x.category) && (x.guests || '').trim()).sort(byNew)) {
    const g = e.guests.trim();
    if (seen.has(g) || g === except) continue;
    seen.add(g); out.push(g);
    if (out.length >= limit) break;
  }
  return out;
}

// 区間の記憶: 同じ区間（逆向きも）の前回の運賃・距離
export function routeMemory(list, kind, from, to, { exclude = '' } = {}) {
  const f = norm(from); const t = norm(to);
  if (!f || !t) return null;
  const hit = [...(list || [])].filter((e) => done(e) && e.kind === kind && e.route && e.id !== exclude).sort(byNew)
    .find((e) => (norm(e.route.from) === f && norm(e.route.to) === t) || (norm(e.route.from) === t && norm(e.route.to) === f));
  return hit ? { fare: hit.fare ?? null, km: hit.km ?? null, rate: hit.rate ?? null, round: !!hit.route.round, payee: hit.payee || '', date: hit.date || '' } : null;
}

// よく使う区間（新しい順・同じ区間は 1 つ）。ボタン 1 回で区間と運賃・距離が入る
export function recentRoutes(list, kind, limit = 4) {
  const seen = new Set(); const out = [];
  for (const e of [...(list || [])].filter((x) => done(x) && x.kind === kind && x.route && x.route.from && x.route.to).sort(byNew)) {
    const key = [norm(e.route.from), norm(e.route.to)].sort().join('|');
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ from: e.route.from, to: e.route.to, round: !!e.route.round, fare: e.fare ?? null, km: e.km ?? null, rate: e.rate ?? null, payee: e.payee || '' });
    if (out.length >= limit) break;
  }
  return out;
}

// 会社のルールで必ず書く欄
export const FIELD_NAME = { memo: '内容・目的', site: '現場', people: '人数', guests: '相手先' };
export function requiredFields(policy, e) {
  const p = asPolicy(policy); const out = new Set();
  if (!p || !e) return out;
  const kind = e.kind || 'receipt';
  if (p.requireMemo && kind === 'receipt') out.add('memo');
  if (p.requireSite) out.add('site');
  if (p.requireGuests && isFood(e.category)) { out.add('people'); out.add('guests'); }
  return out;
}
// 必ず書く欄のうち、まだ空のもの（['memo', 'site'] など）
export function missingFields(policy, e) {
  const req = requiredFields(policy, e);
  return [...req].filter((k) => (k === 'people' ? !e.people : !String(e[k] ?? '').trim()));
}
export const missingText = (keys) => keys.map((k) => FIELD_NAME[k] || k).join('・');
