// データを守る: この端末のデータが「消えても戻せる状態か」を判断する（画面に依存しない）
// - Google ドライブ・同期フォルダにつないでいれば守られている
// - そうでなければ、最後のバックアップからの日数で知らせる
// - iPhone の Safari のタブで使っていると、しばらく開かないとデータが消されることがある（ホーム画面に追加すれば消えない）
const K = 'rakukeihi.lastBackup';
const SNOOZE = 'rakukeihi.protectSnooze';
const ls = { get: (k) => { try { return localStorage.getItem(k); } catch (_) { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch (_) { /* 容量不足など */ } } };

export const lastBackup = () => +ls.get(K) || 0;
export const markBackup = (t = Date.now()) => ls.set(K, String(t));
export const snoozed = (now = Date.now()) => (+ls.get(SNOOZE) || 0) > now;
export const snooze = (days = 3, now = Date.now()) => ls.set(SNOOZE, String(now + days * 86400000));

export const isIOS = () => typeof navigator !== 'undefined' && (/iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1));
export const isStandalone = () => typeof window !== 'undefined' && ((window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) || window.navigator.standalone === true);

export const STALE_DAYS = 14;
// 戻り値: { level: 'ok' | 'warn', reason, days }
// reason: empty（データなし）・drive・folder（同期で守られている）・recent・new（はじめたばかり）・ios-tab・never・old
export function protection({ count = 0, oldest = 0, drive = false, folder = false, last = 0, now = Date.now(), ios = false, standalone = true } = {}) {
  if (!count) return { level: 'ok', reason: 'empty', days: null };
  if (drive) return { level: 'ok', reason: 'drive', days: null };
  if (folder) return { level: 'ok', reason: 'folder', days: null };
  const days = last ? Math.floor((now - last) / 86400000) : null;
  if (ios && !standalone) return { level: 'warn', reason: 'ios-tab', days };
  if (last && days < STALE_DAYS) return { level: 'ok', reason: 'recent', days };
  const age = oldest ? Math.floor((now - oldest) / 86400000) : 0;
  if (!last && age < 3 && count < 10) return { level: 'ok', reason: 'new', days };
  return { level: 'warn', reason: last ? 'old' : 'never', days };
}
