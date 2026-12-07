#!/bin/bash
# ShowSync V5 — déploiement sur le serveur (à lancer en root depuis le dossier du dépôt)
# Le serveur Node n'a AUCUNE dépendance : pas de npm install nécessaire.
set -e
mkdir -p /opt/showsync/data
rm -rf /opt/showsync/public /opt/showsync/server
cp -r public server package.json /opt/showsync/
cat > /etc/systemd/system/showsync.service <<'UNIT'
[Unit]
Description=ShowSync V5 - Conduite de spectacle en temps réel
After=network.target
[Service]
WorkingDirectory=/opt/showsync
Environment=PORT=3000 HOST=127.0.0.1 SHOWSYNC_DATA=/opt/showsync/data
ExecStart=/usr/bin/node /opt/showsync/server/server.js
Restart=always
[Install]
WantedBy=multi-user.target
UNIT
systemctl daemon-reload
systemctl enable showsync
systemctl restart showsync
sleep 1
for p in / /chef /operateur; do printf '%-11s ' "$p"; curl -s -o /dev/null -w '%{http_code}\n' "http://127.0.0.1:3000$p"; done
curl -s "http://127.0.0.1:3000/api/time"; echo
echo '==> OK. Tester https://showsync.regiedom.fr/chef et /operateur'
