import test from 'node:test';
import assert from 'node:assert/strict';
import { Decimal } from '../../tgcloud/lib/decimal.js';

test('decimal multiplication and division preserve exact decimal strings', () => {
  assert.equal(Decimal.parse('0.1').mul('0.2').toString(), '0.02');
  assert.equal(Decimal.parse('2').div('3', 8).toString(), '0.66666666');
  assert.equal(Decimal.parse('۱۲۳٫۴۵').toString(), '123.45');
});

test('invalid and zero division values are rejected', () => {
  assert.throws(() => Decimal.parse('NaN'));
  assert.throws(() => Decimal.parse('1').div('0'));
});
