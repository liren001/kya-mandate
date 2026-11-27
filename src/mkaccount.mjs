// Create one more account on the testnet identity (credential number N) and request faucet CCD.
import * as ccd from '@concordium/web-sdk';
import { ConcordiumGRPCNodeClient, credentials } from '@concordium/web-sdk/nodejs';
import fs from 'node:fs';
const [, , credArg = '2', label = 'seller'] = process.argv; const credNumber = Number(credArg);
const f = `out/account-${label}.json`; if (fs.existsSync(f)) { console.log('exists', fs.readFileSync(f, 'utf8')); process.exit(0); }
const ctx = JSON.parse(fs.readFileSync('out/identity-context.json', 'utf8')); const idObj = JSON.parse(fs.readFileSync('out/identity-object.json', 'utf8'));
const seedHex = fs.readFileSync('secrets/seed.hex', 'utf8').trim(); const wallet = ccd.ConcordiumHdWallet.fromHex(seedHex, 'Testnet');
const client = new ConcordiumGRPCNodeClient('grpc.testnet.concordium.com', 20000, credentials.createSsl(), {}, 30000);
const gc = await client.getCryptographicParameters(); const expiry = ccd.TransactionExpiry.fromDate(new Date(Date.now() + 3600000));
const credTx = ccd.createCredentialPayload({ ipInfo: ctx.ipInfo, globalContext: gc, arsInfos: ctx.arsInfos, idObject: idObj.value, revealedAttributes: [], seedAsHex: seedHex, net: 'Testnet', identityIndex: 0, credNumber }); credTx.expiry = expiry;
const sigs = [await ccd.signCredentialTransaction(credTx, wallet.getAccountSigningKey(ctx.ipInfo.ipIdentity, 0, credNumber).toString('hex'))];
const addr = ccd.getAccountAddress(credTx.unsignedCdi.credId).address; await client.sendCredentialDeploymentTransaction(ccd.serializeCredentialDeploymentPayload(sigs, credTx), expiry);
fs.writeFileSync(f, JSON.stringify({ address: addr, identityIndex: 0, credNumber, label }, null, 1)); console.log(label, 'ADDRESS', addr);
await new Promise((r) => setTimeout(r, 8000));
try { const r = await fetch(`https://wallet-proxy.testnet.concordium.com/v0/testnetGTUDrop/${addr}`, { method: 'PUT' }); console.log('faucet', r.status, (await r.text()).slice(0, 100)); } catch (e) { console.log('faucet ERR', String(e).slice(0, 100)); }
process.exit(0);
