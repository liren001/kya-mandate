// Sign + submit an UpdateContract transaction built by the Agent Registry MCP service.
import * as ccd from '@concordium/web-sdk';
import { ConcordiumGRPCNodeClient, credentials } from '@concordium/web-sdk/nodejs';
import fs from 'node:fs';
const [, , specPath, accountPath = 'out/account-owner.json', outPath = 'out/last-tx.json'] = process.argv;
const spec = JSON.parse(fs.readFileSync(specPath, 'utf8'));
const account = JSON.parse(fs.readFileSync(accountPath, 'utf8'));
const ctx = JSON.parse(fs.readFileSync('out/identity-context.json', 'utf8'));
const seedHex = fs.readFileSync('secrets/seed.hex', 'utf8').trim();
const wallet = ccd.ConcordiumHdWallet.fromHex(seedHex, 'Testnet');
const signingKey = wallet.getAccountSigningKey(ctx.ipInfo.ipIdentity, account.identityIndex, account.credNumber).toString('hex');
const signer = ccd.buildBasicAccountSigner(signingKey);
const client = new ConcordiumGRPCNodeClient('grpc.testnet.concordium.com', 20000, credentials.createSsl(), {}, 30000);
const sender = ccd.AccountAddress.fromBase58(account.address);
const { nonce } = await client.getNextAccountNonce(sender);
const tx = {
    header: { expiry: ccd.TransactionExpiry.fromDate(new Date(Date.now() + 3600000)), nonce, sender },
    payload: {
        amount: ccd.CcdAmount.zero(),
        address: ccd.ContractAddress.create(BigInt(spec.contract_address.index), BigInt(spec.contract_address.subindex)),
        receiveName: ccd.ReceiveName.fromString(spec.receive_name),
        message: ccd.Parameter.fromHexString(spec.parameter_hex),
        maxContractExecutionEnergy: ccd.Energy.create(BigInt(spec.energy || spec.suggested_energy)),
    },
    type: ccd.AccountTransactionType.Update,
};
const signature = await ccd.signTransaction(tx, signer);
const txHash = await client.sendAccountTransaction(tx, signature);
console.log('TX HASH: ' + txHash.toString());
const res = await client.waitForTransactionFinalization(txHash);
const j = JSON.parse(JSON.stringify(res.summary, (k, v) => (typeof v === 'bigint' ? v.toString() : v)));
console.log('STATUS: ' + JSON.stringify(j).slice(0, 1200));
fs.writeFileSync(outPath, JSON.stringify({ txHash: txHash.toString(), receive_name: spec.receive_name, summary: j }, null, 1));
process.exit(0);
