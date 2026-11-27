import json, sys, time, subprocess
sys.path.insert(0, '.'); import mcp
exec(open('register.py').read().split("mcp.init()")[0])
ag = json.load(open('out/agent.json')); tid = int(ag['token_id']); badge = ag['badge']
eth = json.load(open('out/eth.json'))
mcp.init()
def eths(h): return json.loads(subprocess.run(['node', 'eth-sign.mjs', h], capture_output=True, text=True, timeout=60).stdout.strip().split('\n')[-1])
def go(toolname, args, label, account='out/account-owner.json'):
    b = tool(toolname, args)
    if 'parameter_hex' not in b: log(label, 'build failed', json.dumps(b)[:400]); return None
    e = int(b['suggested_energy']); json.dump({'contract_address': b['contract_address'], 'receive_name': b['receive_name'], 'parameter_hex': b['parameter_hex'], 'suggested_energy': e, 'energy': max(e * 2, 30000)}, open(f'out/{label}-spec.json', 'w'))
    if not node(f'out/{label}-spec.json', account, f'out/{label}-tx.json'): return None
    try: s = json.load(open(f'out/{label}-tx.json'))['summary']
    except Exception as ex: log(label, 'no summary', str(ex)[:100]); return None
    ok = s.get('transactionType') != 'failed'; log(label, 'SUCCESS' if ok else 'REJECTED', '| cost', s.get('cost'), '| reject', json.dumps(s.get('rejectReason'))[:200]); return s if ok else None
EK = {'namespace': 'eip155:1', 'key_type': 'secp256k1-uncompressed', 'public_key_hex': eth['pubkey']}
cb = tool('build_cis8_canonical_bytes', {'concordium_account': OWNER, 'external_namespace': 'eip155:1', 'external_key_namespace': 'eip155:1', 'external_key_type': 'secp256k1-uncompressed', 'external_public_key_hex': eth['pubkey'], 'proof_scheme': 'ethereum-personal-sign'})
e2 = eths(cb['bytes_hex'])
r = go('build_cis8_register', {'external_key': EK, 'proof': {'scheme': 'ethereum-personal-sign', 'signature_hex': e2['sig']}, 'sender': OWNER}, 'cis8owner')
stored = json.load(open('out/agent.json')).get('external_key') or {'namespace': 'eip155:1', 'key_type': 'secp256k1-compressed', 'public_key_hex': '0382afbd03906ab8045be91b94a87193178ee9d7a7425c004d094a472911d47273'}
REF = {'kind': 'Cis8', 'contract_address': {'index': 12801, 'subindex': 0}, 'key': stored}
if r is not None:
    time.sleep(3); go('build_set_external_reference', {'token_id': tid, 'external_reference': REF, 'sender': OWNER}, 'extref2')
    time.sleep(4)
    log('agent_by_external_reference', json.dumps(tool('agent_by_external_reference', {'external_reference': REF}))[:560])
log('owner_of_key', json.dumps(tool('owner_of_key', {'external_key': EK}))[:300])
log('DONE')
