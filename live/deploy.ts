import { writeFileSync } from 'node:fs';
import { bscTestnet } from 'viem/chains';
import { confirm, deployer } from './lib.ts';
import { artifact, CUSDC, deploymentFile } from './read.ts';

const lender = deployer();
const { abi, bytecode } = artifact();
const hash = await lender.wallet.deployContract({ abi, bytecode, args: [CUSDC], chain: bscTestnet, account: lender.account });
const receipt = await confirm(hash, 'deploy');
if (!receipt.contractAddress) throw new Error(`Not deployed: ${hash}`);
writeFileSync(deploymentFile, `${JSON.stringify({ chainId: bscTestnet.id, loans: receipt.contractAddress }, null, 2)}\n`);
console.log(`QuietUntilLate at ${receipt.contractAddress}`);
lender.sdk.terminate();
process.exit(0);
