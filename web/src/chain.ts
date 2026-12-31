import { createPublicClient, createWalletClient, custom, http, parseAbi, type Address, type EIP1193Provider } from 'viem';
import { bscTestnet } from 'viem/chains';
import { ZamaSDK, createConfig } from '@zama-fhe/sdk';
import { createConfig as createWalletConfig, ViemProvider } from '@zama-fhe/sdk/viem';
import { bscTestnet as fheBscTestnet } from '@zama-fhe/sdk/chains';
import { web } from '@zama-fhe/sdk/web';
import deployment from './deployment.json';
import type { Loan } from './loans.ts';

export const loansAddress = deployment.loans as Address;
export const deployed = !/^0x0{40}$/.test(loansAddress);
export const cusdcAddress: Address = '0xbD875FBC6048461f703691793049Da082CeF9e78';
export const usdcAddress: Address = '0xF468c93b4F9c5Fc72698d0674B7C5c61ceD124DC';

export const loansAbi = parseAbi([
  'struct Loan { address lender; address borrower; uint64 due; uint8 status; uint64 publishedShortfall; bytes32 principal; bytes32 repayment; bytes32 owed; bytes32 repaid; bytes32 shortfall; bytes32 lateRepaid; bytes32 settled; }',
  'function loanCount() view returns (uint256)',
  'function isBlocked(address borrower) view returns (bool)',
  'function getLoan(uint256 id) view returns (Loan)',
  'function offer(address borrower, uint64 due, bytes32 encPrincipal, bytes32 encRepayment, bytes inputProof) returns (uint256)',
  'function cancel(uint256 id)',
  'function accept(uint256 id)',
  'function repay(uint256 id, bytes32 encAmount, bytes inputProof)',
  'function check(uint256 id)',
  'function publish(uint256 id, uint64 shortfall, bytes decryptionProof)',
  'function requestSettle(uint256 id)',
  'function publishSettle(uint256 id, bool settled, bytes decryptionProof)',
  'error BadTerms()',
  'error BorrowerBlocked()',
  'error NotParty()',
  'error WrongStatus()',
  'error TooLate()',
  'error NotDue()',
  'error TooManyOpen()',
  // Raised by the token when a transfer is refused.
  'error ERC7984UnauthorizedSpender(address holder, address spender)',
]);

const usdcAbi = parseAbi(['function mint(address, uint256)', 'function approve(address, uint256) returns (bool)']);
const cusdcAbi = parseAbi([
  'function wrap(address to, uint256 amount) returns (bytes32)',
  'function setOperator(address operator, uint48 until)',
  'function isOperator(address holder, address spender) view returns (bool)',
  'function confidentialBalanceOf(address) view returns (bytes32)',
]);

const rpcUrl = 'https://bsc-testnet-rpc.publicnode.com';
export const publicClient = createPublicClient({ chain: bscTestnet, transport: http(rpcUrl) });
const fheChain = { ...fheBscTestnet, network: rpcUrl };
const relayers = { [fheChain.id]: web() };
const contract = { address: loansAddress, abi: loansAbi } as const;

export async function readLoans(): Promise<Loan[]> {
  if (!deployed) return [];
  const count = await publicClient.readContract({ ...contract, functionName: 'loanCount' });
  const ids = Array.from({ length: Number(count) }, (_, i) => count - BigInt(i)).slice(0, 20);
  return Promise.all(
    ids.map(async (id) => ({ id, ...(await publicClient.readContract({ ...contract, functionName: 'getLoan', args: [id] })) })),
  );
}

let reader: ZamaSDK | undefined;

/** A public decryption and its KMS proof. Needs no wallet. The relayer can lag behind the chain, so retry. */
async function decryptPublic(handle: `0x${string}`) {
  reader ??= new ZamaSDK(createConfig({ chains: [fheChain], relayers, provider: new ViemProvider({ publicClient }) }));
  for (let attempt = 1; ; attempt++) {
    try {
      const result = await reader.decryption.decryptPublicValues([handle]);
      return { value: result.clearValues[handle], proof: result.decryptionProof };
    } catch (error) {
      if (attempt === 8) throw error;
      await new Promise((done) => setTimeout(done, 5_000));
    }
  }
}

const injected = () => (window as unknown as { ethereum?: EIP1193Provider }).ethereum;

export type Session = Awaited<ReturnType<typeof connectWallet>>;

export async function connectWallet() {
  const ethereum = injected();
  if (!ethereum) throw new Error('No browser wallet found. The board works without one.');
  const [account] = await ethereum.request({ method: 'eth_requestAccounts' });
  if (!account) throw new Error('The wallet returned no account');
  const walletClient = createWalletClient({ account, chain: bscTestnet, transport: custom(ethereum) });
  try {
    await walletClient.switchChain({ id: bscTestnet.id });
  } catch {
    await walletClient.addChain({ chain: bscTestnet });
  }
  const sdk = new ZamaSDK(createWalletConfig({ chains: [fheChain], publicClient, walletClient, ethereum, relayers }));
  return { account, walletClient, sdk };
}

/** Calls `onStale` when the wallet moves to another account or chain. Returns the cleanup. */
export function watchWallet(onStale: () => void): () => void {
  const ethereum = injected();
  if (!ethereum) return () => {};
  const changed = () => onStale();
  ethereum.on('accountsChanged', changed);
  ethereum.on('chainChanged', changed);
  return () => {
    ethereum.removeListener('accountsChanged', changed);
    ethereum.removeListener('chainChanged', changed);
  };
}

/** Estimates first, so a refusal is reported by name and costs no gas. Waits two blocks: public RPC reads can lag. */
async function send(s: Session, request: Parameters<Session['walletClient']['writeContract']>[0]) {
  await publicClient.estimateContractGas(request as Parameters<typeof publicClient.estimateContractGas>[0]);
  // Some wallets default to ten times the testnet price, so suggest the network's own.
  const gasPrice = await publicClient.getGasPrice();
  const hash = await s.walletClient.writeContract({ ...request, gasPrice } as typeof request);
  const receipt = await publicClient.waitForTransactionReceipt({ hash, confirmations: 2 });
  if (receipt.status !== 'success') throw new Error(`Transaction reverted: ${hash}`);
}

const on = (s: Session) => ({ abi: loansAbi, address: loansAddress, chain: bscTestnet, account: s.account }) as const;
const usdcOn = (s: Session) => ({ abi: usdcAbi, address: usdcAddress, chain: bscTestnet, account: s.account }) as const;
const cusdcOn = (s: Session) => ({ abi: cusdcAbi, address: cusdcAddress, chain: bscTestnet, account: s.account }) as const;

/** Test money: mint public USDCMock and wrap it into the confidential token. */
export async function getTestMoney(s: Session, amount: bigint) {
  await send(s, { ...usdcOn(s), functionName: 'mint', args: [s.account, amount] });
  await send(s, { ...usdcOn(s), functionName: 'approve', args: [cusdcAddress, amount] });
  await send(s, { ...cusdcOn(s), functionName: 'wrap', args: [s.account, amount] });
}

/** The loan contract moves confidential tokens as an operator. The approval lasts one day. */
async function ensureOperator(s: Session) {
  const approved = await publicClient.readContract({
    address: cusdcAddress, abi: cusdcAbi, functionName: 'isOperator', args: [s.account, loansAddress],
  });
  if (approved) return;
  const until = Math.floor(Date.now() / 1000) + 86_400;
  await send(s, { ...cusdcOn(s), functionName: 'setOperator', args: [loansAddress, until] });
}

async function encrypt(s: Session, values: bigint[]) {
  return s.sdk.encrypt({
    values: values.map((value) => ({ type: 'euint64' as const, value })),
    contractAddress: loansAddress,
    userAddress: s.account,
  });
}

export async function offer(s: Session, borrower: Address, minutes: number, principal: bigint, repayment: bigint) {
  // Ask first: a blocked borrower is refused before anything is encrypted or approved.
  const blocked = await publicClient.readContract({
    address: loansAddress, abi: loansAbi, functionName: 'isBlocked', args: [borrower],
  });
  if (blocked) throw new Error('BorrowerBlocked');
  await ensureOperator(s);
  const input = await encrypt(s, [principal, repayment]);
  const due = (await publicClient.getBlock()).timestamp + BigInt(minutes * 60);
  const [encPrincipal, encRepayment] = input.encryptedValues as `0x${string}`[];
  await send(s, { ...on(s), functionName: 'offer', args: [borrower, due, encPrincipal!, encRepayment!, input.inputProof] });
}

export const accept = (s: Session, id: bigint) => send(s, { ...on(s), functionName: 'accept', args: [id] });
export const cancel = (s: Session, id: bigint) => send(s, { ...on(s), functionName: 'cancel', args: [id] });

export async function repay(s: Session, id: bigint, amount: bigint) {
  await ensureOperator(s);
  const input = await encrypt(s, [amount]);
  const [encAmount] = input.encryptedValues as `0x${string}`[];
  await send(s, { ...on(s), functionName: 'repay', args: [id, encAmount!, input.inputProof] });
}

const readLoan = async (id: bigint): Promise<Loan> => ({
  id,
  ...(await publicClient.readContract({ address: loansAddress, abi: loansAbi, functionName: 'getLoan', args: [id] })),
});

export async function publish(s: Session, loan: Loan) {
  const answer = await decryptPublic(loan.shortfall);
  await send(s, { ...on(s), functionName: 'publish', args: [loan.id, BigInt(answer.value as bigint), answer.proof] });
}

/** One button: ask on-chain, decrypt the answer, publish it with its proof. */
export async function check(s: Session, id: bigint) {
  await send(s, { ...on(s), functionName: 'check', args: [id] });
  await publish(s, await readLoan(id));
}

export async function publishSettle(s: Session, loan: Loan) {
  const answer = await decryptPublic(loan.settled);
  await send(s, { ...on(s), functionName: 'publishSettle', args: [loan.id, Boolean(answer.value), answer.proof] });
}

export async function requestSettle(s: Session, id: bigint) {
  await send(s, { ...on(s), functionName: 'requestSettle', args: [id] });
  await publishSettle(s, await readLoan(id));
}

/** A user decryption: the wallet signs a permit, and only this browser learns the amounts. */
export async function openAmounts(s: Session, handles: readonly `0x${string}`[]) {
  await s.sdk.permits.grantPermit([loansAddress]);
  return s.sdk.decryption.decryptValues(handles.map((encryptedValue) => ({ encryptedValue, contractAddress: loansAddress })));
}

const refusals: Record<string, string> = {
  BorrowerBlocked: 'Refused: this borrower has an unpaid or overdue debt on record.',
  TooLate: 'The due time has passed, so the offer can no longer be accepted.',
  NotDue: 'The due time has not passed yet.',
  WrongStatus: 'This loan has already moved on. Reload the board.',
  BadTerms: 'Use another wallet as borrower and a term of at least one minute.',
  TooManyOpen: 'This borrower already has eight open loans.',
  ERC7984UnauthorizedSpender: 'The lender’s approval for this app has expired. The lender has to withdraw this offer and offer again.',
};

export function explain(error: unknown): string {
  const text = error instanceof Error ? error.message : String(error);
  const known = Object.keys(refusals).find((name) => text.includes(name));
  return known ? refusals[known]! : text.split('\n')[0]!;
}
