// Installe le texte automatique en bambara dans data/ecoute/, sans toucher aux dépendances du site.
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { Readable } = require('stream');
const { pipeline } = require('stream/promises');
const { DOSSIER } = require('../lib/ecoute');

const SOURCE = process.env.ECOUTE_SOURCE || 'https://raw.githubusercontent.com/Professor-minta/Mande-IA/modele-bambara';
const MORCEAUX = { 'model.int8.onnx': ['model.int8.onnx.0', 'model.int8.onnx.1'] };
const FICHIERS = {
  'tokens.txt': '8b5a83f853b4b622041300128b95b4c3d1aeff7710db4d26cf0cff7e7abac18a',
  'model.int8.onnx': '805d4a9ed3252b2632ed31631027992f4c88d75ba8aa481eabc8e1470c09cd6c',
};
const empreinte = async (fichier) => { const h = crypto.createHash('sha256'); await pipeline(fs.createReadStream(fichier), h); return h.digest('hex'); };

(async () => {
  try { execFileSync('ffmpeg', ['-version'], { stdio: 'ignore' }); } catch { throw new Error('ffmpeg manque. Lancez : apt install -y ffmpeg'); }
  fs.mkdirSync(DOSSIER, { recursive: true });
  for (const [nom, attendu] of Object.entries(FICHIERS)) {
    const cible = path.join(DOSSIER, nom);
    if (fs.existsSync(cible) && await empreinte(cible) === attendu) { console.log(`${nom} : déjà là`); continue; }
    console.log(`${nom} : téléchargement…`);
    const partiel = `${cible}.partiel`;
    fs.rmSync(partiel, { force: true });
    for (const morceau of MORCEAUX[nom] || [nom]) {
      const reponse = await fetch(`${SOURCE}/${morceau}`);
      if (!reponse.ok) throw new Error(`${morceau} : le téléchargement répond ${reponse.status}`);
      await pipeline(Readable.fromWeb(reponse.body), fs.createWriteStream(partiel, { flags: 'a' }));
    }
    if (await empreinte(partiel) !== attendu) { fs.rmSync(partiel); throw new Error(`${nom} : fichier incomplet, relancez la commande`); }
    fs.renameSync(partiel, cible);
  }
  fs.writeFileSync(path.join(DOSSIER, 'package.json'), '{"private":true}\n');
  execFileSync('npm', ['install', '--no-audit', '--no-fund', 'sherpa-onnx-node@2.0.4'], { cwd: DOSSIER, stdio: 'inherit' });
  require(path.join(DOSSIER, 'node_modules', 'sherpa-onnx-node'));
  console.log('Texte automatique installé. Faites Restart du projet.');
})().catch((e) => { console.error(e.message); process.exit(1); });
