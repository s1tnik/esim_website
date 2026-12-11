// Read-only production probes executed on the pinned VM. Credentials travel through SSH stdin.
import {config} from 'dotenv';import fs from 'node:fs';import {execFileSync} from 'node:child_process';
config({path:['.env.local','.env'],quiet:true});
const planId=process.argv[2];
if(planId && !/^[a-f0-9]{32}$/.test(planId)) throw new Error('Expected production plan ID');
if(!process.env.TSIM_CATALOG_ACCOUNT || !process.env.TSIM_CATALOG_SECRET) throw new Error('Missing production catalog credentials');
fs.mkdirSync('.local/tsim',{recursive:true,mode:0o700});
const python=`import sys,json,time,secrets,hmac,hashlib,urllib.request,urllib.error
v=json.load(sys.stdin)
requests=[('/tsim/v2/dataplanList',{'pageNo':1,'pageSize':5,'type':'esim','all_column':1})]
if v.get('planId'): requests.append(('/tsim/v2/dataplanInfo',{'channel_dataplan_id':v['planId']}))
for path,params in requests:
 import urllib.parse
 nonce=secrets.token_hex(16);ts=str(int(time.time()))
 headers={'Content-Type':'application/json','TSIM-ACCOUNT':v['account'],'TSIM-NONCE':nonce,'TSIM-TIMESTAMP':ts,'TSIM-SIGN':hmac.new(v['secret'].encode(),(v['account']+nonce+ts).encode(),hashlib.sha256).hexdigest()}
 req=urllib.request.Request('https://api.tsimtech.com'+path+'?'+urllib.parse.urlencode(params),headers=headers)
 try:
  with urllib.request.urlopen(req,timeout=20) as r: print(json.dumps({'path':path,'http':r.status,'body':r.read().decode()}))
 except urllib.error.HTTPError as e: print(json.dumps({'path':path,'http':e.code,'body':e.read().decode()}))
 except Exception: print(json.dumps({'path':path,'error':'transport'}))
`;
const quote=s=>"'"+s.replaceAll("'","'\\''")+"'";
const output=execFileSync('ssh',['-i','.local/ssh/esim-staging','-o','IdentitiesOnly=yes','-o','BatchMode=yes','-o','StrictHostKeyChecking=yes','-o','UserKnownHostsFile=.local/ssh/known_hosts','esim-admin@51.250.71.147','python3 -c '+quote(python)],{input:JSON.stringify({account:process.env.TSIM_CATALOG_ACCOUNT,secret:process.env.TSIM_CATALOG_SECRET,planId}),timeout:50000});
fs.writeFileSync('.local/tsim/production-vm-probe.jsonl',output,{mode:0o600});
for(const line of output.toString().trim().split('\n')){const r=JSON.parse(line);let b;try{b=JSON.parse(r.body)}catch{}if(r.http!==200 || b?.code!==1) process.exitCode=1;console.log(JSON.stringify({path:r.path,http:r.http,error:r.error,code:b?.code,message:b?.msg,total:b?.result?.total,received:b?.result?.data?.length,resultKeys:b?.result&&Object.keys(b.result)}));}
