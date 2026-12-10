// 電源を入れたときに出す起動メッセージ。画面幅に合わせて中央に寄せる。
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.Marmelo = root.Marmelo || {};
    root.Marmelo.Boot = factory();
  }
})(this, function () {
  'use strict';

  var BANNER = [
    'MARMELO /\\/',
    '(C) 1979 MARMELO COMPUTER'
  ];

  function center(text, cols) {
    var pad = Math.max(0, Math.floor((cols - text.length) / 2));
    return new Array(pad + 1).join(' ') + text;
  }

  // 起動メッセージ全体。最後に空行を 1 つ置いてからプロンプトが出る。
  function message(cols) {
    return BANNER.map(function (line) { return center(line, cols); }).join('\n') + '\n\n';
  }

  return { BANNER: BANNER, center: center, message: message };
});
