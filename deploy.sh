#!/bin/sh
# Kairo auf den Raspberry Pi deployen (nur über WireGuard erreichbar, mit Login).
#   PI=<benutzer>@<pi-host> ./deploy.sh
#   PI=<benutzer>@<pi-host> ZIEL=/home/<benutzer>/kairo-app ./deploy.sh
#   PI=<benutzer>@<pi-host> ./deploy.sh --notes [--dry-run]   # nur den lokalen Vault auf den Pi spiegeln
# Voraussetzung auf dem Pi: Der WireGuard-Tunnel läuft als Interface wg0
# (z. B. eingerichtet durch ein WireGuard-Skript aus deinem Netzwerk-Repo).
set -eu
cd "$(dirname "$0")"

NOTES=0
DRY=0
for arg in "$@"; do
  case "$arg" in
    --notes) NOTES=1 ;;
    --dry-run) DRY=1 ;;
    *) echo "Unbekanntes Argument: $arg (erlaubt: --notes --dry-run)" >&2; exit 1 ;;
  esac
done

PI="${PI:?Benutzer und Adresse angeben, z. B.: PI=<benutzer>@<pi-host> ./deploy.sh}"
USER_NAME="${PI%@*}"
ZIEL="${ZIEL:-/home/$USER_NAME/kairo}"

# --notes: nur den lokalen Obsidian-Vault auf den Pi spiegeln, ohne Build und Neustart.
if [ "$NOTES" = 1 ]; then
  # Vault auf dem Mac: VAULT= setzen, sonst notes_dir aus config.json, sonst ~/Kairo.
  if [ -z "${VAULT:-}" ]; then
    VAULT=$(sed -n 's/.*"notes_dir"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p' "$HOME/.config/kairo/config.json" 2>/dev/null | head -1)
  fi
  VAULT="${VAULT:-$HOME/Kairo}"
  # Einbahn Mac→Pi ohne --delete: Neues und Geändertes geht hoch, Löschen bleibt auf dem Pi
  # (bewusst, damit am Pi angelegte Notizen nicht verschwinden). assets/ kommt als Unterordner mit.
  RSYNC_OPTS="-avz --exclude .trash/ --exclude .DS_Store"
  if [ "$DRY" = 1 ]; then
    echo "→ Vorschau: $VAULT → $PI:$ZIEL/notes/"
    rsync $RSYNC_OPTS -n "$VAULT/" "$PI:$ZIEL/notes/"
    exit 0
  fi
  echo "→ Spiegle $VAULT → $PI:$ZIEL/notes/"
  rsync $RSYNC_OPTS "$VAULT/" "$PI:$ZIEL/notes/"
  echo "fertig."
  exit 0
fi

echo "→ Prüfe Pi ..."
ARCH=$(ssh "$PI" uname -m)
case "$ARCH" in
  armv6l)  GOARCH=arm GOARM=6 ;;
  armv7l)  GOARCH=arm GOARM=7 ;;
  aarch64) GOARCH=arm64 GOARM= ;;
  *) echo "Unbekannte Architektur auf dem Pi: $ARCH" >&2; exit 1 ;;
esac
# WireGuard-Adresse des Pi von wg0 ablesen; nichts hartkodiert.
VPN_IP=$(ssh "$PI" "ip -4 addr show wg0 2>/dev/null | awk '/inet /{sub(/\/.*/, \"\", \$2); print \$2; exit}'") || true
if [ -z "$VPN_IP" ]; then
  echo "Auf dem Pi läuft kein wg0 mit Adresse. Erst WireGuard einrichten/starten (sudo wg-quick up wg0)." >&2
  exit 1
fi

# HTTPS: Liegt ein Zertifikat aus scripts/https-cert.sh für diese Adresse vor, läuft Kairo
# hinter Caddy (https://$VPN_IP:8742) und selbst nur auf 127.0.0.1.
CERT_DIR="${KAIRO_HTTPS_DIR:-$HOME/.config/kairo/https}"
HTTPS=0
if [ -f "$CERT_DIR/kairo.crt" ]; then
  if ! openssl x509 -in "$CERT_DIR/kairo.crt" -noout -text | grep -qE "IP Address:$VPN_IP(,|\$)"; then
    echo "Das Zertifikat in $CERT_DIR gilt nicht für $VPN_IP. Neu ausstellen: scripts/https-cert.sh $VPN_IP" >&2
    exit 1
  fi
  if ! openssl x509 -in "$CERT_DIR/kairo.crt" -noout -checkend 0 >/dev/null; then
    echo "Das Zertifikat in $CERT_DIR ist abgelaufen. Neu ausstellen: scripts/https-cert.sh $VPN_IP" >&2
    exit 1
  fi
  if ! openssl x509 -in "$CERT_DIR/kairo.crt" -noout -checkend 2592000 >/dev/null; then
    echo "Hinweis: Das HTTPS-Zertifikat läuft in weniger als 30 Tagen ab. Erneuern: scripts/https-cert.sh $VPN_IP" >&2
  fi
  if ! ssh "$PI" command -v caddy >/dev/null; then
    echo "Auf dem Pi fehlt Caddy: ssh -t $PI sudo apt install caddy" >&2
    exit 1
  fi
  HTTPS=1
fi
if [ "$HTTPS" = 1 ]; then
  KAIRO_HOST=127.0.0.1 KAIRO_AUTH=true KAIRO_SECURE=true URL="https://$VPN_IP:8742"
else
  KAIRO_HOST=$VPN_IP KAIRO_AUTH= KAIRO_SECURE= URL="http://$VPN_IP:8742"
fi

# Ohne Datenbank gab es noch kein Deploy, also auch kein Konto.
ERSTES=$(ssh "$PI" "test -e '$ZIEL/data/kairo.db' || echo ja") || true

echo "→ Baue WebUI ..."
(cd frontend && pnpm build)

echo "→ Baue Kairo für linux/$GOARCH ($ARCH) ..."
mkdir -p dist
(cd backend && go vet ./... && go test ./... \
  && GOOS=linux GOARCH=$GOARCH GOARM=$GOARM CGO_ENABLED=0 go build -trimpath -ldflags="-s -w -X main.version=$(git describe --tags --always --dirty)" -o ../dist/kairo ./cmd/server)
sed -e "s|PI_USER|$USER_NAME|g" -e "s|PI_ZIEL|$ZIEL|g" -e "s|PI_HOST|$KAIRO_HOST|g" \
  -e "s|PI_AUTH|$KAIRO_AUTH|g" -e "s|PI_SECURE|$KAIRO_SECURE|g" scripts/kairo.service > dist/kairo.service

echo "→ Kopiere auf den Pi ..."
ssh "$PI" "mkdir -p '$ZIEL/data' '$ZIEL/notes'"
scp -q dist/kairo "$PI:$ZIEL/kairo.neu"
scp -q dist/kairo.service "$PI:/tmp/kairo.service"
CADDY_STEP=true
if [ "$HTTPS" = 1 ]; then
  sed -e "s|PI_VPN|$VPN_IP|g" scripts/Caddyfile > dist/Caddyfile
  # Eigenes Verzeichnis (700), damit der Schlüssel nie für andere lesbar in /tmp liegt.
  TMP=$(ssh "$PI" mktemp -d)
  scp -q dist/Caddyfile "$CERT_DIR/kairo.crt" "$CERT_DIR/kairo.key" "$PI:$TMP/"
  # Ein fremder Caddyfile wird einmal als Caddyfile.vor-kairo gesichert, nicht überschrieben.
  CADDY_STEP="sudo install -d -m 750 -o root -g caddy /etc/caddy/kairo \
    && sudo install -m 644 -o root -g caddy '$TMP/kairo.crt' /etc/caddy/kairo/kairo.crt \
    && sudo install -m 640 -o root -g caddy '$TMP/kairo.key' /etc/caddy/kairo/kairo.key \
    && sudo caddy validate --config '$TMP/Caddyfile' --adapter caddyfile >/dev/null \
    && { grep -q scripts/https-cert.sh /etc/caddy/Caddyfile 2>/dev/null || sudo cp -n /etc/caddy/Caddyfile /etc/caddy/Caddyfile.vor-kairo 2>/dev/null || true; } \
    && sudo install -m 644 '$TMP/Caddyfile' /etc/caddy/Caddyfile \
    && rm -rf '$TMP' \
    && sudo install -d /etc/systemd/system/caddy.service.d \
    && printf '[Unit]\\nAfter=wg-quick@wg0.service\\nWants=wg-quick@wg0.service\\n[Service]\\nRestart=on-failure\\n' | sudo tee /etc/systemd/system/caddy.service.d/kairo.conf >/dev/null \
    && sudo systemctl daemon-reload \
    && sudo systemctl enable caddy >/dev/null 2>&1 \
    && { sudo systemctl stop kairo 2>/dev/null || true; } \
    && sudo systemctl restart caddy"
fi

echo "→ Aktiviere Dienst (sudo-Passwort des Pi) ..."
# Caddy zuerst: Scheitert dort etwas, bleibt Kairo wie bisher erreichbar.
ssh -t "$PI" "{ $CADDY_STEP || { sudo systemctl start kairo; sudo journalctl -u caddy -n 20 --no-pager; exit 1; }; } \
  && mv '$ZIEL/kairo.neu' '$ZIEL/kairo' \
  && sudo mv /tmp/kairo.service /etc/systemd/system/kairo.service \
  && sudo systemctl daemon-reload \
  && sudo systemctl enable --now kairo \
  && sudo systemctl restart kairo \
  && sleep 2 && systemctl is-active kairo \
  || { sudo journalctl -u kairo -n 20 --no-pager; exit 1; }"

echo ""
echo "fertig: $URL (nur mit verbundenem VPN)"
if [ -n "$ERSTES" ]; then echo "Erstes Konto anlegen: $URL/setup"; fi
