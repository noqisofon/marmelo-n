const test = require('node:test');
const assert = require('node:assert');
const { tokenize } = require('../js/basic/lexer.js');

const kinds = (src) => tokenize(src).map((t) => t.type + ':' + t.value);

test('keywords, identifiers, numbers and strings', () => {
  assert.deepStrictEqual(kinds('PRINT "HI";X$,12.5'), [
    'kw:PRINT', 'str:HI', 'op:;', 'id:X$', 'op:,', 'num:12.5', 'eol:null'
  ]);
});

test('two-character operators', () => {
  assert.deepStrictEqual(kinds('A<=B<>C>=D'), [
    'id:A', 'op:<=', 'id:B', 'op:<>', 'id:C', 'op:>=', 'id:D', 'eol:null'
  ]);
});

test('identifiers containing keywords stay identifiers', () => {
  assert.deepStrictEqual(kinds('SCORE=TOTAL'), ['id:SCORE', 'op:=', 'id:TOTAL', 'eol:null']);
});

test('REM swallows the rest of the line', () => {
  assert.deepStrictEqual(kinds('REM HELLO: PRINT'), ['kw:REM', 'rem: HELLO: PRINT', 'eol:null']);
});

test('lowercase is accepted', () => {
  assert.deepStrictEqual(kinds('print x'), ['kw:PRINT', 'id:X', 'eol:null']);
});

test('exponent notation', () => {
  assert.strictEqual(tokenize('1E3')[0].value, 1000);
  assert.strictEqual(tokenize('.5')[0].value, 0.5);
});

test('unknown characters are syntax errors', () => {
  assert.throws(() => tokenize('PRINT @'), { message: '?SYNTAX ERROR' });
});

test('DATA keeps the rest of the statement raw, up to a colon outside quotes', () => {
  assert.deepStrictEqual(kinds('DATA 1, "A:B" ,X Y:PRINT'), [
    'kw:DATA', 'data: 1, "A:B" ,X Y', 'op::', 'kw:PRINT', 'eol:null'
  ]);
});
