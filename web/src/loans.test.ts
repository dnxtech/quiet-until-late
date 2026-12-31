import assert from 'node:assert/strict';
import { test } from 'node:test';
import { actions, formatUsd, headline, parseUsd, Status, ZERO_HANDLE, type Loan } from './loans.ts';

const lender = '0x1111111111111111111111111111111111111111';
const borrower = '0x2222222222222222222222222222222222222222';
const loan = (status: number, extra: Partial<Loan> = {}): Loan => ({
  id: 1n, lender, borrower, due: 100n, status, publishedShortfall: 0n,
  principal: ZERO_HANDLE, repayment: ZERO_HANDLE, owed: ZERO_HANDLE, repaid: ZERO_HANDLE,
  shortfall: ZERO_HANDLE, lateRepaid: ZERO_HANDLE, settled: ZERO_HANDLE, ...extra,
});

test('amounts round-trip in six decimals', () => {
  assert.equal(parseUsd('1,240'), 1_240_000_000n);
  assert.equal(parseUsd('12.5'), 12_500_000n);
  assert.equal(formatUsd(1_240_000_000n), '1,240');
  assert.equal(formatUsd(12_500_000n), '12.50');
  assert.throws(() => parseUsd('-1'));
});

test('a sealed loan offers no check before the due time', () => {
  assert.deepEqual(actions(loan(Status.Open), undefined, 99n), []);
  assert.deepEqual(actions(loan(Status.Open), undefined, 100n), ['check']);
  assert.deepEqual(actions(loan(Status.Open), borrower, 99n), ['repay']);
});

test('only the borrower accepts an offer', () => {
  assert.deepEqual(actions(loan(Status.Offered), borrower, 1n), ['accept', 'cancel']);
  assert.deepEqual(actions(loan(Status.Offered), lender, 1n), ['cancel']);
});

test('a late loan can be settled in two steps', () => {
  assert.deepEqual(actions(loan(Status.Late), undefined, 200n), []);
  assert.deepEqual(actions(loan(Status.Late), lender, 200n), ['requestSettle']);
  assert.deepEqual(actions(loan(Status.Late, { settled: `0x${'1'.repeat(64)}` }), undefined, 200n), ['publishSettle']);
});

test('only an unpaid loan shows a figure', () => {
  assert.equal(headline(loan(Status.Paid), 200n).text, 'Paid. The amounts stay sealed.');
  assert.match(headline(loan(Status.Late, { publishedShortfall: 1_240_000_000n }), 200n).text, /1,240 cUSDC/);
});
