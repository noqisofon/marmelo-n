// Marmelo BASIC のエラー。表示は Applesoft 風の "?SYNTAX ERROR"。
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.Marmelo = root.Marmelo || {};
    root.Marmelo.BasicError = factory();
  }
})(this, function () {
  'use strict';

  // kind は "SYNTAX" や "UNDEF'D STATEMENT" のような、"?" と " ERROR" を除いた部分。
  // message を渡すとその文をそのまま出す（DOS のエラーは "FILE NOT FOUND" のように ? も ERROR も付かない）。
  function BasicError(kind, message) {
    this.kind = kind;
    this.message = message !== undefined ? message : '?' + kind + ' ERROR';
  }
  BasicError.prototype = Object.create(Error.prototype);
  BasicError.prototype.constructor = BasicError;
  BasicError.prototype.name = 'BasicError';

  return BasicError;
});
