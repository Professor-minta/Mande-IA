const fs = require('fs');

const [fichierCle, ...feuilles] = process.argv.slice(2);
if (!fichierCle || !feuilles.length) {
  console.error('Usage : node evaluation/noter.js cle.json relecteur1.csv [relecteur2.csv ...]');
  process.exit(1);
}

function lireCsv(texte) {
  const lignes = [];
  let ligne = [], champ = '', guillemets = false;
  texte = texte.replace(/^\ufeff/, '');
  for (let i = 0; i < texte.length; i++) {
    const c = texte[i];
    if (guillemets) {
      if (c === '"' && texte[i + 1] === '"') { champ += '"'; i++; }
      else if (c === '"') guillemets = false;
      else champ += c;
    } else if (c === '"') guillemets = true;
    else if (c === ',' || c === ';') { ligne.push(champ); champ = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && texte[i + 1] === '\n') i++;
      ligne.push(champ); champ = '';
      if (ligne.some(v => v !== '')) lignes.push(ligne);
      ligne = [];
    } else champ += c;
  }
  ligne.push(champ);
  if (ligne.some(v => v !== '')) lignes.push(ligne);
  const [entete, ...reste] = lignes;
  return reste.map(l => Object.fromEntries(entete.map((k, i) => [k.trim(), (l[i] || '').trim()])));
}

const cle = JSON.parse(fs.readFileSync(fichierCle, 'utf8'));
const criteres = ['justesse', 'naturel', 'respect'];
const notes = {};
const parRelecteur = feuilles.map(f => lireCsv(fs.readFileSync(f, 'utf8')));

parRelecteur.forEach(lignes => {
  for (const l of lignes) {
    const modele = cle.lettres[l.id]?.[l.lettre];
    if (!modele) continue;
    for (const c of criteres) {
      const n = Number(l[c]);
      if (l[c] === '' || ![0, 1, 2].includes(n)) continue;
      const k = `${modele}|${l.volet}|${c}`;
      (notes[k] ||= []).push(n);
    }
  }
});

const modeles = cle.modeles;
const volets = [...new Set(Object.keys(notes).map(k => k.split('|')[1]))].sort();
console.log(`Relecteurs : ${feuilles.length}`);
for (const m of modeles) {
  console.log(`\n${m}`);
  for (const v of [...volets, 'TOTAL']) {
    const morceaux = criteres.map(c => {
      const t = v === 'TOTAL'
        ? Object.entries(notes).filter(([k]) => k.startsWith(`${m}|`) && k.endsWith(`|${c}`)).flatMap(([, x]) => x)
        : notes[`${m}|${v}|${c}`] || [];
      return t.length ? `${c} ${(t.reduce((a, b) => a + b, 0) / t.length).toFixed(2)}/2 (${t.length})` : `${c} -`;
    });
    console.log(`  ${v.padEnd(14)} ${morceaux.join('  ')}`);
  }
}

if (parRelecteur.length >= 2) {
  let pareil = 0, total = 0;
  const index = parRelecteur.map(lignes => Object.fromEntries(lignes.map(l => [`${l.id}|${l.lettre}`, l])));
  for (const k of Object.keys(index[0])) {
    for (const c of criteres) {
      const vals = index.map(ix => ix[k]?.[c]).filter(v => v !== undefined && v !== '');
      if (vals.length < 2) continue;
      total++;
      if (vals.every(v => v === vals[0])) pareil++;
    }
  }
  console.log(`\nAccord entre relecteurs : ${pareil} notes identiques sur ${total}${total ? ` (${(100 * pareil / total).toFixed(1)} %)` : ''}`);
}
