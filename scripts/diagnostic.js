#!/usr/bin/env node
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const racine = path.join(__dirname, '..');
require('dotenv').config({ path: path.join(racine, '.env') });

const ok = (texte) => console.log(`  OK      ${texte}`);
const ko = (texte) => console.log(`  PROBLEME ${texte}`);
const titre = (texte) => console.log(`\n${texte}`);

titre('1. Fichiers du dépôt');
try {
  const lignes = execFileSync('git', ['status', '--porcelain'], { cwd: racine, encoding: 'utf8' }).split('\n').filter(Boolean);
  const effaces = lignes.filter((l) => l.startsWith(' D') || l.startsWith('D '));
  const modifies = lignes.filter((l) => l.startsWith(' M') || l.startsWith('M '));
  if (effaces.length) { ko(`${effaces.length} fichier(s) du dépôt effacé(s) :`); effaces.slice(0, 40).forEach((l) => console.log(`           ${l.slice(3)}`)); console.log(`           Pour les remettre : git restore --source=HEAD --staged --worktree -- ${effaces.map((l) => JSON.stringify(l.slice(3))).join(' ')}`); }
  else ok('aucun fichier du dépôt effacé');
  if (modifies.length) { ko(`${modifies.length} fichier(s) du dépôt modifié(s) à la main :`); modifies.slice(0, 20).forEach((l) => console.log(`           ${l.slice(3)}`)); }
  console.log(`           Version : ${execFileSync('git', ['log', '-1', '--format=%h %s'], { cwd: racine, encoding: 'utf8' }).trim()}`);
} catch { ko('git ne répond pas dans ce dossier'); }

titre('2. Réglages (.env) : noms seulement, jamais les valeurs');
if (!fs.existsSync(path.join(racine, '.env'))) ko('le fichier .env est absent');
const groupes = {
  'Appel vocal': ['OPENAI_API_KEY'],
  'Agents (Claude)': ['ANTHROPIC_API_KEY'],
  'Connexion Google, Gmail, Drive': ['GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET'],
  'Propriétaire': ['BUREAU_PROPRIETAIRE|GMAIL_PROPRIETAIRE|DRIVE_PROPRIETAIRE|META_PROPRIETAIRE'],
  'TikTok': ['TIKTOK_CLIENT_KEY', 'TIKTOK_CLIENT_SECRET'],
  'Facebook, Instagram': ['META_PAGE_ID', 'META_PAGE_TOKEN|META_SYSTEM_TOKEN'],
  'WhatsApp': ['WHATSAPP_ACCESS_TOKEN', 'WHATSAPP_PHONE_NUMBER_ID'],
  'Ollama': ['OLLAMA_MODEL']
};
for (const [nom, cles] of Object.entries(groupes)) {
  const manquantes = cles.filter((c) => !c.split('|').some((k) => String(process.env[k] || '').trim()));
  if (manquantes.length) ko(`${nom} : manque ${manquantes.join(', ')}`); else ok(nom);
}
const proprietaire = String(process.env.BUREAU_PROPRIETAIRE || process.env.GMAIL_PROPRIETAIRE || process.env.DRIVE_PROPRIETAIRE || process.env.META_PROPRIETAIRE || '').trim().toLowerCase();

titre('3. Base de données (comptes, Pro, Gmail, TikTok)');
const fichierBase = path.join(racine, 'data', 'mande-ia.db');
if (!fs.existsSync(fichierBase)) ko('data/mande-ia.db est absente : comptes, Pro et connexions sont perdus. Restaurez-la depuis la sauvegarde.');
else {
  const Database = require('better-sqlite3');
  const db = new Database(fichierBase, { readonly: true, fileMustExist: true });
  const table = (nom) => db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(nom);
  const ligne = (sql, ...args) => { try { return db.prepare(sql).get(...args); } catch { return null; } };
  const comptes = ligne('SELECT COUNT(*) AS n FROM users');
  ok(`base présente (${(fs.statSync(fichierBase).size / 1024 / 1024).toFixed(1)} Mo, ${comptes ? comptes.n : 0} compte(s))`);
  const moi = proprietaire ? ligne('SELECT plan, pro_until, call_seconds FROM users WHERE lower(email) = ?', proprietaire) : null;
  if (!proprietaire) ko('propriétaire non défini dans .env');
  else if (!moi) ko('le compte propriétaire n’existe pas dans la base : reconnectez-vous sur ia.mintaservices.com');
  else if (moi.plan !== 'pro') ko('le compte propriétaire n’est pas Pro');
  else ok(`compte propriétaire Pro${moi.pro_until ? ` jusqu’au ${moi.pro_until.slice(0, 10)}, ${Math.floor((moi.call_seconds || 0) / 60)} min d’appel restantes` : ' sans date de fin'}`);
  if (!process.env.DRIVE_CLE && !(table('drive_cle') && ligne('SELECT 1 AS x FROM drive_cle WHERE id = 1'))) ko('clé des connexions absente : Gmail, Drive et TikTok doivent être reliés à nouveau');
  for (const [nom, t, lien] of [['Gmail', 'gmail_compte', '/api/gmail/connecter'], ['TikTok', 'tiktok_compte', '/api/tiktok/connecter']]) {
    const r = table(t) ? ligne(`SELECT connecte_le FROM ${t} WHERE id = 1`) : null;
    if (r) ok(`${nom} relié le ${String(r.connecte_le).slice(0, 10)}`); else ko(`${nom} non relié : ouvrez https://ia.mintaservices.com${lien}`);
  }
  db.close();
}

titre('4. Lexique bambara');
try {
  const liste = JSON.parse(fs.readFileSync(path.join(racine, 'connaissances', 'bambara-lexique.json'), 'utf8'));
  const entrees = Array.isArray(liste) ? liste : liste.entrees || [];
  ok(`${entrees.length} entrées, ${entrees.filter((e) => e.verifie).length} vérifiées`);
} catch { ko('connaissances/bambara-lexique.json absent ou abîmé : git restore --source=HEAD --staged --worktree -- connaissances/bambara-lexique.json'); }

titre('5. Machine');
const os = require('os');
ok(`${os.cpus().length} processeur(s), mémoire ${(os.totalmem() / 1e9).toFixed(1)} Go dont ${(os.freemem() / 1e9).toFixed(1)} Go libres`);
try { const d = fs.statfsSync(racine); ok(`disque libre ${((d.bavail * d.bsize) / 1e9).toFixed(0)} Go`); } catch {}

titre('6. Ollama');
const base = String(process.env.OLLAMA_API_URL || process.env.OLLAMA_BASE_URL || 'http://127.0.0.1:11434').replace(/\/$/, '');
fetch(`${base}/api/tags`, { signal: AbortSignal.timeout(5000) })
  .then((r) => r.json())
  .then((d) => { const noms = (d.models || []).map((m) => `${m.name} (${(m.size / 1e9).toFixed(1)} Go)`); if (noms.length) ok(noms.join(', ')); else ko('Ollama répond mais aucun modèle installé'); })
  .catch(() => ko(`Ollama ne répond pas sur ${base}`))
  .finally(() => console.log('\nFin du diagnostic.'));
