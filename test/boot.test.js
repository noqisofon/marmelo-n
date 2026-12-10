const test = require('node:test');
const assert = require('node:assert');
const Boot = require('../js/boot.js');

test('起動メッセージはロゴの下に著作権表示を出す', () => {
  const lines = Boot.message(40).split('\n');
  assert.strictEqual(lines[0], '              MARMELO /\\/');
  assert.strictEqual(lines[1], '       (C) 1979 MARMELO COMPUTER');
  assert.deepStrictEqual(lines.slice(2), ['', '']);
});

test('起動メッセージは 40 桁に収まる', () => {
  for (const line of Boot.message(40).split('\n')) {
    assert.ok(line.length <= 40, JSON.stringify(line));
  }
});
