/**
 * オンゲキPスコア候補作成プログラム
 * ブックマークレットから読み込まれて実行される
 */
(function () {
  'use strict';

  // オンゲキNETのホスト名
  const ONGEKI_NET_HOST = 'ongeki-net.com';

  // ログインが必要なホームページのパス（未ログイン時はログインページ等へリダイレクトされる）
  const HOME_PATH = '/ongeki-mobile/home/';

  // 加入中のコースを確認するユーザー設定ページのパス
  const USER_OPTION_PATH = '/ongeki-mobile/home/userOption/';

  // 実行に必要なコース名（プラチナスコアのページはこのコースでないと見られない）
  const PREMIUM_COURSE_NAME = 'オンゲキプレミアムコース';

  // レート対象曲ページのパス
  const RATING_TARGET_PATH = '/ongeki-mobile/home/ratingTargetMusic/';

  // プラチナスコア枠の見出し画像名（title_ratingmusic_XXX.png の XXX 部分）
  // これ以外の見出し（新曲枠・ベスト枠・各枠の候補曲など）の曲は取得対象外とする
  const PLATINUM_SECTION_NAME = 'new_platinum';

  // データファイル（score_const.json 等）の配置先
  // ブックマークレットで読み込まれた picker.js の位置から求め、求められない場合は GitHub Pages を使う
  const DATA_BASE_URL = (() => {
    const fallback = 'https://rft6.github.io/ongeki_pscore_picker/';
    if (typeof document === 'undefined' || !document.currentScript || !document.currentScript.src) {
      return fallback;
    }
    return new URL('../', document.currentScript.src).href;
  })();

  // 譜面定数データ（曲名・難易度・レベル・譜面定数）のファイル名
  const SCORE_CONST_FILE = 'score_const.json';

  // プラチナスコアのレート値表（譜面定数ごとの ☆1〜☆5 のレート値）のファイル名
  const PSCORE_RATE_FILE = 'pscore_rate.json';

  // ☆1 となるプラチナスコア率の下限（%）。以降 1% ごとに ☆ が1つ増える
  const PLATINUM_STAR_MIN_PERCENT = 94;

  // プラチナスコアの ☆ の最大数
  const PLATINUM_STAR_MAX = 5;

  // プラチナスコア枠の上限曲数
  const PLATINUM_SECTION_SIZE = 50;

  // 難易度別スコアページのパス（末尾に難易度の番号を付ける）
  const MUSIC_SCORE_PATH = '/ongeki-mobile/record/musicScoreLevel/search/?version=99&diff=';

  // 難易度別スコアページの難易度（diff: URLに付ける番号、name: 進捗表示用の名前）
  const MUSIC_SCORE_DIFFS = [
    { diff: 0, name: 'BASIC' },
    { diff: 1, name: 'ADVANCED' },
    { diff: 2, name: 'EXPERT' },
    { diff: 3, name: 'MASTER' },
    { diff: 10, name: 'LUNATIC' },
  ];

  // 表示する候補曲の件数
  const CANDIDATE_LIMIT = 20;

  // 表示する「レートを更新できる最も低い譜面定数の曲」の件数
  const LOWEST_CONST_LIMIT = 10;

  // ソロバージョンの曲名の末尾（例: "STARTLINER -星咲 あかりソロver.-" の " -星咲 あかりソロver.-"）
  // ソロバージョンはプラチナスコアの対象とならないため、候補曲を選ぶ際は元曲として扱う
  const SOLO_VERSION_SUFFIX_PATTERN = /\s*-[^-]+ソロver\.-$/;

  // 候補曲の表示パネルの要素ID
  const RESULT_PANEL_ID = 'ongeki-pscore-picker-result';

  // 進捗の表示パネルの要素ID
  const PROGRESS_PANEL_ID = 'ongeki-pscore-picker-progress';

  // 進捗パネルに表示する処理の一覧（上から順に実行する）
  const PROGRESS_STEPS = [
    { id: 'account', label: 'オンゲキNETへのログインとオンゲキプレミアムコース加入の確認' },
    { id: 'rating', label: 'プラチナスコア枠の曲と譜面定数データの取得' },
    ...MUSIC_SCORE_DIFFS.map(({ name }) => ({ id: `score:${name}`, label: `${name} のスコア取得` })),
    { id: 'calc', label: '候補曲の計算' },
  ];

  // 進捗パネルに表示する各処理の状態（done: 完了、current: 進行中、pending: 未着手、skipped: スキップ）
  const PROGRESS_STATUS = {
    done: { text: '✔ 完了', style: 'color:#8c8;' },
    current: { text: '▶ 進行中', style: 'color:#ff0;font-weight:bold;' },
    pending: { text: '・ 未着手', style: 'color:#999;' },
    skipped: { text: '－ スキップ', style: 'color:#999;' },
  };

  /**
   * 指定したホスト名がオンゲキNETかどうかを判定する
   * @param {string} hostname 判定するホスト名
   * @returns {boolean} オンゲキNETであれば true
   */
  function isOngekiNet(hostname) {
    return hostname === ONGEKI_NET_HOST;
  }

  /**
   * ホームページ取得後の最終URLから、ログイン済みかどうかを判定する
   * リダイレクトされずにホームページ配下に留まっていればログイン済みとみなす
   * @param {string} url レスポンスの最終URL
   * @returns {boolean} ログイン済みであれば true
   */
  function isLoggedInUrl(url) {
    try {
      const parsed = new URL(url);
      return isOngekiNet(parsed.hostname) && parsed.pathname.startsWith(HOME_PATH);
    } catch (e) {
      // URLとして解釈できない場合は未ログイン扱い
      return false;
    }
  }

  /**
   * カンマ区切りの数値文字列を数値に変換する
   * @param {string} text 変換する文字列（例: "1,007,846"）
   * @returns {number|null} 数値（変換できない場合は null）
   */
  function parseNumber(text) {
    const value = parseInt(String(text).replace(/[^0-9]/g, ''), 10);
    return Number.isNaN(value) ? null : value;
  }

  /**
   * HTML文字列をドキュメントに変換する
   * @param {string} html 変換するHTML
   * @returns {Document} ドキュメント
   */
  function parseHtml(html) {
    return new DOMParser().parseFromString(html, 'text/html');
  }

  /**
   * 指定パスのページを取得し、HTML文字列として返す
   * @param {string} path 取得するページのパス
   * @param {Function} fetchFn fetch関数（テスト時に差し替え可能）
   * @returns {Promise<string>} 取得したページのHTML
   */
  async function fetchHtml(path, fetchFn = fetch) {
    const response = await fetchFn(path, { credentials: 'same-origin' });
    if (!response.ok) {
      throw new Error(`ページの取得に失敗しました（ステータス: ${response.status}）`);
    }
    return response.text();
  }

  /**
   * 指定パスのページを取得し、HTMLドキュメントとして返す
   * @param {string} path 取得するページのパス
   * @param {Function} fetchFn fetch関数（テスト時に差し替え可能）
   * @returns {Promise<Document>} 取得したページのドキュメント
   */
  async function fetchDocument(path, fetchFn = fetch) {
    return parseHtml(await fetchHtml(path, fetchFn));
  }

  /**
   * ユーザー設定ページのドキュメントから、加入中のコース名を取り出す
   * コース名は見出し画像（title_course.png）の直後の枠内の表の最初のセルにある
   * @param {Document} doc ユーザー設定ページのドキュメント
   * @returns {string|null} コース名（見つからない場合は null）
   */
  function parseCourseName(doc) {
    const title = doc.querySelector('img[src*="title_course.png"]');
    const cell = title && title.parentElement ? title.parentElement.querySelector('.border_block td') : null;
    if (!cell) {
      return null;
    }
    // ページ上は改行・インデントを含むため、空白をまとめて取り除く
    const name = cell.textContent.replace(/\s+/g, ' ').trim();
    return name === '' ? null : name;
  }

  /**
   * コース名がオンゲキプレミアムコースかどうかを判定する
   * @param {string|null} courseName コース名
   * @returns {boolean} オンゲキプレミアムコースであれば true
   */
  function isPremiumCourse(courseName) {
    return typeof courseName === 'string' && courseName.includes(PREMIUM_COURSE_NAME);
  }

  /**
   * ユーザー設定ページを取得し、ログイン済みかどうかと加入中のコース名を調べる
   * ユーザー設定ページはホームページ配下にあり、未ログイン時はログインページ等へリダイレクトされるため、
   * 1回の取得でログイン確認とコース確認を済ませる
   * @param {Function} fetchFn fetch関数（テスト時に差し替え可能）
   * @returns {Promise<{loggedIn: boolean, courseName: string|null}>}
   *   ログイン済みかどうかとコース名（未ログイン時・見つからない場合は null）
   */
  async function fetchAccountStatus(fetchFn = fetch) {
    const notLoggedIn = { loggedIn: false, courseName: null };
    let response;
    try {
      response = await fetchFn(USER_OPTION_PATH, { credentials: 'same-origin' });
    } catch (e) {
      // 通信エラー時は確認できないため未ログイン扱い
      return notLoggedIn;
    }
    if (!response.ok || !isLoggedInUrl(response.url)) {
      return notLoggedIn;
    }
    return { loggedIn: true, courseName: parseCourseName(parseHtml(await response.text())) };
  }

  /**
   * プラチナスコア枠の曲ブロック要素から曲情報を取り出す
   * @param {Element} block 曲ブロック要素（div.basic_btn）
   * @returns {object} 曲情報
   */
  function parseMusicBlock(block) {
    const getText = (selector) => {
      const element = block.querySelector(selector);
      return element ? element.textContent.trim() : '';
    };

    // 難易度は diff_XXX.png の画像名から取り出す
    const diffImage = block.querySelector('img[src*="diff_"]');
    const diffMatch = diffImage ? diffImage.getAttribute('src').match(/diff_([a-z]+)\.png/) : null;
    const idxInput = block.querySelector('input[name="idx"]');

    // プラチナスコアは「現在値 / 理論値」形式
    // レート対象曲ページは .platinum_score_text_block、難易度別スコアページは .platinum_high_score_text_block
    // 未プレイの曲は要素が無いため、現在値・理論値とも null になる
    const [score, max] = getText('.platinum_score_text_block, .platinum_high_score_text_block').split('/');

    return {
      title: getText('.music_label'),
      difficulty: diffMatch ? diffMatch[1].toUpperCase() : '',
      level: getText('.score_level'),
      idx: idxInput ? idxInput.value : '',
      platinumScore: parseNumber(score),
      platinumMaxScore: parseNumber(max),
    };
  }

  /**
   * レート対象曲ページのドキュメントから、プラチナスコア枠の曲一覧を取り出す
   * @param {Document} doc レート対象曲ページのドキュメント
   * @returns {object[]} プラチナスコア枠の曲情報の配列
   */
  function parseRatingTargetMusic(doc) {
    const result = [];

    // 見出し画像と曲ブロックを文書順にたどり、プラチナスコア枠の見出し直後の曲だけを取り出す
    let inPlatinumSection = false;
    doc.querySelectorAll('img.title, div.basic_btn').forEach((element) => {
      if (element.matches('img.title')) {
        const match = (element.getAttribute('src') || '').match(/title_ratingmusic_([a-z_]+)\.png/);
        inPlatinumSection = match !== null && match[1] === PLATINUM_SECTION_NAME;
        return;
      }
      if (inPlatinumSection) {
        result.push(parseMusicBlock(element));
      }
    });
    return result;
  }

  /**
   * レート対象曲ページからプラチナスコア枠の曲を取得する
   * @param {Function} fetchFn fetch関数（テスト時に差し替え可能）
   * @returns {Promise<object[]>} プラチナスコア枠の曲情報の配列
   */
  async function fetchRatingTargetMusic(fetchFn = fetch) {
    const doc = await fetchDocument(RATING_TARGET_PATH, fetchFn);
    return parseRatingTargetMusic(doc);
  }

  /**
   * 難易度別スコアページのドキュメントから、曲ごとのスコア一覧を取り出す
   * @param {Document} doc 難易度別スコアページのドキュメント
   * @returns {object[]} 曲情報の配列（未プレイの曲はプラチナスコアが null）
   */
  function parseMusicScoreList(doc) {
    // div.basic_btn には「詳細」ボタンも含まれるため、曲名を持つものだけを曲ブロックとする
    return [...doc.querySelectorAll('div.basic_btn')]
      .filter((block) => block.querySelector('.music_label') !== null)
      .map(parseMusicBlock);
  }

  /**
   * 全難易度の難易度別スコアページから、曲ごとのスコア一覧を取得する
   * サーバーに負荷をかけないよう、同時に取得するのは1ページだけとする。
   * 待ち時間を減らすため、取得し終えたページを解析する間に次のページの取得を始める
   * @param {Function} fetchFn fetch関数（テスト時に差し替え可能）
   * @param {Function} onProgress 各ページの取得を待つ前に呼ばれる関数。
   *   引数は { name: 難易度名, index: 何ページ目か（1始まり）, total: ページ数 }
   * @param {object[]} diffs 取得する難易度（MUSIC_SCORE_DIFFS の要素。省略時は全難易度）
   * @returns {Promise<object[]>} 取得した難易度の曲情報の配列
   */
  async function fetchMusicScoreList(fetchFn = fetch, onProgress = () => {}, diffs = MUSIC_SCORE_DIFFS) {
    const fetchPage = ({ diff }) => fetchHtml(`${MUSIC_SCORE_PATH}${diff}`, fetchFn);
    const result = [];
    let nextHtml = diffs.length > 0 ? fetchPage(diffs[0]) : null;
    for (const [index, { name }] of diffs.entries()) {
      onProgress({ name, index: index + 1, total: diffs.length });
      const html = await nextHtml;
      nextHtml = index + 1 < diffs.length ? fetchPage(diffs[index + 1]) : null;
      result.push(...parseMusicScoreList(parseHtml(html)));
    }
    return result;
  }

  /**
   * JSONファイルを取得する
   * データ更新がすぐ反映されるよう、ブラウザのキャッシュを使う前に毎回サーバーへ更新を確認する（cache: 'no-cache'）
   * @param {string} url 取得するJSONのURL
   * @param {Function} fetchFn fetch関数（テスト時に差し替え可能）
   * @returns {Promise<any>} 取得したJSONの内容
   */
  async function fetchJson(url, fetchFn = fetch) {
    const response = await fetchFn(url, { cache: 'no-cache' });
    if (!response.ok) {
      throw new Error(`${url} の取得に失敗しました（ステータス: ${response.status}）`);
    }
    return response.json();
  }

  /**
   * レート計算に使うデータ（譜面定数データ・プラチナスコアのレート値表）を取得する
   * @param {Function} fetchFn fetch関数（テスト時に差し替え可能）
   * @returns {Promise<{scoreConstList: object[], rateTable: object[]}>} 取得したデータ
   */
  async function fetchRateData(fetchFn = fetch) {
    const [scoreConstList, rateTable] = await Promise.all([
      fetchJson(new URL(SCORE_CONST_FILE, DATA_BASE_URL).href, fetchFn),
      fetchJson(new URL(PSCORE_RATE_FILE, DATA_BASE_URL).href, fetchFn),
    ]);
    return { scoreConstList, rateTable };
  }

  /**
   * プラチナスコアの評価（☆の数）を求める
   * 94%以上95%未満で ☆1、以降1%ごとに1つ増え、98%以上で ☆5（最大）となる。94%未満は 0
   * @param {number|null} score プラチナスコアの現在値
   * @param {number|null} maxScore プラチナスコアの理論値
   * @returns {number|null} ☆の数（0〜5。スコアが不正な場合は null）
   */
  function calcPlatinumStars(score, maxScore) {
    if (!Number.isInteger(score) || !Number.isInteger(maxScore) || maxScore <= 0) {
      return null;
    }
    const percent = Math.floor((score * 100) / maxScore);
    const stars = percent - PLATINUM_STAR_MIN_PERCENT + 1;
    return Math.min(Math.max(stars, 0), PLATINUM_STAR_MAX);
  }

  /**
   * データ（配列）ごとに一度だけ索引を作り、以降は作った索引を使い回す
   * 曲の数だけ検索を繰り返すため、毎回データ全体をたどらずに済むようにする
   * @param {WeakMap<object[], Map>} cache 作った索引の保存先
   * @param {object[]} list 索引を作るデータ
   * @param {Function} build 索引（Map）を作る関数
   * @returns {Map} 索引
   */
  function getIndex(cache, list, build) {
    let index = cache.get(list);
    if (!index) {
      index = build(list);
      cache.set(list, index);
    }
    return index;
  }

  // 譜面定数データの索引（musicKey → 譜面定数の候補の配列）
  const scoreConstIndexCache = new WeakMap();

  // レート値表の索引（10倍して整数にした譜面定数 → ☆1〜☆5 のレート値）
  const rateTableIndexCache = new WeakMap();

  /**
   * 譜面定数データから、曲名・難易度・レベルを表すキーごとの譜面定数の候補の索引を作る
   * @param {object[]} scoreConstList 譜面定数データ
   * @returns {Map<string, number[]>} 索引（候補は重複なし・昇順）
   */
  function buildScoreConstIndex(scoreConstList) {
    const sets = new Map();
    scoreConstList.forEach((entry) => {
      const key = musicKey(entry);
      if (!sets.has(key)) {
        sets.set(key, new Set());
      }
      sets.get(key).add(entry.const);
    });
    const index = new Map();
    sets.forEach((consts, key) => index.set(key, [...consts].sort((a, b) => a - b)));
    return index;
  }

  /**
   * 譜面定数データから、曲名・難易度・レベルが一致する譜面定数の候補を探す
   * @param {object[]} scoreConstList 譜面定数データ
   * @param {object} music 曲情報（title, difficulty, level）
   * @returns {number[]} 譜面定数の候補（重複なし・昇順。見つからない場合は空配列）
   */
  function findScoreConstCandidates(scoreConstList, music) {
    const index = getIndex(scoreConstIndexCache, scoreConstList, buildScoreConstIndex);
    // 呼び出し元で書き換えられても索引に影響しないよう、複製して返す
    return [...(index.get(musicKey(music)) ?? [])];
  }

  /**
   * 譜面定数データから、曲の譜面定数を探す
   * 同名曲などで譜面定数を1つに決められない場合は null を返す
   * @param {object[]} scoreConstList 譜面定数データ
   * @param {object} music 曲情報（title, difficulty, level）
   * @returns {number|null} 譜面定数（見つからない場合は null）
   */
  function findScoreConst(scoreConstList, music) {
    const candidates = findScoreConstCandidates(scoreConstList, music);
    return candidates.length === 1 ? candidates[0] : null;
  }

  /**
   * レベル表記から取りうる譜面定数を、レート値表にある譜面定数の中から求める
   * 「13」は 13.0〜13.6、「13+」は 13.7〜13.9 とする
   * @param {object[]} rateTable プラチナスコアのレート値表
   * @param {string} level レベル表記（例: "13", "13+"）
   * @returns {number[]} 譜面定数の候補（昇順。レベル表記が不正な場合は空配列）
   */
  function levelToConstCandidates(rateTable, level) {
    const match = String(level).match(/^(\d+)(\+?)$/);
    if (!match) {
      return [];
    }
    // 小数の誤差を避けるため、譜面定数は10倍した整数で比較する
    const base = parseInt(match[1], 10) * 10;
    const [min, max] = match[2] ? [base + 7, base + 9] : [base, base + 6];
    return rateTable
      .map((row) => row.const)
      .filter((value) => Math.round(value * 10) >= min && Math.round(value * 10) <= max)
      .sort((a, b) => a - b);
  }

  /**
   * 前後の曲のレート値から、譜面定数を推測する
   * プラチナスコア枠はレート値の高い順に並ぶため、曲のレート値は前の曲以下・後の曲以上となる。
   * この範囲に収まる候補が複数ある場合は、レートを高く見積もらないよう最も低い譜面定数とする
   * @param {object[]} rateTable プラチナスコアのレート値表
   * @param {number[]} candidates 譜面定数の候補（昇順）
   * @param {number} stars ☆の数（0〜5）
   * @param {number} upperRate 前の曲のレート値（前に曲が無い場合は Infinity）
   * @param {number} lowerRate 後の曲のレート値（後に曲が無い場合は 0）
   * @returns {number|null} 推測した譜面定数（推測できない場合は null）
   */
  function estimateScoreConst(rateTable, candidates, stars, upperRate, lowerRate) {
    const matched = candidates.filter((value) => {
      const rate = findPlatinumRate(rateTable, value, stars);
      return rate !== null && rate <= upperRate && rate >= lowerRate;
    });
    return matched.length > 0 ? matched[0] : null;
  }

  /**
   * プラチナスコアのレート値表から、譜面定数と☆の数に対応するレート値を求める
   * @param {object[]} rateTable プラチナスコアのレート値表
   * @param {number|null} scoreConst 譜面定数
   * @param {number|null} stars ☆の数（0〜5）
   * @returns {number|null} レート値（☆0 は 0。求められない場合は null）
   */
  function findPlatinumRate(rateTable, scoreConst, stars) {
    if (scoreConst === null || stars === null) {
      return null;
    }
    if (stars === 0) {
      return 0;
    }
    // 小数の誤差を避けるため、譜面定数は10倍した整数で比較する
    const index = getIndex(rateTableIndexCache, rateTable, (table) => {
      const map = new Map();
      // 同じ譜面定数の行が複数ある場合は、先にある行を使う
      table.forEach((row) => {
        const key = Math.round(row.const * 10);
        if (!map.has(key)) {
          map.set(key, row.rate);
        }
      });
      return map;
    });
    const rates = index.get(Math.round(scoreConst * 10));
    return rates ? rates[stars - 1] : null;
  }

  /**
   * プラチナスコア枠の各曲に、譜面定数・☆の数・レート値を付け加える
   * 譜面定数データで譜面定数を1つに決められない曲は、前後の曲のレート値から推測する
   * @param {object[]} musicList プラチナスコア枠の曲情報の配列（レート値の高い順）
   * @param {object[]} scoreConstList 譜面定数データ
   * @param {object[]} rateTable プラチナスコアのレート値表
   * @returns {object[]} 譜面定数（const）・譜面定数の出どころ（constSource: 'data' / 'estimated' / null）・
   *   ☆の数（stars）・レート値（rate）を加えた曲情報の配列
   */
  function calcPlatinumRates(musicList, scoreConstList, rateTable) {
    // 譜面定数データから譜面定数が決まる曲のレート値を先に求める
    const rows = musicList.map((music) => {
      const candidates = findScoreConstCandidates(scoreConstList, music);
      const stars = calcPlatinumStars(music.platinumScore, music.platinumMaxScore);
      const scoreConst = candidates.length === 1 ? candidates[0] : null;
      const rate = findPlatinumRate(rateTable, scoreConst, stars);
      return {
        music,
        candidates,
        stars,
        scoreConst: rate === null ? null : scoreConst,
        constSource: rate === null ? null : 'data',
        rate,
      };
    });

    // 譜面定数データで決まったレート値だけを推測の手がかりにする
    const knownRates = rows.map((row) => row.rate);
    const findKnownRate = (start, step) => {
      for (let i = start; i >= 0 && i < knownRates.length; i += step) {
        if (knownRates[i] !== null) {
          return knownRates[i];
        }
      }
      return null;
    };

    rows.forEach((row, index) => {
      if (row.constSource !== null || row.stars === null) {
        return;
      }
      // 同名曲などで候補が複数ある場合はその中から、見つからない場合はレベル表記の範囲から推測する
      const candidates = row.candidates.length > 0
        ? row.candidates
        : levelToConstCandidates(rateTable, row.music.level);
      const upperRate = findKnownRate(index - 1, -1) ?? Infinity;
      const lowerRate = findKnownRate(index + 1, 1) ?? 0;
      const scoreConst = estimateScoreConst(rateTable, candidates, row.stars, upperRate, lowerRate);
      if (scoreConst !== null) {
        row.scoreConst = scoreConst;
        row.constSource = 'estimated';
        row.rate = findPlatinumRate(rateTable, scoreConst, row.stars);
      }
    });

    return rows.map((row) => ({
      ...row.music,
      const: row.scoreConst,
      constSource: row.constSource,
      stars: row.stars,
      rate: row.rate,
    }));
  }

  /**
   * プラチナスコア枠の下限のレート値（枠内で最も低いレート値）を求める
   * 枠が上限曲数まで埋まっていない場合は、どの曲を加えても合計値が増えるため 0 とする。
   * 埋まっている場合は、レートを計算できなかった曲を除いて求める
   * @param {object[]} ratedMusic calcPlatinumRates の結果
   * @returns {number|null} 下限のレート値（レートを計算できた曲が無い場合は null）
   */
  function calcLowerRate(ratedMusic) {
    if (ratedMusic.length < PLATINUM_SECTION_SIZE) {
      return 0;
    }
    const rates = ratedMusic.map((music) => music.rate).filter((rate) => rate !== null);
    return rates.length > 0 ? Math.min(...rates) : null;
  }

  /**
   * 指定した☆の数になるために必要なプラチナスコアを求める
   * ☆k になるのは、プラチナスコア率が (94 + k - 1)% 以上のとき
   * @param {number} maxScore プラチナスコアの理論値
   * @param {number} stars ☆の数（1〜5）
   * @returns {number} 必要なプラチナスコア
   */
  function calcRequiredScore(maxScore, stars) {
    return Math.ceil(((PLATINUM_STAR_MIN_PERCENT - 1 + stars) * maxScore) / 100);
  }

  /**
   * 譜面ごとの曲・難易度・レベルを表すキーを作る
   * @param {object} music 曲情報（title, difficulty, level）
   * @returns {string} キー
   */
  function musicKey(music) {
    return [music.title, music.difficulty.toUpperCase(), music.level].join('\t');
  }

  /**
   * ソロバージョンの曲名を元曲の曲名に変換する
   * @param {string} title 曲名（例: "STARTLINER -星咲 あかりソロver.-"）
   * @returns {string} 元曲の曲名（例: "STARTLINER"）。ソロバージョンでなければそのまま返す
   */
  function toBaseTitle(title) {
    return title.replace(SOLO_VERSION_SUFFIX_PATTERN, '');
  }

  /**
   * ソロバージョンの曲を元曲として扱い、同じ譜面の曲情報を1つにまとめる
   * 元曲と各ソロバージョンのうち、プラチナスコアが最も高いものを元曲のスコアとする（未プレイは最も低いとみなす）
   * @param {object[]} scoreList 曲情報の配列（fetchMusicScoreList の結果）
   * @returns {object[]} 曲名を元曲に揃え、同じ譜面を1つにまとめた曲情報の配列（初めて現れた順）
   */
  function mergeSoloVersions(scoreList) {
    const scoreOf = (music) => music.platinumScore ?? -Infinity;
    const merged = new Map();
    scoreList.forEach((music) => {
      const baseMusic = { ...music, title: toBaseTitle(music.title) };
      const key = musicKey(baseMusic);
      const current = merged.get(key);
      if (!current || scoreOf(baseMusic) > scoreOf(current)) {
        merged.set(key, baseMusic);
      }
    });
    return [...merged.values()];
  }

  /**
   * 候補を探す曲の譜面定数を決める
   * 譜面定数データで1つに決まらない場合は、レートを高く見積もらないよう候補の中で最も低い譜面定数とする
   * @param {object[]} scoreConstList 譜面定数データ
   * @param {object[]} rateTable プラチナスコアのレート値表
   * @param {object} music 曲情報（title, difficulty, level）
   * @returns {{scoreConst: number, constSource: string}|null} 譜面定数と出どころ（'data' / 'estimated'）
   */
  function resolveScoreConst(scoreConstList, rateTable, music) {
    const candidates = findScoreConstCandidates(scoreConstList, music);
    if (candidates.length === 1) {
      return { scoreConst: candidates[0], constSource: 'data' };
    }
    const estimates = candidates.length > 0 ? candidates : levelToConstCandidates(rateTable, music.level);
    return estimates.length > 0 ? { scoreConst: estimates[0], constSource: 'estimated' } : null;
  }

  /**
   * プラチナスコア枠外の曲が、枠の下限のレート値を超えるために必要な☆の数とプラチナスコアを求める
   * @param {object} music 曲情報
   * @param {number} scoreConst 譜面定数
   * @param {object[]} rateTable プラチナスコアのレート値表
   * @param {number} lowerRate プラチナスコア枠の下限のレート値
   * @returns {object|null} 目標の☆の数（targetStars）・目標のレート値（targetRate）・必要なプラチナスコア（requiredScore）・
   *   現在値との差（scoreGap）・枠の合計値の上昇量（rateGain）。下限を超えられない場合は null
   */
  function calcPlatinumTarget(music, scoreConst, rateTable, lowerRate) {
    const stars = calcPlatinumStars(music.platinumScore, music.platinumMaxScore);
    // 未プレイの譜面は理論値が分からず必要なプラチナスコアを求められないため、対象外とする
    if (stars === null) {
      return null;
    }
    // 現在のレート値で下限を超えている曲は枠内にあるはずのため、対象外とする
    const currentRate = findPlatinumRate(rateTable, scoreConst, stars);
    if (currentRate === null || currentRate > lowerRate) {
      return null;
    }
    for (let target = stars + 1; target <= PLATINUM_STAR_MAX; target += 1) {
      const targetRate = findPlatinumRate(rateTable, scoreConst, target);
      if (targetRate !== null && targetRate > lowerRate) {
        const requiredScore = calcRequiredScore(music.platinumMaxScore, target);
        return {
          targetStars: target,
          targetRate,
          requiredScore,
          scoreGap: requiredScore - music.platinumScore,
          // レート値は小数第3位までのため、誤差を丸める
          rateGain: Math.round((targetRate - lowerRate) * 1000) / 1000,
        };
      }
    }
    return null;
  }

  /**
   * スコアページの取得を省ける難易度を求める
   * 譜面定数データにある最も高い譜面定数で☆5にしても枠の下限を超えない難易度は、候補曲が出ないため取得を省ける。
   * 譜面定数データにその難易度の曲が無い場合や、レート値を求められない場合は判断できないため省かない
   * @param {object[]} scoreConstList 譜面定数データ
   * @param {object[]} rateTable プラチナスコアのレート値表
   * @param {number} lowerRate プラチナスコア枠の下限のレート値
   * @returns {string[]} 取得を省ける難易度名（MUSIC_SCORE_DIFFS の name）の配列
   */
  function findSkippableDifficulties(scoreConstList, rateTable, lowerRate) {
    return MUSIC_SCORE_DIFFS
      .filter(({ name }) => {
        const consts = scoreConstList
          .filter((entry) => entry.difficulty.toUpperCase() === name)
          .map((entry) => entry.const);
        if (consts.length === 0) {
          return false;
        }
        const maxRate = findPlatinumRate(rateTable, Math.max(...consts), PLATINUM_STAR_MAX);
        return maxRate !== null && maxRate <= lowerRate;
      })
      .map(({ name }) => name);
  }

  /**
   * プラチナスコア枠の合計値を増やせる曲の候補を、上げやすい順に求める
   * 上げやすさは、枠の下限のレート値を超えるまでに必要なプラチナスコアの少なさとする。
   * 同じ場合はプラチナスコアの理論値が大きい順、それも同じ場合は合計値の上昇量が大きい順とする。
   * ソロバージョンの曲は元曲として扱う
   * @param {object[]} scoreList 全難易度の曲情報（fetchMusicScoreList の結果）
   * @param {object[]} ratedMusic プラチナスコア枠の曲（calcPlatinumRates の結果）
   * @param {object[]} scoreConstList 譜面定数データ
   * @param {object[]} rateTable プラチナスコアのレート値表
   * @param {number} limit 候補の最大件数
   * @returns {{lowerRate: number|null, candidates: object[]}} 枠の下限のレート値と候補曲の配列
   */
  function pickCandidates(scoreList, ratedMusic, scoreConstList, rateTable, limit = CANDIDATE_LIMIT) {
    const lowerRate = calcLowerRate(ratedMusic);
    if (lowerRate === null) {
      return { lowerRate, candidates: [] };
    }

    const platinumKeys = new Set(ratedMusic.map(musicKey));
    const candidates = [];
    mergeSoloVersions(scoreList).forEach((music) => {
      if (platinumKeys.has(musicKey(music))) {
        return;
      }
      const resolved = resolveScoreConst(scoreConstList, rateTable, music);
      if (resolved === null) {
        return;
      }
      const target = calcPlatinumTarget(music, resolved.scoreConst, rateTable, lowerRate);
      if (target !== null) {
        candidates.push({
          ...music,
          const: resolved.scoreConst,
          constSource: resolved.constSource,
          stars: calcPlatinumStars(music.platinumScore, music.platinumMaxScore),
          ...target,
        });
      }
    });

    candidates.sort((a, b) => a.scoreGap - b.scoreGap
      || b.platinumMaxScore - a.platinumMaxScore
      || b.rateGain - a.rateGain);
    return { lowerRate, candidates: candidates.slice(0, limit) };
  }

  /**
   * 既に枠の下限を超えている（枠内の）曲が、☆を1つ増やした場合の目標を求める
   * 枠内の曲は自身のレート値が置き換わるため、合計値の上昇量は現在のレート値との差となる
   * @param {object} music 曲情報
   * @param {number} scoreConst 譜面定数
   * @param {object[]} rateTable プラチナスコアのレート値表
   * @param {number} stars 現在の☆の数（0〜4）
   * @param {number} currentRate 現在のレート値
   * @returns {object|null} calcPlatinumTarget と同じ形式の目標（レート値を求められない場合は null）
   */
  function calcNextStarTarget(music, scoreConst, rateTable, stars, currentRate) {
    const targetStars = stars + 1;
    const targetRate = findPlatinumRate(rateTable, scoreConst, targetStars);
    if (targetRate === null) {
      return null;
    }
    const requiredScore = calcRequiredScore(music.platinumMaxScore, targetStars);
    return {
      targetStars,
      targetRate,
      requiredScore,
      scoreGap: requiredScore - music.platinumScore,
      // レート値は小数第3位までのため、誤差を丸める
      rateGain: Math.round((targetRate - currentRate) * 1000) / 1000,
    };
  }

  /**
   * ☆5にすれば枠の合計値を増やせる（レートを更新できる）譜面定数のうち、最も低い譜面定数の曲を求める
   * 既に☆5の曲と未プレイの曲（理論値が分からないため）は対象外とする。
   * プラチナスコア枠内の曲も、☆5にすれば合計値が増えるため対象とする。
   * 目標は候補曲と同じく枠の下限を超えるのに必要な☆の数とし、既に下限を超えている（枠内の）曲は☆を1つ増やした場合とする。
   * 並び順はプラチナスコアの理論値が大きい順とする。ソロバージョンの曲は元曲として扱う
   * @param {object[]} scoreList 全難易度の曲情報（fetchMusicScoreList の結果）
   * @param {object[]} scoreConstList 譜面定数データ
   * @param {object[]} rateTable プラチナスコアのレート値表
   * @param {number} lowerRate プラチナスコア枠の下限のレート値
   * @param {number} limit 最大件数
   * @returns {{scoreConst: number|null, musicList: object[]}} 最も低い譜面定数（対象の曲が無い場合は null）と曲の配列
   */
  function pickLowestConstMusic(scoreList, scoreConstList, rateTable, lowerRate, limit = LOWEST_CONST_LIMIT) {
    const targets = [];
    mergeSoloVersions(scoreList).forEach((music) => {
      const stars = calcPlatinumStars(music.platinumScore, music.platinumMaxScore);
      if (stars === null || stars >= PLATINUM_STAR_MAX) {
        return;
      }
      const resolved = resolveScoreConst(scoreConstList, rateTable, music);
      if (resolved === null) {
        return;
      }
      // ☆5にしても枠の下限を超えない曲は、calcPlatinumTarget が null を返すため対象外となる
      const currentRate = findPlatinumRate(rateTable, resolved.scoreConst, stars);
      const target = currentRate !== null && currentRate > lowerRate
        ? calcNextStarTarget(music, resolved.scoreConst, rateTable, stars, currentRate)
        : calcPlatinumTarget(music, resolved.scoreConst, rateTable, lowerRate);
      if (target === null) {
        return;
      }
      targets.push({
        ...music,
        const: resolved.scoreConst,
        constSource: resolved.constSource,
        stars,
        ...target,
      });
    });
    if (targets.length === 0) {
      return { scoreConst: null, musicList: [] };
    }

    // 小数の誤差を避けるため、譜面定数は10倍した整数で比較する
    const toKey = (value) => Math.round(value * 10);
    const lowestKey = Math.min(...targets.map((music) => toKey(music.const)));
    const musicList = targets
      .filter((music) => toKey(music.const) === lowestKey)
      .sort((a, b) => b.platinumMaxScore - a.platinumMaxScore);
    return { scoreConst: musicList[0].const, musicList: musicList.slice(0, limit) };
  }

  /**
   * 候補曲を一覧にしたパネルをページ上に表示する
   * 既に表示されている場合は置き換える
   * @param {number} lowerRate プラチナスコア枠の下限のレート値
   * @param {object[]} candidates 候補曲の配列（pickCandidates の結果）
   * @param {string[]} notes 補足メッセージ
   * @param {{scoreConst: number|null, musicList: object[]}} lowestConst
   *   レートを更新できる最も低い譜面定数の曲（pickLowestConstMusic の結果）。候補曲の下に別の区画で表示する
   */
  function showCandidates(lowerRate, candidates, notes, lowestConst = { scoreConst: null, musicList: [] }) {
    const existing = document.getElementById(RESULT_PANEL_ID);
    if (existing) {
      existing.remove();
    }

    const create = (tag, text, style) => {
      const element = document.createElement(tag);
      if (text !== undefined) {
        element.textContent = text;
      }
      if (style) {
        element.style.cssText = style;
      }
      return element;
    };
    const cellStyle = 'border:1px solid #ccc;padding:4px 6px;white-space:nowrap;';

    const columnLabels = ['#', '曲名', '難易度', 'レベル', '譜面定数', '現在', '目標', '必要Pスコア', '目標レート'];

    // 候補曲と最低譜面定数の曲は、列幅を揃えるため1つの表にまとめ、区画（tbody）を分けて表示する
    const table = create('table', undefined, 'border-collapse:collapse;margin-top:8px;');

    /**
     * 表に曲の一覧の区画を追加する
     * @param {string|null} title 区画の見出し（null の場合は見出しを付けない）
     * @param {object[]} musicList 曲の配列（pickCandidates・pickLowestConstMusic の結果）
     * @param {string} emptyMessage 曲が無い場合に表示するメッセージ
     */
    const appendMusicSection = (title, musicList, emptyMessage) => {
      const section = create('tbody');
      // 見出しやメッセージは、表の全ての列にまたがる1つのセルに表示する
      const appendWideRow = (text, style) => {
        const cell = create('td', text, style);
        cell.colSpan = columnLabels.length;
        const row = create('tr');
        row.appendChild(cell);
        section.appendChild(row);
      };
      if (title !== null) {
        appendWideRow(title, 'padding:16px 0 6px;font-size:16px;font-weight:bold;');
      }
      if (musicList.length === 0) {
        appendWideRow(emptyMessage, 'padding:4px 0;');
        table.appendChild(section);
        return;
      }

      const header = create('tr');
      columnLabels.forEach((label) => {
        header.appendChild(create('th', label, `${cellStyle}background:#eee;`));
      });
      section.appendChild(header);

      musicList.forEach((music, index) => {
        const row = create('tr');
        [
          String(index + 1),
          music.title,
          music.difficulty,
          music.level,
          // 推測値には「?」を付ける
          `${music.const.toFixed(1)}${music.constSource === 'estimated' ? '?' : ''}`,
          `☆${music.stars} ${music.platinumScore.toLocaleString()} / ${music.platinumMaxScore.toLocaleString()}`,
          `☆${music.targetStars} ${music.requiredScore.toLocaleString()}`,
          `+${music.scoreGap.toLocaleString()}`,
          // 到達時の曲のレート値と、枠の合計値の上昇量
          `${music.targetRate.toFixed(3)} (+${music.rateGain.toFixed(3)})`,
        ].forEach((text, column) => {
          // 曲名は長いため折り返しを許可する
          row.appendChild(create('td', text, column === 1 ? cellStyle.replace('white-space:nowrap;', '') : cellStyle));
        });
        section.appendChild(row);
      });
      table.appendChild(section);
    };

    const panel = create('div', undefined, 'position:fixed;inset:10px;z-index:2147483647;overflow:auto;'
      + 'background:#fff;color:#000;border:2px solid #333;border-radius:8px;padding:12px;font-size:13px;'
      + 'line-height:1.4;text-align:left;box-shadow:0 4px 16px rgba(0,0,0,0.4);');
    panel.id = RESULT_PANEL_ID;

    const closeButton = create('button', '閉じる', 'float:right;font-size:13px;padding:4px 12px;');
    closeButton.addEventListener('click', () => panel.remove());
    panel.appendChild(closeButton);

    panel.appendChild(create('div', 'プラチナスコア枠 候補曲', 'font-size:16px;font-weight:bold;margin-bottom:6px;'));
    panel.appendChild(create('div', `枠の下限レート: ${lowerRate.toFixed(3)}`));
    notes.forEach((note) => panel.appendChild(create('div', `※ ${note}`, 'color:#a00;')));

    appendMusicSection(null, candidates, '枠の合計値を増やせる曲が見つかりませんでした。');

    // 候補曲の下に、レートを更新できる最も低い譜面定数の曲を別の区画で表示する
    const lowestTitle = lowestConst.scoreConst === null
      ? '最低譜面定数のPスコア理論値降順'
      : `最低譜面定数のPスコア理論値降順（譜面定数 ${lowestConst.scoreConst.toFixed(1)}）`;
    appendMusicSection(lowestTitle, lowestConst.musicList, '☆5にしてレートを更新できる曲が見つかりませんでした。');

    panel.appendChild(table);
    document.body.appendChild(panel);
  }

  /**
   * 処理の一覧を、完了・進行中・未着手が分かる形で進捗パネルに表示する
   * 処理は PROGRESS_STEPS の順に進むため、指定した処理より前は完了、後は未着手とする。
   * パネルが無ければ作成し、あれば一覧だけを置き換える
   * @param {string} stepId 進行中の処理のID（PROGRESS_STEPS の id）
   * @param {string[]} skippedStepIds 行わない処理のID（スキップと表示する）
   */
  function showProgress(stepId, skippedStepIds = []) {
    const currentIndex = PROGRESS_STEPS.findIndex((step) => step.id === stepId);
    if (currentIndex === -1) {
      return;
    }

    let panel = document.getElementById(PROGRESS_PANEL_ID);
    if (!panel) {
      panel = document.createElement('div');
      panel.id = PROGRESS_PANEL_ID;
      panel.style.cssText = 'position:fixed;top:10px;left:50%;transform:translateX(-50%);z-index:2147483647;'
        + 'max-width:90%;background:#333;color:#fff;border-radius:8px;padding:10px 16px;font-size:13px;'
        + 'line-height:1.6;text-align:left;box-shadow:0 4px 16px rgba(0,0,0,0.4);';
      const title = document.createElement('div');
      title.textContent = 'Pスコア候補曲を集計中';
      title.style.cssText = 'font-weight:bold;margin-bottom:4px;';
      panel.appendChild(title);
      const list = document.createElement('table');
      list.style.cssText = 'border-collapse:collapse;';
      panel.appendChild(list);
      document.body.appendChild(panel);
    }

    const list = panel.querySelector('table');
    list.textContent = '';
    PROGRESS_STEPS.forEach((step, index) => {
      let status = 'pending';
      if (skippedStepIds.includes(step.id)) {
        status = 'skipped';
      } else if (index < currentIndex) {
        status = 'done';
      } else if (index === currentIndex) {
        status = 'current';
      }
      const row = document.createElement('tr');
      row.dataset.status = status;
      row.style.cssText = PROGRESS_STATUS[status].style;
      const statusCell = document.createElement('td');
      statusCell.textContent = PROGRESS_STATUS[status].text;
      statusCell.style.cssText = 'padding-right:12px;white-space:nowrap;';
      const labelCell = document.createElement('td');
      labelCell.textContent = step.label;
      row.appendChild(statusCell);
      row.appendChild(labelCell);
      list.appendChild(row);
    });
  }

  /**
   * 進捗パネルを消す
   */
  function hideProgress() {
    const panel = document.getElementById(PROGRESS_PANEL_ID);
    if (panel) {
      panel.remove();
    }
  }

  /**
   * 画面の描画を待つ（重い同期処理の前に進捗表示を反映させるため）
   * @returns {Promise<void>}
   */
  function waitForRender() {
    return new Promise((resolve) => {
      requestAnimationFrame(() => setTimeout(resolve, 0));
    });
  }

  /**
   * 進捗パネルを消してからメッセージを表示する
   * @param {string} message 表示するメッセージ
   */
  function alertWithoutProgress(message) {
    hideProgress();
    alert(message);
  }

  /**
   * メイン処理
   */
  async function main() {
    if (!isOngekiNet(location.hostname)) {
      alert('オンゲキNET上で実行してください。');
      return;
    }

    // 前回の結果が表示されていれば消し、進捗を見えるようにする
    const previousResult = document.getElementById(RESULT_PANEL_ID);
    if (previousResult) {
      previousResult.remove();
    }

    // 譜面定数データ等はオンゲキNETとは別のサーバーにあるため、ログイン確認などと並行して先に取得を始める。
    // 途中で終了した場合に未処理のエラーとならないよう、エラーは使う時点で扱う
    const rateDataPromise = fetchRateData();
    rateDataPromise.catch(() => {});

    // プラチナスコアのページはオンゲキプレミアムコースでないと見られないため、ログインと合わせて加入を確認する
    showProgress('account');
    const { loggedIn, courseName } = await fetchAccountStatus();
    if (!loggedIn) {
      alertWithoutProgress('オンゲキNETにログインしてから実行してください。');
      return;
    }
    if (!isPremiumCourse(courseName)) {
      alertWithoutProgress(`${PREMIUM_COURSE_NAME}に加入していないため実行できません。`
        + `\n現在のコース: ${courseName ?? '不明'}`);
      return;
    }

    let platinumMusic;
    let rateData;
    try {
      showProgress('rating');
      [platinumMusic, rateData] = await Promise.all([fetchRatingTargetMusic(), rateDataPromise]);
    } catch (e) {
      alertWithoutProgress(`データの取得に失敗しました。\n${e.message}`);
      return;
    }

    const ratedMusic = calcPlatinumRates(platinumMusic, rateData.scoreConstList, rateData.rateTable);

    // 動作確認用
    console.table(ratedMusic);

    // 曲名が譜面定数データに無い曲（表記ゆれ・データ未登録の確認用）
    const titles = new Set(rateData.scoreConstList.map((entry) => entry.title));
    const missingTitleMusic = ratedMusic.filter((music) => !titles.has(music.title));
    if (missingTitleMusic.length > 0) {
      console.warn('譜面定数データに曲名が見つからない曲:', missingTitleMusic.map((music) => music.title));
    }

    // 枠の下限が求められない場合は候補曲を求められないため、スコアページを取得する前に終える
    const lowerRate = calcLowerRate(ratedMusic);
    if (lowerRate === null) {
      alertWithoutProgress('プラチナスコア枠の曲のレートを計算できなかったため、候補曲を求められませんでした。');
      return;
    }

    // ☆5にしても枠の下限を超えない難易度は、スコアページの取得を省く
    const skippedNames = findSkippableDifficulties(rateData.scoreConstList, rateData.rateTable, lowerRate);
    const skippedStepIds = skippedNames.map((name) => `score:${name}`);
    const targetDiffs = MUSIC_SCORE_DIFFS.filter(({ name }) => !skippedNames.includes(name));

    let scoreList;
    try {
      scoreList = await fetchMusicScoreList(
        fetch,
        ({ name }) => showProgress(`score:${name}`, skippedStepIds),
        targetDiffs,
      );
    } catch (e) {
      alertWithoutProgress(`データの取得に失敗しました。\n${e.message}`);
      return;
    }

    showProgress('calc', skippedStepIds);
    await waitForRender();

    const { candidates } = pickCandidates(
      scoreList, ratedMusic, rateData.scoreConstList, rateData.rateTable,
    );

    const lowestConst = pickLowestConstMusic(
      scoreList, rateData.scoreConstList, rateData.rateTable, lowerRate,
    );

    // 動作確認用
    console.table(candidates);
    console.table(lowestConst.musicList);

    const estimatedCount = ratedMusic.filter((music) => music.constSource === 'estimated').length;
    const unknownCount = ratedMusic.filter((music) => music.rate === null).length;
    const notes = [];
    if (ratedMusic.length < PLATINUM_SECTION_SIZE) {
      notes.push(`プラチナスコア枠が埋まっていないため（${ratedMusic.length}/${PLATINUM_SECTION_SIZE}曲）、☆1以上にした曲はすべて合計値を増やせます`);
    }
    if (estimatedCount > 0) {
      notes.push(`プラチナスコア枠の${estimatedCount}曲は、譜面定数を前後の曲から推測しました`);
    }
    if (unknownCount > 0) {
      notes.push(`プラチナスコア枠の${unknownCount}曲はレートを計算できなかったため、枠の下限の計算から除きました`);
    }
    if (skippedNames.length > 0) {
      notes.push(`${skippedNames.join('・')} は☆5にしても枠の下限を超えないため、スコアの取得を省きました`);
    }
    hideProgress();
    showCandidates(lowerRate, candidates, notes, lowestConst);
  }

  // Node.js（テスト）から読み込まれた場合は関数を公開し、ブラウザではメイン処理を実行する
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = {
      isOngekiNet,
      isLoggedInUrl,
      parseNumber,
      fetchHtml,
      fetchDocument,
      parseCourseName,
      isPremiumCourse,
      fetchAccountStatus,
      parseMusicBlock,
      parseRatingTargetMusic,
      fetchRatingTargetMusic,
      parseMusicScoreList,
      fetchMusicScoreList,
      fetchJson,
      fetchRateData,
      calcPlatinumStars,
      findScoreConstCandidates,
      findScoreConst,
      levelToConstCandidates,
      estimateScoreConst,
      findPlatinumRate,
      calcPlatinumRates,
      calcLowerRate,
      calcRequiredScore,
      toBaseTitle,
      mergeSoloVersions,
      resolveScoreConst,
      calcPlatinumTarget,
      findSkippableDifficulties,
      pickCandidates,
      pickLowestConstMusic,
      showCandidates,
      showProgress,
      hideProgress,
    };
  } else {
    // 想定外のエラーで進捗表示が残らないようにする
    main().catch((e) => {
      console.error(e);
      alertWithoutProgress(`エラーが発生しました。\n${e.message}`);
    });
  }
})();
