# Modèle vocal bambara (ONNX int8)

Il transforme une voix bambara en texte proposé sur data.mintaservices.com ; la personne corrige ensuite les mots faux.

- **Auteur du modèle : RobotsMali.** Source : [RobotsMali/soloni-114m-tdt-ctc-v3](https://huggingface.co/RobotsMali/soloni-114m-tdt-ctc-v3), licence [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).
- **Modification par Minta Services :** branche CTC exportée en ONNX puis quantifiée en int8. Aucun réentraînement.
- **Mesure :** 45 phrases de `RobotsMali/nyana-eval`, 34,6 % de mots faux, 18,3 % de lettres fausses.

Le fichier est en deux morceaux (limite de GitHub) : `cat model.int8.onnx.0 model.int8.onnx.1 > model.int8.onnx`. Cette branche ne se fusionne pas dans `main`. `node scripts/installer-ecoute.js` (dossier `data-collections`) fait tout seul le téléchargement.
