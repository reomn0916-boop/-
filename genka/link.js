// 案件ボード（app/・web/）から書き出したファイルを、現場原価の原価の行に直す
import { num, yen, lineAmount } from './calc.js';

export const FORMAT = 'genka-link';

/** 案件ボードの勘定科目 → 現場原価の費目 */
export function himokuOf(category) {
  if (category === '材料費') return '材料費';
  if (category === '外注費') return '外注費';
  if (['燃料費', '車両費', '修繕費'].includes(category)) return '機械経費';
  return '経費';
}

/** ファイルの中身を確かめる。違えば Error */
export function readPayload(text) {
  let d;
  try { d = JSON.parse(text); } catch { throw new Error('ファイルが読めませんでした'); }
  if (!d || d.format !== FORMAT || !d.site || !d.site.srcId) throw new Error('案件ボードの「現場原価へ書き出す」で作ったファイルではありません');
  return { ...d, receipts: d.receipts || [], dailies: d.dailies || [] };
}

/**
 * 原価の行にする。各行に src（元のデータの印）が付く。
 * opt.laborPrice   … 自社の人工の単価（0 なら自社の人工は入れない）
 * opt.partnerPrice … 協力業者の人工の単価（0 なら入れない。請求書を経費で入れているなら二重になるので入れない）
 */
export function toCostRows(p, opt = {}) {
  const rows = [];
  for (const r of p.receipts) {
    const total = num(r.total);
    if (!total) continue;
    const hasTax = r.tax10 != null || r.tax8 != null;
    const amount = hasTax ? total - num(r.tax10) - num(r.tax8) : yen(total / 1.1);
    const notes = [r.kind, hasTax ? '' : '税額の記載なし→10%で税抜に', r.status === 'checked' ? '' : '経理未確認', r.memo].filter(Boolean);
    rows.push({ src: `rc:${r.id}`, date: r.date || '', himoku: himokuOf(r.category), vendor: r.vendor || '', name: r.items || r.category || r.kind || 'レシート', amount, note: notes.join('・') });
  }
  const lp = num(opt.laborPrice), pp = num(opt.partnerPrice);
  for (const d of p.dailies) {
    const self = (d.self || []).reduce((a, x) => a + num(x.count), 0);
    if (lp && self) rows.push({ src: `np:${d.id}:self`, date: d.date || '', himoku: '労務費', vendor: '自社', name: '人工（日報）', qty: self, unit: '人', price: lp, note: (d.self || []).map((x) => x.name).filter(Boolean).join('・') });
    if (pp) {
      for (const x of d.partners || []) {
        if (!num(x.count)) continue;
        rows.push({ src: `np:${d.id}:p:${x.company || x.trade}`, date: d.date || '', himoku: '外注費', vendor: x.company || '', name: `${x.trade ? x.trade + ' ' : ''}人工（日報）`, qty: num(x.count), unit: '人', price: pp, note: '' });
      }
    }
  }
  return rows;
}

const SYNC = ['date', 'vendor', 'name', 'qty', 'unit', 'price', 'amount'];
const isLinked = (c) => typeof c.src === 'string' && (c.src.startsWith('rc:') || c.src.startsWith('np:'));

/**
 * 今の原価と比べて、足す・直す・消す行を決める。
 * 工種・費目・備考は、取り込んだあとに現場で直すことがあるので上書きしない。
 */
export function plan(site, rows) {
  const have = new Map((site.costs || []).filter(isLinked).map((c) => [c.src, c]));
  const add = [], update = [];
  let same = 0;
  for (const r of rows) {
    const c = have.get(r.src);
    if (!c) { add.push(r); continue; }
    have.delete(r.src);
    const patch = {};
    for (const k of SYNC) {
      const a = r[k] ?? '', b = c[k] ?? '';
      if (String(a) !== String(b)) patch[k] = r[k] === undefined ? undefined : r[k];
    }
    if (Object.keys(patch).length) update.push({ row: c, patch }); else same++;
  }
  const remove = [...have.values()];
  const before = [...update.map((u) => lineAmount(u.row)), ...remove.map(lineAmount)].reduce((a, b) => a + b, 0);
  const after = [...add.map(lineAmount), ...update.map((u) => lineAmount({ ...u.row, ...u.patch }))].reduce((a, b) => a + b, 0);
  return { add, update, remove, same, delta: after - before };
}

/** plan を現場に当てる。新しい行の工種は kousyu、id は makeId で付ける */
export function apply(site, pl, kousyu, makeId) {
  for (const { row, patch } of pl.update) {
    for (const [k, v] of Object.entries(patch)) { if (v === undefined) delete row[k]; else row[k] = v; }
  }
  const gone = new Set(pl.remove);
  site.costs = (site.costs || []).filter((c) => !gone.has(c));
  for (const r of pl.add) site.costs.push({ id: makeId(), kousyu, ...r });
  return site;
}
