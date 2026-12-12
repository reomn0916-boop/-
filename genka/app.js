// 現場原価：画面
import * as C from './calc.js';
import * as L from './link.js';

const KEY = 'genka-v1';
const $ = (s, el = document) => el.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uid = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2));
const today = () => new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10);

/* ---------- データ ---------- */
let db = load();
function load() {
  try {
    const d = JSON.parse(localStorage.getItem(KEY));
    if (d && Array.isArray(d.sites)) return { settings: { warnRate: 90, ...d.settings }, sites: d.sites };
  } catch { /* 壊れていたら空から */ }
  return { settings: { warnRate: 90 }, sites: [] };
}
function save() {
  try { localStorage.setItem(KEY, JSON.stringify(db)); } catch { toast('保存できませんでした（端末の空き容量を確認してください）'); }
}
const site = (id) => db.sites.find((s) => s.id === id);
const sum = (s) => C.summary(s, { warnRate: db.settings.warnRate });

/* ---------- 共通の部品 ---------- */
function toast(msg) {
  const t = $('#toast'); t.textContent = msg; t.classList.add('show');
  clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('show'), 2600);
}
function meterCls(r) {
  if (r == null) return '';
  if (r > 1) return 'bad';
  return r * 100 >= db.settings.warnRate ? 'warn' : '';
}
function meter(r, progress) {
  const w = r == null ? 0 : Math.min(r, 1) * 100;
  const p = progress == null ? '' : `<b style="left:calc(${Math.min(progress, 100)}% - 1px)" title="出来高 ${progress}%"></b>`;
  return `<div class="meter ${meterCls(r)}" role="meter" aria-valuenow="${r == null ? 0 : Math.round(r * 100)}" aria-valuemin="0" aria-valuemax="100" aria-label="予算の消化率"><i style="width:${w}%"></i>${p}</div>`;
}
function rateTag(r) {
  if (r == null) return '<span class="muted">—</span>';
  const c = meterCls(r);
  const label = c === 'bad' ? '超過 ' : '';
  return `<span class="${c === 'bad' ? 'neg' : ''}">${label}${C.pct(r)}</span>`;
}
const money = (v) => `<span class="${v < 0 ? 'neg' : ''}">${C.fmt(v)}</span>`;
const alertsHtml = (a) => a.map((x) => `<div class="alert ${x.level}">${x.level === 'bad' ? '⚠' : '！'} <span>${esc(x.text)}</span></div>`).join('');

function download(name, text, type = 'text/csv') {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type: `${type};charset=utf-8` }));
  a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
function pickFile(accept) {
  return new Promise((res) => {
    const f = $('#file'); f.value = ''; f.accept = accept;
    f.onchange = () => res(f.files[0] || null); f.click();
  });
}
async function readText(file) {
  const buf = await file.arrayBuffer();
  const utf = new TextDecoder('utf-8', { fatal: true });
  try { return utf.decode(buf); } catch { return new TextDecoder('shift_jis').decode(buf); } // Excel の CSV（Shift_JIS）
}

/** 入力の画面を出す。fields: [{k, lb, type, opts, wide, list, step}]。戻り値は入力値（取り消しは null） */
function form(title, fields, values = {}, opt = {}) {
  return new Promise((resolve) => {
    const dlg = $('#dlg'); const f = $('#dlgForm');
    const lists = [];
    const inputs = fields.map((d) => {
      const v = values[d.k] ?? d.def ?? '';
      let inp;
      if (d.type === 'select') inp = `<select name="${d.k}">${d.opts.map((o) => `<option ${o === v ? 'selected' : ''}>${esc(o)}</option>`).join('')}</select>`;
      else if (d.type === 'textarea') inp = `<textarea name="${d.k}" rows="3">${esc(v)}</textarea>`;
      else if (d.type === 'calc') return `<div class="calc" data-calc></div>`;
      else if (d.type === 'note') return `<p class="small muted wide" style="grid-column:1/-1;margin:0">${d.html}</p>`;
      else {
        let listAttr = '';
        if (d.list && d.list.length) { const id = `dl-${d.k}`; lists.push(`<datalist id="${id}">${d.list.map((o) => `<option value="${esc(o)}">`).join('')}</datalist>`); listAttr = `list="${id}"`; }
        const t = d.type || 'text';
        inp = `<input name="${d.k}" type="${t === 'money' ? 'text' : t}" ${t === 'money' || t === 'number' ? 'inputmode="decimal"' : ''} value="${esc(v)}" ${listAttr} ${d.req ? 'required' : ''} autocomplete="off">`;
      }
      return `<label class="${d.wide ? 'wide' : ''}">${esc(d.lb)}${inp}</label>`;
    });
    f.innerHTML = `<h3>${esc(title)}</h3><div class="form">${inputs.join('')}</div>${lists.join('')}
      <div class="acts"><button value="ok" class="btn primary">${esc(opt.ok || '保存')}</button><button value="cancel" class="btn" formnovalidate>やめる</button>
      ${opt.del ? '<button value="del" class="btn danger left" formnovalidate>削除</button>' : ''}</div>`;
    // Enter で確定するように「保存」を先頭に置き、見た目の並びは CSS で入れ替える
    const calcEl = f.querySelector('[data-calc]');
    const upd = () => {
      if (!calcEl) return;
      const q = C.num(f.qty?.value), p = C.num(f.price?.value), a = f.amount?.value;
      calcEl.textContent = a ? `金額 ${C.fmt(C.num(a))} 円` : (q && p ? `数量×単価 = ${C.fmt(q * p)} 円` : '金額か 数量×単価 を入れる');
    };
    f.oninput = upd; upd();
    dlg.onclose = () => {
      const r = dlg.returnValue;
      if (r === 'del') return resolve({ __del: true });
      if (r !== 'ok') return resolve(null);
      const o = {};
      fields.forEach((d) => { if (d.k && f[d.k]) o[d.k] = f[d.k].value.trim(); });
      resolve(o);
    };
    dlg.returnValue = '';
    dlg.showModal();
    const first = f.querySelector('input,select,textarea'); if (first && !matchMedia('(pointer:coarse)').matches) first.focus();
  });
}
function confirmBox(msg, ok = '削除する') {
  return form(msg, [], {}, { ok }).then((r) => r !== null);
}
function menu(title, items) {
  return new Promise((resolve) => {
    const dlg = $('#dlg'); const f = $('#dlgForm');
    f.innerHTML = `<h3>${esc(title)}</h3><div class="menu">${items.map((it, i) => (it === '-' ? '<hr>' : `<button value="${i}">${esc(it.lb)}</button>`)).join('')}</div>
      <div class="acts"><button value="cancel" class="btn">閉じる</button></div>`;
    dlg.onclose = () => { const i = dlg.returnValue; resolve(i !== '' && i !== 'cancel' ? items[+i] : null); };
    dlg.returnValue = ''; dlg.showModal();
  });
}

/* ---------- 画面の切り替え（#/ … 一覧、#/s/ID/タブ … 現場） ---------- */
const TABS = [['over', '概要'], ['budget', '実行予算'], ['cost', '原価入力'], ['cmp', '予実対比'], ['month', '月別']];
const ui = { filter: 'active', cmpBy: 'kousyu', costMonth: '', costKousyu: '', sel: null }; // sel: まとめて直すときに選んだ原価の id（Set）

function route() {
  const [, kind, id, tab] = location.hash.split('/');
  const s = kind === 's' && site(id);
  $('#btnBack').hidden = !s;
  $('#subtabs').hidden = !s;
  if (!s) { $('#title').textContent = '現場原価'; $('#sub').textContent = '現場ごとの実行予算と原価'; return renderList(); }
  $('#title').textContent = s.name || '（名前なし）';
  $('#sub').textContent = [s.code, s.client].filter(Boolean).join('　') || '現場';
  const t = TABS.some(([k]) => k === tab) ? tab : 'over';
  $('#subtabs').innerHTML = TABS.map(([k, lb]) => `<button data-tab="${k}" class="${k === t ? 'on' : ''}">${lb}</button>`).join('');
  ({ over: renderOver, budget: renderBudget, cost: renderCost, cmp: renderCmp, month: renderMonth })[t](s);
}
const go = (h) => { if (location.hash === h) route(); else location.hash = h; };
const rerender = () => { save(); route(); };
window.addEventListener('hashchange', () => { ui.sel = null; route(); window.scrollTo(0, 0); });
$('#btnBack').onclick = () => go('#/');
$('#subtabs').onclick = (e) => { const b = e.target.closest('[data-tab]'); if (b) go(`#/s/${location.hash.split('/')[2]}/${b.dataset.tab}`); };

/* ---------- 現場一覧 ---------- */
const STATUS = ['見積中', '施工中', '完了'];
function renderList() {
  const shown = db.sites.filter((s) => ui.filter === 'all' || (ui.filter === 'active' ? s.status !== '完了' : s.status === '完了'));
  const tot = shown.reduce((a, s) => { const m = sum(s); a.c += m.contract; a.b += m.budget; a.a += m.actual; a.p += m.forecastProfit; return a; }, { c: 0, b: 0, a: 0, p: 0 });
  const cards = shown.map((s) => {
    const m = sum(s);
    const bad = m.alerts.filter((x) => x.level === 'bad').length, warn = m.alerts.length - bad;
    return `<div class="card site" data-open="${s.id}" tabindex="0">
      <div class="row"><div class="nm sp">${esc(s.name || '（名前なし）')}</div><span class="tag ${s.status === '完了' ? 'good' : ''}">${esc(s.status || '施工中')}</span></div>
      <div class="small muted">${esc([s.code, s.client, period(s)].filter(Boolean).join('　'))}</div>
      <div class="row small" style="margin-top:10px"><span class="sp">原価 ${C.fmt(m.actual)} ／ 予算 ${C.fmt(m.budget)}</span>${rateTag(m.consumption)}</div>
      ${meter(m.consumption, m.progress)}
      <dl><dt>請負金額</dt><dd>${C.fmt(m.contract)}</dd>
      <dt>予想粗利</dt><dd>${money(m.forecastProfit)}（${C.pct(m.forecastProfitRate)}）</dd>
      <dt>出来高</dt><dd>${m.progress == null ? '—' : m.progress + '%'}</dd></dl>
      ${bad ? `<div class="alert bad small">⚠ 注意 ${bad} 件${warn ? `・確認 ${warn} 件` : ''}</div>` : warn ? `<div class="alert warn small">！ 確認 ${warn} 件</div>` : ''}
    </div>`;
  }).join('');
  $('#view').innerHTML = `
    <div class="tiles">
      <div class="tile"><div class="lb">請負金額の合計</div><div class="v">${C.fmt(tot.c)}<small>円</small></div><div class="s">${shown.length} 現場</div></div>
      <div class="tile"><div class="lb">実行予算の合計</div><div class="v">${C.fmt(tot.b)}<small>円</small></div><div class="s">予定粗利 ${C.fmt(tot.c - tot.b)} 円</div></div>
      <div class="tile"><div class="lb">原価（実績）の合計</div><div class="v">${C.fmt(tot.a)}<small>円</small></div><div class="s">消化率 ${C.pct(C.ratio(tot.a, tot.b))}</div></div>
      <div class="tile"><div class="lb">予想粗利の合計</div><div class="v">${money(tot.p)}<small>円</small></div><div class="s">粗利率 ${C.pct(C.ratio(tot.p, tot.c))}</div></div>
    </div>
    <div class="row" style="margin-bottom:12px">
      <div class="chips sp">${[['active', '施工中・見積中'], ['done', '完了'], ['all', 'すべて']].map(([k, lb]) => `<button class="chip ${ui.filter === k ? 'on' : ''}" data-filter="${k}">${lb}</button>`).join('')}</div>
      <button class="btn primary" data-act="addSite">＋ 現場を追加</button>
    </div>
    ${shown.length ? `<div class="sites">${cards}</div>` : `<div class="card empty">${db.sites.length ? 'この区分の現場はありません' : `<p><b>まだ現場がありません</b></p><p>「＋ 現場を追加」で始めるか、どんな画面か見るならサンプルを入れてください。</p><button class="btn" data-act="sample">サンプルを入れる</button>`}</div>`}`;
}
function period(s) { return s.start || s.end ? `${s.start || ''}〜${s.end || ''}` : ''; }

const SITE_FIELDS = [
  { k: 'name', lb: '工事名', req: true, wide: true }, { k: 'code', lb: '工事番号' }, { k: 'client', lb: '発注者' },
  { k: 'contract', lb: '請負金額（税抜・円）', type: 'money' }, { k: 'status', lb: '状態', type: 'select', opts: STATUS, def: '施工中' },
  { k: 'start', lb: '着工', type: 'date' }, { k: 'end', lb: '竣工', type: 'date' }, { k: 'person', lb: '担当' },
  { k: 'memo', lb: 'メモ', type: 'textarea', wide: true },
];
async function addSite() {
  const v = await form('現場を追加', SITE_FIELDS);
  if (!v) return;
  const s = { id: uid(), ...v, contract: C.num(v.contract), budget: [], costs: [], forecast: {}, progress: [] };
  db.sites.unshift(s); save(); go(`#/s/${s.id}/budget`);
  toast('追加しました。次に実行予算を入れます');
}

/* ---------- 概要 ---------- */
function renderOver(s) {
  const m = sum(s);
  const prog = [...(s.progress || [])].sort((a, b) => b.month.localeCompare(a.month));
  $('#view').innerHTML = `
    <div class="tiles">
      <div class="tile"><div class="lb">請負金額</div><div class="v">${C.fmt(m.contract)}<small>円</small></div><div class="s">${esc(period(s)) || '工期未入力'}</div></div>
      <div class="tile"><div class="lb">実行予算</div><div class="v">${C.fmt(m.budget)}<small>円</small></div><div class="s">予定粗利 ${money(m.plannedProfit)}（${C.pct(m.plannedProfitRate)}）</div></div>
      <div class="tile"><div class="lb">原価（実績）</div><div class="v">${C.fmt(m.actual)}<small>円</small></div><div class="s">消化率 ${rateTag(m.consumption)}・残り ${money(m.rest)}</div></div>
      <div class="tile"><div class="lb">着地予想の原価</div><div class="v">${C.fmt(m.final)}<small>円</small></div><div class="s">予想粗利 ${money(m.forecastProfit)}（${C.pct(m.forecastProfitRate)}）</div></div>
    </div>
    <div class="card">
      <h2>予算の消化と出来高</h2>
      <div class="row small"><span class="sp">原価 ${C.pct(m.consumption)}</span><span class="muted">縦線＝出来高 ${m.progress == null ? '未入力' : m.progress + '%'}</span></div>
      ${meter(m.consumption, m.progress)}
      <div style="margin-top:10px">${m.alerts.length ? alertsHtml(m.alerts) : '<div class="alert good">✓ 気になる点はありません</div>'}</div>
    </div>
    <div class="card">
      <h2>出来高（累計の進み具合）<span class="sp"></span><button class="btn sm" data-act="addProg">＋ 月の出来高</button></h2>
      ${prog.length ? `<table><tr><th>月</th><th class="num">出来高率（累計）</th><th class="num">出来高金額</th><th></th></tr>
        ${prog.map((p) => `<tr class="click" data-prog="${esc(p.month)}"><td>${esc(p.month)}</td><td class="num">${C.num(p.rate)}%</td><td class="num">${C.fmt(m.contract * C.num(p.rate) / 100)}</td><td class="muted small">直す</td></tr>`).join('')}</table>`
        : '<p class="muted small">月末に「工事全体の何％まで進んだか」を入れると、原価の使い方が早すぎないかを比べます。</p>'}
    </div>
    <div class="card">
      <h2>現場の情報<span class="sp"></span><button class="btn sm" data-act="editSite">直す</button></h2>
      <table>${[['工事番号', s.code], ['発注者', s.client], ['担当', s.person], ['状態', s.status], ['メモ', s.memo]].map(([k, v]) => `<tr><th>${k}</th><td style="white-space:pre-wrap">${esc(v) || '<span class="muted">—</span>'}</td></tr>`).join('')}</table>
      <div class="row" style="margin-top:12px"><span class="sp"></span><button class="btn sm" data-act="copySite">この現場を複製</button><button class="btn sm danger" data-act="delSite">現場を削除</button></div>
    </div>`;
}

/* ---------- 実行予算 ---------- */
const kousyuList = (s) => [...new Set([...(s.budget || []), ...(s.costs || [])].map((l) => l.kousyu).filter(Boolean))];
const BUDGET_FIELDS = (s) => [
  { k: 'kousyu', lb: '工種', list: kousyuList(s), req: true }, { k: 'himoku', lb: '費目', type: 'select', opts: C.HIMOKU },
  { k: 'name', lb: '名称', wide: true }, { k: 'spec', lb: '規格' },
  { k: 'qty', lb: '数量', type: 'number', step: 'any' }, { k: 'unit', lb: '単位', list: ['式', 'm', 'm2', 'm3', 't', '本', '枚', '個', '人', '日', '台', 'kg'] },
  { k: 'price', lb: '単価（円）', type: 'money' }, { k: 'amount', lb: '金額（直接入れる場合）', type: 'money' }, { k: 'calc', type: 'calc' },
  { k: 'note', lb: '備考', wide: true },
];
const cleanLine = (v) => {
  const o = { ...v };
  for (const k of ['qty', 'price']) o[k] = o[k] === '' ? '' : C.num(o[k]);
  if (o.amount === '' || o.amount == null) delete o.amount; else o.amount = C.num(o.amount);
  return o;
};
function renderBudget(s) {
  const groups = new Map();
  (s.budget || []).forEach((l) => { const k = l.kousyu || '（工種なし）'; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(l); });
  const total = C.budgetTotal(s);
  const byH = C.compare(s, 'himoku').filter((r) => r.budget);
  const rows = [...groups].map(([k, ls]) => {
    const st = ls.reduce((a, l) => a + C.lineAmount(l), 0);
    return `<tr class="grp"><td colspan="6">${esc(k)}</td><td class="num">${C.fmt(st)}</td><td class="num small">${C.pct(C.ratio(st, total))}</td></tr>` +
      ls.map((l) => `<tr class="click" data-bline="${l.id}"><td class="small muted">${esc(l.himoku)}</td><td>${esc(l.name)}</td><td class="small">${esc(l.spec)}</td>
        <td class="num">${l.qty === '' || l.qty == null ? '' : Number(l.qty).toLocaleString('ja-JP')}</td><td class="small">${esc(l.unit)}</td>
        <td class="num">${l.price === '' || l.price == null ? '' : C.fmt(l.price)}</td><td class="num">${C.fmt(C.lineAmount(l))}</td><td class="small muted">${esc(l.note)}</td></tr>`).join('');
  }).join('');
  const m = sum(s);
  $('#view').innerHTML = `
    <div class="printhead"><h1>実行予算書　${esc(s.name)}</h1><div>${esc([s.code, s.client, period(s)].filter(Boolean).join('　'))}　作成 ${today()}</div></div>
    <div class="tiles">
      <div class="tile"><div class="lb">実行予算</div><div class="v">${C.fmt(total)}<small>円</small></div><div class="s">${(s.budget || []).length} 行</div></div>
      <div class="tile"><div class="lb">請負金額</div><div class="v">${C.fmt(m.contract)}<small>円</small></div><div class="s">予定粗利 ${money(m.plannedProfit)}（${C.pct(m.plannedProfitRate)}）</div></div>
      ${byH.length ? `<div class="tile"><div class="lb">費目の内訳</div><div class="s">${byH.map((r) => `${esc(r.key)} ${C.fmt(r.budget)}（${C.pct(C.ratio(r.budget, total), 0)}）`).join('<br>')}</div></div>` : ''}
    </div>
    <div class="card">
      <h2>実行予算の明細<span class="sp"></span>
        <span class="noprint row"><button class="btn sm" data-act="impBudget">CSV 読込</button><button class="btn sm" data-act="expBudget">CSV 書出</button><button class="btn sm" data-act="print">印刷</button><button class="btn sm primary" data-act="addBudget">＋ 行を追加</button></span></h2>
      ${(s.budget || []).length ? `<div class="tw"><table>
        <tr><th>費目</th><th>名称</th><th>規格</th><th class="num">数量</th><th>単位</th><th class="num">単価</th><th class="num">金額</th><th>備考</th></tr>
        ${rows}<tr class="tot"><td colspan="6">合計</td><td class="num">${C.fmt(total)}</td><td></td></tr></table></div>`
        : `<p class="muted">工種（土工・型枠工・仮設工 など）と費目（材料費・労務費・外注費・機械経費・経費）ごとに、予算を1行ずつ入れます。<br>Excel の表があれば「CSV 読込」で取り込めます（1行目の見出し：${C.BUDGET_COLS.join('・')}）。</p>`}
    </div>`;
}

/* ---------- 原価入力 ---------- */
const COST_FIELDS = (s) => [
  { k: 'date', lb: '日付', type: 'date', def: today(), req: true }, { k: 'kousyu', lb: '工種', list: kousyuList(s), req: true },
  { k: 'himoku', lb: '費目', type: 'select', opts: C.HIMOKU }, { k: 'vendor', lb: '支払先', list: [...new Set((s.costs || []).map((c) => c.vendor).filter(Boolean))] },
  { k: 'name', lb: '内容', wide: true },
  { k: 'qty', lb: '数量', type: 'number', step: 'any' }, { k: 'unit', lb: '単位', list: ['人', '式', 'm3', 't', '日', '台', 'm', '本'] },
  { k: 'price', lb: '単価（円）', type: 'money' }, { k: 'amount', lb: '金額（税抜・円）', type: 'money' }, { k: 'calc', type: 'calc' },
  { k: 'note', lb: '備考', wide: true },
];
function renderCost(s) {
  const costs = s.costs || [];
  const months = [...new Set(costs.map((c) => String(c.date || '').slice(0, 7)))].sort().reverse();
  const ks = kousyuList(s);
  const un = costs.filter((c) => C.isUnassigned(c.kousyu));
  const kOk = (c) => !ui.costKousyu || (ui.costKousyu === '__un' ? C.isUnassigned(c.kousyu) : c.kousyu === ui.costKousyu);
  const shown = costs.filter((c) => (!ui.costMonth || String(c.date || '').startsWith(ui.costMonth)) && kOk(c))
    .sort((a, b) => String(b.date).localeCompare(String(a.date)));
  const tot = shown.reduce((a, c) => a + C.lineAmount(c), 0);
  const sel = ui.sel;
  if (sel) for (const id of [...sel]) if (!costs.some((c) => c.id === id)) sel.delete(id);
  const picked = sel ? costs.filter((c) => sel.has(c.id)) : [];
  const allOn = sel && shown.length && shown.every((c) => sel.has(c.id));
  const ck = (c) => (sel ? `<input type="checkbox" tabindex="-1" ${sel.has(c.id) ? 'checked' : ''} aria-label="選ぶ">` : '');
  $('#view').innerHTML = `
    <div class="card noprint">
      <h2>原価を入れる</h2>
      <div class="row">
        <button class="btn primary" data-act="addCost">＋ 原価（請求・支払・レシート）</button>
        <button class="btn" data-act="addLabor">＋ 人工（自社の作業員）</button>
        <span class="sp"></span>
        <button class="btn sm" data-act="impBoard">案件ボードから</button><button class="btn sm" data-act="impCost">CSV 読込</button><button class="btn sm" data-act="expCost">CSV 書出</button>
      </div>
      <p class="small muted" style="margin:8px 0 0">金額は税抜で入れます。工種は実行予算と同じ名前にすると予実対比に並びます。${s.link ? `<br>案件ボードの「${esc(s.link.name)}」とつながっています（最後の取り込み ${esc(String(s.link.at || '').slice(0, 10))}）。` : ''}</p>
    </div>
    ${un.length && !sel ? `<div class="alert warn noprint row"><span class="sp">！ 工種が未振分の原価が ${un.length} 件（${C.fmt(un.reduce((a, c) => a + C.lineAmount(c), 0))} 円）あります</span><button class="btn sm" data-act="sortOut">まとめて振り分ける</button></div>` : ''}
    <div class="card">
      <h2>原価の一覧<span class="sp"></span><span class="small muted">${shown.length} 件　合計 ${C.fmt(tot)} 円</span>
        ${costs.length && !sel ? '<button class="btn sm noprint" data-act="selStart">まとめて直す</button>' : ''}</h2>
      <div class="row noprint" style="margin-bottom:8px">
        <select class="sel" data-f="costMonth"><option value="">すべての月</option>${months.map((m) => `<option ${m === ui.costMonth ? 'selected' : ''}>${esc(m)}</option>`).join('')}</select>
        <select class="sel" data-f="costKousyu"><option value="">すべての工種</option>${un.length ? `<option value="__un" ${ui.costKousyu === '__un' ? 'selected' : ''}>未振分だけ（${un.length}）</option>` : ''}${ks.filter((k) => !C.isUnassigned(k)).map((k) => `<option ${k === ui.costKousyu ? 'selected' : ''}>${esc(k)}</option>`).join('')}</select>
        ${sel ? `<span class="sp"></span><button class="btn sm" data-act="selAll">${allOn ? '表示中を全部外す' : `表示中の ${shown.length} 件を全部選ぶ`}</button>` : ''}
      </div>
      ${shown.length ? `<div class="clist ${sel ? 'selecting' : ''}">${shown.map((c) => `<div class="ci ${sel && sel.has(c.id) ? 'on' : ''}" data-cline="${c.id}">${ck(c)}<div class="ci-l"><div>${c.src ? '<span class="tag">ボード</span> ' : ''}${esc(c.name || c.himoku)}${c.vendor ? `<span class="muted">・${esc(c.vendor)}</span>` : ''}</div>
          <div class="small muted">${esc(c.date)}　${C.isUnassigned(c.kousyu) ? '<span class="tag warn">未振分</span>' : esc(c.kousyu)}／${esc(c.himoku)}${c.qty ? `　${Number(c.qty).toLocaleString('ja-JP')}${esc(c.unit || '')}×${C.fmt(c.price)}` : ''}</div></div><div class="num">${C.fmt(C.lineAmount(c))}</div></div>`).join('')}</div>
        <div class="tw wide"><table><tr>${sel ? '<th></th>' : ''}<th>日付</th><th>工種</th><th>費目</th><th>支払先</th><th>内容</th><th class="num">数量</th><th class="num">単価</th><th class="num">金額</th></tr>
        ${shown.map((c) => `<tr class="click ${sel && sel.has(c.id) ? 'on' : ''}" data-cline="${c.id}">${sel ? `<td>${ck(c)}</td>` : ''}<td class="small">${esc(c.date)}</td><td>${C.isUnassigned(c.kousyu) ? '<span class="tag warn">未振分</span>' : esc(c.kousyu)}</td><td class="small muted">${esc(c.himoku)}</td><td>${esc(c.vendor)}</td><td>${c.src ? '<span class="tag" title="案件ボードから取り込んだ行">ボード</span> ' : ''}${esc(c.name)}</td>
          <td class="num small">${c.qty === '' || c.qty == null ? '' : `${Number(c.qty).toLocaleString('ja-JP')}${esc(c.unit || '')}`}</td><td class="num small">${c.price === '' || c.price == null ? '' : C.fmt(c.price)}</td><td class="num">${C.fmt(C.lineAmount(c))}</td></tr>`).join('')}
        </table></div>` : `<p class="muted">${costs.length ? 'この絞り込みに合う原価はありません。' : 'まだ原価がありません。'}</p>`}
    </div>
    ${sel ? `<div class="selbar noprint"><span class="sp"><b>${picked.length}</b> 件を選択<span class="muted">（${C.fmt(picked.reduce((a, c) => a + C.lineAmount(c), 0))} 円）</span></span>
      <button class="btn sm primary" data-act="bulkKousyu" ${picked.length ? '' : 'disabled'}>工種を変える</button>
      <button class="btn sm" data-act="bulkHimoku" ${picked.length ? '' : 'disabled'}>費目を変える</button>
      <button class="btn sm danger" data-act="bulkDel" ${picked.length ? '' : 'disabled'}>削除</button>
      <button class="btn sm" data-act="selEnd">終わる</button></div>` : ''}`;
}

/* ---------- 予実対比 ---------- */
function renderCmp(s) {
  const by = ui.cmpBy;
  const rows = C.compare(s, by);
  const m = sum(s);
  const t = rows.reduce((a, r) => { for (const k of ['budget', 'actual', 'rest', 'remain', 'final', 'diff']) a[k] += r[k]; return a; }, { budget: 0, actual: 0, rest: 0, remain: 0, final: 0, diff: 0 });
  const editable = by === 'kousyu';
  $('#view').innerHTML = `
    <div class="printhead"><h1>予実対比表　${esc(s.name)}</h1><div>${esc([s.code, s.client, period(s)].filter(Boolean).join('　'))}　請負金額 ${C.fmt(m.contract)} 円　出来高 ${m.progress == null ? '—' : m.progress + '%'}　作成 ${today()}</div></div>
    <div class="card">
      <h2>予実対比<span class="sp"></span>
        <span class="noprint row"><button class="btn sm" data-act="expCmp">CSV 書出</button><button class="btn sm" data-act="print">印刷</button></span></h2>
      <div class="chips noprint" style="margin-bottom:10px">${[['kousyu', '工種別'], ['himoku', '費目別'], ['both', '工種×費目']].map(([k, lb]) => `<button class="chip ${by === k ? 'on' : ''}" data-cmp="${k}">${lb}</button>`).join('')}</div>
      ${rows.length ? `<div class="tw"><table>
        <tr><th>${by === 'himoku' ? '費目' : '工種'}</th><th class="num">実行予算</th><th class="num">原価（実績）</th><th style="min-width:110px">消化率</th><th class="num">予算の残り</th><th class="num">${editable ? '今後の見込み ✎' : '今後の見込み'}</th><th class="num">着地予想</th><th class="num">予算との差</th></tr>
        ${rows.map((r) => `<tr><td>${esc(r.key)}${r.budget === 0 && r.actual ? ' <span class="tag warn">予算なし</span>' : ''}</td><td class="num">${C.fmt(r.budget)}</td><td class="num">${C.fmt(r.actual)}</td>
          <td><div class="row" style="flex-wrap:nowrap"><div class="sp">${meter(r.rate)}</div><span class="small num" style="min-width:58px">${rateTag(r.rate)}</span></div></td>
          <td class="num">${money(r.rest)}</td>
          <td class="num">${editable ? `<input class="fc ${r.manual ? 'manual' : ''}" data-fc="${esc(r.key)}" inputmode="decimal" value="${r.manual ? C.fmt(r.remain) : ''}" placeholder="${C.fmt(r.remain)}" aria-label="${esc(r.key)} の今後の見込み">` : C.fmt(r.remain)}</td>
          <td class="num">${C.fmt(r.final)}</td><td class="num">${money(r.diff)}</td></tr>`).join('')}
        <tr class="tot"><td>合計</td><td class="num">${C.fmt(t.budget)}</td><td class="num">${C.fmt(t.actual)}</td><td class="num">${rateTag(C.ratio(t.actual, t.budget))}</td><td class="num">${money(t.rest)}</td><td class="num">${C.fmt(t.remain)}</td><td class="num">${C.fmt(t.final)}</td><td class="num">${money(t.diff)}</td></tr>
      </table></div>
      <p class="small muted">${editable ? '「今後の見込み」は、これから掛かる原価です。空欄なら予算の残り（超過していれば 0）を使います。手で入れた欄は青枠になります。' : '今後の見込みを直すときは「工種別」で入れます。'}</p>`
        : '<p class="muted">実行予算か原価を入れると表が出ます。</p>'}
    </div>
    <div class="tiles">
      <div class="tile"><div class="lb">請負金額</div><div class="v">${C.fmt(m.contract)}<small>円</small></div></div>
      <div class="tile"><div class="lb">着地予想の原価</div><div class="v">${C.fmt(m.final)}<small>円</small></div><div class="s">予算との差 ${money(m.budget - m.final)}</div></div>
      <div class="tile"><div class="lb">予想粗利</div><div class="v">${money(m.forecastProfit)}<small>円</small></div><div class="s">粗利率 ${C.pct(m.forecastProfitRate)}（予定 ${C.pct(m.plannedProfitRate)}）</div></div>
    </div>`;
}

/* ---------- 月別 ---------- */
function renderMonth(s) {
  const ms = C.monthly(s).filter((x) => x.month !== '日付なし');
  const budget = C.budgetTotal(s);
  const contract = C.num(s.contract);
  const prog = Object.fromEntries((s.progress || []).map((p) => [p.month, C.num(p.rate)]));
  $('#view').innerHTML = `
    <div class="card">
      <h2>原価の累計と実行予算</h2>
      ${ms.length ? `<div class="legend"><span>原価の累計</span><span class="over">予算を超えた月</span>${budget ? '<span class="ref">実行予算</span>' : ''}</div>${chart(ms, budget)}` : '<p class="muted">日付のある原価を入れるとグラフが出ます。</p>'}
    </div>
    ${ms.length ? `<div class="card"><h2>月ごとの表</h2><div class="tw"><table>
      <tr><th>月</th><th class="num">その月の原価</th><th class="num">累計</th><th class="num">予算の消化率</th><th class="num">出来高（累計）</th><th class="num">出来高金額</th><th class="num">出来高−原価</th></tr>
      ${ms.map((x) => { const p = prog[x.month]; const pv = p == null ? null : contract * p / 100; return `<tr><td>${esc(x.month)}</td><td class="num">${C.fmt(x.amount)}</td><td class="num">${C.fmt(x.cum)}</td><td class="num">${rateTag(C.ratio(x.cum, budget))}</td><td class="num">${p == null ? '—' : p + '%'}</td><td class="num">${pv == null ? '—' : C.fmt(pv)}</td><td class="num">${pv == null ? '—' : money(pv - x.cum)}</td></tr>`; }).join('')}
    </table></div><p class="small muted">出来高は「概要」で月ごとに入れます。出来高−原価がマイナスの月は、進み具合に比べて原価を使いすぎています。</p></div>` : ''}`;
}
function chart(ms, budget) {
  const W = 720, H = 260, L = 64, R = 12, T = 14, B = 28;
  const max = Math.max(budget, ...ms.map((x) => x.cum)) * 1.08 || 1;
  const step = niceStep(max / 4);
  const y = (v) => T + (H - T - B) * (1 - v / max);
  const bw = Math.min(46, (W - L - R) / ms.length * 0.62);
  const x = (i) => L + (W - L - R) * (i + 0.5) / ms.length;
  let g = '';
  for (let v = 0; v <= max; v += step) g += `<line class="grid" x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}"/><text x="${L - 6}" y="${y(v) + 4}" text-anchor="end">${short(v)}</text>`;
  const bars = ms.map((d, i) => {
    const h = y(0) - y(d.cum); const r = Math.min(4, h / 2, bw / 2);
    const x0 = x(i) - bw / 2, y0 = y(d.cum);
    // 上の角だけ丸める（下は基準線にそろえる）
    const path = `M${x0},${y(0)}V${y0 + r}Q${x0},${y0} ${x0 + r},${y0}H${x0 + bw - r}Q${x0 + bw},${y0} ${x0 + bw},${y0 + r}V${y(0)}Z`;
    const tip = `${d.month}\n累計 ${C.fmt(d.cum)} 円\nその月 ${C.fmt(d.amount)} 円${budget ? `\n消化率 ${C.pct(d.cum / budget)}` : ''}`;
    const lbl = ms.length <= 14 || i % Math.ceil(ms.length / 12) === 0 ? `<text x="${x(i)}" y="${H - 8}" text-anchor="middle">${esc(d.month.slice(2).replace('-', '/'))}</text>` : '';
    return `<g data-tip="${esc(tip)}"><rect class="hit" x="${x(i) - (W - L - R) / ms.length / 2}" y="${T}" width="${(W - L - R) / ms.length}" height="${H - T - B}"/><path class="bar ${budget && d.cum > budget ? 'over' : ''}" d="${path}"/>${lbl}</g>`;
  }).join('');
  const ref = budget ? `<line class="ref" x1="${L}" x2="${W - R}" y1="${y(budget)}" y2="${y(budget)}"/><text x="${W - R}" y="${y(budget) < T + 16 ? y(budget) + 15 : y(budget) - 5}" text-anchor="end">実行予算 ${short(budget)}</text>` : '';
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="月ごとの原価の累計と実行予算">${g}<line class="grid" x1="${L}" x2="${W - R}" y1="${y(0)}" y2="${y(0)}" style="stroke:var(--muted)"/>${bars}${ref}</svg>`;
}
function niceStep(v) { const p = 10 ** Math.floor(Math.log10(v || 1)); const n = v / p; return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * p; }
function short(v) { return v >= 1e8 ? `${+(v / 1e8).toFixed(2)}億` : v >= 1e4 ? `${+(v / 1e4).toFixed(0)}万` : String(Math.round(v)); }

/* ---------- 操作 ---------- */
const cur = () => site(location.hash.split('/')[2]);
const ACTS = {
  addSite,
  sample() { db.sites.push(...sampleSites()); rerender(); toast('サンプルを入れました'); },
  async editSite() {
    const s = cur(); const v = await form('現場の情報を直す', SITE_FIELDS, s);
    if (!v) return; Object.assign(s, v, { contract: C.num(v.contract) }); rerender();
  },
  async delSite() {
    const s = cur();
    if (!(await confirmBox(`「${s.name}」を削除します。予算・原価もすべて消えます`))) return;
    db.sites = db.sites.filter((x) => x !== s); save(); go('#/'); toast('削除しました');
  },
  async copySite() {
    const s = cur();
    const v = await form('この現場を複製（実行予算だけ写します）', [{ k: 'name', lb: '新しい工事名', req: true, wide: true }], { name: `${s.name}（写し）` }, { ok: '複製する' });
    if (!v) return;
    const n = { ...JSON.parse(JSON.stringify(s)), id: uid(), name: v.name, costs: [], progress: [], forecast: {}, status: '見積中', link: null };
    n.budget.forEach((l) => { l.id = uid(); });
    db.sites.unshift(n); save(); go(`#/s/${n.id}/budget`); toast('複製しました');
  },
  async addProg(month) {
    const s = cur(); const p = (s.progress || []).find((x) => x.month === month);
    const v = await form(p ? '出来高を直す' : '月の出来高', [{ k: 'month', lb: '月', type: 'month', req: true, def: today().slice(0, 7) }, { k: 'rate', lb: '出来高率（累計 %）', type: 'number', req: true }], p || {}, { del: !!p });
    if (!v) return;
    const mm = v.month && v.month.match(/^(\d{4})\D(\d{1,2})/);
    if (!v.__del && !mm) return toast('月は 2026-11 の形で入れてください');
    if (mm) v.month = `${mm[1]}-${mm[2].padStart(2, '0')}`;
    s.progress = (s.progress || []).filter((x) => x !== p && (v.__del || x.month !== v.month));
    if (!v.__del) s.progress.push({ month: v.month, rate: Math.min(100, Math.max(0, C.num(v.rate))) });
    rerender();
  },
  async addBudget(id, again) {
    const s = cur(); const l = id && s.budget.find((x) => x.id === id);
    const last = s.budget[s.budget.length - 1] || {};
    const v = await form(l ? '予算の行を直す' : '予算の行を追加', BUDGET_FIELDS(s), l || { kousyu: last.kousyu, himoku: last.himoku }, { del: !!l, ok: l ? '保存' : '追加' });
    if (!v) return;
    if (v.__del) s.budget = s.budget.filter((x) => x !== l);
    else if (l) Object.assign(l, cleanLine(v));
    else s.budget.push({ id: uid(), ...cleanLine(v) });
    rerender();
    if (!l && !v.__del) toast('追加しました');
  },
  async addCost(id, labor) {
    const s = cur(); const c = id && s.costs.find((x) => x.id === id);
    const def = labor ? { himoku: '労務費', unit: '人', name: '人工', price: db.settings.laborPrice || '' } : { kousyu: ui.costKousyu || '', himoku: '材料費' };
    const v = await form(c ? (c.src ? '原価を直す（案件ボードから取り込んだ行：金額・日付は次の取り込みで上書き、工種・費目・備考は残ります）' : '原価を直す') : labor ? '人工を入れる' : '原価を入れる', COST_FIELDS(s), c || def, { del: !!c, ok: c ? '保存' : '入れる' });
    if (!v) return;
    if (v.__del) s.costs = s.costs.filter((x) => x !== c);
    else {
      const o = cleanLine(v);
      if (!C.lineAmount(o)) { toast('金額が 0 円です。金額か 数量×単価 を入れてください'); }
      if (c) Object.assign(c, o); else s.costs.push({ id: uid(), ...o });
      if (labor && o.price) db.settings.laborPrice = o.price;
    }
    rerender();
  },
  addLabor() { return ACTS.addCost(null, true); },
  async impBudget() { await importCSV('budget'); },
  async impCost() { await importCSV('costs'); },
  impBoard() { return importBoard(cur()); },
  sortOut() { ui.costKousyu = '__un'; ui.costMonth = ''; ui.sel = new Set(cur().costs.filter((c) => C.isUnassigned(c.kousyu)).map((c) => c.id)); route(); },
  selStart() { ui.sel = new Set(); route(); },
  selEnd() { ui.sel = null; if (ui.costKousyu === '__un') ui.costKousyu = ''; route(); },
  selAll() {
    const s = cur(); const kOk = (c) => !ui.costKousyu || (ui.costKousyu === '__un' ? C.isUnassigned(c.kousyu) : c.kousyu === ui.costKousyu);
    const shown = s.costs.filter((c) => (!ui.costMonth || String(c.date || '').startsWith(ui.costMonth)) && kOk(c));
    const allOn = shown.every((c) => ui.sel.has(c.id));
    shown.forEach((c) => (allOn ? ui.sel.delete(c.id) : ui.sel.add(c.id))); route();
  },
  async bulkKousyu() {
    const s = cur(); const picked = s.costs.filter((c) => ui.sel.has(c.id));
    const inBudget = [...new Set(s.budget.map((l) => l.kousyu).filter(Boolean))];
    const others = kousyuList(s).filter((k) => !inBudget.includes(k) && !C.isUnassigned(k));
    const opts = [...inBudget, ...others];
    const v = await form(`${picked.length} 件の工種を変える`, [
      ...(opts.length ? [{ k: 'k', lb: '工種（実行予算にある工種が先頭）', type: 'select', opts: ['', ...opts] }] : []),
      { k: 'nk', lb: opts.length ? 'または新しい工種' : '工種', list: [] },
      { type: 'note', html: `合計 ${C.fmt(picked.reduce((a, c) => a + C.lineAmount(c), 0))} 円。案件ボードから取り込んだ行も、次の取り込みでこの工種のまま残ります。` },
    ], {}, { ok: '変える' });
    if (!v) return;
    const k = (v.nk || v.k || '').trim();
    if (!k) return toast('工種を選ぶか入れてください');
    picked.forEach((c) => { c.kousyu = k; });
    ui.sel = new Set();
    if (ui.costKousyu === '__un' && !s.costs.some((c) => C.isUnassigned(c.kousyu))) { ui.costKousyu = ''; ui.sel = null; }
    rerender(); toast(`${picked.length} 件を「${k}」にしました`);
  },
  async bulkHimoku() {
    const s = cur(); const picked = s.costs.filter((c) => ui.sel.has(c.id));
    const v = await form(`${picked.length} 件の費目を変える`, [{ k: 'h', lb: '費目', type: 'select', opts: C.HIMOKU }], {}, { ok: '変える' });
    if (!v) return;
    picked.forEach((c) => { c.himoku = v.h; }); ui.sel = new Set();
    rerender(); toast(`${picked.length} 件を「${v.h}」にしました`);
  },
  async bulkDel() {
    const s = cur(); const picked = s.costs.filter((c) => ui.sel.has(c.id));
    const fromBoard = picked.filter((c) => c.src).length;
    if (!(await confirmBox(`${picked.length} 件の原価を削除します${fromBoard ? `（案件ボードから取り込んだ ${fromBoard} 件は、次の取り込みでまた入ります）` : ''}`))) return;
    s.costs = s.costs.filter((c) => !ui.sel.has(c.id)); ui.sel = new Set();
    rerender(); toast(`${picked.length} 件を削除しました`);
  },
  expBudget() {
    const s = cur();
    download(`実行予算_${s.name}.csv`, C.toCSV([C.BUDGET_COLS, ...s.budget.map((l) => [l.kousyu, l.himoku, l.name, l.spec, l.qty, l.unit, l.price, C.lineAmount(l), l.note])]));
  },
  expCost() {
    const s = cur();
    download(`原価_${s.name}.csv`, C.toCSV([C.COST_COLS, ...[...s.costs].sort((a, b) => String(a.date).localeCompare(String(b.date))).map((l) => [l.date, l.kousyu, l.himoku, l.vendor, l.name, l.qty, l.unit, l.price, C.lineAmount(l), l.note])]));
  },
  expCmp() {
    const s = cur(); const rows = C.compare(s, ui.cmpBy);
    download(`予実対比_${s.name}.csv`, C.toCSV([[ui.cmpBy === 'himoku' ? '費目' : '工種', '実行予算', '原価実績', '消化率%', '予算の残り', '今後の見込み', '着地予想', '予算との差'],
      ...rows.map((r) => [r.key, r.budget, r.actual, r.rate == null ? '' : (r.rate * 100).toFixed(1), r.rest, r.remain, r.final, r.diff])]));
  },
  print() { window.print(); },
};

async function importCSV(kind) {
  const s = cur();
  const f = await pickFile('.csv,text/csv');
  if (!f) return;
  let rows;
  try { rows = C.rowsFromCSV(await readText(f)); } catch (e) { return toast(e.message); }
  rows = rows.filter((r) => C.lineAmount(r) || r.name);
  if (!rows.length) return toast('取り込める行がありませんでした');
  const total = rows.reduce((a, r) => a + C.lineAmount(r), 0);
  const label = kind === 'budget' ? '実行予算' : '原価';
  const v = await form(`${label}に ${rows.length} 行（${C.fmt(total)} 円）を取り込みます`, [{ k: 'mode', lb: '今ある行は', type: 'select', opts: ['残して後ろに足す', '消して入れ替える'] }], {}, { ok: '取り込む' });
  if (!v) return;
  const items = rows.map((r) => ({ id: uid(), himoku: '経費', ...r, himoku: r.himoku || C.guessHimoku(r.name) }));
  s[kind] = v.mode === '消して入れ替える' ? items : [...(s[kind] || []), ...items];
  rerender(); toast(`${rows.length} 行を取り込みました`);
}

/* ---------- 案件ボードから取り込む ---------- */
async function importBoard(target) {
  const f = await pickFile('.json,application/json');
  if (!f) return;
  let p;
  try { p = L.readPayload(await f.text()); } catch (e) { return toast(e.message); }
  const src = p.site;
  let s = target, isNew = false;
  if (s) {
    if (s.link && s.link.srcId !== src.srcId && !(await confirmBox(`この現場は案件ボードの「${s.link.name}」とつながっています。「${src.name || src.title}」につなぎ直しますか（前に取り込んだ行は消えます）`, 'つなぎ直す'))) return;
  } else {
    s = db.sites.find((x) => x.link && x.link.srcId === src.srcId);
    if (!s) {
      const it = await menu(`「${src.name || src.title}」をどの現場に入れますか`, [{ lb: '＋ 新しい現場として作る', s: null }, ...db.sites.map((x) => ({ lb: x.name || '（名前なし）', s: x }))]);
      if (!it) return;
      s = it.s;
      if (!s) {
        s = { id: uid(), name: src.title || src.name || '案件ボードの現場', client: '', contract: 0, status: '施工中', start: src.start || '', end: src.end || '', person: '',
          memo: `案件ボードの「${src.name || src.title}」から作りました。${src.budget ? `案件ボードの予算：${C.fmt(src.budget)} 円` : ''}`, budget: [], costs: [], forecast: {}, progress: [] };
        isNew = true;
      }
    }
  }
  const prev = s.link && s.link.srcId === src.srcId ? s.link : {};
  const opt = await form(`案件ボードから取り込む：${src.name || src.title}`, [
    { type: 'note', html: `経費 ${p.receipts.length} 件・日報 ${p.dailies.length} 日分があります。経費は税抜に直して入れます（税額がない伝票は 10% で計算）。` },
    { k: 'kousyu', lb: '新しく入る行の工種（あとで直せます）', list: kousyuList(s), def: prev.kousyu || '未振分', req: true },
    { k: 'laborPrice', lb: '自社の人工の単価（円・空欄なら入れない）', type: 'money', def: prev.laborPrice ?? db.settings.laborPrice ?? '' },
    { k: 'partnerPrice', lb: '協力業者の人工の単価（円・空欄なら入れない）', type: 'money', def: prev.partnerPrice ?? '' },
    { type: 'note', html: '協力業者の請求書を経費で入れている場合は、協力業者の人工は空欄にしてください（二重になります）。' },
  ], {}, { ok: '次へ' });
  if (!opt) return;
  const lp = C.num(opt.laborPrice), pp = C.num(opt.partnerPrice);
  const pl = L.plan(s, L.toCostRows(p, { laborPrice: lp, partnerPrice: pp }));
  if (!pl.add.length && !pl.update.length && !pl.remove.length) {
    s.link = { srcId: src.srcId, name: src.name || src.title, at: new Date().toISOString(), kousyu: opt.kousyu, laborPrice: lp, partnerPrice: pp };
    if (isNew) db.sites.unshift(s);
    save(); go(`#/s/${s.id}/cost`); return toast(`変わったところはありません（${pl.same} 件は取り込み済み）`);
  }
  const ok = await form('取り込みの確認', [{ type: 'note', html:
    `「${esc(s.name)}」の原価に<br>追加 <b>${pl.add.length}</b> 件・更新 <b>${pl.update.length}</b> 件・削除 <b>${pl.remove.length}</b> 件（案件ボードで消えた伝票・日報）<br>` +
    `原価が <b>${pl.delta >= 0 ? '+' : ''}${C.fmt(pl.delta)}</b> 円変わります。${pl.same ? `<br>${pl.same} 件は取り込み済みで変わりません。` : ''}` }], {}, { ok: '取り込む' });
  if (!ok) return;
  L.apply(s, pl, opt.kousyu, uid);
  s.link = { srcId: src.srcId, name: src.name || src.title, at: new Date().toISOString(), kousyu: opt.kousyu, laborPrice: lp, partnerPrice: pp };
  if (lp) db.settings.laborPrice = lp;
  if (isNew) db.sites.unshift(s);
  save(); go(`#/s/${s.id}/cost`);
  toast(`取り込みました（追加 ${pl.add.length}・更新 ${pl.update.length}・削除 ${pl.remove.length}）`);
}

document.addEventListener('click', (e) => {
  const t = e.target;
  const a = t.closest('[data-act]'); if (a) { e.preventDefault(); return ACTS[a.dataset.act](); }
  const o = t.closest('[data-open]'); if (o) return go(`#/s/${o.dataset.open}/over`);
  const fl = t.closest('[data-filter]'); if (fl) { ui.filter = fl.dataset.filter; return route(); }
  const cm = t.closest('[data-cmp]'); if (cm) { ui.cmpBy = cm.dataset.cmp; return route(); }
  const b = t.closest('[data-bline]'); if (b) return ACTS.addBudget(b.dataset.bline);
  const c = t.closest('[data-cline]');
  if (c && ui.sel) { const id = c.dataset.cline; if (ui.sel.has(id)) ui.sel.delete(id); else ui.sel.add(id); return route(); }
  if (c) return ACTS.addCost(c.dataset.cline);
  const p = t.closest('[data-prog]'); if (p) return ACTS.addProg(p.dataset.prog);
});
document.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.matches('[data-open]')) e.target.click(); });
document.addEventListener('change', (e) => {
  const t = e.target;
  if (t.dataset.f) { ui[t.dataset.f] = t.value; route(); }
  if (t.dataset.fc !== undefined) {
    const s = cur(); s.forecast = s.forecast || {};
    if (t.value.trim() === '') delete s.forecast[t.dataset.fc]; else s.forecast[t.dataset.fc] = C.num(t.value);
    rerender();
  }
});
// グラフのツールチップ
document.addEventListener('pointermove', (e) => {
  const g = e.target.closest?.('[data-tip]'); const tip = $('#tip');
  if (!g) { tip.hidden = true; return; }
  tip.textContent = g.dataset.tip; tip.hidden = false;
  const w = tip.offsetWidth;
  tip.style.left = `${Math.min(e.clientX + 14, innerWidth - w - 8)}px`; tip.style.top = `${e.clientY + 14}px`;
});

/* ---------- メニュー ---------- */
$('#btnMenu').onclick = async () => {
  const it = await menu('メニュー', [
    { lb: '＋ 現場を追加', f: addSite },
    '-',
    { lb: '案件ボードから取り込む', f: () => importBoard(null) },
    { lb: '全データを保存（バックアップ）', f: () => { download(`現場原価_バックアップ_${today()}.json`, JSON.stringify(db, null, 1), 'application/json'); } },
    { lb: 'バックアップから戻す', f: restore },
    { lb: 'サンプルの現場を入れる', f: ACTS.sample },
    { lb: '設定', f: settings },
    '-',
    { lb: '使い方', f: help },
  ]);
  if (it) it.f();
};
async function restore() {
  const f = await pickFile('.json,application/json'); if (!f) return;
  try {
    const d = JSON.parse(await f.text());
    if (!Array.isArray(d.sites)) throw new Error();
    if (!(await confirmBox(`${d.sites.length} 現場のデータで、今のデータを置き換えます`, '置き換える'))) return;
    db = { settings: { warnRate: 90, ...d.settings }, sites: d.sites }; save(); go('#/'); toast('戻しました');
  } catch { toast('このファイルは読めませんでした'); }
}
async function settings() {
  const v = await form('設定', [
    { k: 'warnRate', lb: '注意を出す消化率（%）', type: 'number' },
    { k: 'laborPrice', lb: '人工の単価（円・初期値）', type: 'money' },
  ], db.settings);
  if (!v) return;
  db.settings.warnRate = C.num(v.warnRate) || 90; db.settings.laborPrice = C.num(v.laborPrice) || '';
  rerender();
}
function help() {
  form('使い方', [], {}, { ok: 'わかった' });
  $('#dlgForm .form').outerHTML = `<div class="small" style="line-height:1.8">
    <b>1. 現場を追加</b>：工事名と請負金額（税抜）を入れます。<br>
    <b>2. 実行予算</b>：工種ごと・費目ごとに予算を入れます（Excel から CSV で取り込み可）。<br>
    <b>3. 原価入力</b>：請求書・支払・レシート・人工を、日付・工種・費目をつけて入れます。<br>
    <b>4. 予実対比</b>：工種別・費目別に、予算と実績、残り、着地予想を比べます。これから掛かる額が予算の残りと違うときは「今後の見込み」に入れます。<br>
    <b>5. 概要</b>：月末に出来高（何％進んだか）を入れると、原価が先行していないかを知らせます。<br>
    データはこの端末のブラウザに保存されます。ときどき「全データを保存」でバックアップしてください。</div>`;
}

/* ---------- サンプル ---------- */
function sampleSites() {
  const B = (kousyu, himoku, name, spec, qty, unit, price) => ({ id: uid(), kousyu, himoku, name, spec, qty, unit, price });
  const K = (date, kousyu, himoku, vendor, name, qty, unit, price, amount) => ({ id: uid(), date, kousyu, himoku, vendor, name, qty, unit, price, ...(amount ? { amount } : {}) });
  const y = new Date().getFullYear(), mo = new Date().getMonth() + 1;
  const ym = (d) => { const t = new Date(y, mo - 1 + d, 1); return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}`; };
  const m2 = ym(-2), m1 = ym(-1), m0 = ym(0);
  return [{
    id: uid(), name: '（サンプル）市道1号線 側溝改良工事', code: 'R7-012', client: '○○市', contract: 18500000, status: '施工中',
    start: `${m2}-01`, end: `${ym(2)}-28`, person: '', memo: 'サンプルです。不要になったら「現場を削除」で消してください。',
    budget: [
      B('準備工', '経費', '測量・丁張', '', 1, '式', 380000),
      B('土工', '労務費', '掘削・床付', '普通作業員', 40, '人', 24000),
      B('土工', '機械経費', 'バックホウ', '0.45m3 リース', 20, '日', 32000),
      B('土工', '外注費', '残土運搬・処分', '', 280, 'm3', 4500),
      B('側溝工', '材料費', 'U型側溝', '300×300×2000', 220, '本', 9800),
      B('側溝工', '材料費', '基礎砕石', 'RC-40', 60, 'm3', 4200),
      B('側溝工', '労務費', '据付', '', 60, '人', 25000),
      B('舗装工', '外注費', 'As 舗装復旧', 't=5cm', 450, 'm2', 3600),
      B('仮設工', '経費', '交通誘導員', '', 90, '人', 17000),
      B('現場管理費', '経費', '共通経費', '', 1, '式', 1200000),
    ],
    costs: [
      K(`${m2}-08`, '準備工', '経費', '○○測量', '測量・丁張', 1, '式', 350000),
      K(`${m2}-20`, '土工', '労務費', '自社', '人工', 18, '人', 24000),
      K(`${m2}-28`, '土工', '機械経費', '△△リース', 'バックホウ', 12, '日', 32000),
      K(`${m2}-28`, '仮設工', '経費', '□□警備', '交通誘導員', 40, '人', 17000),
      K(`${m1}-10`, '側溝工', '材料費', '××建材', 'U型側溝', 140, '本', 9800),
      K(`${m1}-15`, '土工', '外注費', '◇◇運輸', '残土運搬・処分', 210, 'm3', 4600),
      K(`${m1}-25`, '土工', '労務費', '自社', '人工', 30, '人', 24000),
      K(`${m1}-25`, '側溝工', '労務費', '自社', '人工', 26, '人', 25000),
      K(`${m1}-30`, '仮設工', '経費', '□□警備', '交通誘導員', 45, '人', 17000),
      K(`${m0}-05`, '側溝工', '材料費', '××建材', '基礎砕石', 38, 'm3', 4200),
      K(`${m0}-06`, '現場管理費', '経費', '各社', '共通経費（月分）', '', '', '', 420000),
    ],
    forecast: { 土工: 180000 },
    progress: [{ month: m2, rate: 15 }, { month: m1, rate: 45 }],
  }];
}

/* ---------- はじめ ---------- */
route();
if ('serviceWorker' in navigator && location.protocol !== 'file:') navigator.serviceWorker.register('sw.js').catch(() => {});
