import json, sys, time
sys.path.insert(0, '.'); import mcp
exec(open('register.py').read().split("mcp.init()")[0])
ag = json.load(open('out/agent.json')); tid = int(ag['token_id']); badge = ag['badge']
eth = json.load(open('out/eth.json'))
mcp.init()
o = tool('owner_of_key', {'external_key': {'namespace': 'eip155:1', 'key_type': 'secp256k1-uncompressed', 'public_key_hex': eth['pubkey']}})
stored = (o or {}).get('external_key') or {'namespace': 'eip155:1', 'key_type': 'secp256k1-compressed', 'public_key_hex': '0382afbd03906ab8045be91b94a87193178ee9d7a7425c004d094a472911d47273'}
log('stored key record', json.dumps(stored)[:200])
REF = {'kind': 'Cis8', 'contract_address': {'index': 12801, 'subindex': 0}, 'key': stored}
b = tool('build_set_external_reference', {'token_id': tid, 'external_reference': REF, 'sender': OWNER})
if 'parameter_hex' in b:
    e = int(b['suggested_energy']); spec = {'contract_address': b['contract_address'], 'receive_name': b['receive_name'], 'parameter_hex': b['parameter_hex'], 'suggested_energy': e, 'energy': max(e * 2, 30000)}
    json.dump(spec, open('out/extref-spec.json', 'w')); node('out/extref-spec.json', 'out/account-owner.json', 'out/extref-tx.json')
    try: s = json.load(open('out/extref-tx.json'))['summary']; log('extref', 'SUCCESS' if s.get('transactionType') != 'failed' else 'REJECTED', json.dumps(s.get('rejectReason'))[:200])
    except Exception as ex: log('no summary', str(ex)[:100])
else: log('build failed', json.dumps(b)[:400])
time.sleep(4)
log('agent_by_external_reference', json.dumps(tool('agent_by_external_reference', {'external_reference': REF}))[:560])
ag['external_key'] = stored; ag['eth_address'] = eth['address']; json.dump(ag, open('out/agent.json', 'w')); log('DONE')
