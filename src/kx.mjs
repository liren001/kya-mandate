// KYA shared library: identity, canonical receipts, ledger IO, publishing.
import fs from 'node:fs'; import crypto from 'node:crypto'; import { spawnSync } from 'node:child_process'; import { Wallet, getBytes } from 'ethers';
export const J = (p) => JSON.parse(fs.readFileSync(p, 'utf8'));
export const AG = J('out/agent.json');
export const MANDATE_TEXT = fs.readFileSync('public/mandate.json', 'utf8');
export const MANDATE_HASH = crypto.createHash('sha256').update(MANDATE_TEXT).digest('hex');
export const WORKER = 'https://kya.w1752845421.workers.dev';
const KEY = (process.env.KYA_INGEST_KEY || J('secrets/kya_ingest.json').key);
let wallet;
export function ethWallet() {
  if (wallet) return wallet;
  const d = J(process.env.KYA_ETH_KEY_FILE || 'secrets/eth-key.json'); const der = Buffer.from(d.priv_der_b64, 'base64'); let priv;
  try { priv = Buffer.from(crypto.createPrivateKey({ key: der, format: 'der', type: 'sec1' }).export({ format: 'jwk' }).d, 'base64url').toString('hex'); }
  catch (e) { const i = der.indexOf(Buffer.from('0201010420', 'hex')); priv = der.subarray(i + 5, i + 37).toString('hex'); }
  wallet = new Wallet('0x' + priv); return wallet;
}
export const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');
export const canonical = (o) => JSON.stringify(Object.keys(o).sort().reduce((a, k) => (a[k] = o[k], a), {}));
export async function signEth(text) { return (await ethWallet().signMessage(getBytes('0x' + Buffer.from(text, 'utf8').toString('hex')))).slice(2); }
export function loadLedger() { return fs.existsSync('out/receipts.jsonl') ? fs.readFileSync('out/receipts.jsonl', 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []; }
export function appendLedger(rec) { fs.appendFileSync('out/receipts.jsonl', JSON.stringify(rec) + '\n'); }
export const NTFY_TOPIC = J('out/ntfy.json').topic;
const CFC = process.env.CF_API_TOKEN ? { token: process.env.CF_API_TOKEN, account_id: process.env.CF_ACCOUNT_ID } : J('secrets/cf.json'); const KV_ID = J('out/cf.json')['kvid'];
export async function publish(items) {
  const out = { kv: [], inbox: [] };
  for (const it of items) {
    const body = JSON.stringify({ key: it.key, value: it.value }); const stamp = Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 7);
    const kv = spawnSync('curl', ['-s', '-m', '20', '-o', '/dev/null', '-w', '%{http_code}', '-X', 'PUT', '-H', 'Authorization: Bearer ' + CFC['token'], '-H', 'Content-Type: text/plain', '--data-binary', '@-', `https://api.cloudflare.com/client/v4/accounts/${CFC['account_id']}/storage/kv/namespaces/${KV_ID}/values/inbox%3A${stamp}`], { input: body, encoding: 'utf8', timeout: 25000 });
    let code = (kv.stdout || '').trim() || 'ERR';
    if (code !== '200') { const r2 = spawnSync('curl', ['-s', '-m', '20', '-o', '/dev/null', '-w', '%{http_code}', '-X', 'PUT', '-H', 'Authorization: Bearer ' + CFC['token'], '-H', 'Content-Type: text/plain', '--data-binary', '@-', `https://api.cloudflare.com/client/v4/accounts/${CFC['account_id']}/storage/kv/namespaces/${KV_ID}/values/inbox%3A${stamp}b`], { input: body, encoding: 'utf8', timeout: 25000 }); code = (r2.stdout || '').trim() || 'ERR'; }
    out.kv.push(code);
    let ic = 'ERR';
    for (let a = 0; a < 3; a++) { const r = spawnSync('curl', ['-s', '-m', '20', '-o', '/dev/null', '-w', '%{http_code}', '-X', 'PUT', '-H', 'Content-Type: application/json', '--data-binary', '@-', 'https://webhook.site/' + fs.readFileSync('out/inbox.uuid', 'utf8').trim()], { input: body, encoding: 'utf8', timeout: 25000 }); ic = (r.stdout || '').trim() || 'ERR'; if (ic === '200') break; await new Promise((res) => setTimeout(res, 1200)); }
    out.inbox.push(ic);
  }
  return out;
}
export async function badgeCheck(badge) {
  try { const r = await fetch('https://agent-registry-mcp.concordium.com/v1/badge-check/' + badge, { signal: AbortSignal.timeout(30000) }); return { status: r.status, json: await r.json().catch(() => null) }; }
  catch (e) { return { status: 0, json: null, error: String(e).slice(0, 120) }; }
}
export const badgePass = (bc) => bc.status === 200 && !!bc.json && bc.json.badge_valid !== false && !!bc.json.on_chain && bc.json.on_chain.status === 'Active' && !!bc.json.checks && Object.values(bc.json.checks).every((v) => v !== false && v != null);
