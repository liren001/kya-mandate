import json, urllib.request, urllib.error, uuid, secrets, os, subprocess, glob
q = json.load(open('/home/z/my-project/.secrets/qqmail.json'))['cloudflare_175']; tok = q['token']; aid = q['account_id']
API = f'https://api.cloudflare.com/client/v4/accounts/{aid}'
sp = '/home/z/my-project/.secrets/kya_ingest.json'; key = json.load(open(sp))['key']
files = {os.path.basename(p): open(p, encoding='utf-8').read() for p in sorted(glob.glob('public/*'))}
code = open('worker.template.js', encoding='utf-8').read().replace('__FILES__', json.dumps(files, ensure_ascii=False)).replace('__NTFY__', json.load(open('out/ntfy.json'))['topic']).replace('__REPORT__', json.load(open('out/ntfy.json'))['report']).replace('__WEBHOOK__', open('out/webhook.uuid').read().strip()).replace('__INBOX__', open('out/inbox.uuid').read().strip())
open('worker.bundle.mjs', 'w', encoding='utf-8').write(code)
r = subprocess.run(['node', '--check', 'worker.bundle.mjs'], capture_output=True, text=True)
if r.returncode: print('SYNTAX FAIL', r.stderr[:300]); raise SystemExit(1)
b = uuid.uuid4().hex
meta = {'main_module': 'worker.js', 'compatibility_date': '2024-09-01', 'bindings': [{'type': 'durable_object_namespace', 'name': 'LEDGER', 'class_name': 'Ledger'}, {'type': 'kv_namespace', 'name': 'KYA', 'namespace_id': json.load(open('out/cf.json'))['kvid']}, {'type': 'secret_text', 'name': 'INGEST_KEY', 'text': key}]}
pm = (f'--{b}\r\nContent-Disposition: form-data; name="metadata"; filename="metadata.json"\r\nContent-Type: application/json\r\n\r\n' + json.dumps(meta)).encode()
pc = (f'\r\n--{b}\r\nContent-Disposition: form-data; name="worker.js"; filename="worker.js"\r\nContent-Type: application/javascript+module\r\n\r\n').encode() + code.encode() + f'\r\n--{b}--\r\n'.encode()
req = urllib.request.Request(API + '/workers/scripts/kya', data=pm + pc, method='PUT', headers={'Authorization': 'Bearer ' + tok, 'Content-Type': f'multipart/form-data; boundary={b}'})
try: d = json.loads(urllib.request.urlopen(req, timeout=60).read()); print('deploy', d.get('success'), d.get('errors') or '', '| files:', list(files.keys()))
except urllib.error.HTTPError as e: print('deploy HTTP', e.code, e.read().decode()[:400])

req2 = urllib.request.Request(API + '/workers/scripts/kya/schedules', data=json.dumps([{'cron': '*/1 * * * *'}]).encode(), method='PUT', headers={'Authorization': 'Bearer ' + tok, 'Content-Type': 'application/json'})
try: print('cron', json.loads(urllib.request.urlopen(req2, timeout=40).read()).get('success'))
except urllib.error.HTTPError as e: print('cron HTTP', e.code, e.read().decode()[:300])
