// picker.js のテスト（実行: npm install 後に npm test）
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('jsdom');
const {
  isOngekiNet,
  isLoggedInUrl,
  checkLoggedIn,
  parseNumber,
  fetchDocument,
  parseRatingTargetMusic,
  fetchRatingTargetMusic,
} = require('../js/picker.js');

// ブラウザのDOMParserをjsdomで代用する
globalThis.DOMParser = new JSDOM().window.DOMParser;

// レート対象曲ページのテスト用HTML（曲名・スコアは架空）
const RATING_TARGET_HTML = fs.readFileSync(path.join(__dirname, 'fixtures', 'ratingTargetMusic.html'), 'utf8');

test('オンゲキNETのホスト名は true を返す', () => {
  assert.strictEqual(isOngekiNet('ongeki-net.com'), true);
});

test('オンゲキNET以外のホスト名は false を返す', () => {
  assert.strictEqual(isOngekiNet('example.com'), false);
  assert.strictEqual(isOngekiNet('rft6.github.io'), false);
  assert.strictEqual(isOngekiNet(''), false);
});

test('ホームページ配下のURLはログイン済みと判定する', () => {
  assert.strictEqual(isLoggedInUrl('https://ongeki-net.com/ongeki-mobile/home/'), true);
  assert.strictEqual(isLoggedInUrl('https://ongeki-net.com/ongeki-mobile/home/ratingTargetMusic/'), true);
});

test('ホームページ以外へリダイレクトされたURLは未ログインと判定する', () => {
  assert.strictEqual(isLoggedInUrl('https://ongeki-net.com/ongeki-mobile/'), false);
  assert.strictEqual(isLoggedInUrl('https://ongeki-net.com/ongeki-mobile/error/'), false);
  assert.strictEqual(isLoggedInUrl('https://example.com/ongeki-mobile/home/'), false);
  assert.strictEqual(isLoggedInUrl(''), false);
});

/**
 * テスト用のfetch関数を作成する
 * @param {object} response 返却するレスポンス
 */
function createMockFetch(response) {
  return async () => response;
}

test('ホームページを取得できればログイン済みとなる', async () => {
  const fetchFn = createMockFetch({ ok: true, url: 'https://ongeki-net.com/ongeki-mobile/home/' });
  assert.strictEqual(await checkLoggedIn(fetchFn), true);
});

test('ログインページへリダイレクトされた場合は未ログインとなる', async () => {
  const fetchFn = createMockFetch({ ok: true, url: 'https://ongeki-net.com/ongeki-mobile/' });
  assert.strictEqual(await checkLoggedIn(fetchFn), false);
});

test('エラーステータスの場合は未ログインとなる', async () => {
  const fetchFn = createMockFetch({ ok: false, url: 'https://ongeki-net.com/ongeki-mobile/home/' });
  assert.strictEqual(await checkLoggedIn(fetchFn), false);
});

test('通信エラーの場合は未ログインとなる', async () => {
  const fetchFn = async () => { throw new Error('network error'); };
  assert.strictEqual(await checkLoggedIn(fetchFn), false);
});

test('カンマ区切りの数値文字列を数値に変換する', () => {
  assert.strictEqual(parseNumber('1,007,846'), 1007846);
  assert.strictEqual(parseNumber(' 2,978 '), 2978);
  assert.strictEqual(parseNumber(''), null);
  assert.strictEqual(parseNumber('---'), null);
});

test('ページ取得に失敗した場合はエラーになる', async () => {
  const fetchFn = createMockFetch({ ok: false, status: 503 });
  await assert.rejects(fetchDocument('/dummy/', fetchFn), /ステータス: 503/);
});

test('取得したHTMLをドキュメントとして返す', async () => {
  const fetchFn = createMockFetch({ ok: true, text: async () => '<div class="music_label">曲名</div>' });
  const doc = await fetchDocument('/dummy/', fetchFn);
  assert.strictEqual(doc.querySelector('.music_label').textContent, '曲名');
});

test('レート対象曲ページから枠ごとの曲一覧を取り出す', () => {
  const doc = new DOMParser().parseFromString(RATING_TARGET_HTML, 'text/html');
  const result = parseRatingTargetMusic(doc);

  // 新曲枠・ベスト枠・プラチナスコア枠のみ取得する（曲が無い枠は空配列）
  assert.deepStrictEqual(Object.keys(result), ['new', 'best', 'platinum']);
  assert.strictEqual(result.new.length, 2);
  assert.strictEqual(result.best.length, 0);
  assert.strictEqual(result.platinum.length, 1);

  // テクニカルスコアの曲
  assert.deepStrictEqual(result.new[0], {
    title: "Test & Song's 1",
    difficulty: 'MASTER',
    level: '14+',
    idx: 'idx_new_1',
    technicalScore: 1007846,
    platinumScore: null,
    platinumMaxScore: null,
  });
  assert.strictEqual(result.new[1].difficulty, 'LUNATIC');
  assert.strictEqual(result.new[1].technicalScore, 998000);

  // プラチナスコアの曲
  assert.deepStrictEqual(result.platinum[0], {
    title: 'テスト曲3',
    difficulty: 'EXPERT',
    level: '13',
    idx: 'idx_platinum_1',
    technicalScore: null,
    platinumScore: 2978,
    platinumMaxScore: 3038,
  });

  // 見出し外の要素や候補曲（ベスト枠候補のテスト曲4）は含まれない
  const titles = Object.values(result).flat().map((music) => music.title);
  assert.ok(!titles.includes('テスト曲4'));
  assert.ok(!titles.some((title) => title.includes('プレイヤー情報')));
});

test('レート対象曲ページを取得して曲一覧を返す', async () => {
  let requestedPath = '';
  const fetchFn = async (requestPath) => {
    requestedPath = requestPath;
    return { ok: true, text: async () => RATING_TARGET_HTML };
  };
  const result = await fetchRatingTargetMusic(fetchFn);
  assert.strictEqual(requestedPath, '/ongeki-mobile/home/ratingTargetMusic/');
  assert.strictEqual(result.new.length, 2);
  assert.strictEqual(result.platinum.length, 1);
});
