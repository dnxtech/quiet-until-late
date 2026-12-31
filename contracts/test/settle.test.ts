import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setup, Status, usd } from './helpers.js';

test('paying off a published debt settles it late and lifts the block', async () => {
  const s = await setup();
  await s.ready();
  const { id, due } = await s.offer(usd(1000), usd(1050));
  await s.accept(id);
  await s.pastDue(due);
  await s.check(id);
  await s.publish(id);

  const answer = async () => {
    const loan = await s.loans.read.getLoan([id]);
    const r = await s.fhevm.helpers.decryptPublicBoolWithSignatures({ ebool: loan.settled });
    await s.mine(await s.loans.write.publishSettle([id, r.clearValue, r.checkSignaturesArgs.decryptionProof]));
    return r.clearValue;
  };

  await s.repay(id, usd(500));
  await s.mine(await s.loans.write.requestSettle([id]));
  assert.equal(await answer(), false);
  await s.repay(id, usd(550));
  await s.mine(await s.loans.write.requestSettle([id]));
  assert.equal(await answer(), true);
  const loan = await s.loans.read.getLoan([id]);
  assert.equal(loan.status, Status.SettledLate);
  assert.equal(loan.publishedShortfall, usd(1050));
  assert.equal(await s.loans.read.isBlocked([s.cafe.account.address]), false);
});

test('only the two parties can ask whether a debt is settled', async () => {
  const s = await setup();
  await s.ready();
  const { id, due } = await s.offer(usd(1000), usd(1050));
  await s.accept(id);
  await s.pastDue(due);
  await s.check(id);
  await s.publish(id);
  await assert.rejects(s.loans.write.requestSettle([id], { account: s.other.account }), /NotParty/);
});

test('a pending settlement answer cannot be replaced', async () => {
  const s = await setup();
  await s.ready();
  const { id, due } = await s.offer(usd(1000), usd(1050));
  await s.accept(id);
  await s.pastDue(due);
  await s.check(id);
  await s.publish(id);
  await s.mine(await s.loans.write.requestSettle([id]));
  await assert.rejects(s.loans.write.requestSettle([id]), /WrongStatus/);
});
