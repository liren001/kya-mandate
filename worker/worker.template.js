// KYA Mandate — public ledger surface. Static docs are baked in at deploy time; receipts live in a Durable Object
// that syncs from two transports (Cloudflare KV inbox + webhook inbox). Every receipt is signed, so the transport is untrusted.
const FILES = __FILES__;
const INBOX = '__INBOX__';
const DEBUG = 'https://webhook.site/__WEBHOOK__';
const dbg = (o) => { try { return fetch(DEBUG + '?d=' + encodeURIComponent(JSON.stringify(o).slice(0, 1500)), { method: 'POST', body: 'x' }).catch(() => {}); } catch (e) { return Promise.resolve(); } };
const AG = { token: 1547, badge: 'JyP9U6Tyagy89ZvLUR6Li', wallet: '4fuH446nxXxeyjn5Yc4owuiYpLC1fKQEtci28Z9YLozNNFj87X', eth: '0x0f6984f1541e16D6b96B773C499f3be513695825' };
const canon = (o) => JSON.stringify(Object.keys(o).sort().reduce((a, k) => (a[k] = o[k], a), {}));
const sha = async (s) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))].map((b) => b.toString(16).padStart(2, '0')).join('');
async function mcpMeta(token, key) {
  const base = 'https://agent-registry-mcp.concordium.com/mcp?network=testnet'; const H = { 'content-type': 'application/json', accept: 'application/json, text/event-stream' };
  try {
    const i = await fetch(base, { method: 'POST', headers: H, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'kya', version: '1' } } }), signal: AbortSignal.timeout(15000) });
    const sid = i.headers.get('mcp-session-id');
    const r = await fetch(base, { method: 'POST', headers: sid ? { ...H, 'mcp-session-id': sid } : H, body: JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'get_metadata', arguments: { network: 'testnet', token_id: token, key } } }), signal: AbortSignal.timeout(15000) });
    const t = await r.text(); const line = t.split('\n').filter((l) => l.startsWith('data:')).pop() || t; const inner = JSON.parse(JSON.parse(line).result.content[0].text); return inner.value_text || inner.value_hex || null;
  } catch (e) { return 'ERR ' + String(e).slice(0, 80); }
}
const findMemos = (o, acc = []) => { if (o && typeof o === 'object') for (const [k, v] of Object.entries(o)) { if (k === 'memo' && typeof v === 'string') acc.push(v); else findMemos(v, acc); } return acc; };
async function verifyLedger(stub) {
  const c = await stub.fetch(new Request('https://do/cached-verify')); if (c.status === 200) return await c.json();
  const all = await (await stub.fetch(new Request('https://do/verify'))).json(); const it = all.items || {};
  const recs = Object.keys(it).filter((k) => /^receipt:\d+$/.test(k)).map((k) => JSON.parse(it[k])).sort((a, b) => a.receipt.seq - b.receipt.seq);
  const out = { agent: AG, receipts: recs.length, outcomes: {}, problems: [], checked_at: new Date().toISOString() };
  let prev = '0'.repeat(64), ok = true;
  for (const r of recs) { const id = await sha(canon(r.receipt)); if (id !== r.id) { ok = false; out.problems.push('hash mismatch seq ' + r.receipt.seq); } if (r.receipt.prev !== prev) { ok = false; out.problems.push('chain break at seq ' + r.receipt.seq); } prev = id; out.outcomes[r.receipt.outcome] = (out.outcomes[r.receipt.outcome] || 0) + 1; }
  out.chain_intact = ok; out.head = prev;
  const head = it['receipt:head'] ? JSON.parse(it['receipt:head']) : null; out.published_head_matches = !!head && head.head === prev;
  const mh = await sha(FILES['mandate.json'] || ''); out.mandate = { sha256_of_published_document: mh, receipts_cite_it: recs.every((r) => r.receipt.mandateHash === mh) };
  out.mandate.on_chain_hash = await mcpMeta(AG.token, 'mandateHash'); out.mandate.matches_chain = out.mandate.on_chain_hash === mh;
  try { const bc = await (await fetch('https://agent-registry-mcp.concordium.com/v1/badge-check/' + AG.badge, { signal: AbortSignal.timeout(15000) })).json(); out.agent_status = { status: bc.on_chain && bc.on_chain.status, badge_valid: bc.badge_valid }; } catch (e) { out.agent_status = { error: String(e).slice(0, 80) }; }
  const an = it['receipt:anchor'] ? JSON.parse(it['receipt:anchor']) : null;
  if (an) { try { const tx = await (await fetch('https://wallet-proxy.testnet.concordium.com/v3/accTransactions/' + AG.wallet + '?limit=50', { signal: AbortSignal.timeout(15000) })).json(); const t = (tx.transactions || []).find((x) => x.transactionHash === an.txHash); const memos = t ? findMemos(t.details).map((m) => new TextDecoder().decode(Uint8Array.from((m.replace(/^0x/, '').match(/../g) || []).map((h) => parseInt(h, 16))))) : []; out.anchor = { seq: an.seq, txHash: an.txHash, on_chain: !!t, memo: memos[0] || null }; out.anchor.matches_head = !!t && an.seq === recs.length && an.head === prev && memos.some((m) => m === 'KYA1|' + an.seq + '|' + an.head); } catch (e) { out.anchor = { error: String(e).slice(0, 80) }; } } else { out.anchor = null; }
  out.signature_check = 'not performed server-side (no secp256k1 library in this worker); run src/verify.mjs in the repository - it recovers every signer from the EIP-191 signature';
  out.verdict = out.chain_intact && out.published_head_matches && out.mandate.receipts_cite_it && out.mandate.matches_chain && out.agent_status && out.agent_status.status === 'Active' && out.agent_status.badge_valid !== false && !!out.anchor && out.anchor.matches_head ? 'PASS' : 'FAIL';
  await stub.fetch(new Request('https://do/put', { method: 'POST', body: JSON.stringify([{ key: 'verify:cache', value: JSON.stringify({ ...out, _t: Date.now() }) }]) }));
  await dbg({ verify: { verdict: out.verdict, receipts: out.receipts, problems: out.problems.slice(0, 3), anchor: out.anchor && out.anchor.matches_head, mandate: out.mandate.matches_chain, status: out.agent_status, head: out.published_head_matches } });
  return out;
}
const REPORT_HTML = '<!doctype html><meta charset="utf-8"><title>KYA Mandate — public verification</title><style>body{font:15px/1.5 system-ui,sans-serif;max-width:960px;margin:32px auto;padding:0 16px;color:#111}pre{background:#f5f6f8;padding:12px;border-radius:8px;overflow:auto;font-size:13px}.p{color:#0a7d32;font-weight:700}.f{color:#c0392b;font-weight:700}a{color:#0b57d0}</style><h1>KYA Mandate — Know Your Agent</h1><p>Owner-signed authority and tamper-evident receipts for autonomous agents, on Concordium testnet.</p><p>Agent NFT #1547 · badge <code>JyP9U6Tyagy89ZvLUR6Li</code> · <a href="/mandate.json">mandate</a> · <a href="/agent-card.json">agent card</a> · <a href="/receipts/head">ledger head</a> · <a href="/receipts/list">keys</a> · <a href="https://github.com/liren001/kya-mandate">code + CLI verifier</a></p><p id="v">loading…</p><pre id="o"></pre><script>fetch("/verify").then(r=>r.json()).then(j=>{const e=document.getElementById("v");e.textContent="Server-side verdict: "+j.verdict+" ("+j.receipts+" receipts, "+j.outcomes.allowed+" allowed / "+j.outcomes.blocked+" blocked / "+(j.outcomes.failed||0)+" failed)";e.className=j.verdict==="PASS"?"p":"f";document.getElementById("o").textContent=JSON.stringify(j,null,1);}).catch(e=>{document.getElementById("v").textContent="error: "+e;});</script>';
const validItem = (it) => !!it && typeof it.key === 'string' && it.key.length < 80 && typeof it.value === 'string' && it.value.length < 20000;
export default {
  async fetch(request, env) {
    const u = new URL(request.url);
    const h = { 'content-type': 'application/json; charset=utf-8', 'access-control-allow-origin': '*', 'cache-control': 'no-store' };
    const json = (o, s = 200) => new Response(JSON.stringify(o), { status: s, headers: h });
    const stub = env.LEDGER.get(env.LEDGER.idFromName('kya'));
    if (u.pathname !== '/ingest') await stub.fetch(new Request('https://do/sync'));
    if (u.pathname === '/') return json({ name: 'KYA Mandate — Know Your Agent', layer: 'accountability/1', endpoints: ['/agent-card.json', '/mandate.json', '/receipts/head', '/receipts/list', '/receipts/<seq>', '/verify'] });
    const f = FILES[u.pathname.slice(1)];
    if (f !== undefined) return new Response(f, { status: 200, headers: { ...h, 'content-type': 'application/json' } });
    if (u.pathname === '/ingest' && request.method === 'POST') {
      if (!env.INGEST_KEY || request.headers.get('x-kya-key') !== env.INGEST_KEY) return json({ error: 'forbidden' }, 403);
      return stub.fetch(new Request('https://do/put', { method: 'POST', body: await request.text() }));
    }
    if (u.pathname === '/receipts/head') return stub.fetch(new Request('https://do/get?key=receipt:head'));
    if (u.pathname === '/receipts/list') return stub.fetch(new Request('https://do/list?prefix=receipt:'));
    if (u.pathname === '/report') return new Response(REPORT_HTML, { headers: { ...h, 'content-type': 'text/html; charset=utf-8' } });
    if (u.pathname === '/verify') return json(await verifyLedger(stub));
    if (u.pathname.startsWith('/receipts/')) return stub.fetch(new Request('https://do/get?key=receipt:' + u.pathname.split('/').pop()));
    return json({ error: 'not found' }, 404);
  },
  async scheduled(controller, env) { const stub = env.LEDGER.get(env.LEDGER.idFromName('kya')); await stub.fetch(new Request('https://do/sync')); try { await verifyLedger(stub); } catch (e) { await dbg({ verifyError: String(e && e.stack || e).slice(0, 600) }); } },
};
export class Ledger {
  constructor(state, env) { this.state = state; this.env = env; }
  async fetch(request) {
    const u = new URL(request.url);
    const h = { 'content-type': 'application/json; charset=utf-8', 'access-control-allow-origin': '*' };
    if (u.pathname === '/put' && request.method === 'POST') {
      const items = await request.json(); let n = 0;
      for (const it of items.slice(0, 200)) { if (validItem(it)) { await this.state.storage.put(it.key, it.value); n++; } }
      return new Response(JSON.stringify({ ok: true, written: n }), { headers: h });
    }
    if (u.pathname === '/sync') {
      const last = (await this.state.storage.get('sync:last')) || 0;
      if (Date.now() - last < 4000) return new Response('{"skipped":true}', { headers: h });
      await this.state.storage.put('sync:last', Date.now());
      let n = 0; const notes = [];
      try {
        const r = await fetch('https://webhook.site/token/' + INBOX + '/requests?sorting=asc&per_page=100', { signal: AbortSignal.timeout(15000) });
        const j = await r.json(); let m = 0;
        const data = (j.data || []).slice().sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)));
        for (const q of data) { try { const it = JSON.parse(q.content); if (validItem(it)) { await this.state.storage.put(it.key, it.value); n++; m++; } } catch (e) {} }
        notes.push('inbox:' + r.status + '/' + (j.data || []).length + '/' + m);
      } catch (e) { notes.push('inbox-err:' + String(e).slice(0, 60)); }
      try {
        if (this.env && this.env.KYA) {
          const ls = await this.env.KYA.list({ prefix: 'inbox:' }); let m = 0;
          for (const k of ls.keys) { const v = await this.env.KYA.get(k.name); try { const it = JSON.parse(v); if (validItem(it)) { await this.state.storage.put(it.key, it.value); n++; m++; } } catch (e) {} }
          notes.push('kv:' + ls.keys.length + '/' + m);
        } else notes.push('kv:none');
      } catch (e) { notes.push('kv-err:' + String(e).slice(0, 60)); }
      const cnt = (await this.state.storage.list({ prefix: 'receipt:' })).keys.length;
      await this.state.storage.put('sync:lastResult', JSON.stringify({ n, notes, cnt, at: new Date().toISOString() }));
      await dbg({ sync: { n, notes, cnt } });
      return new Response(JSON.stringify({ synced: n, notes, cnt }), { headers: h });
    }
    if (u.pathname === '/list') {
      const keys = []; const it = await this.state.storage.list({ prefix: u.searchParams.get('prefix') || 'receipt:', limit: 1000 });
      for (const k of it.keys()) keys.push(k);
      return new Response(JSON.stringify({ keys }), { headers: h });
    }
    if (u.pathname === '/cached-verify') { const v = await this.state.storage.get('verify:cache'); if (v) { const j = JSON.parse(v); if (Date.now() - (j._t || 0) < 30000) return new Response(v, { headers: h }); } return new Response('{"stale":true}', { status: 404, headers: h }); }
    if (u.pathname === '/verify') {
      const all = await this.state.storage.list({ prefix: 'receipt:', limit: 1000 }); const out = {};
      for (const k of all.keys()) out[k] = (await this.state.storage.get(k)).slice(0, 4000);
      return new Response(JSON.stringify({ count: all.keys.length, items: out }), { headers: h });
    }
    const key = u.searchParams.get('key');
    if (!key) return new Response(JSON.stringify({ error: 'key' }), { status: 400, headers: h });
    const v = await this.state.storage.get(key);
    return v === null ? new Response(JSON.stringify({ error: 'not found' }), { status: 404, headers: h }) : new Response(v, { headers: h });
  }
}
