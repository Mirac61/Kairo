#!/bin/sh
# HTTPS-Zertifikat für Kairo auf dem Pi, ausgestellt auf dem Mac (ohne Domain, ohne Kosten).
#   scripts/https-cert.sh <wg-ip>     # erstes Mal: legt die eigene CA an, dann das Server-Zertifikat
#   scripts/https-cert.sh <wg-ip>     # später (alle ~2 Jahre): nur ein neues Server-Zertifikat
#
# Sicherheit: Die CA gilt nur für genau diese IP (Name Constraints), ihr Schlüssel ist mit einer
# Passphrase verschlüsselt und verlässt den Mac nie. Auf den Pi kommen nur kairo.crt und kairo.key
# (macht deploy.sh). Wird der Pi übernommen, lassen sich damit keine Zertifikate für andere Seiten fälschen.
set -eu

IP="${1:?WireGuard-Adresse des Pi angeben, z. B.: scripts/https-cert.sh 10.8.0.1}"
case "$IP" in
  *[!0-9.]* | "") echo "Keine IPv4-Adresse: $IP" >&2; exit 1 ;;
esac
DIR="${KAIRO_HTTPS_DIR:-$HOME/.config/kairo/https}"
mkdir -p "$DIR"
chmod 700 "$DIR"
cd "$DIR"
umask 077

# Passphrase der CA einmal abfragen (oder KAIRO_CA_PASS setzen); openssl liest sie aus der Umgebung.
if [ -z "${KAIRO_CA_PASS:-}" ]; then
  [ -f root.key ] || echo "Neue CA: wähle eine Passphrase und heb sie im Passwortmanager auf."
  printf 'Passphrase der Kairo-CA: '
  trap 'stty echo 2>/dev/null; exit 130' INT
  stty -echo 2>/dev/null || true
  read -r KAIRO_CA_PASS
  echo ""
  # Neue CA: zweimal fragen, ein Tippfehler fiele sonst erst beim Erneuern in ~2 Jahren auf.
  if [ ! -f root.key ]; then
    printf 'Passphrase wiederholen: '
    read -r again
    echo ""
    if [ "$again" != "$KAIRO_CA_PASS" ]; then
      stty echo 2>/dev/null || true
      echo "Die Passphrasen stimmen nicht überein." >&2
      exit 1
    fi
  fi
  stty echo 2>/dev/null || true
  trap - INT
  [ -n "$KAIRO_CA_PASS" ] || { echo "Leere Passphrase." >&2; exit 1; }
fi
export KAIRO_CA_PASS
PASS="env:KAIRO_CA_PASS"

if [ ! -f root.key ] && [ -f root.crt ]; then
  echo "root.crt ohne root.key in $DIR: CA unvollständig. Ordner wegsichern und neu anlegen." >&2
  exit 1
fi
if [ ! -f root.key ]; then
  echo "→ Lege die eigene CA an (nur gültig für $IP) ..."
  # Erst als *.neu, damit ein Abbruch keine halbe CA hinterlässt.
  trap 'rm -f root.key.neu root.crt.neu root.csr root.ext' EXIT
  openssl genpkey -algorithm EC -pkeyopt ec_paramgen_curve:P-256 -pkeyopt ec_param_enc:named_curve -aes-256-cbc -pass "$PASS" -out root.key.neu
  cat > root.ext <<EOF
basicConstraints = critical, CA:TRUE, pathlen:0
keyUsage = critical, keyCertSign, cRLSign
subjectKeyIdentifier = hash
nameConstraints = critical, permitted;IP:$IP/255.255.255.255, permitted;DNS:kairo.invalid, permitted;email:kairo.invalid
EOF
  openssl req -new -key root.key.neu -passin "$PASS" -subj "/CN=Kairo CA $IP" -out root.csr
  openssl x509 -req -in root.csr -signkey root.key.neu -passin "$PASS" -sha256 -days 3650 -extfile root.ext -out root.crt.neu
  mv root.crt.neu root.crt
  mv root.key.neu root.key
  rm -f root.csr root.ext
  trap - EXIT
  echo "  CA: $DIR/root.crt (diese Datei auf Mac und iPhone als vertrauenswürdig installieren)"
fi

ROOT_IP=$(openssl x509 -in root.crt -noout -text | sed -n 's/.*IP:\([0-9.]*\)\/.*/\1/p' | head -1)
if [ "$ROOT_IP" != "$IP" ]; then
  echo "Die vorhandene CA gilt für $ROOT_IP, nicht für $IP. Für eine neue Adresse $DIR wegsichern und neu anlegen." >&2
  exit 1
fi

echo "→ Stelle das Server-Zertifikat für https://$IP aus ..."
# Erst in neue Dateien schreiben: eine falsch getippte Passphrase lässt das laufende Paar unberührt.
openssl genpkey -algorithm EC -pkeyopt ec_paramgen_curve:P-256 -pkeyopt ec_param_enc:named_curve -out kairo.key.neu
cat > kairo.ext <<EOF
basicConstraints = critical, CA:FALSE
keyUsage = critical, digitalSignature
extendedKeyUsage = serverAuth
subjectAltName = IP:$IP
subjectKeyIdentifier = hash
authorityKeyIdentifier = keyid
EOF
openssl req -new -key kairo.key.neu -subj "/CN=$IP" -out kairo.csr
# 820 Tage: Apple lehnt Server-Zertifikate mit mehr als 825 Tagen ab.
openssl x509 -req -in kairo.csr -CA root.crt -CAkey root.key -passin "$PASS" -CAcreateserial -sha256 -days 820 \
  -extfile kairo.ext -out kairo.crt.neu || { rm -f kairo.csr kairo.ext kairo.key.neu kairo.crt.neu; exit 1; }
rm -f kairo.csr kairo.ext
openssl verify -CAfile root.crt kairo.crt.neu >/dev/null
mv kairo.key.neu kairo.key
mv kairo.crt.neu kairo.crt

echo ""
echo "fertig, gültig bis: $(openssl x509 -in kairo.crt -noout -enddate | cut -d= -f2)"
echo "Nächster Schritt: PI=<benutzer>@<pi-host> ./deploy.sh  (richtet Caddy mit diesem Zertifikat ein)"
