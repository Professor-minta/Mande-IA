# Data-Collections by Minta Services

Le site **data.mintaservices.com** : la collecte de voix et de textes en bambara qui servira à entraîner Mande-IA. Aucune version publiée de Mande-IA n'est encore entraînée sur ces données.

## Comment la collecte se passe

1. **Le contributeur crée un profil** (onglet Compte) : un pseudo, et s'il le veut sa région, sa tranche d'âge et son genre. Il coche deux cases : il a 18 ans ou plus, et il accepte que ses contributions servent à développer Mande-IA. Pas de mot de passe : le profil est lié à son navigateur. S'il donne son e-mail (facultatif), il reçoit une seule fois un message de bienvenue et de remerciement ; l'adresse n'est ni affichée ni exportée, et elle est effacée avec le profil.
2. **Il contribue** de trois façons :
   - **Voix** : il lit à voix haute une phrase en bambara affichée à l'écran (1 à 15 secondes). Les phrases viennent des jeux de données de Mande-IA, puis des phrases validées par la communauté. L'écran s'ouvre sur **Ma phrase** : il dit sa phrase, écrit juste en dessous ce qu'il a dit en bambara et en français, puis envoie la voix et le texte ensemble.
   - **Phrase** : il écrit une phrase naturelle en bambara, avec la traduction en français s'il peut.
   - **Traduction** : il traduit en bambara une phrase française.
3. **D'autres contributeurs valident** (onglet Valider) : ils écoutent la voix ou lisent le texte et répondent « Oui, c'est juste » ou « Non, c'est faux ». Personne ne valide sa propre contribution. Avec 2 « oui » (réglable avec `VOTES_REQUIS`), la contribution est **validée** ; avec 2 « non », elle est **rejetée**. Une voix sans texte (ancienne collecte) demande d'abord d'écrire ce qu'elle dit pendant l'écoute ; une autre personne vérifie ensuite ce texte. L'export laisse de côté les voix sans texte.
4. **Une phrase écrite ou traduite et validée** rejoint automatiquement la liste des phrases à lire à voix haute. La collecte de voix grandit donc toute seule.
5. **Minta Services exporte** les contributions validées en CSV, avec les fichiers audio, pour préparer l'entraînement de Mande-IA.
6. **Le contributeur peut tout supprimer** à tout moment depuis Compte : profil, voix, phrases et votes.

Le tableau de bord montre les chiffres réels : phrases, voix, contributions validées, contributeurs, qualité de validation et progression vers l'objectif (`OBJECTIF`). Le classement est calculé à partir des vraies contributions.

## Voir les membres

- Dans l'onglet **Membres**, chaque contributeur voit les autres : pseudo, région, chiffres de contribution, en ligne ou non (vu dans les 5 dernières minutes). Rien n'y est modifiable.
- **Déconnexion** : un membre qui a donné son e-mail peut se déconnecter, puis revenir avec un code à 6 chiffres reçu par e-mail (valable 10 minutes). Sans e-mail, la déconnexion est refusée pour ne pas perdre le compte.
- `/admin` montre aussi le diagnostic (base, fichiers audio, e-mails, disque) et le journal : entrées admin, codes refusés, inscriptions, contributions, suppressions.
- **Minta Services** ouvre https://data.mintaservices.com/admin et colle une fois la valeur de `ADMIN_TOKEN`. La page montre aussi l'e-mail, l'âge, le genre et la dernière visite. L'accès reste ouvert 30 jours sur cet appareil. Pour lire le code :

```bash
grep ADMIN_TOKEN /www/wwwroot/data.mintaservices.com/.env
```

## Voix du terrain (Audacity)

Pour les rencontres sans internet : enregistrez avec Audacity ou un enregistreur, découpez en extraits WAV de 0,3 à 30 secondes, puis ouvrez `/admin`, bloc **Voix du terrain**. Une personne à la fois : un code (« Ancien 01 »), son propre accord (les cases se décochent pour chaque nouvelle personne), les fichiers WAV et le texte bambara de chacun. Un `metadata.csv` (`file_name,bambara,francais`) remplit les textes tout seul. Les extraits attendent ensuite la validation comme les autres voix, et un fichier déjà envoyé n'est jamais ajouté deux fois. Pour retirer une personne et toutes ses voix : **Supprimer ce membre**.

## Où sont les données

- `data/data.db` : la base SQLite (profils, contributions, votes).
- `data/audio/` : les enregistrements, environ 30 à 60 Ko chacun.

Le dossier `data/` n'est jamais envoyé sur GitHub. Sauvegardez-le avec les sauvegardes du serveur.

## Exporter le jeu de données

Dans le navigateur, en remplaçant `TOKEN` par la valeur de `ADMIN_TOKEN` du fichier `.env` :

```text
https://data.mintaservices.com/api/admin/export.csv?token=TOKEN
https://data.mintaservices.com/api/admin/export.csv?token=TOKEN&tout=1
```

La première adresse donne les contributions validées, la seconde tout (en attente et rejetées compris). Les fichiers audio sont dans `data/audio/`, sous le nom indiqué dans la colonne `fichier_audio`. Aucun pseudo n'est exporté, seulement la région, l'âge et le genre.

## Préparer le jeu de données pour entraîner Mande-IA

Chaque voix est enregistrée tout de suite comme un fichier dans `data/audio/`, et la base `data/data.db` garde la phrase, le contributeur et les votes. Le script `scripts/exporter.js` range les contributions **validées** dans un dossier propre, prêt pour l'entraînement :

```text
data/exports/AAAA-MM-JJ/
├── README.md            la fiche du jeu de données (chiffres, consentement)
├── textes.csv           phrases et traductions validées
└── voix/
    ├── metadata.csv     un enregistrement par ligne : fichier, bambara, français, durée, locuteur anonyme
    └── audio/           les voix en WAV 16 kHz mono
```

```bash
cd /www/wwwroot/data.mintaservices.com
node scripts/exporter.js
```

Le script convertit les voix avec `ffmpeg` (`apt install -y ffmpeg`). Les pseudos ne sortent jamais : chaque contributeur devient un code anonyme. Une contribution supprimée par son auteur disparaît de l'export suivant.

### Publier seulement ce qui peut l'être

La publication en libre accès demande un accord séparé et facultatif : la case du profil, ou celle de **Voix du terrain**. Cet export ne contient que les personnes qui l'ont donné, sous licence CC BY 4.0, dans `data/exports/AAAA-MM-JJ-public` :

```bash
cd /www/wwwroot/data.mintaservices.com && node scripts/exporter.js --public
```

### L'envoyer sur Hugging Face, en privé

Une seule fois, dans le Terminal d'aaPanel :

```bash
apt install -y ffmpeg python3-venv
python3 -m venv /root/hf && /root/hf/bin/pip install -U huggingface_hub
/root/hf/bin/hf auth login
/root/hf/bin/hf repos create Professorminta/bambara-data-collections --repo-type dataset --private
```

`hf auth login` demande un jeton d'écriture créé sur huggingface.co/settings/tokens. Collez-le seulement dans le Terminal.

Ensuite, à chaque export (par exemple chaque vendredi) :

```bash
cd /www/wwwroot/data.mintaservices.com && node scripts/exporter.js
/root/hf/bin/hf upload Professorminta/bambara-data-collections data/exports/$(date +%F) . --repo-type dataset --private --delete "voix/*"
```

`--delete "voix/*"` retire du dépôt les voix qui ne sont plus dans l'export, par exemple celles qu'un contributeur a supprimées. Ce jeu de données complet reste privé : tous les contributeurs ont accepté qu'il serve à Mande-IA, pas tous qu'il soit publié.

## Mettre en ligne sur aaPanel

On garde le site et le Node project déjà en place (`data_mintaservices_com`, dossier `/www/wwwroot/data.mintaservices.com`, port 3003) : le domaine et le certificat HTTPS ne changent pas. On remplace seulement le contenu, après une sauvegarde.

**1.** Dans aaPanel, **Website → Node.js Project → data_mintaservices_com → Stop**.

**2.** Dans le Terminal d'aaPanel :

```bash
cd /www/wwwroot/mande-ia-v2 && git pull
cd /www/wwwroot/data.mintaservices.com
mkdir -p /root/sauvegarde-data && cp -a . /root/sauvegarde-data/
rm -rf public node_modules package-lock.json yarn.lock script.js server.js1 server.js2 server.js3 server.js4 text_submissions.json metadata.json phrases.json
cp -a /www/wwwroot/mande-ia-v2/data-collections/. .
npm install --omit=dev
npm install-scripts approve better-sqlite3 2>/dev/null || npm approve-scripts better-sqlite3
npm rebuild better-sqlite3
node -e "require('better-sqlite3')(':memory:'); console.log('SQLite OK')"
printf 'PORT=3003\nSESSION_SECRET=%s\nADMIN_TOKEN=%s\nVOTES_REQUIS=2\nOBJECTIF=10000\n' "$(openssl rand -hex 32)" "$(openssl rand -hex 24)" > .env
node scripts/importer-ancien.js /root/sauvegarde-data
```

La dernière commande **vérifie seulement** les anciennes données (textes, voix, phrases) et n'écrit rien. Si les nombres sont justes :

```bash
node scripts/importer-ancien.js /root/sauvegarde-data --ok
chown -R www:www /www/wwwroot/data.mintaservices.com 2>/dev/null; chmod 600 .env
```

**3.** Dans aaPanel, sur `data_mintaservices_com` : **Run opt** reste `node server.js`, **Port** `3003`, **Node** v24, **Pkg Manager** `npm`. Puis **Start**.

**4.** Ouvrez https://data.mintaservices.com.

Tout l'ancien site reste en sécurité dans `/root/sauvegarde-data/`. Les dossiers `uploads/` et `dataset/` restent aussi en place, mais ne sont plus accessibles depuis internet. Les anciennes contributions sont rangées sous « Première collecte » et attendent la validation de la communauté. Pour les marquer directement validées, ajoutez `--valider` à la commande d'import.

Mettre à jour plus tard :

```bash
cd /www/wwwroot/mande-ia-v2 && git pull && cp -a data-collections/. /www/wwwroot/data.mintaservices.com/
cd /www/wwwroot/data.mintaservices.com && npm install --omit=dev
```

Puis **Restart** du projet. Le dossier `data/` et le fichier `.env` ne sont jamais écrasés.

## Texte automatique en bambara

Dans « Ma phrase », la voix devient un texte proposé ; la personne corrige les mots faux et écrit le français. Tout se passe sur le serveur : aucune voix ne part chez un autre service. À installer une seule fois, puis **Restart** du projet :

```bash
cd /www/wwwroot/data.mintaservices.com && node scripts/installer-ecoute.js
```

Le modèle est « Soloni 114M v3 » de RobotsMali (CC BY 4.0), converti en ONNX int8 (131 Mo). Il se trompe sur environ un mot sur trois : la correction humaine est obligatoire. Il est chargé à la première voix et rend sa mémoire (environ 400 Mo) après dix minutes sans demande. Le texte proposé est gardé dans `items.texte_auto`, à côté du texte corrigé `items.bm`. Sans installation, le site marche comme avant.

## E-mail de bienvenue

Il part par Brevo, avec la même clé et le même expéditeur que Mande-IA. Une seule fois, copiez ces deux lignes du `.env` de Mande-IA, puis **Restart** du projet :

```bash
M=/www/wwwroot/mande-ia-v2/.env; D=/www/wwwroot/data.mintaservices.com/.env; sed -i -E '/^(BREVO_API_KEY|MAIL_FROM)=/d' $D; (echo; grep -E '^(BREVO_API_KEY|MAIL_FROM)=' $M) >> $D; grep -oE '^(BREVO_API_KEY|MAIL_FROM)=.' $D | cut -d= -f1
```

Sans ces deux lignes, les comptes se créent normalement et aucun e-mail ne part.
