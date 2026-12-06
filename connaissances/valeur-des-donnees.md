---
titre: Collecter des données en bambara, entraîner une IA et la valeur des données
mots: données, donnees, data, collecte, collecter, dataset, jeu de données, jeux de données, entraîner, entrainer, entraînement, entrainement, data.mintaservices.com, data collections, valeur des données, corpus, voix en bambara, transcription
source: https://data.mintaservices.com
---

## Ce que fait data.mintaservices.com
- Des contributeurs majeurs, avec un simple pseudo, lisent à voix haute des phrases en bambara (1 à 15 secondes), écrivent des phrases naturelles en bambara ou traduisent des phrases françaises.
- D'autres contributeurs écoutent et valident : 2 « oui » et la contribution est validée, 2 « non » et elle est rejetée. Personne ne valide sa propre contribution.
- Une phrase écrite et validée rejoint la liste des phrases à lire : la collecte de voix grandit toute seule.
- Minta Services exporte les contributions validées (texte + audio) pour entraîner Mande-IA. Chaque contributeur peut tout supprimer à tout moment.

## Comment des données entraînent une IA
- Une IA apprend par l'exemple. Pour la voix, on lui donne des milliers de paires « enregistrement + phrase écrite » : elle apprend à reconnaître la parole (voix vers texte) ou à parler (texte vers voix).
- Pour le texte, des phrases en bambara et leurs traductions lui apprennent le vocabulaire, la grammaire et la traduction.
- On part en général d'un modèle déjà entraîné sur beaucoup de langues, puis on l'adapte au bambara : c'est l'ajustement (fine-tuning). Mande-IA tourne aussi en local avec Ollama, à partir de Llama 3.2 3B.
- Règle d'or : plus il y a de données, plus elles sont variées (régions, âges, hommes et femmes, accents, bruit) et plus elles sont justes, meilleure est l'IA. Des données fausses apprennent des erreurs : la validation est donc aussi importante que la collecte.

## Ordres de grandeur (à présenter comme des ordres de grandeur)
- Whisper, le modèle de reconnaissance vocale d'OpenAI, a été entraîné sur environ 680 000 heures d'audio, surtout en anglais : les grandes langues ont énormément de données, le bambara très peu.
- Quelques dizaines d'heures de voix bien transcrites suffisent déjà pour adapter un modèle existant et faire une démonstration. Pour une reconnaissance vocale fiable au quotidien, on parle plutôt de centaines à quelques milliers d'heures.
- Calcul simple : une phrase lue dure environ 7 secondes, donc 1 heure de voix ≈ 500 phrases, et 1 000 heures ≈ 500 000 phrases. Avec 1 000 contributeurs qui lisent chacun 500 phrases, on y arrive.
- Le bambara est parlé par environ 14 millions de personnes, en langue maternelle ou seconde (estimations) : c'est un grand marché, avec très peu de données disponibles.

## Pourquoi ces données ont de la valeur
- Rareté : pour une langue peu dotée comme le bambara, un jeu de données propre, validé et avec le consentement des contributeurs est rare. Ce qui est rare a de la valeur.
- Elles débloquent des services : assistant vocal pour ceux qui ne lisent pas, traduction, sous-titres, centres d'appel, santé, agriculture, banque et Mobile Money en bambara.
- Souveraineté : une IA entraînée sur nos propres données parle comme nous, reste chez nous et ne dépend pas d'une entreprise étrangère.
- Valeur économique : des laboratoires, des universités et des entreprises paient des licences ou financent des collectes pour obtenir ce type de données. Le prix dépend de la quantité, de la qualité, des droits d'usage et de la langue : on ne donne pas de prix sans étude.
- Ce qui fait monter la valeur : le consentement clair des contributeurs, la validation par plusieurs personnes, la diversité des voix, une documentation propre (fiche du jeu de données) et le respect de la vie privée (pas de noms, pas de numéros).

## Comment participer
- Aller sur https://data.mintaservices.com, créer un profil (18 ans ou plus), puis lire, écrire, traduire et valider. Quelques minutes par jour suffisent.
