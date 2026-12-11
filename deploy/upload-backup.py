#!/usr/bin/python3
"""Upload a completed dump without evaluating credentials as shell code."""
import hashlib
import os
import re
from pathlib import Path
import stat
import subprocess
import sys

config = Path('/opt/leto/private/backup-s3.env')
permissions = config.stat()
if permissions.st_uid != 0 or stat.S_IMODE(permissions.st_mode) != 0o600:
    raise SystemExit('Backup credentials must be owned by root with mode 600')
values = {}
for line in config.read_text().splitlines():
    line = line.strip()
    if not line or line.startswith('#'):
        continue
    key, sep, value = line.partition('=')
    if not sep:
        raise SystemExit('Invalid backup configuration')
    values[key.strip()] = value.strip().strip('\"\'')
for key in ('AWS_ACCESS_KEY_ID', 'AWS_SECRET_ACCESS_KEY', 'BACKUP_S3_BUCKET'):
    if not values.get(key):
        raise SystemExit('Missing backup configuration: ' + key)
dump = Path(sys.argv[1]).resolve()
if dump.parent != Path('/var/backups/leto'):
    raise SystemExit('Unexpected backup path')
if re.fullmatch(r'leto-\d{8}T\d{6}Z\.dump', dump.name):
    object_key = 'postgres/' + dump.name
elif re.fullmatch(r'leto-recovery-\d{8}T\d{6}Z\.tar\.gz', dump.name):
    object_key = 'recovery/' + dump.name
elif dump.name == 'support-purges.jsonl':
    object_key = 'support-privacy/purges.jsonl'
else:
    raise SystemExit('Unexpected backup file')
digest = hashlib.file_digest(dump.open('rb'), 'sha256').hexdigest()
env = dict(os.environ)
for key in ('AWS_ACCESS_KEY_ID', 'AWS_SECRET_ACCESS_KEY', 'AWS_DEFAULT_REGION'):
    env[key] = values.get(key, 'ru-central1' if key == 'AWS_DEFAULT_REGION' else '')
env['AWS_EC2_METADATA_DISABLED'] = 'true'
env['AWS_PAGER'] = ''
command = ['/usr/bin/aws', '--endpoint-url=https://storage.yandexcloud.net',
           '--cli-connect-timeout', '10', '--cli-read-timeout', '60',
           's3api', 'put-object', '--bucket', values['BACKUP_S3_BUCKET'],
           '--key', object_key, '--body', str(dump),
           '--metadata', 'sha256=' + digest]
result = subprocess.run(command, env=env, capture_output=True, text=True)
if result.returncode:
    # Never echo credential-bearing CLI diagnostics to the journal.
    code = re.search(r'An error occurred \(([A-Za-z0-9_]+)\)', result.stderr)
    raise SystemExit('Object Storage upload failed: ' + (code.group(1) if code else 'CLI_ERROR'))
print('Uploaded ' + object_key + ' sha256=' + digest)
if not object_key.startswith('postgres/'):
    sys.exit(0)
marker = Path('/var/backups/leto/last-upload-ok')
temporary = marker.with_suffix('.partial')
temporary.write_text(dump.name + '\n')
temporary.chmod(0o600)
temporary.replace(marker)
