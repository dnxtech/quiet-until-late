import assert from 'node:assert/strict';
import { getAddress } from 'viem';
import { artifact, CUSDC, loansAddress, publicClient } from './read.ts';

const address = loansAddress();
const code = await publicClient.getCode({ address });
assert.ok(code && code.length > 2, `No code at ${address}`);
const token = (await publicClient.readContract({ address, abi: artifact().abi, functionName: 'token' })) as `0x${string}`;
assert.equal(getAddress(token), getAddress(CUSDC));
console.log(`DEPLOYMENT PASS ${address}`);
