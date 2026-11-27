import json, sys, hashlib, time, datetime
sys.path.insert(0, '.'); import mcp
exec(open('register.py').read().split("mcp.init()")[0])
card_args = {'name': 'KYA Mandate Agent', 'description': 'Autonomous agent operating under an owner-signed on-chain mandate. It emits a hash-chained signed receipt for every action and anchors the chain head from its registered wallet.',
             'agent_uri': CARD_URL, 'owner_account': OWNER, 'agent_wallet': AGENT,
             'skills': [{'id': 'signed-receipts', 'name': 'Signed receipts', 'description': 'Hash-chained action receipts anchored on-chain'}, {'id': 'mandated-actions', 'name': 'Mandated actions', 'description': 'Acts only within the on-chain mandate set by its owner'}]}
mcp.init()
res = tool('agents_by_owner', {'owner_account': OWNER}); log('agents_by_owner', json.dumps(res)[:900])
agents = res if isinstance(res, list) else (res.get('agents') or [])
def tid_of(a): return str(a.get('token_id', a.get('tokenId', a.get('token_address', ''))))
def num(a):
    try: return int(a.get('token_id') or a.get('tokenId'))
    except Exception: return 10**9
agents = sorted(agents, key=num)
good = next((a for a in agents if 'kya' in json.dumps(a)), agents[0] if agents else None)
others = [a for a in agents if a is not good]
if not good: sys.exit(2)
tid = num(good); log('main token_id', tid, '| extra', [num(a) for a in others])
json.dump({'agents': agents}, open('out/agents.json', 'w'))
def send_tool(toolname, args, label, energy_mult=2):
    b = tool(toolname, args)
    if 'parameter_hex' not in b: log(label, 'build failed', json.dumps(b)[:300]); return None
    e = int(b['suggested_energy']); spec = {'contract_address': b['contract_address'], 'receive_name': b['receive_name'], 'parameter_hex': b['parameter_hex'], 'suggested_energy': e, 'energy': max(e * energy_mult, 30000)}
    sp = f'out/{label}-spec.json'; json.dump(spec, open(sp, 'w'))
    if not node(sp, 'out/account-owner.json', f'out/{label}-tx.json'): return None
    try: s = json.load(open(f'out/{label}-tx.json'))['summary']
    except Exception as e: log(label, 'no summary', str(e)[:100]); return None
    ok = s.get('transactionType') != 'failed'
    log(label, 'SUCCESS' if ok else 'REJECTED', '| cost uCCD', s.get('cost'), '| energy', (s.get('energyCost') or {}).get('value'), '| reject', json.dumps(s.get('rejectReason'))[:200])
    return s if ok else None
mtext = open('public/mandate.json', encoding='utf-8').read(); mhash = hashlib.sha256(mtext.encode()).hexdigest()
allk = [{'key': 'mandate', 'value_hex': mtext.encode().hex()}, {'key': 'mandateHash', 'value_hex': mhash}, {'key': 'mandateUri', 'value_hex': MANDATE_URL.encode().hex()}]
m = send_tool('build_set_metadata', {'token_id': tid, 'sender': OWNER, 'metadata': allk}, 'metaA')
if m is None:
    log('metaA build echo', json.dumps(tool('build_set_metadata', {'token_id': tid, 'sender': OWNER, 'metadata': allk}))[:700])
    m = send_tool('build_set_metadata', {'token_id': tid, 'sender': OWNER, 'metadata': allk[1:]}, 'metaB')
if m is None: m = send_tool('build_set_metadata', {'token_id': tid, 'sender': OWNER, 'metadata': allk[2:]}, 'metaC')
c2 = tool('build_agent_card', dict(card_args, token_id=tid))
card2 = c2['agent_card_json']; chash2 = c2['metadata_hash_hex']; badge = c2.get('token_address')
log('final card hash', chash2[:20], 'badge', badge, '|', kv_put('agent-card.json', card2)[:90])
send_tool('build_set_agent_uri', {'token_id': tid, 'agent_uri': CARD_URL, 'metadata_hash_hex': chash2, 'sender': OWNER}, 'seturi')
time.sleep(4)
for name, args in [('verify_agent_card', {'token_address': badge}), ('check_badge', {'id': badge}), ('get_metadata', {'token_id': tid, 'key': 'mandateUri'}), ('get_metadata', {'token_id': tid, 'key': 'mandateHash'})]:
    log(name, json.dumps(tool(name, args))[:700])
for a in others:
    t = num(a); log('revoking extra agent', t); send_tool('build_revoke', {'token_id': t, 'sender': OWNER}, f'revoke{t}')
json.dump({'token_id': tid, 'badge': badge, 'card_url': CARD_URL, 'mandate_url': MANDATE_URL, 'owner': OWNER, 'agent': AGENT, 'revoked': [num(a) for a in others]}, open('out/agent.json', 'w'))
log('DONE')
