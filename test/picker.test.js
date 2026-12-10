// picker.js のテスト（実行: node --test）
const { test } = require('node:test');
const assert = require('node:assert');
const { isOngekiNet, isLoggedInUrl, checkLoggedIn } = require('../js/picker.js');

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
