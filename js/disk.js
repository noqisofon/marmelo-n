// Marmelo のディスク。収録ソフトは disk/ の下のファイルが Disk.add で登録する。
// 本物のディスクイメージではなく、名前 -> プログラムの行の配列 を持つだけの入れ物。
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.Marmelo = root.Marmelo || {};
    root.Marmelo.Disk = factory();
  }
})(this, function () {
  'use strict';

  var files = {};
  var order = [];

  // source は行の配列か、改行で区切った文字列。
  function add(name, source) {
    name = name.toUpperCase();
    var lines = Array.isArray(source) ? source.slice() : String(source).split('\n');
    if (!Object.prototype.hasOwnProperty.call(files, name)) order.push(name);
    files[name] = lines;
  }

  function read(name) {
    name = String(name).toUpperCase();
    return Object.prototype.hasOwnProperty.call(files, name) ? files[name].slice() : null;
  }

  function catalog() {
    return order.slice();
  }

  return { add: add, read: read, catalog: catalog };
});
