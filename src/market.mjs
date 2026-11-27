// x402 two-agent demo in one process: facilitator (sponsor = owner), seller (registered agent, 1 CCD per report), buyer (mandated agent).
import http from 'node:http'; import fs from 'node:fs'; import crypto from 'node:crypto'; import * as ccd from '@concordium/web-sdk';
import { ExactConcordiumScheme } from '@x402/concordium/exact/client';
import { ExactConcordiumScheme as FacScheme } from '@x402/concordium/exact/facilitator';
import { toConcordiumFacilitatorSigner, CONCORDIUM_TESTNET_CAIP2 as NETWORK } from '@x402/concordium';
import { act, anchor } from './krt.mjs';
const J = (p) => JSON.parse(fs.readFileSync(p, 'utf8'));
const ctx = J('out/identity-context.json'); const wallet = ccd.ConcordiumHdWallet.fromHex(fs.readFileSync('secrets/seed.hex', 'utf8').trim(), 'Testnet');
const key = (cred) => wallet.getAccountSigningKey(ctx.ipInfo.ipIdentity, 0, cred).toString('hex');
const OWNER = J('out/account-owner.json'), AGENT = J('out/account-agent.json'), SELLER = J('out/account-seller.json'), S = J('out/seller.json');
const PRICE = '1000000';
const R = () => ({ scheme: 'exact', network: NETWORK, amount: PRICE, asset: 'CCD', payTo: SELLER.address, maxTimeoutSeconds: 120, extra: { feePayer: OWNER.address }, resource: 'kya-conformance-report', description: 'Signed conformance report for a receipt ledger', mimeType: 'application/json' });
console.log('network', NETWORK, '| feePayer', OWNER.address, '| seller', SELLER.address, '| buyer', AGENT.address);
const fac = new FacScheme({ signer: [toConcordiumFacilitatorSigner(OWNER.address, key(0), { host: 'grpc.testnet.concordium.com', port: 20000, useTls: true, network: NETWORK })], requireFinalization: true });
const body = (q) => new Promise((res) => { let b = ''; q.on('data', (c) => (b += c)); q.on('end', () => res(b)); });
const send = (s, code, o) => { s.writeHead(code, { 'content-type': 'application/json' }); s.end(JSON.stringify(o)); };
http.createServer(async (q, s) => { const u = new URL(q.url, 'http://x');
  if (u.pathname === '/supported') return send(s, 200, { kinds: [{ x402Version: 2, scheme: 'exact', network: NETWORK, extra: { feePayer: OWNER.address } }], signers: { [NETWORK]: [OWNER.address] } });
  if (u.pathname === '/verify' || u.pathname === '/settle') { try { const { paymentPayload, paymentRequirements } = JSON.parse(await body(q)); return send(s, 200, await (u.pathname === '/verify' ? fac.verify(paymentPayload, paymentRequirements) : fac.settle(paymentPayload, paymentRequirements))); } catch (e) { return send(s, 400, { error: e.message }); } }
  send(s, 404, { error: 'not found' });
}).listen(8402, '127.0.0.1');
let served = 0;
http.createServer(async (q, s) => { const u = new URL(q.url, 'http://x');
  if (u.pathname === '/conformance' && q.method === 'POST') {
    await body(q); const requirements = R(); const h = q.headers['payment-signature'] ?? q.headers['x-payment'];
    if (!h) return send(s, 402, { x402Version: 2, resource: { url: '/conformance', description: requirements.description, mimeType: 'application/json' }, accepts: [requirements] });
    let paymentPayload; try { paymentPayload = JSON.parse(Buffer.from(h, 'base64').toString('utf8')); } catch { return send(s, 402, { error: 'invalid payment header' }); }
    if (!paymentPayload.payload) paymentPayload = { x402Version: 2, payload: paymentPayload };
    const v = await fac.verify(paymentPayload, requirements); if (!v.isValid) return send(s, 402, { error: 'verification failed: ' + (v.invalidReason || '') });
    const st = await fac.settle(paymentPayload, requirements); if (!st.success) return send(s, 402, { error: 'settlement failed: ' + (st.errorReason || '') });
    served++;
    const report = { statement: 'Conformance report issued to a mandated agent after x402 payment', seller: S.badge, paidBy: AGENT.address, amountMicroCcd: PRICE, payment: st.transactionHash, served, issuedAt: new Date().toISOString() };
    const text = JSON.stringify(report); const sk = Buffer.from(key(2), 'hex'); const pkcs8 = Buffer.concat([Buffer.from('302e020100300506032b657004220420', 'hex'), sk]);
    const signature = crypto.sign(null, Buffer.from(text), crypto.createPrivateKey({ key: pkcs8, format: 'der', type: 'pkcs8' })).toString('hex');
    return send(s, 200, { report, reportCanonical: text, signature, signatureAlgorithm: 'ed25519 by seller account key', tx: st });
  }
  send(s, 404, { error: 'not found' });
}).listen(8403, '127.0.0.1');
const buyer = new ExactConcordiumScheme({ accountAddress: ccd.AccountAddress.fromBase58(AGENT.address), signer: ccd.buildBasicAccountSigner(key(1)) });
const buy = async () => { const pp = await buyer.createPaymentPayload(2, R()); const header = Buffer.from(JSON.stringify({ x402Version: 2, scheme: 'exact', network: NETWORK, accepted: R(), payload: pp.payload })).toString('base64');
  const r = await fetch('http://127.0.0.1:8403/conformance', { method: 'POST', headers: { 'content-type': 'application/json', 'payment-signature': header }, body: '{}' }); const j = await r.json();
  if (r.status !== 200) throw new Error('seller ' + r.status + ' ' + JSON.stringify(j).slice(0, 160)); const TX = j.tx?.transaction || null; console.log('service result', JSON.stringify({ txKeys: Object.keys(j.tx || {}), payment: TX, served: j.report?.served })); return { ref: TX, extra: { sellerSignature: j.signature.slice(0, 24), report: j.report.statement } }; };
try {
  if (process.argv[2] !== 'buy') {
  await act('x402.pay', { amountMicroCcd: '3000000', counterpartyBadge: S.badge, counterpartyName: 'KYA Verify Service' });                 // over the per-tx limit -> blocked, nothing is paid
  await act('x402.pay', { amountMicroCcd: PRICE, counterpartyBadge: 'JyP9UWYKh54TD2MUJDfqCAAAAAAAAAAAAAAAAAAAAAAAAAA' });                 // malformed/unverified badge -> blocked
  }
  await act('x402.pay', { amountMicroCcd: PRICE, counterpartyBadge: S.badge, counterpartyName: 'KYA Verify Service' }, buy);               // within mandate -> real payment
  await anchor('after x402 purchase');
} catch (e) { console.log('DEMO ERROR', String(e && e.stack || e).slice(0, 600)); }
process.exit(0);
