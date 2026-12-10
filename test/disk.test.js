// ディスク（CATALOG / LOAD / RUN 名前）と、収録ソフトの金太郎飴探偵
const test = require('node:test');
const assert = require('node:assert');
const { session } = require('./helpers.js');
const Disk = require('../js/disk.js');
require('../disk/kintaro.js');
const Parser = require('../js/basic/parser.js');

const EPISODES = ['KINTARO1', 'KINTARO2', 'KINTARO3'];

// ---- ディスクの命令 ----

test('CATALOG lists the programs on the disk', () => {
  const { out } = session(['CATALOG'], { disk: Disk });
  assert.match(out, /^CATALOG\n\nDISK VOLUME 254\n\n/);
  for (const name of EPISODES) assert.match(out, new RegExp('^ A \\d{3} ' + name + '$', 'm'));
});

test('LOAD replaces the program and RUN name loads and runs it', () => {
  const { out, machine } = session(['10 PRINT "OLD"', 'LOAD KINTARO1', 'LIST 10-30'], { disk: Disk });
  assert.match(out, /LIST 10-30\n10 REM \*\*\* KINTAROU AME TANTEI \*\*\*\n20 REM/);
  assert.strictEqual(machine.state, 'ready');
  const r = session(['RUN "kintaro2"'], { disk: Disk, keys: ['X'] });
  assert.match(r.out, /DAI 2 WA: GOUKA KYAKUSEN NO SATSUJIN/);
});

test('a missing file is FILE NOT FOUND and keeps the program', () => {
  const { out, machine } = session(['10 PRINT 1', 'RUN NOPE'], { disk: Disk });
  assert.strictEqual(out, '10 PRINT 1\nRUN NOPE\nFILE NOT FOUND\n');
  assert.deepStrictEqual(machine.lineNumbers, [10]);
});

test('RUN name works from inside a program', () => {
  Disk.add('TESTB', ['10 PRINT "B"']);
  const { out } = session(['10 PRINT "A": RUN TESTB', 'RUN'], { disk: Disk });
  assert.match(out, /RUN\nA\nB\n$/);
});

test('without a disk, disk commands are I/O ERROR', () => {
  const { out } = session(['CATALOG']);
  assert.strictEqual(out, 'CATALOG\nI/O ERROR\n');
});

// ---- 金太郎飴探偵 ----

// 1 話遊ぶ。keys は GET に渡すキーの並び。
const play = (name, keys) => session(['RUN ' + name], { disk: Disk, keys: keys.split(''), maxSteps: 1000000 });

// タイトル → 導入 → 現場で調べて聞く → 2 へ移って調べて聞く → 3 へ移って調べて聞く → 推理で 2 番 → 解決
const SOLVE = 'xx' + '32' + '4232' + '4332' + '52' + 'x';

for (const name of EPISODES) {
  test(name + ' can be solved', () => {
    const { out, machine } = play(name, SOLVE);
    assert.match(out, /SHOUKO WO TE NI IRETA! \(6\/6\)/);
    assert.match(out, /KOUSHITE JIKEN WA KAIKETSU SHITA\.\n/);
    assert.match(out, /-- KAN --\n$/);
    assert.strictEqual(machine.state, 'ready');
  });
}

test('accusing the culprit without enough clues is not enough', () => {
  const { out, machine } = play('KINTARO1', 'xx' + '52');
  assert.match(out, /KOKKU: SHOUKO WA ARU N DESU KA\?\n\.\.\.MADA SHOUKO GA TARINAI\./);
  assert.strictEqual(machine.state, 'key');
});

test('three wrong accusations end the game', () => {
  const { out, machine } = play('KINTARO1', 'xx' + '51' + '53' + '51');
  assert.match(out, /\(ATO 2 KAI MACHIGAETARA KUBI\)/);
  assert.match(out, /GAME OVER\n$/);
  assert.strictEqual(machine.state, 'ready');
});

test('other keys at the menu do nothing', () => {
  const { out, machine } = play('KINTARO1', 'xx' + 'Q9\r' + '4x');
  assert.match(out, /YAPPARI YAMETOKU\./);
  assert.strictEqual(machine.state, 'key');
});

// 金太郎飴なので、エンジンは全話まったく同じ。違うのはシナリオ（行 5000〜）だけ。
test('every episode shares the same engine', () => {
  const engine = (name) => Disk.read(name).filter((l) => Number(l.split(' ')[0]) < 5000).join('\n');
  for (const name of EPISODES) assert.strictEqual(engine(name), engine('KINTARO1'));
});

test('every line fits Applesoft (239 chars) and every text line fits the 40-column screen', () => {
  for (const name of EPISODES) {
    for (const line of Disk.read(name)) {
      assert.ok(line.length <= 239, name + ': line too long: ' + line);
      for (const item of Parser.dataIn(line.replace(/^\d+\s*/, ''))) {
        for (const part of item.text.split('/')) {
          assert.ok(part.length <= 39, name + ': text too wide: ' + part);
        }
      }
    }
  }
});
