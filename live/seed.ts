// Puts one repaid, one still sealed and one late loan on the board, and labels the demo wallets.
import { readFileSync, writeFileSync } from 'node:fs';
import { accept, checkAndPublish, deployer, fund, offer, repay, throwaway, topUp, usd, waitUntil } from './lib.ts';

const lender = deployer();
const bakery = throwaway();
await topUp(lender, bakery, '0.0006');
await fund(lender, usd(10_000));
await fund(bakery, usd(500));

// A borrower with any loan past due is blocked, so every loan is accepted before the first due time passes.
const open = await offer(lender, bakery, usd(2_000), usd(2_100), 30 * 86_400);
await accept(bakery, open.id);

const late = await offer(lender, bakery, usd(1_000), usd(1_240), 400);
await accept(bakery, late.id);
await repay(bakery, late.id, usd(100));

const paid = await offer(lender, bakery, usd(500), usd(525), 200);
await accept(bakery, paid.id);
await repay(bakery, paid.id, usd(525));

await waitUntil(late.due);
await checkAndPublish(lender, paid.id);
await checkAndPublish(lender, late.id);

const namesFile = new URL('../web/src/names.json', import.meta.url);
const names = JSON.parse(readFileSync(namesFile, 'utf8')) as Record<string, string>;
const labelled = { ...names, [lender.address]: 'Harbour Drinks', [bakery.address]: 'Corner Bakery' };
writeFileSync(namesFile, `${JSON.stringify(labelled, null, 2)}\n`);
console.log('SEED PASS');
lender.sdk.terminate();
bakery.sdk.terminate();
process.exit(0);
