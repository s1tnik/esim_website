#!/bin/bash
set -euo pipefail
# A disposable compiled application, isolated database and loopback TLS proxy.
names=(DATABASE_URL APP_URL SHOP_TIME_ZONE SUPPORT_CHAT_MODE AUTH_MAIL_MODE ESIM_ENCRYPTION_KEY ESIM_ENCRYPTION_KEY_VERSION AUTH_CODE_SECRET NEXT_TELEMETRY_DISABLED CATALOG_MODE TSIM_CATALOG_SYNC_ENABLED TSIM_CATALOG_BASE_URL TSIM_CATALOG_ACCOUNT TSIM_CATALOG_SECRET MARKETPLACE_MODE PAYMENT_PROVIDER PAYMENT_MOCK_URL PAYMENT_MOCK_TOKEN PAYMENTS_MODE YOOKASSA_SHOP_ID YOOKASSA_SECRET_KEY YOOKASSA_VAT_CODE YOOKASSA_PAYMENT_SUBJECT YOOKASSA_PAYMENT_MODE YOOKASSA_TEST_API_URL)
args=()
for name in "${names[@]}"; do args+=(--env "$name"); done
container="leto-e2e-$$-$RANDOM"
tls_dir=$(mktemp -d)
proxy_pid=''
cleanup() {
 if [ -n "$proxy_pid" ]; then kill "$proxy_pid" 2>/dev/null || true; fi
 docker rm -f "$container" >/dev/null 2>&1 || true
 rm -f "$tls_dir/key.pem" "$tls_dir/cert.pem"
 rmdir "$tls_dir"
}
trap cleanup EXIT
trap 'exit 143' INT TERM
openssl req -x509 -newkey rsa:2048 -nodes -days 1 -subj '/CN=localhost' -keyout "$tls_dir/key.pem" -out "$tls_dir/cert.pem" >/dev/null 2>&1
node tests/helpers/tls-proxy.mjs "$tls_dir" &
proxy_pid=$!
docker run --rm --init --name "$container" --label "leto.e2e.database=${E2E_DATABASE_NAME:?Run via npm run test:e2e}" --network host "${args[@]}" --env PORT=3102 --env SUPPORT_PURGE_JOURNAL=/tmp/e2e-support-purges.jsonl "${E2E_PRODUCTION_IMAGE:?Set E2E_PRODUCTION_IMAGE to a locally built image}" npm run start -- --port 3102 &
runner=$!
wait "$runner"
