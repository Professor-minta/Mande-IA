const fs = require('fs');
const path = require('path');

const { fichesCours } = require('./cours');

const DOSSIER = path.join(__dirname, '..', 'connaissances');
const LIMITE = 12000;
const RELIRE_MS = 60 * 1000;
const CATALOGUE = path.join(__dirname, 'catalogue.json');
const fcfa = (n) => `${Number(n).toLocaleString('fr-FR').replace(/\u202f|\u00a0/g, ' ')} FCFA`;

function ficheCatalogue() {
  let catalogue;
  try { catalogue = JSON.parse(fs.readFileSync(CATALOGUE, 'utf8')); } catch { return null; }
  const lignes = [];
  for (const offre of Object.values(catalogue)) {
    lignes.push(`## ${offre.titre}`, offre.description || '');
    for (const e of offre.extensions || []) lignes.push(`- ${e.id} : ${fcfa(e.prix)} par an`);
    for (const f of offre.formules || []) lignes.push(`- ${f.nom} : ${fcfa(f.prix)} par ${f.periode}`);
  }
  lignes.push('', 'Commande dans Mande-IA, menu « Domaines et serveurs », ou sur https://ia.mintaservices.com/services. Minta Services confirme la disponibilité et le prix sur WhatsApp, puis livre. Paiement par Orange Money, Moov ou Wave.');
  return { titre: 'Prix Minta Services : sites vitrines, domaines, hébergement, VPS et e-mails (FCFA)', corps: lignes.filter((l, i, a) => l || a[i - 1]).join('\n'), mots: ['prix', 'tarif', 'tarifs', 'combien', 'cout', 'coute', 'domaine', 'nom de domaine', 'hebergement', 'heberger', 'vps', 'serveur', 'email', 'e-mail', 'mail pro', 'email pro', 'e-mail professionnel', 'gmail pro', 'google workspace', 'wordpress', '.com', '.ml', '.africa', 'site vitrine', 'site web', 'site internet', 'maquette', 'pack'] };
}

let cache = { lu: 0, fiches: [] };

const simple = (texte) => String(texte || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const echapper = (texte) => texte.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function lireFiche(nom) {
  const brut = fs.readFileSync(path.join(DOSSIER, nom), 'utf8').replace(/\r\n/g, '\n');
  const morceaux = brut.match(/^---\n([\s\S]*?)\n---\n([\s\S]*)$/);
  if (!morceaux) return null;
  const meta = {};
  for (const ligne of morceaux[1].split('\n')) {
    const i = ligne.indexOf(':');
    if (i > 0) meta[ligne.slice(0, i).trim()] = ligne.slice(i + 1).trim();
  }
  const mots = String(meta.mots || '').split(',').map((m) => simple(m).trim()).filter(Boolean);
  if (!mots.length) return null;
  return { titre: meta.titre || nom, corps: morceaux[2].trim(), mots, motifs: mots.map((m) => new RegExp(`(^|[^a-z0-9])${echapper(m)}`)) };
}

function fiches() {
  if (Date.now() - cache.lu < RELIRE_MS) return cache.fiches;
  let liste = [];
  try {
    liste = fs.readdirSync(DOSSIER).filter((nom) => nom.endsWith('.md') && nom !== 'README.md').sort().map((nom) => {
      try { return lireFiche(nom); } catch (erreur) { console.error(`Connaissance ${nom} illisible :`, erreur.message); return null; }
    }).filter(Boolean);
  } catch {}
  const catalogue = ficheCatalogue();
  for (const f of catalogue ? [...fichesCours(), catalogue] : fichesCours()) {
    const mots = f.mots.map((m) => simple(m).trim());
    liste.push({ titre: f.titre, corps: f.corps, mots, motifs: mots.map((m) => new RegExp(`(^|[^a-z0-9])${echapper(m)}`)) });
  }
  cache = { lu: Date.now(), fiches: liste };
  return liste;
}

function connaissancesPour(texte) {
  const cible = simple(texte);
  if (!cible.trim()) return '';
  const trouvees = fiches()
    .map((f) => ({ f, score: f.motifs.reduce((total, motif, i) => total + (motif.test(cible) ? f.mots[i].split(' ').length : 0), 0) }))
    .filter((t) => t.score > 0)
    .sort((a, b) => b.score - a.score);
  if (!trouvees.length) return '';
  const blocs = [];
  let taille = 0;
  for (const { f } of trouvees) {
    const bloc = `### ${f.titre}\n${f.corps}`;
    if (blocs.length && taille + bloc.length > LIMITE) continue;
    blocs.push(bloc.slice(0, LIMITE));
    taille += bloc.length;
  }
  const corps = blocs.join('\n\n');
  return [
    'Dossier vérifié par Minta Services sur le sujet de la question. Appuie-toi d’abord sur lui.',
    'Pour les faits anciens, dis « selon la tradition orale ». N’ajoute aucun fait, aucune date ni aucune citation qui n’y figure pas.',
    corps
  ].join('\n\n');
}

function derniereQuestion(messages) {
  const dernier = [...(messages || [])].reverse().find((m) => m?.role === 'user');
  if (!dernier) return '';
  if (typeof dernier.content === 'string') return dernier.content;
  return (Array.isArray(dernier.content) ? dernier.content : []).filter((b) => b?.type === 'text').map((b) => b.text).join(' ');
}

function dossiersVerifies() {
  return fiches().map((f) => ({ titre: f.titre, corps: f.corps, motifs: f.motifs }));
}

module.exports = { connaissancesPour, derniereQuestion, dossiersVerifies };
