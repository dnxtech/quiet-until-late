import assert from 'node:assert/strict';
import { test } from 'node:test';
import { network } from 'hardhat';

test('the test token mints and moves an encrypted balance, for the holder or an operator only', async () => {
  const { viem, fhevm } = await network.create();
  const client = await viem.getPublicClient();
  const [alice, bob] = await viem.getWalletClients();
  const token = await viem.deployContract('TestConfidentialToken');
  const mine = async (hash: `0x${string}`) => client.waitForTransactionReceipt({ hash });
  const balance = async (who: typeof alice) =>
    fhevm.helpers.decryptUint64({
      euint64: await token.read.confidentialBalanceOf([who.account.address]),
      contractAddress: token.address,
      userAddress: who.account.address,
    });

  await mine(await token.write.mint([alice.account.address, 100n]));
  const handle = await token.read.confidentialBalanceOf([alice.account.address]);
  const move = [alice.account.address, bob.account.address, handle] as const;
  await assert.rejects(token.write.confidentialTransferFrom(move, { account: bob.account }), /NotOperator/);
  await mine(await token.write.confidentialTransferFrom(move));
  assert.equal(await balance(alice), 0n);
  assert.equal(await balance(bob), 100n);
});
