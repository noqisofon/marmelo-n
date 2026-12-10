// 起動時の「ピポッ」。Web Audio の矩形波で2音鳴らす。
(function (root) {
  'use strict';

  var ctx = null;

  function audioContext() {
    if (!ctx) {
      var AC = root.AudioContext || root.webkitAudioContext;
      if (!AC) return null;
      ctx = new AC();
    }
    return ctx;
  }

  function tone(ac, freq, start, duration) {
    var osc = ac.createOscillator();
    var gain = ac.createGain();
    osc.type = 'square';
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(0.08, start);
    gain.gain.setValueAtTime(0, start + duration);
    osc.connect(gain).connect(ac.destination);
    osc.start(start);
    osc.stop(start + duration + 0.01);
  }

  function bootBeep() {
    var ac = audioContext();
    if (!ac) return;
    if (ac.state === 'suspended') ac.resume();
    var t = ac.currentTime + 0.02;
    tone(ac, 1000, t, 0.07);        // ピ
    tone(ac, 1500, t + 0.08, 0.10); // ポッ
  }

  // PRINT CHR$(7) のベル。実機は鳴っている間 CPU が止まるので、続けて鳴らすと 1 回ずつ順番に鳴る。
  // ここでは前のベルが鳴り終わってから次を鳴らすように予約する。
  var BELL_LENGTH = 0.1;
  var BELL_GAP = 0.02;
  var bellFree = 0; // 次のベルを鳴らせる時刻
  // Marmelo はベルの間も止まらないので、予約がたまりすぎないよう 1 秒先まで埋まっていたら鳴らさない。
  var BELL_BACKLOG = 1;

  function bell() {
    var ac = audioContext();
    if (!ac) return;
    if (ac.state === 'suspended') ac.resume();
    if (bellFree - ac.currentTime > BELL_BACKLOG) return;
    var start = Math.max(ac.currentTime + 0.02, bellFree);
    tone(ac, 1000, start, BELL_LENGTH);
    bellFree = start + BELL_LENGTH + BELL_GAP;
  }

  root.Marmelo = root.Marmelo || {};
  root.Marmelo.Beep = { bootBeep: bootBeep, bell: bell };
})(this);
