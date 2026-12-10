const Machine = require('../js/basic/machine.js');

// 画面に出るはずの文字列を、キー入力の echo も含めて再現する。
// lines はプロンプトで打つ行、options.inputs は INPUT に答える行、options.keys は GET に渡すキー（画面には出ない）。
function session(lines, options = {}) {
  const inputs = (options.inputs || []).slice();
  const keys = (options.keys || []).slice();
  let out = '';
  const m = new Machine({
    write: (s) => { out += s; },
    seed: 1,
    home: () => { out += '<HOME>'; },
    disk: options.disk,
    video: options.video,
    random: options.random
  });
  const drive = () => {
    let guard = options.maxSteps || 100000;
    while (guard > 0) {
      if (m.state === 'running') {
        m.step(100);
        guard -= 100;
      } else if (m.state === 'key' && keys.length > 0) {
        m.key(keys.shift());
      } else if (m.state === 'input' && inputs.length > 0) {
        const answer = inputs.shift();
        out += answer + '\n';
        m.enter(answer);
      } else {
        return;
      }
    }
  };
  for (const line of lines) {
    out += line + '\n';
    m.enter(line);
    drive();
  }
  return { out, machine: m };
}

// プログラムを打ち込んで RUN し、RUN 以降の画面だけを返す。
function run(program, options = {}) {
  const { out } = session(program.concat(['RUN']), options);
  return out.slice(out.lastIndexOf('RUN\n') + 4);
}

module.exports = { Machine, session, run };
