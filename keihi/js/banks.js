// 振込先の入力を楽にする（画面に依存しない）
// - 主な銀行を名前から選ぶ（金融機関コードは全国銀行協会の一覧で確かめたもの。支店コードは通帳・キャッシュカードで確かめてもらう）
// - ゆうちょ銀行の「記号・番号」から、ほかの銀行から振り込むときの店番・預金種目・口座番号を出す
// - ひらがな・半角カナをカタカナに
// 銀行名のカナは振込データの「任意」の欄に使うだけ（振込はコードで届く）

// [コード, 銀行名, カナ（全銀の表記・小さい字は大きく）, 探すときの別名]
export const BANKS = [
  ['0001', 'みずほ銀行', 'ミズホ', 'mizuho'],
  ['0005', '三菱UFJ銀行', 'ミツビシユーエフジエイ', 'mufg 三菱東京 東京三菱'],
  ['0009', '三井住友銀行', 'ミツイスミトモ', 'smbc'],
  ['0010', 'りそな銀行', 'リソナ', 'resona'],
  ['0017', '埼玉りそな銀行', 'サイタマリソナ', 'resona'],
  ['0033', 'PayPay銀行', 'ペイペイ', 'ジャパンネット paypay'],
  ['0034', 'セブン銀行', 'セブン', 'seven'],
  ['0035', 'ソニー銀行', 'ソニー', 'sony'],
  ['0036', '楽天銀行', 'ラクテン', 'rakuten'],
  ['0038', '住信SBIネット銀行', 'スミシンエスビーアイネツト', 'sbi ネット'],
  ['0039', 'auじぶん銀行', 'エーユージブン', 'じぶん au'],
  ['0040', 'イオン銀行', 'イオン', 'aeon'],
  ['0043', 'みんなの銀行', 'ミンナノ', 'minna'],
  ['0288', '三菱UFJ信託銀行', 'ミツビシユーエフジエイシンタク', 'mufg 信託'],
  ['0294', '三井住友信託銀行', 'ミツイスミトモシンタク', 'smtb 信託'],
  ['0310', 'GMOあおぞらネット銀行', 'ジーエムオーアオゾラネツト', 'gmo'],
  ['0397', 'SBI新生銀行', 'エスビーアイシンセイ', '新生 shinsei sbi'],
  ['0398', 'あおぞら銀行', 'アオゾラ', 'aozora'],
  ['9900', 'ゆうちょ銀行', 'ユウチヨ', '郵便局 郵貯 yucho japanpost'],
  ['0116', '北海道銀行', 'ホツカイドウ', 'どうぎん'],
  ['0501', '北洋銀行', 'ホクヨウ', ''],
  ['0125', '七十七銀行', 'シチジユウシチ', '77'],
  ['0128', '群馬銀行', 'グンマ', 'ぐんぎん'],
  ['0130', '常陽銀行', 'ジヨウヨウ', ''],
  ['0134', '千葉銀行', 'チバ', 'ちばぎん'],
  ['0137', 'きらぼし銀行', 'キラボシ', '八千代 東京都民'],
  ['0138', '横浜銀行', 'ヨコハマ', 'はまぎん'],
  ['0143', '八十二長野銀行', 'ハチジユウニナガノ', '八十二 82 長野'],
  ['0149', '静岡銀行', 'シズオカ', 'しずぎん'],
  ['0153', '十六銀行', 'ジユウロク', '16'],
  ['0158', '京都銀行', 'キヨウト', ''],
  ['0169', '広島銀行', 'ヒロシマ', 'ひろぎん'],
  ['0177', '福岡銀行', 'フクオカ', 'ふくぎん'],
  ['0190', '西日本シティ銀行', 'ニシニツポンシテイ', ''],
];
export const YUCHO = '9900';

// カタカナに（ひらがな・半角カナ → 全角カナ。空白は 1 つに）
export function toKatakana(s) {
  return String(s ?? '').normalize('NFKC').replace(/[ぁ-ゖ]/g, (c) => String.fromCharCode(c.charCodeAt(0) + 0x60)).replace(/\s+/g, ' ').trim();
}
const key = (s) => toKatakana(s).toLowerCase().replace(/[\s・]/g, '').replace(/銀行$/, '');
const smallToLarge = (s) => s.replace(/[ァィゥェォッャュョ]/g, (c) => String.fromCharCode(c.charCodeAt(0) + 1));

// 銀行を名前・読み・コードで探す（コードが合うもの → 名前の先頭が合うもの → 名前のどこかに合うもの）
export function findBanks(q, limit = 6) {
  const k = key(q);
  if (!k) return [];
  const hit = [];
  for (const [code, name, kana, alias] of BANKS) {
    const names = [name, kana, ...String(alias || '').split(/\s+/)].filter(Boolean).map(key);
    let score = 0;
    if (/^\d+$/.test(k) && code.startsWith(k)) score = 3;
    else if (names.some((n) => n.startsWith(k) || smallToLarge(n).startsWith(smallToLarge(k)))) score = 2;
    else if (names.some((n) => n.includes(k) || smallToLarge(n).includes(smallToLarge(k)))) score = 1;
    if (score) hit.push({ code, name, kana, score });
  }
  return hit.sort((a, b) => b.score - a.score).slice(0, limit).map(({ code, name, kana }) => ({ code, name, kana }));
}
export const bankByCode = (code) => { const b = BANKS.find((x) => x[0] === String(code || '')); return b ? { code: b[0], name: b[1], kana: b[2] } : null; };

// ゆうちょ銀行: 記号（5 けた）・番号 → 振込用の店番・預金種目・口座番号
// 総合口座・通常貯金（記号が 1 で始まる）: 店番 = 記号の 2・3 けた目 + 8、普通、口座番号 = 番号の最後の 1 を除いて 7 けた（足りなければ前に 0）
// 振替口座（記号が 0 で始まる）: 店番 = 記号の 2・3 けた目 + 9、当座、口座番号 = 番号を 7 けた（前に 0）。記号と番号の間の 1 けたは使わない
const KANJI = '〇一二三四五六七八九';
const READ = ['ゼロ', 'イチ', 'ニ', 'サン', 'ヨン', 'ゴ', 'ロク', 'ナナ', 'ハチ', 'キユウ'];
const onlyDigits = (s) => String(s ?? '').normalize('NFKC').replace(/\D/g, '');
export function yuchoAccount(kigo, bango) {
  const k = onlyDigits(kigo); const b = onlyDigits(bango).replace(/^0+(?=\d)/, '');
  if (!/^[01]\d{4}$/.test(k)) return { error: '記号は 1 か 0 で始まる 5 けたの数字です（通帳の表紙・キャッシュカードに書いてあります）' };
  if (!b) return { error: '番号を入れてください' };
  const furikae = k[0] === '0';
  let number;
  if (!furikae) {
    if (b.length > 8) return { error: '番号は 8 けたまでです' };
    if (b.slice(-1) !== '1') return { error: '番号のいちばん最後の数字は「1」のはずです。通帳を確かめてください' };
    if (b.length < 2) return { error: '番号が短すぎます。通帳を確かめてください' };
    number = b.slice(0, -1).padStart(7, '0');
  } else {
    if (b.length > 6) return { error: '振替口座の番号は 6 けたまでです（記号と番号の間の 1 けたは入れません）' };
    number = b.padStart(7, '0');
  }
  const branchCode = `${k[1]}${k[2]}${furikae ? '9' : '8'}`;
  return {
    bankCode: YUCHO, bankName: 'ユウチヨ', branchCode,
    branchName: [...branchCode].map((d) => READ[+d]).join(''),
    branchKanji: `${[...branchCode].map((d) => KANJI[+d]).join('')}店`,
    type: furikae ? '2' : '1', number, kigo: k, bango: onlyDigits(bango),
  };
}
