import { useCallback, useEffect, useState } from 'react';
import * as chain from './chain.ts';
import { LoanCard } from './LoanCard.tsx';
import { Offer } from './Offer.tsx';
import type { Loan } from './loans.ts';

export function App() {
  const [loans, setLoans] = useState<Loan[]>();
  const [session, setSession] = useState<chain.Session>();
  const [busy, setBusy] = useState<string>();
  const [message, setMessage] = useState<string>();
  const [now, setNow] = useState(() => BigInt(Math.floor(Date.now() / 1000)));

  const reload = useCallback(
    () => chain.readLoans().then(setLoans).catch((e) => setMessage(chain.explain(e))),
    [],
  );

  useEffect(() => {
    reload();
    const clock = setInterval(() => setNow(BigInt(Math.floor(Date.now() / 1000))), 1000);
    const poll = setInterval(reload, 8000);
    return () => {
      clearInterval(clock);
      clearInterval(poll);
    };
  }, [reload]);

  // Another account or chain means another signer: ask to connect again.
  useEffect(() => chain.watchWallet(() => setSession(undefined)), []);

  const run = async (label: string, work: () => Promise<unknown>) => {
    setBusy(label);
    setMessage(undefined);
    try {
      await work();
      await reload();
    } catch (error) {
      setMessage(chain.explain(error));
    } finally {
      setBusy(undefined);
    }
  };

  return (
    <main>
      <h1>Quiet Until Late</h1>
      <p>Your debt stays secret only while you pay it.</p>
      <p className="row">
        {session
          ? <code>{session.account}</code>
          : <button onClick={() => run('Connect', async () => setSession(await chain.connectWallet()))}>Connect wallet</button>}
      </p>
      {busy && <p className="notice">{busy}… (encryption and decryption can take 15 seconds)</p>}
      {message && <p className="notice bad">{message}</p>}
      {!chain.deployed && <p className="notice">The contract is not deployed yet.</p>}
      {session && <Offer session={session} run={run} busy={busy} />}
      <h2>Every loan, as anyone can see it</h2>
      {chain.deployed && !loans && <p>Loading the board…</p>}
      {chain.deployed && loans?.length === 0 && <p>No loans yet.</p>}
      {loans?.map((loan) => (
        <LoanCard key={`${loan.id}-${session?.account ?? ''}`} loan={loan} session={session} now={now} run={run} busy={busy} />
      ))}
    </main>
  );
}
