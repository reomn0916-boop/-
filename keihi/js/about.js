// 版・更新のお知らせ・問い合わせ・規約への同意（画面に依存しない部分）
// 配布する人は ../../config.js の PROVIDER（問い合わせ先）と TERMS_VERSION（同意を求めるとき）を書く
import * as CONFIG from '../../config.js';

export const APP_VERSION = '2026.12.1';
// 税・インボイスなどのルール（少額減価償却資産・インボイスの経過措置・2割/3割特例など）を最後に確かめた日
export const RULES_CHECKED = '2026-12-05';
export const RULES_STALE_DAYS = 365;

// 更新の内容（新しい順）。お知らせに出す
export const CHANGES = [
  { v: '2026.12.1', date: '2026-12-05', items: [
    '支払先を入れると、前回の科目・登録番号（インボイス）が自動で入ります',
    '内容・目的の候補、飲食の人数・相手先の候補、よく使う区間のボタンで、打つ文字が少なくなりました',
    '会社のルールで必ず書く欄に「必須」の印。出す前に、足りないところをまとめて直せます',
    '確認待ちは、保存すると次の確認待ちが開きます',
    '「いまの現場」を決めておくと、新しい経費に自動で入ります',
    '［総務に出す］ボタン 1 つで提出できます',
    '振込先は銀行を名前で探せます。ゆうちょ銀行は記号・番号から自動で直します',
    'データが消えないように、バックアップやホーム画面への追加をお知らせします',
    '利用規約・プライバシーポリシー（ひな形）と問い合わせの画面',
    '少額減価償却資産の上限（2026年4月以後の取得は 40万円未満）に合わせました',
  ] },
];

const ls = {
  get: (k) => { try { return localStorage.getItem(k); } catch (_) { return null; } },
  set: (k, v) => { try { localStorage.setItem(k, v); } catch (_) { /* 容量不足など */ } },
  del: (k) => { try { localStorage.removeItem(k); } catch (_) { /* なし */ } },
};

// ---- 提供者（問い合わせ先） ----
export function provider() {
  const p = CONFIG.PROVIDER || {};
  const s = (k) => String(p[k] ?? '').trim();
  return { name: s('name'), email: s('email'), tel: s('tel'), url: s('url'), hours: s('hours'), address: s('address') };
}
export const hasProvider = () => { const p = provider(); return !!(p.name || p.email || p.tel || p.url); };

// ---- 版の比べ方（2026.12.1 < 2026.12.2 < 2027.1.1） ----
export function cmpVersion(a, b) {
  const x = String(a || '0').split('.').map((n) => +n || 0); const y = String(b || '0').split('.').map((n) => +n || 0);
  for (let i = 0; i < Math.max(x.length, y.length); i++) { const d = (x[i] || 0) - (y[i] || 0); if (d) return d > 0 ? 1 : -1; }
  return 0;
}

// ---- 新しい版のお知らせ ----
const SEEN = 'rakukeihi.seenVersion';
// 前に開いた版より新しい変更点。はじめて使う人（データなし）には出さない
export function whatsNew({ hasData = false } = {}) {
  const seen = ls.get(SEEN);
  if (!seen) { if (!hasData) { ls.set(SEEN, APP_VERSION); return []; } return CHANGES.filter((c) => cmpVersion(c.v, APP_VERSION) <= 0).slice(0, 1); }
  return CHANGES.filter((c) => cmpVersion(c.v, seen) > 0 && cmpVersion(c.v, APP_VERSION) <= 0);
}
export const markSeen = () => ls.set(SEEN, APP_VERSION);

// サービスワーカーが新しくなったら知らせる（開いたままの画面は古いままなので、読み込み直してもらう）
export function watchUpdates(onUpdate) {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
  const had = !!navigator.serviceWorker.controller;
  let told = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (had && !told) { told = true; onUpdate(); } });
  // しばらく開きっぱなしの画面でも、前に出したときに新しい版を確かめる（1 時間に 1 回まで）
  let last = Date.now();
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible' || Date.now() - last < 3600000) return;
    last = Date.now();
    navigator.serviceWorker.getRegistration().then((r) => r && r.update()).catch(() => {});
  });
}

// ---- 税のルールを確かめた日 ----
export function rulesInfo(now = Date.now()) {
  const days = Math.floor((now - Date.parse(`${RULES_CHECKED}T00:00:00`)) / 86400000);
  const [y, m, d] = RULES_CHECKED.split('-').map(Number);
  return { checked: RULES_CHECKED, label: `${y}年${m}月${d}日`, days, stale: days > RULES_STALE_DAYS };
}

// ---- 規約への同意（config.js の TERMS_VERSION を書いたときだけ） ----
const AGREED = 'rakukeihi.agreedTerms';
export const termsVersion = () => String(CONFIG.TERMS_VERSION || '').trim();
export const needsAgreement = () => !!termsVersion() && ls.get(AGREED) !== termsVersion();
export const agree = () => ls.set(AGREED, termsVersion());
export const agreedVersion = () => ls.get(AGREED) || '';

// ---- 最近のエラー（問い合わせのときに一緒に送れるように。個人の情報は消してから残す） ----
const ERR = 'rakukeihi.errors';
const MAX_ERR = 20;
export function scrub(s) {
  return String(s ?? '')
    .replace(/https?:\/\/[^\s?#"')]+[?#][^\s"')]*/g, (u) => u.replace(/[?#].*$/, '?…')) // URL のパラメータ（ファイル ID・トークンなど）
    .replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, '（メール）')
    .replace(/\d{6,}/g, '###') // 口座番号・電話番号・登録番号など
    .replace(/sk-ant-[\w-]+/g, '（キー）')
    .slice(0, 200);
}
export function logError(message, where = '') {
  const m = scrub(message);
  if (!m) return;
  let list = [];
  try { list = JSON.parse(ls.get(ERR) || '[]'); } catch (_) { list = []; }
  const last = list[list.length - 1];
  if (last && last.m === m && Date.now() - last.t < 60000) { last.n = (last.n || 1) + 1; } else list.push({ t: Date.now(), m, w: scrub(where).slice(0, 80) });
  ls.set(ERR, JSON.stringify(list.slice(-MAX_ERR)));
}
export const recentErrors = () => { try { return JSON.parse(ls.get(ERR) || '[]'); } catch (_) { return []; } };
export const clearErrors = () => ls.del(ERR);
export function installErrorLog() {
  if (typeof window === 'undefined') return;
  window.addEventListener('error', (ev) => { if (ev && ev.message) logError(ev.message, ev.filename ? `${String(ev.filename).split('/').pop()}:${ev.lineno || ''}` : ''); });
  window.addEventListener('unhandledrejection', (ev) => { const r = ev && ev.reason; if (r && r.name === 'LockedError') return; logError(r && r.message ? `${r.name || 'Error'}: ${r.message}` : String(r), 'promise'); });
}

// ---- 端末のようす（名前・金額・取引先などは入れない） ----
export function deviceSummary(ua = typeof navigator !== 'undefined' ? navigator.userAgent : '') {
  const os = /iPhone/.test(ua) ? 'iPhone' : /iPad/.test(ua) ? 'iPad' : /Android/.test(ua) ? 'Android' : /Windows/.test(ua) ? 'Windows' : /Mac OS X|Macintosh/.test(ua) ? 'Mac' : /Linux/.test(ua) ? 'Linux' : 'その他';
  const osv = (ua.match(/OS (\d+)[._](\d+)/) || ua.match(/Android (\d+(?:\.\d+)?)/) || [])[1] || '';
  const br = /Edg\//.test(ua) ? 'Edge' : /CriOS|Chrome\//.test(ua) ? 'Chrome' : /FxiOS|Firefox\//.test(ua) ? 'Firefox' : /Safari\//.test(ua) ? 'Safari' : 'ブラウザ';
  const brv = (ua.match(/(?:Edg|CriOS|Chrome|FxiOS|Firefox|Version)\/(\d+)/) || [])[1] || '';
  const ver = !osv ? '' : os === 'iPhone' || os === 'iPad' ? `（iOS ${osv}）` : ` ${osv}`;
  return `${os}${ver}・${br}${brv ? ` ${brv}` : ''}`;
}
// 問い合わせに付ける情報（本人が見てから送る）
export function diagnostics({ app = 'phone', counts = {}, sync = '', backup = 0, standalone = false, now = Date.now() } = {}) {
  const errs = recentErrors().slice(-5);
  const when = (t) => { const d = new Date(t); return `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };
  return [
    `ラク経費 ${APP_VERSION}（${app === 'pc' ? 'パソコン版' : 'スマホ版'}）`,
    `端末: ${deviceSummary()}${app === 'pc' ? '' : `・ホーム画面から: ${standalone ? 'はい' : 'いいえ'}`}`,
    `経費: ${counts.expenses ?? '-'} 件（確認待ち ${counts.drafts ?? '-'} 件）`,
    `同期: ${sync || 'なし'}`,
    `最後のバックアップ: ${backup ? `${Math.max(0, Math.floor((now - backup) / 86400000))} 日前` : 'まだ'}`,
    `税のルールの確認日: ${rulesInfo(now).label}`,
    errs.length ? `最近のエラー:\n${errs.map((e) => `- ${when(e.t)} ${e.m}${e.n > 1 ? `（${e.n} 回）` : ''}${e.w ? ` [${e.w}]` : ''}`).join('\n')}` : '最近のエラー: なし',
  ].join('\n');
}
export function mailtoHref(diag, { subject = 'ラク経費の問い合わせ' } = {}) {
  const p = provider();
  if (!p.email) return '';
  const body = `（ここに、困っていること・やろうとしたことを書いてください）\n\n\n---- 端末の情報（名前や金額は入っていません） ----\n${diag}`;
  return `mailto:${encodeURIComponent(p.email).replace(/%40/g, '@')}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}
