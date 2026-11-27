// KYA Mandate runtime core: policy check against the on-chain mandate -> (execute) -> signed hash-chained receipt -> publish -> anchor.
import fs from 'node:fs'; import { execFileSync } from 'node:child_process';
import { AG, MANDATE_TEXT, MANDATE_HASH, sha256, canonical, signEth, loadLedger, appendLedger, publish, badgeCheck, badgePass } from './kx.mjs';
const mandate = JSON.parse(MANDATE_TEXT);
export const loadState = () => (fs.existsSync('out/receipt-state.json') ? JSON.parse(fs.readFileSync('out/receipt-state.json', 'utf8')) : { seq: 0, head: '0'.repeat(64) });
export const saveState = (s) => fs.writeFileSync('out/receipt-state.json', JSON.stringify(s, null, 1));
export async function anchor(reason) {
  const state = loadState(); if (state.seq === 0) return null;
  const memo = 'KYA1|' + state.seq + '|' + state.head;
  const out = JSON.parse(execFileSync('node', ['transfer.mjs', 'agent', memo, '100'], { encoding: 'utf8', timeout: 240000 }).trim().split('\n').pop());
  const rec = { kind: 'anchor', seq: state.seq, head: state.head, memo, txHash: out.txHash, time: new Date().toISOString(), by: AG.agent, reason };
  state.anchor = rec; saveState(state); fs.appendFileSync('out/receipts.jsonl', JSON.stringify(rec) + '\n');
  const pub = await publish([{ key: 'receipt:anchor', value: JSON.stringify(rec) }]);
  const line = JSON.stringify({ anchored: state.seq, txHash: out.txHash, cost: out.cost, publish: pub }); console.log(line); return rec;
}
export async function act(action, p = {}, exec = null) {
  const state = loadState(); const ledger = loadLedger().filter((r) => r.receipt); const now = new Date().toISOString(); const t = Date.parse(now); const amt = BigInt(p.amountMicroCcd || '0');
  let verdict = 'allowed', reason = null;
  if (t < Date.parse(mandate.issued)) { verdict = 'blocked'; reason = 'mandate_not_yet_valid'; }
  else if (t >= Date.parse(mandate.expires)) { verdict = 'blocked'; reason = 'mandate_expired'; }
  else if (!mandate.permissions.includes(action)) { verdict = 'blocked'; reason = 'action_not_permitted'; }
  else if (amt > BigInt(mandate.limits.perTxMicroCcd)) { verdict = 'blocked'; reason = 'per_tx_limit_exceeded'; }
  else { let sum = 0n; for (const r of ledger) if (r.receipt.outcome === 'allowed' && Date.parse(r.receipt.time) > t - 86400000) sum += BigInt(r.receipt.amountMicroCcd || '0');
    if (sum + amt > BigInt(mandate.limits.perDayMicroCcd)) { verdict = 'blocked'; reason = 'daily_limit_exceeded'; } }
  let cp = null;
  if (amt > 0n && p.counterpartyBadge) { const bc = await badgeCheck(p.counterpartyBadge); const ok = badgePass(bc); cp = { badge: p.counterpartyBadge, name: p.counterpartyName || null, verified: ok };
    if (!ok && verdict === 'allowed') { verdict = 'blocked'; reason = 'counterparty_not_verified'; } }
  else if (amt > 0n && verdict === 'allowed') { verdict = 'blocked'; reason = 'counterparty_badge_required'; }
  let res = null;
  if (verdict === 'allowed' && exec) { try { res = await exec(p); if (!res || !res.ref) throw new Error('no payment reference returned'); } catch (e) { verdict = 'failed'; reason = 'exec_error: ' + String((e && e.message) || e).slice(0, 100); } }
  else if (verdict === 'allowed' && amt > 0n && !p.ref) { verdict = 'blocked'; reason = 'missing_payment_reference'; }
  const seq = state.seq + 1;
  const receipt = { seq, time: now, agent: AG.badge, action, mandateHash: MANDATE_HASH, outcome: verdict, ...(reason ? { reason } : {}), amountMicroCcd: amt.toString(), counterparty: cp, ref: (res && res.ref) || p.ref || null, prev: state.head };
  const text = canonical(receipt); const id = sha256(text); const signature = await signEth(text);
  const rec = { receipt, id, signature, signer: AG.eth_address, algorithm: 'eip191 personal_sign over UTF-8 canonical JSON (sorted keys, no whitespace)' };
  appendLedger(rec); state.seq = seq; state.head = id; saveState(state);
  const pub = await publish([{ key: 'receipt:' + seq, value: JSON.stringify(rec) }, { key: 'receipt:head', value: JSON.stringify({ seq, head: id, updatedAt: now }) }]);
  const line = JSON.stringify({ seq, outcome: verdict, reason, action, ref: receipt.ref, id: id.slice(0, 16), publish: pub }); console.log(line); return { rec, res };
}
