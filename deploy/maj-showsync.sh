#!/bin/bash
# A lancer sur proxmox1 (root). Installe la derniere version de ShowSync dans le conteneur ShowSync.
# Verifie la version en place, sauvegarde, installe, controle, et remet l'ancienne version si ca echoue.
set -u
VERSION=453966d9a7c6babaf955514526fef1a5483a4676
# versions deja publiees (server.js, chef.html, operateur.html) : la mise a jour part de n'importe laquelle
ATTENDU="0d9efb6e2d3d703b31e8b1acd8a240f2db2380a7d9798b0ffcb2acda903f3ea1 7fa5d721e70cd53964c9d55ee4ed04f1f900f53aee4a0bed1c91b7e923d0c5e6 9e86926f64353dace4a3c5c2c6fd87473e5f752c8b3194092cd26b78d81d70f1
2e2f6e7999a4149eab095d448e2a6c460d6472bce3e8936b217dfaaba93560d3 11a594c87bca22514d1d4506a983c458df635bcf816cc302892ee0d471578689 7f60a92b7429c0fd4491f85528640d0e7a702335656f4718e76b7ab4f281b9fa
2e2f6e7999a4149eab095d448e2a6c460d6472bce3e8936b217dfaaba93560d3 437c31c27dbbe2c6e76e51409049f2d513757bf285b83345a7560c303a1020dd 616c9ee63defc2b52e16e33cc1ff4bf75f52c7efee41ce2be5e8ea18d79afb20
2e2f6e7999a4149eab095d448e2a6c460d6472bce3e8936b217dfaaba93560d3 7e1fc89241d1a61ec83eeb487bcba09d3e35f397af3df559393829704b1745e9 b89d4e7ce0f7aed9575617027f4fb87f8884b1119adeb5579424ef18f1068a8b
2e2f6e7999a4149eab095d448e2a6c460d6472bce3e8936b217dfaaba93560d3 e765210873ef454511bc3151b7ac7162f496dc6aa09bf418ab8b6d93de9bd2df aa40c4c82cb5ef66a2463cd9276c73eb4be3d4587005dc17cecdb37b18086755
3a955b7c75e5d63b0378217fd47589b46ec61ccd022e1a9c08f9036db4a6613c cdd1a8da1c79fb9a7231508154e5ed0467a0a59ff0a59dde4e6f9003e2d97a5d be7e848256660e62cd92ffa54e23b6faf45cacbcb356fc861e9db68692edac6d
3bde8636b08f582cb90c845803676768c433e6e32ad3e633584cf53679ec2453 6ec5ef41250e04998ceecfe997ac4fec1f43e5b457e9debf4eace34da40eb376 98bc971e83f3a51dbf1912dc5cb9886e76f7afee78f098a4b0eb80fb1abd334c
410d2d94e2352c1f81e12654222804c98296ad41e48f5bed3b4552ba9dab9fab c268d1eec2a7dab1394449ae79b9b53aabbe5663d0ddcf64587437c6727ab50d e5bc971dab5537c7fd91055fcd6a5eb5ab74d1344021765649a76795fc39fe32
588df78b2c4a3329676cb94059ef1a300cda4e625d0ccd52c6a079be8ff2e450 18f820c1ca657766002a55e9914cb4ab55b0953c08768b87df4790ec46709c7b 43a5962a065cbb5e37a7e2b9c8339581b747fff077e8a07e7bf0f6fb37831e01
60af2ce0570839547d029246b8064863c95c5a0c5e08cf85aa73eb9e643b1aa1 41dbf4c75cfebcf2d4428244d8ba7ad45a1859e1463a0e21053cdac3a7c0edee bc2ce2f5595e3eb886ec5d4b9ba3fd678ff7fac22c60256f799e64717b62bcb5
60af2ce0570839547d029246b8064863c95c5a0c5e08cf85aa73eb9e643b1aa1 8a5bc3db6adb0c99a56af5e14115ea7029623a19b4899ecfafe98eb5712d8433 f68215012183b6a04d2e49b1060880b26f29ec937e8a849436ec186578add44f
62b76cc79b608e5c4ec8c3fdcb990029e6389ba205b324d2ac6794c89b815cb9 66c87b69a38ea282997722aac092b50ba59c3d179b192adf08f53edfdc4d9394 43a5962a065cbb5e37a7e2b9c8339581b747fff077e8a07e7bf0f6fb37831e01
6c8b599f9cec334026267f990dd534eabe5f9487f87c7b5cd22a7be8b5d436cc 7deaeff52f6dedfe07ce65f447da2a22463db9be6295feb006e3a6e308edf143 a113200d3b657233c748e8d0a98c5fb1d8013e432198a93d4559d88e6b126f60
6c8b599f9cec334026267f990dd534eabe5f9487f87c7b5cd22a7be8b5d436cc c820b2937a2487f8e5fb0b9fa78d7d92e6f382eeba04853228e9f7ceff597784 52483a4019fb02cd4ac0c4b999b13104955c8ba808a3ec524ddd111072a0e24d
6c8b599f9cec334026267f990dd534eabe5f9487f87c7b5cd22a7be8b5d436cc cb06a1515adff0ae5eb80bc638949beb9789983d44f79c4a968105c335e9c640 9c0598e4def2e25fdcb6b2b737429bab82439778164470f4a687379fce9ec50a
70008b9c359f374f9feaf25f9a1c66e496a2985e5f40760cdc85401799bf6bc6 35445f76d51e2ab35c272d8f259528e3cd46022eb037f7057c589c84e6e3863a d7182d873945cb3374cc21a0cc2bb6b76c7dda8c3dcaae42133c1a30068bbf41
70008b9c359f374f9feaf25f9a1c66e496a2985e5f40760cdc85401799bf6bc6 b47daadd9c5851d4f419fea6618a955068357554e212b300c88a775e6ca14438 bc2503309a87e1991ec66257f489d15e1d7be0f28654e9e7f958d9f72528a950
70008b9c359f374f9feaf25f9a1c66e496a2985e5f40760cdc85401799bf6bc6 d0731360d1b232d530c53eaca231927e5f98f5588a55e616422f4991034c9bfb 4e9b00264ec703ba021490f9d05995d9a75906a0d097b4f3810d5ff4a289bdc8
70008b9c359f374f9feaf25f9a1c66e496a2985e5f40760cdc85401799bf6bc6 d982f2a0e1432f167e8cad39101c7f9b45a48dbb317a789a550452ddcf80b1d7 a46a88f262b254f1063dd54196acb5ace4b1a9ec3bdbbeb4765bbd75d38aa085
8054032aa937bacd7411b35cf7dbdfeb7d960441e5150bba2044b9d37fa6b5d7 32ab0283e9613736050ae2fb140a9c5fbb2bea64c02cd16f922ff36b54a53436 7359c243e3250e2ff66e5bd09fc68f9d5bef7d5d39edafa00c5b1152ddb08942
8054032aa937bacd7411b35cf7dbdfeb7d960441e5150bba2044b9d37fa6b5d7 4026053a2dd0eeeae4f941881ed08e86736cd886b78e14a0e48475d94ddf2534 9fee220558f22b5694961cc6c5b7ca4abc7d0f8b5750635c99d0135411a46a21
8054032aa937bacd7411b35cf7dbdfeb7d960441e5150bba2044b9d37fa6b5d7 dc7f973ac747a0e238d00b5d59af7c20c752edc8143e7dd49e3e6256b97a5a66 316261eeef52a97bb85fdc54edec87ab7c5a66064287ed15e55657e4d17c9b0b
92ed59c071a891697cdb22ef34684a0c0decd6874340e735900eca3a34a7cf38 5ed541c54f087aae8ee7367e90309807b947c55a778a680da2452c154a491109 3815c9c2f05c4c838758ebe08a03fef17423615a487d50a18b272ce8853f6cd3
932f499b2091fb8df8a64da1408817ef136b70cf82f5d50f8bcbd27cea93cfb9 82d26f7a6adba9df6050f0374d0b20f4afa3c18b9ca3056de8770e53919d48cb 17c24bcb1f70e50bd8895e220c3286b5a9b28e15cb800aaa432ba8a858e03eb5
9a41e529f785bf2e54442f9663f5801d8e9e0c896f8bf91b83903ea2629c2ca7 cfb3ab6bc90960769ddf71c1096505bb1cc7b40f08e4a30612224450d92bbe07 8ad1166697cf41ef774f31da2e4a4b951471f7d82517d9c1663ba6e64c87506d
a2cdc5d58050af03d77987af049116f16a7b15338f01155007d7a606eaa5d16d 991c9851c97ddfde2a811c4fe5ed3e7aa6b2f9e3f71f2e1e2d9c554826924f81 d53a3a1690ecfd9ef5f540243b17fc1ecc86ac4d10e7a9a84c86372b40d11916
c50a1d822ca9fa9794f4c7f1328ff13f536aa6d5d0c21086136510283d704089 d88a2e9d15371828b59a9d7d27caa7b3f77bdb4f5062fe67e1b282c532fa37e9 67bb55c7af2b5892e585839c65854cc21e5379cc1d3a17c8e83e59b233be57de
cc2d77b31ab5c175d7948822f296b36d0983b52f9e030fbc93bc5885ecd7b7f3 ea5f3a5397fac3996b4f4a55f68f6217c7e3404429ceade428c9abf3fb8a6551 d755ddc30979da7bae1be701a1a4c4619a44e1cce8095201c14782259b8f3803
d06e6f3a21bb35dd89fb776f4eeea05b285242911240d04627a8e38e2cef0aa3 7fed09b98878e8ddfa9342701e123dfb9291b649b98e5a19129044ce3c3d23f9 9a95ab86ce1bf9ce56fcf00da8d60064d10385d841574a53cf8b3a92195f62d3
d06e6f3a21bb35dd89fb776f4eeea05b285242911240d04627a8e38e2cef0aa3 fe608317b34988e806288870b6d2f380c831ffefc95cca9f1c14e419d1f20796 da433f451b34c165761afae32c59a20c896df9b7197a89b46f3a42477b750457
f64287693caee8cc3d8161d98561860fff9dc5dcebe0ba4a3712448c91db57ba 29595ab4d9684561359bafac3f9f267697a5245febfcf09ef41fc5698943c399 4c584e084f34058a6f98d24f8125d64e08f4580b01004f650b9f17e459bb9105
f87b7d55b5b7849ab7c81d441859fe6f61a534d56b035a0fca010b789aef680b 2fc64f6d37bc15f3452309b2c29ff0c31828ce34e090bb727a8fb38642ba8abc 96581ad5e2582c45f3ed80a34fe3fefe89825a35de617a277b50e851bf445aca
f87b7d55b5b7849ab7c81d441859fe6f61a534d56b035a0fca010b789aef680b e6115b02ed152238b53aac321e207df275311ae991a77d9df119b138c465a056 328b288b879b96dd5521e5994e1bd3b884ed3a1fafcfc4e389bf1caae58e4352
f8a3b523ecac13e28d92399acac7fe0c8908cac96a43c8ca6f0895ef1a471a9c 078f3d94a3392b85ec52e48d2f7c6daba8cd248bdbe8b3937bc399031ec70804 67bb55c7af2b5892e585839c65854cc21e5379cc1d3a17c8e83e59b233be57de"
NOUVEAU="953bfcc4da254d4f0254eac4c83e6303ace5e4f07ef40dc4d0ffd208c99c3b6e  server/server.js
e34a5de31879fee0579a64643414f4d41cc45722a165bccec3405c02f5c6ab13  public/chef.html
af2de894ccf7f1f6353a06fa5d7941f2e0977d3c1358eff85e82c71e58bb4f0b  public/operateur.html
72440c78173c8b2648c538d02a3eca8fc23dcfb3e175762b1f94b6d7fd7ba833  server/push.js
8202f4fa444c151b33334273851bb0ea4e746c95809b986c00a569dc0646b506  public/sw.js"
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
ICI=$(sha256sum server/server.js public/chef.html public/operateur.html | cut -d" " -f1 | paste -sd" ")
echo "$ATTENDU" | grep -qxF "$ICI" || stop "la version en place n'est pas celle de GitHub. Rien n'a ete modifie."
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
