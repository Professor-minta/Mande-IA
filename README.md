# Mande-IA

**Mande-IA is an AI assistant for Bambara speakers in Mali. It answers in Bambara, French and English, on the web, on WhatsApp and offline with Ollama.**

Built by Professor Issa Minta ([Minta Services](https://mintaservices.com)), Mali.

| | |
|---|---|
| Try it online | [ia.mintaservices.com](https://ia.mintaservices.com) |
| Try it in your browser | [Mande-IA Chat on Hugging Face](https://huggingface.co/spaces/Professorminta/mande-ia-chat) |
| WhatsApp | +223 77 29 52 59 |
| Run it offline, light (v3) | `ollama run professor-minta/mande-ia.v3` (Llama 3.2 3B, about 2 GB download, computer with 8 GB RAM) ([model card](https://huggingface.co/Professorminta/mande-ia.v3)) |
| Run it offline, stronger (v4) | `ollama run professor-minta/mande-ia.v4` (Llama 3.1 8B, about 5 GB download, 8 GB RAM minimum, 16 GB recommended) ([model card](https://huggingface.co/Professorminta/mande-ia.v4)) |
| Open Bambara dataset | [Professorminta/mande-ia-bambara-lexicon](https://huggingface.co/datasets/Professorminta/mande-ia-bambara-lexicon) |
| Community data collection | [data.mintaservices.com](https://data.mintaservices.com) (voice and text, validated by speakers) |
| Bambara evaluation | [evaluation/](evaluation/README.md) (method and tools ready, no results published yet) |
| Experimental v5 training | [entrainement/](entrainement/README.md) (LoRA on Llama 3.2 3B, Google Colab; not released) |

## Model versions

| Version | Status | What it is |
|---|---|---|
| **v3** | Released on Ollama | Llama 3.2 3B Instruct (Meta) with a Mande-IA system prompt and generation settings (temperature 0.5, 4,096-token context). Meta's weights, unchanged: no fine-tuning. |
| **v4** | Released on Ollama | Llama 3.1 8B Instruct (Meta) with a Mande-IA system prompt and generation settings (temperature 0.5, 8,192-token context, repeat penalty 1.1). Meta's weights, unchanged: no fine-tuning. |
| **v5** | Experiment, not released | LoRA fine-tuning of Llama 3.2 3B on Google Colab ([entrainement/](entrainement/README.md)). It will be published only if it scores better than v3 on the [evaluation](evaluation/README.md). |

No quantitative evaluation of any version has been published yet.

## Quick start for developers

Requirements: Node.js 20 or newer. Ollama is optional (offline model).

```bash
git clone https://github.com/Professor-minta/Mande-IA.git
cd Mande-IA
cp .env.example .env
npm install
npm start
```

Then open [http://localhost:3001](http://localhost:3001).

The minimum `.env` for a local test is `ANTHROPIC_API_KEY` and `SESSION_SECRET` (create one with `openssl rand -hex 32`). Check your keys without printing them with `npm run check-keys`. Never commit `.env`: see [SECURITY.md](SECURITY.md).

| Variable | Used for |
|---|---|
| `ANTHROPIC_API_KEY` | Chat answers (Claude) |
| `SESSION_SECRET` | User sessions |
| `GEMINI_API_KEY`, `GEMINI_VISION_MODEL` | Reading photos and PDFs |
| `OPENAI_API_KEY`, `OPENAI_REALTIME_MODEL` | Live voice call, French and English voices |
| `DJELIA_API_KEY` | Bambara voice and dictation |
| `OLLAMA_API_URL`, `OLLAMA_MODEL` | Local fallback model (leave empty without Ollama) |
| `WHATSAPP_*`, `META_*` | WhatsApp connector |

All variables are listed in [`.env.example`](.env.example).

## How the code is organised

| Path | What it holds |
|---|---|
| `server.js` | Express server: chat streaming, files, voice, live call, accounts |
| `connectors/` | One module per feature: WhatsApp, Gmail, Drive, payments, scene agents, knowledge files, statistics |
| `public/` | The web app (PWA): `index.html`, `app.js`, `style.css`, service worker |
| `connaissances/` | Verified knowledge files (Markdown) given to the model when a question matches |
| `ollama/` | Modelfiles of the released offline models v3 and v4 |
| `evaluation/` | Bambara evaluation method, questions and scripts |
| `entrainement/` | Experimental v5 training notebook (not released) |
| `data-collections/` | The community voice and text collection site, data.mintaservices.com |

## Contributing

- Read [CONTRIBUTING.md](CONTRIBUTING.md) and the [Code of Conduct](CODE_OF_CONDUCT.md).
- Start with an issue labelled [good first issue](https://github.com/Professor-minta/Mande-IA/labels/good%20first%20issue).
- See where the project is going in the [roadmap](ROADMAP.md).
- Security problems: follow [SECURITY.md](SECURITY.md), not a public issue.

**Looking for collaborators** in Bambara and African-language AI: data, evaluation, training or deployment. Contact: issa@mintaservices.com

*The detailed documentation below is in French. Ask in an issue if you need a part of it in English.*

---

**Assistant IA centré sur le Bambara – Mali**

Par **Minta Services**, Mali 🇲🇱

> Discutez en Bambara, Français ou Anglais.  
> Réponses en direct • Photos et PDF • Voix bambara • Appel vocal en direct • Appels vers vos contacts • WhatsApp

**Démo en ligne** → [ia.mintaservices.com](https://ia.mintaservices.com)

---

## Contacts officiels

| Canal                    | Lien                                      |
|--------------------------|-------------------------------------------|
| **Email**                | issa@mintaservices.com                    |
| **WhatsApp et téléphone** | +223 77 29 52 59                         |
| **Site web**             | [mintaservices.com](https://mintaservices.com) |
| **Plateforme IA**        | [ia.mintaservices.com](https://ia.mintaservices.com) |
| **Collecte de données**  | [data.mintaservices.com](https://data.mintaservices.com) |
| **GitHub**               | [github.com/Professor-minta](https://github.com/Professor-minta) |

---

## Fonctionnalités

- Conversations en **Bambara, Français et Anglais**, avec des réponses qui s'écrivent au fur et à mesure
- **Photos et PDF** analysés (Gemini, avec Claude en relais)
- **Écouter les réponses** : voix bambara avec Djelia, voix naturelle en français et en anglais
- **Dictée** au micro
- **Appel vocal en direct** (OpenAI Realtime, WebRTC) : 3 minutes en gratuit, 15 minutes en Pro
- **Appeler un contact** : « Appelle Mamadou » ou « Mamadou wele », écrit ou dit au micro ou pendant l'appel en direct, ouvre le téléphone avec le bon numéro (contacts gardés sur l'appareil, import depuis le téléphone sur Android, raccourci « Appeler » sur l'icône)
- **Installation** sur l'écran d'accueil proposée à la première visite (Android, et explications pour iPhone)
- Mode invité, comptes et conversations sauvegardées
- Limite gratuite de 5 questions par jour
- **Nouveautés** affichées dans l'application après chaque mise à jour
- Modèle local **Ollama** en secours si Claude ne répond pas
- **WhatsApp** : carte d'accueil, menu de 10 sujets
- **Mande-IA Pro** : paiement Orange Money, Moov Money ou Wave, validé à la main pour l'instant
- Génération d'images (bientôt)

---

## Pourquoi Mande-IA ?

Beaucoup de personnes au Mali et en Afrique de l'Ouest préfèrent s'exprimer dans les langues locales.  
Mande-IA est conçu pour rendre l'intelligence artificielle accessible **en Bambara**, avec la communauté.

Les réponses actuelles ne prétendent pas être parfaites.  
L'objectif est de construire une ressource linguistique solide, revue et utile.

---

## Démarrage rapide

Il faut Node.js 20 ou plus récent.

```bash
git clone https://github.com/Professor-minta/Mande-IA.git
cd Mande-IA
cp .env.example .env
npm install
npm start
```

Ouvrez ensuite [http://localhost:3001](http://localhost:3001).

Remplissez au minimum `ANTHROPIC_API_KEY` et `SESSION_SECRET` dans `.env`. Pour créer un `SESSION_SECRET` :

```bash
openssl rand -hex 32
```

Vérifiez vos clés sans les afficher :

```bash
npm run check-keys
```

---

## Variables d'environnement

Toutes les variables sont listées dans [`.env.example`](.env.example).

| Variable | Sert à |
|---|---|
| `ANTHROPIC_API_KEY` | Réponses de Mande-IA (Claude) |
| `SESSION_SECRET` | Protéger les comptes des utilisateurs |
| `GEMINI_API_KEY`, `GEMINI_VISION_MODEL` | Analyse des photos et des PDF |
| `OPENAI_API_KEY`, `OPENAI_REALTIME_MODEL` | Appel en direct et voix française et anglaise |
| `OPENAI_TTS_MODEL`, `OPENAI_TTS_VOICE` | Bouton « Écouter » en français et en anglais (`gpt-audio-1.5`, voix `cedar`) |
| `DJELIA_API_KEY` | Voix et dictée en bambara |
| `OLLAMA_API_URL`, `OLLAMA_MODEL` | Modèle local de secours (laisser vide sans Ollama) |
| `WHATSAPP_*`, `META_*` | Connecteur WhatsApp |
| `PAIEMENT_PROVIDER`, `PAYDUNYA_*`, `CINETPAY_*` | Paiement de Mande-IA Pro (voir ci-dessous) |
| `DEMO_JOURS` | Durée de vie d'une maquette de prospection, en jours (14 par défaut) |
| `DEMOS_URL` | Adresse à part des maquettes, ex. `https://demo.mintaservices.com` : chaque maquette est sur `/nom-ville`. Vide = `nom-ville.mintaservices.com` |

Le fichier `.env` ne doit **jamais** être envoyé sur GitHub. Voir [SECURITY.md](SECURITY.md).

---

## Chat et API séparés

| Route | Rôle |
|---|---|
| `/app` | Le chat Mande-IA (même interface que `/`, adresse à partager) |
| `/api` | Documentation de l'API, création et révocation des clés, essai en direct |
| `/api/v1/chat/completions` | Réponse de Mande-IA, format OpenAI, `"stream": true` pour le mot à mot |
| `/api/v1/models` | Modèles accessibles à la clé |
| `/api/v1/usage` | Quota du jour |

Les clés (`mia_…`) sont créées par chaque utilisateur connecté sur `/api`, 5 au plus. Seule leur empreinte SHA-256 est gardée dans la table `api_keys`. L'API partage le quota du jour du compte (gratuit ou Pro) et limite chaque clé à 20 requêtes par minute. Le SDK OpenAI fonctionne avec `baseURL: 'https://ia.mintaservices.com/api/v1'`.

---

## Mise en production (aaPanel)

Mande-IA tourne comme **Node.js Project** dans aaPanel (Website → Node.js Project). Réglages du projet :

| Champ | Valeur |
|---|---|
| Path | `/www/wwwroot/mande-ia-v2` |
| Run opt | `start` (lance `node server.js`) |
| Port | `3001` |
| User | `www` |
| Node version | celle qui a installé `node_modules` |

Un seul gestionnaire à la fois : si Mande-IA tourne dans aaPanel, il ne doit pas tourner aussi avec PM2. Sinon le port 3001 est déjà pris et l'un des deux s'arrête. `ecosystem.config.js` sert seulement si vous choisissez PM2 à la place d'aaPanel.

Après un changement de version de Node, réinstallez les modules : supprimez `node_modules`, puis onglet **Module** du projet → installation en un clic.

Mettre à jour après un changement sur GitHub :

```bash
cd /www/wwwroot/mande-ia-v2 && git pull --ff-only origin main && chown -R www:www .
```

Puis **Restart** dans aaPanel. En cas de problème, regardez l'onglet **Project log**.

---

## Prospection « Show & Tell » (maquettes pour les entreprises)

Page réservée au compte administrateur : `https://ia.mintaservices.com/admin/prospects`.

1. Chercher un secteur et une ville sur Google Maps ou Facebook (boutons de la page), retenir une entreprise sans site.
2. Remplir le formulaire (nom, ville, WhatsApp du gérant, services, texte de leur page, logo et jusqu'à 5 photos réduites dans le navigateur). Mande-IA écrit la maquette sur `https://demo.mintaservices.com/nom-ville` (avec `DEMOS_URL`) ou sinon `nom-ville.mintaservices.com`.
3. « Envoyer sur WhatsApp » ouvre WhatsApp avec le message prêt (vous l'envoyez vous-même) et passe le prospect en « Lien envoyé ».
4. Le compteur de visites montre si le gérant a ouvert le lien (les aperçus WhatsApp, les robots et vos propres ouvertures `?apercu` ne comptent pas).
5. « Devient client » retire le bandeau, arrête l'expiration, relie si besoin son propre domaine et transfère le site sur son compte Mande-IA.

La maquette porte un bandeau « Site préparé par Minta Services · Déjà prérempli · 100 % modifiable · Non publié sans votre accord », n'est pas indexée par Google (`noindex`) et expire après `DEMO_JOURS` jours (14 par défaut, bouton « Prolonger »). Une maquette refusée ou expirée affiche une page « Cette maquette a expiré ».

Adresse à part pour les maquettes (`DEMOS_URL=https://demo.mintaservices.com`) : un enregistrement A `demo` chez Namecheap vers le serveur, un site `demo.mintaservices.com` dans aaPanel en reverse proxy vers `http://127.0.0.1:3001` (en gardant l'en-tête `Host`) avec Let's Encrypt normal, puis **Restart** du projet Node dans aaPanel. Un seul certificat sert toutes les maquettes, aucun réglage par prospect. La racine `demo.mintaservices.com` renvoie vers `mintaservices.com`, et une maquette devenue site client redirige vers son adresse définitive.

Domaine propre d'un client (`hotel-djoliba.com`) : créez le site dans aaPanel avec le domaine et `www`, mettez un reverse proxy vers `http://127.0.0.1:3001` en gardant l'en-tête `Host`, activez Let's Encrypt, puis seulement « Devient client » avec ce domaine. L'ancienne adresse `.mintaservices.com` redirige alors vers le domaine.

## Developer Dashboard

`mintaservices.com/developers/dashboard` (page dans le dépôt Minta-services) utilise les routes `/api/developers/*` de ce serveur (`connectors/developpeurs.js`). Le parcours : compte (e-mail et téléphone), profil, puis 4 500 FCFA une seule fois. Sans paiement confirmé, le serveur refuse toutes les données de l'espace.

- **Compte admin** : l'e-mail de `PAIEMENT_ADMIN` entre sans payer, publie les annonces, gère les projets, scanne les cartes et supprime un membre. Un paiement manuel se valide sur `/admin/paiements`.
- **Carte** : 7 chiffres et un QR code `MSD-1234567`, sans téléphone ni e-mail.
- **Membres** : chacun voit les autres et qui est en ligne (activité depuis moins de 5 minutes). Le téléphone et l'e-mail ne sont envoyés qu'à l'admin.
- **E-mails** : bienvenue à la création du compte, puis accès ouvert après le paiement, par Brevo.
- `DEVELOPPEURS_URL` change l'adresse de retour après paiement (facultatif).

## Livre d'architecture

`mintaservices.com/developers/livre` (dépôt Minta-services) vend le livre PDF, 30 000 FCFA une seule fois (`LIVRE_PRIX`). Un compte Mande-IA suffit.

- **Le PDF n'est jamais dans ce dépôt ni dans `public/`.** Le compte admin l'envoie depuis la page du livre. Il est gardé dans `data/livre/livre.pdf` et servi par `/api/livre/pdf` aux comptes qui ont payé.
- **La vente est fermée au départ.** L'admin relit le livre, puis touche « Mettre en vente ».
- **Lecture en ligne** : `/livre/lire`, avec pdf.js 6.5.438 (Apache 2.0) dans `public/livre/`. Le fichier arrive par morceaux.
- Un paiement manuel se valide sur `/admin/paiements`. Le lecteur reçoit un e-mail par Brevo.

## Mande-IA Pro et paiement

| Formule | Prix | Durée | Appels en direct |
|---|---|---|---|
| Gratuit | 0 | chaque jour | 1 appel de 3 min par jour |
| Pro Semaine | 1 000 FCFA | 7 jours | 15 min |
| Pro Mois | 3 000 FCFA | 30 jours | 1 h |
| Pro 3 mois | 8 000 FCFA | 90 jours | 3 h |

Pro : questions illimitées (100 par jour au plus), appels de 15 minutes au plus. Pas de renouvellement automatique.

1. Dans `.env` : `PAIEMENT_PROVIDER=paydunya`, les trois clés `PAYDUNYA_*` et `PAYDUNYA_MODE=test` pour essayer sans argent réel.
2. **Restart** dans aaPanel. Le journal affiche `Paiement : paydunya (mode test).`
3. Testez un achat, puis passez `PAYDUNYA_MODE=live` et **Restart**.

Le prestataire prévient Mande-IA sur `https://ia.mintaservices.com/api/paiement/webhook`. Mande-IA revérifie chaque paiement directement auprès du prestataire avant d'activer Pro.

Entreprises, écoles ou activation à la main (le compte doit exister) :

```bash
cd /www/wwwroot/mande-ia-v2
sudo -u www node scripts/pro.js activer ecole@exemple.com 90 180   # 90 jours, 180 min d'appel
sudo -u www node scripts/pro.js voir ecole@exemple.com
sudo -u www node scripts/pro.js paiements                          # 30 derniers paiements et total
```

## WhatsApp

Le connecteur répond sur WhatsApp avec un menu de 10 sujets, l'indicateur « en train d'écrire » et des réponses envoyées paragraphe par paragraphe. Il répond toujours depuis le numéro qui a reçu le message.

Callback URL chez Meta : `https://ia.mintaservices.com/whatsapp/webhook` (`/api/whatsapp/webhook` marche aussi).

```bash
node scripts/whatsapp.js diagnostic       # vérifie le jeton, le numéro, l'abonnement et le webhook
node scripts/whatsapp.js configurer       # abonne l'app, met à jour le profil, la photo et les suggestions
node scripts/whatsapp.js enregistrer PIN  # active le numéro sur Cloud API (PIN à 6 chiffres)
node scripts/whatsapp.js test             # simule un message « menu » depuis WHATSAPP_TEST_RECIPIENT
```

---

## Mode scène (démonstrations en public)

`https://ia.mintaservices.com/scene` affiche Mande-IA en grand, pour un projecteur ou un écran d'ordinateur. Au centre, Mande-IA réagit à la voix. Autour, ses 13 agents spécialistes : Stratège, Historien, Chercheur, Bambara, Formateur, Tech, Marketing, Finance, Rédacteur, Agriculture, Développeur, Sites web et Données.

Pendant l'appel en direct, Mande-IA choisit l'agent adapté et lui confie la tâche avec l'outil `consulter_agent`. Le serveur fait travailler cet agent (Claude, avec son propre rôle, `connectors/scene.js`), puis Mande-IA lit sa réponse à voix haute. À l'écran, le public voit l'agent s'allumer, le journal des agents se remplir, et le texte de l'instruction et de la réponse.

- `/agentconnector` : interface immersive du propriétaire (clap, grande tête 3D). Les autres comptes n'y ont pas accès.
- `/tableau` : le tableau de bord du propriétaire. Une seule page pour Mande-IA, le Developer Dashboard, Data-Collections, les sites et les réseaux : problèmes à corriger avec la commande à copier, chiffres, comptes créés, versions installées comparées à GitHub, tous les liens d'administration. `/tableau/data` ouvre l'admin de Data sans retaper le code, si `DATA_ADMIN_TOKEN` est réglé.
- `/diagnostic` : état de TikTok, Meta, WhatsApp, Gmail et Drive, avec la marche à suivre en cas de panne (propriétaire seulement). Une seule connexion : `/diagnostic/tiktok`, `/meta`, `/whatsapp`, `/gmail` ou `/drive`.
- Réservé aux comptes Pro : connectez-vous sur ia.mintaservices.com avec un compte Pro, puis ouvrez `/scene` dans le même navigateur. Pour activer Pro sur votre compte : `sudo -u www node scripts/pro.js activer EMAIL JOURS MINUTES`.
- Touches : **Espace** pour démarrer ou raccrocher, **M** pour couper le micro, **F** pour le plein écran.
- Un appel dure 15 minutes au plus. Relancez pour continuer.

### Explorateur, projection, sites en direct et chat écrit

- **Explorateur local** (colonne de gauche) : « Dossier » ouvre un dossier ou un disque de l'ordinateur qui projette (Chrome et Edge ; ailleurs, le navigateur demande de choisir un dossier), « Fichiers » ouvre des fichiers, « Caméra » projette la webcam. Tout se passe dans le navigateur : rien ne quitte l'ordinateur sans « Analyser ». Les fichiers cachés et secrets (`.env`, clés) et les dossiers `node_modules`/`.git` sont masqués. On peut aussi glisser un fichier sur la scène.
- **Projection** : photo, vidéo, audio, PDF ou code s'affichent au centre. « Analyser avec Mande-IA » envoie la photo, le PDF ou l'image actuelle de la vidéo ou de la caméra à `/api/ai/stream` (Gemini, sinon Claude) et la réponse s'écrit mot à mot. Pendant l'appel, le bouton demande à la voix d'expliquer l'écran, et Mande-IA peut le faire tout seul avec l'outil `regarder_projection` (« Qu'est-ce que tu vois ? »).
- **Agent Développeur** : son explication est lue, son code s'affiche à l'écran ligne par ligne.
- **Agent Sites web** + outil `creer_site_vitrine` : « Crée un site pour la boutique d'Awa » crée un vrai site avec le créateur de sites (compte de la personne connectée), montre sa construction puis l'aperçu, et Mande-IA annonce l'adresse nom.mintaservices.com.
- **Agent Données** : explique la collecte et la valeur des données (`connaissances/valeur-des-donnees.md`) et affiche les vrais chiffres de Data-Collections, lus sur `DATA_COLLECTIONS_URL` (par défaut `http://127.0.0.1:3003`).
- **Chat écrit** : le champ sous la transcription envoie une question tapée. Pendant l'appel, Mande-IA y répond à voix haute ; sans appel, la réponse s'écrit mot à mot dans la projection.

### Enregistrer dans Google Drive

Le propriétaire (`DRIVE_PROPRIETAIRE`) relie son Google Drive une fois, dans **Paramètres → Google Drive**. Ensuite :

- dans le chat, un bouton **Drive** apparaît sous chaque réponse et l'enregistre comme document Google Docs ;
- dans le mode scène, il suffit de dire « Enregistre ça dans mon Drive » : Mande-IA appelle l'outil `enregistrer_dans_drive` et le journal affiche le document créé.
- dans le mode scène, « Qu'est-ce qu'il y a dans mon Drive ? » ou « Lis-moi le document Kurukan Fuga » : Mande-IA appelle l'outil `consulter_drive`, qui liste les documents du dossier ou lit celui dont le titre correspond.
- les dossiers vérifiés de `connaissances/` (Kurukan Fuga, Mansa Moussa…) sont copiés automatiquement dans le dossier Drive, sous le nom « Dossier vérifié : … », pour que Mande-IA puisse les lire à voix haute.

Les documents vont dans le dossier `DRIVE_DOSSIER` (« Mande-IA Agents » par défaut). Mande-IA ne voit que les fichiers qu'il a créés (accès `drive.file`). Le jeton de Google est chiffré dans la base. **Paramètres → Google Drive** permet aussi de délier le Drive, ce qui révoque l'accès. Les autres comptes ne voient ni le bouton ni l'outil.

Mise en place, une seule fois, dans [Google Cloud Console](https://console.cloud.google.com) :

1. Créez un projet « Mande-IA », puis activez **Google Drive API**.
2. **Écran de consentement OAuth** : type Externe, nom « Mande-IA », votre e-mail, champ d'application `.../auth/drive.file`. Cliquez sur **Publier l'application**. En mode Test, Google coupe l'accès au bout de 7 jours.
3. **Identifiants → Créer → ID client OAuth → Application Web**, avec l'URI de redirection `https://ia.mintaservices.com/api/drive/retour`.
4. Copiez l'ID client et le code secret dans `.env` (`GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`), réglez `DRIVE_PROPRIETAIRE`, puis redémarrez Mande-IA.

En cas de problème, connectez-vous à Mande-IA avec le compte propriétaire et ouvrez `https://ia.mintaservices.com/api/drive/diagnostic`. La page vérifie chaque étape (variables `.env`, compte, liaison, dossier) et affiche la dernière erreur renvoyée par Google, sans jamais montrer de clé.

### Les dossiers vérifiés (`connaissances/`)

Chaque fichier Markdown de `connaissances/` est un dossier vérifié : Kurukan Fuga, par exemple. Quand une question contient l'un de ses mots-clés, Mande-IA le reçoit avant de répondre : dans le chat, sur WhatsApp et chez les agents du mode scène. Il s'appuie dessus, dit « selon la tradition orale » pour les faits anciens, et n'ajoute rien qui n'y figure pas. Pour en ajouter un, suivez `connaissances/README.md`. Le serveur relit le dossier chaque minute, sans redémarrage.

---

## Entraîner le modèle local

Le dossier [`entrainement/`](entrainement/README.md) entraîne Mande-IA v5 (base Llama 3.2 3B, comme v3) sur Google Colab, avec l'identité de Mande-IA, les phrases validées de Data-Collections et le corpus Bayelemabaga. Il produit un adaptateur pour Ollama et un examen à noter. Built with Llama.

---

## Sauvegardes

`scripts/sauvegarde.sh` copie chaque nuit les bases de Mande-IA (`data/mande-ia.db`) et de Data-Collections (`data/data.db`), ainsi que les deux fichiers `.env`. Les bases sont copiées proprement, même pendant que les sites tournent. Le script range une archive dans `/root/sauvegardes`, où il garde les 7 dernières. Si Google Drive est relié, il envoie aussi l'archive et les nouvelles voix, chiffrées, dans le dossier `MintaServices-sauvegardes`, et y garde 60 jours d'archives.

**Relier Google Drive, une seule fois :**

1. Sur l'ordinateur, dans PowerShell :
   ```powershell
   winget install Rclone.Rclone
   rclone authorize "drive" "eyJzY29wZSI6ImRyaXZlLmZpbGUifQ"
   ```
   Le navigateur s'ouvre : choisissez le compte Google, puis autorisez. PowerShell affiche ensuite un jeton entre deux flèches. C'est la ligne qui commence par `{`.
2. Sur le serveur, en root :
   ```bash
   apt install -y rclone
   bash /www/wwwroot/mande-ia-v2/scripts/sauvegarde-drive.sh
   ```
   Collez le jeton, puis choisissez le mot de passe des sauvegardes. Gardez ce mot de passe dans un gestionnaire de mots de passe : sans lui, les sauvegardes ne peuvent pas être ouvertes.
3. Dans aaPanel, allez dans **Cron**, puis **Add Task** : type **Shell Script**, tous les jours à 3 h 30, avec la commande `bash /www/wwwroot/mande-ia-v2/scripts/sauvegarde.sh`.

**Restaurer :**

```bash
rclone copy sauvegarde:bases/minta-AAAA-MM-JJ.tar.gz /root/restauration/
tar -xzf /root/restauration/minta-AAAA-MM-JJ.tar.gz -C /root/restauration/
rclone copy sauvegarde:voix /root/restauration/voix
```

---

## Structure du projet

```
server.js               Serveur Express : discussion, fichiers, voix, appel, WhatsApp
ecosystem.config.js     Configuration PM2 (seulement si PM2 remplace aaPanel)
verifier-cles.js        Vérifie les clés API sans les afficher
scripts/                whatsapp.js (diagnostic et configuration), pro.js, sauvegarde.sh, sauvegarde-drive.sh, nettoyer-serveur.sh
chats/, connectors/     Connecteur WhatsApp (connectors/whatsapp.js) et logique multi-agents
public/                 Application web (PWA)
  index.html, app.js, style.css
  nouveautes.json       Nouveautés affichées aux utilisateurs
  service-worker.js     Mode hors ligne et cache
  bambara-demo.js       Phrases trilingues { category, bm, fr, en }
Bambara Dataset/        Données de phrases en bambara
```

---

## Contribuer

Les corrections de phrases en bambara sont les bienvenues. Voir [CONTRIBUTING.md](CONTRIBUTING.md).

## Licence

[MIT](LICENSE) © 2026 Issa Minta, Minta Services
