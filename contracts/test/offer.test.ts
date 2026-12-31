import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setup, Status, usd } from './helpers.js';

test('both parties read the offer, and nobody else does', async () => {
  const s = await setup();
  const { id } = await s.offer(usd(1000), usd(1050));
  const loan = await s.loans.read.getLoan([id]);
  assert.equal(await s.open(loan.principal, s.loans.address, s.lender), usd(1000));
  assert.equal(await s.open(loan.repayment, s.loans.address, s.cafe), usd(1050));
  await assert.rejects(s.open(loan.repayment, s.loans.address, s.other));
});

test('accepting moves the principal and records what is owed', async () => {
  const s = await setup();
  await s.ready();
  const { id } = await s.offer(usd(1000), usd(1050));
  await s.accept(id);
  const loan = await s.loans.read.getLoan([id]);
  assert.equal(loan.status, Status.Open);
  assert.equal(await s.balance(s.cafe), usd(1100));
  assert.equal(await s.open(loan.owed, s.loans.address, s.lender), usd(1050));
});

test('a lender without the funds is owed nothing', async () => {
  const s = await setup();
  await s.fund(s.lender, usd(10));
  await s.allow(s.lender);
  const { id } = await s.offer(usd(1000), usd(1050));
  await s.accept(id);
  const loan = await s.loans.read.getLoan([id]);
  assert.equal(await s.open(loan.owed, s.loans.address, s.cafe), 0n);
});

test('only the borrower accepts, and only before the due time', async () => {
  const s = await setup();
  await s.ready();
  const { id, due } = await s.offer(usd(1000), usd(1050));
  await assert.rejects(s.accept(id, s.other), /NotParty/);
  await s.pastDue(due);
  await assert.rejects(s.accept(id), /TooLate/);
});

test('without the operator approval nothing moves and the offer stays open', async () => {
  const s = await setup();
  await s.fund(s.lender, usd(10_000));
  const { id } = await s.offer(usd(1000), usd(1050));
  await assert.rejects(s.accept(id), /NotOperator/);
  assert.equal((await s.loans.read.getLoan([id])).status, Status.Offered);
});
