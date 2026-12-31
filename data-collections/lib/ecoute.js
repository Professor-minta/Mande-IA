const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { fork } = require('child_process');
const { DATA_DIR } = require('./db');

const DOSSIER = path.join(DATA_DIR, 'ecoute');
const ATTENTE_MAX = 6;
const DELAI_MS = 40000;
const REPOS_MS = 10 * 60 * 1000;

// Le modèle écrit parfois des marques de bruit, comme « <rire> » ou un « > » seul : ce ne sont pas des mots.
const nettoyer = (texte) => String(texte).replace(/<[^<>\s]*>/g, ' ').replace(/[<>_]/g, ' ').replace(/\s+/g, ' ').trim();

// Voix bambara -> texte proposé, sur ce serveur. La mémoire du modèle est rendue après dix minutes sans demande.
function creerEcoute() {
  let moteur = null; let repos = null; let enCours = 0; let file = Promise.resolve();
  const active = () => ['model.int8.onnx', 'tokens.txt', 'node_modules/sherpa-onnx-node/package.json'].every((f) => fs.existsSync(path.join(DOSSIER, f)));
  const arreter = () => { moteur?.kill(); moteur = null; };
  function demarrer() {
    if (moteur) return moteur;
    const m = fork(path.join(__dirname, 'ecoute-moteur.js'), [DOSSIER], { env: { PATH: process.env.PATH }, stdio: ['ignore', 'ignore', 'inherit', 'ipc'] });
    m.setMaxListeners(20);
    m.on('error', () => {});
    m.once('exit', () => { if (moteur === m) moteur = null; });
    moteur = m;
    return m;
  }
  const demander = (fichier) => new Promise((resolve, reject) => {
    const id = crypto.randomUUID(); const m = demarrer();
    const finir = (suite, valeur) => { clearTimeout(delai); m.off('message', recu); m.off('exit', perdu); suite(valeur); };
    const recu = (r) => { if (r.id === id) r.erreur ? finir(reject, new Error(r.erreur)) : finir(resolve, r.texte); };
    const perdu = () => finir(reject, new Error('moteur arrêté'));
    const delai = setTimeout(() => { arreter(); finir(reject, new Error('délai dépassé')); }, DELAI_MS);
    m.on('message', recu); m.once('exit', perdu);
    m.send({ id, fichier }, (e) => { if (e) finir(reject, e); });
  });
  async function traiter(son) {
    clearTimeout(repos);
    const fichier = path.join(os.tmpdir(), `ecoute-${crypto.randomBytes(9).toString('hex')}`);
    try { await fs.promises.writeFile(fichier, son, { mode: 0o600 }); return nettoyer(await demander(fichier)); }
    finally { await fs.promises.rm(fichier, { force: true }); repos = setTimeout(arreter, REPOS_MS); repos.unref(); }
  }
  // Une voix à la fois : les deux processeurs restent disponibles pour les autres sites.
  function transcrire(son) {
    if (enCours >= ATTENTE_MAX) return Promise.reject(new Error('file pleine'));
    enCours += 1;
    const travail = file.then(() => traiter(son));
    file = travail.catch(() => {}).then(() => { enCours -= 1; });
    return travail;
  }
  return { active, transcrire };
}

module.exports = { creerEcoute, nettoyer, DOSSIER };
