#!/usr/bin/python3
"""Root-only recovery archive. Object Storage encrypts it with the configured KMS key."""
from pathlib import Path
import datetime
import json
import os
import subprocess
import tarfile

root = Path('/opt/leto')
folder = Path('/var/backups/leto')
name = 'leto-recovery-' + datetime.datetime.now(datetime.timezone.utc).strftime('%Y%m%dT%H%M%SZ') + '.tar.gz'
output = folder / name
files = ['private/app.env', 'private/postgres.env', 'private/stack.env', 'compose.yaml',
         'backup-single-vm.sh', 'upload-backup.py', 'backup-recovery.py', 'backup-retention.py',
         'check-health.py', 'tls-bootstrap.sh']
# Required secrets must exist before a recovery archive can be declared successful.
for item in files[:4]:
    if not (root / item).is_file(): raise SystemExit('Missing required recovery configuration')
with tarfile.open(str(output) + '.partial', 'w:gz') as archive:
    for item in files:
        source = root / item
        if source.is_file(): archive.add(source, arcname='leto/' + item)
    for source in [Path('/etc/nginx/sites-available/leto-domain'), Path('/etc/nginx/sites-available/leto-preview')]:
        if source.is_file(): archive.add(source, arcname='nginx/' + source.name)
    for pattern in ['leto-backup.*', 'leto-monitor.*', 'leto-tls-bootstrap.*']:
        for source in Path('/etc/systemd/system').glob(pattern):
            if source.is_file(): archive.add(source, arcname='systemd/' + source.name)
os.chmod(str(output) + '.partial', 0o600)
os.replace(str(output) + '.partial', output)
subprocess.run(['/usr/bin/python3', str(root / 'upload-backup.py'), str(output)], check=True)
# The independent deletion ledger is a latest-state object, never expired with DB snapshots.
r = subprocess.run(['docker', 'volume', 'inspect', '--format', '{{.Mountpoint}}', 'leto-staging_support_privacy'], capture_output=True, text=True, check=True)
source = Path(r.stdout.strip()) / 'purges.jsonl'
if source.is_file():
    data = source.read_bytes()
    for line in data.splitlines(): json.loads(line)
    journal = folder / 'support-purges.jsonl'
    temporary = folder / 'support-purges.partial'
    with temporary.open('wb') as stream:
        os.chmod(temporary, 0o600)
        stream.write(data); stream.flush(); os.fsync(stream.fileno())
    temporary.replace(journal)
    subprocess.run(['/usr/bin/python3', str(root / 'upload-backup.py'), str(journal)], check=True)
    print('Independent support purge ledger uploaded')
else:
    print('No support purge ledger yet; public chat remains disabled')
print('Recovery archive uploaded; backup access credentials are intentionally excluded')
