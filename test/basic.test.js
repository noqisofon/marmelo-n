const test = require('node:test');
const assert = require('node:assert');
const { execute } = require('../js/basic.js');

test('PRINT "HELLO" prints HELLO', () => {
  assert.deepStrictEqual(execute('PRINT "HELLO"'), ['HELLO']);
});

test('PRINT with no argument prints a blank line', () => {
  assert.deepStrictEqual(execute('PRINT'), ['']);
});

test('closing quote may be omitted', () => {
  assert.deepStrictEqual(execute('PRINT "HELLO'), ['HELLO']);
});

test('empty line does nothing', () => {
  assert.deepStrictEqual(execute('   '), []);
});

test('unknown commands are syntax errors', () => {
  assert.deepStrictEqual(execute('LIST'), ['?SYNTAX ERROR']);
  assert.deepStrictEqual(execute('PRINT HELLO'), ['?SYNTAX ERROR']);
});
