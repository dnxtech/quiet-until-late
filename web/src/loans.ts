export const Status = { None: 0, Offered: 1, Cancelled: 2, Open: 3, Checking: 4, Paid: 5, Late: 6, SettledLate: 7 } as const;

export const ZERO_HANDLE = `0x${'0'.repeat(64)}` as const;

export type Loan = {
  id: bigint;
  lender: `0x${string}`;
  borrower: `0x${string}`;
  due: bigint;
  status: number;
  publishedShortfall: bigint;
  principal: `0x${string}`;
  repayment: `0x${string}`;
  owed: `0x${string}`;
  repaid: `0x${string}`;
  shortfall: `0x${string}`;
  lateRepaid: `0x${string}`;
  settled: `0x${string}`;
};

export type Action = 'accept' | 'cancel' | 'repay' | 'check' | 'publish' | 'requestSettle' | 'publishSettle';

export function formatUsd(value: bigint): string {
  const whole = (value / 1_000_000n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  const cents = (value % 1_000_000n).toString().padStart(6, '0').slice(0, 2);
  return cents === '00' ? whole : `${whole}.${cents}`;
}

export function parseUsd(text: string): bigint {
  const match = /^(\d{1,9})(?:\.(\d{1,6}))?$/.exec(text.trim().replace(/,/g, ''));
  if (!match) throw new Error('Enter an amount like 1240 or 12.50');
  return BigInt(match[1]!) * 1_000_000n + BigInt((match[2] ?? '').padEnd(6, '0'));
}

export function headline(loan: Loan, now: bigint): { text: string; tone: 'sealed' | 'good' | 'bad' | 'wait' } {
  switch (loan.status) {
    case Status.Offered:
      return { text: now < loan.due ? 'Offered. Waiting for the borrower.' : 'Offer expired.', tone: 'wait' };
    case Status.Cancelled:
      return { text: 'Offer withdrawn.', tone: 'wait' };
    case Status.Open:
      return now < loan.due
        ? { text: 'Sealed. Not due yet.', tone: 'sealed' }
        : { text: 'Past due. Anyone can check it.', tone: 'wait' };
    case Status.Checking:
      return { text: 'Checking. Waiting for the decrypted answer.', tone: 'wait' };
    case Status.Paid:
      return { text: 'Paid. The amounts stay sealed.', tone: 'good' };
    case Status.Late:
      return { text: `Unpaid at the due time: ${formatUsd(loan.publishedShortfall)} cUSDC`, tone: 'bad' };
    case Status.SettledLate:
      return { text: `Settled late. ${formatUsd(loan.publishedShortfall)} cUSDC was unpaid at the due time.`, tone: 'wait' };
    default:
      return { text: 'No such loan.', tone: 'wait' };
  }
}

/** What the connected wallet (or nobody) can do with a loan right now. */
export function actions(loan: Loan, me: string | undefined, now: bigint): Action[] {
  const is = (address: string) => me?.toLowerCase() === address.toLowerCase();
  const found: Action[] = [];
  if (loan.status === Status.Offered) {
    if (is(loan.borrower) && now < loan.due) found.push('accept');
    if (is(loan.borrower) || is(loan.lender)) found.push('cancel');
  }
  if (is(loan.borrower) && (loan.status === Status.Open || loan.status === Status.Checking || loan.status === Status.Late))
    found.push('repay');
  if (loan.status === Status.Open && now >= loan.due) found.push('check');
  if (loan.status === Status.Checking) found.push('publish');
  if (loan.status === Status.Late) {
    if (loan.settled !== ZERO_HANDLE) found.push('publishSettle');
    else if (is(loan.borrower) || is(loan.lender)) found.push('requestSettle');
  }
  return found;
}
