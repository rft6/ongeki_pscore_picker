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
  fetchJson,
  fetchRateData,
  calcPlatinumStars,
  findScoreConstCandidates,
  findScoreConst,
  levelToConstCandidates,
  estimateScoreConst,
  findPlatinumRate,
  calcPlatinumRates,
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

// プラチナスコアのレート値表（実データ）
const RATE_TABLE = require('../pscore_rate.json');

// テスト用の譜面定数データ（曲名は架空）
const SCORE_CONST_LIST = [
  { title: 'テスト曲3', difficulty: 'Expert', level: '13', const: 13.5 },
  { title: 'テスト曲3', difficulty: 'Master', level: '14+', const: 14.8 },
  // 同名・同難易度でレベル違いの曲
  { title: '同名曲', difficulty: 'Master', level: '14+', const: 14.8 },
  { title: '同名曲', difficulty: 'Master', level: '14', const: 14.3 },
  // 同名・同難易度・同レベルで譜面定数違いの曲（譜面定数を決められない）
  { title: '同名曲', difficulty: 'Expert', level: '11+', const: 11.7 },
  { title: '同名曲', difficulty: 'Expert', level: '11+', const: 11.9 },
  // 同名・同難易度・同レベルで譜面定数も同じ曲（譜面定数は決められる）
  { title: '同名曲', difficulty: 'Basic', level: '2', const: 2.0 },
  { title: '同名曲', difficulty: 'Basic', level: '2', const: 2.0 },
];

test('プラチナスコア率から☆の数を求める', () => {
  // 94%未満は☆なし
  assert.strictEqual(calcPlatinumStars(0, 1000), 0);
  assert.strictEqual(calcPlatinumStars(939, 1000), 0);
  // 94%以上95%未満は☆1 … 98%以上99%未満は☆5
  assert.strictEqual(calcPlatinumStars(940, 1000), 1);
  assert.strictEqual(calcPlatinumStars(949, 1000), 1);
  assert.strictEqual(calcPlatinumStars(950, 1000), 2);
  assert.strictEqual(calcPlatinumStars(960, 1000), 3);
  assert.strictEqual(calcPlatinumStars(970, 1000), 4);
  assert.strictEqual(calcPlatinumStars(980, 1000), 5);
  assert.strictEqual(calcPlatinumStars(989, 1000), 5);
  // 99%以上も☆5（最大）
  assert.strictEqual(calcPlatinumStars(990, 1000), 5);
  assert.strictEqual(calcPlatinumStars(1000, 1000), 5);
  // 実際のスコア（2,978 / 3,038 = 98.02%）
  assert.strictEqual(calcPlatinumStars(2978, 3038), 5);
});

test('プラチナスコアが不正な場合は☆の数を null とする', () => {
  assert.strictEqual(calcPlatinumStars(null, 3038), null);
  assert.strictEqual(calcPlatinumStars(2978, null), null);
  assert.strictEqual(calcPlatinumStars(0, 0), null);
});

test('曲名・難易度・レベルから譜面定数を探す', () => {
  // 難易度の大文字・小文字は区別しない
  assert.strictEqual(findScoreConst(SCORE_CONST_LIST, { title: 'テスト曲3', difficulty: 'EXPERT', level: '13' }), 13.5);
  assert.strictEqual(findScoreConst(SCORE_CONST_LIST, { title: 'テスト曲3', difficulty: 'MASTER', level: '14+' }), 14.8);
  // 同名曲はレベルで区別する
  assert.strictEqual(findScoreConst(SCORE_CONST_LIST, { title: '同名曲', difficulty: 'MASTER', level: '14' }), 14.3);
  // 候補の譜面定数がすべて同じなら決められる
  assert.strictEqual(findScoreConst(SCORE_CONST_LIST, { title: '同名曲', difficulty: 'BASIC', level: '2' }), 2.0);
});

test('譜面定数が見つからない・1つに決められない場合は null を返す', () => {
  assert.strictEqual(findScoreConst(SCORE_CONST_LIST, { title: '未登録曲', difficulty: 'MASTER', level: '14' }), null);
  assert.strictEqual(findScoreConst(SCORE_CONST_LIST, { title: 'テスト曲3', difficulty: 'LUNATIC', level: '13' }), null);
  assert.strictEqual(findScoreConst(SCORE_CONST_LIST, { title: 'テスト曲3', difficulty: 'EXPERT', level: '13+' }), null);
  assert.strictEqual(findScoreConst(SCORE_CONST_LIST, { title: '同名曲', difficulty: 'EXPERT', level: '11+' }), null);
});

test('譜面定数と☆の数からレート値を求める', () => {
  assert.strictEqual(findPlatinumRate(RATE_TABLE, 13.5, 1), 0.182);
  assert.strictEqual(findPlatinumRate(RATE_TABLE, 13.5, 5), 0.911);
  assert.strictEqual(findPlatinumRate(RATE_TABLE, 15.7, 5), 1.232);
  assert.strictEqual(findPlatinumRate(RATE_TABLE, 7.7, 3), 0.177);
  // 小数の誤差があっても対応する譜面定数を引ける
  assert.strictEqual(findPlatinumRate(RATE_TABLE, 0.1 + 0.2 + 13.2, 2), 0.364);
  // ☆なしはレート値 0
  assert.strictEqual(findPlatinumRate(RATE_TABLE, 13.5, 0), 0);
});

test('レート値を求められない場合は null を返す', () => {
  assert.strictEqual(findPlatinumRate(RATE_TABLE, null, 5), null);
  assert.strictEqual(findPlatinumRate(RATE_TABLE, 13.5, null), null);
  // レート値表に無い譜面定数
  assert.strictEqual(findPlatinumRate(RATE_TABLE, 16.0, 5), null);
});

test('曲名・難易度・レベルが一致する譜面定数の候補を探す', () => {
  assert.deepStrictEqual(findScoreConstCandidates(SCORE_CONST_LIST, { title: '同名曲', difficulty: 'EXPERT', level: '11+' }), [11.7, 11.9]);
  assert.deepStrictEqual(findScoreConstCandidates(SCORE_CONST_LIST, { title: '同名曲', difficulty: 'BASIC', level: '2' }), [2.0]);
  assert.deepStrictEqual(findScoreConstCandidates(SCORE_CONST_LIST, { title: '未登録曲', difficulty: 'MASTER', level: '14' }), []);
});

test('レベル表記から取りうる譜面定数を求める', () => {
  assert.deepStrictEqual(levelToConstCandidates(RATE_TABLE, '13'), [13.0, 13.1, 13.2, 13.3, 13.4, 13.5, 13.6]);
  assert.deepStrictEqual(levelToConstCandidates(RATE_TABLE, '13+'), [13.7, 13.8, 13.9]);
  assert.deepStrictEqual(levelToConstCandidates(RATE_TABLE, '15+'), [15.7]);
  // レート値表に無い譜面定数は含まない
  assert.deepStrictEqual(levelToConstCandidates(RATE_TABLE, '7'), [7.0, 7.4]);
  // 不正なレベル表記
  assert.deepStrictEqual(levelToConstCandidates(RATE_TABLE, ''), []);
  assert.deepStrictEqual(levelToConstCandidates(RATE_TABLE, '13++'), []);
});

test('前後の曲のレート値の範囲に収まる最も低い譜面定数を推測値とする', () => {
  // ☆5: 13.7 = 0.938, 13.8 = 0.952, 13.9 = 0.966
  assert.strictEqual(estimateScoreConst(RATE_TABLE, [13.7, 13.8, 13.9], 5, 0.966, 0.952), 13.8);
  assert.strictEqual(estimateScoreConst(RATE_TABLE, [13.7, 13.8, 13.9], 5, Infinity, 0), 13.7);
  // 範囲に収まる候補が無い
  assert.strictEqual(estimateScoreConst(RATE_TABLE, [13.7, 13.8, 13.9], 5, 0.924, 0), null);
  assert.strictEqual(estimateScoreConst(RATE_TABLE, [], 5, Infinity, 0), null);
});

/**
 * テスト用のプラチナスコア枠の曲情報を作成する
 * @param {string} title 曲名
 * @param {string} level レベル表記
 * @param {number} percent プラチナスコア率（%）
 */
function createMusic(title, level, percent) {
  return { title, difficulty: 'MASTER', level, idx: `idx_${title}`, platinumScore: percent * 10, platinumMaxScore: 1000 };
}

/**
 * calcPlatinumRates の結果から、確認する項目だけを取り出す
 * @param {object[]} result calcPlatinumRates の結果
 */
function pickRateFields(result) {
  return result.map(({ title, const: scoreConst, constSource, stars, rate }) => ({ title, const: scoreConst, constSource, stars, rate }));
}

// 推測のテスト用の譜面定数データ（曲名は架空）
const ESTIMATE_SCORE_CONST_LIST = [
  { title: '曲A', difficulty: 'Master', level: '13+', const: 13.9 },
  { title: '曲B', difficulty: 'Master', level: '13+', const: 13.8 },
  { title: '曲C', difficulty: 'Master', level: '13', const: 13.6 },
  { title: '曲D', difficulty: 'Master', level: '13', const: 13.3 },
  { title: '曲E', difficulty: 'Master', level: '12', const: 12.0 },
  { title: '曲F', difficulty: 'Master', level: '11+', const: 11.8 },
  // 同名・同難易度・同レベルで譜面定数違いの曲
  { title: '同名曲', difficulty: 'Master', level: '11+', const: 11.7 },
  { title: '同名曲', difficulty: 'Master', level: '11+', const: 11.9 },
];

test('プラチナスコア枠の各曲に譜面定数・☆の数・レート値を付け加える', () => {
  const doc = new DOMParser().parseFromString(RATING_TARGET_HTML, 'text/html');
  const result = calcPlatinumRates(parseRatingTargetMusic(doc), SCORE_CONST_LIST, RATE_TABLE);

  assert.deepStrictEqual(result, [
    {
      title: 'テスト曲3',
      difficulty: 'EXPERT',
      level: '13',
      idx: 'idx_platinum_1',
      platinumScore: 2978,
      platinumMaxScore: 3038,
      const: 13.5,
      constSource: 'data',
      stars: 5,
      rate: 0.911,
    },
  ]);
});

test('譜面定数データに無い曲は、レベル表記と前後の曲のレート値から譜面定数を推測する', () => {
  const result = calcPlatinumRates([
    createMusic('曲A', '13+', 99), // ☆5 0.966
    createMusic('未登録曲1', '13+', 99), // ☆5 13.7〜13.9 のうち 0.952〜0.966 → 13.8
    createMusic('曲B', '13+', 99), // ☆5 0.952
    createMusic('曲C', '13', 99), // ☆5 0.924
    createMusic('未登録曲2', '14+', 97), // ☆4 14.7〜14.9 のうち 0.884〜0.924 → 14.9（0.888）
    createMusic('曲D', '13', 98), // ☆5 0.884
  ], ESTIMATE_SCORE_CONST_LIST, RATE_TABLE);

  assert.deepStrictEqual(pickRateFields(result), [
    { title: '曲A', const: 13.9, constSource: 'data', stars: 5, rate: 0.966 },
    { title: '未登録曲1', const: 13.8, constSource: 'estimated', stars: 5, rate: 0.952 },
    { title: '曲B', const: 13.8, constSource: 'data', stars: 5, rate: 0.952 },
    { title: '曲C', const: 13.6, constSource: 'data', stars: 5, rate: 0.924 },
    { title: '未登録曲2', const: 14.9, constSource: 'estimated', stars: 4, rate: 0.888 },
    { title: '曲D', const: 13.3, constSource: 'data', stars: 5, rate: 0.884 },
  ]);
});

test('同名曲で譜面定数が決まらない曲は、候補の中から前後の曲のレート値で推測する', () => {
  const result = calcPlatinumRates([
    createMusic('曲E', '12', 99), // ☆5 0.72
    createMusic('同名曲', '11+', 99), // ☆5 11.7（0.684）・11.9（0.708）のうち 0.696〜0.72 → 11.9
    createMusic('曲F', '11+', 99), // ☆5 0.696
  ], ESTIMATE_SCORE_CONST_LIST, RATE_TABLE);

  assert.deepStrictEqual(pickRateFields(result)[1], { title: '同名曲', const: 11.9, constSource: 'estimated', stars: 5, rate: 0.708 });
});

test('先頭・末尾の曲や連続する推測対象の曲は、譜面定数データで決まった曲だけを手がかりにする', () => {
  const result = calcPlatinumRates([
    createMusic('未登録曲1', '14', 99), // 上限なし・下限 0.952 → ☆5 14.0〜14.6 の最小 14.0（0.98）
    createMusic('曲B', '13+', 99), // ☆5 0.952
    createMusic('未登録曲2', '13+', 99), // 上限 0.952・下限 0.924 → 13.7（0.938）
    createMusic('未登録曲3', '13+', 99), // 未登録曲2の推測値は使わず、同じく 13.7
    createMusic('曲C', '13', 99), // ☆5 0.924
    createMusic('未登録曲4', '12+', 90), // ☆0 は下限なしで最小の 12.7（レート値 0）
  ], ESTIMATE_SCORE_CONST_LIST, RATE_TABLE);

  assert.deepStrictEqual(pickRateFields(result), [
    { title: '未登録曲1', const: 14.0, constSource: 'estimated', stars: 5, rate: 0.98 },
    { title: '曲B', const: 13.8, constSource: 'data', stars: 5, rate: 0.952 },
    { title: '未登録曲2', const: 13.7, constSource: 'estimated', stars: 5, rate: 0.938 },
    { title: '未登録曲3', const: 13.7, constSource: 'estimated', stars: 5, rate: 0.938 },
    { title: '曲C', const: 13.6, constSource: 'data', stars: 5, rate: 0.924 },
    { title: '未登録曲4', const: 12.7, constSource: 'estimated', stars: 0, rate: 0 },
  ]);
});

test('前後の曲のレート値の範囲に収まる候補が無い曲は推測できない', () => {
  const result = calcPlatinumRates([
    createMusic('曲C', '13', 99), // ☆5 0.924
    createMusic('未登録曲1', '14', 99), // ☆5 14.0〜14.6 はすべて 0.924 を超える
    { ...createMusic('未登録曲2', '14', 99), platinumScore: null }, // スコア不正
    createMusic('曲D', '13', 98),
  ], ESTIMATE_SCORE_CONST_LIST, RATE_TABLE);

  assert.deepStrictEqual(pickRateFields(result).slice(1, 3), [
    { title: '未登録曲1', const: null, constSource: null, stars: 5, rate: null },
    { title: '未登録曲2', const: null, constSource: null, stars: null, rate: null },
  ]);
});

test('JSONの取得に失敗した場合はエラーになる', async () => {
  const fetchFn = createMockFetch({ ok: false, status: 404 });
  await assert.rejects(fetchJson('https://example.com/dummy.json', fetchFn), /ステータス: 404/);
});

test('譜面定数データとレート値表を取得する', async () => {
  const requestedUrls = [];
  const fetchFn = async (url) => {
    requestedUrls.push(url);
    const body = url.endsWith('/score_const.json') ? SCORE_CONST_LIST : RATE_TABLE;
    return { ok: true, json: async () => body };
  };
  const result = await fetchRateData(fetchFn);
  assert.deepStrictEqual(requestedUrls.sort(), [
    'https://rft6.github.io/ongeki_pscore_picker/pscore_rate.json',
    'https://rft6.github.io/ongeki_pscore_picker/score_const.json',
  ]);
  assert.strictEqual(result.scoreConstList, SCORE_CONST_LIST);
  assert.strictEqual(result.rateTable, RATE_TABLE);
});
