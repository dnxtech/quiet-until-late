import { network } from 'hardhat';

export const usd = (n: number) => BigInt(n) * 1_000_000n;
export const Status = { None: 0, Offered: 1, Cancelled: 2, Open: 3, Checking: 4, Paid: 5, Late: 6, SettledLate: 7 } as const;

export async function setup() {
  const { viem, fhevm } = await network.create();
  const testClient = await viem.getTestClient();
  const client = await viem.getPublicClient();
  const [lender, cafe, other, second] = await viem.getWalletClients();
  const token = await viem.deployContract('TestConfidentialToken');
  const loans = await viem.deployContract('QuietUntilLate', [token.address]);
  const mine = async (hash: `0x${string}`) => client.waitForTransactionReceipt({ hash });

  type Wallet = typeof lender;
  const fund = async (who: Wallet, amount: bigint) => mine(await token.write.mint([who.account.address, amount]));
  const allow = async (who: Wallet) =>
    mine(await token.write.setOperator([loans.address, 2 ** 47], { account: who.account }));

  const encrypt = async (as: Wallet, values: bigint[]) => {
    const input = await fhevm.client.encryptValues({
      values: values.map((value) => ({ type: 'euint64' as const, value })),
      contractAddress: loans.address,
      userAddress: as.account.address,
    });
    return { handles: input.encryptedValues as `0x${string}`[], proof: input.inputProof as `0x${string}` };
  };

  const now = async () => (await client.getBlock()).timestamp;

  const offer = async (principal: bigint, repayment: bigint, borrower: Wallet = cafe, from: Wallet = lender) => {
    const due = (await now()) + 3600n;
    const input = await encrypt(from, [principal, repayment]);
    await mine(
      await loans.write.offer([borrower.account.address, due, input.handles[0]!, input.handles[1]!, input.proof], {
        account: from.account,
      }),
    );
    return { id: await loans.read.loanCount(), due };
  };

  const accept = async (id: bigint, who: Wallet = cafe) => mine(await loans.write.accept([id], { account: who.account }));

  const repay = async (id: bigint, amount: bigint, who: Wallet = cafe) => {
    const input = await encrypt(who, [amount]);
    return mine(await loans.write.repay([id, input.handles[0]!, input.proof], { account: who.account }));
  };

  const pastDue = async (due: bigint) => {
    await testClient.setNextBlockTimestamp({ timestamp: due + 1n });
    await testClient.mine({ blocks: 1 });
  };
  const check = async (id: bigint) => mine(await loans.write.check([id], { account: other.account }));

  /** What the web app does off-chain: public decrypt, keeping the KMS proof. */
  const shortfallOf = async (id: bigint) => {
    const loan = await loans.read.getLoan([id]);
    const result = await fhevm.helpers.decryptPublicUint64WithSignatures({ euint64: loan.shortfall });
    return { value: BigInt(result.clearValue), proof: result.checkSignaturesArgs.decryptionProof as `0x${string}` };
  };

  const publish = async (id: bigint) => {
    const answer = await shortfallOf(id);
    await mine(await loans.write.publish([id, answer.value, answer.proof], { account: other.account }));
    return answer.value;
  };

  const open = async (handle: `0x${string}`, contractAddress: `0x${string}`, as: Wallet) =>
    fhevm.helpers.decryptUint64({ euint64: handle, contractAddress, userAddress: as.account.address });

  const balance = async (who: Wallet) =>
    open(await token.read.confidentialBalanceOf([who.account.address]), token.address, who);

  /** A funded lender and a funded café, both letting the loan contract move their tokens. */
  const ready = async () => {
    await fund(lender, usd(10_000));
    await fund(cafe, usd(100));
    await allow(lender);
    await allow(cafe);
  };

  return { fhevm, loans, token, lender, cafe, other, second, mine, fund, allow, encrypt, offer, accept, repay, pastDue, check, shortfallOf, publish, open, balance, ready, now };
}
