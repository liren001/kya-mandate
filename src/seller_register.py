import json, sys, time, hashlib
sys.path.insert(0, '.'); import mcp
exec(open('register.py').read().split("mcp.init()")[0])
SELLER = json.load(open('out/account-seller.json'))['address']; CARD2 = cf['base'] + '/seller-card.json'
mcp.init()
def send_tool(toolname, args, label, account):
    b = tool(toolname, args)
    if 'parameter_hex' not in b: log(label, 'build failed', json.dumps(b)[:400]); return None
    e = int(b['suggested_energy']); json.dump({'contract_address': b['contract_address'], 'receive_name': b['receive_name'], 'parameter_hex': b['parameter_hex'], 'suggested_energy': e, 'energy': max(e * 2, 30000)}, open(f'out/{label}-spec.json', 'w'))
    if not node(f'out/{label}-spec.json', account, f'out/{label}-tx.json'): return None
    try: s = json.load(open(f'out/{label}-tx.json'))['summary']
    except Exception as ex: log(label, 'no summary', str(ex)[:100]); return None
    ok = s.get('transactionType') != 'failed'; log(label, 'SUCCESS' if ok else 'REJECTED', '| cost', s.get('cost'), '| reject', json.dumps(s.get('rejectReason'))[:200]); return s if ok else None
card_args = {'name': 'KYA Verify Service', 'description': 'Registered x402 seller agent on Concordium testnet. Sells a signed conformance report (ed25519) for a receipt ledger, paid per request in CCD over x402.',
             'agent_uri': CARD2, 'owner_account': SELLER, 'agent_wallet': SELLER,
             'skills': [{'id': 'ledger-conformance-report', 'name': 'Ledger conformance report', 'description': 'Checks a receipt chain and returns a signed report. x402, 1 CCD per request.'}]}
c = tool('build_agent_card', card_args)
if 'agent_card_json' not in c: log('card failed', json.dumps(c)[:300]); sys.exit(1)
log('seller card published', kv_put('seller-card.json', c['agent_card_json'])[:60])
r = send_tool('build_register', {'sender': SELLER, 'agent_uri': CARD2, 'metadata_hash_hex': c['metadata_hash_hex']}, 'sreg', 'out/account-seller.json')
if r is None: sys.exit(1)
time.sleep(4)
res = tool('agents_by_owner', {'owner_account': SELLER}); agents = res.get('agents') if isinstance(res, dict) else res
tid = int(agents[-1]['token_id']); log('seller token_id', tid, '| n agents', len(agents))
c2 = tool('build_agent_card', dict(card_args, token_id=tid)); badge = c2['token_address']
log('seller final card', c2['metadata_hash_hex'][:20], 'badge', badge, '|', kv_put('seller-card.json', c2['agent_card_json'])[:60])
send_tool('build_set_agent_uri', {'token_id': tid, 'agent_uri': CARD2, 'metadata_hash_hex': c2['metadata_hash_hex'], 'sender': SELLER}, 'sseturi', 'out/account-seller.json')
time.sleep(4)
cb = tool('check_badge', {'id': badge}); log('seller badge check', cb.get('badge_valid'), [k for k, v in (cb.get('checks') or {}).items() if v is False or v is None])
json.dump({'token_id': tid, 'badge': badge, 'address': SELLER, 'card_url': CARD2}, open('out/seller.json', 'w')); log('DONE')
