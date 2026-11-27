// KYA independent verifier: rebuilds the receipt ledger from a public source and checks every claim against the chain.
// usage: node verify.mjs [--source=ntfy|worker] [--topic=...] [--badge=...] [--token=...] [--agent=...] [--wallet=...] [--eth=...]
import fs from 'node:fs'; import crypto from 'node:crypto'; import { spawnSync } from 'node:child_process'; import { verifyMessage, getBytes } from 'ethers';
const args = Object.fromEntries(process.argv.slice(2).map((a) => { const [k, v] = a.replace(/^--/, '').split('='); return [k, v ?? true]; }));
const AGF = fs.existsSync('out/agent.json') ? JSON.parse(fs.readFileSync('out/agent.json', 'utf8')) : {};
const NF = fs.existsSync('out/ntfy.json') ? JSON.parse(fs.readFileSync('out/ntfy.json', 'utf8')) : {};
const AG = { badge: args.badge || AGF.badge, token_id: args.token || AGF.token_id, agent: args.wallet || AGF.agent, eth: args.eth || AGF.eth_address, ext: AGF.external_key };
const WORKER = args.worker || 'https://kya.w1752845421.workers.dev'; const MCP = 'https://agent-registry-mcp.concordium.com/mcp?network=testnet';
const sh = (cmd, opts) => { const r = spawnSync(cmd[0], cmd.slice(1), { encoding: 'utf8', timeout: 45000, ...opts }); return (r.stdout || '').trim(); };
const curl = (url, extra = []) => sh(['curl', '-s', '-m', '30', ...extra, url]);
const curlIn = (url, body, extra = []) => sh(['curl', '-s', '-m', '40', '-X', 'POST', '-H', 'Content-Type: application/json', '-H', 'Accept: application/json, text/event-stream', ...extra, '--data-binary', '@-', url], { input: JSON.stringify(body) });
let SID = null;
function mcp(name, a) {
  if (SID === null) { const r = sh(['curl', '-s', '-m', '30', '-D', '-', '-X', 'POST', '-H', 'Content-Type: application/json', '-H', 'Accept: application/json, text/event-stream', '--data-binary', '@-', MCP], { input: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'kya-verifier', version: '0.1' } } }) }); const m = r.match(/mcp-session-id:\s*(\S+)/i); SID = m ? m[1] : ''; }
  const out = curlIn(MCP, { jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name, arguments: { ...a, network: 'testnet' } } }, SID ? ['-H', 'Mcp-Session-Id: ' + SID] : []);
  const lines = out.split('\n').filter((l) => l.startsWith('data:')); const last = lines.length ? lines[lines.length - 1].slice(5).trim() : out;
  try { return JSON.parse(JSON.parse(last).result.content[0].text); } catch (e) { return { _raw: last.slice(0, 200) }; }
}
const canonical = (o) => JSON.stringify(Object.keys(o).sort().reduce((a, k) => (a[k] = o[k], a), {}));
const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');
function findMemo(o, acc = []) { if (o && typeof o === 'object') { for (const [k, v] of Object.entries(o)) { if (k === 'memo' && typeof v === 'string') acc.push(v); else findMemo(v, acc); } } return acc; }
async function main() {
  const source = args.source || 'inbox'; let items = [];
  if (source === 'worker') { const keys = JSON.parse(curl(WORKER + '/receipts/list') || '{}').keys || []; for (const k of keys) items.push({ key: k, value: curl(WORKER + '/receipts/' + k.replace('receipt:', '')) }); }
  else if (source === 'inbox') { for (let page = 1; page <= 3; page++) { const j = JSON.parse(curl('https://webhook.site/token/' + (fs.readFileSync('out/inbox.uuid', 'utf8').trim()) + '/requests?sorting=asc&per_page=100&page=' + page) || '{}'); for (const q of (j.data || [])) { try { items.push({ at: q.created_at, item: JSON.parse(q.content) }); } catch (e) {} } if ((j.data || []).length < 100) break; } items = items.sort((a, b) => String(a.at).localeCompare(String(b.at))).map((x) => x.item); }
  else { const raw = curl('https://ntfy.sh/' + (args.topic || NF.topic) + '/json?poll=1&since=all', ['-H', 'Accept: application/x-ndjson']); for (const line of raw.split('\n')) { if (!line.startsWith('{')) continue; try { items.push(JSON.parse(JSON.parse(line).message)); } catch (e) {} } }
  const byKey = {}; for (const it of items) if (it && it.key && typeof it.value === 'string') byKey[it.key] = it.value;
  const recs = Object.keys(byKey).filter((k) => /^receipt:\d+$/.test(k)).map((k) => JSON.parse(byKey[k])).sort((a, b) => a.receipt.seq - b.receipt.seq);
  const head = byKey['receipt:head'] ? JSON.parse(byKey['receipt:head']) : null; const anchor = byKey['receipt:anchor'] ? JSON.parse(byKey['receipt:anchor']) : null;
  const R = { source, receipts: recs.length, problems: [] }; let prev = '0'.repeat(64); let sigOk = 0, chainOk = 0;
  for (const r of recs) {
    const text = canonical(r.receipt); const id = sha256(text);
    if (id !== r.id) R.problems.push('hash mismatch seq ' + r.receipt.seq);
    if (r.receipt.prev !== prev) R.problems.push('chain break at seq ' + r.receipt.seq); else chainOk++;
    prev = r.id;
    let rec = null; try { rec = verifyMessage(getBytes('0x' + Buffer.from(text, 'utf8').toString('hex')), '0x' + r.signature); } catch (e) {}
    if (rec && rec.toLowerCase() === String(r.signer).toLowerCase() && (!AG.eth || rec.toLowerCase() === AG.eth.toLowerCase())) sigOk++; else R.problems.push('signature invalid seq ' + r.receipt.seq);
  }
  if (head && recs.length && head.head !== prev) R.problems.push('published head != recomputed head');
  R.chain_intact = chainOk === recs.length && R.problems.filter((p) => p.startsWith('chain')).length === 0;
  R.signatures_valid = sigOk; R.signer = AG.eth || null;
  const mandateUrl = curlIn.length && (mcp('get_metadata', { token_id: AG.token_id, key: 'mandateUri' }) || {}).value_text;
  const mh = (mcp('get_metadata', { token_id: AG.token_id, key: 'mandateHash' }) || {}).value_text;
  let mtext = mandateUrl ? curl(mandateUrl) : ''; let mandateSource = mandateUrl || null;
  if (!mtext && fs.existsSync('public/mandate.json')) { mtext = fs.readFileSync('public/mandate.json', 'utf8'); mandateSource = 'local copy'; }
  R.mandate = { url: mandateUrl, source: mandateSource, on_chain_hash: mh, recomputed_hash: mtext ? sha256(mtext) : null };
  R.mandate.hash_matches = !!mtext && mh === R.mandate.recomputed_hash;
  R.receipts_cite_mandate = recs.every((r) => r.receipt.mandateHash === mh);
  try { const bc = JSON.parse(curl('https://agent-registry-mcp.concordium.com/v1/badge-check/' + AG.badge)); R.agent = { status: bc.on_chain?.status, badge_valid: bc.badge_valid, checks_all_pass: !!bc.checks && Object.values(bc.checks).every((v) => v !== false && v != null), owner: bc.on_chain?.owner_account }; } catch (e) { R.agent = { error: String(e).slice(0, 100) }; }
  if (AG.ext) { const x = mcp('agent_by_external_reference', { external_reference: { kind: 'Cis8', contract_address: { index: 12801, subindex: 0 }, key: AG.ext } }); R.external_reference_resolves_to_token = x && String(x.token_id) === String(AG.token_id); }
  if (AG.token_id) { const w = mcp('get_agent_wallet', { token_id: AG.token_id }); R.wallet = { on_chain: (w || {}).agent_wallet, expected: AG.agent, match: (w || {}).agent_wallet === AG.agent }; }
  if (anchor && recs.length) {
    const txs = JSON.parse(curl('https://wallet-proxy.testnet.concordium.com/v3/accTransactions/' + AG.agent + '?limit=50') || '{}').transactions || [];
    const t = txs.find((x) => x.transactionHash === anchor.txHash); const memos = t ? findMemo(t.details).map((m) => Buffer.from(m.replace(/^0x/, ''), 'hex').toString('utf8')) : [];
    R.anchor = { seq: anchor.seq, txHash: anchor.txHash, on_chain_type: t ? t.details?.type : null, memo: memos[0] || null, memo_matches_head: memos.some((m) => m === 'KYA1|' + anchor.seq + '|' + anchor.head) && anchor.head === prev && recs[recs.length - 1].receipt.seq === anchor.seq };
  } else R.anchor = null;
  R.outcomes = recs.reduce((a, r) => (a[r.receipt.outcome] = (a[r.receipt.outcome] || 0) + 1, a), {});
  R.verdict = R.chain_intact && sigOk === recs.length && R.mandate.hash_matches && R.receipts_cite_mandate && R.agent.status === 'Active' && R.agent.checks_all_pass && !!R.anchor?.memo_matches_head ? 'PASS' : 'FAIL';
  fs.writeFileSync('out/verify-report.json', JSON.stringify(R, null, 1));
  console.log(JSON.stringify({ verdict: R.verdict, source, receipts: recs.length, chain_intact: R.chain_intact, signatures_valid: sigOk, mandate: R.mandate.hash_matches, receipts_cite_mandate: R.receipts_cite_mandate, agent: R.agent.status, checks: R.agent.checks_all_pass, ext_ref: R.external_reference_resolves_to_token, wallet: R.wallet?.match, anchor: R.anchor, outcomes: R.outcomes, problems: R.problems.slice(0, 6) }));
}
main().catch((e) => { console.log(JSON.stringify({ error: String(e).slice(0, 300) })); process.exit(1); });
