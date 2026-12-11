#!/bin/sh
# Database backup only; server-side secrets are copied separately into protected off-server storage.
set -eu
umask 077
exec 9>/run/lock/leto-backup.lock
flock -n 9 || exit 0
cd /opt/leto
backup_dir=/var/backups/leto
mkdir -p "$backup_dir"
chmod 700 "$backup_dir"
backup_file="$backup_dir/leto-$(date -u +%Y%m%dT%H%M%SZ).dump"
trap 'rm -f "$backup_file.partial"' EXIT
/usr/bin/docker compose --env-file private/stack.env -f compose.yaml exec -T db pg_dump -U leto -d leto -Fc --no-owner --no-acl > "$backup_file.partial"
test -s "$backup_file.partial"
mv "$backup_file.partial" "$backup_file"
if [ -f private/backup-s3.env ]; then
  /usr/bin/python3 /opt/leto/upload-backup.py "$backup_file"
  /usr/bin/python3 /opt/leto/backup-recovery.py
  /usr/bin/python3 /opt/leto/backup-retention.py
fi
# Retention only covers completed local dumps. Off-server retention needs a separate policy.
find "$backup_dir" -type f -name 'leto-*.dump' -mtime +14 -delete
printf '%s\n' "$backup_file"
