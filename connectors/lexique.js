const fs = require('fs');
const path = require('path');

const FICHIER = path.join(__dirname, '..', 'connaissances', 'bambara-lexique.json');
const RELIRE_MS = 60 * 1000;
const MAX = 12;
const DECLENCHEURS = /(bambara|bamanankan|bamana|traduis|tradui|traduction|translate|translation|comment (on )?dit|comment dire|en bm\b)/;
const VIDES = new Set('les des une est que qui pour avec dans sur pas mon ton son mes tes ses nous vous ils elle the and you are for with this that what how can cela ceci tres plus moi toi lui ici veux veut vais faire fais peux peut bambara bamanankan bamana traduis traduire traduction translate translation comment dit dire phrase phrases mot mots francais anglais english french say'.split(' '));

let cache = { lu: 0, entrees: [] };

const simple = (texte) => String(texte || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[’']/g, ' ');
const mots = (texte) => new Set(simple(texte).split(/[^a-z0-9ɛɔɲŋ]+/).filter((m) => m.length > 2 && !VIDES.has(m)));

function entrees() {
  if (Date.now() - cache.lu < RELIRE_MS) return cache.entrees;
  let liste = [];
  try {
    liste = JSON.parse(fs.readFileSync(FICHIER, 'utf8'))
      .filter((e) => e && e.bm && (e.fr || e.en))
      .map((e) => ({ ...e, mots: mots(`${e.fr || ''} ${e.en || ''} ${e.bm}`) }));
  } catch (erreur) {
    if (erreur.code !== 'ENOENT') console.error('Lexique bambara illisible :', erreur.message);
  }
  const frequence = new Map();
  for (const e of liste) for (const m of e.mots) frequence.set(m, (frequence.get(m) || 0) + 1);
  for (const e of liste) e.poids = new Map([...e.mots].map((m) => [m, 1 / frequence.get(m)]));
  cache = { lu: Date.now(), entrees: liste };
  return liste;
}

const THEMES = [
  ['jours', /\b(jours?|semaine|week|days?|lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche)\b/],
  ['mois', /\b(mois|months?|annee|calendrier|janvier|fevrier|mars|avril|mai|juin|juillet|aout|septembre|octobre|novembre|decembre)\b/],
  ['nombres', /\b(nombres?|chiffres?|compter|numbers?|count)\b/],
  ['nourriture', /\b(nourriture|manger|repas|aliments?|cuisine|food|eat|dumuni)\b/],
  ['verbes', /\b(verbes?|verbs?|actions?)\b/],
  ['famille', /\b(famille|family|parents?)\b/],
  ['corps', /\b(corps|body|sante)\b/],
  ['animaux', /\b(animaux|animal|animals)\b/],
  ['couleurs', /\b(couleurs?|colou?rs?)\b/],
  ['temps', /\b(temps|moments?|matin|journee|soir|nuit|hier|aujourd hui|demain|annees?|semaines?|mois|calendrier)\b/],
  ['salutations', /\b(salutations?|saluer|greetings?|bonjour|bonsoir)\b/],
  ['questions', /\b(questions?|interrogatifs?)\b/]
];

function lexiquePour(texte, { force = false } = {}) {
  const cible = simple(texte);
  if (!cible.trim() || (!force && !DECLENCHEURS.test(cible))) return '';
  const demande = mots(cible);
  const themes = THEMES.filter(([, motif]) => motif.test(cible)).map(([nom]) => nom);
  const parTheme = themes.length ? entrees().filter((e) => themes.includes(e.theme)).slice(0, 30) : [];
  const notees = entrees()
    .map((e) => {
      let score = 0;
      for (const [m, poids] of e.poids) if (demande.has(m)) score += poids;
      return { e, score: score * (e.verifie ? 1.5 : 1) };
    })
    .filter((t) => t.score > 0)
    .sort((a, b) => b.score - a.score);
  const seuil = notees.length ? notees[0].score / 3 : 0;
  const trouvees = [...parTheme.map((e) => ({ e })), ...notees.filter((t) => t.score >= seuil && !parTheme.includes(t.e)).slice(0, MAX)];
  const lignes = trouvees.map(({ e }) => `- ${e.fr || e.en} = ${e.bm}${e.en && e.fr ? ` (en anglais : ${e.en})` : ''}${e.notes ? ` (note : ${e.notes})` : ''}${e.verifie ? ' [vérifiée]' : ' [exemple]'}`);
  return [
    'Bamanankan : écris avec l’orthographe officielle (ɛ, ɔ, ɲ, ŋ). Si tu n’es pas sûr d’une traduction, dis-le et propose une formulation simple.',
    lignes.length ? 'Lexique de Minta Services. Une entrée [vérifiée] a été relue par un locuteur de Minta Services : reprends-la telle quelle. Un [exemple] est une proposition en cours de relecture : utilise-la, elle peut varier selon les régions.' : '',
    lignes.join('\n')
  ].filter(Boolean).join('\n');
}

function statsLexique() {
  const liste = entrees();
  return { total: liste.length, verifiees: liste.filter((e) => e.verifie).length };
}

function serieDeSept(jour = Math.floor(Date.now() / 86400000)) {
  const courts = entrees().filter((e) => e.fr && e.fr.split(/\s+/).length <= 4);
  const verifies = courts.filter((e) => e.verifie);
  const source = verifies.length >= 7 ? verifies : courts;
  if (!source.length) return [];
  const depart = (jour * 7) % source.length;
  return Array.from({ length: Math.min(7, source.length) }, (_, n) => source[(depart + n) % source.length]);
}

function texteSerie(jour) {
  const serie = serieDeSept(jour);
  if (!serie.length) return '';
  return [
    'Série du jour : les 7 mots à retenir avec le Professeur. Fais-les répéter un par un, puis demande-les de mémoire à la fin.',
    ...serie.map((e, n) => `${n + 1}. ${e.bm} = ${e.fr}${e.en ? ` (${e.en})` : ''}${e.verifie ? ' [vérifiée]' : ' [à vérifier]'}`)
  ].join('\n');
}

module.exports = { lexiquePour, statsLexique, serieDeSept, texteSerie };
