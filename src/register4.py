import json, sys, hashlib, time, datetime, subprocess
sys.path.insert(0, '.'); import mcp
exec(open('register.py').read().split("mcp.init()")[0])
ag = json.load(open('out/agent.json')); tid = int(ag['token_id']); badge = ag['badge']
mcp.init()
def send_tool(toolname, args, label, account='out/account-owner.json'):
    b = tool(toolname, args)
    if 'parameter_hex' not in b: log(label, 'build failed', json.dumps(b)[:420]); return None
    e = int(b['suggested_energy']); spec = {'contract_address': b['contract_address'], 'receive_name': b['receive_name'], 'parameter_hex': b['parameter_hex'], 'suggested_energy': e, 'energy': max(e * 2, 30000)}
    sp = f'out/{label}-spec.json'; json.dump(spec, open(sp, 'w'))
    if not node(sp, account, f'out/{label}-tx.json'): return None
    try: s = json.load(open(f'out/{label}-tx.json'))['summary']
    except Exception as e: log(label, 'no summary', str(e)[:100]); return None
    ok = s.get('transactionType') != 'failed'
    log(label, 'SUCCESS' if ok else 'REJECTED', '| cost uCCD', s.get('cost'), '| reject', json.dumps(s.get('rejectReason'))[:220])
    return s if ok else None
# M: mandate metadata (one key per tx)
mtext = open('public/mandate.json', encoding='utf-8').read(); mhash = hashlib.sha256(mtext.encode()).hexdigest()
for k, v in [('mandateHash', mhash), ('mandateUri', MANDATE_URL), ('mandate', mtext)]:
    r = send_tool('build_set_metadata', {'token_id': tid, 'key': k, 'value_hex': v.encode().hex(), 'sender': OWNER}, 'meta-' + k)
    log('  get_metadata', k, json.dumps(tool('get_metadata', {'token_id': tid, 'key': k}))[:160])
# W: agent wallet with proof of control
dl = int(time.time() * 1000) + 3600000
cb = tool('set_agent_wallet_canonical_bytes', {'token_id': tid, 'new_wallet': AGENT, 'deadline_unix_ms': dl})
log('canonical bytes keys', list(cb.keys()) if isinstance(cb, dict) else str(cb)[:200])
hexmsg = None
if isinstance(cb, dict):
    for k2, v2 in cb.items():
        if isinstance(v2, str) and len(v2.replace('0x', '')) == 324 and all(ch in '0123456789abcdefABCDEF' for ch in v2.replace('0x', '')): hexmsg = v2; break
if hexmsg:
    sg = subprocess.run(['node', 'sign-ed25519.mjs', hexmsg, '1'], capture_output=True, text=True, timeout=60).stdout.strip()
    log('wallet proof sig len', len(sg))
    send_tool('build_set_agent_wallet', {'token_id': tid, 'new_wallet': AGENT, 'deadline_unix_ms': dl, 'signature_hex': sg, 'sender': OWNER}, 'wallet')
    log('  get_agent_wallet', json.dumps(tool('get_agent_wallet', {'token_id': tid}))[:200])
# C: CIS-8 external key bound to the agent account
res = tool('build_cis8_canonical_bytes', {'concordium_account': AGENT, 'external_namespace': 'eip155:1', 'external_key_namespace': 'eip155:1', 'external_key_type': 'secp256k1-uncompressed', 'external_public_key_hex': '00', 'proof_scheme': 'ethereum-personal-sign'})
log('cis8 canonical (pubkey placeholder) keys', list(res.keys()) if isinstance(res, dict) else str(res)[:200])
json.dump({'deadline': dl}, open('out/stage4.json', 'w'))
log('DONE')
