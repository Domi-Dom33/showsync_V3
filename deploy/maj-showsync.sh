#!/bin/bash
# A lancer sur proxmox1 (root). Installe la derniere version de ShowSync dans le conteneur ShowSync.
# Verifie la version en place, sauvegarde, installe, controle, et remet l'ancienne version si ca echoue.
set -u
VERSION=e5c5c599932604c980eb2c1b16f2668fc277b82b
ATTENDU="f87b7d55b5b7849ab7c81d441859fe6f61a534d56b035a0fca010b789aef680b  server/server.js
e6115b02ed152238b53aac321e207df275311ae991a77d9df119b138c465a056  public/chef.html
328b288b879b96dd5521e5994e1bd3b884ed3a1fafcfc4e389bf1caae58e4352  public/operateur.html"
NOUVEAU="2fc64f6d37bc15f3452309b2c29ff0c31828ce34e090bb727a8fb38642ba8abc  public/chef.html"
stop() { echo "ARRET : $1"; exit 1; }
T=$(mktemp -d); trap 'rm -rf "$T"' EXIT

echo "1/4 Recherche du conteneur ShowSync"
CT=""
for id in $(pct list </dev/null | awk '$2=="running"{print $1}'); do
  pct exec "$id" -- test -f /opt/showsync/server/server.js </dev/null 2>/dev/null && CT="$CT $id"
done
set -- $CT
[ $# -eq 0 ] && { pct list </dev/null; stop "ShowSync n'est dans aucun conteneur allume de $(hostname). Rien n'a ete modifie."; }
[ $# -gt 1 ] && stop "ShowSync est dans plusieurs conteneurs :$CT. Rien n'a ete modifie."
CT=$1; echo "   conteneur $CT"

echo "2/4 Telechargement depuis GitHub"
curl -fsSL "https://codeload.github.com/Domi-Dom33/showsync_V3/tar.gz/$VERSION" -o "$T/src.tgz" || stop "telechargement impossible. Rien n'a ete modifie."
mkdir "$T/src" && tar -xzf "$T/src.tgz" -C "$T/src" --strip-components=1 || stop "archive illisible. Rien n'a ete modifie."
(cd "$T/src" && echo "$NOUVEAU" | sha256sum -c --quiet) || stop "fichiers inattendus. Rien n'a ete modifie."
tar -czf "$T/app.tgz" -C "$T/src" public server

cat > "$T/dedans.sh" <<'DEDANS'
set -u
stop() { echo "ARRET : $1"; exit 1; }
cd /opt/showsync || exit 1
if echo "$NOUVEAU" | sha256sum -c --quiet >/dev/null 2>&1; then echo "DEJA INSTALLE : rien a faire."; exit 0; fi
echo "$ATTENDU" | sha256sum -c --quiet || stop "la version en place n'est pas celle de GitHub. Rien n'a ete modifie."
systemctl is-active --quiet showsync || stop "le service showsync n'est pas actif ici. Rien n'a ete modifie."
PORT=$(systemctl show showsync -p Environment | grep -oE 'PORT=[0-9]+' | head -1 | cut -d= -f2); PORT=${PORT:-3000}
controle() {
  for i in 1 2 3 4 5 6 7 8 9 10; do
    sleep 1
    PORT=$PORT node -e 'require("http").get("http://127.0.0.1:"+process.env.PORT+"/api/state?role=chef",r=>{let b="";r.on("data",d=>b+=d).on("end",()=>{try{const t=JSON.parse(b).tops;process.exit(Array.isArray(t)&&(process.argv[1]!=="neuf"||t.every(x=>"free" in x))?0:1)}catch(e){process.exit(1)}})}).on("error",()=>process.exit(1))' "$1" && return 0
  done
  return 1
}
S=/root/sauvegardes-showsync/avant-maj-$(date +%Y%m%d-%H%M%S)
mkdir -p "$S" && cp -a public server "$S/" || stop "sauvegarde impossible. Rien n'a ete modifie."
[ ! -d data ] || cp -a data "$S/" || stop "sauvegarde impossible. Rien n'a ete modifie."
echo "   sauvegarde : $S"
echo "4/4 Installation et redemarrage"
if tar -xzf /tmp/showsync-app.tgz -C /opt/showsync --no-same-owner && systemctl restart showsync && controle neuf; then
  echo "MISE A JOUR OK"
else
  echo "Probleme : je remets l'ancienne version"
  systemctl stop showsync; cp -a "$S/public" "$S/server" /opt/showsync/; [ ! -d "$S/data" ] || cp -a "$S/data" /opt/showsync/
  systemctl start showsync; controle ancien && echo "ECHEC : ancienne version remise, ShowSync marche comme avant." || echo "ECHEC : ShowSync ne repond pas. Sauvegarde dans $S"
  exit 1
fi
DEDANS
echo "3/4 Verification et sauvegarde"
pct push "$CT" "$T/app.tgz" /tmp/showsync-app.tgz </dev/null && pct push "$CT" "$T/dedans.sh" /tmp/showsync-maj.sh </dev/null || stop "copie impossible. Rien n'a ete modifie."
pct exec "$CT" -- env ATTENDU="$ATTENDU" NOUVEAU="$NOUVEAU" bash /tmp/showsync-maj.sh </dev/null; R=$?
pct exec "$CT" -- rm -f /tmp/showsync-app.tgz /tmp/showsync-maj.sh </dev/null
exit $R
