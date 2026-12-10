// 40x24 のテキスト画面、起動シーケンス、キー入力。
// BASIC の実行は Marmelo.Machine に任せ、ここは画面とキーボードだけを受け持つ。
(function (root) {
  'use strict';

  var COLS = 40;
  var ROWS = 24;
  var PROMPT = ']';
  var MAX_INPUT = 239;        // Applesoft と同じく 1 行 239 文字まで
  var STEPS_PER_FRAME = 2000; // 1 フレームで実行する文の数

  var screenEl = document.getElementById('screen');
  var lines = [];   // 確定した行
  var current = ''; // カーソルのある行（途中まで書かれている）
  var input = '';
  var powered = false;
  var running = false;

  var machine = new root.Marmelo.Machine({
    write: write,
    bell: root.Marmelo.Beep.bell,
    home: home,
    disk: root.Marmelo.Disk
  });

  // ---- 画面 ----

  function write(text) {
    for (var i = 0; i < text.length; i++) {
      var c = text.charAt(i);
      if (c === '\n') {
        lines.push(current);
        current = '';
      } else {
        current += c;
        if (current.length === COLS) {
          lines.push(current);
          current = '';
        }
      }
    }
    if (lines.length > ROWS) lines.splice(0, lines.length - ROWS);
  }

  // HOME: 画面を消してカーソルを左上へ
  function home() {
    lines = [];
    current = '';
  }

  function render() {
    var view = lines.slice();
    var tail = current;
    if (powered && machine.state !== 'running') tail += input + '█';
    for (var i = 0; i < tail.length; i += COLS) view.push(tail.slice(i, i + COLS));
    if (tail.length % COLS === 0) view.push('');
    if (view.length > ROWS) view = view.slice(view.length - ROWS);
    screenEl.textContent = view.join('\n');
  }

  function showPrompt() {
    if (current !== '') write('\n');
    write(PROMPT);
  }

  // ---- 実行 ----

  // 実行中は 1 フレームずつ進める。止まったらプロンプトを出す。
  function pump() {
    machine.step(STEPS_PER_FRAME);
    if (machine.state === 'running') {
      running = true;
      root.requestAnimationFrame(pump);
    } else {
      running = false;
      if (machine.state === 'ready') showPrompt();
    }
    render();
  }

  function powerOn() {
    if (powered) return;
    powered = true;
    document.body.classList.add('on');
    root.Marmelo.Beep.bootBeep();
    lines = [];
    current = '';
    write(root.Marmelo.Boot.message(COLS));
    showPrompt();
    render();
  }

  function enter() {
    var text = input;
    input = '';
    write(text + '\n');
    machine.enter(text);
    if (!running) pump();
  }

  function interrupt() {
    if (machine.state === 'ready') return;
    input = '';
    machine.interrupt();
    if (!running) pump();
  }

  // GET で読める文字キー以外のキー（Apple IIe のキーボードの番号）
  var KEYS = {
    Enter: '\r',
    Backspace: '\b',
    ArrowLeft: '\b',
    ArrowRight: String.fromCharCode(21),
    ArrowUp: String.fromCharCode(11),
    ArrowDown: '\n',
    Escape: String.fromCharCode(27),
    Tab: '\t'
  };

  document.addEventListener('keydown', function (e) {
    if (!powered) {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      e.preventDefault();
      powerOn();
      return;
    }
    // Ctrl-C で実行を止める（BREAK）
    if (e.ctrlKey && (e.key === 'c' || e.key === 'C')) {
      e.preventDefault();
      interrupt();
      return;
    }
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (machine.state === 'running') return;

    // GET 待ち: 1 キーをそのまま渡す（画面には出さない）
    if (machine.state === 'key') {
      var ch = KEYS[e.key] || (e.key.length === 1 ? e.key.toUpperCase() : null);
      if (ch === null) return;
      e.preventDefault();
      machine.key(ch);
      if (!running) pump();
      return;
    }

    if (e.key === 'Enter') {
      e.preventDefault();
      enter();
    } else if (e.key === 'Backspace') {
      e.preventDefault();
      input = input.slice(0, -1);
      render();
    } else if (e.key.length === 1) {
      e.preventDefault();
      if (input.length < MAX_INPUT) {
        input += e.key.toUpperCase();
        render();
      }
    }
  });

  document.addEventListener('pointerdown', powerOn);

  render();
})(this);
