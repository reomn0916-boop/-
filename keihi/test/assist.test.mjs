// 記入する人を楽にする部品・振込先・データを守る・版と問い合わせ のテスト
import test from 'node:test';
import assert from 'node:assert/strict';

// localStorage のかわり（Node には無い）
const mem = new Map();
globalThis.localStorage = { getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k) };

const A = await import('../js/assist.js');
const B = await import('../js/banks.js');
const P = await import('../js/protect.js');
const AB = await import('../js/about.js');
const { smallAssetMax } = await import('../js/assets.js');
const { checkAccount } = await import('../js/zengin.js');

const day = 86400000;
const NOW = Date.parse('2026-12-05T09:00:00+09:00');
const ex = (o) => ({ id: Math.random().toString(36).slice(2), status: 'ok', kind: 'receipt', created: NOW - 10 * day, updated: NOW - 10 * day, ...o });

// ---- 支払先の記憶 ----
test('支払先の記憶: 前回の科目と登録番号を空の欄にだけ入れる', () => {
  const list = [
    ex({ payee: 'コメリ', category: '消耗品費', invoiceNo: 'T1180301018771', updated: NOW - 3 * day }),
    ex({ payee: 'コメリ', category: '消耗品費', invoiceNo: '', updated: NOW - 1 * day }),
    ex({ payee: 'コメリ', category: '雑費', status: 'draft' }), // 確認待ちは使わない
  ];
  const m = A.payeeMemory(list, 'コメリ');
  assert.equal(m.count, 2); assert.equal(m.exact, true);
  assert.equal(m.category, '消耗品費');
  assert.equal(m.invoiceNo, 'T1180301018771'); // 新しい方に番号がなくても、前の番号を使う
  const t = { id: 'new', payee: 'コメリ', kind: 'receipt', category: '', invoiceNo: '' };
  assert.deepEqual(A.fillFromMemory(t, list).sort(), ['category', 'invoiceNo']);
  assert.equal(t.invoiceNo, 'T1180301018771');
  assert.deepEqual(t.fromMemory.sort(), ['category', 'invoiceNo']);
  // 自分で触った欄は変えない
  const u = { id: 'u', payee: 'コメリ', kind: 'receipt', category: '', invoiceNo: '' };
  A.fillFromMemory(u, list, { touched: new Set(['category']) });
  assert.equal(u.category, ''); assert.equal(u.invoiceNo, 'T1180301018771');
  // 支払先を打ち直したら、記憶から入れた番号は外す
  u.payee = 'ホームセンター山田';
  A.fillFromMemory(u, list, { refresh: true });
  assert.equal(u.invoiceNo, '');
});

test('支払先の記憶: 店名の前が同じなら科目は使う。登録番号は名前がまったく同じときだけ', () => {
  const list = [ex({ payee: 'コメリ', category: '消耗品費', invoiceNo: 'T1180301018771' })];
  const m = A.payeeMemory(list, 'コメリ 新潟店');
  assert.equal(m.exact, false); assert.equal(m.category, '消耗品費'); assert.equal(m.invoiceNo, '');
  assert.equal(A.samePayee('コメ', 'コメリ'), false); // 2 文字では同じとみなさない
  assert.equal(A.samePayee('ＥＮＥＯＳ', 'eneos 中央SS'), true);
  // 電車・車には登録番号を入れない
  const t = { id: 't', payee: 'コメリ', kind: 'transit', category: '', invoiceNo: '' };
  A.fillFromMemory(t, list); assert.equal(t.invoiceNo, '');
});

test('内容・目的の候補: 同じ支払先 → 同じ科目 → ひな形の順', () => {
  const list = [
    ex({ payee: 'コメリ', category: '消耗品費', memo: '養生テープ・軍手', updated: NOW - 5 * day }),
    ex({ payee: 'ENEOS', category: '車両費', memo: '社用車のガソリン', updated: NOW - 1 * day }),
    ex({ payee: 'カインズ', category: '消耗品費', memo: 'ビス・金物', updated: NOW - 2 * day }),
  ];
  const s = A.memoSuggestions(list, { payee: 'コメリ', category: '消耗品費' }, 6, NOW);
  assert.equal(s[0], '養生テープ・軍手');
  assert.equal(s[1], 'ビス・金物');
  assert.ok(s.includes('現場で使う消耗品')); // 使ったことがない言葉もひな形から
  assert.ok(!A.memoSuggestions(list, { payee: 'コメリ', category: '消耗品費', memo: '養生テープ・軍手' }, 6, NOW).includes('養生テープ・軍手')); // 入っているものは出さない
});

test('飲食の相手先・よく使う区間・区間の記憶', () => {
  const list = [
    ex({ category: '会議費', guests: '○○工務店 鈴木様', updated: NOW - 2 * day }),
    ex({ category: '接待交際費', guests: '△△設計 田中様', updated: NOW - 1 * day }),
    ex({ category: '会議費', guests: '○○工務店 鈴木様', updated: NOW - 9 * day }),
    ex({ kind: 'transit', payee: 'JR東日本', route: { from: '本社', to: 'A邸', round: true }, fare: 330, updated: NOW - 4 * day }),
    ex({ kind: 'transit', payee: 'JR東日本', route: { from: 'A邸', to: '本社', round: false }, fare: 330, updated: NOW - 1 * day }),
    ex({ kind: 'car', route: { from: '本社', to: 'B邸', round: true }, km: 24, rate: 15, updated: NOW - 3 * day }),
  ];
  assert.deepEqual(A.guestSuggestions(list), ['△△設計 田中様', '○○工務店 鈴木様']);
  const r = A.recentRoutes(list, 'transit');
  assert.equal(r.length, 1); // 逆向きは同じ区間
  assert.deepEqual([r[0].from, r[0].to, r[0].fare], ['A邸', '本社', 330]);
  assert.equal(A.routeMemory(list, 'transit', ' 本社', 'A邸').fare, 330);
  assert.equal(A.routeMemory(list, 'car', 'B邸', '本社').km, 24);
  assert.equal(A.routeMemory(list, 'transit', '本社', 'C邸'), null);
});

test('会社のルールで必ず書く欄と、足りない欄', () => {
  const pol = { requireMemo: true, requireSite: true, requireGuests: true };
  assert.deepEqual([...A.requiredFields(pol, { kind: 'receipt', category: '会議費' })].sort(), ['guests', 'memo', 'people', 'site']);
  assert.deepEqual([...A.requiredFields(pol, { kind: 'transit', category: '旅費交通費' })], ['site']);
  const miss = A.missingFields(pol, { kind: 'receipt', category: '会議費', memo: '打合せ', site: '', people: 0, guests: ' ' });
  assert.deepEqual(miss, ['site', 'people', 'guests']);
  assert.equal(A.missingText(miss), '現場・人数・相手先');
  assert.deepEqual(A.missingFields(null, { kind: 'receipt' }), []);
});

// ---- 振込先 ----
test('銀行を名前・読み・コードで探す', () => {
  assert.equal(B.findBanks('みずほ')[0].code, '0001');
  assert.equal(B.findBanks('ミツイ')[0].code, '0009');
  assert.equal(B.findBanks('三菱')[0].code, '0005');
  assert.equal(B.findBanks('ゆうちょ')[0].code, '9900'); // 小さい「ょ」でも見つかる
  assert.equal(B.findBanks('楽天')[0].code, '0036');
  assert.equal(B.findBanks('0038')[0].name, '住信SBIネット銀行');
  assert.equal(B.findBanks('八十二')[0].code, '0143');
  assert.deepEqual(B.findBanks(''), []);
  assert.equal(B.bankByCode('0177').name, '福岡銀行');
  assert.equal(B.bankByCode('9999'), null);
  // コードは重ならない
  assert.equal(new Set(B.BANKS.map((b) => b[0])).size, B.BANKS.length);
  assert.ok(B.BANKS.every((b) => /^\d{4}$/.test(b[0]) && /^[ァ-ヴー]+$/.test(b[2])));
});

test('ひらがな・半角カナをカタカナに', () => {
  assert.equal(B.toKatakana('やまだ　たろう'), 'ヤマダ タロウ');
  assert.equal(B.toKatakana('ﾔﾏﾀﾞ ﾀﾛｳ'), 'ヤマダ タロウ');
  assert.equal(B.toKatakana('  しんじゅく '), 'シンジュク');
});

test('ゆうちょ銀行: 記号・番号から振込用の店名・種類・口座番号', () => {
  // 通常貯金: 店番 = 記号の 2・3 けた目 + 8、普通、番号の最後の 1 を除く
  const a = B.yuchoAccount('10180', '12345671');
  assert.deepEqual([a.bankCode, a.branchCode, a.branchName, a.branchKanji, a.type, a.number], ['9900', '018', 'ゼロイチハチ', '〇一八店', '1', '1234567']);
  assert.deepEqual(checkAccount({ ...a, holder: 'ヤマダ タロウ' }), []);
  // 番号が短いとき: 最後の 1 を除いて前に 0
  assert.equal(B.yuchoAccount('１２３４０', '1234561').number, '0123456');
  assert.equal(B.yuchoAccount('12340', '1234561').branchCode, '238');
  // 振替口座: 店番 = 記号の 2・3 けた目 + 9、当座、番号を 7 けた
  const f = B.yuchoAccount('00150', '123456');
  assert.deepEqual([f.branchCode, f.branchName, f.type, f.number], ['019', 'ゼロイチキユウ', '2', '0123456']);
  // まちがい
  assert.match(B.yuchoAccount('2018', '1').error, /記号/);
  assert.match(B.yuchoAccount('10180', '12345678').error, /最後の数字は「1」/);
  assert.match(B.yuchoAccount('10180', '123456781').error, /8 けた/);
  assert.match(B.yuchoAccount('00150', '1234567').error, /6 けた/);
  assert.match(B.yuchoAccount('10180', '').error, /番号/);
});

// ---- データを守る ----
test('データを守る: 同期していなければ、バックアップの日数で知らせる', () => {
  const base = { count: 30, oldest: NOW - 60 * day, now: NOW, ios: false, standalone: true };
  assert.equal(P.protection({ ...base, count: 0 }).reason, 'empty');
  assert.equal(P.protection({ ...base, drive: true }).level, 'ok');
  assert.equal(P.protection({ ...base, folder: true }).reason, 'folder');
  assert.deepEqual(P.protection({ ...base, last: NOW - 3 * day }), { level: 'ok', reason: 'recent', days: 3 });
  assert.deepEqual(P.protection({ ...base, last: NOW - 20 * day }), { level: 'warn', reason: 'old', days: 20 });
  assert.equal(P.protection({ ...base }).reason, 'never');
  assert.equal(P.protection({ ...base, count: 3, oldest: NOW - day }).reason, 'new'); // はじめたばかりは知らせない
  assert.equal(P.protection({ ...base, last: NOW - day, ios: true, standalone: false }).reason, 'ios-tab'); // Safari のタブは消えることがある
  assert.equal(P.protection({ ...base, drive: true, ios: true, standalone: false }).level, 'ok');
  P.markBackup(NOW); assert.equal(P.lastBackup(), NOW);
  assert.equal(P.snoozed(NOW), false); P.snooze(3, NOW); assert.equal(P.snoozed(NOW + 2 * day), true); assert.equal(P.snoozed(NOW + 4 * day), false);
});

// ---- 版・問い合わせ ----
test('版のくらべ方と、新しい版のお知らせ', () => {
  assert.equal(AB.cmpVersion('2026.12.1', '2026.12.1'), 0);
  assert.equal(AB.cmpVersion('2026.12.2', '2026.12.10'), -1);
  assert.equal(AB.cmpVersion('2027.1.1', '2026.12.9'), 1);
  mem.delete('rakukeihi.seenVersion');
  assert.deepEqual(AB.whatsNew({ hasData: false }), []); // はじめての人には出さない
  assert.equal(mem.get('rakukeihi.seenVersion'), AB.APP_VERSION);
  mem.delete('rakukeihi.seenVersion');
  assert.equal(AB.whatsNew({ hasData: true })[0].v, AB.APP_VERSION); // 前から使っている人には出す
  mem.set('rakukeihi.seenVersion', '2026.1.1');
  assert.ok(AB.whatsNew({ hasData: true }).length >= 1);
  AB.markSeen(); assert.deepEqual(AB.whatsNew({ hasData: true }), []);
  assert.equal(AB.CHANGES[0].v, AB.APP_VERSION); // いちばん上が今の版
});

test('問い合わせ: エラーの記録は個人の情報を消して残す', () => {
  assert.equal(AB.scrub('口座 1234567 と user@example.com https://www.googleapis.com/drive/v3/files/abc?access_token=xyz sk-ant-api03-SECRET'), '口座 ### と （メール） https://www.googleapis.com/drive/v3/files/abc?… （キー）');
  AB.clearErrors();
  for (let i = 0; i < 25; i++) AB.logError(`エラー${i}`);
  assert.equal(AB.recentErrors().length, 20);
  AB.clearErrors();
  AB.logError('同じエラー'); AB.logError('同じエラー');
  assert.deepEqual(AB.recentErrors().map((e) => [e.m, e.n]), [['同じエラー', 2]]);
  const d = AB.diagnostics({ app: 'pc', counts: { expenses: 12, drafts: 3 }, sync: 'Google ドライブ', backup: NOW - 2 * day, now: NOW });
  assert.match(d, /パソコン版/); assert.match(d, /経費: 12 件（確認待ち 3 件）/); assert.match(d, /2 日前/); assert.match(d, /同じエラー（2 回）/);
  assert.equal(AB.mailtoHref(d), ''); // 問い合わせ先がないときは、メールのボタンを出さない
  assert.equal(AB.deviceSummary('Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1'), 'iPhone（iOS 17）・Safari 17');
  assert.equal(AB.deviceSummary('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0'), 'Windows・Edge 131');
  assert.equal(AB.deviceSummary('Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36'), 'Android 14・Chrome 131');
});

test('税のルールの確認日と、少額減価償却資産の上限（2026年4月から 40万円未満）', () => {
  const r = AB.rulesInfo(Date.parse('2026-12-05T12:00:00'));
  assert.equal(r.stale, false); assert.equal(r.label, '2026年12月5日');
  assert.equal(AB.rulesInfo(Date.parse('2028-01-10T00:00:00')).stale, true);
  assert.equal(smallAssetMax('2026-03-31'), 300000);
  assert.equal(smallAssetMax('2026-04-01'), 400000);
  assert.equal(smallAssetMax(''), 300000);
});
