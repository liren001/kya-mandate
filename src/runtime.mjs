// CLI over the runtime core:  act <action> '<json>' | demo | anchor [reason] | republish
import { act, anchor, loadState } from './krt.mjs'; import { loadLedger, publish } from './kx.mjs';
const [, , cmd, a1, a2] = process.argv;
if (cmd === 'act') await act(a1, JSON.parse(a2 || '{}'));
else if (cmd === 'anchor') await anchor(a1 || 'manual');
else if (cmd === 'republish') { const st = loadState(); const items = loadLedger().filter((x) => x.receipt || x.kind === 'anchor').map((x) => ({ key: x.receipt ? 'receipt:' + x.receipt.seq : 'receipt:anchor', value: JSON.stringify(x) }));
  items.push({ key: 'receipt:head', value: JSON.stringify({ seq: st.seq, head: st.head, updatedAt: new Date().toISOString() }) });
  console.log(JSON.stringify({ republished: items.length, publish: await publish(items) })); }
else if (cmd === 'demo') {
  await act('registry.read', { counterpartyBadge: 'JyP9UWYKh54TD2MUJDfqC', ref: 'badge-check:JyP9UWYKh54TD2MUJDfqC' });
  await act('x402.pay', { amountMicroCcd: '5000000', counterpartyBadge: 'JyP9UWYKh54TD2MUJDfqC', ref: 'attempt:over-limit' });
  await anchor('after demo receipts');
}
process.exit(0);
