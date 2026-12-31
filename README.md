<!-- readme-schema: R1-web-app v1 -->
# Quiet Until Late

A trade loan on BSC testnet whose amounts stay encrypted while you pay on time. Miss the due time and the unpaid sum can be made public.

## Demo

[Demo video, 83 seconds](https://dnxtech.github.io/quiet-until-late/demo.mp4)

[Live site](https://dnxtech.github.io/quiet-until-late/) (BSC testnet; the board needs no wallet)

![The public board](media/board.png)

## What it does

A supplier that lends against stock has two bad choices on a public chain: publish every customer's credit line, or keep it off chain where the next supplier cannot see that a customer did not pay. Quiet Until Late keeps the loan's amounts encrypted with Zama FHE, so only lender and borrower read them. After the due time anyone can press Check. A repaid loan shows "paid" and nothing else. A late loan shows exactly what was unpaid, with a decryption proof verified on chain, and that borrower gets no new loan through the contract until it is settled.

## Quickstart

```bash
cd contracts && npm install && npm test
```

```bash
cd contracts && npm run build && cd ../live && npm install && node simulate.ts
```

The second command runs offer, accept, repay and check against the real BSC testnet contracts without a key or funds. Publishing the answer needs a funded run.

## Built at BNB Privacy Hackathon

Entered in the Zama track (Confidential Onchain Finance). Built by one person with an AI coding assistant. Everything in this repository was written during the event.

## How it works

1. The lender encrypts the amount and the repayment figure in the browser and offers the loan.
2. The borrower opens both figures (user decryption) and accepts. The contract pulls confidential cUSDC from the lender.
3. The borrower repays, in part or in full. Amounts stay encrypted.
4. After the due time, anyone calls `check`. The contract computes `owed - repaid` under encryption and marks only that result publicly decryptable.
5. Anyone calls `publish` with the decrypted value and its proof. Zero means paid.
6. A late borrower can still pay. Either party can then ask for one public yes or no: is it settled?

### Confidentiality design

| Value | Who can decrypt |
|---|---|
| Amount lent, repayment figure, owed, repaid | lender and borrower |
| Shortfall, only after the due time | everyone |
| "Settled" answer after late payments | everyone |

Public: both addresses, the due time, every status change and the published unpaid sum.

Limits: either party already has permission on the loan's values and can publish them early through the Zama ACL. An address is not an identity: a borrower with a published debt can start a new wallet. Wrapping USDC shows the wrapped amount. Zama's gateway records which wallet asked to encrypt or decrypt.

Not audited. Testnet only.

## Tech stack

Solidity 0.8.28 with `@fhevm/solidity`, Hardhat 3 with the FHEVM mock, ERC-7984 cUSDCMock on BSC testnet, `@zama-fhe/sdk`, React, viem, Vite.

## Run locally

```bash
cd web && npm install && npm run dev
```

| Variable | Used by | Purpose |
|---|---|---|
| `DEPLOYER_PK` | `live/` scripts | funded BSC testnet key that deploys and lends |
| `RPC_URL` | `live/` scripts | optional RPC endpoint |

The web app needs no environment variable. It reads the contract address from `web/src/deployment.json`.

## Contract addresses

| network | address | explorer |
|---|---|---|
| BSC testnet, QuietUntilLate | `0x07a373e87f58368ee9d1310ad91176a4b9c3ca62` | https://testnet.bscscan.com/address/0x07a373e87f58368ee9d1310ad91176a4b9c3ca62 |
| BSC testnet, cUSDCMock (Zama) | `0xbD875FBC6048461f703691793049Da082CeF9e78` | https://testnet.bscscan.com/address/0xbD875FBC6048461f703691793049Da082CeF9e78 |

[QuietUntilLate on BscScan](https://testnet.bscscan.com/address/0x07a373e87f58368ee9d1310ad91176a4b9c3ca62)

## Roadmap

- Bind a borrower to a verified business identity, so a new wallet does not reset the record.
- Instalments and extensions agreed by both sides.
- An audit before any mainnet use.

## License

MIT
