// 記入する人を楽にする: 支払先の記憶・候補・確認待ちを順番に・いまの現場・総務に出す・振込先・規約と問い合わせ
import test from 'node:test';
import assert from 'node:assert/strict';
import { serve, launch, openPage, text, texts, download } from './lib.mjs';

// 会社のルール（目的・現場・飲食の相手が必須）と、これまでの経費
async function seed(P) {
  await P.evaluate(async () => {
    const st = await import('/keihi/js/store.js');
    const { asPolicy } = await import('/keihi/js/policy.js');
    Object.assign(st.S.settings, { name: '山田 太郎', policy: asPolicy({ name: 'テスト規程', requireMemo: true, requireSite: true, requireGuests: true }) });
    st.saveSettings();
    const mk = (o) => st.commit(st.newExpense({ status: 'ok', auto: [], ...o }));
    await mk({ date: '2026-11-03', amount: 8800, payee: 'コメリ', category: '消耗品費', site: 'A邸', memo: '養生テープ・軍手', invoiceNo: 'T1180301018771', method: '個人カード' });
    await mk({ date: '2026-11-04', amount: 5000, payee: '居酒屋たろう', category: '会議費', site: 'A邸', memo: '打合せ', people: 3, guests: '○○工務店 鈴木様' });
    await mk({ kind: 'transit', date: '2026-11-05', amount: 660, fare: 330, payee: 'JR東日本', category: '旅費交通費', site: 'A邸', route: { from: '本社', to: 'A邸', round: true } });
    for (const p of ['コメリ', 'ホームセンター山田']) await st.saveExpense(st.newExpense({ status: 'draft', amount: 1200, date: '2026-12-01', payee: p, category: '消耗品費', auto: [] }));
  });
  await P.reload(); await P.waitForSelector('.tabs');
}
const store = (P, fn) => P.evaluate(fn);

test('スマホ: 支払先の記憶・目的の候補・必須の印・確認待ちを順番に・区間のボタン・いまの現場', { timeout: 120000 }, async () => {
  const srv = await serve(); const browser = await launch();
  try {
    const P = await openPage(browser, `${srv.base}/keihi/`, { phone: true, ready: '.tabs' });
    await seed(P);
    // 新しい経費: 支払先「コメリ」→ 前回の登録番号と科目、目的の候補
    await P.click('[data-act="newManual"]'); await P.waitForSelector('#ed');
    assert.ok(await P.$('.f .req'), '必須の印');
    await P.fill('[data-f="amount"]', '2200');
    await P.fill('[data-f="payee"]', 'コメリ'); await P.waitForTimeout(150);
    assert.equal(await P.inputValue('[data-f="invoiceNo"]'), '1180301018771');
    assert.match(await text(P, '#edInv'), /前回/);
    const chips = await texts(P, '#edMemoChips [data-memo]');
    assert.equal(chips[0], '養生テープ・軍手');
    await P.click('#edMemoChips [data-memo]');
    assert.equal(await P.inputValue('#edMemo'), '養生テープ・軍手');
    await P.click('[data-site="A邸"]');
    await P.click('.ed-foot [data-act="edSave"]'); await P.waitForTimeout(300);
    const saved = await store(P, async () => { const st = await import('/keihi/js/store.js'); const e = st.S.expenses.find((x) => x.amount === 2200); return e && [e.category, e.invoiceNo, e.memo, e.site, e.status]; });
    assert.deepEqual(saved, ['消耗品費', 'T1180301018771', '養生テープ・軍手', 'A邸', 'ok']);

    // 確認待ちを順番に: 保存すると次の確認待ちが開く
    await P.click('.row-item.draft'); await P.waitForSelector('#ed');
    assert.match(await text(P, '.ed-foot'), /次の確認.*あと 1件/);
    await P.click('#edMemoChips [data-memo]');
    await P.click('[data-site="A邸"]');
    const first = await P.inputValue('[data-f="payee"]');
    await P.click('[data-act="edSaveDraft"]'); await P.waitForTimeout(400);
    assert.ok(await P.$('#ed'), '次の確認待ちが開いている');
    const second = await P.inputValue('[data-f="payee"]');
    assert.notEqual(second, first);
    assert.deepEqual([first, second].sort(), ['コメリ', 'ホームセンター山田']);
    assert.equal(await store(P, async () => (await import('/keihi/js/store.js')).S.expenses.filter((e) => e.status === 'draft').length), 1);
    await P.click('.ed-head [data-act="sheetClose"]');

    // 電車: よく使う区間のボタンで、区間と運賃が入る
    await P.click('[data-act="newTransit"]'); await P.waitForSelector('#ed');
    await P.click('.route-chips [data-route="0"]'); await P.waitForTimeout(100);
    assert.equal(await P.inputValue('[data-f="route.from"]'), '本社');
    assert.equal(await P.inputValue('[data-f="fare"]'), '330');
    await P.click('.ed-head [data-act="sheetClose"]');

    // いまの現場: 決めると、新しい経費に入る
    await P.click('.tabs [data-tab="home"]');
    await P.click('[data-act="pickSite"]'); await P.fill('#newSite', 'B邸新築工事'); await P.click('[data-act="setSiteNew"]');
    assert.match(await text(P, '.site-bar'), /B邸新築工事/);
    await P.click('[data-act="newManual"]'); await P.waitForSelector('#ed');
    assert.equal(await P.inputValue('[data-f="site"]'), 'B邸新築工事');
    const site = await store(P, async () => (await import('/keihi/js/store.js')).newExpense({}).site);
    assert.equal(site, 'B邸新築工事');
    assert.deepEqual(P.errors, []);
  } finally { await browser.close(); srv.close(); }
});

test('スマホ: 総務に出す（足りない欄はその場で直す → 送る）', { timeout: 120000 }, async () => {
  const srv = await serve(); const browser = await launch();
  try {
    const P = await openPage(browser, `${srv.base}/keihi/`, { phone: true, ready: '.tabs' });
    await seed(P);
    await store(P, async () => { const st = await import('/keihi/js/store.js'); await st.commit(st.newExpense({ status: 'ok', auto: [], date: '2026-11-20', amount: 3300, payee: 'カインズ', category: '消耗品費', site: '', memo: 'ビス' })); });
    await P.click('.tabs [data-tab="report"]');
    await P.waitForSelector('[data-act="submitNow"]');
    await P.click('[data-act="submitNow"]'); await P.waitForSelector('.fix-list');
    // 現場の候補ボタンで、その場で直る
    await P.click('.fix-item [data-fix="site"]'); await P.waitForTimeout(300);
    const fixed = await store(P, async () => (await import('/keihi/js/store.js')).S.expenses.find((e) => e.payee === 'カインズ').site);
    assert.equal(fixed, 'A邸');
    await P.click('[data-act="submitGo"]');
    await P.click('.confirm [data-c="1"]');
    await P.waitForSelector('[data-act="shareSub"]', { timeout: 60000 });
    assert.match(await text(P, '.sub-res'), /提出ファイルができました/);
    const d = await download(P, () => P.click('[data-act="saveSub"]'));
    assert.match(d.suggestedFilename(), /^精算の提出_山田_太郎_/);
    assert.deepEqual(P.errors, []);
  } finally { await browser.close(); srv.close(); }
});

test('振込先: 銀行を名前で探す・ゆうちょは記号と番号から（スマホ・パソコン）', { timeout: 120000 }, async () => {
  const srv = await serve(); const browser = await launch();
  try {
    const P = await openPage(browser, `${srv.base}/keihi/`, { phone: true, ready: '.tabs' });
    await P.click('.tabs [data-tab="settings"]'); await P.waitForSelector('#myBankBox');
    await P.fill('#bankQ', 'みつい');
    assert.deepEqual((await texts(P, '#bankHits [data-bank]')).slice(0, 2), ['三井住友銀行 0009', '三井住友信託銀行 0294']);
    await P.click('#bankHits [data-bank="0009"]');
    assert.equal(await P.evaluate(() => document.activeElement.dataset.mb), 'branchCode'); // 次は支店コード
    await P.fill('[data-mb="branchCode"]', '２２０'); await P.press('[data-mb="branchCode"]', 'Tab');
    await P.fill('[data-mb="number"]', '7654321');
    await P.fill('[data-mb="holder"]', 'やまだ たろう'); await P.press('[data-mb="holder"]', 'Tab');
    assert.equal(await P.inputValue('[data-mb="holder"]'), 'ヤマダ タロウ');
    assert.match(await text(P, '#bankSt'), /振り込みに必要なところは入っています/);
    let b = await store(P, async () => (await import('/keihi/js/store.js')).S.settings.myBank);
    assert.deepEqual([b.bankCode, b.bankName, b.branchCode, b.number, b.holder], ['0009', 'ミツイスミトモ', '220', '7654321', 'ヤマダ タロウ']);
    // ゆうちょ
    await P.click('[data-act="bankMode"][data-v="yucho"]');
    await P.fill('[data-yc="kigo"]', '10180'); await P.fill('[data-yc="bango"]', '12345671');
    assert.match(await text(P, '#ycOut'), /〇一八店（ゼロイチハチ）・店番 018・普通・口座番号 1234567/);
    b = await store(P, async () => (await import('/keihi/js/store.js')).S.settings.myBank);
    assert.deepEqual([b.bankCode, b.branchCode, b.branchName, b.type, b.number, b.kigo], ['9900', '018', 'ゼロイチハチ', '1', '1234567', '10180']);
    // 番号をまちがえると、古い口座番号は残さない
    await P.fill('[data-yc="bango"]', '12345678'); await P.press('[data-yc="bango"]', 'Tab');
    assert.match(await text(P, '#ycOut'), /最後の数字は「1」/);
    assert.equal(await store(P, async () => (await import('/keihi/js/store.js')).S.settings.myBank.number), '');
    assert.deepEqual(P.errors, []);

    // パソコン: 振込先の画面
    const Q = await openPage(browser, `${srv.base}/keihi/pc/#settings`, { ready: '[data-act="myBankEdit"]' });
    await Q.click('[data-act="myBankEdit"]'); await Q.waitForSelector('#acQ');
    await Q.fill('#acQ', 'ゆうちょ'); await Q.click('#acHits [data-bank="9900"]');
    assert.equal(await Q.evaluate(() => document.querySelector('#acYc').open), true);
    await Q.fill('#acKigo', '00150'); await Q.fill('#acBango', '123456');
    assert.deepEqual([await Q.inputValue('#acBr'), await Q.inputValue('#acType'), await Q.inputValue('#acNo')], ['019', '2', '0123456']);
    await Q.fill('#acHolder', 'やまだ たろう'); await Q.press('#acHolder', 'Tab');
    await Q.click('.modal-foot [data-m="ok"]'); await Q.waitForTimeout(300);
    b = await store(Q, async () => (await import('/keihi/js/store.js')).S.settings.myBank);
    assert.deepEqual([b.bankCode, b.branchCode, b.type, b.number, b.holder, b.kigo], ['9900', '019', '2', '0123456', 'ヤマダ タロウ', '00150']);
    // 別の銀行を選ぶと、前の支店・番号は消える
    await Q.click('[data-act="myBankEdit"]'); await Q.waitForSelector('#acQ');
    await Q.fill('#acQ', 'らくてん'); await Q.click('#acHits [data-bank="0036"]');
    assert.deepEqual([await Q.inputValue('#acBank'), await Q.inputValue('#acBr'), await Q.inputValue('#acNo')], ['0036', '', '']);
    assert.match(await text(Q, '#acSt'), /あと/);
    assert.deepEqual(Q.errors, []);
  } finally { await browser.close(); srv.close(); }
});

test('規約・問い合わせ・新しい版のお知らせ', { timeout: 120000 }, async () => {
  const srv = await serve(); const browser = await launch();
  try {
    const P = await openPage(browser, `${srv.base}/keihi/`, { phone: true, ready: '.tabs', setup: (ctx) => ctx.grantPermissions(['clipboard-read', 'clipboard-write']) });
    // 前から使っている人には、新しい版のお知らせが 1 回だけ出る
    await store(P, async () => { const st = await import('/keihi/js/store.js'); await st.commit(st.newExpense({ status: 'ok', auto: [], date: '2026-11-03', amount: 800, payee: 'コメリ', category: '消耗品費', memo: 'テープ' })); localStorage.removeItem('rakukeihi.seenVersion'); });
    await P.reload(); await P.waitForSelector('.tabs');
    assert.ok(await P.$('.note.news'));
    await P.click('.note.news [data-act="newsOk"]');
    await P.reload(); await P.waitForSelector('.tabs');
    assert.equal(await P.$('.note.news'), null);
    // データを守る: iPhone の Safari のタブで使っていると、ホーム画面に追加するよう知らせる（あとで → 3 日出さない）
    assert.match(await text(P, '.note.protect'), /ホーム画面に追加/);
    await P.click('.note.protect [data-act="protectLater"]');
    assert.equal(await P.$('.note.protect'), null);
    // 設定: 版・規約・端末の情報
    await P.click('.tabs [data-tab="settings"]'); await P.waitForSelector('#aboutApp');
    assert.match(await text(P, '#aboutApp'), /ラク経費 \d{4}\.\d+\.\d+ 版/);
    assert.match(await text(P, '#aboutApp'), /税・インボイスのルール: \d{4}年\d+月\d+日 時点/);
    await P.click('[data-act="copyDiag"]'); await P.waitForTimeout(200);
    const diag = await P.evaluate(() => navigator.clipboard.readText());
    assert.match(diag, /スマホ版/); assert.match(diag, /経費: 1 件/);
    assert.doesNotMatch(diag, /コメリ|800|山田/); // 取引先・金額・名前は入らない
    // 規約のページ（問い合わせ先が未設定なら、書き入れる所が見える）
    await P.click('#aboutApp a[href^="legal/"]'); await P.waitForSelector('#terms');
    assert.match(await text(P, '#contact'), /［提供者の名前］/);
    assert.ok(await P.isVisible('#draftNote'));
    assert.equal(await P.getAttribute('#back', 'href'), '../#settings');
    assert.deepEqual(P.errors, []);
  } finally { await browser.close(); srv.close(); }
});

test('パソコン: 支払先の記憶・目的の候補', { timeout: 120000 }, async () => {
  const srv = await serve(); const browser = await launch();
  try {
    const Q = await openPage(browser, `${srv.base}/keihi/pc/`);
    await Q.evaluate(async () => {
      const st = await import('/keihi/js/store.js');
      await st.commit(st.newExpense({ status: 'ok', auto: [], date: '2026-11-03', amount: 8800, payee: 'コメリ', category: '消耗品費', site: 'A邸', memo: '養生テープ・軍手', invoiceNo: 'T1180301018771' }));
    });
    await Q.reload(); await Q.waitForSelector('#app');
    await Q.keyboard.press('n'); await Q.waitForSelector('[data-f="payee"]');
    await Q.fill('[data-f="payee"]', 'コメリ'); await Q.waitForTimeout(150);
    assert.equal(await Q.inputValue('[data-f="invoiceNo"]'), '1180301018771');
    await Q.press('[data-f="payee"]', 'Tab'); await Q.waitForTimeout(150); // 欄を離れると「前回の番号です」のお知らせ
    assert.ok(await Q.$('[data-meminv]'));
    assert.equal((await texts(Q, '[data-memochips] [data-memo]'))[0], '養生テープ・軍手');
    assert.deepEqual(Q.errors, []);
  } finally { await browser.close(); srv.close(); }
});
