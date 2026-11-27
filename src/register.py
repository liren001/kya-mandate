import json, sys, hashlib, subprocess, urllib.request, time, datetime
sys.path.insert(0, '.'); import mcp
own = json.load(open('out/account-owner.json')); ag = json.load(open('out/account-agent.json')); cf = json.load(open('out/cf.json'))
c = json.load(open('/home/z/my-project/.secrets/qqmail.json'))['cloudflare_175']; tok = c['token']; aid = c['account_id']
CARD_URL = cf['base'] + '/agent-card.json'; MANDATE_URL = cf['base'] + '/mandate.json'
OWNER = own['address']; AGENT = ag['address']
def log(*a): print(datetime.datetime.now(datetime.timezone.utc).strftime('[%H:%M:%S]'), *a, flush=True)
def kv_put(key, value):
    open('public/' + key, 'w', encoding='utf-8', newline='').write(value)
    p = subprocess.run(['python3', 'deploy.py'], capture_output=True, text=True, timeout=150)
    return 'deploy: ' + p.stdout.strip()[:140]
def tool(name, args):
    try:
        r = mcp._post({'jsonrpc': '2.0', 'id': int(time.time() * 1000) % 1000000, 'method': 'tools/call', 'params': {'name': name, 'arguments': dict(args, network='testnet')}}, 60)
        if 'error' in r: return {'_error': r['error']}
        txt = r['result']['content'][0]['text']
        try: return json.loads(txt)
        except Exception: return {'_text': txt[:600]}
    except Exception as e: return {'_exception': str(e)[:300]}
def node(spec, account, out):
    try:
        p = subprocess.run(['node', 'send.mjs', spec, account, out], capture_output=True, text=True, timeout=280)
        outl = p.stdout.strip().split('\n'); log('node rc', p.returncode, '|', ' / '.join(x[:420] for x in outl[:2]), '|', p.stderr.strip()[-300:]); return p.returncode == 0
    except Exception as e: log('node exception', str(e)[:200]); return False
mcp.init()
now = datetime.datetime.now(datetime.timezone.utc).replace(microsecond=0).isoformat().replace('+00:00', 'Z')
mandate = {"schema": "kya/mandate/1", "agent": "KYA Mandate Agent", "owner": OWNER, "wallet": AGENT, "issued": now, "expires": "2027-06-01T00:00:00Z",
           "permissions": ["x402.pay", "registry.read"], "limits": {"perTxMicroCcd": "2000000", "perDayMicroCcd": "10000000"},
           "counterparties": {"requireVerifiedBadge": True}, "amendments": "owner-signed on-chain transaction only"}
mtext = json.dumps(mandate, sort_keys=True, separators=(',', ':'), ensure_ascii=False); mhash = hashlib.sha256(mtext.encode()).hexdigest()
log('mandate sha256', mhash[:20])
card_args = {'name': 'KYA Mandate Agent', 'description': 'Autonomous agent operating under an owner-signed on-chain mandate. It emits a hash-chained signed receipt for every action and anchors the chain head from its registered wallet.',
             'agent_uri': CARD_URL, 'owner_account': OWNER, 'agent_wallet': AGENT,
             'skills': [{'id': 'signed-receipts', 'name': 'Signed receipts', 'description': 'Hash-chained action receipts anchored on-chain'}, {'id': 'mandated-actions', 'name': 'Mandated actions', 'description': 'Acts only within the on-chain mandate set by its owner'}]}
try:
    cc = tool('build_agent_card', card_args); card_text = cc['agent_card_json']; chash = cc['metadata_hash_hex']
    log('card hash', chash[:20], 'local match', hashlib.sha256(card_text.encode()).hexdigest() == chash)
    log('kv card', kv_put('agent-card.json', card_text), '| kv mandate', kv_put('mandate.json', mtext))
    init = [{'key': 'mandate', 'value_hex': mtext.encode().hex()}, {'key': 'mandateHash', 'value_hex': mhash}, {'key': 'mandateUri', 'value_hex': MANDATE_URL.encode().hex()}]
    b = tool('build_register', {'sender': OWNER, 'agent_uri': CARD_URL, 'metadata_hash_hex': chash, 'initial_metadata': init})
    if 'parameter_hex' not in b: log('build_register failed', json.dumps(b)[:500]); sys.exit(1)
    spec = {'contract_address': b['contract_address'], 'receive_name': b['receive_name'], 'parameter_hex': b['parameter_hex'], 'suggested_energy': b['suggested_energy'], 'energy': max(int(b['suggested_energy']) * 8, 120000)}
    json.dump(spec, open('out/register-spec.json', 'w')); log('register tx ready, energy', spec['energy'])
    if not node('out/register-spec.json', 'out/account-owner.json', 'out/register-tx.json'): sys.exit(1)
except SystemExit: raise
except Exception as e: log('register stage exception', repr(e)[:300]); sys.exit(1)
time.sleep(4)
tid = None; res = tool('agents_by_owner', {'account': OWNER}); log('agents_by_owner', json.dumps(res)[:600])
try:
    s = json.load(open('out/register-tx.json'))['summary']
    def walk(o):
        global tid
        if isinstance(o, dict):
            if 'token_id' in o and tid is None: tid = o['token_id']
            for v in o.values(): walk(v)
        elif isinstance(o, list):
            for v in o: walk(v)
    walk(s)
except Exception as e: log('tx parse err', str(e)[:160])
if tid is None and isinstance(res, list) and res:
    a = res[-1]; tid = a.get('token_id') or a.get('tokenId') or (a.get('agent') or {}).get('token_id')
log('token_id', tid)
if tid is None: sys.exit(2)
c2 = tool('build_agent_card', dict(card_args, token_id=int(tid)))
card2 = c2['agent_card_json']; chash2 = c2['metadata_hash_hex']; badge = c2.get('token_address')
log('final card hash', chash2[:20], 'badge', badge)
kv_put('agent-card.json', card2)
u = tool('build_set_agent_uri', {'token_id': int(tid), 'agent_uri': CARD_URL, 'metadata_hash_hex': chash2, 'sender': OWNER})
if 'parameter_hex' in u:
    spec2 = {'contract_address': u['contract_address'], 'receive_name': u['receive_name'], 'parameter_hex': u['parameter_hex'], 'suggested_energy': u['suggested_energy'], 'energy': max(int(u['suggested_energy']) * 8, 120000)}
    json.dump(spec2, open('out/seturi-spec.json', 'w')); node('out/seturi-spec.json', 'out/account-owner.json', 'out/seturi-tx.json')
else: log('build_set_agent_uri', json.dumps(u)[:400])
time.sleep(4)
for name, args in [('verify_agent_card', {'token_address': badge}), ('check_badge', {'id': badge}), ('get_metadata', {'token_id': int(tid), 'key': 'mandateHash'})]:
    log(name, json.dumps(tool(name, args))[:700])
json.dump({'token_id': tid, 'badge': badge, 'card_url': CARD_URL, 'mandate_url': MANDATE_URL, 'owner': OWNER, 'agent': AGENT}, open('out/agent.json', 'w'))
log('DONE')
