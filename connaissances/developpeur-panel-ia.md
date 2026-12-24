---
titre: Construire et déployer une application IA comme Mande-IA (Node.js, aaPanel, Nginx, Ollama)
mots: développeur, developpeur, développer, programmer, programmation, code, coder, node, node.js, nodejs, express, javascript, python, aapanel, panel, nginx, pm2, websocket, sse, streaming, ollama, open webui, openwebui, llm, modèle, api, clé api, env, .env, déployer, déploiement, serveur, vps, github, git, git pull
source: Architecture de Mande-IA, code ouvert sur https://github.com/Professor-minta/Mande-IA
---

## L’architecture de Mande-IA
- Serveur Node.js 20 avec Express (server.js), une seule application sur le port 3001, derrière Nginx sur ia.mintaservices.com.
- Le texte arrive mot par mot grâce au streaming SSE (Server-Sent Events) : la route POST /api/ai/stream envoie des événements start, delta, done, error. Le navigateur les lit avec fetch et response.body.getReader().
- L’appel vocal en direct passe par l’API Realtime d’OpenAI en WebRTC : le serveur crée une clé éphémère (route /api/live/session), le navigateur parle ensuite directement au modèle.
- Les modèles : Claude d’Anthropic pour les réponses, Gemini pour lire les photos et les PDF, et les modèles locaux sous Ollama comme modèles souverains et de secours : professor-minta/mande-ia.v3 (base Llama 3.2 3B, environ 2 Go) et professor-minta/mande-ia.v4 (base Llama 3.1 8B, environ 5 Go, 8 Go de mémoire au minimum).
- Les connaissances vérifiées sont de simples fichiers Markdown dans le dossier connaissances/ : on ajoute un fichier, on redémarre, Mande-IA s’en sert.
- Le choix du modèle au-dessus de la zone de message vient de connectors/modeles.js : chaque entrée a un id, un nom, une description, et des réglages (modèle Claude, longueur, consigne d’agent, local d’abord).

## Les variables du fichier .env (jamais dans Git)
- ANTHROPIC_API_KEY, ANTHROPIC_MODEL, ANTHROPIC_PRO_MODEL (modèle « Mande-IA Pro »), ANTHROPIC_FAST_MODEL (modèle « Rapide »)
- OLLAMA_BASE_URL, OLLAMA_MODEL (le LLM local)
- OPENAI_API_KEY, OPENAI_REALTIME_MODEL (appel en direct)
- GEMINI_API_KEY, GEMINI_VISION_MODEL (photos et PDF)
- DJELIA_API_KEY (voix en bambara)
- SESSION_SECRET, PUBLIC_URL, GOOGLE_CLIENT_ID

## Déployer sur aaPanel, étape par étape
1. Website → Node Project → Add Node Project : dossier /www/wwwroot/mande-ia-v2, commande « node server.js », port 3001, Node 20.
2. Mettre le fichier .env dans le dossier du projet, avec les droits www.
3. Mise à jour : dans le terminal, « cd /www/wwwroot/mande-ia-v2 && git pull --ff-only origin main && chown -R www:www . » (ajouter « npm install » seulement si package.json a changé), puis Restart dans le projet Node.
4. Nginx doit laisser passer le streaming et les WebSockets : proxy_http_version 1.1 ; proxy_set_header Upgrade $http_upgrade ; proxy_set_header Connection "upgrade" ; proxy_buffering off ; proxy_read_timeout 3600s.
5. SSL : Website → le site → SSL → Let’s Encrypt.

## Ollama et Open WebUI
- Ollama fait tourner un modèle sur sa propre machine : « ollama pull llama3.2:3b », « ollama create professor-minta/mande-ia.v3 -f Modelfile », « ollama run professor-minta/mande-ia.v3 » ; pour la v4 : « ollama pull llama3.1:8b », « ollama create professor-minta/mande-ia.v4 -f Modelfile.v4 », « ollama run professor-minta/mande-ia.v4 ».
- Open WebUI est une interface web gratuite et open source pour discuter avec les modèles Ollama, souvent sur http://localhost:8080. On l’installe avec Docker ou pip. Elle est gratuite ; le seul coût est la machine (un VPS de 4 Go de RAM minimum pour un modèle de 3B).
- Pour qu’un modèle Ollama du serveur soit utilisé par Mande-IA : OLLAMA_BASE_URL=http://127.0.0.1:11434 et OLLAMA_MODEL=professor-minta/mande-ia.v3 (ou professor-minta/mande-ia.v4 si le serveur a au moins 8 Go de mémoire), puis redémarrer.

## Bonnes pratiques pour un jeune développeur
- Une fonction = une tâche. Des noms clairs. Pas de clé secrète dans le code.
- Toujours lire le message d’erreur en entier, puis chercher la ligne indiquée.
- Git : « git status », « git add », « git commit -m », « git push » ; une branche par fonctionnalité, puis une pull request.
- Tester sur un vrai téléphone avec un petit réseau : le public de Mande-IA est d’abord mobile.
