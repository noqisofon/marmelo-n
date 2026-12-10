// ディスク（CATALOG / LOAD / RUN 名前）と、収録ソフトのエドワード・クレイの事件簿
const test = require('node:test');
const assert = require('node:assert');
const { session } = require('./helpers.js');
const Disk = require('../js/disk.js');
require('../disk/clay.js');
const Parser = require('../js/basic/parser.js');

const EPISODES = ['CLAY1', 'CLAY2', 'CLAY3'];

// ---- ディスクの命令 ----

test('CATALOG lists the programs on the disk', () => {
  const { out } = session(['CATALOG'], { disk: Disk });
  assert.match(out, /^CATALOG\n\nDISK VOLUME 254\n\n/);
  for (const name of EPISODES) assert.match(out, new RegExp('^ A \\d{3} ' + name + '$', 'm'));
});

test('LOAD replaces the program and RUN name loads and runs it', () => {
  const { out, machine } = session(['10 PRINT "OLD"', 'LOAD CLAY1', 'LIST 10-30'], { disk: Disk });
  assert.match(out, /LIST 10-30\n10 REM \*\*\* THE CASEBOOK OF EDWARD CLAY \*\*\*\n20 REM/);
  assert.strictEqual(machine.state, 'ready');
  const r = session(['RUN "clay2"'], { disk: Disk, keys: ['X'] });
  assert.match(r.out, /CASE 2: MURDER ON THE CRUISE SHIP/);
});

test('a missing file is FILE NOT FOUND and keeps the program', () => {
  const { out, machine } = session(['10 PRINT 1', 'RUN NOPE'], { disk: Disk });
  assert.strictEqual(out, '10 PRINT 1\nRUN NOPE\nFILE NOT FOUND\n');
  assert.deepStrictEqual(machine.lineNumbers, [10]);
});

test('RUN name works from inside a program', () => {
  Disk.add('TESTB', ['10 PRINT "B"']);
  const { out } = session(['10 PRINT "A": RUN TESTB', 'RUN'], { disk: Disk });
  assert.match(out, /RUN\nA\nB\n$/);
});

test('a broken file does not leave half a program behind', () => {
  Disk.add('BROKEN', ['10 PRINT 1', '70000 PRINT 2']);
  const { out, machine } = session(['5 PRINT "KEEP"', 'RUN BROKEN', '20 PRINT 3', 'LIST'], { disk: Disk });
  assert.match(out, /RUN BROKEN\n\?SYNTAX ERROR\n20 PRINT 3\nLIST\n5 PRINT "KEEP"\n20 PRINT 3\n$/);
  assert.deepStrictEqual(machine.lineNumbers, [5, 20]);
});

test('RUN A$ is a syntax error, not a file name', () => {
  const { out } = session(['RUN A$', 'LOAD B$'], { disk: Disk });
  assert.strictEqual(out, 'RUN A$\n?SYNTAX ERROR\nLOAD B$\n?SYNTAX ERROR\n');
});

test('without a disk, disk commands are I/O ERROR', () => {
  const { out } = session(['CATALOG']);
  assert.strictEqual(out, 'CATALOG\nI/O ERROR\n');
});

// ---- エドワード・クレイの事件簿 ----

// 1 話遊ぶ。commands は打つコマンド（INPUT）、GET のキー待ち（タイトル・導入・解決）は何か押す。
const play = (name, commands) => session(['RUN ' + name], {
  disk: Disk, inputs: commands, keys: ['X', 'X', 'X'], maxSteps: 1000000
});

// 話ごとの [物, 人] × 3 か所と、犯人
const CASES = {
  CLAY1: { places: ['STUDY', 'KITCHEN', 'BEDROOM'], things: ['TEA', 'BIN', 'DIARY'], people: ['INSPECTOR', 'PIERRE', 'VIOLET'], culprit: 'PIERRE' },
  CLAY2: { places: ['CABIN', 'BAR', 'BRIDGE'], things: ['GLASS', 'BIN', 'LOGBOOK'], people: ['INSPECTOR', 'MORGAN', 'FLINT'], culprit: 'MORGAN' },
  CLAY3: { places: ['ANNEX', 'KITCHEN', 'OFFICE'], things: ['FLASK', 'BIN', 'LEDGER'], people: ['INSPECTOR', 'HANAKO', 'YAMADA'], culprit: 'HANAKO' }
};

// 3 か所で調べて話を聞き、犯人を名指しする
const solve = (c) => [0, 1, 2].flatMap((i) => [
  ...(i > 0 ? ['GO ' + c.places[i]] : []), 'SEARCH ' + c.things[i], 'TALK ' + c.people[i]
]).concat(['ACCUSE ' + c.culprit]);

for (const name of EPISODES) {
  test(name + ' can be solved', () => {
    const { out, machine } = play(name, solve(CASES[name]));
    assert.match(out, /NEW EVIDENCE! \(6\/6\)/);
    assert.match(out, /CASE CLOSED\.\n/);
    assert.match(out, /-- THE END --\n$/);
    assert.strictEqual(machine.state, 'ready');
  });
}

test('the title shows the series and the agency', () => {
  const { out } = play('CLAY1', []);
  assert.match(out, /THE CASEBOOK OF EDWARD CLAY\n/);
  assert.match(out, /CASE 1: MURDER AT BAKERY MANSION\n/);
  assert.match(out, /PINKTON DETECTIVE AGENCY\n/);
});

test('nouns may be abbreviated and TO / THE are skipped', () => {
  const { out } = play('CLAY1', ['X TEA', 'GO TO THE KIT', 'ASK PI']);
  assert.match(out, /\[ KITCHEN \]/);
  assert.match(out, /PIERRE:\nME\? I KNOW NOTHING\. I BAKE BREAD\./);
});

test('talking after searching gives the second clue', () => {
  const { out } = play('CLAY1', ['TALK', 'SEARCH TEA', 'TALK INSPECTOR']);
  assert.match(out, /INSPECTOR:\nTHE COOK, PIERRE, FOUND HIM AT TEN/);
  assert.match(out, /PIERRE MADE THAT TEA HIMSELF, CLAY\.\n\*\* NEW EVIDENCE! \(2\/6\) \*\*/);
});

test('unknown verbs and nouns get a reply', () => {
  const { out } = play('CLAY1', ['DANCE', 'GO MOON', 'GO STUDY', 'SEARCH DESK', 'TALK VIOLET', 'ACCUSE NOBODY', 'SEARCH']);
  for (const msg of ["I DON'T UNDERSTAND THAT.", 'NO SUCH PLACE.', "YOU'RE ALREADY HERE.",
    'NOTHING UNUSUAL ABOUT THAT.', "THEY'RE NOT HERE.", "WHO'S THAT?", 'SEARCH WHAT?']) {
    assert.ok(out.includes(msg + '\n'), msg);
  }
});

test('accusing the culprit without all the evidence is not enough', () => {
  // 寝室の日記（動機）を見ないで告発しても解決しない
  const { out, machine } = play('CLAY1', solve(CASES.CLAY1).slice(0, 6).concat(['ACCUSE PIERRE']));
  assert.match(out, /PIERRE: AND WHERE IS YOUR PROOF\?\n\.\.\.YOU NEED MORE EVIDENCE\./);
  assert.strictEqual(machine.state, 'input');
});

test('three wrong accusations get you fired', () => {
  const { out, machine } = play('CLAY1', ['ACCUSE HIGGINS', 'ACCUSE VIOLET', 'ACCUSE HIGGINS']);
  assert.match(out, /\(MISTAKES: 2\/3\)/);
  assert.match(out, /THE CHIEF SAYS YOU'RE FIRED\./);
  assert.match(out, /GAME OVER\n$/);
  assert.strictEqual(machine.state, 'ready');
});

test('Marie-Sierra calls every five turns, and once you have enough evidence', () => {
  const { out } = play('CLAY1', ['LOOK', 'LOOK', 'LOOK', 'LOOK', 'LOOK']);
  assert.match(out, /RING RING!\nMARIE-SIERRA \(ON THE PHONE\):\nCLAY\? MARIE-SIERRA\. YOUR EXPENSE/);
  const r = play('CLAY1', ['SEARCH TEA', 'TALK', 'GO KITCHEN', 'SEARCH BIN', 'TALK']);
  assert.doesNotMatch(r.out, /ENOUGH EVIDENCE/);
  const s = play('CLAY1', solve(CASES.CLAY1).slice(0, -1));
  assert.match(s.out, /\(6\/6\) \*\*\n\nRING RING!\nMARIE-SIERRA \(ON THE PHONE\):\nBY MY COUNT YOU HAVE ENOUGH EVIDENCE\./);
});

test('HELP lists the commands and does not use up a turn', () => {
  const { out } = play('CLAY1', ['HELP', 'HELP', 'HELP', 'HELP', 'HELP']);
  assert.match(out, /TYPE A VERB AND A NOUN:/);
  assert.doesNotMatch(out, /RING RING/);
});

// 金太郎飴なので、エンジンは全話まったく同じ。違うのはシナリオ（行 5000〜）だけ。
test('every episode shares the same engine', () => {
  const engine = (name) => Disk.read(name).filter((l) => Number(l.split(' ')[0]) < 5000).join('\n');
  for (const name of EPISODES) assert.strictEqual(engine(name), engine('CLAY1'));
});

test('every line fits Applesoft (239 chars) and every text line fits the 40-column screen', () => {
  for (const name of EPISODES) {
    for (const line of Disk.read(name)) {
      assert.ok(line.length <= 239, name + ': line too long: ' + line);
      for (const item of Parser.dataIn(line.replace(/^\d+\s*/, ''))) {
        for (const part of item.text.split('/')) {
          assert.ok(part.length <= 39, name + ': text too wide: ' + part);
        }
      }
    }
  }
});
