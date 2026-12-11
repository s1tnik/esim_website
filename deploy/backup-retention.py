#!/usr/bin/python3
"""Expire only recognized PostgreSQL/recovery snapshots; never touch the purge ledger."""
from pathlib import Path
import datetime
import json
import os
import re
import botocore.session
from botocore.config import Config

values = {}
for line in Path('/opt/leto/private/backup-s3.env').read_text().splitlines():
    if '=' in line and not line.startswith('#'):
        key, value = line.split('=', 1); values[key.strip()] = value.strip().strip('\"\'')
client = botocore.session.get_session().create_client(
    's3', endpoint_url='https://storage.yandexcloud.net', region_name=values['AWS_DEFAULT_REGION'],
    aws_access_key_id=values['AWS_ACCESS_KEY_ID'], aws_secret_access_key=values['AWS_SECRET_ACCESS_KEY'],
    config=Config(connect_timeout=10, read_timeout=30, retries={'max_attempts': 2}))
def call(args, missing=False):
    method = args[0].replace('-', '_')
    names = {'--bucket': 'Bucket', '--prefix': 'Prefix', '--key': 'Key'}
    params = {names[args[index]]: args[index+1] for index in range(1, len(args), 2)}
    try:
        if method == 'list_objects':
            pages = client.get_paginator('list_objects').paginate(**params)
            return {'Contents': [item for page in pages for item in page.get('Contents', [])]}
        return getattr(client, method)(**params)
    except Exception as error:
        code = getattr(error, 'response', {}).get('Error', {}).get('Code', 'SDK_ERROR')
        raise SystemExit('Backup retention ' + method + ' failed: ' + str(code)) from None
bucket = values['BACKUP_S3_BUCKET']
readiness = Path('/var/backups/leto/retention-delete-ok')
try:
    client.put_object(Bucket=bucket, Key='retention-check/permissions.txt', Body=b'LETO retention permission check')
    client.delete_object(Bucket=bucket, Key='retention-check/permissions.txt')
    for page in client.get_paginator('list_objects').paginate(Bucket=bucket, Prefix='retention-check/'):
        for item in page.get('Contents', []):
            if re.fullmatch(r'retention-check/[a-f0-9]{32}\.txt', item['Key']):
                client.delete_object(Bucket=bucket, Key=item['Key'])
except Exception:
    readiness.unlink(missing_ok=True)
    raise SystemExit('Retention requires object deletion permission on the backup bucket') from None
versioning = call(['get-bucket-versioning', '--bucket', bucket])
if versioning.get('Status') in ('Enabled', 'Suspended'):
    raise SystemExit('Versioned bucket needs lifecycle-based expiry; no snapshots deleted')
now = datetime.datetime.now(datetime.timezone.utc)
marker = Path('/var/backups/leto/last-upload-ok')
if now.timestamp() - marker.stat().st_mtime > 8 * 3600: raise SystemExit('No recent external backup; retention deferred')
cutoff = now - datetime.timedelta(days=14)
deleted = 0
for prefix, pattern in [('postgres/', r'postgres/leto-(\d{8}T\d{6}Z)\.dump'), ('recovery/', r'recovery/leto-recovery-(\d{8}T\d{6}Z)\.tar\.gz')]:
    contents = call(['list-objects', '--bucket', bucket, '--prefix', prefix]).get('Contents', [])
    candidates = []
    for item in contents:
        match = re.fullmatch(pattern, item['Key'])
        if match:
            timestamp = datetime.datetime.strptime(match[1], '%Y%m%dT%H%M%SZ').replace(tzinfo=datetime.timezone.utc)
            candidates.append((timestamp, item['Key']))
    # Always keep the latest two recognized snapshots even after a long outage.
    candidates.sort(reverse=True)
    for timestamp, key in candidates[2:]:
        if timestamp < cutoff:
            call(['delete-object', '--bucket', bucket, '--key', key]); deleted += 1
    for path in Path('/var/backups/leto').glob('leto-recovery-*.tar.gz'):
        if datetime.datetime.fromtimestamp(path.stat().st_mtime, datetime.timezone.utc) < cutoff: path.unlink()
print('Retention checked: 14 days; latest two per prefix preserved; deleted=' + str(deleted))
readiness.write_text(now.isoformat() + '\n')
readiness.chmod(0o600)
