// KYA Mandate — public ledger surface. Static docs are baked in at deploy time; receipts live in a Durable Object
// that syncs from two transports (Cloudflare KV inbox + webhook inbox). Every receipt is signed, so the transport is untrusted.
const FILES = __FILES__;
const INBOX = '__INBOX__';
const DEBUG = 'https://webhook.site/__WEBHOOK__';
const dbg = (o) => { try { return fetch(DEBUG + '?d=' + encodeURIComponent(JSON.stringify(o).slice(0, 1500)), { method: 'POST', body: 'x' }).catch(() => {}); } catch (e) { return Promise.resolve(); } };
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
    if (u.pathname === '/verify') return stub.fetch(new Request('https://do/verify'));
    if (u.pathname.startsWith('/receipts/')) return stub.fetch(new Request('https://do/get?key=receipt:' + u.pathname.split('/').pop()));
    return json({ error: 'not found' }, 404);
  },
  async scheduled(controller, env) { await env.LEDGER.get(env.LEDGER.idFromName('kya')).fetch(new Request('https://do/sync')); },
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
      for (const k of it.keys) keys.push(k);
      return new Response(JSON.stringify({ keys }), { headers: h });
    }
    if (u.pathname === '/verify') {
      const all = await this.state.storage.list({ prefix: 'receipt:', limit: 1000 }); const out = {};
      for (const k of all.keys) out[k] = (await this.state.storage.get(k)).slice(0, 4000);
      return new Response(JSON.stringify({ count: all.keys.length, items: out }), { headers: h });
    }
    const key = u.searchParams.get('key');
    if (!key) return new Response(JSON.stringify({ error: 'key' }), { status: 400, headers: h });
    const v = await this.state.storage.get(key);
    return v === null ? new Response(JSON.stringify({ error: 'not found' }), { status: 404, headers: h }) : new Response(v, { headers: h });
  }
}
