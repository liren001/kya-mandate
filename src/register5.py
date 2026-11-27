import json, sys, subprocess
sys.path.insert(0, '.'); import mcp
exec(open('register.py').read().split("mcp.init()")[0])
ag = json.load(open('out/agent.json')); tid = int(ag['token_id']); badge = ag['badge']
mcp.init()
def eth(hexmsg): return json.loads(subprocess.run(['node', 'eth-sign.mjs', hexmsg], capture_output=True, text=True, timeout=60).stdout.strip().split('\n')[-1])
def send_tool(toolname, args, label, account='out/account-owner.json'):
    b = tool(toolname, args)
    if 'parameter_hex' not in b: log(label, 'build failed', json.dumps(b)[:600]); return None
    e = int(b['suggested_energy']); spec = {'contract_address': b['contract_address'], 'receive_name': b['receive_name'], 'parameter_hex': b['parameter_hex'], 'suggested_energy': e, 'energy': max(e * 2, 30000)}
    sp = f'out/{label}-spec.json'; json.dump(spec, open(sp, 'w'))
    if not node(sp, account, f'out/{label}-tx.json'): return None
    try: s = json.load(open(f'out/{label}-tx.json'))['summary']
    except Exception as e: log(label, 'no summary', str(e)[:100]); return None
    ok = s.get('transactionType') != 'failed'
    log(label, 'SUCCESS' if ok else 'REJECTED', '| cost uCCD', s.get('cost'), '| reject', json.dumps(s.get('rejectReason'))[:220])
    return s if ok else None
e = eth('00'); log('eth address', e['address'], 'pubkey chars', len(e['pubkey']))
EK = {'namespace': 'eip155:1', 'key_type': 'secp256k1-uncompressed', 'public_key_hex': e['pubkey']}
cb = tool('build_cis8_canonical_bytes', {'concordium_account': AGENT, 'external_namespace': 'eip155:1', 'external_key_namespace': 'eip155:1', 'external_key_type': 'secp256k1-uncompressed', 'external_public_key_hex': e['pubkey'], 'proof_scheme': 'ethereum-personal-sign'})
log('cis8 canonical keys', list(cb.keys()), 'len', cb.get('byte_length'))
e2 = eth(cb['bytes_hex']); log('eth sig chars', len(e2['sig']))
r = send_tool('build_cis8_register', {'external_key': EK, 'proof': {'scheme': 'ethereum-personal-sign', 'signature_hex': e2['sig']}, 'sender': AGENT}, 'cis8reg', account='out/account-agent.json')
log('owner_of_key', json.dumps(tool('owner_of_key', {'external_key': EK}))[:400])
REF = {'kind': 'Cis8', 'contract_address': {'index': 12801, 'subindex': 0}, 'key': EK}
if r is not None:
    send_tool('build_set_external_reference', {'token_id': tid, 'external_reference': REF, 'sender': OWNER}, 'extref')
    time.sleep(4)
    log('owner_of_key', json.dumps(tool('owner_of_key', {'external_key': EK}))[:300])
    log('agent_by_external_reference', json.dumps(tool('agent_by_external_reference', {'external_reference': REF}))[:520])
    cb2 = tool('check_badge', {'id': badge}); log('check_badge checks', json.dumps(cb2.get('checks'))[:420])
json.dump(dict(e, cis8_bytes=cb['bytes_hex']), open('out/eth.json', 'w'))
log('DONE')
