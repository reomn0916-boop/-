// node --test genka/tests
import test from 'node:test';
import assert from 'node:assert/strict';
import * as C from '../calc.js';

const site = {
  contract: 10000000,
  budget: [
    { kousyu: '土工', himoku: '労務費', qty: 10, price: 25000 },          // 250,000
    { kousyu: '土工', himoku: '機械経費', amount: 300000 },
    { kousyu: '型枠工', himoku: '外注費', qty: 120.5, price: 4800 },      // 578,400
  ],
  costs: [
    { date: '2026-11-03', kousyu: '土工', himoku: '労務費', qty: 12, price: 25000 }, // 300,000（超過）
    { date: '2026-12-01', kousyu: '型枠工', himoku: '外注費', amount: '200,000' },
    { date: '2026-12-10', kousyu: '仮設', himoku: '経費', amount: 50000 },
  ],
  forecast: { 型枠工: 400000 },
  progress: [{ month: '2026-11', rate: 20 }, { month: '2026-12', rate: 30 }],
};

test('num は全角・カンマ・円を読む', () => {
  assert.equal(C.num('１,２３４円'), 1234);
  assert.equal(C.num('abc'), 0);
  assert.equal(C.num(-5.5), -5.5);
});

test('金額は 金額欄 > 数量×単価', () => {
  assert.equal(C.lineAmount({ qty: 120.5, price: 4800 }), 578400);
  assert.equal(C.lineAmount({ qty: 2, price: 3, amount: 100 }), 100);
  assert.equal(C.lineAmount({ qty: 1, price: 0.5 }), 1);
});

test('合計', () => {
  assert.equal(C.budgetTotal(site), 1128400);
  assert.equal(C.costTotal(site), 550000);
});

test('工種別の予実対比と着地予想', () => {
  const rows = C.compare(site, 'kousyu');
  const by = Object.fromEntries(rows.map((r) => [r.key, r]));
  assert.equal(by['土工'].budget, 550000);
  assert.equal(by['土工'].actual, 300000);
  assert.equal(by['土工'].remain, 250000); // 見込み未入力 → 予算の残り
  assert.equal(by['型枠工'].remain, 400000); // 入力した見込み
  assert.equal(by['型枠工'].final, 600000);
  assert.equal(by['型枠工'].diff, -21600);
  assert.equal(by['仮設'].budget, 0);
  assert.equal(by['仮設'].rate, null);
  assert.equal(by['仮設'].final, 50000);
});

test('費目別は予算のない費目を出さない', () => {
  const rows = C.compare(site, 'himoku');
  assert.deepEqual(rows.map((r) => r.key), ['労務費', '外注費', '機械経費', '経費']);
  assert.equal(rows.find((r) => r.key === '機械経費').actual, 0);
});

test('まとめと注意', () => {
  const s = C.summary(site);
  assert.equal(s.final, 300000 + 250000 + 600000 + 50000);
  assert.equal(s.forecastProfit, 10000000 - 1200000);
  assert.equal(s.progress, 30);
  const t = s.alerts.map((a) => a.text).join('\n');
  assert.match(t, /予算超過：土工｜労務費/);
  assert.match(t, /予算のない工種に原価：仮設/);
});

test('原価が出来高より先行・赤字見込み', () => {
  const s = C.summary({ contract: 100, budget: [{ amount: 100 }], costs: [{ amount: 95 }], progress: [{ month: '2026-12', rate: 50 }] });
  const t = s.alerts.map((a) => a.text).join('\n');
  assert.match(t, /予算の 95.0% を使って/);
  assert.match(t, /出来高より先/);
  const s2 = C.summary({ contract: 100, budget: [{ amount: 90 }], costs: [{ amount: 120 }] });
  assert.match(s2.alerts.map((a) => a.text).join('\n'), /赤字の見込み（-20 円）/);
});

test('月別', () => {
  assert.deepEqual(C.monthly(site), [
    { month: '2026-11', amount: 300000, cum: 300000 },
    { month: '2026-12', amount: 250000, cum: 550000 },
  ]);
});

test('CSV の往復', () => {
  const csv = C.toCSV([C.COST_COLS, ['2026/1/5', '土工', '人工', '山田, 組', '掘削 "床付"', '2', '人', '25000', '', '']]);
  const rows = C.rowsFromCSV(csv);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].date, '2026-01-05');
  assert.equal(rows[0].himoku, '労務費');
  assert.equal(rows[0].vendor, '山田, 組');
  assert.equal(rows[0].name, '掘削 "床付"');
  assert.equal(C.lineAmount(rows[0]), 50000);
  assert.throws(() => C.rowsFromCSV('a,b\n1,2'));
});

test('未振分は「予算のない工種」とは分けて知らせる', () => {
  const s = C.summary({ contract: 1000, budget: [{ kousyu: '土工', amount: 500 }], costs: [{ kousyu: '未振分', amount: 30 }, { kousyu: '', amount: 20 }, { kousyu: '土工', amount: 10 }] });
  const t = s.alerts.map((a) => a.text).join('\n');
  assert.match(t, /未振分の原価が 2 件（50 円）/);
  assert.doesNotMatch(t, /予算のない工種/);
  assert.ok(C.isUnassigned('') && C.isUnassigned('未振分') && !C.isUnassigned('土工'));
});
