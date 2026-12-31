// Runs the whole loan against the real chain-97 contracts in eth_simulateV1. No key, no funds, nothing sent.
import { readFileSync } from 'node:fs';
import { createPublicClient, encodeDeployData, encodeFunctionData, getAddress, getContractAddress, http, parseAbi, toFunctionSelector, type Abi, type Address, type Hex } from 'viem';
import { bscTestnet } from 'viem/chains';
import { ZamaSDK, createConfig } from '@zama-fhe/sdk';
import { ViemProvider } from '@zama-fhe/sdk/viem';
import { bscTestnet as fheBscTestnet } from '@zama-fhe/sdk/chains';
import { node } from '@zama-fhe/sdk/node';

const rpcUrl = process.env.RPC_URL ?? 'https://bsc-testnet-rpc.publicnode.com';
const publicClient = createPublicClient({ chain: bscTestnet, transport: http(rpcUrl) });
const fheChain = { ...fheBscTestnet, network: rpcUrl };
const sdk = new ZamaSDK(createConfig({ chains: [fheChain], relayers: { [fheChain.id]: node() }, provider: new ViemProvider({ publicClient }) }));

const CUSDC: Address = '0xbD875FBC6048461f703691793049Da082CeF9e78';
const USDC: Address = '0xF468c93b4F9c5Fc72698d0674B7C5c61ceD124DC';
// Addresses with no keys and no balances: the simulation needs neither.
const who = (n: number) => getAddress(`0x00000000000000000000000000000000c0ffee0${n}`);
const [lender, cafe, emptyLender, stranger] = [who(1), who(2), who(3), who(4)];
const usd = (n: number) => BigInt(n) * 1_000_000n;

const artifact = JSON.parse(
  readFileSync(new URL('../contracts/artifacts/contracts/QuietUntilLate.sol/QuietUntilLate.json', import.meta.url), 'utf8'),
) as { abi: Abi; bytecode: Hex };
const loans = getContractAddress({ from: lender, nonce: BigInt(await publicClient.getTransactionCount({ address: lender })) });

const encrypt = async (userAddress: Address, values: bigint[]) => {
  const input = await sdk.encrypt({ values: values.map((value) => ({ type: 'euint64' as const, value })), contractAddress: loans, userAddress });
  return { handles: input.encryptedValues as Hex[], proof: input.inputProof as Hex };
};

const offered = await encrypt(lender, [usd(1000), usd(1240)]);
const repaid = await encrypt(cafe, [usd(100)]);
const empty = await encrypt(emptyLender, [usd(1), usd(1)]);

const erc20 = parseAbi(['function mint(address,uint256)', 'function approve(address,uint256) returns (bool)']);
const ctoken = parseAbi(['function wrap(address,uint256) returns (bytes32)', 'function setOperator(address,uint48)']);
type Step = { name: string; from: Address; to?: Address; data: Hex; refusal?: string };
const step = (name: string, from: Address, to: Address, abi: Abi, functionName: string, args: readonly unknown[], refusal?: string): Step =>
  ({ name, from, to, data: encodeFunctionData({ abi, functionName, args }), ...(refusal ? { refusal } : {}) });
const fund = (name: string, account: Address, amount: bigint) => [
  step(`${name}: mint`, account, USDC, erc20, 'mint', [account, amount]),
  step(`${name}: approve`, account, USDC, erc20, 'approve', [CUSDC, amount]),
  step(`${name}: wrap`, account, CUSDC, ctoken, 'wrap', [account, amount]),
  step(`${name}: setOperator`, account, CUSDC, ctoken, 'setOperator', [loans, 2 ** 47]),
];

const due = (await publicClient.getBlock()).timestamp + 600n;
const before: Step[] = [
  { name: 'deploy', from: lender, data: encodeDeployData({ abi: artifact.abi, bytecode: artifact.bytecode, args: [CUSDC] }) },
  ...fund('lender', lender, usd(10_000)),
  ...fund('cafe', cafe, usd(100)),
  step('offer', lender, loans, artifact.abi, 'offer', [cafe, due, offered.handles[0], offered.handles[1], offered.proof]),
  step('accept', cafe, loans, artifact.abi, 'accept', [1n]),
  step('repay', cafe, loans, artifact.abi, 'repay', [1n, repaid.handles[0], repaid.proof]),
  step('offer by a lender with no tokens', emptyLender, loans, artifact.abi, 'offer', [stranger, due, empty.handles[0], empty.handles[1], empty.proof]),
  step('accept without the lender approval', stranger, loans, artifact.abi, 'accept', [2n], 'ERC7984UnauthorizedSpender(address,address)'),
  step('empty lender: setOperator', emptyLender, CUSDC, ctoken, 'setOperator', [loans, 2 ** 47]),
  // The deployed token does not revert here. The local test token copies that (it moves zero).
  step('accept from a lender with no tokens', stranger, loans, artifact.abi, 'accept', [2n]),
];
const after: Step[] = [step('check after due', cafe, loans, artifact.abi, 'check', [1n])];

// viem's call type wants `to` either present or absent, never optional.
const calls = (steps: Step[]) =>
  steps.map(({ from, to, data }) => (to ? { from, to, data } : { from, data }) as { from: Address; to: Address; data: Hex });
const blocks = await publicClient.simulateBlocks({
  blocks: [{ calls: calls(before) }, { blockOverrides: { time: due + 1n }, calls: calls(after) }],
});

let failed = 0;
[before, after].forEach((steps, i) =>
  blocks[i]!.calls.forEach((result, j) => {
    const { name, refusal } = steps[j]!;
    const reason = result.status === 'success' ? '' : JSON.stringify(result.error, (_, v) => (typeof v === 'bigint' ? v.toString() : v));
    const ok = refusal
      ? result.status === 'failure' && reason.includes(toFunctionSelector(refusal))
      : result.status === 'success';
    if (!ok) failed++;
    console.log(`${ok ? 'ok  ' : 'FAIL'} ${name.padEnd(36)} gas ${result.gasUsed}${ok ? '' : `  ${reason.slice(0, 160)}`}`);
  }),
);
sdk.terminate();
console.log(failed === 0 ? 'SIMULATION PASSED' : `SIMULATION FAILED: ${failed}`);
process.exit(failed === 0 ? 0 : 1);
