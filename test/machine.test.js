const test = require('node:test');
const assert = require('node:assert');
const { Machine, session, run } = require('./helpers.js');

// 直接モードで 1 行打ったときの出力（echo を除く）
const direct = (line) => {
  const { out } = session([line]);
  return out.slice(line.length + 1);
};

// ---- PRINT ----

test('PRINT "HELLO" prints HELLO', () => {
  assert.strictEqual(direct('PRINT "HELLO"'), 'HELLO\n');
});

test('PRINT with no argument prints a blank line', () => {
  assert.strictEqual(direct('PRINT'), '\n');
});

test('closing quote may be omitted', () => {
  assert.strictEqual(direct('PRINT "HELLO'), 'HELLO\n');
});

test('semicolon joins and suppresses the newline', () => {
  assert.strictEqual(direct('PRINT "A";"B";'), 'AB');
});

test('comma moves to the next 16-column zone', () => {
  assert.strictEqual(direct('PRINT 1,2'), '1               2\n');
});

test('numbers print the Applesoft way', () => {
  assert.strictEqual(direct('PRINT 1/2;" ";-1/4;" ";1/3'), '.5 -.25 .333333333\n');
  assert.strictEqual(direct('PRINT 1E10'), '1E+10\n');
});

test('empty line does nothing', () => {
  assert.strictEqual(direct('   '), '');
});

test('unknown commands are syntax errors', () => {
  assert.strictEqual(direct('HELLO'), '?SYNTAX ERROR\n');
  assert.strictEqual(direct('PRINT ('), '?SYNTAX ERROR\n');
});

// ---- 変数と式 ----

test('arithmetic follows precedence', () => {
  assert.strictEqual(direct('PRINT 1+2*3;" ";(1+2)*3;" ";2^3^2;" ";-2^2;" ";10-4-3'),
    '7 9 64 -4 3\n');
});

test('variables keep their values between lines', () => {
  const { out } = session(['A=6', 'LET B=7', 'PRINT A*B']);
  assert.match(out, /PRINT A\*B\n42\n$/);
});

test('unset variables are 0 or empty', () => {
  assert.strictEqual(direct('PRINT X;"[";X$;"]"'), '0[]\n');
});

test('string variables and concatenation', () => {
  const { out } = session(['N$="MARMELO"', 'PRINT N$+" /\\/"']);
  assert.match(out, /\nMARMELO \/\\\/\n$/);
});

test('comparisons and logic give 1 or 0', () => {
  assert.strictEqual(direct('PRINT 1<2;1>2;1=1;1<>1;"A"<"B";1 AND 0;1 OR 0;NOT 0'),
    '10101011\n');
});

test('type mismatch', () => {
  assert.strictEqual(direct('A="X"'), '?TYPE MISMATCH ERROR\n');
  assert.strictEqual(direct('PRINT 1+"X"'), '?TYPE MISMATCH ERROR\n');
});

test('division by zero', () => {
  assert.strictEqual(direct('PRINT 1/0'), '?DIVISION BY ZERO ERROR\n');
});

test('INT and ABS', () => {
  assert.strictEqual(direct('PRINT INT(3.7);INT(-3.2);ABS(-5)'), '3-45\n');
});

test('RND gives numbers in [0, 1) and RND(0) repeats the last one', () => {
  const { out } = session(['A=RND(1)', 'B=RND(0)', 'PRINT A>=0 AND A<1;A=B']);
  assert.match(out, /\n11\n$/);
});

test('RND with a negative argument reseeds', () => {
  const { out } = session(['A=RND(-7)', 'B=RND(1)', 'A=RND(-7)', 'C=RND(1)', 'PRINT B=C']);
  assert.match(out, /\n1\n$/);
});

// ---- プログラムの保存・LIST・NEW ----

test('numbered lines are stored and LISTed in order', () => {
  const { out } = session(['20 PRINT "B"', '10 PRINT "A"', 'LIST']);
  assert.match(out, /LIST\n10 PRINT "A"\n20 PRINT "B"\n$/);
});

test('re-entering a line replaces it, a bare number deletes it', () => {
  const { out } = session(['10 PRINT 1', '20 PRINT 2', '10 PRINT 3', '20', 'LIST']);
  assert.match(out, /LIST\n10 PRINT 3\n$/);
});

test('LIST with a range', () => {
  const lines = ['10 REM A', '20 REM B', '30 REM C', '40 REM D'];
  assert.match(session(lines.concat(['LIST 20-30'])).out, /LIST 20-30\n20 REM B\n30 REM C\n$/);
  assert.match(session(lines.concat(['LIST 30'])).out, /LIST 30\n30 REM C\n$/);
  assert.match(session(lines.concat(['LIST -20'])).out, /LIST -20\n10 REM A\n20 REM B\n$/);
  assert.match(session(lines.concat(['LIST 30-'])).out, /LIST 30-\n30 REM C\n40 REM D\n$/);
});

test('NEW clears the program and variables', () => {
  const { out } = session(['10 PRINT 1', 'A=5', 'NEW', 'LIST', 'PRINT A']);
  assert.match(out, /NEW\nLIST\nPRINT A\n0\n$/);
});

test('line numbers above 63999 are rejected', () => {
  assert.strictEqual(direct('64000 PRINT'), '?SYNTAX ERROR\n');
});

// ---- RUN ----

test('RUN runs the program from the first line', () => {
  assert.strictEqual(run(['10 PRINT "HELLO"', '20 PRINT "WORLD"']), 'HELLO\nWORLD\n');
});

test('RUN clears variables', () => {
  const { out } = session(['10 PRINT A', 'A=5', 'RUN']);
  assert.match(out, /RUN\n0\n$/);
});

test('RUN with a line number starts there', () => {
  const { out } = session(['10 PRINT 1', '20 PRINT 2', 'RUN 20']);
  assert.match(out, /RUN 20\n2\n$/);
});

test('END stops the program', () => {
  assert.strictEqual(run(['10 PRINT 1', '20 END', '30 PRINT 2']), '1\n');
});

test('multiple statements on a line', () => {
  assert.strictEqual(run(['10 A=1: B=2: PRINT A+B']), '3\n');
});

test('runtime errors report the line number', () => {
  assert.strictEqual(run(['10 PRINT 1', '20 PRINT 1/0']), '1\n?DIVISION BY ZERO ERROR IN 20\n');
});

test('syntax errors are found when the line runs', () => {
  assert.strictEqual(run(['10 PRINT "OK"', '20 PRINT (']), 'OK\n?SYNTAX ERROR IN 20\n');
});

// ---- GOTO / IF ----

test('GOTO jumps', () => {
  assert.strictEqual(run(['10 GOTO 30', '20 PRINT "NO"', '30 PRINT "YES"']), 'YES\n');
});

test('GOTO to a missing line', () => {
  assert.strictEqual(run(['10 GOTO 99']), "?UNDEF'D STATEMENT ERROR IN 10\n");
});

test('IF THEN with a statement', () => {
  assert.strictEqual(run(['10 A=5', '20 IF A>3 THEN PRINT "BIG"', '30 IF A<3 THEN PRINT "SMALL"']),
    'BIG\n');
});

test('IF THEN with a line number, and IF GOTO', () => {
  assert.strictEqual(
    run(['10 IF 1 THEN 30', '20 PRINT "NO"', '30 IF 1 GOTO 50', '40 PRINT "NO"', '50 PRINT "OK"']),
    'OK\n');
});

test('a false IF skips the rest of the line', () => {
  assert.strictEqual(run(['10 IF 0 THEN PRINT "A": PRINT "B"', '20 PRINT "C"']), 'C\n');
});

test('IF works on strings', () => {
  assert.strictEqual(run(['10 A$="Y"', '20 IF A$="Y" THEN PRINT "YES"']), 'YES\n');
});

// ---- FOR / NEXT ----

test('FOR NEXT counts', () => {
  assert.strictEqual(run(['10 FOR I=1 TO 3', '20 PRINT I', '30 NEXT I']), '1\n2\n3\n');
});

test('FOR with STEP, counting down', () => {
  assert.strictEqual(run(['10 FOR I=10 TO 1 STEP -3: PRINT I;" ";: NEXT']), '10 7 4 1 ');
});

test('FOR runs the body at least once (Applesoft)', () => {
  assert.strictEqual(run(['10 FOR I=5 TO 1: PRINT I: NEXT', '20 PRINT I']), '5\n6\n');
});

test('nested loops and NEXT J,I', () => {
  assert.strictEqual(run(['10 FOR I=1 TO 2: FOR J=1 TO 2', '20 PRINT I;J;" ";', '30 NEXT J,I']),
    '11 12 21 22 ');
});

test('NEXT without FOR', () => {
  assert.strictEqual(run(['10 NEXT']), '?NEXT WITHOUT FOR ERROR IN 10\n');
});

test('FOR loops work in direct mode too', () => {
  assert.strictEqual(direct('FOR I=1 TO 3: PRINT I;: NEXT'), '123');
});

// ---- INPUT ----

test('INPUT reads a number', () => {
  assert.strictEqual(run(['10 INPUT A', '20 PRINT A*2'], { inputs: ['21'] }), '?21\n42\n');
});

test('INPUT with a prompt string shows no question mark', () => {
  const out = run(['10 INPUT "NAME";N$', '20 PRINT "HI ";N$'], { inputs: ['RIHINE'] });
  assert.strictEqual(out, 'NAMERIHINE\nHI RIHINE\n');
});

test('INPUT asks again when a number is not a number', () => {
  const out = run(['10 INPUT A', '20 PRINT A'], { inputs: ['X', '5'] });
  assert.strictEqual(out, '?X\n?REENTER\n?5\n5\n');
});

test('INPUT with several variables', () => {
  assert.strictEqual(run(['10 INPUT A,B', '20 PRINT A+B'], { inputs: ['1,2'] }), '?1,2\n3\n');
  assert.strictEqual(run(['10 INPUT A,B', '20 PRINT A+B'], { inputs: ['1', '2'] }), '?1\n??2\n3\n');
  assert.strictEqual(run(['10 INPUT A', '20 PRINT A'], { inputs: ['1,2'] }),
    '?1,2\n?EXTRA IGNORED\n1\n');
});

test('INPUT is not allowed in direct mode', () => {
  assert.strictEqual(direct('INPUT A'), '?ILLEGAL DIRECT ERROR\n');
});

// ---- 実行の制御 ----

test('step() runs a limited number of statements so the screen never freezes', () => {
  const m = new Machine({ write: () => {} });
  m.enter('10 GOTO 10');
  m.enter('RUN');
  assert.strictEqual(m.step(1000), 'running');
  assert.strictEqual(m.step(1000), 'running');
});

test('interrupt() breaks with the line number', () => {
  let out = '';
  const m = new Machine({ write: (s) => { out += s; } });
  m.enter('10 GOTO 10');
  m.enter('RUN');
  m.step(50);
  m.interrupt();
  assert.strictEqual(m.state, 'ready');
  assert.strictEqual(out, 'BREAK IN 10\n');
});

// ---- 数当てゲーム ----

const GUESS = [
  '10 REM *** KAZUATE ***',
  '20 N=INT(RND(1)*100)+1',
  '30 T=0',
  '40 PRINT "1-100 NO KAZU WO ATETE NE"',
  '50 INPUT "KAZU? ";G',
  '60 T=T+1',
  '70 IF G<N THEN PRINT "MOTTO OOKII": GOTO 50',
  '80 IF G>N THEN PRINT "MOTTO CHIISAI": GOTO 50',
  '90 PRINT "ATARI! ";T;" KAI DE ATETA"',
  '100 FOR I=1 TO 3: PRINT "*";: NEXT I: PRINT'
];

test('a number guessing game can be written and played', () => {
  const out = run(GUESS, { random: () => 0.42, inputs: ['50', '25', '43'] });
  assert.strictEqual(out, [
    '1-100 NO KAZU WO ATETE NE',
    'KAZU? 50',
    'MOTTO CHIISAI',
    'KAZU? 25',
    'MOTTO OOKII',
    'KAZU? 43',
    'ATARI! 3 KAI DE ATETA',
    '***',
    ''
  ].join('\n'));
});

// ---- レビューで見つかった細かい点 ----

test('numbers that round up to 10 digits switch to E notation', () => {
  assert.strictEqual(direct('PRINT 999999999.7'), '1E+09\n');
});

test('a fractional line number is a syntax error', () => {
  const { out } = session(['10.5 PRINT 1', 'LIST']);
  assert.strictEqual(out, '10.5 PRINT 1\n?SYNTAX ERROR\nLIST\n');
});

test('zero to a negative power is division by zero', () => {
  assert.strictEqual(direct('PRINT 0^-1'), '?DIVISION BY ZERO ERROR\n');
});

test('NOT binds looser than comparisons and arithmetic (deliberately unlike Applesoft)', () => {
  assert.strictEqual(direct('PRINT NOT 1 + 1'), '0\n');
  assert.strictEqual(direct('X=3: PRINT NOT X = 5'), '1\n');
});

test('functions check argument count and type', () => {
  assert.strictEqual(direct('PRINT INT()'), '?SYNTAX ERROR\n');
  assert.strictEqual(direct('PRINT INT(1,2)'), '?SYNTAX ERROR\n');
  assert.strictEqual(direct('PRINT INT("A")'), '?TYPE MISMATCH ERROR\n');
});

test('the function table supports optional and string arguments', () => {
  const { FUNCTIONS } = require('../js/basic/machine.js');
  FUNCTIONS.TESTMID$ = {
    args: ['str', 'num', 'num'], min: 2,
    fn: (s, start, len) => s.substr(start - 1, len === undefined ? s.length : len)
  };
  try {
    assert.strictEqual(direct('PRINT TESTMID$("MARMELO",2);" ";TESTMID$("MARMELO",2,3)'), 'ARMELO ARM\n');
  } finally {
    delete FUNCTIONS.TESTMID$;
  }
});
