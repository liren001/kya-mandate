import * as ccd from '@concordium/web-sdk';
import fs from 'node:fs'; import crypto from 'node:crypto';
const [, , hexMsg, cred] = process.argv;
const ctx = JSON.parse(fs.readFileSync('out/identity-context.json', 'utf8'));
const wallet = ccd.ConcordiumHdWallet.fromHex(fs.readFileSync('secrets/seed.hex', 'utf8').trim(), 'Testnet');
const sk = Buffer.from(wallet.getAccountSigningKey(ctx.ipInfo.ipIdentity, 0, Number(cred)).toString('hex'), 'hex');
const pkcs8 = Buffer.concat([Buffer.from('302e020100300506032b657004220420', 'hex'), sk]);
console.log(crypto.sign(null, Buffer.from(hexMsg.replace(/^0x/, ''), 'hex'), crypto.createPrivateKey({ key: pkcs8, format: 'der', type: 'pkcs8' })).toString('hex'));
