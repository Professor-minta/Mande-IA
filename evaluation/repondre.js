const fs = require('fs');
const path = require('path');

const OLLAMA = (process.env.OLLAMA_BASE_URL || 'http://127.0.0.1:11434').replace(/\/$/, '');
const modeles = process.argv.slice(2);
if (!modeles.length) {
  console.error('Usage : node evaluation/repondre.js modele1 [modele2 ...]');
  process.exit(1);
}

const questions = fs.readFileSync(path.join(__dirname, 'questions.jsonl'), 'utf8')
  .split('\n').filter(l => l.trim()).map(l => JSON.parse(l));

const csv = v => `"${String(v ?? '').replace(/"/g, '""')}"`;
const melanger = t => t.map(v => [Math.random(), v]).sort((a, b) => a[0] - b[0]).map(x => x[1]);

async function demander(modele, question) {
  const r = await fetch(`${OLLAMA}/api/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ model: modele, stream: false, messages: [{ role: 'user', content: question }] })
  });
  if (!r.ok) throw new Error(`${modele} : HTTP ${r.status}`);
  return (await r.json()).message?.content?.trim() || '';
}

(async () => {
  const jour = new Date().toISOString().slice(0, 10);
  const dossier = path.join(__dirname, 'resultats');
  fs.mkdirSync(dossier, { recursive: true });
  const lignes = [['id', 'volet', 'question', 'reference', 'lettre', 'reponse', 'justesse', 'naturel', 'respect', 'commentaire'].map(csv).join(',')];
  const cle = { date: jour, modeles, lettres: {} };

  for (const q of questions) {
    const lettres = melanger(modeles);
    cle.lettres[q.id] = {};
    for (let i = 0; i < lettres.length; i++) {
      const lettre = String.fromCharCode(65 + i);
      cle.lettres[q.id][lettre] = lettres[i];
      process.stdout.write(`${q.id} ${lettre}… `);
      const reponse = await demander(lettres[i], q.question);
      lignes.push([q.id, q.volet, q.question, q.reference, lettre, reponse, '', '', '', ''].map(csv).join(','));
    }
  }

  fs.writeFileSync(path.join(dossier, `feuille-${jour}.csv`), '\ufeff' + lignes.join('\n') + '\n');
  fs.writeFileSync(path.join(dossier, `cle-${jour}.json`), JSON.stringify(cle, null, 2));
  console.log(`\n${questions.length} questions, ${modeles.length} modèles : evaluation/resultats/feuille-${jour}.csv`);
})().catch(e => { console.error(e.message); process.exit(1); });
