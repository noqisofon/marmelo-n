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

// ---- GOSUB / RETURN ----

test('GOSUB runs a subroutine and RETURN comes back', () => {
  assert.strictEqual(
    run(['10 GOSUB 100', '20 PRINT "B"', '30 END', '100 PRINT "A"', '110 RETURN']),
    'A\nB\n');
});

test('RETURN continues after the GOSUB on the same line', () => {
  assert.strictEqual(
    run(['10 GOSUB 100: PRINT "B": GOSUB 100: END', '100 PRINT "A";: RETURN']),
    'AB\nA');
});

test('IF THEN GOSUB', () => {
  assert.strictEqual(
    run(['10 FOR I=1 TO 4: IF I=2 OR I=4 THEN GOSUB 100', '20 NEXT: END', '100 PRINT I;: RETURN']),
    '24');
});

test('nested and recursive GOSUB', () => {
  assert.strictEqual(
    run(['10 N=3: GOSUB 100: END', '100 PRINT N;: IF N=0 THEN RETURN', '110 N=N-1: GOSUB 100: RETURN']),
    '3210');
});

test('RETURN without GOSUB', () => {
  assert.strictEqual(run(['10 RETURN']), '?RETURN WITHOUT GOSUB ERROR IN 10\n');
});

test('GOSUB to a missing line', () => {
  assert.strictEqual(run(['10 GOSUB 99']), "?UNDEF'D STATEMENT ERROR IN 10\n");
});

test('runaway GOSUB runs out of memory', () => {
  assert.strictEqual(run(['10 GOSUB 10']), '?OUT OF MEMORY ERROR IN 10\n');
});

test('RETURN drops FOR loops left open inside the subroutine', () => {
  assert.strictEqual(
    run(['10 FOR I=1 TO 2: GOSUB 100: NEXT I: END', '100 FOR J=1 TO 9: RETURN']),
    '');
  assert.strictEqual(
    run(['10 GOSUB 100: NEXT', '100 FOR J=1 TO 9: RETURN']),
    '?NEXT WITHOUT FOR ERROR IN 10\n');
});

test('NEXT inside a subroutine cannot see the caller\'s FOR (Applesoft)', () => {
  assert.strictEqual(
    run(['10 FOR I=1 TO 2: GOSUB 100', '100 NEXT I']),
    '?NEXT WITHOUT FOR ERROR IN 100\n');
});

test('GOSUB works in direct mode', () => {
  const { out } = session(['100 PRINT "SUB": RETURN', 'GOSUB 100: PRINT "BACK"']);
  assert.match(out, /\nSUB\nBACK\n$/);
});

test('RUN forgets pending RETURNs', () => {
  const { out } = session(['10 GOSUB 100', '100 END', 'RUN', '100 RETURN', 'RUN 100']);
  assert.match(out, /RUN 100\n\?RETURN WITHOUT GOSUB ERROR IN 100\n$/);
});

// ---- DIM / 配列 ----

test('DIM makes an array from 0 to N', () => {
  assert.strictEqual(
    run(['10 DIM A(3)', '20 FOR I=0 TO 3: A(I)=I*I: NEXT', '30 FOR I=3 TO 0 STEP -1: PRINT A(I);" ";: NEXT']),
    '9 4 1 0 ');
});

test('arrays start as 0 or empty strings', () => {
  assert.strictEqual(direct('DIM A(2),B$(2): PRINT A(1);"[";B$(1);"]"'), '0[]\n');
});

test('two-dimensional and string arrays', () => {
  assert.strictEqual(
    run(['10 DIM B(2,3), N$(2)', '20 B(1,2)=12: B(2,1)=21: LET N$(2)="MARMELO"',
      '30 PRINT B(1,2);B(2,1);B(2,2);N$(2)']),
    '12210MARMELO\n');
});

test('an array and a plain variable with the same name are different', () => {
  assert.strictEqual(direct('A=1: A(1)=2: PRINT A;A(1)'), '12\n');
});

test('subscripts are truncated', () => {
  assert.strictEqual(direct('A(2)=5: PRINT A(2.9)'), '5\n');
});

test('arrays used without DIM go up to 10 (Applesoft)', () => {
  assert.strictEqual(direct('A(10)=1: PRINT A(10)'), '1\n');
  assert.strictEqual(direct('B(1,10)=1: PRINT B(1,10)'), '1\n');
  assert.strictEqual(direct('A(11)=1'), '?BAD SUBSCRIPT ERROR\n');
});

test('subscript out of range', () => {
  assert.strictEqual(run(['10 DIM A(5)', '20 PRINT A(6)']), '?BAD SUBSCRIPT ERROR IN 20\n');
  assert.strictEqual(run(['10 DIM A(5)', '20 PRINT A(1,1)']), '?BAD SUBSCRIPT ERROR IN 20\n');
});

test('negative subscripts are illegal quantities', () => {
  assert.strictEqual(direct('PRINT A(-1)'), '?ILLEGAL QUANTITY ERROR\n');
  assert.strictEqual(direct('DIM A(-1)'), '?ILLEGAL QUANTITY ERROR\n');
});

test('DIM twice is an error, also after automatic DIM', () => {
  assert.strictEqual(run(['10 DIM A(5)', '20 DIM A(5)']), "?REDIM'D ARRAY ERROR IN 20\n");
  assert.strictEqual(run(['10 A(1)=1', '20 DIM A(5)']), "?REDIM'D ARRAY ERROR IN 20\n");
});

test('huge arrays run out of memory', () => {
  assert.strictEqual(direct('DIM A(30000,30000)'), '?OUT OF MEMORY ERROR\n');
});

test('array type mismatch', () => {
  assert.strictEqual(direct('A(1)="X"'), '?TYPE MISMATCH ERROR\n');
  assert.strictEqual(direct('A$(1)=1'), '?TYPE MISMATCH ERROR\n');
});

test('functions cannot be assigned to', () => {
  assert.strictEqual(direct('INT(1)=5'), '?SYNTAX ERROR\n');
});

test('RUN clears arrays', () => {
  const { out } = session(['10 DIM A(5): PRINT A(1)', 'A(1)=7', 'RUN']);
  assert.match(out, /RUN\n0\n$/);
});

test('INPUT into array elements', () => {
  assert.strictEqual(
    run(['10 FOR I=1 TO 2: INPUT A(I): NEXT', '20 PRINT A(1)+A(2)'], { inputs: ['3', '4'] }),
    '?3\n?4\n7\n');
  assert.strictEqual(
    run(['10 DIM A(1)', '20 INPUT A(5)'], { inputs: ['3'] }),
    '?3\n?BAD SUBSCRIPT ERROR IN 20\n');
});

test('a small program with GOSUB and arrays', () => {
  const program = [
    '10 DIM S(4)',
    '20 FOR I=1 TO 4: S(I)=INT(RND(1)*6)+1: NEXT',
    '30 GOSUB 100',
    '40 PRINT "TOTAL ";T',
    '50 END',
    '100 REM *** GOKEI ***',
    '110 T=0: FOR I=1 TO 4: T=T+S(I): NEXT',
    '120 RETURN'
  ];
  assert.strictEqual(run(program, { random: () => 0.5 }), 'TOTAL 16\n');
});

test('function names cannot be DIMmed', () => {
  assert.strictEqual(direct('DIM INT(5)'), '?SYNTAX ERROR\n');
  assert.strictEqual(direct('DIM A(1),RND(2): PRINT A(1)'), '?SYNTAX ERROR\n');
});

test('INPUT into a function name fails before asking', () => {
  assert.strictEqual(run(['10 INPUT INT(1)'], { inputs: ['5'] }), '?SYNTAX ERROR IN 10\n');
  assert.strictEqual(run(['10 LET INT(1)=5']), '?SYNTAX ERROR IN 10\n');
});

// ---- ON X GOTO / GOSUB ----

const ON_TARGETS = ['100 PRINT "A": END', '200 PRINT "B": END', '300 PRINT "C": END'];

test('ON X GOTO picks the X-th line', () => {
  assert.strictEqual(run(['10 X=1: ON X GOTO 100,200,300'].concat(ON_TARGETS)), 'A\n');
  assert.strictEqual(run(['10 X=2: ON X GOTO 100,200,300'].concat(ON_TARGETS)), 'B\n');
  assert.strictEqual(run(['10 X=3: ON X GOTO 100,200,300'].concat(ON_TARGETS)), 'C\n');
});

test('ON truncates X toward zero', () => {
  assert.strictEqual(run(['10 ON 2.9 GOTO 100,200,300'].concat(ON_TARGETS)), 'B\n');
  assert.strictEqual(run(['10 ON 1+1 GOTO 100,200,300'].concat(ON_TARGETS)), 'B\n');
});

test('ON with 0 or too large X goes on to the next statement', () => {
  const prog = (x) => ['10 ON ' + x + ' GOTO 100,200: PRINT "NEXT"', '20 PRINT "LINE 20": END'].concat(ON_TARGETS);
  assert.strictEqual(run(prog('0')), 'NEXT\nLINE 20\n');
  assert.strictEqual(run(prog('0.5')), 'NEXT\nLINE 20\n');
  assert.strictEqual(run(prog('3')), 'NEXT\nLINE 20\n');
  assert.strictEqual(run(prog('255')), 'NEXT\nLINE 20\n');
});

test('ON with negative or over 255 X is an illegal quantity', () => {
  assert.strictEqual(run(['10 ON -1 GOTO 100'].concat(ON_TARGETS)), '?ILLEGAL QUANTITY ERROR IN 10\n');
  assert.strictEqual(run(['10 ON 256 GOTO 100'].concat(ON_TARGETS)), '?ILLEGAL QUANTITY ERROR IN 10\n');
  assert.strictEqual(run(['10 ON 256 GOSUB 100'].concat(ON_TARGETS)), '?ILLEGAL QUANTITY ERROR IN 10\n');
});

test('ON with a string is a type mismatch', () => {
  assert.strictEqual(run(['10 ON "A" GOTO 100'].concat(ON_TARGETS)), '?TYPE MISMATCH ERROR IN 10\n');
});

test('ON X GOTO to a missing line', () => {
  assert.strictEqual(run(['10 ON 2 GOTO 100,999'].concat(ON_TARGETS)), "?UNDEF'D STATEMENT ERROR IN 10\n");
});

test('ON X GOSUB returns to the statement after ON', () => {
  assert.strictEqual(
    run([
      '10 FOR I=0 TO 3: ON I GOSUB 100,200,300: PRINT "/";: NEXT: END',
      '100 PRINT "A";: RETURN', '200 PRINT "B";: RETURN', '300 PRINT "C";: RETURN'
    ]),
    '/A/B/C/');
});

test('ON X GOSUB that is not taken pushes nothing', () => {
  assert.strictEqual(run(['10 ON 0 GOSUB 100: RETURN', '100 END']), '?RETURN WITHOUT GOSUB ERROR IN 10\n');
});

test('ON after IF THEN', () => {
  assert.strictEqual(run(['10 X=3: IF X>1 THEN ON X-1 GOTO 100,200', '20 PRINT "NO"'].concat(ON_TARGETS)), 'B\n');
});

test('ON syntax errors', () => {
  for (const line of ['10 ON 1', '10 ON 1 GOTO', '10 ON 1 GOTO 100,', '10 ON 1 PRINT 100', '10 ON GOTO 100', '10 ON 1 GOTO 100,X']) {
    assert.strictEqual(run([line].concat(ON_TARGETS)), '?SYNTAX ERROR IN 10\n', line);
  }
});

test('ON works in direct mode', () => {
  assert.strictEqual(direct('ON 2 GOTO 10,20'), "?UNDEF'D STATEMENT ERROR\n");
  const { out } = session(['100 PRINT "SUB": RETURN', 'ON 1 GOSUB 100: PRINT "BACK"']);
  assert.match(out, /SUB\nBACK\n/);
});

test('LIST shows ON as typed', () => {
  const { out } = session(['10 ON X GOSUB 100,200', 'LIST']);
  assert.match(out, /LIST\n10 ON X GOSUB 100,200\n/);
});

test('names that start with ON are still variables', () => {
  assert.strictEqual(run(['10 ONE=2: ON ONE GOTO 100,200'].concat(ON_TARGETS)), 'B\n');
});

// ---- 文字列関数 ----

test('LEN counts characters', () => {
  assert.strictEqual(direct('PRINT LEN("HELLO");LEN("")'), '50\n');
});

test('LEFT$, RIGHT$ and MID$ cut strings', () => {
  assert.strictEqual(direct('A$="MARMELO":PRINT LEFT$(A$,3);"/";RIGHT$(A$,4);"/";MID$(A$,2,3);"/";MID$(A$,5)'),
    'MAR/MELO/ARM/ELO\n');
});

test('substring lengths past the end are clipped, 0 gives an empty string', () => {
  assert.strictEqual(direct('PRINT LEFT$("AB",10);RIGHT$("AB",10);"[";MID$("AB",5);LEFT$("AB",0);RIGHT$("AB",0);MID$("AB",1,0);"]"'),
    'ABAB[]\n');
});

test('substring counts are truncated', () => {
  assert.strictEqual(direct('PRINT LEFT$("ABCD",2.9);MID$("ABCD",2.5,1.9)'), 'ABB\n');
});

test('bad substring counts are ILLEGAL QUANTITY', () => {
  for (const expr of ['LEFT$("A",-1)', 'LEFT$("A",256)', 'RIGHT$("A",-1)', 'MID$("A",0)', 'MID$("A",256)', 'MID$("A",1,-1)']) {
    assert.strictEqual(direct('PRINT ' + expr), '?ILLEGAL QUANTITY ERROR\n', expr);
  }
});

test('MID$ needs 2 or 3 arguments', () => {
  assert.strictEqual(direct('PRINT MID$("A")'), '?SYNTAX ERROR\n');
  assert.strictEqual(direct('PRINT MID$("A",1,1,1)'), '?SYNTAX ERROR\n');
});

test('STR$ formats like PRINT, without a leading space', () => {
  assert.strictEqual(direct('PRINT "[";STR$(5);"][";STR$(-1/4);"][";STR$(1E10);"]"'), '[5][-.25][1E+10]\n');
});

test('VAL reads the leading number', () => {
  assert.strictEqual(direct('PRINT VAL("12");" ";VAL("-3.5E2");" ";VAL("12ABC");" ";VAL("ABC");" ";VAL("")'),
    '12 -350 12 0 0\n');
  assert.strictEqual(direct('PRINT VAL(" 1 2 ");" ";VAL(".5");" ";VAL("1.2.3");" ";VAL("+7")'), '12 .5 1.2 7\n');
});

test('VAL of a huge number overflows', () => {
  assert.strictEqual(direct('PRINT VAL("1E999")'), '?OVERFLOW ERROR\n');
});

test('CHR$ and ASC convert between characters and codes', () => {
  assert.strictEqual(direct('PRINT CHR$(65);CHR$(66.7);ASC("A");ASC("ABC")'), 'AB6565\n');
  assert.strictEqual(direct('PRINT ASC(CHR$(200))'), '200\n');
});

test('ASC of an empty string and bad CHR$ codes are ILLEGAL QUANTITY', () => {
  assert.strictEqual(direct('PRINT ASC("")'), '?ILLEGAL QUANTITY ERROR\n');
  assert.strictEqual(direct('PRINT CHR$(256)'), '?ILLEGAL QUANTITY ERROR\n');
  assert.strictEqual(direct('PRINT CHR$(-1)'), '?ILLEGAL QUANTITY ERROR\n');
});

test('printing CHR$ codes works like the Apple II screen', () => {
  // 128 以上は上位ビットを落とす、13 は改行、そのほかの制御文字は出ない
  assert.strictEqual(direct('PRINT CHR$(193);"X";CHR$(13);"Y";CHR$(1);"Z"'), 'AX\nYZ\n');
});

test('CHR$(7) rings the bell', () => {
  let rang = 0;
  const m = new Machine({ write: () => {}, bell: () => { rang++; } });
  m.enter('PRINT CHR$(7);CHR$(135)');
  while (m.state === 'running') m.step(100);
  assert.strictEqual(rang, 2);
});

test('string functions check argument types', () => {
  assert.strictEqual(direct('PRINT LEN(1)'), '?TYPE MISMATCH ERROR\n');
  assert.strictEqual(direct('PRINT LEFT$(1,1)'), '?TYPE MISMATCH ERROR\n');
  assert.strictEqual(direct('PRINT LEFT$("A","B")'), '?TYPE MISMATCH ERROR\n');
  assert.strictEqual(direct('PRINT STR$("A")'), '?TYPE MISMATCH ERROR\n');
  assert.strictEqual(direct('A=LEFT$("A",1)'), '?TYPE MISMATCH ERROR\n');
});

test('string function names cannot be arrays', () => {
  assert.strictEqual(direct('DIM LEN(5)'), '?SYNTAX ERROR\n');
  assert.strictEqual(direct('LEFT$(1)="A"'), '?SYNTAX ERROR\n');
});

test('strings longer than 255 characters are STRING TOO LONG', () => {
  const { out } = session([
    '10 A$="X"',
    '20 FOR I=1 TO 300',
    '30 A$=A$+"X"',
    '40 NEXT',
    'RUN',
    'PRINT LEN(A$)'
  ]);
  assert.match(out, /\?STRING TOO LONG ERROR IN 30\n/);
  assert.match(out, /PRINT LEN\(A\$\)\n255\n/);
});

test('a program that reverses a string', () => {
  assert.strictEqual(run([
    '10 A$="MARMELO":B$=""',
    '20 FOR I=LEN(A$) TO 1 STEP -1',
    '30 B$=B$+MID$(A$,I,1)',
    '40 NEXT',
    '50 PRINT B$'
  ]), 'OLEMRAM\n');
});

test('string literals longer than 255 characters are STRING TOO LONG', () => {
  assert.strictEqual(direct('A$="' + 'X'.repeat(256) + '"'), '?STRING TOO LONG ERROR\n');
  assert.strictEqual(direct('PRINT LEN("' + 'X'.repeat(255) + '")'), '255\n');
});

test('INPUT of more than 255 characters is STRING TOO LONG', () => {
  const out = run(['10 INPUT A$', '20 PRINT LEN(A$)'], { inputs: ['X'.repeat(300)] });
  assert.match(out, /\?STRING TOO LONG ERROR IN 10\n/);
});

test('text before CHR$(7) is written before the bell rings', () => {
  const events = [];
  const m = new Machine({ write: (s) => events.push(s), bell: () => events.push('<BELL>') });
  m.enter('PRINT "HELLO";CHR$(7);"!"');
  while (m.state === 'running') m.step(100);
  assert.deepStrictEqual(events.join('|'), 'HELLO|<BELL>|!|\n');
});

// ---- ELSE（1 行の IF … THEN … ELSE …、GW-BASIC 風）----

test('IF THEN ELSE runs one side', () => {
  assert.strictEqual(direct('IF 1 THEN PRINT "A" ELSE PRINT "B"'), 'A\n');
  assert.strictEqual(direct('IF 0 THEN PRINT "A" ELSE PRINT "B"'), 'B\n');
});

test('each side runs up to ELSE or the end of the line', () => {
  assert.strictEqual(direct('IF 1 THEN PRINT "A": PRINT "B" ELSE PRINT "C": PRINT "D"'), 'A\nB\n');
  assert.strictEqual(direct('IF 0 THEN PRINT "A": PRINT "B" ELSE PRINT "C": PRINT "D"'), 'C\nD\n');
});

test('a colon before ELSE is allowed', () => {
  assert.strictEqual(direct('IF 0 THEN PRINT "A": ELSE PRINT "B"'), 'B\n');
});

test('ELSE with a line number jumps there', () => {
  const prog = (x) => ['10 X=' + x, '20 IF X THEN 100 ELSE 200', '100 PRINT "A": END', '200 PRINT "B"'];
  assert.strictEqual(run(prog(1)), 'A\n');
  assert.strictEqual(run(prog(0)), 'B\n');
  assert.strictEqual(run(['10 IF 0 GOTO 100 ELSE 200', '100 PRINT "A": END', '200 PRINT "B"']), 'B\n');
});

test('ELSE pairs with the nearest IF that has no ELSE yet', () => {
  const line = (a, b) => 'A=' + a + ':B=' + b +
    ':IF A THEN IF B THEN PRINT "AB" ELSE PRINT "A" ELSE PRINT "NONE"';
  const show = (l) => direct(l);
  assert.strictEqual(show(line(1, 1)), 'AB\n');
  assert.strictEqual(show(line(1, 0)), 'A\n');
  assert.strictEqual(show(line(0, 1)), 'NONE\n');
  // ELSE が 1 つなら内側の IF のもの。外側が偽なら何もしない
  assert.strictEqual(show('IF 0 THEN IF 1 THEN PRINT "X" ELSE PRINT "Y"'), '');
});

test('ELSE IF chains', () => {
  const prog = (x) => [
    '10 X=' + x,
    '20 IF X=1 THEN PRINT "ONE" ELSE IF X=2 THEN PRINT "TWO" ELSE PRINT "MANY"'
  ];
  assert.strictEqual(run(prog(1)), 'ONE\n');
  assert.strictEqual(run(prog(2)), 'TWO\n');
  assert.strictEqual(run(prog(3)), 'MANY\n');
});

test('ELSE without an IF, or with nothing after it, is a syntax error', () => {
  assert.strictEqual(direct('PRINT 1 ELSE PRINT 2'), '?SYNTAX ERROR\n');
  // 行の頭の ELSE はブロック IF の ELSE で、直接モードでは使えない
  assert.strictEqual(direct('ELSE PRINT 2'), '?ILLEGAL DIRECT ERROR\n');
  assert.strictEqual(direct('IF 1 THEN PRINT 1 ELSE'), '?SYNTAX ERROR\n');
  assert.strictEqual(direct('IF 1 THEN PRINT 1 ELSE PRINT 2 ELSE PRINT 3'), '?SYNTAX ERROR\n');
  assert.strictEqual(direct('IF 1 THEN ELSE PRINT 2'), '?SYNTAX ERROR\n');
});

test('old-style IF without ELSE still skips the rest of the line', () => {
  assert.strictEqual(direct('IF 0 THEN PRINT "A": PRINT "B"'), '');
});

// ---- WHILE … WEND（GW-BASIC 風）----

test('WHILE repeats while the condition is true', () => {
  assert.strictEqual(run([
    '10 I=1',
    '20 WHILE I<=3',
    '30 PRINT I;',
    '40 I=I+1',
    '50 WEND',
    '60 PRINT " DONE"'
  ]), '123 DONE\n');
});

test('a false WHILE skips to after its WEND', () => {
  assert.strictEqual(run(['10 WHILE 0', '20 PRINT "NO"', '30 WEND: PRINT "AFTER"']), 'AFTER\n');
});

test('WHILE loops nest', () => {
  assert.strictEqual(run([
    '10 I=0',
    '20 WHILE I<2',
    '30 J=0',
    '40 WHILE J<2: PRINT I;J;" ";: J=J+1: WEND',
    '50 I=I+1',
    '60 WEND'
  ]), '00 01 10 11 ');
});

test('a false WHILE skips over nested loops', () => {
  assert.strictEqual(run([
    '10 WHILE 0',
    '20 WHILE 1: PRINT "IN": WEND',
    '30 WEND',
    '40 PRINT "OUT"'
  ]), 'OUT\n');
});

test('WHILE works on one line in direct mode', () => {
  assert.strictEqual(direct('I=0: WHILE I<3: PRINT I;: I=I+1: WEND: PRINT'), '012\n');
});

test('WHILE accepts a string condition', () => {
  assert.strictEqual(direct('A$="XXX": WHILE A$<>"": PRINT A$: A$=MID$(A$,2): WEND'), 'XXX\nXX\nX\n');
});

test('WHILE without WEND and WEND without WHILE', () => {
  assert.strictEqual(run(['10 WHILE 0', '20 PRINT 1']), '?WHILE WITHOUT WEND ERROR IN 10\n');
  assert.strictEqual(run(['10 PRINT 1', '20 WEND']), '1\n?WEND WITHOUT WHILE ERROR IN 20\n');
  assert.strictEqual(direct('WHILE 0: PRINT 1'), '?WHILE WITHOUT WEND ERROR\n');
});

test('a false WHILE silently skips broken lines, unless they mention WHILE or WEND', () => {
  assert.strictEqual(run(['10 WHILE 0', '20 FOO BAR', '30 WEND', '40 PRINT "OK"']), 'OK\n');
  assert.strictEqual(run(['10 WHILE 0', '20 WEND FOO', '30 WEND']), '?SYNTAX ERROR IN 20\n');
});

test('GOTO back into a WHILE does not pile up loops', () => {
  const { machine } = session([
    '10 N=0',
    '20 WHILE 1',
    '30 N=N+1: IF N<50 THEN 20',
    '40 END',
    'RUN'
  ]);
  assert.strictEqual(machine.whileStack.length, 1);
});

test('RETURN drops loops started in the subroutine', () => {
  assert.strictEqual(run([
    '10 GOSUB 100: PRINT "BACK"',
    '20 WEND',
    '100 WHILE 1: RETURN'
  ]), 'BACK\n?WEND WITHOUT WHILE ERROR IN 20\n');
});

test('WEND inside a subroutine does not see outer loops', () => {
  assert.strictEqual(run([
    '10 WHILE 1: GOSUB 100',
    '20 WEND',
    '100 WEND'
  ]), '?WEND WITHOUT WHILE ERROR IN 100\n');
});

test('WHILE and ELSE together: a guessing game loop', () => {
  assert.strictEqual(run([
    '10 N=42: G=0',
    '20 WHILE G<>N',
    '30 INPUT "? ";G',
    '40 IF G<N THEN PRINT "UP" ELSE IF G>N THEN PRINT "DOWN" ELSE PRINT "HIT"',
    '50 WEND'
  ], { inputs: ['10', '50', '42'] }), '? 10\nUP\n? 50\nDOWN\n? 42\nHIT\n');
});

test('LIST shows WHILE and ELSE as typed', () => {
  const { out } = session(['10 WHILE X<3: X=X+1: WEND', '20 IF X THEN 30 ELSE 40', 'LIST']);
  assert.match(out, /LIST\n10 WHILE X<3: X=X\+1: WEND\n20 IF X THEN 30 ELSE 40\n$/);
});

test('leaving an inner WHILE with GOTO does not confuse the outer WEND', () => {
  assert.strictEqual(run([
    '10 J=0',
    '20 WHILE J<2',
    '30 J=J+1: I=0',
    '40 WHILE 1',
    '50 I=I+1: IF I=2 THEN 70',
    '60 WEND',
    '70 PRINT "J";J',
    '80 WEND',
    '90 PRINT "END"'
  ]), 'J1\nJ2\nEND\n');
});

test('WEND goes back to the WHILE it is written with, not the latest one', () => {
  const { out, machine } = session([
    '10 N=0',
    '20 WHILE N<3',
    '30 N=N+1',
    '40 WHILE 1: GOTO 60: WEND',
    '60 WEND',
    '70 PRINT N',
    'RUN'
  ]);
  assert.match(out, /RUN\n3\n$/);
  assert.strictEqual(machine.whileStack.length, 0);
});

test('WEND whose WHILE never ran is WEND WITHOUT WHILE', () => {
  assert.strictEqual(run(['10 GOTO 30', '20 WHILE 1', '30 WEND']), '?WEND WITHOUT WHILE ERROR IN 30\n');
});

test('editing a line re-pairs WEND with WHILE', () => {
  const { out } = session([
    '10 I=0',
    '20 WHILE I<2: I=I+1',
    '30 PRINT I;: WEND',
    'RUN',
    '20 PRINT "A";: WHILE I<2: I=I+1',
    'RUN'
  ]);
  assert.match(out, /RUN\nA12$/);
});

// ---- ブロック IF（IF … THEN / ELSEIF / ELSE / END IF、QuickBASIC 風）----

const sign = (x) => run([
  '10 X=' + x,
  '20 IF X>0 THEN',
  '30   PRINT "PLUS"',
  '40 ELSEIF X<0 THEN',
  '50   PRINT "MINUS"',
  '60 ELSE',
  '70   PRINT "ZERO"',
  '80 END IF',
  '90 PRINT "DONE"'
]);

test('block IF runs exactly one branch', () => {
  assert.strictEqual(sign(5), 'PLUS\nDONE\n');
  assert.strictEqual(sign(-5), 'MINUS\nDONE\n');
  assert.strictEqual(sign(0), 'ZERO\nDONE\n');
});

test('block IF without ELSE skips to END IF', () => {
  const prog = (x) => ['10 IF ' + x + ' THEN', '20 PRINT "A"', '30 PRINT "B"', '40 END IF', '50 PRINT "C"'];
  assert.strictEqual(run(prog(1)), 'A\nB\nC\n');
  assert.strictEqual(run(prog(0)), 'C\n');
});

test('several ELSEIFs are tried in order and only the first true one runs', () => {
  const prog = (x) => [
    '10 X=' + x,
    '20 IF X=1 THEN',
    '30 PRINT "ONE"',
    '40 ELSEIF X<3 THEN',
    '50 PRINT "SMALL"',
    '60 ELSEIF X<10 THEN',
    '70 PRINT "MEDIUM"',
    '80 END IF'
  ];
  assert.strictEqual(run(prog(1)), 'ONE\n');
  assert.strictEqual(run(prog(2)), 'SMALL\n');
  assert.strictEqual(run(prog(5)), 'MEDIUM\n');
  assert.strictEqual(run(prog(50)), '');
});

test('block IFs nest', () => {
  const prog = (a, b) => [
    '10 A=' + a + ': B=' + b,
    '20 IF A THEN',
    '30   IF B THEN',
    '40     PRINT "AB"',
    '50   ELSE',
    '60     PRINT "A"',
    '70   END IF',
    '80 ELSE',
    '90   IF B THEN PRINT "B" ELSE PRINT "NONE"',
    '100 END IF'
  ];
  assert.strictEqual(run(prog(1, 1)), 'AB\n');
  assert.strictEqual(run(prog(1, 0)), 'A\n');
  assert.strictEqual(run(prog(0, 1)), 'B\n');
  assert.strictEqual(run(prog(0, 0)), 'NONE\n');
});

test('a skipped branch is not evaluated, even if it is broken', () => {
  assert.strictEqual(run(['10 IF 0 THEN', '20 FOO BAR', '30 PRINT 1/0', '40 END IF', '50 PRINT "OK"']), 'OK\n');
  // ただし IF や ELSE が書かれた壊れた行は数えようがないのでエラー
  assert.strictEqual(run(['10 IF 0 THEN', '20 ELSE FOO BAR', '30 END IF']), '?SYNTAX ERROR IN 20\n');
});

test('block parts may share a line with other statements', () => {
  assert.strictEqual(run(['10 X=2: IF X=2 THEN', '20 PRINT "TWO": END IF: PRINT "END"']), 'TWO\nEND\n');
  assert.strictEqual(run(['10 IF 0 THEN', '20 PRINT 1', '30 ELSE PRINT 2: PRINT 3', '40 END IF']), '2\n3\n');
  assert.strictEqual(run(['10 IF 0 THEN', '20 ELSEIF 1 THEN PRINT "E"', '30 END IF']), 'E\n');
});

test('ELSEIF THEN with a line number jumps there', () => {
  assert.strictEqual(run(['10 IF 0 THEN', '20 ELSEIF 1 THEN 100', '30 END IF', '40 END', '100 PRINT "HERE"']), 'HERE\n');
});

test('an error in an ELSEIF condition reports its line', () => {
  assert.strictEqual(run(['10 IF 0 THEN', '20 ELSEIF 1/0 THEN', '30 END IF']), '?DIVISION BY ZERO ERROR IN 20\n');
});

test('block IF inside a loop, and GOTO out of a block', () => {
  assert.strictEqual(run([
    '10 FOR I=1 TO 4',
    '20 IF I=INT(I/2)*2 THEN',
    '30   PRINT I;"EVEN"',
    '40 ELSE',
    '50   IF I=3 THEN',
    '60     GOTO 100',
    '70   END IF',
    '80   PRINT I;"ODD"',
    '90 END IF',
    '100 NEXT'
  ]), '1ODD\n2EVEN\n4EVEN\n');
});

test('block IF without END IF', () => {
  assert.strictEqual(run(['10 IF 0 THEN', '20 PRINT 1']), '?IF WITHOUT END IF ERROR IN 10\n');
  assert.strictEqual(run(['10 IF 1 THEN', '20 PRINT 1', '30 ELSE', '40 PRINT 2']), '1\n?IF WITHOUT END IF ERROR IN 30\n');
  // ブロック IF は SUB をまたげない
  assert.strictEqual(run(['10 IF 0 THEN', '20 SUB F', '30 END SUB', '40 END IF']), '?IF WITHOUT END IF ERROR IN 10\n');
});

test('block IF parts are illegal in direct mode', () => {
  assert.strictEqual(direct('IF 1 THEN'), '?ILLEGAL DIRECT ERROR\n');
  assert.strictEqual(direct('END IF'), '?ILLEGAL DIRECT ERROR\n');
  assert.strictEqual(direct('ELSEIF 1 THEN'), '?ILLEGAL DIRECT ERROR\n');
});

test('block parts cannot follow a one-line IF on the same line', () => {
  assert.strictEqual(direct('IF 1 THEN IF 1 THEN'), '?SYNTAX ERROR\n');
  assert.strictEqual(direct('IF 1 THEN END IF'), '?SYNTAX ERROR\n');
  assert.strictEqual(direct('IF 1 THEN PRINT 1 ELSE ELSEIF 1 THEN'), '?SYNTAX ERROR\n');
  assert.strictEqual(direct('IF 1 THEN PRINT 1: SUB F'), '?SYNTAX ERROR\n');
  assert.strictEqual(direct('IF 1 THEN :'), '?SYNTAX ERROR\n');
  assert.strictEqual(direct('ELSEIF 1 THEN :'), '?SYNTAX ERROR\n');
});

test('one-line IF still works next to block IF', () => {
  assert.strictEqual(run(['10 IF 1 THEN', '20 IF 0 THEN PRINT "X" ELSE PRINT "Y"', '30 END IF']), 'Y\n');
  // 1 行 IF の THEN 行番号でブロックの中を飛べる
  assert.strictEqual(run(['10 IF 1 THEN', '20 IF 1 THEN 40', '30 PRINT "NO"', '40 END IF', '50 PRINT "OK"']), 'OK\n');
});

// ---- SUB（QuickBASIC 風の定義、BBC BASIC 風の変数）----

test('CALL runs a SUB and comes back', () => {
  assert.strictEqual(run([
    '10 CALL HELLO',
    '20 CALL HELLO()',
    '30 PRINT "BYE"',
    '40 END',
    '100 SUB HELLO',
    '110 PRINT "HELLO"',
    '120 END SUB'
  ]), 'HELLO\nHELLO\nBYE\n');
});

test('a SUB reached by falling through is skipped', () => {
  assert.strictEqual(run([
    '10 SUB HI(N$)',
    '20 PRINT "HI ";N$',
    '30 END SUB',
    '40 CALL HI("A")',
    '50 PRINT "END"'
  ]), 'HI A\nEND\n');
});

test('a whole SUB fits on one line', () => {
  assert.strictEqual(run(['10 SUB TWICE(X): PRINT X*2: END SUB', '20 CALL TWICE(4): CALL TWICE(5)']), '8\n10\n');
});

test('arguments are passed by value and are local to the SUB', () => {
  assert.strictEqual(run([
    '10 X=1: Y$="OUT"',
    '20 CALL F(10, "IN")',
    '30 PRINT X;" ";Y$',
    '40 END',
    '100 SUB F(X, Y$)',
    '110 PRINT X;" ";Y$',
    '120 X=99',
    '130 END SUB'
  ]), '10 IN\n1 OUT\n');
});

test('arguments are computed before entering the SUB', () => {
  assert.strictEqual(run(['10 X=5: CALL F(X+1): PRINT X: END', '20 SUB F(X): PRINT X: END SUB']), '6\n5\n');
});

test('other variables are shared with the caller', () => {
  assert.strictEqual(run([
    '10 SCORE=0',
    '20 CALL ADD(10): CALL ADD(5)',
    '30 PRINT SCORE',
    '40 END',
    '100 SUB ADD(N): SCORE=SCORE+N: END SUB'
  ]), '15\n');
});

test('LOCAL variables start empty and are restored on the way out', () => {
  assert.strictEqual(run([
    '10 I=7: A$="KEEP": T=3',
    '20 CALL COUNT',
    '30 PRINT I;A$;T',
    '40 END',
    '100 SUB COUNT',
    '110 LOCAL I, A$, U',
    '120 PRINT I;"[";A$;"]"',
    '130 FOR I=1 TO 3: A$=A$+"*": NEXT',
    '140 PRINT A$: T=T+1',
    '150 END SUB'
  ]), '0[]\n***\n7KEEP4\n');
});

test('a variable that did not exist before goes away again', () => {
  assert.strictEqual(run(['10 CALL F: PRINT "[";Z$;"]": END', '20 SUB F: LOCAL Z$: Z$="X": END SUB']), '[]\n');
});

test('SUBs can call SUBs and recurse', () => {
  assert.strictEqual(run([
    '10 CALL FACT(5): PRINT R',
    '20 CALL COUNTDOWN(3)',
    '30 END',
    '100 SUB FACT(N)',
    '110 IF N<=1 THEN',
    '120   R=1',
    '130 ELSE',
    '140   CALL FACT(N-1): R=R*N',
    '150 END IF',
    '160 END SUB',
    '200 SUB COUNTDOWN(N)',
    '210 IF N=0 THEN PRINT "GO": EXIT SUB',
    '220 PRINT N: CALL COUNTDOWN(N-1)',
    '230 END SUB'
  ]), '120\n3\n2\n1\nGO\n');
});

test('EXIT SUB leaves early, even from inside loops', () => {
  assert.strictEqual(run([
    '10 FOR I=1 TO 2: CALL FIND: NEXT: PRINT "I=";I',
    '20 END',
    '100 SUB FIND',
    '110 J=0',
    '120 WHILE 1',
    '130 J=J+1',
    '140 FOR K=1 TO 10',
    '150 IF J*K=6 THEN PRINT J;K: EXIT SUB',
    '160 NEXT',
    '170 WEND',
    '180 END SUB'
  ]), '16\n16\nI=3\n');
});

test('GOSUB inside a SUB returns inside the SUB', () => {
  assert.strictEqual(run([
    '10 CALL F: PRINT "BACK": END',
    '100 SUB F',
    '110 GOSUB 200: PRINT "IN F"',
    '120 END SUB',
    '200 PRINT "SUBROUTINE": RETURN'
  ]), 'SUBROUTINE\nIN F\nBACK\n');
});

test('RETURN cannot leave a SUB, and END SUB cannot leave a GOSUB', () => {
  assert.strictEqual(run(['10 CALL F', '20 SUB F: RETURN: END SUB']), '?RETURN WITHOUT GOSUB ERROR IN 20\n');
  assert.strictEqual(run(['10 GOSUB 20: END', '20 END SUB']), '?NOT IN SUB ERROR IN 20\n');
  assert.strictEqual(run(['10 LOCAL A']), '?NOT IN SUB ERROR IN 10\n');
});

test('CALL works in direct mode', () => {
  const { out } = session(['10 SUB F(A$): PRINT A$: END SUB', 'CALL F("HI"): PRINT "OK"']);
  assert.strictEqual(out.slice(out.lastIndexOf('"OK"\n') + 5), 'HI\nOK\n');
});

test('SUB definition mistakes', () => {
  assert.strictEqual(run(['10 CALL NOPE']), "?UNDEF'D SUB ERROR IN 10\n");
  assert.strictEqual(run(['10 CALL F(1)', '20 SUB F(A, B): END SUB']), '?ARGUMENT COUNT ERROR IN 10\n');
  assert.strictEqual(run(['10 CALL F', '20 SUB F(A, B): END SUB']), '?ARGUMENT COUNT ERROR IN 10\n');
  assert.strictEqual(run(['10 CALL F(1)', '20 SUB F(A$): END SUB']), '?TYPE MISMATCH ERROR IN 10\n');
  assert.strictEqual(run(['10 CALL F', '20 SUB F', '30 PRINT 1']), '?SUB WITHOUT END SUB ERROR IN 20\n');
  assert.strictEqual(run(['10 CALL F', '20 SUB F', '30 SUB G', '40 END SUB']), '?SUB WITHOUT END SUB ERROR IN 20\n');
  assert.strictEqual(run(['10 CALL F', '20 SUB F: END SUB', '30 END SUB']), '?END SUB WITHOUT SUB ERROR IN 30\n');
  assert.strictEqual(run(['10 CALL F', '20 SUB F: END SUB', '30 SUB F: END SUB']), '?DUPLICATE DEFINITION ERROR IN 30\n');
  assert.strictEqual(direct('SUB F'), '?ILLEGAL DIRECT ERROR\n');
});

test('SUB and CALL syntax', () => {
  assert.strictEqual(direct('SUB F$'), '?SYNTAX ERROR\n');
  assert.strictEqual(direct('SUB F(A, A)'), '?SYNTAX ERROR\n');
  assert.strictEqual(direct('SUB F(A(1))'), '?SYNTAX ERROR\n');
  assert.strictEqual(direct('CALL -936'), '?SYNTAX ERROR\n');
  assert.strictEqual(direct('EXIT'), '?SYNTAX ERROR\n');
  assert.strictEqual(direct('LOCAL'), '?SYNTAX ERROR\n');
});

test('editing lines re-reads SUBs', () => {
  const { out } = session([
    '10 CALL F: END',
    '20 SUB F: PRINT "OLD": END SUB',
    'RUN',
    '20 SUB F: PRINT "NEW": END SUB',
    'RUN'
  ]);
  assert.strictEqual(out.slice(out.lastIndexOf('RUN\n') + 4), 'NEW\n');
});

test('deep recursion runs out of memory like GOSUB', () => {
  assert.strictEqual(run(['10 CALL F', '20 SUB F: CALL F: END SUB']), '?OUT OF MEMORY ERROR IN 20\n');
});

test('early-style programs with GOTO and GOSUB still run alongside SUBs', () => {
  assert.strictEqual(run([
    '10 N=0',
    '20 GOSUB 100',
    '30 IF N<3 THEN 20',
    '40 CALL REPORT(N)',
    '50 END',
    '100 N=N+1: RETURN',
    '200 SUB REPORT(V): PRINT "N=";V: END SUB'
  ]), 'N=3\n');
});

// ---- レビューで見つかった壊れたプログラムの扱い ----

test('two ELSEs, or ELSEIF after ELSE, in one block IF is a syntax error', () => {
  const twoElses = (c) => [
    '10 IF ' + c + ' THEN', '20 PRINT "A"', '30 ELSE', '40 PRINT "B"', '50 ELSE', '60 PRINT "C"', '70 END IF'
  ];
  assert.strictEqual(run(twoElses(0)), 'B\n?SYNTAX ERROR IN 50\n');
  assert.strictEqual(run(twoElses(1)), 'A\n?SYNTAX ERROR IN 50\n');
  const elseifAfterElse = (c) => [
    '10 IF ' + c + ' THEN', '20 PRINT "A"', '30 ELSE', '40 PRINT "B"', '50 ELSEIF 1 THEN', '60 PRINT "C"', '70 END IF'
  ];
  assert.strictEqual(run(elseifAfterElse(0)), 'B\n?SYNTAX ERROR IN 50\n');
  assert.strictEqual(run(elseifAfterElse(1)), 'A\n?SYNTAX ERROR IN 50\n');
  // 入れ子の内側の ELSE は数えない
  assert.strictEqual(run([
    '10 IF 1 THEN', '20 IF 0 THEN', '30 ELSE', '40 PRINT "IN"', '50 END IF', '60 ELSE', '70 PRINT "NO"', '80 END IF'
  ]), 'IN\n');
});

test('ELSE written on the line after a one-line IF is ELSE WITHOUT IF', () => {
  assert.strictEqual(run(['10 IF 1 THEN PRINT 1', '20 ELSE PRINT 2']), '1\n?ELSE WITHOUT IF ERROR IN 20\n');
  assert.strictEqual(run(['10 PRINT 1', '20 ELSEIF 1 THEN', '30 END IF']), '1\n?ELSE WITHOUT IF ERROR IN 20\n');
  // 前の閉じたブロック IF とは組にならない
  assert.strictEqual(run(['10 IF 1 THEN', '20 END IF', '30 ELSE', '40 END IF']), '?ELSE WITHOUT IF ERROR IN 30\n');
  // SUB の外の IF とも組にならない
  assert.strictEqual(run(['10 IF 1 THEN', '20 CALL F', '30 END IF', '40 END', '50 SUB F', '60 ELSE', '70 END SUB']),
    '?ELSE WITHOUT IF ERROR IN 60\n');
});

test('WHILE and WEND do not pair across SUB boundaries', () => {
  assert.strictEqual(run(['10 WHILE 0', '20 PRINT "IN"', '30 END', '100 SUB F', '110 WEND', '120 END SUB']),
    '?WHILE WITHOUT WEND ERROR IN 10\n');
  assert.strictEqual(run(['10 WHILE 1', '20 CALL F', '30 END', '100 SUB F', '110 WEND', '120 END SUB']),
    '?WEND WITHOUT WHILE ERROR IN 110\n');
  // SUB の中で閉じた WHILE は普通に動く
  assert.strictEqual(run(['10 CALL F: END', '20 SUB F: I=0: WHILE I<3: PRINT I;: I=I+1: WEND: PRINT: END SUB']), '012\n');
});
