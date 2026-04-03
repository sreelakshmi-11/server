#!/bin/bash
# Generate self-signed certificates for local HTTPS
set -e
DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
OUT="${DIR}/../certs"
mkdir -p "$OUT"
openssl req -x509 -newkey rsa:4096 -sha256 -days 365 \
  -nodes -keyout "$OUT/key.pem" -out "$OUT/cert.pem" \
  -subj "/CN=localhost" \
  -addext "subjectAltName=DNS:localhost,IP:127.0.0.1"
echo "Created $OUT/cert.pem and $OUT/key.pem"
echo "Add to server/.env:"
echo "  SSL_CERT_PATH=$OUT/cert.pem"
echo "  SSL_KEY_PATH=$OUT/key.pem"
