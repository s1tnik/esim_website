// Read-only full production catalogue capture, routed through the whitelisted VM.
import { config } from 'dotenv';
import { execFile } from 'node:child_process';
import fs from 'node:fs';
config({ path: ['.env.local', '.env'], quiet: true });
if (!process.env.TSIM_CATALOG_ACCOUNT || !process.env.TSIM_CATALOG_SECRET) throw new Error('Production credentials required');
fs.mkdirSync('.local/tsim', { recursive: true, mode: 0o700 });
const python = `import sys,json,time,secrets,hmac,hashlib,urllib.request,urllib.error,concurrent.futures,datetime
v=json.load(sys.stdin)
class NoRedirect(urllib.request.HTTPRedirectHandler):
 def redirect_request(self,*args,**kwargs): return None
def page(n):
 for attempt in range(3):
  nonce=secrets.token_hex(16);ts=str(int(time.time()))
  headers={'Content-Type':'application/json','TSIM-ACCOUNT':v['account'],'TSIM-NONCE':nonce,'TSIM-TIMESTAMP':ts,'TSIM-SIGN':hmac.new(v['secret'].encode(),(v['account']+nonce+ts).encode(),hashlib.sha256).hexdigest()}
  url='https://api.tsimtech.com/tsim/v2/dataplanList?pageNo='+str(n)+'&pageSize=100&type=esim&all_column=1'
  try:
   with urllib.request.build_opener(NoRedirect).open(urllib.request.Request(url,headers=headers),timeout=30) as r: data=json.load(r)
   if data.get('code')!=1: raise ValueError('Provider rejected read request')
   result=data['result']
   if result['current_page']!=n: raise ValueError('Wrong page returned')
   return result
  except Exception:
   if attempt==2: raise RuntimeError('Catalogue page '+str(n)+' unavailable') from None
   time.sleep(2**attempt)
first=page(1)
last=first['last_page']
if not isinstance(last,int) or last<1 or last>1000: raise RuntimeError('Unexpected catalogue size')
pages={1:first}
with concurrent.futures.ThreadPoolExecutor(max_workers=2) as pool:
 futures={pool.submit(page,n):n for n in range(2,last+1)}
 for future in concurrent.futures.as_completed(futures):
  n=futures[future];p=future.result()
  if p['total']!=first['total'] or p['last_page']!=last or int(p['per_page'])!=100: raise RuntimeError('Catalogue changed during capture; not saved')
  pages[n]=p
  if len(pages)%10==0 or len(pages)==last: print('TSim catalogue pages: '+str(len(pages))+'/'+str(last),file=sys.stderr,flush=True)
ordered=[pages[n] for n in range(1,last+1)]
ids=[p['channel_dataplan_id'] for part in ordered for p in part['data']]
if len(ids)!=first['total'] or len(set(ids))!=len(ids): raise RuntimeError('Incomplete or duplicate catalogue; not saved')
print(json.dumps({'source':'https://api.tsimtech.com','capturedAt':datetime.datetime.now(datetime.timezone.utc).isoformat(),'pages':ordered}))
`;
const quote = s => "'" + s.replaceAll("'", "'\\''") + "'";
const filename = '.local/tsim/catalog-' + new Date().toISOString().replaceAll(/[:.]/g, '-') + '.json';
const child = execFile('ssh', ['-i', '.local/ssh/esim-staging', '-o', 'IdentitiesOnly=yes', '-o', 'BatchMode=yes', '-o', 'StrictHostKeyChecking=yes', '-o', 'UserKnownHostsFile=.local/ssh/known_hosts', 'esim-admin@51.250.71.147', 'python3 -c ' + quote(python)], { timeout: 1_200_000, maxBuffer: 64 * 1024 * 1024 }, (error, stdout) => {
  if (error) { console.error('TSim catalogue capture failed; no snapshot was saved. No orders were created.'); process.exitCode = 1; return; }
  try {
    const data = JSON.parse(stdout);
    fs.writeFileSync(filename, JSON.stringify(data), { mode: 0o600, flag: 'wx' });
    console.log(JSON.stringify({ file: filename, pages: data.pages.length, plans: data.pages.reduce((sum, p) => sum + p.data.length, 0) }));
  } catch { console.error('Invalid catalogue snapshot; capture not accepted.'); process.exitCode = 1; }
});
// Only fixed progress counters reach the terminal; provider responses and credentials stay private.
child.stderr.on('data', data => {
  for (const line of data.toString().split('\n')) if (/^TSim catalogue pages: \d+\/\d+$/.test(line)) console.log(line);
});
child.stdin.end(JSON.stringify({ account: process.env.TSIM_CATALOG_ACCOUNT, secret: process.env.TSIM_CATALOG_SECRET }));
