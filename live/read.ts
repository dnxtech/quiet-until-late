// Read-only access to the deployment. No key.
import { readFileSync } from 'node:fs';
import { createPublicClient, http, type Abi, type Address, type Hex } from 'viem';
import { bscTestnet } from 'viem/chains';

export const rpcUrl = process.env.RPC_URL ?? 'https://bsc-testnet-rpc.publicnode.com';
export const publicClient = createPublicClient({ chain: bscTestnet, transport: http(rpcUrl) });

export const CUSDC: Address = '0xbD875FBC6048461f703691793049Da082CeF9e78';
export const USDC: Address = '0xF468c93b4F9c5Fc72698d0674B7C5c61ceD124DC';
export const STATUS = ['None', 'Offered', 'Cancelled', 'Open', 'Checking', 'Paid', 'Late', 'SettledLate'] as const;
export const deploymentFile = new URL('../web/src/deployment.json', import.meta.url);

export function artifact(): { abi: Abi; bytecode: Hex } {
  const path = new URL('../contracts/artifacts/contracts/QuietUntilLate.sol/QuietUntilLate.json', import.meta.url);
  return JSON.parse(readFileSync(path, 'utf8')) as { abi: Abi; bytecode: Hex };
}

export function loansAddress(): Address {
  const { loans } = JSON.parse(readFileSync(deploymentFile, 'utf8')) as { loans: Address };
  if (/^0x0{40}$/.test(loans)) throw new Error('Not deployed: web/src/deployment.json holds the zero address');
  return loans;
}

export type Loan = {
  lender: Address;
  borrower: Address;
  due: bigint;
  status: number;
  publishedShortfall: bigint;
  principal: Hex;
  repayment: Hex;
  owed: Hex;
  repaid: Hex;
  shortfall: Hex;
  lateRepaid: Hex;
  settled: Hex;
};

export const getLoan = async (id: bigint) =>
  (await publicClient.readContract({ address: loansAddress(), abi: artifact().abi, functionName: 'getLoan', args: [id] })) as Loan;

export const loanCount = async () =>
  (await publicClient.readContract({ address: loansAddress(), abi: artifact().abi, functionName: 'loanCount' })) as bigint;
