// DATA / READ / RESTORE と HOME / GET
const test = require('node:test');
const assert = require('node:assert');
const { session, run } = require('./helpers.js');

// ---- DATA / READ / RESTORE ----

test('READ takes DATA items in line order', () => {
  assert.strictEqual(run([
    '30 DATA 3, "C"',
    '10 READ A, B$, C, D$',
    '20 PRINT A; B$; C; D$',
    '40 DATA 1.5,HELLO WORLD'
  ]), '3C1.5HELLO WORLD\n');
});

test('quoted DATA items keep commas, colons and spaces', () => {
  assert.strictEqual(run([
    '10 READ A$, B$: PRINT "[";A$;"][";B$;"]"',
    '20 DATA "  A, B: C ",   PLAIN  '
  ]), '[  A, B: C ][PLAIN]\n');
});

test('DATA after a colon and before another statement', () => {
  assert.strictEqual(run(['10 READ A, B: PRINT A + B: DATA 1, 2: PRINT "X"']), '3\nX\n');
});

test('empty DATA items read as 0 and the empty string', () => {
  assert.strictEqual(run(['10 READ A, B$, C: PRINT A; "/"; B$; "/"; C', '20 DATA ,,']), '0//0\n');
});

test('READ into array elements', () => {
  assert.strictEqual(run(['10 FOR I = 1 TO 3: READ A(I): NEXT: PRINT A(1) + A(2) + A(3)', '20 DATA 1,2,3']), '6\n');
});

test('RESTORE starts again from the first DATA', () => {
  assert.strictEqual(run(['10 READ A, B: RESTORE: READ C: PRINT A; B; C', '20 DATA 7, 8']), '787\n');
});

test('RUN starts READ again from the first DATA', () => {
  const { out } = session(['10 READ A: PRINT A', '20 DATA 5', 'RUN', 'RUN']);
  assert.strictEqual(out, '10 READ A: PRINT A\n20 DATA 5\nRUN\n5\nRUN\n5\n');
});

test('running out of DATA is ?OUT OF DATA', () => {
  assert.strictEqual(run(['10 READ A, B', '20 DATA 1']), '?OUT OF DATA ERROR IN 10\n');
});

test('a word read into a number is a ?SYNTAX ERROR in the DATA line', () => {
  assert.strictEqual(run(['10 READ A', '20 PRINT "NO"', '30 DATA ABC']), '?SYNTAX ERROR IN 30\n');
  assert.strictEqual(run(['10 READ A', '30 DATA "1"']), '?SYNTAX ERROR IN 30\n');
});

test('DATA does nothing when executed', () => {
  assert.strictEqual(run(['10 DATA 1, 2', '20 PRINT "OK"']), 'OK\n');
});

test('READ also finds DATA in a line with a syntax error elsewhere', () => {
  assert.strictEqual(run(['10 READ A: PRINT A: END', '20 PRINT (: DATA 42']), '42\n');
});

test('editing the program updates the DATA list', () => {
  const { out } = session(['10 READ A: PRINT A', '20 DATA 1', 'RUN', '20 DATA 2', 'RUN']);
  assert.match(out, /RUN\n1\n20 DATA 2\nRUN\n2\n$/);
});

test('READ works in direct mode on the program DATA', () => {
  const { out } = session(['10 DATA 9', 'READ A: PRINT A']);
  assert.match(out, /PRINT A\n9\n$/);
});

// ---- HOME ----

test('HOME clears the screen and moves to column 0', () => {
  assert.strictEqual(run(['10 PRINT "A";: HOME: PRINT "B",1']), 'A<HOME>B               1\n');
});

// ---- GET ----

test('GET waits for one key without echo or Enter', () => {
  const { out, machine } = session(['10 GET K$: PRINT "[";K$;"]"', 'RUN'], { keys: ['Y'] });
  assert.match(out, /RUN\n\[Y\]\n$/);
  assert.strictEqual(machine.state, 'ready');
});

test('GET stays in the key state until a key arrives', () => {
  const { machine } = session(['10 GET K$', 'RUN']);
  assert.strictEqual(machine.state, 'key');
  machine.key('A');
  machine.step(10);
  assert.strictEqual(machine.state, 'ready');
  assert.strictEqual(machine.vars['K$'], 'A');
});

test('GET returns Enter as CHR$(13)', () => {
  assert.strictEqual(run(['10 GET K$: PRINT ASC(K$)'], { keys: ['\r'] }), '13\n');
});

test('GET into a number takes a digit, anything else is ?SYNTAX ERROR', () => {
  assert.strictEqual(run(['10 GET N: PRINT N * 2'], { keys: ['7'] }), '14\n');
  assert.strictEqual(run(['10 GET N: PRINT N'], { keys: ['A'] }), '?SYNTAX ERROR IN 10\n');
});

test('GET is not allowed in direct mode', () => {
  const { out } = session(['GET K$']);
  assert.strictEqual(out, 'GET K$\n?ILLEGAL DIRECT ERROR\n');
});

test('Ctrl-C while waiting in GET breaks', () => {
  let out = '';
  const { machine } = session(['10 GET K$', 'RUN']);
  machine.write = (s) => { out += s; };
  machine.interrupt();
  assert.strictEqual(out, 'BREAK IN 10\n');
  assert.strictEqual(machine.state, 'ready');
});

test('HOME, GET, READ, RESTORE, LOAD and CATALOG are keywords now (DATA = 1 is a DATA line)', () => {
  for (const word of ['HOME', 'GET', 'READ', 'RESTORE', 'LOAD', 'CATALOG']) {
    assert.strictEqual(run(['10 ' + word + ' = 1']), '?SYNTAX ERROR IN 10\n');
  }
});
