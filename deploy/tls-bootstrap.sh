#!/bin/bash
# Provision the requested domain once public DNS has propagated. No DNS credentials are used.
set -euo pipefail
exec 9>/run/lock/leto-deploy.lock
flock -x 9
cd /opt/leto
if [ ! -f /etc/letsencrypt/live/esimleto.ru/fullchain.pem ]; then
  if ! python3 - <<'PY'
import json,urllib.request,urllib.parse
hosts=['esimleto.ru','www.esimleto.ru']
endpoints=['https://dns.google/resolve','https://cloudflare-dns.com/dns-query']
try:
 for endpoint in endpoints:
  for host in hosts:
   for qtype in ['A','AAAA']:
    url=endpoint+'?'+urllib.parse.urlencode({'name':host,'type':qtype})
    req=urllib.request.Request(url,headers={'Accept':'application/dns-json'})
    with urllib.request.urlopen(req,timeout=5) as response:data=json.load(response)
    if data.get('Status')!=0:raise ValueError('DNS not ready')
    answers=[a['data'] for a in data.get('Answer',[]) if a['type']==(1 if qtype=='A' else 28)]
    if qtype=='A' and set(answers)!={'51.250.71.147'}:raise ValueError('A not ready')
    if qtype=='AAAA' and answers:raise ValueError('AAAA not ready')
except Exception:
 raise SystemExit(1)
PY
  then
    echo 'Public DNS is not ready yet; certificate issuance deferred.'
    exit 0
  fi
  certbot certonly --webroot -w /var/www/letsencrypt -d esimleto.ru -d www.esimleto.ru --cert-name esimleto.ru --non-interactive --agree-tos --register-unsafely-without-email
fi
install -m 644 /etc/nginx/sites-available/leto-domain /opt/leto/nginx-domain-previous.conf
install -m 644 /opt/leto/nginx.domain-https.conf /etc/nginx/sites-available/leto-domain
if ! nginx -t; then
  install -m 644 /opt/leto/nginx-domain-previous.conf /etc/nginx/sites-available/leto-domain
  exit 1
fi
systemctl reload nginx
python3 - <<'PY'
import pathlib,os
os.umask(0o077)
p=pathlib.Path('/opt/leto/private/app.env')
lines=p.read_text().splitlines();lines=[('APP_URL=https://esimleto.ru' if line.startswith('APP_URL=') else line) for line in lines]
tmp=p.with_suffix('.env.tmp');tmp.write_text('\n'.join(lines)+'\n');tmp.replace(p)
PY
docker compose --env-file private/stack.env -f compose.yaml up -d --wait web worker
systemctl enable --now certbot.timer
systemctl disable --now leto-tls-bootstrap.timer
echo 'HTTPS activated for esimleto.ru; HTTP customer mutations remain disabled.'
