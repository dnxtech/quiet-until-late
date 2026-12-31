import { useState } from 'react';
import { isAddress, type Address } from 'viem';
import * as chain from './chain.ts';
import { parseUsd } from './loans.ts';

type Props = { session: chain.Session; run: (label: string, work: () => Promise<unknown>) => Promise<void>; busy: string | undefined };

export function Offer({ session, run, busy }: Props) {
  const [borrower, setBorrower] = useState('');
  const [principal, setPrincipal] = useState('1000');
  const [repayment, setRepayment] = useState('1050');
  const [minutes, setMinutes] = useState('10');

  const submit = () =>
    run('Offer a loan', async () => {
      if (!isAddress(borrower)) throw new Error('Enter the borrower’s wallet address');
      const term = Number(minutes);
      if (!Number.isInteger(term) || term < 2) throw new Error('Use a term of at least 2 minutes');
      await chain.offer(session, borrower as Address, term, parseUsd(principal), parseUsd(repayment));
    });

  return (
    <section className="card">
      <h2>Lend</h2>
      <label>Borrower <input value={borrower} onChange={(e) => setBorrower(e.target.value)} placeholder="0x…" /></label>
      <label>Lend (cUSDC) <input value={principal} onChange={(e) => setPrincipal(e.target.value)} /></label>
      <label>To repay (cUSDC) <input value={repayment} onChange={(e) => setRepayment(e.target.value)} /></label>
      <label>Due in (minutes) <input value={minutes} onChange={(e) => setMinutes(e.target.value)} /></label>
      <p className="row">
        <button disabled={!!busy} onClick={submit}>Offer the loan</button>
        <button disabled={!!busy} onClick={() => run('Get test money', () => chain.getTestMoney(session, 10_000_000_000n))}>
          Get 10,000 test cUSDC
        </button>
      </p>
      <p><small>The amounts are encrypted in your browser. The borrower accepts that an unpaid sum can be made public.</small></p>
    </section>
  );
}
