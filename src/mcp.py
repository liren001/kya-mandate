import json,urllib.request,urllib.error,sys
BASE='https://agent-registry-mcp.concordium.com/mcp?network=testnet'
_sid=[None]
def _post(body,timeout=30):
    h={'Content-Type':'application/json','Accept':'application/json, text/event-stream','User-Agent':'kya/0.1'}
    if _sid[0]: h['Mcp-Session-Id']=_sid[0]
    r=urllib.request.Request(BASE,data=json.dumps(body).encode(),headers=h,method='POST')
    try: resp=urllib.request.urlopen(r,timeout=timeout); raw=resp.read().decode('utf-8','ignore'); sid=resp.headers.get('Mcp-Session-Id')
    except urllib.error.HTTPError as e: return {'_http_error':e.code,'_body':e.read().decode('utf-8','ignore')[:400]}
    if sid: _sid[0]=sid
    ct=resp.headers.get('Content-Type','')
    if 'text/event-stream' in ct:
        out=None
        for line in raw.split('\n'):
            if line.startswith('data:'):
                try: out=json.loads(line[5:].strip())
                except Exception: pass
        return out or {'_raw':raw[:300]}
    try: return json.loads(raw)
    except Exception: return {'_raw':raw[:300]}
def init():
    r=_post({'jsonrpc':'2.0','id':1,'method':'initialize','params':{'protocolVersion':'2025-06-18','capabilities':{},'clientInfo':{'name':'kya','version':'0.1'}}})
    _post({'jsonrpc':'2.0','method':'notifications/initialized'})
    return r
def call(name,args,timeout=40):
    r=_post({'jsonrpc':'2.0','id':int(__import__('time').time()*1000)%1000000,'method':'tools/call','params':{'name':name,'arguments':args}},timeout)
    if not isinstance(r,dict): return r
    if 'error' in r: return {'_error':r['error']}
    res=r.get('result',{})
    out=[]
    for c in res.get('content',[]):
        if c.get('type')=='text':
            t=c.get('text','')
            try: out.append(json.loads(t))
            except Exception: out.append(t)
    return out[0] if len(out)==1 else out
def tools():
    r=_post({'jsonrpc':'2.0','id':2,'method':'tools/list'})
    return r.get('result',{}).get('tools',[]) if isinstance(r,dict) else r
if __name__=='__main__':
    init()
    tl=tools()
    print('tools:',len(tl),[t['name'] for t in tl][:45])
    for n in sys.argv[1:]:
        for t in tl:
            if t['name']==n: print('##',n,'|',t.get('description','')[:260]); print('   schema:',json.dumps(t.get('inputSchema',{}).get('properties',{}),ensure_ascii=False)[:900])
