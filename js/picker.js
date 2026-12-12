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
    try {
      platinumMusic = await fetchRatingTargetMusic();
    } catch (e) {
      alert(`レート対象曲の取得に失敗しました。\n${e.message}`);
      return;
    }

    // 動作確認用
    console.table(platinumMusic);
    alert(`プラチナスコア枠の曲を${platinumMusic.length}曲取得しました。詳細はコンソールを確認してください。`);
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
    };
  } else {
    main();
  }
})();
