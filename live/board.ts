// What anyone can see. Usage: node board.ts [Status ...] — fails unless each status appears at least once.
import { getLoan, loanCount, STATUS } from './read.ts';

const count = await loanCount();
const seen = new Set<string>();
for (let id = 1n; id <= count; id++) {
  const loan = await getLoan(id);
  const status = STATUS[loan.status]!;
  seen.add(status);
  const shown = loan.publishedShortfall ? `unpaid at due time ${Number(loan.publishedShortfall) / 1e6}` : 'amounts sealed';
  console.log(`#${id} ${loan.lender} -> ${loan.borrower}  ${status}  ${shown}`);
}
const missing = process.argv.slice(2).filter((status) => !seen.has(status));
if (missing.length) {
  console.log(`BOARD FAIL: no loan is ${missing.join(', ')}`);
  process.exit(1);
}
console.log('BOARD PASS');
