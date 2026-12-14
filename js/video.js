// 画面の中身（ビデオの状態）。描画はしない。
//
// /\/ の画面は 3 枚のレイヤーでできていて、奥から HGR → GR → TEXT の順に重なる。
// 本物の Apple II は TEXT / GR / HGR のどれか 1 つ（と下 4 行のテキスト）しか出せないが、
// /\/ は SHOW でいくつでも重ねて出せる。GR の色 0 と TEXT の背景は透明。
//
// ここは「何を出すか」だけを持ち、画面への描き方は main.js（ブラウザ）が決める。
// 色にじみのシェーダーを足すときも、この状態を読んで描き方だけ差し替えればいい。
//
// 状態:
//   layers  { HGR, GR, TEXT }  それぞれ出すかどうか
//   mixed   true なら混合モード（HGR の上 20 行ぶん + 下 4 行のテキスト。Applesoft の HGR と同じ）
//   hgr     280×192 の点の色番号（0〜7）。hgr[y * 280 + x]
//   version 何か変わるたびに 1 増える（描く側はこれを見て描き直す）
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.Marmelo = root.Marmelo || {};
    root.Marmelo.Video = factory();
  }
})(this, function () {
  'use strict';

  var HGR_WIDTH = 280;
  var HGR_HEIGHT = 192;
  // 重なり順（奥から）。SHOW に書ける名前でもある。GR はまだ描けないが場所だけ取ってある。
  var LAYERS = ['HGR', 'GR', 'TEXT'];
  // 混合モードで下に出るテキストの行数
  var MIXED_ROWS = 4;

  // HCOLOR の色。Apple II の 8 色（4 は 0 と、7 は 3 と同じに見える）。
  // 本物は点の位置（偶数列・奇数列）で色が変わるが、/\/ は指定した色がそのまま出る。
  var HGR_PALETTE = [
    '#000000', // 0 黒
    '#14f53c', // 1 緑
    '#ff44fd', // 2 紫
    '#ffffff', // 3 白
    '#000000', // 4 黒 2
    '#ff6a3c', // 5 オレンジ
    '#14cffd', // 6 青
    '#ffffff'  // 7 白 2
  ];

  function Video() {
    this.hgr = new Uint8Array(HGR_WIDTH * HGR_HEIGHT);
    this.layers = { HGR: false, GR: false, TEXT: true };
    this.mixed = false;
    this.color = 3;
    this.penColor = 3; // 最後に打った点の色。HPLOT TO の線はこの色で引く（Applesoft と同じ）
    this.penX = 0;
    this.penY = 0;
    this.version = 0;
  }

  Video.prototype.changed = function () {
    this.version++;
  };

  // TEXT: テキストだけの画面に戻す。グラフィックは消さない。
  Video.prototype.textMode = function () {
    this.layers = { HGR: false, GR: false, TEXT: true };
    this.mixed = false;
    this.changed();
  };

  // HGR: 高解像度画面を黒で消し、混合モードで出す。
  Video.prototype.hgrMode = function () {
    this.hgr.fill(0);
    this.layers = { HGR: true, GR: false, TEXT: true };
    this.mixed = true;
    this.changed();
  };

  // SHOW: names に書いたレイヤーだけを全画面で重ねて出す。書いた順は関係なく、重なり順はいつも LAYERS の順。
  Video.prototype.show = function (names) {
    var layers = {};
    for (var i = 0; i < LAYERS.length; i++) layers[LAYERS[i]] = names.indexOf(LAYERS[i]) !== -1;
    this.layers = layers;
    this.mixed = false;
    this.changed();
  };

  // TEXT が隠れていたら、ほかのレイヤーはそのままで TEXT を重ねる。
  Video.prototype.revealText = function () {
    if (this.layers.TEXT) return;
    this.layers.TEXT = true;
    this.mixed = false;
    this.changed();
  };

  Video.prototype.setColor = function (c) {
    this.color = c;
  };

  // HPLOT x,y: 点を打ち、そこをペンの位置にする。
  Video.prototype.plot = function (x, y) {
    this.penColor = this.color;
    this.hgr[y * HGR_WIDTH + x] = this.color;
    this.penX = x;
    this.penY = y;
    this.changed();
  };

  // HPLOT TO x,y: ペンの位置から線を引く（両端を含む）。
  // 色は今の HCOLOR ではなく、最後に打った点の色（Applesoft のリファレンスマニュアルのとおり）。
  Video.prototype.lineTo = function (x, y) {
    var x0 = this.penX;
    var y0 = this.penY;
    var dx = Math.abs(x - x0);
    var dy = -Math.abs(y - y0);
    var sx = x0 < x ? 1 : -1;
    var sy = y0 < y ? 1 : -1;
    var err = dx + dy;
    for (;;) {
      this.hgr[y0 * HGR_WIDTH + x0] = this.penColor;
      if (x0 === x && y0 === y) break;
      var e2 = 2 * err;
      if (e2 >= dy) { err += dy; x0 += sx; }
      if (e2 <= dx) { err += dx; y0 += sy; }
    }
    this.penX = x;
    this.penY = y;
    this.changed();
  };

  Video.prototype.pixel = function (x, y) {
    return this.hgr[y * HGR_WIDTH + x];
  };

  Video.HGR_WIDTH = HGR_WIDTH;
  Video.HGR_HEIGHT = HGR_HEIGHT;
  Video.LAYERS = LAYERS;
  Video.MIXED_ROWS = MIXED_ROWS;
  Video.HGR_PALETTE = HGR_PALETTE;

  return Video;
});
