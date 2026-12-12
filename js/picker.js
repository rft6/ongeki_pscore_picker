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
   * オンゲキNETにログイン済みかどうかを確認する
   * @param {Function} fetchFn fetch関数（テスト時に差し替え可能）
   * @returns {Promise<boolean>} ログイン済みであれば true
   */
  async function checkLoggedIn(fetchFn = fetch) {
    try {
      const response = await fetchFn(HOME_PATH, { credentials: 'same-origin' });
      return response.ok && isLoggedInUrl(response.url);
    } catch (e) {
      // 通信エラー時は確認できないため未ログイン扱い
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
   * 指定パスのページを取得し、HTMLドキュメントとして返す
   * @param {string} path 取得するページのパス
   * @param {Function} fetchFn fetch関数（テスト時に差し替え可能）
   * @returns {Promise<Document>} 取得したページのドキュメント
   */
  async function fetchDocument(path, fetchFn = fetch) {
    const response = await fetchFn(path, { credentials: 'same-origin' });
    if (!response.ok) {
      throw new Error(`ページの取得に失敗しました（ステータス: ${response.status}）`);
    }
    const html = await response.text();
    return new DOMParser().parseFromString(html, 'text/html');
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
    const [score, max] = getText('.platinum_score_text_block').split('/');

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
   * JSONファイルを取得する
   * @param {string} url 取得するJSONのURL
   * @param {Function} fetchFn fetch関数（テスト時に差し替え可能）
   * @returns {Promise<any>} 取得したJSONの内容
   */
  async function fetchJson(url, fetchFn = fetch) {
    const response = await fetchFn(url);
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
   * 譜面定数データから、曲名・難易度・レベルが一致する譜面定数の候補を探す
   * @param {object[]} scoreConstList 譜面定数データ
   * @param {object} music 曲情報（title, difficulty, level）
   * @returns {number[]} 譜面定数の候補（重複なし・昇順。見つからない場合は空配列）
   */
  function findScoreConstCandidates(scoreConstList, music) {
    const difficulty = music.difficulty.toUpperCase();
    const consts = new Set(
      scoreConstList
        .filter((entry) => entry.title === music.title
          && entry.difficulty.toUpperCase() === difficulty
          && entry.level === music.level)
        .map((entry) => entry.const),
    );
    return [...consts].sort((a, b) => a - b);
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
    const entry = rateTable.find((row) => Math.round(row.const * 10) === Math.round(scoreConst * 10));
    return entry ? entry.rate[stars - 1] : null;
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
   * メイン処理
   */
  async function main() {
    if (!isOngekiNet(location.hostname)) {
      alert('オンゲキNET上で実行してください。');
      return;
    }
    if (!(await checkLoggedIn())) {
      alert('オンゲキNETにログインしてから実行してください。');
      return;
    }

    let platinumMusic;
    let rateData;
    try {
      [platinumMusic, rateData] = await Promise.all([fetchRatingTargetMusic(), fetchRateData()]);
    } catch (e) {
      alert(`データの取得に失敗しました。\n${e.message}`);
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

    const estimatedCount = ratedMusic.filter((music) => music.constSource === 'estimated').length;
    const unknownCount = ratedMusic.filter((music) => music.rate === null).length;
    const notes = [];
    if (estimatedCount > 0) {
      notes.push(`${estimatedCount}曲は譜面定数を前後の曲から推測しました`);
    }
    if (unknownCount > 0) {
      notes.push(`${unknownCount}曲はレートを計算できませんでした`);
    }
    const noteMessage = notes.length > 0 ? `\n（${notes.join('。')}）` : '';
    alert(`プラチナスコア枠の曲を${ratedMusic.length}曲取得し、レートを計算しました。${noteMessage}\n詳細はコンソールを確認してください。`);
  }

  // Node.js（テスト）から読み込まれた場合は関数を公開し、ブラウザではメイン処理を実行する
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = {
      isOngekiNet,
      isLoggedInUrl,
      checkLoggedIn,
      parseNumber,
      fetchDocument,
      parseMusicBlock,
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
    };
  } else {
    main();
  }
})();
