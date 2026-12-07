#!/bin/bash
set -e
mkdir -p /opt/showsync
cp -r public server package.json /opt/showsync/
cat > /etc/systemd/system/showsync.service <<'EOF'
[Unit]
Description=ShowSync - Conduite de spectacle en temps réel
After=network.target
[Service]
ExecStart=/usr/bin/node /opt/showsync/server/server.js
Restart=always
[Install]
WantedBy=multi-user.target
EOF
systemctl daemon-reload
systemctl enable showsync
systemctl restart showsync
sleep 1
curl -s http://127.0.0.1:3000/api/state | head -c 250
 echo
 echo '==> OK.'
