// Marmelo BASIC の実行機械。
//
// 画面やキーボードは持たず、出力は options.write(text) に渡すだけ。
// 状態は 'ready'（プロンプト待ち）・'running'（実行中）・'input'（INPUT 待ち）・'key'（GET の 1 キー待ち）の 4 つ。
// 'key' のときはホストが押されたキーを 1 文字ずつ key(ch) で渡す。
// options.home() は HOME で画面を消すとき、options.disk はディスク（CATALOG / LOAD / RUN 名前）。
// options.video はグラフィックと画面の重ね方（js/video.js の Video）。なければグラフィックの命令は何も描かない。
// ホストは enter(line) で 1 行渡し、state が 'running' の間 step(n) を呼び続ける。
// こうしておくと、無限ループでもブラウザが固まらず、INPUT で止まることもできる。
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(require('./errors.js'), require('./parser.js'));
  } else {
    root.Marmelo = root.Marmelo || {};
    root.Marmelo.Machine = factory(root.Marmelo.BasicError, root.Marmelo.Parser);
  }
})(this, function (BasicError, Parser) {
  'use strict';

  var COLS = 40;
  var TAB_WIDTH = 16;
  var DIRECT = -1; // pc.line がこれなら直接モードの文を実行中

  // GOSUB の入れ子の上限。本物の Applesoft はスタックが小さく、深く入れ子にすると ?OUT OF MEMORY になる。
  // Marmelo は大きめに余裕をもたせる（本物で動くプログラムはそのまま動く）。
  var MAX_GOSUB_DEPTH = 1000;
  // 配列の要素数の合計の上限。超えると ?OUT OF MEMORY。
  var MAX_ARRAY_ELEMENTS = 1000000;
  // DIM しないで使った配列は、各次元 0〜10 で自動的に確保される（Applesoft と同じ）。
  var AUTO_DIM_SIZE = 11;
  // 文字列の長さの上限。超えると ?STRING TOO LONG（Applesoft と同じ）。
  var MAX_STRING = 255;

  // ---- 数値の表示（Applesoft 風: 0.5 は .5、有効数字 9 桁）----

  function formatNumber(n) {
    if (n === 0) return '0';
    var s;
    // 9 桁に丸めてから範囲を見る（999999999.7 は 1E+09 になる）
    var r = parseFloat(n.toPrecision(9));
    var abs = Math.abs(r);
    if (abs >= 1e-2 && abs < 1e9) {
      s = String(r);
    } else {
      // 1E+10 / 1.5E-05 の形
      var m = /^(-?\d(?:\.\d+)?)e([+-])(\d+)$/.exec(r.toExponential(8).replace(/\.?0+e/, 'e'));
      s = m[1] + 'E' + m[2] + (m[3].length < 2 ? '0' + m[3] : m[3]);
    }
    return s.replace(/^(-?)0\./, '$1.');
  }

  // ---- 乱数（シードを指定できる mulberry32）----

  function makeRandom(seed) {
    var a = seed >>> 0;
    return function () {
      a = (a + 0x6d2b79f5) >>> 0;
      var t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function isStringName(name) {
    return name.charAt(name.length - 1) === '$';
  }

  function Machine(options) {
    options = options || {};
    this.write = options.write || function () {};
    this.bell = options.bell || function () {};
    this.home = options.home || function () {};
    this.disk = options.disk || null;
    this.video = options.video || null;
    this.seedRandom(options.seed !== undefined ? options.seed : Math.floor(Math.random() * 4294967296));
    if (options.random) this.random = options.random;

    this.program = {};   // 行番号 -> ソース文字列
    this.lineNumbers = []; // 昇順
    this.parsed = {};    // 行番号 -> 文の配列（実行時に必要になったら解析する）
    this.wendMatches = {}; // "行の位置:文の位置" -> 組になる WHILE の位置。行を書き換えたら作り直す
    this.blockMatches = {}; // "種類:行の位置:文の位置" -> ブロック IF の飛び先。行を書き換えたら作り直す
    this.subTable = null;  // SUB の一覧。必要になったら作る。行を書き換えたら作り直す
    this.dataItems = null; // DATA の項目の一覧 [{ text, quoted, line }]。必要になったら作る。行を書き換えたら作り直す
    this.state = 'ready';
    this.column = 0;
    this.clearVariables();
    this.pc = null;
    this.direct = [];
    this.inputRequest = null;
  }

  // 行を書き換えたら、WHILE や IF や SUB の組の覚えを捨てる。
  Machine.prototype.forgetStructure = function () {
    this.wendMatches = {};
    this.blockMatches = {};
    this.subTable = null;
    this.dataItems = null;
  };

  Machine.prototype.seedRandom = function (seed) {
    this.random = makeRandom(seed);
    this.lastRandom = this.random();
  };

  Machine.prototype.clearVariables = function () {
    this.vars = {};
    this.arrays = {};       // 配列名 -> { dims: [各次元の要素数], data: [] }
    this.arrayElements = 0; // 確保済みの要素数の合計
    this.forStack = [];
    this.whileStack = [];   // { line, stmt, direct }  stmt は WHILE 文そのものの位置
    // GOSUB と CALL の枠: { line, stmt, direct, forDepth, whileDepth, sub }
    // CALL の枠は sub に { name, saved: [{ name, had, value }] } を持つ（SUB を出るときに戻す変数）。
    this.gosubStack = [];
    this.dataPointer = 0;   // 次に READ する DATA の項目（RUN と RESTORE で先頭に戻る）
  };

  // ---- 出力 ----

  // 画面に出す。CHR$ で作った文字は Apple II の COUT 風に扱う:
  // 128 以上は上位ビットを落とす、CHR$(13) は改行、CHR$(7) はベル、そのほかの制御文字は何も出さない。
  Machine.prototype.print = function (text) {
    var out = '';
    for (var i = 0; i < text.length; i++) {
      var code = text.charCodeAt(i);
      if (code >= 128 && code < 256) code -= 128;
      var c;
      if (code === 10 || code === 13) {
        c = '\n';
      } else if (code === 7) {
        // ベルの前の文字を先に出してから鳴らす
        if (out !== '') this.write(out);
        out = '';
        this.bell();
        continue;
      } else if (code < 32 || code === 127) {
        continue;
      } else {
        c = String.fromCharCode(code);
      }
      out += c;
      if (c === '\n') {
        this.column = 0;
      } else {
        this.column = (this.column + 1) % COLS;
      }
    }
    if (out !== '') this.write(out);
  };

  Machine.prototype.newlineIfNeeded = function () {
    if (this.column !== 0) this.print('\n');
  };

  // ---- 入力 ----

  // プロンプトや INPUT に 1 行入力されたとき呼ぶ。
  // ホストは入力した文字と改行を自分で画面に出しておくこと。
  Machine.prototype.enter = function (text) {
    this.column = 0;
    text = String(text);
    if (this.state === 'input') {
      this.receiveInput(text);
      return;
    }
    if (this.state !== 'ready') return;

    var src = text.trim();
    if (src === '') return;

    var m = /^(\d+)\s*(.*)$/.exec(src);
    if (m && src.charAt(m[1].length) === '.') {
      // 10.5 PRINT 1 のような小数の行番号
      this.reportError(new BasicError('SYNTAX'));
      return;
    }
    if (m) {
      this.storeLine(m[1], m[2]);
      return;
    }

    try {
      this.direct = Parser.parseLine(src);
    } catch (e) {
      this.reportError(e);
      return;
    }
    this.pc = { line: DIRECT, stmt: 0 };
    this.state = 'running';
  };

  Machine.prototype.storeLine = function (numText, body) {
    var n = Number(numText);
    if (n > Parser.MAX_LINE) {
      this.reportError(new BasicError('SYNTAX'));
      return;
    }
    delete this.parsed[n];
    this.forgetStructure();
    if (body.trim() === '') {
      delete this.program[n];
    } else {
      this.program[n] = body;
    }
    this.lineNumbers = Object.keys(this.program).map(Number).sort(function (a, b) { return a - b; });
    // 行を書き換えたら変数は消える（Applesoft と同じ）
    this.clearVariables();
  };

  // Ctrl-C。実行中か INPUT 待ちなら止める。
  Machine.prototype.interrupt = function () {
    if (this.state === 'ready') return;
    this.newlineIfNeeded();
    var line = this.currentLineNumber();
    this.revealText();
    this.print('BREAK' + (line !== null ? ' IN ' + line : '') + '\n');
    this.stop();
  };

  // エラー・BREAK・INPUT 待ちのときは、SHOW HGR などで TEXT が隠れていても出す（何が起きたか見えるように）。
  // 正常に終わったときや GET 待ちは SHOW の指定のまま（絵だけを見せられるように）。
  Machine.prototype.revealText = function () {
    if (this.video) this.video.revealText();
  };

  Machine.prototype.stop = function () {
    this.state = 'ready';
    this.inputRequest = null;
  };

  Machine.prototype.currentLineNumber = function () {
    if (!this.pc || this.pc.line === DIRECT) return null;
    return this.lineNumbers[this.pc.line];
  };

  Machine.prototype.reportError = function (e) {
    if (!(e instanceof BasicError)) throw e;
    this.newlineIfNeeded();
    var line = e.line !== undefined ? e.line : this.state === 'ready' ? null : this.currentLineNumber();
    this.revealText();
    this.print(e.message + (line !== null ? ' IN ' + line : '') + '\n');
    this.stop();
  };

  // ---- 実行 ----

  // 最大 budget 個の文を実行する。戻り値は実行後の state。
  Machine.prototype.step = function (budget) {
    if (budget === undefined) budget = 1000;
    while (budget-- > 0 && this.state === 'running') {
      try {
        var stmts = this.statementsAt(this.pc.line);
        if (this.pc.stmt >= stmts.length) {
          this.advanceLine();
          continue;
        }
        var stmt = stmts[this.pc.stmt++];
        this.execute(stmt);
      } catch (e) {
        this.reportError(e);
      }
    }
    return this.state;
  };

  Machine.prototype.statementsAt = function (index) {
    if (index === DIRECT) return this.direct;
    var n = this.lineNumbers[index];
    if (!this.parsed[n]) this.parsed[n] = Parser.parseLine(this.program[n]);
    return this.parsed[n];
  };

  Machine.prototype.advanceLine = function () {
    if (this.pc.line === DIRECT || this.pc.line + 1 >= this.lineNumbers.length) {
      this.stop();
      return;
    }
    this.pc = { line: this.pc.line + 1, stmt: 0 };
  };

  Machine.prototype.jumpTo = function (lineNumber) {
    var index = this.lineNumbers.indexOf(lineNumber);
    if (index === -1) throw new BasicError("UNDEF'D STATEMENT");
    this.pc = { line: index, stmt: 0 };
  };

  Machine.prototype.execute = function (stmt) {
    var handler = STATEMENTS[stmt.type];
    if (!handler) throw new BasicError('SYNTAX');
    handler.call(this, stmt);
  };

  // 文の種類ごとの処理。新しい文はここに足す。
  var STATEMENTS = {
    REM: function () {},

    LET: function (s) {
      this.assignTarget(s, this.evaluate(s.expr));
    },

    PRINT: function (s) {
      var newline = true;
      for (var i = 0; i < s.items.length; i++) {
        var item = s.items[i];
        if (item.sep === ',') {
          var spaces = TAB_WIDTH - (this.column % TAB_WIDTH);
          if (this.column + spaces >= COLS) {
            this.print('\n');
          } else {
            this.print(new Array(spaces + 1).join(' '));
          }
          newline = false;
        } else if (item.sep === ';') {
          newline = false;
        } else {
          var v = this.evaluate(item.expr);
          this.print(typeof v === 'number' ? formatNumber(v) : v);
          newline = true;
        }
      }
      if (newline) this.print('\n');
    },

    IF: function (s) {
      if (s.block) {
        this.checkNotDirect();
        if (!this.truthy(s.cond)) this.enterNextBranch(this.here());
        return;
      }
      // 偽なら ELSE の次へ、ELSE がなければ行の残りを飛ばす
      if (!this.truthy(s.cond)) this.pc.stmt = s.elseAt !== null ? s.elseAt : Infinity;
    },

    // THEN 側を実行し終えて ELSE に来たら、行の残り（ELSE 側）を飛ばす。
    // ブロック IF の ELSE なら、組になる END IF の次へ飛ぶ。
    ELSE: function (s) {
      if (s.block) {
        this.checkNotDirect();
        this.leaveBranch();
        return;
      }
      this.pc.stmt = Infinity;
    },

    // 前の枝を実行し終えて ELSEIF に来たら、END IF の次へ飛ぶ。
    // （条件を調べるのは、前の枝を飛ばしてきたとき。enterNextBranch を見よ）
    ELSEIF: function () {
      this.checkNotDirect();
      this.leaveBranch();
    },

    ENDIF: function () {
      this.checkNotDirect();
    },

    // 上から流れてきた SUB は、中身を飛ばして END SUB の次へ進む。
    SUB: function () {
      this.checkNotDirect();
      var here = this.here();
      var def = this.subs().byPosition[here.line + ':' + here.stmt];
      this.pc = { line: def.end.line, stmt: def.end.stmt + 1 };
    },

    ENDSUB: function () {
      this.leaveSub();
    },

    EXITSUB: function () {
      this.leaveSub();
    },

    // CALL 名前(式, …): 引数を値で渡して SUB を呼ぶ。引数は SUB の中だけの変数になる。
    CALL: function (s) {
      var def = Object.prototype.hasOwnProperty.call(this.subs().byName, s.name) ? this.subs().byName[s.name] : null;
      if (!def) throw new BasicError("UNDEF'D SUB");
      if (s.args.length !== def.params.length) throw new BasicError('ARGUMENT COUNT');
      // 引数は呼ぶ側の変数で計算してから渡す
      var values = [];
      for (var i = 0; i < s.args.length; i++) {
        var v = this.evaluate(s.args[i]);
        if (isStringName(def.params[i]) !== (typeof v === 'string')) throw new BasicError('TYPE MISMATCH');
        values.push(v);
      }
      if (this.gosubStack.length >= MAX_GOSUB_DEPTH) throw new BasicError('OUT OF MEMORY');
      var frame = {
        line: this.pc.line, stmt: this.pc.stmt, direct: this.direct,
        forDepth: this.forStack.length, whileDepth: this.whileStack.length,
        sub: { name: def.name, saved: [] }
      };
      this.gosubStack.push(frame);
      for (var j = 0; j < values.length; j++) this.makeLocal(frame, def.params[j], values[j]);
      this.pc = { line: def.line, stmt: def.stmt + 1 };
    },

    // LOCAL A, B$: いまの SUB を出るまでの変数にする。中身は 0 か空文字列から始まる。
    LOCAL: function (s) {
      var frame = this.currentSubFrame();
      if (!frame) throw new BasicError('NOT IN SUB');
      for (var i = 0; i < s.names.length; i++) {
        this.makeLocal(frame, s.names[i], isStringName(s.names[i]) ? '' : 0);
      }
    },

    // WHILE 条件 … WEND（GW-BASIC 風）。条件が偽なら対応する WEND の次へ飛ぶ。
    // WEND は組になる WHILE に戻って条件を調べ直す。
    WHILE: function (s) {
      var here = { line: this.pc.line, stmt: this.pc.stmt - 1 };
      // 同じ WHILE の枠が残っていれば（WEND から戻った、GOTO で入り直した）それより上ごと捨てる
      for (var i = this.whileStack.length - 1; i >= this.whileBase(); i--) {
        var w = this.whileStack[i];
        if (w.line === here.line && w.stmt === here.stmt && (here.line !== DIRECT || w.direct === this.direct)) {
          this.whileStack.length = i;
          break;
        }
      }
      if (this.truthy(s.cond)) {
        this.whileStack.push({ line: here.line, stmt: here.stmt, direct: this.direct });
      } else {
        this.pc = this.findWend(here);
      }
    },

    // GW-BASIC の WEND は「いちばん最近の WHILE」に戻るので、内側のループを GOTO で抜けると
    // 外側の WEND が内側に戻ってしまう。Marmelo は書いた位置で組になる WHILE を探し、
    // それより内側の（GOTO で抜けた）ループの枠は捨ててから戻る。
    WEND: function () {
      var here = { line: this.pc.line, stmt: this.pc.stmt - 1 };
      var target = this.findWhile(here);
      for (var i = this.whileStack.length - 1; target && i >= this.whileBase(); i--) {
        var w = this.whileStack[i];
        if (w.line === target.line && w.stmt === target.stmt && (w.line !== DIRECT || w.direct === this.direct)) {
          this.whileStack.length = i + 1;
          this.pc = { line: w.line, stmt: w.stmt };
          return;
        }
      }
      throw new BasicError('WEND WITHOUT WHILE');
    },

    GOTO: function (s) {
      this.jumpTo(s.line);
    },

    GOSUB: function (s) {
      if (this.gosubStack.length >= MAX_GOSUB_DEPTH) throw new BasicError('OUT OF MEMORY');
      var frame = {
        line: this.pc.line, stmt: this.pc.stmt, direct: this.direct,
        forDepth: this.forStack.length, whileDepth: this.whileStack.length
      };
      this.jumpTo(s.line);
      this.gosubStack.push(frame);
    },

    // ON X GOTO/GOSUB: X を整数に切り捨て、1 なら 1 番目の行へ。0 や行の数より大きいときは次の文へ進む。
    // 負や 255 を超えるものは ?ILLEGAL QUANTITY（Applesoft と同じ）。
    ON: function (s) {
      var v = Math.trunc(this.evaluateNumber(s.expr));
      if (v < 0 || v > 255) throw new BasicError('ILLEGAL QUANTITY');
      if (v === 0 || v > s.lines.length) return;
      STATEMENTS[s.kind].call(this, { type: s.kind, line: s.lines[v - 1] });
    },

    RETURN: function () {
      var top = this.gosubStack[this.gosubStack.length - 1];
      // SUB を出るのは END SUB か EXIT SUB。SUB の中の GOSUB から戻るのは RETURN
      if (!top || top.sub) throw new BasicError('RETURN WITHOUT GOSUB');
      var frame = this.gosubStack.pop();
      // サブルーチンの中で始めて閉じていない FOR は捨てる（Applesoft と同じ）
      this.forStack.length = frame.forDepth;
      this.whileStack.length = frame.whileDepth;
      if (frame.line === DIRECT) this.direct = frame.direct;
      this.pc = { line: frame.line, stmt: frame.stmt };
    },

    DIM: function (s) {
      for (var i = 0; i < s.arrays.length; i++) {
        var a = s.arrays[i];
        checkArrayName(a.name);
        if (Object.prototype.hasOwnProperty.call(this.arrays, a.name)) throw new BasicError("REDIM'D ARRAY");
        var dims = [];
        for (var j = 0; j < a.dims.length; j++) dims.push(this.evaluateSubscript(a.dims[j]) + 1);
        this.createArray(a.name, dims);
      }
    },

    FOR: function (s) {
      var from = this.evaluateNumber(s.from);
      var to = this.evaluateNumber(s.to);
      var step = s.step ? this.evaluateNumber(s.step) : 1;
      this.assign(s.name, from);
      // 同じ変数の FOR がすでにあれば、それより上ごと捨てる（いまのサブルーチンの中だけ探す）
      for (var i = this.forStack.length - 1; i >= this.forBase(); i--) {
        if (this.forStack[i].name === s.name) {
          this.forStack.length = i;
          break;
        }
      }
      this.forStack.push({
        name: s.name, to: to, step: step,
        line: this.pc.line, stmt: this.pc.stmt
      });
    },

    NEXT: function (s) {
      var names = s.names.length ? s.names : [null];
      for (var k = 0; k < names.length; k++) {
        var frame = this.findForFrame(names[k]);
        var v = this.vars[frame.name] + frame.step;
        this.vars[frame.name] = v;
        var more = frame.step >= 0 ? v <= frame.to : v >= frame.to;
        if (more) {
          this.pc = { line: frame.line, stmt: frame.stmt };
          return;
        }
        this.forStack.pop();
      }
    },

    INPUT: function (s) {
      if (this.pc.line === DIRECT) throw new BasicError('ILLEGAL DIRECT');
      // INPUT INT(1) のような代入先は、入力させる前にはじく
      for (var i = 0; i < s.targets.length; i++) {
        if (s.targets[i].subs) checkArrayName(s.targets[i].name);
      }
      this.inputRequest = { prompt: s.prompt, targets: s.targets, values: [] };
      this.promptForInput(s.prompt !== null ? s.prompt : '?');
    },

    END: function () {
      this.stop();
    },

    NEW: function () {
      this.program = {};
      this.lineNumbers = [];
      this.parsed = {};
      this.forgetStructure();
      this.clearVariables();
      this.stop();
    },

    RUN: function (s) {
      if (s.file !== null) {
        this.loadFile(s.file);
        if (this.lineNumbers.length === 0) return;
        this.pc = { line: 0, stmt: 0 };
        this.state = 'running';
        return;
      }
      this.clearVariables();
      if (s.line !== null) {
        this.jumpTo(s.line);
      } else if (this.lineNumbers.length === 0) {
        this.stop();
      } else {
        this.pc = { line: 0, stmt: 0 };
      }
    },

    // ---- DATA / READ / RESTORE ----

    DATA: function () {},

    READ: function (s) {
      var items = this.data();
      for (var i = 0; i < s.targets.length; i++) {
        var target = s.targets[i];
        if (target.subs) checkArrayName(target.name);
        if (this.dataPointer >= items.length) throw new BasicError('OUT OF DATA');
        var item = items[this.dataPointer++];
        var value;
        if (isStringName(target.name)) {
          value = item.text;
        } else if (item.quoted || !/^([+-]?(\d+\.?\d*|\.\d+)(E[+-]?\d+)?)?$/i.test(item.text)) {
          // 数に読めない項目は、DATA の行の ?SYNTAX ERROR（Applesoft と同じ）
          var e = new BasicError('SYNTAX');
          e.line = item.line;
          throw e;
        } else {
          value = item.text === '' ? 0 : parseFloat(item.text);
        }
        this.assignTarget(target, value);
      }
    },

    RESTORE: function () {
      this.dataPointer = 0;
    },

    // ---- 画面とキーボード ----

    HOME: function () {
      this.home();
      this.column = 0;
    },

    // GET A$: キーを 1 つ待つ。Enter は押すまで待たない。押したキーは画面に出さない。
    GET: function (s) {
      if (this.pc.line === DIRECT) throw new BasicError('ILLEGAL DIRECT');
      if (s.target.subs) checkArrayName(s.target.name);
      this.inputRequest = { key: s.target };
      this.state = 'key';
    },

    // ---- グラフィック ----
    // 値の範囲は Applesoft と同じに調べる。描くのは video に任せる。

    TEXT: function () {
      if (this.video) this.video.textMode();
    },

    HGR: function () {
      if (this.video) this.video.hgrMode();
    },

    HCOLOR: function (s) {
      var c = Math.trunc(this.evaluateNumber(s.expr));
      if (c < 0 || c > 7) throw new BasicError('ILLEGAL QUANTITY');
      if (this.video) this.video.setColor(c);
    },

    HPLOT: function (s) {
      if (s.from) {
        var p = this.evaluatePoint(s.from);
        if (this.video) this.video.plot(p.x, p.y);
      }
      for (var i = 0; i < s.to.length; i++) {
        var q = this.evaluatePoint(s.to[i]);
        if (this.video) this.video.lineTo(q.x, q.y);
      }
    },

    SHOW: function (s) {
      if (this.video) this.video.show(s.layers);
    },

    // ---- ディスク（DOS 3.3 風）----

    CATALOG: function () {
      var disk = this.requireDisk();
      this.newlineIfNeeded();
      this.print('\nDISK VOLUME 254\n\n');
      var names = disk.catalog();
      for (var i = 0; i < names.length; i++) {
        var size = disk.read(names[i]).join('\n').length;
        var sectors = String(Math.ceil(size / 256) + 1);
        while (sectors.length < 3) sectors = '0' + sectors;
        this.print(' A ' + sectors + ' ' + names[i] + '\n');
      }
      this.print('\n');
    },

    LOAD: function (s) {
      this.loadFile(s.file);
      this.stop();
    },

    LIST: function (s) {
      for (var i = 0; i < this.lineNumbers.length; i++) {
        var n = this.lineNumbers[i];
        if (s.from !== null && n < s.from) continue;
        if (s.to !== null && n > s.to) break;
        this.print(n + ' ' + this.program[n] + '\n');
      }
    }
  };

  // DATA の項目の一覧。行の順に、1 行の中では左から。
  Machine.prototype.data = function () {
    if (!this.dataItems) {
      var items = [];
      for (var i = 0; i < this.lineNumbers.length; i++) {
        var n = this.lineNumbers[i];
        Parser.dataIn(this.program[n]).forEach(function (item) {
          items.push({ text: item.text, quoted: item.quoted, line: n });
        });
      }
      this.dataItems = items;
    }
    return this.dataItems;
  };

  Machine.prototype.requireDisk = function () {
    if (!this.disk) throw new BasicError('NO DISK', 'I/O ERROR');
    return this.disk;
  };

  // ディスクからプログラムを読み込む。いまのプログラムと変数は消える（NEW と同じ）。
  // 先に全部の行を確かめてから差し替えるので、読み込みに失敗したときはいまのプログラムが残る。
  Machine.prototype.loadFile = function (name) {
    var lines = this.requireDisk().read(name);
    if (!lines) throw new BasicError('FILE NOT FOUND', 'FILE NOT FOUND');
    var program = {};
    for (var i = 0; i < lines.length; i++) {
      var m = /^\s*(\d+)\s*(.*)$/.exec(lines[i]);
      if (!m) continue; // 空行など
      var n = Number(m[1]);
      if (n > Parser.MAX_LINE) throw new BasicError('SYNTAX');
      if (m[2].trim() !== '') program[n] = m[2];
    }
    STATEMENTS.NEW.call(this);
    this.program = program;
    this.lineNumbers = Object.keys(program).map(Number).sort(function (a, b) { return a - b; });
  };

  // GET 待ちのときに、押されたキーを 1 文字渡す。Enter は "\r"（CHR$(13)）。
  // 数値の変数に GET したときは、数字なら その数、それ以外は ?SYNTAX ERROR（Applesoft と同じ）。
  Machine.prototype.key = function (ch) {
    if (this.state !== 'key') return;
    var target = this.inputRequest.key;
    this.inputRequest = null;
    this.state = 'running';
    try {
      if (isStringName(target.name)) {
        this.assignTarget(target, ch);
      } else {
        if (!/^[0-9]$/.test(ch)) throw new BasicError('SYNTAX');
        this.assignTarget(target, Number(ch));
      }
    } catch (e) {
      this.reportError(e);
    }
  };

  // いまのサブルーチンが始まったときの FOR の深さ。それより下の FOR は NEXT から見えない。
  Machine.prototype.forBase = function () {
    var g = this.gosubStack;
    return g.length ? g[g.length - 1].forDepth : 0;
  };

  // いまのサブルーチンが始まったときの WHILE の深さ。
  Machine.prototype.whileBase = function () {
    var g = this.gosubStack;
    return g.length ? g[g.length - 1].whileDepth : 0;
  };

  var WHILE_WORDS = ['WHILE', 'WEND', 'SUB'];
  var BLOCK_WORDS = ['IF', 'ELSE', 'ELSEIF', 'SUB'];
  var SUB_WORDS = ['SUB'];

  // WHILE と WEND の組などを探すときに読む行。構文に誤りのある行は実行しないので空として扱う。
  // ただしその行に探しているキーワード（words）が書かれていると数えようがないので、その行の ?SYNTAX ERROR にする。
  Machine.prototype.statementsForScan = function (line, words) {
    try {
      return this.statementsAt(line);
    } catch (e) {
      if (!(e instanceof BasicError) || Parser.mentions(this.program[this.lineNumbers[line]], words || WHILE_WORDS)) {
        this.pc = { line: line, stmt: 0 };
        throw e;
      }
      return [];
    }
  };

  // from（WHILE 文の位置）に対応する WEND の次の位置を探す。
  // 間にある WHILE と WEND を数えて入れ子を飛ばす。IF の中にあるかどうかは見ない（GW-BASIC と同じ）。
  // SUB か END SUB に着いたらそこでやめる（WHILE は SUB をまたげない）。見つからなければ ?WHILE WITHOUT WEND。
  Machine.prototype.findWend = function (from) {
    var depth = 0;
    var line = from.line;
    var stmt = from.stmt + 1;
    for (;;) {
      var stmts = this.statementsForScan(line);
      for (; stmt < stmts.length; stmt++) {
        if (isSubBoundary(stmts[stmt])) throw new BasicError('WHILE WITHOUT WEND');
        if (stmts[stmt].type === 'WHILE') {
          depth++;
        } else if (stmts[stmt].type === 'WEND') {
          if (depth === 0) return { line: line, stmt: stmt + 1 };
          depth--;
        }
      }
      if (line === DIRECT || line + 1 >= this.lineNumbers.length) throw new BasicError('WHILE WITHOUT WEND');
      line++;
      stmt = 0;
    }
  };

  // from（WEND 文の位置）と組になる WHILE の位置を後ろ向きに探す。なければ null。
  // 数え方と SUB の境でやめるのは findWend と同じ。結果は行を書き換えるまで覚えておく。
  Machine.prototype.findWhile = function (from) {
    var key = from.line + ':' + from.stmt;
    if (from.line !== DIRECT && Object.prototype.hasOwnProperty.call(this.wendMatches, key)) {
      return this.wendMatches[key];
    }
    var depth = 0;
    var line = from.line;
    var stmt = from.stmt - 1;
    var found = null;
    search:
    for (;;) {
      var stmts = this.statementsForScan(line);
      if (stmt === null) stmt = stmts.length - 1;
      for (; stmt >= 0; stmt--) {
        if (isSubBoundary(stmts[stmt])) break search;
        if (stmts[stmt].type === 'WEND') {
          depth++;
        } else if (stmts[stmt].type === 'WHILE') {
          if (depth === 0) {
            found = { line: line, stmt: stmt };
            break search;
          }
          depth--;
        }
      }
      if (line === DIRECT || line === 0) break;
      line--;
      stmt = null;
    }
    if (from.line !== DIRECT) this.wendMatches[key] = found;
    return found;
  };

  function isSubBoundary(s) {
    return s.type === 'SUB' || s.type === 'ENDSUB';
  }

  function isBlockIf(s) {
    return s.type === 'IF' && s.block;
  }

  // いま実行している文の位置。
  Machine.prototype.here = function () {
    return { line: this.pc.line, stmt: this.pc.stmt - 1 };
  };

  // ブロック IF・SUB は行番号つきのプログラムの中だけで使える。
  Machine.prototype.checkNotDirect = function () {
    if (this.pc.line === DIRECT) throw new BasicError('ILLEGAL DIRECT');
  };

  // ---- ブロック IF ----

  // 条件が偽の IF / ELSEIF（from）から、次に実行する枝を探してそこへ進む。
  // ELSEIF があればその条件を調べ、偽ならさらに次へ。ELSE なら ELSE の次、END IF ならその次へ。
  Machine.prototype.enterNextBranch = function (from) {
    for (;;) {
      var t = this.findBlockTarget(from, 'branch');
      var s = this.statementsAt(t.line)[t.stmt - 1];
      this.pc = t; // ELSEIF の条件でエラーになったら、その行の番号を出す
      if (s.type !== 'ELSEIF' || this.truthy(s.cond)) return;
      from = { line: t.line, stmt: t.stmt - 1 };
    }
  };

  // 枝を実行し終えて ELSE / ELSEIF に来たら END IF の次へ飛ぶ。
  // 組になるブロック IF が前になければ ?ELSE WITHOUT IF（1 行 IF の ELSE を次の行に書いたときなど）。
  Machine.prototype.leaveBranch = function () {
    var here = this.here();
    if (!this.findBlockIf(here)) throw new BasicError('ELSE WITHOUT IF');
    this.pc = this.findBlockTarget(here, 'end');
  };

  // from（ELSE / ELSEIF の位置）と組になるブロック IF があるかを後ろ向きに探す。
  // 間のブロック IF と END IF を数えて入れ子を飛ばし、SUB か END SUB に着いたらやめる。
  // 途中に同じ深さの ELSE があれば、from は ELSE の後ろの ELSE / ELSEIF なので ?SYNTAX ERROR。
  Machine.prototype.findBlockIf = function (from) {
    var key = 'start:' + from.line + ':' + from.stmt;
    if (Object.prototype.hasOwnProperty.call(this.blockMatches, key)) return this.blockMatches[key];
    var depth = 0;
    var line = from.line;
    var stmt = from.stmt - 1;
    var found = false;
    search:
    for (;;) {
      var stmts = this.statementsForScan(line, BLOCK_WORDS);
      if (stmt === null) stmt = stmts.length - 1;
      for (; stmt >= 0; stmt--) {
        var s = stmts[stmt];
        if (isSubBoundary(s)) break search;
        if (s.type === 'ENDIF') {
          depth++;
        } else if (isBlockIf(s)) {
          if (depth === 0) {
            found = true;
            break search;
          }
          depth--;
        } else if (s.type === 'ELSE' && s.block && depth === 0) {
          throw new BasicError('SYNTAX');
        }
      }
      if (line === 0) break;
      line--;
      stmt = null;
    }
    this.blockMatches[key] = found;
    return found;
  };

  // from（IF / ELSEIF / ELSE の位置）から、同じ深さの次の文を探し、その次の位置を返す。
  // mode が 'branch' なら ELSEIF・ELSE・END IF のどれか、'end' なら END IF だけを探す。
  // 間のブロック IF と END IF を数えて入れ子を飛ばす。SUB か END SUB に着いたら見つからなかったことにする
  // （ブロック IF は SUB をまたげない）。見つからなければ ?IF WITHOUT END IF。結果は行を書き換えるまで覚えておく。
  Machine.prototype.findBlockTarget = function (from, mode) {
    var key = mode + ':' + from.line + ':' + from.stmt;
    if (Object.prototype.hasOwnProperty.call(this.blockMatches, key)) return this.blockMatches[key];
    var depth = 0;
    var line = from.line;
    var stmt = from.stmt + 1;
    // ELSE の後ろに同じ深さの ELSE や ELSEIF があるのは誤り（?SYNTAX ERROR）
    var seenElse = this.statementsAt(from.line)[from.stmt].type === 'ELSE';
    for (;;) {
      var stmts = this.statementsForScan(line, BLOCK_WORDS);
      for (; stmt < stmts.length; stmt++) {
        var s = stmts[stmt];
        var found = false;
        if (isBlockIf(s)) {
          depth++;
        } else if (s.type === 'ENDIF') {
          if (depth === 0) found = true;
          else depth--;
        } else if (s.type === 'ELSEIF' || (s.type === 'ELSE' && s.block)) {
          if (depth === 0) {
            if (seenElse) {
              this.pc = { line: line, stmt: stmt + 1 };
              throw new BasicError('SYNTAX');
            }
            if (mode === 'branch') found = true;
            if (s.type === 'ELSE') seenElse = true;
          }
        } else if (isSubBoundary(s)) {
          this.pc = { line: from.line, stmt: from.stmt + 1 };
          throw new BasicError('IF WITHOUT END IF');
        }
        if (found) {
          var target = { line: line, stmt: stmt + 1 };
          this.blockMatches[key] = target;
          return target;
        }
      }
      if (line + 1 >= this.lineNumbers.length) {
        this.pc = { line: from.line, stmt: from.stmt + 1 };
        throw new BasicError('IF WITHOUT END IF');
      }
      line++;
      stmt = 0;
    }
  };

  // ---- SUB ----

  // プログラムじゅうの SUB を集めて { byName, byPosition } を作る。行を書き換えるまで覚えておく。
  // SUB の中に SUB は書けない。組にならない SUB / END SUB、同じ名前の SUB はここでエラーにする。
  Machine.prototype.subs = function () {
    if (this.subTable) return this.subTable;
    var table = { byName: {}, byPosition: {} };
    var open = null;
    var self = this;
    var fail = function (pos, kind) {
      self.pc = { line: pos.line, stmt: pos.stmt + 1 };
      throw new BasicError(kind);
    };
    for (var line = 0; line < this.lineNumbers.length; line++) {
      var stmts = this.statementsForScan(line, SUB_WORDS);
      for (var stmt = 0; stmt < stmts.length; stmt++) {
        var s = stmts[stmt];
        if (s.type === 'SUB') {
          if (open) fail(open, 'SUB WITHOUT END SUB');
          if (Object.prototype.hasOwnProperty.call(table.byName, s.name)) fail({ line: line, stmt: stmt }, 'DUPLICATE DEFINITION');
          open = { name: s.name, params: s.params, line: line, stmt: stmt, end: null };
          table.byName[s.name] = open;
          table.byPosition[line + ':' + stmt] = open;
        } else if (s.type === 'ENDSUB') {
          if (!open) fail({ line: line, stmt: stmt }, 'END SUB WITHOUT SUB');
          open.end = { line: line, stmt: stmt };
          open = null;
        }
      }
    }
    if (open) fail(open, 'SUB WITHOUT END SUB');
    this.subTable = table;
    return table;
  };

  // いちばん内側の CALL の枠。SUB の外なら null。
  Machine.prototype.currentSubFrame = function () {
    for (var i = this.gosubStack.length - 1; i >= 0; i--) {
      if (this.gosubStack[i].sub) return this.gosubStack[i];
    }
    return null;
  };

  // name を frame の SUB の中だけの変数にして value を入れる。前の値は SUB を出るときに戻す。
  Machine.prototype.makeLocal = function (frame, name, value) {
    var saved = frame.sub.saved;
    var already = saved.some(function (v) { return v.name === name; });
    if (!already) {
      var had = Object.prototype.hasOwnProperty.call(this.vars, name);
      saved.push({ name: name, had: had, value: had ? this.vars[name] : undefined });
    }
    this.vars[name] = value;
  };

  // END SUB / EXIT SUB: いちばん内側の SUB から呼んだところへ戻る。
  // SUB の中で GOSUB したまま戻っていなければ、その枠も捨てる。
  Machine.prototype.leaveSub = function () {
    var frame = this.currentSubFrame();
    if (!frame) throw new BasicError('NOT IN SUB');
    this.gosubStack.length = this.gosubStack.indexOf(frame);
    var saved = frame.sub.saved;
    for (var i = saved.length - 1; i >= 0; i--) {
      if (saved[i].had) this.vars[saved[i].name] = saved[i].value;
      else delete this.vars[saved[i].name];
    }
    this.forStack.length = frame.forDepth;
    this.whileStack.length = frame.whileDepth;
    if (frame.line === DIRECT) this.direct = frame.direct;
    this.pc = { line: frame.line, stmt: frame.stmt };
  };

  Machine.prototype.findForFrame = function (name) {
    for (var i = this.forStack.length - 1; i >= this.forBase(); i--) {
      if (name === null || this.forStack[i].name === name) {
        this.forStack.length = i + 1;
        return this.forStack[i];
      }
    }
    throw new BasicError('NEXT WITHOUT FOR');
  };

  Machine.prototype.promptForInput = function (prompt) {
    this.revealText();
    this.print(prompt);
    this.state = 'input';
  };

  Machine.prototype.receiveInput = function (text) {
    var req = this.inputRequest;
    var parts = text.split(',');
    var values = [];
    for (var i = 0; i < parts.length && req.values.length + values.length < req.targets.length; i++) {
      var name = req.targets[req.values.length + values.length].name;
      var raw = parts[i].trim();
      if (isStringName(name)) {
        values.push(raw.charAt(0) === '"' ? raw.slice(1).replace(/"$/, '') : raw);
      } else {
        if (!/^[+-]?(\d+\.?\d*|\.\d+)(E[+-]?\d+)?$/i.test(raw)) {
          this.print('?REENTER\n');
          this.promptForInput(req.prompt !== null && req.values.length === 0 ? req.prompt : '?');
          return;
        }
        values.push(parseFloat(raw));
      }
    }

    for (var j = 0; j < values.length; j++) {
      try {
        this.assignTarget(req.targets[req.values.length + j], values[j]);
      } catch (e) {
        // 添字が範囲外など。INPUT 待ちから実行中に戻してから行番号つきで報告する。
        this.inputRequest = null;
        this.state = 'running';
        this.reportError(e);
        return;
      }
    }
    req.values = req.values.concat(values);

    if (req.values.length < req.targets.length) {
      this.promptForInput('??');
      return;
    }
    if (i < parts.length) this.print('?EXTRA IGNORED\n');
    this.inputRequest = null;
    this.state = 'running';
  };

  // ---- 変数と式 ----

  Machine.prototype.assign = function (name, value) {
    if (isStringName(name) !== (typeof value === 'string')) throw new BasicError('TYPE MISMATCH');
    this.vars[name] = value;
  };

  // LET や INPUT の代入先（{ name, subs }）に代入する。
  Machine.prototype.assignTarget = function (target, value) {
    // INPUT で長い文字列を打ったときなど。
    if (typeof value === 'string' && value.length > MAX_STRING) throw new BasicError('STRING TOO LONG');
    if (!target.subs) {
      this.assign(target.name, value);
      return;
    }
    checkArrayName(target.name); // INT(1)=5 など
    if (isStringName(target.name) !== (typeof value === 'string')) throw new BasicError('TYPE MISMATCH');
    var ref = this.elementRef(target.name, target.subs);
    ref.array.data[ref.index] = value;
  };

  // ---- 配列 ----

  // 関数の名前は配列として DIM したり代入したりできない（DIM INT(5)、INT(1)=5、INPUT INT(1)）。
  // parser は関数表を知らないので、ここで実行時に調べる。
  function checkArrayName(name) {
    if (Object.prototype.hasOwnProperty.call(FUNCTIONS, name)) throw new BasicError('SYNTAX');
  }

  Machine.prototype.createArray = function (name, dims) {
    var size = 1;
    for (var i = 0; i < dims.length; i++) size *= dims[i];
    if (this.arrayElements + size > MAX_ARRAY_ELEMENTS) throw new BasicError('OUT OF MEMORY');
    var data = new Array(size);
    var empty = isStringName(name) ? '' : 0;
    for (var j = 0; j < size; j++) data[j] = empty;
    this.arrayElements += size;
    this.arrays[name] = { dims: dims, data: data };
    return this.arrays[name];
  };

  // 添字や DIM の大きさ。小数は切り捨て、負や 32767 を超えるものは ?ILLEGAL QUANTITY。
  Machine.prototype.evaluateSubscript = function (expr) {
    var v = Math.trunc(this.evaluateNumber(expr));
    if (v < 0 || v > 32767) throw new BasicError('ILLEGAL QUANTITY');
    return v;
  };

  // HPLOT の座標。小数は切り捨て、x は 0〜279、y は 0〜191 でなければ ?ILLEGAL QUANTITY。
  Machine.prototype.evaluatePoint = function (point) {
    var x = Math.trunc(this.evaluateNumber(point.x));
    var y = Math.trunc(this.evaluateNumber(point.y));
    if (x < 0 || x > 279 || y < 0 || y > 191) throw new BasicError('ILLEGAL QUANTITY');
    return { x: x, y: y };
  };

  // 配列の要素の場所 { array, index } を返す。DIM されていなければ各次元 11 個で作る。
  Machine.prototype.elementRef = function (name, subExprs) {
    var subs = [];
    for (var i = 0; i < subExprs.length; i++) subs.push(this.evaluateSubscript(subExprs[i]));
    var array = Object.prototype.hasOwnProperty.call(this.arrays, name) ? this.arrays[name] : null;
    if (!array) {
      var dims = [];
      for (var d = 0; d < subs.length; d++) dims.push(AUTO_DIM_SIZE);
      array = this.createArray(name, dims);
    }
    if (subs.length !== array.dims.length) throw new BasicError('BAD SUBSCRIPT');
    var index = 0;
    for (var k = 0; k < subs.length; k++) {
      if (subs[k] >= array.dims[k]) throw new BasicError('BAD SUBSCRIPT');
      index = index * array.dims[k] + subs[k];
    }
    return { array: array, index: index };
  };

  Machine.prototype.lookup = function (name) {
    if (Object.prototype.hasOwnProperty.call(this.vars, name)) return this.vars[name];
    return isStringName(name) ? '' : 0;
  };

  // IF や WHILE の条件。数は 0 以外、文字列は空でなければ真。
  Machine.prototype.truthy = function (expr) {
    var v = this.evaluate(expr);
    return typeof v === 'number' ? v !== 0 : v !== '';
  };

  Machine.prototype.evaluateNumber = function (expr) {
    var v = this.evaluate(expr);
    if (typeof v !== 'number') throw new BasicError('TYPE MISMATCH');
    return v;
  };

  Machine.prototype.evaluate = function (e) {
    switch (e.k) {
      case 'num': return e.v;
      case 'str':
        if (e.v.length > MAX_STRING) throw new BasicError('STRING TOO LONG');
        return e.v;
      case 'var': return this.lookup(e.name);
      case 'un':
        var x = this.evaluateNumber(e.e);
        return e.op === '-' ? -x : (x === 0 ? 1 : 0);
      case 'bin': return this.evaluateBinary(e);
      case 'call':
        if (FUNCTIONS[e.name]) return this.callFunction(e);
        var ref = this.elementRef(e.name, e.args);
        return ref.array.data[ref.index];
    }
    throw new BasicError('SYNTAX');
  };

  function bool(b) { return b ? 1 : 0; }

  Machine.prototype.evaluateBinary = function (e) {
    var l = this.evaluate(e.l);
    var r = this.evaluate(e.r);
    var op = e.op;

    if (typeof l !== typeof r) throw new BasicError('TYPE MISMATCH');

    if (typeof l === 'string') {
      switch (op) {
        case '+':
          if (l.length + r.length > MAX_STRING) throw new BasicError('STRING TOO LONG');
          return l + r;
        case '=': return bool(l === r);
        case '<>': return bool(l !== r);
        case '<': return bool(l < r);
        case '>': return bool(l > r);
        case '<=': return bool(l <= r);
        case '>=': return bool(l >= r);
      }
      throw new BasicError('TYPE MISMATCH');
    }

    var v;
    switch (op) {
      case '+': v = l + r; break;
      case '-': v = l - r; break;
      case '*': v = l * r; break;
      case '/':
        if (r === 0) throw new BasicError('DIVISION BY ZERO');
        v = l / r;
        break;
      case '^':
        if (l === 0 && r < 0) throw new BasicError('DIVISION BY ZERO');
        v = Math.pow(l, r);
        break;
      case '=': return bool(l === r);
      case '<>': return bool(l !== r);
      case '<': return bool(l < r);
      case '>': return bool(l > r);
      case '<=': return bool(l <= r);
      case '>=': return bool(l >= r);
      case 'AND': return bool(l !== 0 && r !== 0);
      case 'OR': return bool(l !== 0 || r !== 0);
      default: throw new BasicError('SYNTAX');
    }
    if (isNaN(v)) throw new BasicError('ILLEGAL QUANTITY');
    if (!isFinite(v)) throw new BasicError('OVERFLOW');
    return v;
  };

  // 組み込み関数。新しい関数はここに足す。
  // args は引数の型（'num' か 'str'）を順に並べたもの。min 個目より後ろは省略できる
  // （省略した引数は undefined で渡る）。min を書かなければ全部必須。
  var FUNCTIONS = {
    // RND(正) は次の乱数、RND(0) は直前の乱数、RND(負) はその値でシードし直す
    RND: {
      args: ['num'],
      fn: function (x) {
        if (x < 0) this.seedRandom(Math.floor(-x * 1000003));
        if (x !== 0) this.lastRandom = this.random();
        return this.lastRandom;
      }
    },
    INT: { args: ['num'], fn: function (x) { return Math.floor(x); } },
    ABS: { args: ['num'], fn: function (x) { return Math.abs(x); } },

    // ---- 文字列関数 ----
    LEN: { args: ['str'], fn: function (s) { return s.length; } },
    // LEFT$(S$,N) 先頭 N 文字。N は 0〜255（小数は切り捨て）。
    LEFT$: { args: ['str', 'num'], fn: function (s, n) { return s.slice(0, byteArg(n)); } },
    // RIGHT$(S$,N) 末尾 N 文字。
    RIGHT$: {
      args: ['str', 'num'],
      fn: function (s, n) { n = byteArg(n); return n === 0 ? '' : s.slice(-n); }
    },
    // MID$(S$,I[,N]) I 文字目から N 文字（省略すると最後まで）。I は 1〜255、N は 0〜255。
    MID$: {
      args: ['str', 'num', 'num'], min: 2,
      fn: function (s, i, n) {
        i = byteArg(i);
        if (i === 0) throw new BasicError('ILLEGAL QUANTITY');
        n = n === undefined ? MAX_STRING : byteArg(n);
        return s.substr(i - 1, n);
      }
    },
    // STR$(X) は PRINT と同じ書き方の文字列（先頭に空白は付かない）。
    STR$: { args: ['num'], fn: function (x) { return formatNumber(x); } },
    VAL: { args: ['str'], fn: function (s) { return parseValue(s); } },
    // CHR$(N) N は 0〜255。
    CHR$: { args: ['num'], fn: function (n) { return String.fromCharCode(byteArg(n)); } },
    // ASC(S$) 先頭の文字の番号。空文字列は ?ILLEGAL QUANTITY。
    ASC: {
      args: ['str'],
      fn: function (s) {
        if (s === '') throw new BasicError('ILLEGAL QUANTITY');
        return s.charCodeAt(0);
      }
    }
  };

  // 文字数や文字の番号に使う引数。小数は切り捨て、0〜255 でなければ ?ILLEGAL QUANTITY。
  function byteArg(x) {
    var v = Math.trunc(x);
    if (v < 0 || v > 255) throw new BasicError('ILLEGAL QUANTITY');
    return v;
  }

  // VAL: 先頭から数として読めるところまでを読む。空白は無視（"1 2" は 12）、読めなければ 0。
  function parseValue(s) {
    var t = s.replace(/ /g, '').toUpperCase();
    var m = /^[+-]?(\d*\.?\d*)(E[+-]?\d+)?/.exec(t);
    if (!/\d/.test(m[1])) return 0;
    var v = parseFloat(m[0]);
    if (!isFinite(v)) throw new BasicError('OVERFLOW');
    return v;
  }

  Machine.prototype.callFunction = function (e) {
    var def = FUNCTIONS[e.name];
    var min = def.min !== undefined ? def.min : def.args.length;
    if (e.args.length < min || e.args.length > def.args.length) throw new BasicError('SYNTAX');
    var args = [];
    for (var i = 0; i < e.args.length; i++) {
      var v = this.evaluate(e.args[i]);
      var want = def.args[i] === 'str' ? 'string' : 'number';
      if (typeof v !== want) throw new BasicError('TYPE MISMATCH');
      args.push(v);
    }
    return def.fn.apply(this, args);
  };

  Machine.FUNCTIONS = FUNCTIONS;
  Machine.formatNumber = formatNumber;
  return Machine;
});
