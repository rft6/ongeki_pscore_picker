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

test('レート対象曲ページからプラチナスコア枠の曲一覧を取り出す', () => {
  const doc = new DOMParser().parseFromString(RATING_TARGET_HTML, 'text/html');
  const result = parseRatingTargetMusic(doc);

  // プラチナスコア枠の曲のみ取得する
  assert.deepStrictEqual(result, [
    {
      title: 'テスト曲3',
      difficulty: 'EXPERT',
      level: '13',
      idx: 'idx_platinum_1',
      platinumScore: 2978,
      platinumMaxScore: 3038,
    },
  ]);

  // 新曲枠の曲（テスト曲1・2）、候補曲（テスト曲4）、見出し外の要素は含まれない
  const titles = result.map((music) => music.title);
  assert.ok(!titles.includes("Test & Song's 1"));
  assert.ok(!titles.includes('テスト曲2'));
  assert.ok(!titles.includes('テスト曲4'));
  assert.ok(!titles.some((title) => title.includes('プレイヤー情報')));
});

test('プラチナスコア枠が無い場合は空配列を返す', () => {
  const html = RATING_TARGET_HTML.replace('title_ratingmusic_new_platinum.png', 'title_ratingmusic_best.png');
  const doc = new DOMParser().parseFromString(html, 'text/html');
  assert.deepStrictEqual(parseRatingTargetMusic(doc), []);
});

test('レート対象曲ページを取得して曲一覧を返す', async () => {
  let requestedPath = '';
  const fetchFn = async (requestPath) => {
    requestedPath = requestPath;
    return { ok: true, text: async () => RATING_TARGET_HTML };
  };
  const result = await fetchRatingTargetMusic(fetchFn);
  assert.strictEqual(requestedPath, '/ongeki-mobile/home/ratingTargetMusic/');
  assert.strictEqual(result.length, 1);
  assert.strictEqual(result[0].title, 'テスト曲3');
});
