#!/usr/bin/python3
"""Local operational checks. No credentials or customer data in the report."""
import json
from pathlib import Path
import shutil
import subprocess
import time
import urllib.request

checks = {}
def command(args):
    return subprocess.run(args, capture_output=True, text=True, timeout=15)

try:
    with urllib.request.urlopen('http://127.0.0.1:3000/api/health/ready', timeout=10) as response:
        checks['application_ready'] = response.status == 200
except Exception:
    checks['application_ready'] = False
services = ['db', 'web', 'worker']
app_config = Path('/opt/leto/private/app.env')
if app_config.is_file() and 'TSIM_CATALOG_SYNC_ENABLED=true' in app_config.read_text().splitlines():
    services.append('catalog-worker')
for service in services:
    try:
        result = command(['/usr/bin/docker', 'inspect', '--format',
                          '{{json .State}}', 'leto-staging-' + service + '-1'])
        state = json.loads(result.stdout)
        checks['container_' + service] = bool(state.get('Running')) and state.get('Health', {}).get('Status', 'healthy') == 'healthy'
    except Exception:
        checks['container_' + service] = False
disk = shutil.disk_usage('/')
checks['disk_space'] = disk.free >= max(3 * 1024**3, disk.total * 0.15)
def fresh(path):
    try:
        age = time.time() - path.stat().st_mtime
        return path.stat().st_size > 0 and 0 <= age < 8 * 3600
    except OSError:
        return False
backups = list(Path('/var/backups/leto').glob('leto-*.dump'))
checks['local_backup_recent'] = any(fresh(path) for path in backups)
checks['external_backup_recent'] = fresh(Path('/var/backups/leto/last-upload-ok'))
checks['retention_ready'] = fresh(Path('/var/backups/leto/retention-delete-ok'))
for service in ('nginx', 'docker'):
    try:
        checks[service] = command(['/usr/bin/systemctl', 'is-active', '--quiet', service]).returncode == 0
    except Exception:
        checks[service] = False
report = {'checked_at_utc': time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime()),
          'ok': all(checks.values()), 'checks': checks}
destination = Path('/var/lib/leto-monitor')
destination.mkdir(mode=0o700, exist_ok=True)
temporary = destination / 'status.partial'
temporary.write_text(json.dumps(report) + '\n')
temporary.chmod(0o600)
temporary.replace(destination / 'status.json')
print(json.dumps(report))
raise SystemExit(0 if report['ok'] else 1)
