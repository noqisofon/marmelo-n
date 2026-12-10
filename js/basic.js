// Marmelo BASIC: いまは PRINT "..." だけを理解する、ごく小さなインタプリタ。
// execute(line) は画面に出す行の配列を返す。
(function (root) {
  'use strict';

  function execute(line) {
    var src = String(line).trim();
    if (src === '') {
      return [];
    }

    var m = /^PRINT(.*)$/i.exec(src);
    if (m) {
      return [printArgument(m[1].trim())];
    }

    return ['?SYNTAX ERROR'];
  }

  function printArgument(arg) {
    if (arg === '') {
      return '';
    }
    if (arg.charAt(0) !== '"') {
      return '?SYNTAX ERROR';
    }
    // 閉じクォートは省略可（Applesoft 風）。
    var end = arg.indexOf('"', 1);
    if (end === -1) {
      return arg.slice(1);
    }
    if (arg.slice(end + 1).trim() !== '') {
      return '?SYNTAX ERROR';
    }
    return arg.slice(1, end);
  }

  var api = { execute: execute };
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  } else {
    root.Marmelo = root.Marmelo || {};
    root.Marmelo.Basic = api;
  }
})(this);
