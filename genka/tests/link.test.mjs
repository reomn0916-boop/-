import test from 'node:test';
import assert from 'node:assert/strict';
import * as L from '../link.js';
import { costTotal } from '../calc.js';

const payload = () => L.readPayload(JSON.stringify({
  format: 'genka-link', version: 1,
  site: { srcId: 't1', title: '側溝工事' },
  receipts: [
    { id: 'r1', date: '2026-12-01', category: '材料費', vendor: '建材店', items: '砕石', total: 11000, tax10: 1000, status: 'checked' },
    { id: 'r2', date: '2026-12-02', category: '燃料費', vendor: 'GS', total: 5500 },               // 税額なし → 5000
    { id: 'r3', date: '2026-12-03', category: '雑費', total: 0 },                                  // 0 円は入れない
  ],
  dailies: [
    { id: '2026-12-01_t1', date: '2026-12-01', self: [{ name: '山田', count: 1 }, { name: '佐藤', count: 1 }], partners: [{ company: '○○組', trade: '型枠', count: 3 }] },
    { id: '2026-12-02_t1', date: '2026-12-02', self: [], partners: [] },
  ],
}));

test('ファイルの確かめ', () => {
  assert.throws(() => L.readPayload('{}'), /書き出す/);
  assert.throws(() => L.readPayload('x'), /読めません/);
});

test('勘定科目 → 費目', () => {
  assert.equal(L.himokuOf('燃料費'), '機械経費');
  assert.equal(L.himokuOf('消耗品費'), '経費');
});

test('原価の行にする', () => {
  const rows = L.toCostRows(payload(), { laborPrice: 20000 });
  assert.deepEqual(rows.map((r) => r.src), ['rc:r1', 'rc:r2', 'np:2026-12-01_t1:self']);
  assert.equal(rows[0].amount, 10000);
  assert.equal(rows[1].amount, 5000);
  assert.match(rows[1].note, /10%で税抜/);
  assert.match(rows[1].note, /経理未確認/);
  assert.equal(rows[2].qty, 2);
  const withP = L.toCostRows(payload(), { laborPrice: 20000, partnerPrice: 30000 });
  assert.equal(withP.length, 4);
  assert.equal(withP[3].vendor, '○○組');
  assert.equal(L.toCostRows(payload(), {}).length, 2); // 単価なしなら人工は入れない
});

test('取り込み → 再取り込みで重ならない・直したところは残す', () => {
  const site = { costs: [{ id: 'mine', amount: 777 }] };
  let n = 0; const id = () => `n${++n}`;
  const p1 = L.plan(site, L.toCostRows(payload(), { laborPrice: 20000 }));
  assert.equal(p1.add.length, 3); assert.equal(p1.delta, 10000 + 5000 + 40000);
  L.apply(site, p1, '未振分', id);
  assert.equal(costTotal(site), 777 + 55000);

  // 現場で工種を直す
  site.costs.find((c) => c.src === 'rc:r1').kousyu = '側溝工';
  // 2回目：同じ中身
  const p2 = L.plan(site, L.toCostRows(payload(), { laborPrice: 20000 }));
  assert.deepEqual([p2.add.length, p2.update.length, p2.remove.length, p2.same], [0, 0, 0, 3]);

  // 3回目：金額が変わり、レシートが1枚消えた
  const pl = payload();
  pl.receipts[0].total = 22000; pl.receipts[0].tax10 = 2000; pl.receipts.splice(1, 1);
  const p3 = L.plan(site, L.toCostRows(pl, { laborPrice: 20000 }));
  assert.deepEqual([p3.add.length, p3.update.length, p3.remove.length], [0, 1, 1]);
  assert.equal(p3.delta, 10000 - 5000);
  L.apply(site, p3, '未振分', id);
  const r1 = site.costs.find((c) => c.src === 'rc:r1');
  assert.equal(r1.amount, 20000);
  assert.equal(r1.kousyu, '側溝工');
  assert.ok(site.costs.some((c) => c.id === 'mine'));
  assert.equal(costTotal(site), 777 + 20000 + 40000);
});
