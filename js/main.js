// 40x24 のテキスト画面、起動シーケンス、キー入力。
(function (root) {
  'use strict';

  var COLS = 40;
  var ROWS = 24;
  var PROMPT = ']';

  var screenEl = document.getElementById('screen');
  var lines = [];
  var input = '';
  var powered = false;

  function render() {
    var view = lines.slice();
    if (powered) {
      view.push(PROMPT + input + '█');
    }
    while (view.length > ROWS) view.shift();
    screenEl.textContent = view.join('\n');
  }

  function println(text) {
    text = text || '';
    if (text === '') {
      lines.push('');
    }
    for (var i = 0; i < text.length; i += COLS) {
      lines.push(text.slice(i, i + COLS));
    }
    while (lines.length > ROWS) lines.shift();
  }

  function center(text) {
    var pad = Math.max(0, Math.floor((COLS - text.length) / 2));
    return new Array(pad + 1).join(' ') + text;
  }

  function powerOn() {
    if (powered) return;
    powered = true;
    document.body.classList.add('on');
    root.Marmelo.Beep.bootBeep();
    lines = [];
    println(center('MARMELO /\\/'));
    println('');
    render();
  }

  function enter() {
    var cmd = input;
    input = '';
    println(PROMPT + cmd);
    var out = root.Marmelo.Basic.execute(cmd);
    for (var i = 0; i < out.length; i++) println(out[i]);
    render();
  }

  document.addEventListener('keydown', function (e) {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (!powered) {
      e.preventDefault();
      powerOn();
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
      if (PROMPT.length + input.length < COLS - 1) {
        input += e.key.toUpperCase();
        render();
      }
    }
  });

  document.addEventListener('pointerdown', powerOn);

  render();
})(this);
