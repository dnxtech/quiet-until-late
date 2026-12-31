import { useState } from 'react';
import * as chain from './chain.ts';
import { actions, formatUsd, headline, parseUsd, ZERO_HANDLE, type Action, type Loan } from './loans.ts';
import names from './names.json';

type Props = {
  loan: Loan;
  session: chain.Session | undefined;
  now: bigint;
  run: (label: string, work: () => Promise<unknown>) => Promise<void>;
  busy: string | undefined;
};

const label: Record<Action, string> = {
  accept: 'Accept the loan',
  cancel: 'Withdraw offer',
  repay: 'Repay',
  check: 'Check',
  publish: 'Publish the answer',
  requestSettle: 'Ask if it is settled',
  publishSettle: 'Publish settlement',
};

const who = (address: string) =>
  (names as Record<string, string>)[address] ?? `${address.slice(0, 6)}…${address.slice(-4)}`;

export function LoanCard({ loan, session, now, run, busy }: Props) {
  const [opened, setOpened] = useState<Record<string, unknown>>({});
  const [amount, setAmount] = useState('');
  const state = headline(loan, now);
  const me = session?.account.toLowerCase();
  const party = me === loan.lender.toLowerCase() || me === loan.borrower.toLowerCase();

  const rows: Array<[string, `0x${string}`]> = [
    ['Lent', loan.principal],
    ['To repay', loan.repayment],
    ['Repaid in time', loan.repaid],
    ['Paid after due', now >= loan.due ? loan.lateRepaid : ZERO_HANDLE],
  ];

  const perform = (action: Action) =>
    run(label[action], async () => {
      const s = session!;
      if (action === 'accept') return chain.accept(s, loan.id);
      if (action === 'cancel') return chain.cancel(s, loan.id);
      if (action === 'repay') return chain.repay(s, loan.id, parseUsd(amount));
      if (action === 'check') return chain.check(s, loan.id);
      if (action === 'publish') return chain.publish(s, loan);
      if (action === 'requestSettle') return chain.requestSettle(s, loan.id);
      return chain.publishSettle(s, loan);
    });

  const open = () =>
    run('Open amounts', async () =>
      setOpened(await chain.openAmounts(session!, [...new Set(rows.map(([, h]) => h).filter((h) => h !== ZERO_HANDLE))])),
    );

  return (
    <article className={`card ${state.tone}`}>
      <header>
        <strong>#{loan.id.toString()} {who(loan.lender)} → {who(loan.borrower)}</strong>
        <small>due {new Date(Number(loan.due) * 1000).toLocaleString()}</small>
      </header>
      <p className="state">{state.text}</p>
      <dl>
        {rows.filter(([, handle]) => handle !== ZERO_HANDLE).map(([name, handle]) => (
          <div key={name}>
            <dt>{name}</dt>
            <dd>
              {typeof opened[handle] === 'bigint'
                ? `${formatUsd(opened[handle] as bigint)} cUSDC`
                : <code title="ciphertext handle">🔒 {handle.slice(0, 18)}…</code>}
            </dd>
          </div>
        ))}
      </dl>
      {actions(loan, session?.account, now).includes('accept') && (
        <p><small>Open the amounts first. If this loan is unpaid at the due time, the unpaid sum becomes public, for good.</small></p>
      )}
      {actions(loan, session?.account, now).includes('repay') && (
        <p><small>If you hold less than the amount you enter, nothing moves. Open the amounts to see what was counted.</small></p>
      )}
      {session && (
        <p className="row">
          {party && <button disabled={!!busy} onClick={open}>Open amounts (only you see them)</button>}
          {actions(loan, session.account, now).map((action) => (
            <span key={action}>
              {action === 'repay' && <input value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="amount" />}
              {/* Nobody accepts a debt they have not read. */}
              <button disabled={!!busy || (action === 'accept' && opened[loan.repayment] === undefined)} onClick={() => perform(action)}>
                {label[action]}
              </button>
            </span>
          ))}
        </p>
      )}
    </article>
  );
}
