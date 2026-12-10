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
    // 動作確認用
    alert('ログイン済みであることを確認しました。');
  }

  // Node.js（テスト）から読み込まれた場合は関数を公開し、ブラウザではメイン処理を実行する
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { isOngekiNet, isLoggedInUrl, checkLoggedIn };
  } else {
    main();
  }
})();
