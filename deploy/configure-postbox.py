#!/usr/bin/python3
"""Run interactively as root on the VM. Never accepts secrets in command arguments."""
from pathlib import Path
import getpass
import os
import re
import tempfile

if os.geteuid() != 0:
    raise SystemExit('Run with sudo on the LETO server')
config = Path('/opt/leto/private/app.env')
if not config.is_file() or config.stat().st_uid != 0:
    raise SystemExit('Expected root-owned application configuration')
key_id = input('Postbox API key ID: ').strip()
secret = getpass.getpass('Postbox API key secret (hidden): ')
sender = input('Sender email [noreply@esimleto.ru]: ').strip() or 'noreply@esimleto.ru'
if not re.fullmatch(r'[A-Za-z0-9._%+\-]+@esimleto\.ru', sender):
    raise SystemExit('Sender must be an email address on esimleto.ru')
if not key_id or not secret or any(c.isspace() for c in key_id + secret):
    raise SystemExit('Invalid API key format')
values = {'AUTH_MAIL_MODE': 'smtp', 'SMTP_HOST': 'postbox.cloud.yandex.net',
          'SMTP_PORT': '465', 'SMTP_SECURE': 'true', 'SMTP_USER': key_id,
          'SMTP_PASSWORD': secret, 'SMTP_FROM': 'LETO <' + sender + '>'}
original = config.read_text()
lines = [line for line in original.splitlines() if line.split('=', 1)[0].strip() not in values]
lines.extend(key + '=' + value for key, value in values.items())
fd, name = tempfile.mkstemp(prefix='.postbox-', dir=config.parent)
try:
    with os.fdopen(fd, 'w') as stream:
        stream.write('\n'.join(lines) + '\n')
        stream.flush()
        os.fsync(stream.fileno())
    os.chmod(name, 0o600)
    os.replace(name, config)
finally:
    if os.path.exists(name): os.unlink(name)
print('Postbox settings saved with mode 600. No email sent. Restart web/worker to apply.')
