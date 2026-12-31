// Signing helpers. Keys come from the environment and are never printed.
import { createWalletClient, http, parseAbi, parseEther, type Abi, type Address, type Hex } from 'viem';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';
import { bscTestnet } from 'viem/chains';
import { ZamaSDK } from '@zama-fhe/sdk';
import { createConfig } from '@zama-fhe/sdk/viem';
import { bscTestnet as fheBscTestnet } from '@zama-fhe/sdk/chains';
import { node } from '@zama-fhe/sdk/node';
import { artifact, CUSDC, getLoan, loanCount, loansAddress, publicClient, rpcUrl, USDC } from './read.ts';

const fheChain = { ...fheBscTestnet, network: rpcUrl };
export const usd = (n: number) => BigInt(n) * 1_000_000n;
const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));

export function party(privateKey: Hex) {
  const account = privateKeyToAccount(privateKey);
  const wallet = createWalletClient({ account, chain: bscTestnet, transport: http(rpcUrl) });
  const sdk = new ZamaSDK(
    createConfig({ chains: [fheChain], publicClient, walletClient: wallet, relayers: { [fheChain.id]: node() } }),
  );
  return { account, wallet, sdk, address: account.address };
}

export type Party = ReturnType<typeof party>;

export function deployer(): Party {
  const value = process.env.DEPLOYER_PK;
  if (!value) throw new Error('Set DEPLOYER_PK in ../.env (a throwaway BSC testnet key)');
  return party((value.startsWith('0x') ? value : `0x${value}`) as Hex);
}

/** A borrower used once: a new key that lives only in this process. */
export const throwaway = () => party(generatePrivateKey());

export async function confirm(hash: Hex, label: string) {
  const receipt = await publicClient.waitForTransactionReceipt({ hash, confirmations: 2 });
  if (receipt.status !== 'success') throw new Error(`${label} reverted: ${hash}`);
  console.log(`${label}  gas ${receipt.gasUsed}  tx ${hash}`);
  return receipt;
}

export async function send(p: Party, address: Address, abi: Abi, functionName: string, args: readonly unknown[]) {
  const hash = await p.wallet.writeContract({ address, abi, functionName, args, chain: bscTestnet, account: p.account });
  return confirm(hash, functionName);
}

export async function topUp(from: Party, to: Party, tbnb: string) {
  const hash = await from.wallet.sendTransaction({
    account: from.account, chain: bscTestnet, to: to.address, value: parseEther(tbnb),
  });
  await confirm(hash, `gas money ${tbnb} tBNB`);
}

const erc20 = parseAbi(['function mint(address,uint256)', 'function approve(address,uint256) returns (bool)']);
const ctoken = parseAbi(['function wrap(address,uint256) returns (bytes32)', 'function setOperator(address,uint48)']);

/** Mints test USDC, wraps it, and lets the loan contract move it for a day. */
export async function fund(p: Party, amount: bigint) {
  await send(p, USDC, erc20, 'mint', [p.address, amount]);
  await send(p, USDC, erc20, 'approve', [CUSDC, amount]);
  await send(p, CUSDC, ctoken, 'wrap', [p.address, amount]);
  await send(p, CUSDC, ctoken, 'setOperator', [loansAddress(), Math.floor(Date.now() / 1000) + 86_400]);
}

async function encrypt(p: Party, values: bigint[]) {
  const input = await p.sdk.encrypt({
    values: values.map((value) => ({ type: 'euint64' as const, value })),
    contractAddress: loansAddress(),
    userAddress: p.address,
  });
  return { handles: input.encryptedValues as Hex[], proof: input.inputProof as Hex };
}

const call = (p: Party, functionName: string, args: readonly unknown[]) =>
  send(p, loansAddress(), artifact().abi, functionName, args);

export async function offer(lender: Party, borrower: Party, principal: bigint, repayment: bigint, seconds: number) {
  const input = await encrypt(lender, [principal, repayment]);
  const due = (await publicClient.getBlock()).timestamp + BigInt(seconds);
  await call(lender, 'offer', [borrower.address, due, input.handles[0], input.handles[1], input.proof]);
  return { id: await loanCount(), due };
}

export const accept = (borrower: Party, id: bigint) => call(borrower, 'accept', [id]);

export async function repay(borrower: Party, id: bigint, amount: bigint) {
  const input = await encrypt(borrower, [amount]);
  await call(borrower, 'repay', [id, input.handles[0], input.proof]);
}

export async function waitUntil(due: bigint) {
  while ((await publicClient.getBlock()).timestamp <= due) await sleep(5_000);
}

/** The relayer can lag behind the block that allowed the decryption, so retry for a while. */
async function decryptPublic(p: Party, handle: Hex) {
  for (let attempt = 1; ; attempt++) {
    const started = Date.now();
    try {
      const result = await p.sdk.decryption.decryptPublicValues([handle]);
      console.log(`public decrypt ${Date.now() - started} ms (attempt ${attempt})`);
      return { value: result.clearValues[handle], proof: result.decryptionProof };
    } catch (error) {
      if (attempt === 8) throw error;
      await sleep(5_000);
    }
  }
}

export async function checkAndPublish(p: Party, id: bigint) {
  await call(p, 'check', [id]);
  const answer = await decryptPublic(p, (await getLoan(id)).shortfall);
  const shortfall = BigInt(answer.value as bigint);
  await call(p, 'publish', [id, shortfall, answer.proof]);
  return shortfall;
}

export async function settle(p: Party, id: bigint) {
  await call(p, 'requestSettle', [id]);
  const answer = await decryptPublic(p, (await getLoan(id)).settled);
  const settled = Boolean(answer.value);
  await call(p, 'publishSettle', [id, settled, answer.proof]);
  return settled;
}

/** A user decryption: a signature, no transaction. */
export async function read(p: Party, handles: Hex[]) {
  await p.sdk.permits.grantPermit([loansAddress()]);
  const started = Date.now();
  const clear = await p.sdk.decryption.decryptValues(
    handles.map((encryptedValue) => ({ encryptedValue, contractAddress: loansAddress() })),
  );
  console.log(`user decrypt ${Date.now() - started} ms`);
  return handles.map((handle) => clear[handle] as bigint);
}
