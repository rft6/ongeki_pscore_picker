// picker.js のテスト（実行: node --test）
const { test } = require('node:test');
const assert = require('node:assert');
const { isOngekiNet } = require('../js/picker.js');

test('オンゲキNETのホスト名は true を返す', () => {
  assert.strictEqual(isOngekiNet('ongeki-net.com'), true);
});

test('オンゲキNET以外のホスト名は false を返す', () => {
  assert.strictEqual(isOngekiNet('example.com'), false);
  assert.strictEqual(isOngekiNet('rft6.github.io'), false);
  assert.strictEqual(isOngekiNet(''), false);
});
