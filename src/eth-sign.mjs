import fs from 'node:fs'; import crypto from 'node:crypto';
import { Wallet, getBytes } from 'ethers';
const d = JSON.parse(fs.readFileSync('/home/z/my-project/.secrets/evm_mcp.json', 'utf8'));
const der = Buffer.from(d.priv_der_b64, 'base64'); let priv;
try { priv = Buffer.from(crypto.createPrivateKey({ key: der, format: 'der', type: 'sec1' }).export({ format: 'jwk' }).d, 'base64url').toString('hex'); }
catch (e) { const i = der.indexOf(Buffer.from('0201010420', 'hex')); priv = der.subarray(i + 5, i + 37).toString('hex'); }
const w = new Wallet('0x' + priv);
const ecdh = crypto.createECDH('secp256k1'); ecdh.setPrivateKey(Buffer.from(priv, 'hex')); const PUB = ecdh.getPublicKey('hex');
if (w.address.toLowerCase() !== d.address.toLowerCase()) { console.error('ADDRESS MISMATCH', w.address, d.address); process.exit(1); }
const sig = await w.signMessage(getBytes('0x' + process.argv[2].replace(/^0x/, '')));
console.log(JSON.stringify({ address: w.address, pubkey: PUB, sig: sig.slice(2) }));
