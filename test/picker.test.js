// picker.js のテスト（実行: npm install 後に npm test）
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('jsdom');
const {
  isOngekiNet,
  isLoggedInUrl,
  parseNumber,
  fetchHtml,
  fetchDocument,
  parseCourseName,
  isPremiumCourse,
  fetchAccountStatus,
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
  parseMusicScoreList,
  fetchMusicScoreList,
  calcLowerRate,
  calcRequiredScore,
  toBaseTitle,
  mergeSoloVersions,
  resolveScoreConst,
  calcPlatinumTarget,
  pickCandidates,
  pickLowestConstMusic,
  showCandidates,
  findSkippableDifficulties,
  showProgress,
  hideProgress,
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

// ユーザー設定ページのテスト用HTML（コース表示部分のみ）
const USER_OPTION_HTML = fs.readFileSync(path.join(__dirname, 'fixtures', 'userOption.html'), 'utf8');

/**
 * HTML文字列をドキュメントに変換する
 * @param {string} html 変換するHTML
 */
function parseHtml(html) {
  return new DOMParser().parseFromString(html, 'text/html');
}

test('ユーザー設定ページから加入中のコース名を取り出す', () => {
  assert.strictEqual(parseCourseName(parseHtml(USER_OPTION_HTML)), 'オンゲキプレミアムコース');
  const standard = USER_OPTION_HTML.replace('オンゲキプレミアムコース', 'スタンダードコース');
  assert.strictEqual(parseCourseName(parseHtml(standard)), 'スタンダードコース');
});

test('コース表示が無い・空の場合はコース名を null とする', () => {
  assert.strictEqual(parseCourseName(parseHtml('<div class="border_block"><table><tr><td>x</td></tr></table></div>')), null);
  const empty = USER_OPTION_HTML.replace('オンゲキプレミアムコース', '');
  assert.strictEqual(parseCourseName(parseHtml(empty)), null);
});

test('オンゲキプレミアムコースかどうかを判定する', () => {
  assert.strictEqual(isPremiumCourse('オンゲキプレミアムコース'), true);
  assert.strictEqual(isPremiumCourse('スタンダードコース'), false);
  assert.strictEqual(isPremiumCourse(null), false);
});

test('ユーザー設定ページを取得して、ログイン済みであることとコース名を返す', async () => {
  const requested = [];
  const fetchFn = async (url) => {
    requested.push(url);
    return { ok: true, url: 'https://ongeki-net.com/ongeki-mobile/home/userOption/', text: async () => USER_OPTION_HTML };
  };
  assert.deepStrictEqual(await fetchAccountStatus(fetchFn), { loggedIn: true, courseName: 'オンゲキプレミアムコース' });
  // ログイン確認とコース確認を1回の取得で済ませる
  assert.deepStrictEqual(requested, ['/ongeki-mobile/home/userOption/']);
});

test('ログインページへリダイレクトされた場合は未ログインとなる', async () => {
  const fetchFn = createMockFetch({ ok: true, url: 'https://ongeki-net.com/ongeki-mobile/', text: async () => '' });
  assert.deepStrictEqual(await fetchAccountStatus(fetchFn), { loggedIn: false, courseName: null });
});

test('エラーステータスの場合は未ログインとなる', async () => {
  const fetchFn = createMockFetch({ ok: false, status: 500, url: 'https://ongeki-net.com/ongeki-mobile/home/userOption/' });
  assert.deepStrictEqual(await fetchAccountStatus(fetchFn), { loggedIn: false, courseName: null });
});

test('通信エラーの場合は未ログインとなる', async () => {
  const fetchFn = async () => { throw new Error('network error'); };
  assert.deepStrictEqual(await fetchAccountStatus(fetchFn), { loggedIn: false, courseName: null });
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
  // 返した配列を書き換えても、次の検索結果には影響しない
  findScoreConstCandidates(SCORE_CONST_LIST, { title: '同名曲', difficulty: 'EXPERT', level: '11+' }).push(99);
  assert.deepStrictEqual(findScoreConstCandidates(SCORE_CONST_LIST, { title: '同名曲', difficulty: 'expert', level: '11+' }), [11.7, 11.9]);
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
  const fetchFn = async (url, options) => {
    requestedUrls.push(url);
    // 更新されたデータがすぐ反映されるよう、キャッシュの再検証を指定していること
    assert.strictEqual(options && options.cache, 'no-cache');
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

// 難易度別スコアページのテスト用HTML（曲名・スコアは架空）
const MUSIC_SCORE_HTML = fs.readFileSync(path.join(__dirname, 'fixtures', 'musicScoreLevel.html'), 'utf8');

test('難易度別スコアページから曲ごとのスコア一覧を取り出す', () => {
  const doc = new DOMParser().parseFromString(MUSIC_SCORE_HTML, 'text/html');
  const result = parseMusicScoreList(doc);

  // 「詳細」ボタンは含まれず、未プレイの曲はプラチナスコアが null になる
  assert.deepStrictEqual(result, [
    { title: 'スコア曲1', difficulty: 'EXPERT', level: '13', idx: 'idx_score_1', platinumScore: 1999, platinumMaxScore: 2040 },
    { title: 'スコア曲2', difficulty: 'EXPERT', level: '13+', idx: 'idx_score_2', platinumScore: 0, platinumMaxScore: 1266 },
    { title: '未プレイ曲', difficulty: 'EXPERT', level: '13', idx: 'idx_score_3', platinumScore: null, platinumMaxScore: null },
  ]);
});

test('全難易度の難易度別スコアページを順に取得してスコア一覧を返す', async () => {
  const requestedPaths = [];
  const fetchFn = async (requestPath) => {
    requestedPaths.push(requestPath);
    return { ok: true, text: async () => MUSIC_SCORE_HTML };
  };
  const result = await fetchMusicScoreList(fetchFn);
  assert.deepStrictEqual(requestedPaths, [0, 1, 2, 3, 10].map(
    (diff) => `/ongeki-mobile/record/musicScoreLevel/search/?version=99&diff=${diff}`,
  ));
  assert.strictEqual(result.length, 15);
});

test('指定した難易度のスコアページだけを取得する', async () => {
  const requestedPaths = [];
  const progress = [];
  const fetchFn = async (requestPath) => {
    requestedPaths.push(requestPath);
    return { ok: true, text: async () => MUSIC_SCORE_HTML };
  };
  const result = await fetchMusicScoreList(
    fetchFn,
    (info) => progress.push(info),
    [{ diff: 3, name: 'MASTER' }, { diff: 10, name: 'LUNATIC' }],
  );
  assert.deepStrictEqual(requestedPaths, [
    '/ongeki-mobile/record/musicScoreLevel/search/?version=99&diff=3',
    '/ongeki-mobile/record/musicScoreLevel/search/?version=99&diff=10',
  ]);
  assert.deepStrictEqual(progress, [
    { name: 'MASTER', index: 1, total: 2 },
    { name: 'LUNATIC', index: 2, total: 2 },
  ]);
  assert.strictEqual(result.length, 6);
});

test('難易度別スコアページを取得するたびに進捗を知らせる', async () => {
  const progress = [];
  const fetchFn = async () => ({ ok: true, text: async () => MUSIC_SCORE_HTML });
  await fetchMusicScoreList(fetchFn, (info) => progress.push(info));
  assert.deepStrictEqual(progress, [
    { name: 'BASIC', index: 1, total: 5 },
    { name: 'ADVANCED', index: 2, total: 5 },
    { name: 'EXPERT', index: 3, total: 5 },
    { name: 'MASTER', index: 4, total: 5 },
    { name: 'LUNATIC', index: 5, total: 5 },
  ]);
});

test('同時に取得するスコアページは1ページだけとし、解析の前に次のページの取得を始める', async () => {
  const events = [];
  let inFlight = 0;
  let maxInFlight = 0;
  const fetchFn = async (requestPath) => {
    const diff = requestPath.split('diff=')[1];
    events.push(`fetch:${diff}`);
    inFlight += 1;
    maxInFlight = Math.max(maxInFlight, inFlight);
    await new Promise((resolve) => setTimeout(resolve, 5));
    return {
      ok: true,
      text: async () => {
        inFlight -= 1;
        return MUSIC_SCORE_HTML;
      },
    };
  };
  const originalDOMParser = globalThis.DOMParser;
  globalThis.DOMParser = class extends originalDOMParser {
    parseFromString(...args) {
      events.push('parse');
      return super.parseFromString(...args);
    }
  };
  try {
    const result = await fetchMusicScoreList(fetchFn, () => {}, [{ diff: 3, name: 'MASTER' }, { diff: 10, name: 'LUNATIC' }]);
    assert.strictEqual(result.length, 6);
  } finally {
    globalThis.DOMParser = originalDOMParser;
  }
  assert.strictEqual(maxInFlight, 1);
  assert.deepStrictEqual(events, ['fetch:3', 'fetch:10', 'parse', 'parse']);
});

test('難易度別スコアページの取得に失敗した場合はエラーになる', async () => {
  const fetchFn = createMockFetch({ ok: false, status: 503 });
  await assert.rejects(fetchMusicScoreList(fetchFn), /ステータス: 503/);
});

/**
 * 上限曲数（50曲）まで埋まったプラチナスコア枠を作成する
 * 指定した曲の後ろを、レート値 0.95 の曲で埋める
 * @param {object[]} musicList 枠に入れる曲
 */
function fillPlatinumSection(musicList) {
  const fillers = Array.from({ length: 50 - musicList.length }, (_, i) => (
    { title: `埋め曲${i}`, difficulty: 'MASTER', level: '14', rate: 0.95 }));
  return [...musicList, ...fillers];
}

test('プラチナスコア枠の下限のレート値は、レートを計算できた曲の最小値とする', () => {
  assert.strictEqual(calcLowerRate(fillPlatinumSection([{ rate: 0.966 }, { rate: null }, { rate: 0.884 }, { rate: 0.924 }])), 0.884);
  assert.strictEqual(calcLowerRate(Array.from({ length: 50 }, () => ({ rate: null }))), null);
});

test('プラチナスコア枠が50曲まで埋まっていない場合、下限のレート値は 0 とする', () => {
  assert.strictEqual(calcLowerRate(Array.from({ length: 49 }, () => ({ rate: 0.95 }))), 0);
  assert.strictEqual(calcLowerRate([]), 0);
});

test('☆の数になるために必要なプラチナスコアを求める', () => {
  assert.strictEqual(calcRequiredScore(1000, 1), 940);
  assert.strictEqual(calcRequiredScore(1000, 5), 980);
  // 端数は切り上げる（2,040 × 98% = 1,999.2）
  assert.strictEqual(calcRequiredScore(2040, 5), 2000);
  assert.strictEqual(calcRequiredScore(3038, 5), 2978);
  // 求めたスコアでちょうど☆の数が上がる
  assert.strictEqual(calcPlatinumStars(calcRequiredScore(2040, 5), 2040), 5);
  assert.strictEqual(calcPlatinumStars(calcRequiredScore(2040, 5) - 1, 2040), 4);
});

test('候補を探す曲の譜面定数を決める', () => {
  assert.deepStrictEqual(
    resolveScoreConst(SCORE_CONST_LIST, RATE_TABLE, { title: 'テスト曲3', difficulty: 'EXPERT', level: '13' }),
    { scoreConst: 13.5, constSource: 'data' },
  );
  // 1つに決まらない場合は候補の中で最も低い譜面定数とする
  assert.deepStrictEqual(
    resolveScoreConst(SCORE_CONST_LIST, RATE_TABLE, { title: '同名曲', difficulty: 'EXPERT', level: '11+' }),
    { scoreConst: 11.7, constSource: 'estimated' },
  );
  // 譜面定数データに無い場合はレベル表記の範囲で最も低い譜面定数とする
  assert.deepStrictEqual(
    resolveScoreConst(SCORE_CONST_LIST, RATE_TABLE, { title: '未登録曲', difficulty: 'MASTER', level: '13+' }),
    { scoreConst: 13.7, constSource: 'estimated' },
  );
  assert.strictEqual(resolveScoreConst(SCORE_CONST_LIST, RATE_TABLE, { title: '未登録曲', difficulty: 'MASTER', level: '' }), null);
});

test('枠の下限を超えるために必要な☆の数とプラチナスコアを求める', () => {
  // 13.0 ☆4（0.676）→ ☆5（0.845）で下限 0.8 を超える
  assert.deepStrictEqual(
    calcPlatinumTarget({ platinumScore: 1999, platinumMaxScore: 2040 }, 13.0, RATE_TABLE, 0.8),
    { targetStars: 5, targetRate: 0.845, requiredScore: 2000, scoreGap: 1, rateGain: 0.045 },
  );
  // 14.0 ☆0 → ☆3（0.588）では足りず、☆4（0.784）で下限 0.7 を超える
  assert.deepStrictEqual(
    calcPlatinumTarget({ platinumScore: 900, platinumMaxScore: 1000 }, 14.0, RATE_TABLE, 0.7),
    { targetStars: 4, targetRate: 0.784, requiredScore: 970, scoreGap: 70, rateGain: 0.084 },
  );
});

test('枠の下限を超えられない・既に超えている・スコアが無い曲は対象外とする', () => {
  // ☆5（0.845）でも下限と同じで、合計値は増えない
  assert.strictEqual(calcPlatinumTarget({ platinumScore: 1999, platinumMaxScore: 2040 }, 13.0, RATE_TABLE, 0.845), null);
  // 現在のレート値（0.911）で既に下限を超えている
  assert.strictEqual(calcPlatinumTarget({ platinumScore: 990, platinumMaxScore: 1000 }, 13.5, RATE_TABLE, 0.9), null);
  // 未プレイ
  assert.strictEqual(calcPlatinumTarget({ platinumScore: null, platinumMaxScore: null }, 13.5, RATE_TABLE, 0.8), null);
});

// 候補曲のテスト用の譜面定数データ（曲名は架空）
const CANDIDATE_SCORE_CONST_LIST = [
  { title: '候補1', difficulty: 'Expert', level: '13', const: 13.0 },
  { title: '候補2', difficulty: 'Expert', level: '13', const: 13.5 },
  { title: '候補3', difficulty: 'Expert', level: '14', const: 14.0 },
  { title: '枠内曲', difficulty: 'Expert', level: '13', const: 13.6 },
];

/**
 * テスト用の難易度別スコアページの曲情報を作成する
 * @param {string} title 曲名
 * @param {string} level レベル表記
 * @param {number|null} score プラチナスコア（理論値は 1,000）
 */
function createScoreMusic(title, level, score) {
  return { title, difficulty: 'EXPERT', level, idx: `idx_${title}`, platinumScore: score, platinumMaxScore: score === null ? null : 1000 };
}

// 候補曲のテスト用の全難易度の曲情報
const CANDIDATE_SCORE_LIST = [
  createScoreMusic('候補1', '13', 979), // ☆4 → ☆5（0.845）: +1、合計 +0.045
  createScoreMusic('候補2', '13', 979), // ☆4 → ☆5（0.911）: +1、合計 +0.111
  createScoreMusic('候補3', '14', 900), // ☆0 → ☆5（0.98）: +80、合計 +0.18
  createScoreMusic('枠内曲', '13', 979), // 枠内の曲のため対象外
  createScoreMusic('未登録曲', '13+', 975), // 13.7 と推測 ☆4 → ☆5（0.938）: +5、合計 +0.138
  createScoreMusic('未プレイ曲', '14', null), // 未プレイのため対象外
];

// 候補曲のテスト用のプラチナスコア枠（下限 0.8）
const CANDIDATE_RATED_MUSIC = fillPlatinumSection([
  { title: '枠内曲', difficulty: 'EXPERT', level: '13', rate: 0.924 },
  { title: '枠内の推測不可曲', difficulty: 'EXPERT', level: '14', rate: null },
  { title: '枠内の下限曲', difficulty: 'MASTER', level: '12+', rate: 0.8 },
]);

test('枠の合計値を増やせる曲を、必要なプラチナスコアが少ない順に求める', () => {
  const { lowerRate, candidates } = pickCandidates(
    CANDIDATE_SCORE_LIST, CANDIDATE_RATED_MUSIC, CANDIDATE_SCORE_CONST_LIST, RATE_TABLE,
  );
  assert.strictEqual(lowerRate, 0.8);
  // 必要なプラチナスコアも理論値も同じ場合は、合計値の上昇量が大きい順
  assert.deepStrictEqual(
    candidates.map(({ title, const: scoreConst, constSource, stars, targetStars, scoreGap, rateGain }) => (
      { title, const: scoreConst, constSource, stars, targetStars, scoreGap, rateGain })),
    [
      { title: '候補2', const: 13.5, constSource: 'data', stars: 4, targetStars: 5, scoreGap: 1, rateGain: 0.111 },
      { title: '候補1', const: 13.0, constSource: 'data', stars: 4, targetStars: 5, scoreGap: 1, rateGain: 0.045 },
      { title: '未登録曲', const: 13.7, constSource: 'estimated', stars: 4, targetStars: 5, scoreGap: 5, rateGain: 0.138 },
      { title: '候補3', const: 14.0, constSource: 'data', stars: 0, targetStars: 5, scoreGap: 80, rateGain: 0.18 },
    ],
  );
});

test('必要なプラチナスコアが同じ場合は、プラチナスコアの理論値が大きい順にする', () => {
  const { candidates } = pickCandidates(
    [
      // 13.5 ☆4 → ☆5（0.911）: +1、合計 +0.111、理論値 1,000
      createScoreMusic('候補2', '13', 979),
      // 13.0 ☆4 → ☆5（0.845）: +1、合計 +0.045、理論値 2,040
      { ...createScoreMusic('候補1', '13', 1999), platinumMaxScore: 2040 },
    ],
    CANDIDATE_RATED_MUSIC, CANDIDATE_SCORE_CONST_LIST, RATE_TABLE,
  );
  // 合計値の上昇量より理論値の大きさを優先する
  assert.deepStrictEqual(
    candidates.map(({ title, scoreGap, platinumMaxScore }) => ({ title, scoreGap, platinumMaxScore })),
    [
      { title: '候補1', scoreGap: 1, platinumMaxScore: 2040 },
      { title: '候補2', scoreGap: 1, platinumMaxScore: 1000 },
    ],
  );
});

test('候補曲は指定した件数までに絞る', () => {
  const { candidates } = pickCandidates(
    CANDIDATE_SCORE_LIST, CANDIDATE_RATED_MUSIC, CANDIDATE_SCORE_CONST_LIST, RATE_TABLE, 2,
  );
  assert.deepStrictEqual(candidates.map((music) => music.title), ['候補2', '候補1']);
});

test('件数を指定しない場合は、候補曲を20件までに絞る', () => {
  // 13.7 と推測 ☆4 → ☆5（0.938）: +5 となる曲を 25 曲用意する
  const scoreList = Array.from({ length: 25 }, (_, i) => createScoreMusic(`未登録曲${i}`, '13+', 975));
  const { candidates } = pickCandidates(
    scoreList, CANDIDATE_RATED_MUSIC, CANDIDATE_SCORE_CONST_LIST, RATE_TABLE,
  );
  assert.strictEqual(candidates.length, 20);
});

test('プラチナスコア枠が埋まっていない場合は、☆1以上にすれば合計値を増やせる', () => {
  const { lowerRate, candidates } = pickCandidates(
    [createScoreMusic('候補3', '14', 900)], [], CANDIDATE_SCORE_CONST_LIST, RATE_TABLE,
  );
  assert.strictEqual(lowerRate, 0);
  // ☆0 → ☆1（0.196）: +40
  assert.deepStrictEqual(
    candidates.map(({ title, targetStars, requiredScore, scoreGap, rateGain }) => ({ title, targetStars, requiredScore, scoreGap, rateGain })),
    [{ title: '候補3', targetStars: 1, requiredScore: 940, scoreGap: 40, rateGain: 0.196 }],
  );
});

test('ソロバージョンの曲名を元曲の曲名に変換する', () => {
  assert.strictEqual(toBaseTitle('STARTLINER -星咲 あかりソロver.-'), 'STARTLINER');
  // 曲名とソロバージョン表記の間の空白が複数でも取り除く
  assert.strictEqual(toBaseTitle('めんどーい！やっほーい！ともだち！  -井之原 小星ソロver.-'), 'めんどーい！やっほーい！ともだち！');
  assert.strictEqual(toBaseTitle('Dramatic…？ -星咲 あかりソロver.-'), 'Dramatic…？');
  // ソロバージョンでない曲名はそのまま
  assert.strictEqual(toBaseTitle('STARTLINER'), 'STARTLINER');
  assert.strictEqual(toBaseTitle('Geki Geki!! 激闘Break Out!!'), 'Geki Geki!! 激闘Break Out!!');
});

test('ソロバージョンを元曲にまとめ、最も高いプラチナスコアを元曲のスコアとする', () => {
  const merged = mergeSoloVersions([
    createScoreMusic('候補1', '13', 950),
    createScoreMusic('候補1 -星咲 あかりソロver.-', '13', 979),
    createScoreMusic('候補1 -藤沢 柚子ソロver.-', '13', null),
    createScoreMusic('候補2 -三角 葵ソロver.-', '13', null),
    createScoreMusic('候補2', '13', null),
    createScoreMusic('候補3', '14', 900),
  ]);
  assert.deepStrictEqual(
    merged.map(({ title, platinumScore }) => ({ title, platinumScore })),
    [
      { title: '候補1', platinumScore: 979 },
      // 全て未プレイの場合は1つにまとめるだけ
      { title: '候補2', platinumScore: null },
      { title: '候補3', platinumScore: 900 },
    ],
  );
});

test('ソロバージョンの曲は元曲として候補曲を求める', () => {
  const { candidates } = pickCandidates(
    [
      // 元曲より高いソロバージョンのスコア（☆4）を使い、元曲の譜面定数（13.5）で求める
      createScoreMusic('候補2', '13', 950),
      createScoreMusic('候補2 -星咲 あかりソロver.-', '13', 979),
      // 元曲が枠内にあるため、ソロバージョンも対象外
      createScoreMusic('枠内曲 -藤沢 柚子ソロver.-', '13', 979),
    ],
    CANDIDATE_RATED_MUSIC, CANDIDATE_SCORE_CONST_LIST, RATE_TABLE,
  );
  assert.deepStrictEqual(
    candidates.map(({ title, const: scoreConst, constSource, stars, scoreGap }) => ({ title, const: scoreConst, constSource, stars, scoreGap })),
    [{ title: '候補2', const: 13.5, constSource: 'data', stars: 4, scoreGap: 1 }],
  );
});

test('プラチナスコア枠のレートを計算できない場合は候補曲を求めない', () => {
  const result = pickCandidates(
    CANDIDATE_SCORE_LIST,
    Array.from({ length: 50 }, (_, i) => ({ title: `曲${i}`, difficulty: 'MASTER', level: '14', rate: null })),
    CANDIDATE_SCORE_CONST_LIST,
    RATE_TABLE,
  );
  assert.deepStrictEqual(result, { lowerRate: null, candidates: [] });
});

// 最低譜面定数の曲のテスト用の譜面定数データ（曲名は架空）
// 枠の下限 0.8 の場合、☆5 のレート値が下限を超える最も低い譜面定数は 12.7（0.806）
const LOWEST_SCORE_CONST_LIST = [
  { title: '低定数1', difficulty: 'Expert', level: '12+', const: 12.7 },
  { title: '低定数2', difficulty: 'Expert', level: '12+', const: 12.7 },
  { title: '低定数3', difficulty: 'Master', level: '12+', const: 12.7 },
  { title: '☆5曲', difficulty: 'Expert', level: '12+', const: 12.7 },
  { title: '未プレイ曲', difficulty: 'Expert', level: '12+', const: 12.7 },
  { title: '更新不可曲', difficulty: 'Expert', level: '12', const: 12.6 },
  { title: '高定数曲', difficulty: 'Expert', level: '13', const: 13.0 },
];

/**
 * テスト用の難易度別スコアページの曲情報を、理論値を指定して作成する
 * @param {string} title 曲名
 * @param {string} difficulty 難易度
 * @param {string} level レベル表記
 * @param {number|null} score プラチナスコア
 * @param {number|null} maxScore プラチナスコアの理論値
 */
function createLowestMusic(title, difficulty, level, score, maxScore) {
  return { title, difficulty, level, idx: `idx_${title}`, platinumScore: score, platinumMaxScore: maxScore };
}

test('レートを更新できる最も低い譜面定数の曲を、プラチナスコアの理論値が大きい順に求める', () => {
  const result = pickLowestConstMusic(
    [
      createLowestMusic('低定数1', 'EXPERT', '12+', 900, 1000), // ☆0
      createLowestMusic('低定数2', 'EXPERT', '12+', 1900, 2000), // ☆2
      createLowestMusic('低定数3', 'MASTER', '12+', 2920, 3000), // ☆4（枠内の曲でも対象）
      createLowestMusic('☆5曲', 'EXPERT', '12+', 4000, 4000), // 既に☆5のため対象外
      createLowestMusic('未プレイ曲', 'EXPERT', '12+', null, null), // 未プレイのため対象外
      createLowestMusic('更新不可曲', 'EXPERT', '12', 1000, 5000), // ☆5（0.793）でも下限を超えないため対象外
      createLowestMusic('高定数曲', 'EXPERT', '13', 1000, 5000), // 譜面定数が高いため対象外
    ],
    LOWEST_SCORE_CONST_LIST, RATE_TABLE, 0.8,
  );
  assert.strictEqual(result.scoreConst, 12.7);
  assert.deepStrictEqual(
    result.musicList.map(({ title, const: scoreConst, constSource, stars, targetStars, targetRate, requiredScore, scoreGap, rateGain }) => (
      { title, const: scoreConst, constSource, stars, targetStars, targetRate, requiredScore, scoreGap, rateGain })),
    [
      // 目標は候補曲と同じく、枠の下限を超えるのに必要な☆の数（☆4 0.645 では足りず ☆5 0.806）
      { title: '低定数3', const: 12.7, constSource: 'data', stars: 4, targetStars: 5, targetRate: 0.806, requiredScore: 2940, scoreGap: 20, rateGain: 0.006 },
      { title: '低定数2', const: 12.7, constSource: 'data', stars: 2, targetStars: 5, targetRate: 0.806, requiredScore: 1960, scoreGap: 60, rateGain: 0.006 },
      { title: '低定数1', const: 12.7, constSource: 'data', stars: 0, targetStars: 5, targetRate: 0.806, requiredScore: 980, scoreGap: 80, rateGain: 0.006 },
    ],
  );
});

test('最低譜面定数の曲の目標は、枠の下限を超える☆の数とし、既に超えている曲は☆を1つ増やした場合とする', () => {
  const result = pickLowestConstMusic(
    [
      // ☆4（0.645）で既に下限 0.6 を超えている（枠内の）曲は、☆5（0.806）で自身のレート値との差だけ増える
      createLowestMusic('低定数1', 'EXPERT', '12+', 975, 1000),
      // ☆2（0.322）→ ☆3（0.483）では足りず、☆4（0.645）で下限を超える
      createLowestMusic('低定数2', 'EXPERT', '12+', 1900, 2000),
    ],
    LOWEST_SCORE_CONST_LIST, RATE_TABLE, 0.6,
  );
  assert.deepStrictEqual(
    result.musicList.map(({ title, targetStars, targetRate, requiredScore, scoreGap, rateGain }) => (
      { title, targetStars, targetRate, requiredScore, scoreGap, rateGain })),
    [
      { title: '低定数2', targetStars: 4, targetRate: 0.645, requiredScore: 1940, scoreGap: 40, rateGain: 0.045 },
      { title: '低定数1', targetStars: 5, targetRate: 0.806, requiredScore: 980, scoreGap: 5, rateGain: 0.161 },
    ],
  );
});

test('最も低い譜面定数の曲が全て☆5の場合は、次に低い譜面定数の曲を求める', () => {
  const result = pickLowestConstMusic(
    [
      createLowestMusic('☆5曲', 'EXPERT', '12+', 4000, 4000),
      createLowestMusic('高定数曲', 'EXPERT', '13', 900, 1000),
    ],
    LOWEST_SCORE_CONST_LIST, RATE_TABLE, 0.8,
  );
  assert.strictEqual(result.scoreConst, 13.0);
  assert.deepStrictEqual(result.musicList.map((music) => music.title), ['高定数曲']);
});

test('譜面定数データに無い曲は、レベル表記から取りうる最も低い譜面定数として求める', () => {
  const result = pickLowestConstMusic(
    [
      createLowestMusic('低定数1', 'EXPERT', '12+', 900, 1000),
      // 12+ は 12.7〜12.9 のため 12.7 と推測する
      createLowestMusic('未登録曲', 'EXPERT', '12+', 900, 2000),
    ],
    LOWEST_SCORE_CONST_LIST, RATE_TABLE, 0.8,
  );
  assert.deepStrictEqual(
    result.musicList.map(({ title, const: scoreConst, constSource }) => ({ title, const: scoreConst, constSource })),
    [
      { title: '未登録曲', const: 12.7, constSource: 'estimated' },
      { title: '低定数1', const: 12.7, constSource: 'data' },
    ],
  );
});

test('ソロバージョンの曲は元曲として最も低い譜面定数の曲を求める', () => {
  const result = pickLowestConstMusic(
    [
      createLowestMusic('低定数1', 'EXPERT', '12+', 900, 1000),
      // ソロバージョンで☆5のため、元曲も対象外
      createLowestMusic('低定数2', 'EXPERT', '12+', 1900, 2000),
      createLowestMusic('低定数2 -星咲 あかりソロver.-', 'EXPERT', '12+', 2000, 2000),
    ],
    LOWEST_SCORE_CONST_LIST, RATE_TABLE, 0.8,
  );
  assert.deepStrictEqual(result.musicList.map((music) => music.title), ['低定数1']);
});

test('最も低い譜面定数の曲は、件数を指定しない場合は10件までに絞る', () => {
  const scoreList = Array.from({ length: 15 }, (_, i) => createLowestMusic(`未登録曲${i}`, 'EXPERT', '12+', 900, 1000 + i));
  const result = pickLowestConstMusic(scoreList, LOWEST_SCORE_CONST_LIST, RATE_TABLE, 0.8);
  assert.strictEqual(result.musicList.length, 10);
  // 理論値が大きい順
  assert.strictEqual(result.musicList[0].title, '未登録曲14');
  assert.strictEqual(pickLowestConstMusic(scoreList, LOWEST_SCORE_CONST_LIST, RATE_TABLE, 0.8, 3).musicList.length, 3);
});

test('レートを更新できる曲が無い場合は、譜面定数を null とする', () => {
  assert.deepStrictEqual(
    pickLowestConstMusic(
      [createLowestMusic('更新不可曲', 'EXPERT', '12', 1000, 5000), createLowestMusic('☆5曲', 'EXPERT', '12+', 4000, 4000)],
      LOWEST_SCORE_CONST_LIST, RATE_TABLE, 0.8,
    ),
    { scoreConst: null, musicList: [] },
  );
});

test('候補曲の下に、レートを更新できる最も低い譜面定数の曲を同じ表の別の区画で表示する', () => {
  const originalDocument = globalThis.document;
  globalThis.document = new JSDOM('<!DOCTYPE html><body></body>').window.document;
  try {
    const { lowerRate, candidates } = pickCandidates(
      CANDIDATE_SCORE_LIST, CANDIDATE_RATED_MUSIC, CANDIDATE_SCORE_CONST_LIST, RATE_TABLE,
    );
    const lowestConst = pickLowestConstMusic(
      [createLowestMusic('低定数1', 'EXPERT', '12+', 900, 1000), createLowestMusic('未登録曲', 'EXPERT', '12+', 1900, 2000)],
      LOWEST_SCORE_CONST_LIST, RATE_TABLE, 0.8,
    );
    showCandidates(lowerRate, candidates, [], lowestConst);

    const panel = document.getElementById('ongeki-pscore-picker-result');
    // 列幅を揃えるため、1つの表の中で区画（tbody）を分ける
    assert.strictEqual(panel.querySelectorAll('table').length, 1);
    const sections = panel.querySelectorAll('table > tbody');
    assert.strictEqual(sections.length, 2);
    const cellTexts = (row) => [...row.querySelectorAll('td')].map((cell) => cell.textContent);
    const [titleRow, headerRow, ...dataRows] = sections[1].querySelectorAll('tr');
    // 見出しは全ての列にまたがる
    assert.deepStrictEqual(cellTexts(titleRow), ['最低譜面定数のPスコア理論値降順（譜面定数 12.7）']);
    assert.strictEqual(titleRow.querySelector('td').colSpan, 9);
    assert.deepStrictEqual(dataRows.map(cellTexts), [
      ['1', '未登録曲', 'EXPERT', '12+', '12.7?', '☆2 1,900 / 2,000', '☆5 1,960', '+60', '0.806 (+0.006)'],
      ['2', '低定数1', 'EXPERT', '12+', '12.7', '☆0 900 / 1,000', '☆5 980', '+80', '0.806 (+0.006)'],
    ]);
    // 列は候補曲の区画と同じ
    const labels = (row) => [...row.querySelectorAll('th')].map((cell) => cell.textContent);
    assert.deepStrictEqual(labels(headerRow), labels(sections[0].querySelector('tr')));
  } finally {
    globalThis.document = originalDocument;
  }
});

test('レートを更新できる曲が無い場合は、候補曲が無くてもその旨を表示する', () => {
  const originalDocument = globalThis.document;
  globalThis.document = new JSDOM('<!DOCTYPE html><body></body>').window.document;
  try {
    showCandidates(0.8, [], [], { scoreConst: null, musicList: [] });
    const text = document.getElementById('ongeki-pscore-picker-result').textContent;
    assert.ok(text.includes('枠の合計値を増やせる曲が見つかりませんでした'));
    assert.ok(text.includes('☆5にしてレートを更新できる曲が見つかりませんでした'));
  } finally {
    globalThis.document = originalDocument;
  }
});

test('候補曲の一覧をパネルに表示し、閉じるボタンで消せる', () => {
  const originalDocument = globalThis.document;
  globalThis.document = new JSDOM('<!DOCTYPE html><body></body>').window.document;
  try {
    const { lowerRate, candidates } = pickCandidates(
      CANDIDATE_SCORE_LIST, CANDIDATE_RATED_MUSIC, CANDIDATE_SCORE_CONST_LIST, RATE_TABLE,
    );
    showCandidates(lowerRate, candidates, ['補足']);
    // 再実行しても1つだけ表示される
    showCandidates(lowerRate, candidates, ['補足']);

    const panels = document.querySelectorAll('#ongeki-pscore-picker-result');
    assert.strictEqual(panels.length, 1);
    // 候補曲の区画（最初の tbody）の見出し行を除いた行
    const rows = [...panels[0].querySelector('tbody').querySelectorAll('tr')].slice(1)
      .map((row) => [...row.querySelectorAll('td')].map((cell) => cell.textContent));
    assert.deepStrictEqual(rows[0], ['1', '候補2', 'EXPERT', '13', '13.5', '☆4 979 / 1,000', '☆5 980', '+1', '0.911 (+0.111)']);
    assert.deepStrictEqual(rows[2].slice(3, 5), ['13+', '13.7?']);
    assert.strictEqual(rows.length, 4);
    assert.ok(panels[0].textContent.includes('枠の下限レート: 0.800'));
    assert.ok(panels[0].textContent.includes('※ 補足'));

    panels[0].querySelector('button').click();
    assert.strictEqual(document.getElementById('ongeki-pscore-picker-result'), null);
  } finally {
    globalThis.document = originalDocument;
  }
});

test('候補曲が無い場合はその旨を表示する', () => {
  const originalDocument = globalThis.document;
  globalThis.document = new JSDOM('<!DOCTYPE html><body></body>').window.document;
  try {
    showCandidates(0.8, [], []);
    assert.ok(document.getElementById('ongeki-pscore-picker-result').textContent.includes('見つかりませんでした'));
  } finally {
    globalThis.document = originalDocument;
  }
});

test('進捗パネルに処理の一覧を、完了・進行中・未着手が分かる形で表示する', () => {
  const originalDocument = globalThis.document;
  globalThis.document = new JSDOM('<!DOCTYPE html><body></body>').window.document;
  try {
    const readRows = () => [...document.querySelectorAll('#ongeki-pscore-picker-progress tr')]
      .map((row) => [row.dataset.status, ...[...row.querySelectorAll('td')].map((cell) => cell.textContent)]);

    showProgress('account');
    assert.deepStrictEqual(readRows()[0], ['current', '▶ 進行中', 'オンゲキNETへのログインとオンゲキプレミアムコース加入の確認']);
    assert.ok(readRows().slice(1).every(([status]) => status === 'pending'));

    showProgress('score:EXPERT');
    // パネルは1つだけで、一覧が置き換わる
    assert.strictEqual(document.querySelectorAll('#ongeki-pscore-picker-progress').length, 1);
    assert.deepStrictEqual(readRows(), [
      ['done', '✔ 完了', 'オンゲキNETへのログインとオンゲキプレミアムコース加入の確認'],
      ['done', '✔ 完了', 'プラチナスコア枠の曲と譜面定数データの取得'],
      ['done', '✔ 完了', 'BASIC のスコア取得'],
      ['done', '✔ 完了', 'ADVANCED のスコア取得'],
      ['current', '▶ 進行中', 'EXPERT のスコア取得'],
      ['pending', '・ 未着手', 'MASTER のスコア取得'],
      ['pending', '・ 未着手', 'LUNATIC のスコア取得'],
      ['pending', '・ 未着手', '候補曲の計算'],
    ]);

    // 存在しない処理を指定しても表示は変わらない
    showProgress('unknown');
    assert.strictEqual(readRows()[4][0], 'current');
  } finally {
    globalThis.document = originalDocument;
  }
});

test('進捗パネルを消す', () => {
  const originalDocument = globalThis.document;
  globalThis.document = new JSDOM('<!DOCTYPE html><body></body>').window.document;
  try {
    showProgress('calc');
    hideProgress();
    assert.strictEqual(document.getElementById('ongeki-pscore-picker-progress'), null);
    // 表示されていなくてもエラーにならない
    hideProgress();
  } finally {
    globalThis.document = originalDocument;
  }
});

// スキップ判定のテスト用の譜面定数データ（曲名は架空）
// ☆5のレート値: BASIC 8.7 = 0.378、ADVANCED 12.5 = 0.781、EXPERT 14.7 = 1.08、MASTER 15.7 = 1.232
const SKIP_SCORE_CONST_LIST = [
  { title: '曲1', difficulty: 'Basic', level: '8+', const: 8.7 },
  { title: '曲2', difficulty: 'Basic', level: '5', const: 5.0 },
  { title: '曲1', difficulty: 'Advanced', level: '12+', const: 12.5 },
  { title: '曲1', difficulty: 'Expert', level: '14+', const: 14.7 },
  { title: '曲1', difficulty: 'Master', level: '15+', const: 15.7 },
  // LUNATIC は譜面定数データに無い
];

test('☆5にしても枠の下限を超えない難易度を、スコアページの取得を省ける難易度とする', () => {
  assert.deepStrictEqual(findSkippableDifficulties(SKIP_SCORE_CONST_LIST, RATE_TABLE, 0.9), ['BASIC', 'ADVANCED']);
  // ☆5のレート値が下限と同じ場合も、合計値は増えないため省ける
  assert.deepStrictEqual(findSkippableDifficulties(SKIP_SCORE_CONST_LIST, RATE_TABLE, 0.781), ['BASIC', 'ADVANCED']);
  assert.deepStrictEqual(findSkippableDifficulties(SKIP_SCORE_CONST_LIST, RATE_TABLE, 0.78), ['BASIC']);
  assert.deepStrictEqual(findSkippableDifficulties(SKIP_SCORE_CONST_LIST, RATE_TABLE, 1.1), ['BASIC', 'ADVANCED', 'EXPERT']);
});

test('枠の下限が 0 の場合や、譜面定数データに無い難易度は省かない', () => {
  assert.deepStrictEqual(findSkippableDifficulties(SKIP_SCORE_CONST_LIST, RATE_TABLE, 0), []);
  // LUNATIC は譜面定数データに無いため、下限が高くても省かない
  assert.ok(!findSkippableDifficulties(SKIP_SCORE_CONST_LIST, RATE_TABLE, 2).includes('LUNATIC'));
});

test('取得を省いた処理は進捗パネルにスキップと表示する', () => {
  const originalDocument = globalThis.document;
  globalThis.document = new JSDOM('<!DOCTYPE html><body></body>').window.document;
  try {
    showProgress('score:EXPERT', ['score:BASIC', 'score:ADVANCED']);
    const rows = [...document.querySelectorAll('#ongeki-pscore-picker-progress tr')]
      .map((row) => [row.dataset.status, ...[...row.querySelectorAll('td')].map((cell) => cell.textContent)]);
    assert.deepStrictEqual(rows, [
      ['done', '✔ 完了', 'オンゲキNETへのログインとオンゲキプレミアムコース加入の確認'],
      ['done', '✔ 完了', 'プラチナスコア枠の曲と譜面定数データの取得'],
      ['skipped', '－ スキップ', 'BASIC のスコア取得'],
      ['skipped', '－ スキップ', 'ADVANCED のスコア取得'],
      ['current', '▶ 進行中', 'EXPERT のスコア取得'],
      ['pending', '・ 未着手', 'MASTER のスコア取得'],
      ['pending', '・ 未着手', 'LUNATIC のスコア取得'],
      ['pending', '・ 未着手', '候補曲の計算'],
    ]);
  } finally {
    globalThis.document = originalDocument;
  }
});
