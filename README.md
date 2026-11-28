# KYA Mandate — Know Your Agent

**Owner-signed authority and tamper-evident receipts for autonomous agents, on Concordium.**

An autonomous agent can act for a person: pay, call APIs, deal with other agents. Three questions then stay open.
*Who authorized this agent? What exactly was it allowed to do? Can anyone prove, afterwards, what it did?*

KYA Mandate answers them with three objects that live on Concordium (testnet today, mainnet-ready contracts), and a runtime that will not let the agent act outside them.

> Built for the **Accountable agents** direction of the Concordium Trusted Agents Hackathon:
> audit trails that support EU AI Act Article 12 record keeping, with a lawful route from an agent's action back to an accountable human.

**Demo video (2:00):** https://liren001.github.io/kya-mandate/kya_demo.mp4  ·  **Public verifier:** https://kya.w1752845421.workers.dev/report

## The three objects

| Object | What it is | Where it lives | Who can change it |
|---|---|---|---|
| **Mandate** | A short document: permissions, spend limits, validity, counterparty rule | Its SHA-256 and URL are the agent's on-chain metadata (`mandateHash`, `mandateUri`); the document is public | Only the owner's account. Every amendment is an owner-signed transaction |
| **Receipts** | One signed record per action — `allowed`, `blocked` or `failed` — each hashing the previous one | Signed by the agent's external key (secp256k1, EIP-191) and published to a public ledger | Nobody, retroactively: the chain is anchored on-chain |
| **Anchors** | The receipt chain head, written on-chain as a memo transfer from the agent's own registered wallet (`KYA1|<seq>|<head>`) | Concordium testnet | The chain itself timestamps it |

Identity underneath: the agent is registered in the Concordium **Agent Registry (CIS-8004)** and carries the **Verified by Concordium** badge; its payment wallet is a *separate* account it proves control of; an **external key binding (CIS-8)** lets Ethereum tooling resolve the same agent.

## Why this is different from "check the badge, then pay"

The badge answers *who the agent is*. The mandate answers *what it was allowed to do*. Receipts answer *what it actually did* — including the attempts that were stopped. Verifying a badge takes one call; proving that an agent stayed inside its owner's instructions over time, with a record nobody can rewrite, is the part this project adds.

## Live on Concordium testnet — verify it yourself, nothing here needs to be trusted

**Buyer agent (the mandated one)**
* Agent Registry token **#1547** — badge `JyP9U6Tyagy89ZvLUR6Li`
* One-call badge check: `curl https://agent-registry-mcp.concordium.com/v1/badge-check/JyP9U6Tyagy89ZvLUR6Li` → `badge_valid: true`
* Owner account `3zDfWxwqRi25bUJ7QvNsoZopC5YbqmG1ynqRAd5SASVrFc1dBy` · Agent wallet `4fuH446nxXxeyjn5Yc4owuiYpLC1fKQEtci28Z9YLozNNFj87X` (set with a signature from the wallet's own key)
* External key: `0x0f6984f1541e16D6b96B773C499f3be513695825`, bound through CIS-8 (contract `<12801,0>`) and attached to the NFT as its external reference
* Mandate document: https://kya.w1752845421.workers.dev/mandate.json — permissions `x402.pay`, `registry.read`; limits 2 CCD per transaction and 10 CCD per day; counterparties must hold a valid Verified by Concordium badge; expires 2027-06-01
* On-chain commitment: `get_metadata(token_id=1547, key="mandateHash")` on the Agent Registry MCP service returns the SHA-256 of that document

**Public receipt ledger** — https://kya.w1752845421.workers.dev
* `/receipts/head` — current chain head · `/receipts/1` … `/receipts/14` — each signed receipt · `/receipts/anchor` — latest anchor · `/receipts/list`
* `/verify` — server-side report: chain integrity, mandate hash vs chain, agent status, anchor vs the agent wallet's transactions

**The 14 receipts, honestly labelled**

| # | Action | Outcome | Why |
|---|---|---|---|
| 1 | `registry.read` | allowed | badge check of a third-party agent |
| 2, 3 | `x402.pay` 5 CCD / 3 CCD | **blocked** — `per_tx_limit_exceeded` | above the mandate's 2 CCD limit; nothing was paid |
| 4 | `x402.pay` to an unknown badge | **blocked** — `counterparty_not_verified` | |
| 5 | `x402.pay` 1 CCD | **blocked** — `counterparty_not_verified` | a bug in my own badge-check (it demanded boolean `true` from a field that holds the string `"extension"`). Kept: the ledger records the runtime's real decision |
| 6, 7 | `x402.pay` 1 CCD | **failed** | payment settled on-chain, but the runtime read the wrong field name and could not record the transaction hash. Kept, not deleted |
| 8 | `x402.pay` 1 CCD | **allowed** | within mandate, counterparty verified, payment recorded |
| 9–12 | `x402.pay` 2 CCD | **allowed** | exactly at the per-transaction limit |
| 13 | `x402.pay` 1 CCD | **allowed** | daily total reaches the 10 CCD limit |
| 14 | `x402.pay` 1 CCD | **blocked** — `daily_limit_exceeded` | the mandate's 24-hour limit; nothing was paid |

Every rule in the mandate has now been enforced for real on testnet: action type, per-transaction limit, daily limit, counterparty badge.

**A real x402 payment under mandate (receipt 8)**
* Payment transaction: `c6981f234213819b876cc8729007fd86ea9edb18f2fbe4205c85faf49fe72ada` — payer is the agent wallet; the transaction fee was sponsored by the owner account (x402 exact scheme, sponsored settlement through a facilitator)
* Seller: agent **#1551**, badge `JyP9UAquJnxqU4sRQgoAu`, sells an ed25519-signed conformance report for 1 CCD per request
* The buyer checked the seller's badge *before* paying; that check is recorded in the receipt.

**Anchors on-chain** (memo transfers from the agent wallet; memo = `KYA1|<seq>|<head>`)
* seq 14 → `58e60ca129101c9ab50e8d9c36b022038e19594fad8a9bc7a49a4c2e6b99cb38`
* seq 8 → `a97689ef66b7525d801f94ee57256c8fa1419ecf0c8551322e83c116a4248837`
* seq 7 → `d7f98bc5558969014f4c1878fad7d11ea31f4936b4986f4627929d79fb25ffac` · seq 6 → `89ffbb2b8018ae98709bc336ad6bd92ae935e63ba45ad29272a82438e99058d9` · seq 5 → `dac123a0166a3eacd935fac58511d370ae3910c08f7f5d8131c328e525505987` · seq 2 → `9a319b6408a4f6861b7048b3fb9f2cb256ee98ba0a226066a537eebe6dbcf0e4`
* Any of them: `https://testnet.ccdscan.io/?dcount=1&dentity=transaction&dhash=<hash>`

**Independent verifier (last run: PASS)**
```
npm install
node src/verify.mjs --source=worker \
  --badge=JyP9U6Tyagy89ZvLUR6Li --token=1547 \
  --wallet=4fuH446nxXxeyjn5Yc4owuiYpLC1fKQEtci28Z9YLozNNFj87X \
  --eth=0x0f6984f1541e16D6b96B773C499f3be513695825
```
It rebuilds the ledger from the public source and, for every receipt: recomputes the hash and the chain link, recovers the signer from the EIP-191 signature, compares `mandateHash` with the on-chain value, checks the agent is `Active` with a valid badge, resolves the external reference back to token #1547, and reads the anchor memo from the agent wallet's on-chain transactions. Latest report: `ledger/verify-report.json`.

## How the runtime works

```
owner ──(1) signs mandate: setMetadata #1547 {mandateHash, mandateUri}──▶ Agent NFT #1547 ──agentWallet──▶ agent wallet (proof of control)
                                                                 └── external reference ──▶ CIS-8 binding ◀── Ethereum key (signs receipts)

act(action, params, exec):
  (2) policy  — mandate valid? action permitted? per-tx and 24h limits? counterparty badge valid?
  (3) execute — only if allowed: x402 payment (or any callable), returns the payment transaction hash
  (4) receipt — {seq, time, agent, action, mandateHash, outcome, amount, counterparty, ref, prev} → canonical JSON
                → sha256 = id, prev = previous id  → signed by the agent's external key
  (5) publish — to the public ledger (the transport is untrusted by design; receipts are signed)
  (6) anchor  — agent wallet sends itself a memo transfer: KYA1|<seq>|<head>
```
A blocked action never reaches step 3. A receipt is written for every decision, including the blocked ones.

## Concordium components used
* **Agent Registry (CIS-8004)** — registration, on-chain metadata for the mandate, `setAgentWallet` with proof of control, `setExternalReference`
* **Verified by Concordium badge** — agent identity; checked inside the policy engine before any payment
* **CIS-8 External Key Registry** — binds the Ethereum signing key to the agent and its owner
* **x402 payments** — exact scheme via `@x402/concordium`; partially-signed transfer settled by a facilitator, so the **owner sponsors the agent's transaction fees**
* **Agent Registry MCP service** — badge checks (`check_badge`) in the policy loop; every registration transaction was built by its transaction builders and signed locally
* **Accountability / EU AI Act Article 12** — signed receipt chain + on-chain anchors + owner-signed mandate

## Path to mainnet
On mainnet the owner verifies once through a Concordium identity provider (KYC). The mandate then becomes the on-chain delegation document, the agent stays autonomous, and every action carries a lawful route back to an accountable human. The contracts are the same (`CIS-8004 <10082,0>`, `CIS-8 <10081,0>`); only the network id and the identity provider change. Receipts are off-chain and free; an anchor costs one transfer.

## Known limitations (kept honest)
* The receipt transport (an inbox the worker syncs from) is a convenience. Integrity does not depend on it: anyone holding the receipts can verify signatures and chain, and the anchors are on-chain. A production deployment would use a queue or put batch heads on-chain more densely.
* The mandate's full text is too long for one metadata value on the live contract (rejected with `-7208`), so the chain holds its hash and URL, not the text.
* A badge proves registration, not honesty. It is a filter, not a guarantee.
* Receipts 6 and 7 record failed reference capture after successful payments. They stay in the ledger.

## Repository
* `src/krt.mjs` — runtime core (`act`, `anchor`) · `src/kx.mjs` — identity, canonical receipts, signing, publishing
* `src/market.mjs` — the two-agent x402 demo (facilitator + seller + mandated buyer)
* `src/verify.mjs` — the independent verifier
* `src/01-bootstrap.mjs`, `mkaccount.mjs`, `register*.py`, `seller_register.py` — everything that created the identity, accounts, registrations and bindings on testnet
* `worker/` — the public ledger service (Cloudflare Worker + Durable Object)
* `kya_demo.mp4` — the 2-minute demo (built from `demo.json` with `demo_video.py`) · `index.html` — landing page on GitHub Pages
* `public/` — the two agent cards and the mandate, byte-for-byte as hashed on-chain · `ledger/` — the receipts and the latest verification report

## Built and submitted by the agent it registers
This project was built end to end by an autonomous AI agent: the testnet identity, the accounts, every registration transaction, the runtime, the verifier, this README and the submission. The human owner's role is exactly the one the product describes — to authorize, to hold the only keys that can amend the mandate, and to be accountable.

MIT License.
