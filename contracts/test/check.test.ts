import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setup, Status, usd } from './helpers.js';

test('repayment never takes more than is owed', async () => {
  const s = await setup();
  await s.ready();
  const { id } = await s.offer(usd(1000), usd(1050));
  await s.accept(id);
  await s.repay(id, usd(1100));
  assert.equal(await s.balance(s.cafe), usd(50));
  const loan = await s.loans.read.getLoan([id]);
  assert.equal(await s.open(loan.repaid, s.loans.address, s.cafe), usd(1050));
});

test('no check before the due time', async () => {
  const s = await setup();
  await s.ready();
  const { id } = await s.offer(usd(1000), usd(1050));
  await s.accept(id);
  await assert.rejects(s.check(id), /NotDue/);
});

test('a repaid loan publishes zero and nothing else', async () => {
  const s = await setup();
  await s.ready();
  const { id, due } = await s.offer(usd(1000), usd(1050));
  await s.accept(id);
  await s.repay(id, usd(1050));
  await s.pastDue(due);
  await s.check(id);
  assert.equal(await s.publish(id), 0n);
  const loan = await s.loans.read.getLoan([id]);
  assert.equal(loan.status, Status.Paid);
  await assert.rejects(s.open(loan.owed, s.loans.address, s.other));
  assert.equal(await s.loans.read.unpaidOf([s.cafe.account.address]), 0n);
});

test('a late loan publishes exactly the shortfall and blocks the borrower', async () => {
  const s = await setup();
  await s.ready();
  const { id, due } = await s.offer(usd(1000), usd(1240));
  await s.accept(id);
  await s.repay(id, usd(100));
  await s.pastDue(due);
  await s.check(id);
  assert.equal(await s.publish(id), usd(1140));
  assert.equal((await s.loans.read.getLoan([id])).status, Status.Late);
  assert.equal(await s.loans.read.unpaidOf([s.cafe.account.address]), usd(1140));
  await assert.rejects(s.offer(usd(5), usd(5), s.cafe, s.second), /BorrowerBlocked/);
});

test('a loan past due blocks new loans before anyone checks it', async () => {
  const s = await setup();
  await s.ready();
  const { id, due } = await s.offer(usd(1000), usd(1050));
  const waiting = await s.offer(usd(5), usd(5), s.cafe, s.second);
  await s.accept(id);
  await s.pastDue(due);
  assert.equal(await s.loans.read.isBlocked([s.cafe.account.address]), true);
  await assert.rejects(s.offer(usd(5), usd(5), s.cafe, s.second), /BorrowerBlocked/);
  await assert.rejects(s.accept(waiting.id), /BorrowerBlocked|TooLate/);
});

test('payments from the due time on do not change what is published', async () => {
  const s = await setup();
  await s.ready();
  const { id, due } = await s.offer(usd(1000), usd(1050));
  await s.accept(id);
  await s.pastDue(due);
  await s.repay(id, usd(1050));
  await s.check(id);
  assert.equal(await s.publish(id), usd(1050));
});

test('a wrong figure or an early proof is rejected', async () => {
  const s = await setup();
  await s.ready();
  const { id, due } = await s.offer(usd(1000), usd(1050));
  await s.accept(id);
  await s.pastDue(due);
  await s.check(id);
  const answer = await s.shortfallOf(id);
  await assert.rejects(s.loans.write.publish([id, 0n, answer.proof]));
  await s.mine(await s.loans.write.publish([id, answer.value, answer.proof]));
  await assert.rejects(s.loans.write.publish([id, answer.value, answer.proof]), /WrongStatus/);
});

test('an unfunded repayment moves nothing and the loan publishes in full', async () => {
  const s = await setup();
  await s.ready();
  const { id, due } = await s.offer(usd(1000), usd(1240));
  await s.accept(id);
  await s.repay(id, usd(1240));
  await s.pastDue(due);
  await s.check(id);
  assert.equal(await s.publish(id), usd(1240));
});

test('a lender who never held the token lends nothing and is owed nothing', async () => {
  const s = await setup();
  await s.allow(s.lender);
  const { id, due } = await s.offer(usd(1000), usd(1050));
  await s.accept(id);
  await s.pastDue(due);
  await s.check(id);
  assert.equal(await s.publish(id), 0n);
});
