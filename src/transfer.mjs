// Self-transfer with memo from an account (used to anchor receipt-chain heads on-chain).
import * as ccd from '@concordium/web-sdk';
import { ConcordiumGRPCNodeClient, credentials } from '@concordium/web-sdk/nodejs';
import fs from 'node:fs';
const [, , label = 'agent', memo = '', amt = '100'] = process.argv;
const account = JSON.parse(fs.readFileSync('out/account-' + label + '.json', 'utf8')); const ctx = JSON.parse(fs.readFileSync('out/identity-context.json', 'utf8'));
const wallet = ccd.ConcordiumHdWallet.fromHex(fs.readFileSync('secrets/seed.hex', 'utf8').trim(), 'Testnet');
const signer = ccd.buildBasicAccountSigner(wallet.getAccountSigningKey(ctx.ipInfo.ipIdentity, account.identityIndex, account.credNumber).toString('hex'));
const client = new ConcordiumGRPCNodeClient('grpc.testnet.concordium.com', 20000, credentials.createSsl(), {}, 30000);
const sender = ccd.AccountAddress.fromBase58(account.address); const { nonce } = await client.getNextAccountNonce(sender);
const tx = { header: { expiry: ccd.TransactionExpiry.fromDate(new Date(Date.now() + 3600000)), nonce, sender }, payload: { toAddress: sender, amount: ccd.CcdAmount.fromMicroCcd(BigInt(amt)), memo: { data: new Uint8Array(Buffer.from(memo, 'utf8')) } }, type: ccd.AccountTransactionType.TransferWithMemo };
const sig = await ccd.signTransaction(tx, signer); const h = await client.sendAccountTransaction(tx, sig);
const res = await client.waitForTransactionFinalization(h); const s = JSON.parse(JSON.stringify(res.summary, (k, v) => (typeof v === 'bigint' ? String(v) : v)));
console.log(JSON.stringify({ txHash: h.toString(), type: s.transactionType, cost: s.cost }));
process.exit(0);
