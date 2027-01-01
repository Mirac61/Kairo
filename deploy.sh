#!/bin/sh
# Kairo auf den Raspberry Pi deployen (nur über Tailscale erreichbar, mit Login).
#   PI=<benutzer>@<pi-host> ./deploy.sh
#   PI=<benutzer>@<pi-host> ZIEL=/home/<benutzer>/kairo-app ./deploy.sh
#   PI=<benutzer>@<pi-host> ./deploy.sh --notes [--dry-run]   # nur den lokalen Vault auf den Pi spiegeln
# Kairo lauscht auf dem Pi nur auf 127.0.0.1:8742. Tailscale stellt es per HTTPS bereit
# (docs/PI_DEPLOYMENT.md); ADRESSE ist diese Adresse, Standard https://kairo.<tailnet>.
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
if [ -z "${ADRESSE:-}" ]; then
  TAILNET=$(ssh "$PI" tailscale status --json | sed -n 's/^ *"MagicDNSSuffix": *"\([^"]*\)".*/\1/p' | head -1)
  [ -n "$TAILNET" ] || { echo "Auf dem Pi läuft kein Tailscale. Erst einrichten: docs/PI_DEPLOYMENT.md" >&2; exit 1; }
  ADRESSE="https://kairo.$TAILNET"
fi

# Ohne Datenbank gab es noch kein Deploy, also auch kein Konto.
ERSTES=$(ssh "$PI" "test -e '$ZIEL/data/kairo.db' || echo ja") || true

echo "→ Baue WebUI ..."
(cd frontend && pnpm build)

echo "→ Baue Kairo für linux/$GOARCH ($ARCH) ..."
mkdir -p dist
(cd backend && go vet ./... && go test ./... \
  && GOOS=linux GOARCH=$GOARCH GOARM=$GOARM CGO_ENABLED=0 go build -trimpath -ldflags="-s -w -X main.version=$(git describe --tags --always --dirty)" -o ../dist/kairo ./cmd/server)
sed -e "s|PI_USER|$USER_NAME|g" -e "s|PI_ZIEL|$ZIEL|g" scripts/kairo.service > dist/kairo.service

echo "→ Kopiere auf den Pi ..."
ssh "$PI" "mkdir -p '$ZIEL/data' '$ZIEL/notes'"
scp -q dist/kairo "$PI:$ZIEL/kairo.neu"
scp -q dist/kairo.service "$PI:/tmp/kairo.service"

echo "→ Aktiviere Dienst (sudo-Passwort des Pi) ..."
# enable ohne --now: Ein restart direkt nach dem Start bräche das Backup vor der Migration ab.
ssh -t "$PI" "mv '$ZIEL/kairo.neu' '$ZIEL/kairo' \
  && sudo mv /tmp/kairo.service /etc/systemd/system/kairo.service \
  && sudo systemctl daemon-reload \
  && sudo systemctl enable kairo \
  && sudo systemctl restart kairo \
  && sleep 2 && systemctl is-active kairo \
  || { sudo journalctl -u kairo -n 20 --no-pager; exit 1; }"

# Der Dienst läuft; ob er auch von hier erreichbar ist, zeigt erst die Adresse.
if ! curl -fsS -m 10 --retry 3 --retry-all-errors -o /dev/null "$ADRESSE/api/health"; then
  echo "Kairo läuft auf dem Pi, aber $ADRESSE antwortet hier nicht. Tailscale an? Adresse richtig (ADRESSE=...)?" >&2
  exit 1
fi

echo ""
echo "fertig: $ADRESSE (nur mit Tailscale)"
if [ -n "$ERSTES" ]; then echo "Erstes Konto anlegen: $ADRESSE/setup"; fi
