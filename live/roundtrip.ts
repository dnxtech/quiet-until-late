// The whole story on the live chain, asserted: sealed loan, late check, refusal, late settlement, repaid check.
import assert from 'node:assert/strict';
import { zeroHash } from 'viem';
import { accept, checkAndPublish, deployer, fund, offer, read, repay, settle, throwaway, topUp, usd, waitUntil } from './lib.ts';
import { artifact, getLoan, loansAddress, publicClient, STATUS } from './read.ts';

const lender = deployer();
const cafe = throwaway();
await topUp(lender, cafe, '0.0006');
await fund(lender, usd(2_000));
await fund(cafe, usd(500));

const late = await offer(lender, cafe, usd(1_000), usd(1_240), 150);
await accept(cafe, late.id);
await repay(cafe, late.id, usd(100));
await waitUntil(late.due);
assert.equal(await checkAndPublish(lender, late.id), usd(1_140));
assert.equal(STATUS[(await getLoan(late.id)).status], 'Late');

const sealed = await getLoan(late.id);
assert.deepEqual(await read(cafe, [sealed.owed, sealed.repaid]), [usd(1_240), usd(100)]);

// A second lender is refused. A simulation is enough: it reverts before looking at the ciphertext.
await assert.rejects(
  publicClient.simulateContract({
    address: loansAddress(), abi: artifact().abi, functionName: 'offer',
    args: [cafe.address, late.due + 3_600n, zeroHash, zeroHash, '0x'],
    account: throwaway().address,
  }),
  /BorrowerBlocked/,
);
console.log('second lender refused');

await repay(cafe, late.id, usd(1_140));
assert.equal(await settle(lender, late.id), true);
assert.equal(STATUS[(await getLoan(late.id)).status], 'SettledLate');

const paid = await offer(lender, cafe, usd(200), usd(210), 150);
await accept(cafe, paid.id);
await repay(cafe, paid.id, usd(210));
await waitUntil(paid.due);
assert.equal(await checkAndPublish(lender, paid.id), 0n);
assert.equal(STATUS[(await getLoan(paid.id)).status], 'Paid');

console.log('ROUNDTRIP PASS');
lender.sdk.terminate();
cafe.sdk.terminate();
process.exit(0);
