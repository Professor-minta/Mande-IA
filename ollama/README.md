# Mande-IA v3 et v4

L'assistant IA du Mali qui répond en **bambara, français et anglais**, sur ton ordinateur, **sans internet**.
Créé par le Professeur Issa Minta, [Minta Services](https://mintaservices.com), Mali.

Deux versions, choisis selon la mémoire de ton ordinateur :

| Version | Base | Téléchargement | Mémoire de l'ordinateur | Commande |
|---|---|---|---|---|
| **v3**, légère | Llama 3.2 3B | environ 2 Go | 8 Go | `ollama run professor-minta/mande-ia.v3` |
| **v4**, plus forte | Llama 3.1 8B | environ 5 Go | 8 Go au minimum, 16 Go conseillés | `ollama run professor-minta/mande-ia.v4` |

Le modèle se télécharge une seule fois. Ensuite, il marche sans internet.

Fichiers : [Modelfile](Modelfile) (v3) et [Modelfile.v4](Modelfile.v4) (v4).

Ce que sont v3 et v4 : les poids de Meta, sans changement, avec le prompt système de Mande-IA et ses réglages. Elles ne sont pas entraînées sur nos données.

Fenêtre de contexte : 4 096 jetons pour v3, 8 192 pour v4 (réglage `num_ctx`). La page ollama.com de v4 affiche 128K : c'est le maximum du modèle de base Llama 3.1, lu dans son fichier, pas le réglage de Mande-IA. Pour l'augmenter, tape `/set parameter num_ctx 16384` dans `ollama run` ; il faut alors plus de mémoire.

## Ce qu'il fait

- Il répond dans la langue de ton message, avec des mots simples.
- Il comprend les messages écrits vite, sans accents.
- Il dit quand il ne sait pas, au lieu d'inventer.
- La v4 raisonne mieux et donne des réponses plus complètes, mais demande un ordinateur plus puissant.

## Ses limites

- Son bambara progresse encore. Aide-le en partageant des phrases sur [data.mintaservices.com](https://data.mintaservices.com).
- Sans internet, il ne connaît ni l'actualité ni les prix du jour.
- Il peut se tromper : pour la santé, l'argent ou le droit, vérifie auprès d'un professionnel.

## Aller plus loin

- La version en ligne, avec la voix, les photos et les appels : [ia.mintaservices.com](https://ia.mintaservices.com)
- Apprendre à l'installer et à créer ton propre assistant : [Minta Academy, module 8](https://mintaservices.com/academy/08-ollama-mande-ia.html)
- Le code : [github.com/Professor-minta/Mande-IA](https://github.com/Professor-minta/Mande-IA)
- Les fiches Hugging Face : [mande-ia.v3](https://huggingface.co/Professorminta/mande-ia.v3) et [mande-ia.v4](https://huggingface.co/Professorminta/mande-ia.v4)

## English

Mande-IA is an AI assistant from Mali that answers in Bambara, French and English and runs offline on your own computer. Made by Professor Issa Minta, Minta Services.

- **v3** (light): Llama 3.2 3B, about 2 GB download, runs on a computer with 8 GB of RAM. `ollama run professor-minta/mande-ia.v3`
- **v4** (stronger): Llama 3.1 8B, about 5 GB download, 8 GB of RAM minimum, 16 GB recommended. `ollama run professor-minta/mande-ia.v4`

## Licence

**Built with Llama.** Mande-IA v3 is based on Llama 3.2 3B Instruct by Meta and is distributed under the Llama 3.2 Community License. Mande-IA v4 is based on Llama 3.1 8B Instruct by Meta and is distributed under the Llama 3.1 Community License. Each license is included in its model.
