// 字句解析: 1 行のソースをトークン列にする。
// 識別子は英数字の最長一致で、まるごとキーワードと一致したときだけキーワードになる。
// （本物の Applesoft のように SCORE を SC OR E と読んだりはしない。）
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(require('./errors.js'));
  } else {
    root.Marmelo = root.Marmelo || {};
    root.Marmelo.Lexer = factory(root.Marmelo.BasicError);
  }
})(this, function (BasicError) {
  'use strict';

  var KEYWORDS = [
    'PRINT', 'LET', 'IF', 'THEN', 'GOTO', 'FOR', 'TO', 'STEP', 'NEXT',
    'INPUT', 'END', 'REM', 'LIST', 'RUN', 'NEW', 'AND', 'OR', 'NOT',
    'GOSUB', 'RETURN', 'DIM', 'ON', 'ELSE', 'WHILE', 'WEND',
    'ELSEIF', 'SUB', 'CALL', 'LOCAL', 'EXIT',
    'DATA', 'READ', 'RESTORE', 'HOME', 'GET', 'CATALOG', 'LOAD',
    'TEXT', 'HGR', 'HCOLOR', 'HPLOT', 'SHOW'
  ];
  var KEYWORD_SET = {};
  KEYWORDS.forEach(function (k) { KEYWORD_SET[k] = true; });

  var TWO_CHAR_OPS = { '<=': true, '>=': true, '<>': true, '=<': '<=', '=>': '>=', '><': '<>' };
  var ONE_CHAR_OPS = '+-*/^=<>(),;:';

  function isDigit(c) { return c >= '0' && c <= '9'; }
  function isAlpha(c) { return (c >= 'A' && c <= 'Z') || (c >= 'a' && c <= 'z'); }

  // トークン: { type: 'num'|'str'|'id'|'kw'|'op'|'rem'|'data'|'eol', value }
  // DATA の後ろは、クォートの外の ':' か行末までをそのまま 'data' トークンにする（Applesoft と同じく生の文字列）。
  function tokenize(src) {
    var tokens = [];
    var i = 0;
    var n = src.length;

    while (i < n) {
      var c = src.charAt(i);

      if (c === ' ' || c === '\t') {
        i++;
        continue;
      }

      if (c === '"') {
        var end = src.indexOf('"', i + 1);
        if (end === -1) end = n; // 閉じクォートは省略可（行末まで）。
        tokens.push({ type: 'str', value: src.slice(i + 1, end) });
        i = end + 1;
        continue;
      }

      if (isDigit(c) || (c === '.' && isDigit(src.charAt(i + 1)))) {
        var start = i;
        while (i < n && isDigit(src.charAt(i))) i++;
        if (src.charAt(i) === '.') {
          i++;
          while (i < n && isDigit(src.charAt(i))) i++;
        }
        var e = src.charAt(i).toUpperCase();
        if (e === 'E') {
          var j = i + 1;
          if (src.charAt(j) === '+' || src.charAt(j) === '-') j++;
          if (isDigit(src.charAt(j))) {
            i = j;
            while (i < n && isDigit(src.charAt(i))) i++;
          }
        }
        tokens.push({ type: 'num', value: parseFloat(src.slice(start, i)) });
        continue;
      }

      if (isAlpha(c)) {
        var s = i;
        while (i < n && (isAlpha(src.charAt(i)) || isDigit(src.charAt(i)))) i++;
        if (src.charAt(i) === '$') i++;
        var word = src.slice(s, i).toUpperCase();
        if (word === 'REM') {
          tokens.push({ type: 'kw', value: 'REM' });
          tokens.push({ type: 'rem', value: src.slice(i) });
          i = n;
        } else if (word === 'DATA') {
          var d = i;
          var quoted = false;
          while (d < n && (quoted || src.charAt(d) !== ':')) {
            if (src.charAt(d) === '"') quoted = !quoted;
            d++;
          }
          tokens.push({ type: 'kw', value: 'DATA' });
          tokens.push({ type: 'data', value: src.slice(i, d) });
          i = d;
        } else if (KEYWORD_SET[word]) {
          tokens.push({ type: 'kw', value: word });
        } else {
          tokens.push({ type: 'id', value: word });
        }
        continue;
      }

      var two = src.substr(i, 2);
      if (TWO_CHAR_OPS[two]) {
        var op = TWO_CHAR_OPS[two] === true ? two : TWO_CHAR_OPS[two];
        tokens.push({ type: 'op', value: op });
        i += 2;
        continue;
      }
      if (ONE_CHAR_OPS.indexOf(c) !== -1) {
        tokens.push({ type: 'op', value: c });
        i++;
        continue;
      }

      throw new BasicError('SYNTAX');
    }

    tokens.push({ type: 'eol', value: null });
    return tokens;
  }

  return { tokenize: tokenize, KEYWORDS: KEYWORDS };
});
