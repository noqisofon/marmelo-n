const test = require('node:test');
const assert = require('node:assert');
const Video = require('../js/video.js');
const { session, run } = require('./helpers.js');

// プログラムを動かして、画面の出力と Video の状態を返す。
const runVideo = (program) => {
  const video = new Video();
  const out = run(program, { video });
  return { out, video };
};

const directVideo = (lines) => {
  const video = new Video();
  const { out } = session(lines, { video });
  return { out, video };
};

// 色 c の点の数
const count = (video, c) => video.hgr.reduce((n, v) => n + (v === c ? 1 : 0), 0);

// ---- 画面の切り替え ----

test('power-on shows only the TEXT layer', () => {
  const v = new Video();
  assert.deepStrictEqual(v.layers, { HGR: false, GR: false, TEXT: true });
  assert.strictEqual(v.mixed, false);
});

test('HGR clears to black and shows mixed mode (graphics + bottom 4 text rows)', () => {
  const { video } = directVideo(['HPLOT 10,10', 'HGR']);
  assert.strictEqual(count(video, 0), 280 * 192);
  assert.deepStrictEqual(video.layers, { HGR: true, GR: false, TEXT: true });
  assert.strictEqual(video.mixed, true);
});

test('TEXT goes back to text only and keeps the picture', () => {
  const { video } = directVideo(['HGR', 'HPLOT 5,6', 'TEXT']);
  assert.deepStrictEqual(video.layers, { HGR: false, GR: false, TEXT: true });
  assert.strictEqual(video.mixed, false);
  assert.strictEqual(video.pixel(5, 6), 3);
});

test('SHOW HGR,TEXT overlays full-screen text on the graphics', () => {
  const { video } = directVideo(['HGR', 'SHOW HGR,TEXT']);
  assert.deepStrictEqual(video.layers, { HGR: true, GR: false, TEXT: true });
  assert.strictEqual(video.mixed, false);
});

test('SHOW order does not matter; layers always stack HGR, GR, TEXT', () => {
  const { video } = directVideo(['SHOW TEXT,HGR']);
  assert.deepStrictEqual(video.layers, { HGR: true, GR: false, TEXT: true });
  assert.deepStrictEqual(Video.LAYERS, ['HGR', 'GR', 'TEXT']);
});

test('SHOW HGR shows graphics alone, SHOW TEXT text alone', () => {
  assert.deepStrictEqual(directVideo(['SHOW HGR']).video.layers, { HGR: true, GR: false, TEXT: false });
  assert.deepStrictEqual(directVideo(['SHOW HGR', 'SHOW TEXT']).video.layers, { HGR: false, GR: false, TEXT: true });
});

test('SHOW does not clear the picture', () => {
  const { video } = directVideo(['HGR', 'HPLOT 1,1', 'SHOW HGR']);
  assert.strictEqual(video.pixel(1, 1), 3);
});

test('SHOW needs known layer names separated by commas', () => {
  for (const line of ['SHOW', 'SHOW HGR TEXT', 'SHOW HGR,', 'SHOW GR', 'SHOW FOO', 'SHOW 1']) {
    assert.match(directVideo([line]).out, /\?SYNTAX ERROR/, line);
  }
});

// ---- HCOLOR と HPLOT ----

test('HPLOT x,y plots one point in the current HCOLOR', () => {
  const { video } = runVideo(['10 HGR', '20 HCOLOR=5', '30 HPLOT 279,191', '40 HCOLOR=1: HPLOT 0,0']);
  assert.strictEqual(video.pixel(279, 191), 5);
  assert.strictEqual(video.pixel(0, 0), 1);
  assert.strictEqual(count(video, 0), 280 * 192 - 2);
});

test('HPLOT x,y TO x,y draws a line including both ends', () => {
  const { video } = runVideo(['10 HGR', '20 HPLOT 10,20 TO 19,20']);
  for (let x = 10; x <= 19; x++) assert.strictEqual(video.pixel(x, 20), 3);
  assert.strictEqual(count(video, 3), 10);
});

test('diagonal lines touch every row once', () => {
  const { video } = runVideo(['10 HGR', '20 HPLOT 0,0 TO 9,4']);
  assert.strictEqual(video.pixel(0, 0), 3);
  assert.strictEqual(video.pixel(9, 4), 3);
  assert.strictEqual(count(video, 3), 10);
});

test('HPLOT chains TO and HPLOT TO continues from the last point', () => {
  const { video } = runVideo([
    '10 HGR',
    '20 HPLOT 0,0 TO 3,0 TO 3,3',
    '30 HPLOT TO 0,3'
  ]);
  assert.strictEqual(video.pixel(3, 0), 3);
  assert.strictEqual(video.pixel(3, 2), 3);
  assert.strictEqual(video.pixel(1, 3), 3); // 2 本目の線は 3,3 から引く
  assert.strictEqual(video.pixel(0, 3), 3);
  assert.strictEqual(video.pixel(0, 1), 0);
});

test('HPLOT TO uses the colour of the last plotted point, not the current HCOLOR (Applesoft)', () => {
  const { video } = runVideo([
    '10 HGR: HCOLOR=1: HPLOT 0,0',
    '20 HCOLOR=2: HPLOT TO 5,0',
    '30 HPLOT 0,1 TO 5,1',
    '40 HCOLOR=6: HPLOT TO 5,5'
  ]);
  assert.strictEqual(video.pixel(5, 0), 1);
  assert.strictEqual(video.pixel(3, 1), 2);
  assert.strictEqual(video.pixel(5, 5), 2);
});

test('HCOLOR=0 erases', () => {
  const { video } = runVideo(['10 HGR', '20 HPLOT 0,5 TO 9,5', '30 HCOLOR=0: HPLOT 4,5']);
  assert.strictEqual(video.pixel(4, 5), 0);
  assert.strictEqual(count(video, 3), 9);
});

test('coordinates are truncated like Applesoft', () => {
  const { video } = runVideo(['10 HGR', '20 HPLOT 2.9,3.9']);
  assert.strictEqual(video.pixel(2, 3), 3);
});

test('out-of-range HPLOT and HCOLOR are ?ILLEGAL QUANTITY', () => {
  for (const stmt of ['HPLOT 280,0', 'HPLOT 0,192', 'HPLOT -1,0', 'HPLOT 0,0 TO 0,200', 'HCOLOR=8', 'HCOLOR=-1']) {
    assert.strictEqual(runVideo(['10 ' + stmt]).out, '?ILLEGAL QUANTITY ERROR IN 10\n', stmt);
  }
});

test('HPLOT draws segments up to the bad one', () => {
  const { video } = runVideo(['10 HGR', '20 HPLOT 0,0 TO 5,0 TO 5,999']);
  assert.strictEqual(video.pixel(5, 0), 3);
});

test('bad HPLOT and HCOLOR forms are syntax errors', () => {
  for (const line of ['HPLOT', 'HPLOT 1', 'HPLOT 1,2 TO', 'HPLOT TO 1', 'HCOLOR 3', 'HCOLOR=', 'HPLOT A$,1']) {
    assert.match(directVideo([line]).out, /\?(SYNTAX|TYPE MISMATCH) ERROR/, line);
  }
});

test('graphics statements work in direct mode', () => {
  const { out, video } = directVideo(['HGR', 'HCOLOR=2', 'HPLOT 7,7']);
  assert.strictEqual(out, 'HGR\nHCOLOR=2\nHPLOT 7,7\n');
  assert.strictEqual(video.pixel(7, 7), 2);
});

test('without a video the statements still check their arguments but draw nothing', () => {
  assert.strictEqual(run(['10 HGR: HCOLOR=3: HPLOT 0,0 TO 279,191: SHOW HGR,TEXT: TEXT', '20 PRINT "OK"']), 'OK\n');
  assert.strictEqual(run(['10 HPLOT 0,999']), '?ILLEGAL QUANTITY ERROR IN 10\n');
});

test('version changes whenever the picture or the layers change', () => {
  const v = new Video();
  const v0 = v.version;
  v.plot(1, 1);
  const v1 = v.version;
  v.show(['HGR']);
  assert.ok(v1 > v0 && v.version > v1);
});

test('a wireframe corridor: HGR walls under a TEXT status line', () => {
  const { out, video } = runVideo([
    '10 HGR: SHOW HGR,TEXT: HOME',
    '20 HPLOT 0,0 TO 70,48 TO 70,143 TO 0,191',
    '30 HPLOT 279,0 TO 209,48 TO 209,143 TO 279,191',
    '40 PRINT "HP 10  FLOOR 1"'
  ]);
  assert.strictEqual(out, '<HOME>HP 10  FLOOR 1\n');
  assert.strictEqual(video.pixel(70, 100), 3);
  assert.strictEqual(video.pixel(209, 100), 3);
  assert.deepStrictEqual(video.layers, { HGR: true, GR: false, TEXT: true });
});

test('TEXT, HGR, HCOLOR, HPLOT and SHOW are keywords', () => {
  assert.match(run(['10 TEXT=1']), /\?SYNTAX ERROR IN 10/);
  assert.match(run(['10 SHOW=1']), /\?SYNTAX ERROR IN 10/);
});

// ---- TEXT が隠れているときの見え方 ----

test('errors, BREAK and INPUT bring back TEXT over SHOW HGR; the picture stays', () => {
  const err = runVideo(['10 SHOW HGR', '20 HPLOT 0,999']).video;
  assert.deepStrictEqual(err.layers, { HGR: true, GR: false, TEXT: true });

  const video = new Video();
  const { machine } = session(['10 SHOW HGR', '20 INPUT A', 'RUN'], { video });
  assert.strictEqual(machine.state, 'input');
  assert.deepStrictEqual(video.layers, { HGR: true, GR: false, TEXT: true });

  const v2 = new Video();
  const s2 = session(['10 SHOW HGR', '20 GOTO 20', 'RUN'], { video: v2, maxSteps: 1000 });
  assert.strictEqual(v2.layers.TEXT, false);
  s2.machine.interrupt();
  assert.strictEqual(v2.layers.TEXT, true);
});

test('normal end, direct SHOW HGR and GET keep the picture alone', () => {
  assert.strictEqual(directVideo(['SHOW HGR']).video.layers.TEXT, false);
  assert.strictEqual(runVideo(['10 SHOW HGR', '20 END']).video.layers.TEXT, false);
  const video = new Video();
  const { machine } = session(['10 SHOW HGR', '20 GET K$', 'RUN'], { video });
  assert.strictEqual(machine.state, 'key');
  assert.strictEqual(video.layers.TEXT, false);
});

test('revealing TEXT ends mixed mode bookkeeping but keeps HGR', () => {
  const v = new Video();
  v.show(['HGR']);
  v.revealText();
  assert.deepStrictEqual(v.layers, { HGR: true, GR: false, TEXT: true });
  assert.strictEqual(v.mixed, false);
});
