// 構文解析: トークン列を文（statement）の配列にする。
// 1 行は ':' で区切られた文の並び。IF は「条件が偽なら行の残りを飛ばす」文として表し、
// IF X THEN 100 は [IF X] [GOTO 100] の 2 文になる。
// ELSE は「行の残りを飛ばす」文で、対応する IF は偽のとき ELSE の次の文へ飛ぶ（elseAt）。
// IF X THEN A ELSE B は [IF X elseAt=3] [A] [ELSE] [B]。ELSE はいちばん近い、まだ ELSE のない IF と組になる。
//
// THEN で行が終わる IF はブロック IF（block: true）で、ELSEIF / ELSE / END IF までが 1 つの組になる。
// 行の頭に書いた ELSE はブロック IF の ELSE（block: true）。
// ブロックの文（ブロック IF・ELSE・ELSEIF・END IF・SUB・END SUB）は 1 行 IF の後ろには書けない
// （1 行 IF は行末まで効くので、ブロックの組み立てが条件しだいで変わってしまう）。
//
// 文の形:
//   { type: 'PRINT', items: [{ expr } | { sep: ';' | ',' }] }
//   { type: 'LET', name, subs, expr }           subs は配列要素なら添字の式の配列、普通の変数なら null
//   { type: 'IF', cond, elseAt, block }         elseAt は ELSE の次の文の位置、ELSE がなければ null
//   { type: 'ELSE', block, empty }              empty は ELSE の後ろに文がないとき true
//   { type: 'ELSEIF', cond } { type: 'ENDIF' }
//   { type: 'SUB', name, params } { type: 'ENDSUB' } { type: 'EXITSUB' }
//   { type: 'CALL', name, args } { type: 'LOCAL', names }
//   { type: 'WHILE', cond } { type: 'WEND' }
//   { type: 'GOTO', line } { type: 'GOSUB', line } { type: 'RETURN' }
//   { type: 'ON', expr, kind, lines }           kind は 'GOTO' か 'GOSUB'、lines は行番号の配列
//   { type: 'DIM', arrays: [{ name, dims }] }    dims は大きさの式の配列
//   { type: 'FOR', name, from, to, step }       step は省略時 null
//   { type: 'NEXT', names }                      names は空配列のこともある
//   { type: 'INPUT', prompt, targets }           prompt は省略時 null、targets は [{ name, subs }]
//   { type: 'END' } { type: 'REM' } { type: 'NEW' }
//   { type: 'LIST', from, to }                   from/to は省略時 null
//   { type: 'RUN', line, file }                  line は省略時 null。RUN 名前 なら file にディスクの名前
//   { type: 'DATA', items: [{ text, quoted }] } { type: 'READ', targets } { type: 'RESTORE' }
//   { type: 'HOME' } { type: 'GET', target }     target は { name, subs }
//   { type: 'CATALOG' } { type: 'LOAD', file }
//   { type: 'TEXT' } { type: 'HGR' } { type: 'HCOLOR', expr }
//   { type: 'HPLOT', from, to }                  from は { x, y } か null（HPLOT TO …）、to は [{ x, y }]
//   { type: 'SHOW', layers }                     layers はレイヤーの名前の配列（'HGR' 'TEXT'）
//
// 式の形:
//   { k: 'num', v } { k: 'str', v } { k: 'var', name }
//   { k: 'un', op, e } { k: 'bin', op, l, r } { k: 'call', name, args }
//   'call' は関数呼び出しか配列要素。どちらかは実行時に関数表を見て決める（A(1) も INT(1) も同じ形）。
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(require('./errors.js'), require('./lexer.js'));
  } else {
    root.Marmelo = root.Marmelo || {};
    root.Marmelo.Parser = factory(root.Marmelo.BasicError, root.Marmelo.Lexer);
  }
})(this, function (BasicError, Lexer) {
  'use strict';

  var MAX_LINE = 63999;

  function Parser(tokens) {
    this.tokens = tokens;
    this.pos = 0;
  }

  Parser.prototype.peek = function () { return this.tokens[this.pos]; };
  Parser.prototype.next = function () { return this.tokens[this.pos++]; };

  Parser.prototype.is = function (type, value) {
    var t = this.peek();
    return t.type === type && (value === undefined || t.value === value);
  };

  Parser.prototype.accept = function (type, value) {
    if (this.is(type, value)) return this.next();
    return null;
  };

  Parser.prototype.expect = function (type, value) {
    var t = this.accept(type, value);
    if (!t) throw new BasicError('SYNTAX');
    return t;
  };

  // ELSE の前は ':' がなくても文が終わる（IF X THEN PRINT 1 ELSE PRINT 2）。
  Parser.prototype.atStatementEnd = function () {
    return this.is('eol') || this.is('op', ':') || this.is('kw', 'ELSE');
  };

  // ---- 文 ----

  Parser.prototype.parseLine = function () {
    var stmts = [];
    for (;;) {
      if (this.accept('op', ':')) continue; // 空文は許す
      if (this.is('eol')) break;
      this.parseStatement(stmts);
      if (this.is('eol')) break;
      // IF ... THEN と ELSE / ELSEIF ... THEN の直後、ELSE の手前は ':' なしで文が続く。それ以外は ':' 必須。
      var last = stmts[stmts.length - 1].type;
      if (last !== 'IF' && last !== 'ELSE' && last !== 'ELSEIF' && !this.is('kw', 'ELSE')) this.expect('op', ':');
    }
    matchElses(stmts);
    return stmts;
  };

  // DATA の生の文字列を項目に分ける。',' で区切り、クォートで囲んだ項目は ',' や ':' を含められる。
  // クォートなしの項目は前後の空白を取る。
  function splitData(raw) {
    var items = [];
    var i = 0;
    for (;;) {
      while (raw.charAt(i) === ' ') i++;
      var item;
      if (raw.charAt(i) === '"') {
        var end = raw.indexOf('"', i + 1);
        if (end === -1) end = raw.length;
        item = { text: raw.slice(i + 1, end), quoted: true };
        i = end + 1;
        // 閉じクォートの後ろは次の ',' まで読み捨てる
        while (i < raw.length && raw.charAt(i) !== ',') i++;
      } else {
        var comma = raw.indexOf(',', i);
        if (comma === -1) comma = raw.length;
        item = { text: raw.slice(i, comma).trim(), quoted: false };
        i = comma;
      }
      items.push(item);
      if (i >= raw.length) break;
      i++; // ','
    }
    return items;
  }

  var BLOCK_TYPES = { ELSEIF: true, ENDIF: true, SUB: true, ENDSUB: true };

  // ELSE をいちばん近い、まだ ELSE のない 1 行 IF と組にする。
  // 行の頭の ELSE はブロック IF の ELSE。それ以外で組になる 1 行 IF がなければ ?SYNTAX ERROR。
  // 1 行 IF の後ろにブロックの文があっても ?SYNTAX ERROR。
  function matchElses(stmts) {
    var open = [];
    var afterIf = false;
    for (var i = 0; i < stmts.length; i++) {
      var s = stmts[i];
      if (s.type === 'IF') {
        if (s.block) {
          if (afterIf) throw new BasicError('SYNTAX');
        } else {
          open.push(s);
          afterIf = true;
        }
      } else if (s.type === 'ELSE') {
        if (open.length) {
          if (s.empty) throw new BasicError('SYNTAX');
          open.pop().elseAt = i + 1;
        } else if (afterIf || i !== 0) {
          throw new BasicError('SYNTAX');
        } else {
          s.block = true;
        }
      } else if (BLOCK_TYPES[s.type] && afterIf) {
        throw new BasicError('SYNTAX');
      }
    }
  }

  // 文を 1 つ（IF THEN n のときは 2 つ）stmts に積む。
  Parser.prototype.parseStatement = function (stmts) {
    var t = this.peek();

    if (t.type === 'id') {
      stmts.push(this.parseAssignment());
      return;
    }
    if (t.type !== 'kw') throw new BasicError('SYNTAX');
    this.next();

    switch (t.value) {
      case 'LET':
        stmts.push(this.parseAssignment());
        return;
      case 'PRINT':
        stmts.push(this.parsePrint());
        return;
      case 'IF':
        this.parseIf(stmts);
        return;
      case 'GOTO':
      case 'GOSUB':
        stmts.push({ type: t.value, line: this.parseLineNumber() });
        return;
      case 'ON':
        stmts.push(this.parseOn());
        return;
      case 'RETURN':
        stmts.push({ type: 'RETURN' });
        return;
      case 'ELSE':
        // ELSE 200 は ELSE GOTO 200
        // 1 行 IF の ELSE かブロック IF の ELSE かは、行を読み終えてから matchElses が決める。
        stmts.push({ type: 'ELSE', block: false, empty: this.atStatementEnd() });
        if (this.is('num')) stmts.push({ type: 'GOTO', line: this.parseLineNumber() });
        return;
      case 'ELSEIF':
        stmts.push({ type: 'ELSEIF', cond: this.parseExpr() });
        this.expect('kw', 'THEN');
        if (this.is('num')) stmts.push({ type: 'GOTO', line: this.parseLineNumber() });
        else if (this.is('op', ':')) throw new BasicError('SYNTAX');
        return;
      case 'SUB':
        stmts.push(this.parseSub());
        return;
      case 'CALL':
        stmts.push(this.parseCall());
        return;
      case 'LOCAL':
        stmts.push(this.parseLocal());
        return;
      case 'EXIT':
        this.expect('kw', 'SUB');
        stmts.push({ type: 'EXITSUB' });
        return;
      case 'WHILE':
        stmts.push({ type: 'WHILE', cond: this.parseExpr() });
        return;
      case 'WEND':
        stmts.push({ type: 'WEND' });
        return;
      case 'DIM':
        stmts.push(this.parseDim());
        return;
      case 'FOR':
        stmts.push(this.parseFor());
        return;
      case 'NEXT':
        stmts.push(this.parseNext());
        return;
      case 'INPUT':
        stmts.push(this.parseInput());
        return;
      case 'END':
        // END / END IF / END SUB
        if (this.accept('kw', 'IF')) stmts.push({ type: 'ENDIF' });
        else if (this.accept('kw', 'SUB')) stmts.push({ type: 'ENDSUB' });
        else stmts.push({ type: 'END' });
        return;
      case 'NEW':
        stmts.push({ type: t.value });
        return;
      case 'REM':
        this.accept('rem');
        stmts.push({ type: 'REM' });
        return;
      case 'LIST':
        stmts.push(this.parseList());
        return;
      case 'RUN':
        if (this.is('id') || this.is('str')) {
          stmts.push({ type: 'RUN', line: null, file: this.parseFileName() });
        } else {
          stmts.push({ type: 'RUN', line: this.is('num') ? this.parseLineNumber() : null, file: null });
        }
        return;
      case 'LOAD':
        stmts.push({ type: 'LOAD', file: this.parseFileName() });
        return;
      case 'CATALOG':
      case 'HOME':
      case 'RESTORE':
        stmts.push({ type: t.value });
        return;
      case 'DATA':
        stmts.push({ type: 'DATA', items: splitData(this.expect('data').value) });
        return;
      case 'READ':
        var targets = [this.parseTarget()];
        while (this.accept('op', ',')) targets.push(this.parseTarget());
        stmts.push({ type: 'READ', targets: targets });
        return;
      case 'GET':
        stmts.push({ type: 'GET', target: this.parseTarget() });
        return;
      case 'TEXT':
      case 'HGR':
        stmts.push({ type: t.value });
        return;
      case 'HCOLOR':
        this.expect('op', '=');
        stmts.push({ type: 'HCOLOR', expr: this.parseExpr() });
        return;
      case 'HPLOT':
        stmts.push(this.parseHplot());
        return;
      case 'SHOW':
        stmts.push(this.parseShow());
        return;
    }
    throw new BasicError('SYNTAX');
  };

  // ディスクのファイル名: CLAY1 か "CLAY1"。大文字で返す。
  // RUN A$ のような文字列変数の名前は ?SYNTAX ERROR（変数の中身をファイル名にはしない）。
  Parser.prototype.parseFileName = function () {
    var quoted = this.is('str');
    var t = quoted ? this.next() : this.expect('id');
    var name = t.value.trim().toUpperCase();
    if (name === '' || (!quoted && name.charAt(name.length - 1) === '$')) throw new BasicError('SYNTAX');
    return name;
  };

  Parser.prototype.parseLineNumber = function () {
    var t = this.expect('num');
    if (t.value !== Math.floor(t.value) || t.value < 0 || t.value > MAX_LINE) {
      throw new BasicError('SYNTAX');
    }
    return t.value;
  };

  // 代入先: A / A$ / A(I) / A$(I,J)
  Parser.prototype.parseTarget = function () {
    var name = this.expect('id').value;
    var subs = this.accept('op', '(') ? this.parseExprList() : null;
    return { name: name, subs: subs };
  };

  // '(' の後ろの「式, 式, …)」を読む。
  Parser.prototype.parseExprList = function () {
    var list = [this.parseExpr()];
    while (this.accept('op', ',')) list.push(this.parseExpr());
    this.expect('op', ')');
    return list;
  };

  Parser.prototype.parseAssignment = function () {
    var target = this.parseTarget();
    this.expect('op', '=');
    return { type: 'LET', name: target.name, subs: target.subs, expr: this.parseExpr() };
  };

  // DIM A(10), B$(3,4)
  Parser.prototype.parseDim = function () {
    var arrays = [];
    do {
      var name = this.expect('id').value;
      this.expect('op', '(');
      arrays.push({ name: name, dims: this.parseExprList() });
    } while (this.accept('op', ','));
    return { type: 'DIM', arrays: arrays };
  };

  Parser.prototype.parsePrint = function () {
    var items = [];
    while (!this.atStatementEnd()) {
      if (this.is('op', ';') || this.is('op', ',')) {
        items.push({ sep: this.next().value });
      } else {
        // PRINT "A" X のように区切りなしで並べても ';' 扱い。
        items.push({ expr: this.parseExpr() });
      }
    }
    return { type: 'PRINT', items: items };
  };

  Parser.prototype.parseIf = function (stmts) {
    var cond = this.parseExpr();
    var s = { type: 'IF', cond: cond, elseAt: null, block: false };
    stmts.push(s);
    if (this.accept('kw', 'GOTO')) {
      stmts.push({ type: 'GOTO', line: this.parseLineNumber() });
      return;
    }
    this.expect('kw', 'THEN');
    if (this.is('num')) {
      stmts.push({ type: 'GOTO', line: this.parseLineNumber() });
      return;
    }
    // THEN で行が終わればブロック IF。
    if (this.is('eol')) {
      s.block = true;
      return;
    }
    // THEN の後の文は parseLine のループが続けて読む。
    if (this.atStatementEnd()) throw new BasicError('SYNTAX');
  };

  // SUB 名前 / SUB 名前(A, B$)。名前に $ は付けない。引数は普通の変数で、同じ名前を 2 度書けない。
  Parser.prototype.parseSub = function () {
    var name = this.parseSubName();
    var params = [];
    if (this.accept('op', '(') && !this.accept('op', ')')) {
      do {
        var p = this.expect('id').value;
        if (params.indexOf(p) !== -1) throw new BasicError('SYNTAX');
        params.push(p);
      } while (this.accept('op', ','));
      this.expect('op', ')');
    }
    return { type: 'SUB', name: name, params: params };
  };

  // CALL 名前 / CALL 名前(式, 式)
  // Applesoft の CALL 番地（機械語の呼び出し）は今のところない。CALL の後ろが名前でなければ ?SYNTAX ERROR。
  Parser.prototype.parseCall = function () {
    var name = this.parseSubName();
    var args = [];
    if (this.accept('op', '(') && !this.accept('op', ')')) args = this.parseExprList();
    return { type: 'CALL', name: name, args: args };
  };

  Parser.prototype.parseSubName = function () {
    var name = this.expect('id').value;
    if (name.charAt(name.length - 1) === '$') throw new BasicError('SYNTAX');
    return name;
  };

  // LOCAL A, B$
  Parser.prototype.parseLocal = function () {
    var names = [this.expect('id').value];
    while (this.accept('op', ',')) names.push(this.expect('id').value);
    return { type: 'LOCAL', names: names };
  };

  // ON X GOTO 100,200,300 / ON X GOSUB …
  // 本物の Applesoft は選ばれた番号より後ろを読まないが、ここでは行ごと先に構文を調べる。
  Parser.prototype.parseOn = function () {
    var expr = this.parseExpr();
    var kind;
    if (this.accept('kw', 'GOTO')) kind = 'GOTO';
    else if (this.accept('kw', 'GOSUB')) kind = 'GOSUB';
    else throw new BasicError('SYNTAX');
    var lines = [this.parseLineNumber()];
    while (this.accept('op', ',')) lines.push(this.parseLineNumber());
    return { type: 'ON', expr: expr, kind: kind, lines: lines };
  };

  Parser.prototype.parseFor = function () {
    var name = this.expect('id').value;
    if (name.charAt(name.length - 1) === '$') throw new BasicError('SYNTAX');
    this.expect('op', '=');
    var from = this.parseExpr();
    this.expect('kw', 'TO');
    var to = this.parseExpr();
    var step = this.accept('kw', 'STEP') ? this.parseExpr() : null;
    return { type: 'FOR', name: name, from: from, to: to, step: step };
  };

  Parser.prototype.parseNext = function () {
    var names = [];
    if (this.is('id')) {
      names.push(this.next().value);
      while (this.accept('op', ',')) names.push(this.expect('id').value);
    }
    return { type: 'NEXT', names: names };
  };

  Parser.prototype.parseInput = function () {
    var prompt = null;
    if (this.is('str')) {
      prompt = this.next().value;
      this.expect('op', ';');
    }
    var targets = [this.parseTarget()];
    while (this.accept('op', ',')) targets.push(this.parseTarget());
    return { type: 'INPUT', prompt: prompt, targets: targets };
  };

  // HPLOT x,y / HPLOT x,y TO x,y TO … / HPLOT TO x,y TO …
  Parser.prototype.parseHplot = function () {
    var from = null;
    if (!this.is('kw', 'TO')) from = this.parsePoint();
    var to = [];
    while (this.accept('kw', 'TO')) to.push(this.parsePoint());
    if (!from && to.length === 0) throw new BasicError('SYNTAX');
    return { type: 'HPLOT', from: from, to: to };
  };

  Parser.prototype.parsePoint = function () {
    var x = this.parseExpr();
    this.expect('op', ',');
    return { x: x, y: this.parseExpr() };
  };

  // SHOW HGR,TEXT: 重ねて出すレイヤーを並べる。GR は描けるようになったらここに足す。
  var SHOW_LAYERS = { HGR: true, TEXT: true };

  Parser.prototype.parseShow = function () {
    var layers = [];
    do {
      var t = this.next();
      if (t.type !== 'kw' || !SHOW_LAYERS[t.value]) throw new BasicError('SYNTAX');
      layers.push(t.value);
    } while (this.accept('op', ','));
    return { type: 'SHOW', layers: layers };
  };

  // LIST / LIST 10 / LIST 10-50 / LIST 10- / LIST -50（',' も可）
  Parser.prototype.parseList = function () {
    var from = null;
    var to = null;
    if (this.is('num')) {
      from = this.parseLineNumber();
      to = from;
    }
    if (this.accept('op', '-') || this.accept('op', ',')) {
      to = this.is('num') ? this.parseLineNumber() : null;
    }
    return { type: 'LIST', from: from, to: to };
  };

  // ---- 式（優先順位の低い順）----
  // OR < AND < NOT < 比較 < + - < * / < 単項 - < ^

  Parser.prototype.parseExpr = function () {
    return this.parseOr();
  };

  Parser.prototype.parseOr = function () {
    var l = this.parseAnd();
    while (this.accept('kw', 'OR')) l = { k: 'bin', op: 'OR', l: l, r: this.parseAnd() };
    return l;
  };

  Parser.prototype.parseAnd = function () {
    var l = this.parseNot();
    while (this.accept('kw', 'AND')) l = { k: 'bin', op: 'AND', l: l, r: this.parseNot() };
    return l;
  };

  Parser.prototype.parseNot = function () {
    if (this.accept('kw', 'NOT')) return { k: 'un', op: 'NOT', e: this.parseNot() };
    return this.parseCompare();
  };

  var COMPARE_OPS = { '=': true, '<>': true, '<': true, '>': true, '<=': true, '>=': true };

  Parser.prototype.parseCompare = function () {
    var l = this.parseAdd();
    while (this.is('op') && COMPARE_OPS[this.peek().value]) {
      var op = this.next().value;
      l = { k: 'bin', op: op, l: l, r: this.parseAdd() };
    }
    return l;
  };

  Parser.prototype.parseAdd = function () {
    var l = this.parseMul();
    while (this.is('op', '+') || this.is('op', '-')) {
      var op = this.next().value;
      l = { k: 'bin', op: op, l: l, r: this.parseMul() };
    }
    return l;
  };

  Parser.prototype.parseMul = function () {
    var l = this.parseUnary();
    while (this.is('op', '*') || this.is('op', '/')) {
      var op = this.next().value;
      l = { k: 'bin', op: op, l: l, r: this.parseUnary() };
    }
    return l;
  };

  Parser.prototype.parseUnary = function () {
    if (this.accept('op', '-')) return { k: 'un', op: '-', e: this.parseUnary() };
    if (this.accept('op', '+')) return this.parseUnary();
    return this.parsePower();
  };

  Parser.prototype.parsePower = function () {
    var l = this.parsePrimary();
    while (this.accept('op', '^')) l = { k: 'bin', op: '^', l: l, r: this.parseUnaryOperand() };
    return l;
  };

  // 2^-1 のように ^ の右辺には符号を許す。
  Parser.prototype.parseUnaryOperand = function () {
    if (this.accept('op', '-')) return { k: 'un', op: '-', e: this.parseUnaryOperand() };
    if (this.accept('op', '+')) return this.parseUnaryOperand();
    return this.parsePrimary();
  };

  Parser.prototype.parsePrimary = function () {
    var t = this.next();
    if (t.type === 'num') return { k: 'num', v: t.value };
    if (t.type === 'str') return { k: 'str', v: t.value };
    if (t.type === 'id') {
      if (this.accept('op', '(')) return { k: 'call', name: t.value, args: this.parseExprList() };
      return { k: 'var', name: t.value };
    }
    if (t.type === 'op' && t.value === '(') {
      var e = this.parseExpr();
      this.expect('op', ')');
      return e;
    }
    throw new BasicError('SYNTAX');
  };

  function parseLine(src) {
    return new Parser(Lexer.tokenize(src)).parseLine();
  }

  // 構文に誤りのある行に、words のどれかのキーワードが書かれているか
  // （WHILE が偽のときや ブロック IF で飛ばす行の下調べ用）。
  // 字句解析でもつまずく行は、書かれているかもしれないので true。
  function mentions(src, words) {
    var tokens;
    try {
      tokens = Lexer.tokenize(src);
    } catch (e) {
      return true;
    }
    return tokens.some(function (t) { return t.type === 'kw' && words.indexOf(t.value) !== -1; });
  }

  // 行に書かれた DATA の項目を全部返す。READ の下調べ用で、構文に誤りのある行からも拾う
  // （Applesoft も DATA を探すときは行を実行しない）。字句解析でつまずく行は何もないことにする。
  function dataIn(src) {
    var tokens;
    try {
      tokens = Lexer.tokenize(src);
    } catch (e) {
      return [];
    }
    var items = [];
    tokens.forEach(function (t) {
      if (t.type === 'data') items = items.concat(splitData(t.value));
    });
    return items;
  }

  return { parseLine: parseLine, dataIn: dataIn, mentions: mentions, splitData: splitData, MAX_LINE: MAX_LINE };
});
