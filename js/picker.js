/**
 * オンゲキPスコア候補作成プログラム
 * ブックマークレットから読み込まれて実行される
 */
(function () {
  'use strict';

  // オンゲキNETのホスト名
  const ONGEKI_NET_HOST = 'ongeki-net.com';

  /**
   * 指定したホスト名がオンゲキNETかどうかを判定する
   * @param {string} hostname 判定するホスト名
   * @returns {boolean} オンゲキNETであれば true
   */
  function isOngekiNet(hostname) {
    return hostname === ONGEKI_NET_HOST;
  }

  /**
   * メイン処理
   */
  function main() {
    if (!isOngekiNet(location.hostname)) {
      alert('オンゲキNET上で実行してください。');
      return;
    }
    // 動作確認用
    alert('picker.js の読み込みに成功しました。');
  }

  // Node.js（テスト）から読み込まれた場合は関数を公開し、ブラウザではメイン処理を実行する
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { isOngekiNet };
  } else {
    main();
  }
})();
