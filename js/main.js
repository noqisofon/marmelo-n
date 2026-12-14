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
  var displayEl = document.getElementById('display');
  var hgrCanvas = document.getElementById('hgr');
  var hgrContext = hgrCanvas.getContext('2d');
  var hgrImage = hgrContext.createImageData(280, 192);
  var video = new root.Marmelo.Video();
  var drawnVersion = -1;
  var lines = [];   // 確定した行
  var current = ''; // カーソルのある行（途中まで書かれている）
  var input = '';
  var powered = false;
  var running = false;

  var machine = new root.Marmelo.Machine({
    write: write,
    bell: root.Marmelo.Beep.bell,
    home: home,
    disk: root.Marmelo.Disk,
    video: video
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
    if (video.mixed) {
      // 混合モードでは下 4 行だけが見える。カーソルのある行が見えるよう、最後の 4 行をそこに出す。
      var shown = view.slice(-root.Marmelo.Video.MIXED_ROWS);
      view = [];
      while (view.length + shown.length < ROWS) view.push('');
      view = view.concat(shown);
    }
    screenEl.textContent = view.join('\n');
    renderVideo();
  }

  // ---- グラフィック ----
  // 色にじみのシェーダーを足すときは、ここを video の状態から描く別の描き方に差し替える。

  var HGR_RGB = root.Marmelo.Video.HGR_PALETTE.map(function (hex) {
    return [parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16)];
  });

  function renderVideo() {
    if (video.version === drawnVersion) return;
    drawnVersion = video.version;
    displayEl.classList.toggle('show-hgr', video.layers.HGR);
    displayEl.classList.toggle('hide-text', !video.layers.TEXT);
    displayEl.classList.toggle('mixed', video.mixed);
    if (!video.layers.HGR) return;
    var data = hgrImage.data;
    for (var i = 0; i < video.hgr.length; i++) {
      var rgb = HGR_RGB[video.hgr[i]];
      data[i * 4] = rgb[0];
      data[i * 4 + 1] = rgb[1];
      data[i * 4 + 2] = rgb[2];
      data[i * 4 + 3] = 255;
    }
    hgrContext.putImageData(hgrImage, 0, 0);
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
      if (machine.state === 'ready') {
        // SHOW HGR などで TEXT が隠れたまま止まると、エラーもプロンプトも見えない。
        // プロンプトに戻るときは TEXT を重ねて出す（絵はそのまま残る）。
        if (!video.layers.TEXT) {
          var names = root.Marmelo.Video.LAYERS.filter(function (name) { return video.layers[name]; });
          video.show(names.concat('TEXT'));
        }
        showPrompt();
      }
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
