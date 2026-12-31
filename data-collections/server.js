require('dotenv').config({ path: require('path').join(__dirname, '.env'), quiet: true });
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const express = require('express');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const multer = require('multer');
const { openDb, now, DATA_DIR, AUDIO_DIR } = require('./lib/db');
const { creerMembres } = require('./lib/membres');
const { creerTerrain } = require('./lib/terrain');
const { creerEcoute } = require('./lib/ecoute');
const { creerBienvenue, lireEmail, verifierMail, mailActif, envoyer, messageCode } = require('./lib/bienvenue');

const PORT = Number(process.env.PORT || 3002);
const SECRET = process.env.SESSION_SECRET || '';
const ADMIN_TOKEN = process.env.ADMIN_TOKEN || '';
const VOTES = Math.max(1, Number.parseInt(process.env.VOTES_REQUIS || '2', 10) || 2);
const OBJECTIF = Math.max(1, Number.parseInt(process.env.OBJECTIF || '10000', 10) || 10000);
const MAX_AUDIO_BYTES = 1024 * 1024;
const AUDIO_TYPES = { 'audio/webm': 'webm', 'audio/ogg': 'ogg', 'audio/mp4': 'm4a', 'audio/mpeg': 'mp3', 'audio/wav': 'wav', 'audio/x-wav': 'wav', 'audio/aac': 'aac' };
const REGIONS = ['Bamako', 'Kayes', 'Koulikoro', 'Sikasso', 'Ségou', 'Mopti', 'Tombouctou', 'Gao', 'Kidal', 'Ménaka', 'Taoudéni', 'Hors du Mali'];
const AGES = ['18-24', '25-34', '35-49', '50-64', '65+'];
const GENRES = ['Femme', 'Homme', 'Ne pas répondre'];

if (!SECRET) { console.error('SESSION_SECRET manquant dans .env. Lancez « openssl rand -hex 32 » et collez le résultat.'); process.exit(1); }
const db = openDb();
const accueillir = creerBienvenue(db, now);
const ajouterTerrain = creerTerrain(db, { now, dossier: AUDIO_DIR });

function sign(value) { return `${value}.${crypto.createHmac('sha256', SECRET).update(value).digest('base64url')}`; }
function unsign(signed) {
  const i = String(signed || '').lastIndexOf('.');
  if (i < 1) return null;
  const value = signed.slice(0, i);
  const a = Buffer.from(sign(value)); const b = Buffer.from(signed);
  return a.length === b.length && crypto.timingSafeEqual(a, b) ? value : null;
}
function readCookie(req, name) {
  for (const part of String(req.headers.cookie || '').split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k === name) return decodeURIComponent(v.join('='));
  }
  return '';
}
function setContributorCookie(res, id) {
  res.append('Set-Cookie', `dc_id=${encodeURIComponent(sign(id))}; Path=/; Max-Age=${60 * 60 * 24 * 365 * 2}; HttpOnly; SameSite=Lax${process.env.NODE_ENV === 'development' ? '' : '; Secure'}`);
}
const getContributor = db.prepare('SELECT * FROM contributors WHERE id = ?');
function contributor(req) {
  const id = unsign(readCookie(req, 'dc_id'));
  const c = id ? getContributor.get(id) : null;
  if (c) membres.vu(c);
  return c;
}
function requireContributor(req, res, next) {
  const c = contributor(req);
  if (!c) return res.status(401).json({ error: 'Créez votre profil de contributeur dans Compte avant de contribuer.' });
  req.contributor = c; next();
}
const clean = (text, max) => String(text ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
const pick = (value, list) => (list.includes(value) ? value : null);

const ressembleContact = (texte) => /@|https?:|www\.|\.(com|net|org|ml)\b|(\d[\s.-]?){8,}/i.test(texte);
const masquer = (pseudo) => {
  if (!ressembleContact(pseudo)) return pseudo;
  const debut = pseudo.split('@')[0].replace(/\d/g, '').trim().slice(0, 3);
  return debut ? `${debut}…` : 'Contributeur';
};
const membres = creerMembres(db, { secret: SECRET, masquer });

const ecoute = creerEcoute();

const app = express();
app.set('trust proxy', 1);
app.use(helmet({ contentSecurityPolicy: { directives: { defaultSrc: ["'self'"], imgSrc: ["'self'", 'data:'], mediaSrc: ["'self'", 'blob:'], styleSrc: ["'self'", 'https://fonts.googleapis.com'], fontSrc: ["'self'", 'https://fonts.gstatic.com'], scriptSrc: ["'self'"], connectSrc: ["'self'"] } } }));
app.use(express.json({ limit: '64kb' }));
app.use('/api', rateLimit({ windowMs: 15 * 60 * 1000, limit: 300, standardHeaders: true, legacyHeaders: false, skip: (req) => req.path === '/admin/terrain' && estAdmin(req) }));
const contributeLimit = rateLimit({ windowMs: 60 * 60 * 1000, limit: 120, standardHeaders: true, legacyHeaders: false, message: { error: 'Beaucoup de contributions en peu de temps. Faites une pause et revenez dans un moment.' } });
const ecouteLimit = rateLimit({ windowMs: 60 * 60 * 1000, limit: 150, standardHeaders: true, legacyHeaders: false, message: { error: 'Le texte automatique se repose. Écrivez la phrase vous-même.' } });
const profilLimit = rateLimit({ windowMs: 60 * 60 * 1000, limit: 20, standardHeaders: true, legacyHeaders: false, message: { error: 'Beaucoup de demandes en peu de temps. Réessayez dans une heure.' } });
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_AUDIO_BYTES, files: 1 } });
const uploadTerrain = multer({ storage: multer.memoryStorage(), limits: { fileSize: 12 * 1024 * 1024, files: 1 } });

function decide(itemId) {
  const item = db.prepare('SELECT * FROM items WHERE id = ?').get(itemId);
  if (!item || item.status !== 'en_attente') return;
  let status = null;
  if (item.up >= VOTES && item.up > item.down) status = 'validee';
  else if (item.down >= VOTES && item.down > item.up) status = 'rejetee';
  if (!status) return;
  db.prepare('UPDATE items SET status = ?, decided_at = ? WHERE id = ?').run(status, now(), itemId);
  if (status === 'validee' && item.kind !== 'voix' && item.bm) db.prepare('INSERT OR IGNORE INTO prompts (kind, bm, fr, source, created_at) VALUES (?, ?, ?, ?, ?)').run('lire', item.bm, item.fr, `contribution:${item.contributor_id}`, now());
}

app.get('/api/stats', (req, res) => {
  const row = db.prepare(`SELECT
    SUM(kind IN ('phrase', 'traduction')) AS phrases,
    SUM(kind = 'voix') AS voix,
    SUM(status = 'validee') AS validees,
    SUM(status = 'rejetee') AS rejetees,
    COUNT(DISTINCT contributor_id) AS contributeurs,
    SUM(CASE WHEN kind = 'voix' AND status = 'validee' THEN duration_ms ELSE 0 END) AS ms_valides
    FROM items`).get();
  const decided = (row.validees || 0) + (row.rejetees || 0);
  res.json({
    phrases: row.phrases || 0, voix: row.voix || 0, validees: row.validees || 0, contributeurs: row.contributeurs || 0,
    minutesValidees: Math.round((row.ms_valides || 0) / 60000), objectif: OBJECTIF,
    qualite: decided ? Math.round(((row.validees || 0) / decided) * 1000) / 10 : null,
    aLire: db.prepare("SELECT COUNT(*) AS n FROM prompts WHERE kind = 'lire'").get().n,
    aTraduire: db.prepare("SELECT COUNT(*) AS n FROM prompts WHERE kind = 'traduire'").get().n,
    votesRequis: VOTES, ...membres.totaux()
  });
});

app.get('/api/classement', (req, res) => {
  const mois = req.query.periode === 'mois';
  const since = mois ? new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), 1)).toISOString() : '';
  const rows = db.prepare(`SELECT c.pseudo, c.region, COUNT(i.id) AS contributions, SUM(i.status = 'validee') AS validees
    FROM items i JOIN contributors c ON c.id = i.contributor_id WHERE i.created_at >= ? AND i.status != 'rejetee'
    GROUP BY c.id ORDER BY contributions DESC, validees DESC LIMIT 20`).all(since);
  res.json({ periode: mois ? 'mois' : 'tout', contributeurs: rows.map((r) => ({ ...r, pseudo: masquer(r.pseudo) })) });
});

app.get('/api/membres', requireContributor, (req, res) => res.set('Cache-Control', 'no-store').json({ ...membres.totaux(), membres: membres.publics(req.contributor.id) }));

app.post('/api/presence', (req, res) => { contributor(req); res.set('Cache-Control', 'no-store').json(membres.totaux()); });

app.get('/api/options', (req, res) => res.json({ regions: REGIONS, ages: AGES, genres: GENRES }));

app.get('/api/moi', (req, res) => {
  const c = contributor(req);
  if (!c) return res.json({ contributeur: null, retour: mailActif(), ecoute: ecoute.active() });
  const counts = db.prepare(`SELECT COUNT(*) AS total, SUM(kind = 'voix') AS voix, SUM(kind = 'phrase') AS phrases, SUM(kind = 'traduction') AS traductions, SUM(status = 'validee') AS validees FROM items WHERE contributor_id = ?`).get(c.id);
  const votes = db.prepare('SELECT COUNT(*) AS n FROM votes WHERE contributor_id = ?').get(c.id).n;
  res.json({ retour: mailActif(), ecoute: ecoute.active(), contributeur: { pseudo: c.pseudo, region: c.region, age: c.age_range, genre: c.gender, email: c.email, publication: Boolean(c.publication_at), depuis: c.created_at }, compteurs: { ...counts, votes } });
});

app.post('/api/moi', profilLimit, (req, res) => {
  const pseudo = clean(req.body?.pseudo, 30);
  if (pseudo.length < 2) return res.status(400).json({ error: 'Choisissez un pseudo d’au moins 2 lettres.' });
  if (ressembleContact(pseudo)) return res.status(400).json({ error: 'Pour votre sécurité, ne mettez ni e-mail, ni numéro de téléphone, ni lien dans votre pseudo : il est visible de tous.' });
  const { email, erreur } = lireEmail(req.body?.email);
  if (erreur) return res.status(400).json({ error: erreur });
  const existing = contributor(req);
  const region = pick(req.body?.region, REGIONS); const age = pick(req.body?.age, AGES); const genre = pick(req.body?.genre, GENRES);
  const publication = req.body?.publication === true;
  if (existing) {
    const adresse = req.body?.email === undefined ? existing.email : email;
    db.prepare('UPDATE contributors SET pseudo = ?, region = ?, age_range = ?, gender = ?, email = ?, welcome_at = ?, publication_at = ? WHERE id = ?').run(pseudo, region, age, genre, adresse, adresse === existing.email ? existing.welcome_at : null, req.body?.publication === undefined ? existing.publication_at : publication ? existing.publication_at || now() : null, existing.id);
    return res.json({ ok: true, bienvenue: accueillir(existing.id) });
  }
  if (req.body?.consentement !== true || req.body?.majeur !== true) return res.status(400).json({ error: 'Cochez les deux cases : vous avez 18 ans ou plus, et vous acceptez l’utilisation de vos contributions.' });
  const id = crypto.randomUUID();
  db.prepare('INSERT INTO contributors (id, pseudo, region, age_range, gender, email, consent_at, publication_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)').run(id, pseudo, region, age, genre, email, now(), publication ? now() : null, now());
  setContributorCookie(res, id);
  res.json({ ok: true, bienvenue: accueillir(id) });
});

function supprimerContributeur(id) {
  const files = db.prepare('SELECT audio_file FROM items WHERE contributor_id = ? AND audio_file IS NOT NULL').all(id);
  db.transaction(() => {
    db.prepare('UPDATE items SET up = up - 1 WHERE id IN (SELECT item_id FROM votes WHERE contributor_id = ? AND value = 1)').run(id);
    db.prepare('UPDATE items SET down = down - 1 WHERE id IN (SELECT item_id FROM votes WHERE contributor_id = ? AND value = -1)').run(id);
    const own = `contribution:${id}`;
    db.prepare('UPDATE items SET prompt_id = NULL WHERE prompt_id IN (SELECT id FROM prompts WHERE source = ?)').run(own);
    db.prepare('DELETE FROM prompts WHERE source = ?').run(own);
    db.prepare('DELETE FROM contributors WHERE id = ?').run(id);
  })();
  for (const f of files) fs.rm(path.join(AUDIO_DIR, path.basename(f.audio_file)), { force: true }, () => {});
}
app.delete('/api/moi', requireContributor, (req, res) => {
  supprimerContributeur(req.contributor.id);
  res.append('Set-Cookie', 'dc_id=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax');
  res.json({ ok: true });
});

const CODE_MS = 10 * 60 * 1000;
const codes = new Map();
const connexionLimit = rateLimit({ windowMs: 60 * 60 * 1000, limit: 20, standardHeaders: true, legacyHeaders: false, message: { error: 'Trop d’essais. Réessayez dans une heure.' } });
const compteDe = (email) => db.prepare('SELECT c.id, c.pseudo FROM contributors c WHERE c.email = ? ORDER BY (SELECT COUNT(*) FROM items i WHERE i.contributor_id = c.id) DESC, c.created_at DESC LIMIT 1').get(email);
app.post('/api/connexion/code', connexionLimit, (req, res) => {
  const { email, erreur } = lireEmail(req.body?.email);
  if (erreur || !email) return res.status(400).json({ error: 'Entrez l’e-mail de votre compte.' });
  if (!mailActif()) return res.status(503).json({ error: 'L’envoi d’e-mails est en panne. Écrivez-nous sur WhatsApp.' });
  for (const [adresse, c] of codes) if (c.fin < Date.now()) codes.delete(adresse);
  const compte = compteDe(email);
  const recent = codes.get(email);
  if (compte && !(recent && Date.now() - recent.debut < 60 * 1000)) {
    const code = String(crypto.randomInt(0, 1000000)).padStart(6, '0');
    codes.set(email, { code, debut: Date.now(), fin: Date.now() + CODE_MS, essais: 0 });
    envoyer(email, messageCode(compte.pseudo, code)).catch((error) => { codes.delete(email); console.error('Code de connexion non envoyé :', error.message); });
  }
  res.json({ ok: true });
});
app.post('/api/connexion', connexionLimit, (req, res) => {
  const { email } = lireEmail(req.body?.email);
  const attendu = email && codes.get(email);
  const recu = String(req.body?.code || '').replace(/\D/g, '');
  if (!attendu || attendu.fin < Date.now() || attendu.essais >= 5) return res.status(400).json({ error: 'Ce code n’est plus valable. Demandez un nouveau code.' });
  attendu.essais += 1;
  if (recu.length !== 6 || !crypto.timingSafeEqual(Buffer.from(recu), Buffer.from(attendu.code))) return res.status(400).json({ error: 'Code incorrect. Vérifiez les 6 chiffres.' });
  codes.delete(email);
  const compte = compteDe(email);
  if (!compte) return res.status(404).json({ error: 'Ce compte n’existe plus.' });
  setContributorCookie(res, compte.id);
  res.json({ ok: true });
});
app.post('/api/deconnexion', (req, res) => {
  res.append('Set-Cookie', 'dc_id=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax');
  res.json({ ok: true });
});

app.get('/api/consigne', requireContributor, (req, res) => {
  const kind = req.query.type === 'traduire' ? 'traduire' : 'lire';
  const itemKind = kind === 'lire' ? 'voix' : 'traduction';
  const prompt = db.prepare(`SELECT p.id, p.bm, p.fr, (SELECT COUNT(*) FROM items i WHERE i.prompt_id = p.id AND i.kind = ? AND i.status != 'rejetee') AS fait
    FROM prompts p WHERE p.kind = ? AND p.id NOT IN (SELECT prompt_id FROM items WHERE contributor_id = ? AND prompt_id IS NOT NULL)
    ORDER BY fait ASC, RANDOM() LIMIT 1`).get(itemKind, kind, req.contributor.id);
  if (!prompt) return res.json({ consigne: null });
  res.json({ consigne: { id: prompt.id, bm: kind === 'lire' ? prompt.bm : null, fr: prompt.fr } });
});

app.post('/api/ecoute', ecouteLimit, requireContributor, upload.single('audio'), async (req, res) => {
  if (!ecoute.active()) return res.status(404).json({ error: 'Le texte automatique n’est pas installé.' });
  const type = String(req.file?.mimetype || '').split(';')[0];
  if (!req.file || !AUDIO_TYPES[type] || req.file.size < 2000) return res.status(400).json({ error: 'Enregistrement vide ou format non pris en charge.' });
  try { res.json({ texte: clean(await ecoute.transcrire(req.file.buffer), 300) }); }
  catch (error) { console.error('Texte automatique :', error.message); res.status(503).json({ error: 'Le texte automatique n’a pas répondu.' }); }
});

app.post('/api/voix', contributeLimit, requireContributor, upload.single('audio'), (req, res) => {
  const file = req.file;
  const libre = req.body?.bm != null;
  const prompt = libre ? { id: null, bm: clean(req.body.bm, 300), fr: clean(req.body.fr, 300) } : db.prepare("SELECT * FROM prompts WHERE id = ? AND kind = 'lire'").get(Number(req.body?.consigne));
  if (libre && (prompt.bm.length < 2 || prompt.fr.length < 2)) return res.status(400).json({ error: 'Écrivez la phrase en bambara et ce qu’elle signifie en français.' });
  if (!prompt) return res.status(400).json({ error: 'Phrase introuvable. Changez de phrase et recommencez.' });
  const type = String(file?.mimetype || '').split(';')[0];
  if (!file || !AUDIO_TYPES[type] || file.size < 2000) return res.status(400).json({ error: 'Enregistrement vide ou format non pris en charge. Réessayez.' });
  const duration = Math.round(Number(req.body?.duree) || 0);
  if (duration < 700 || duration > 16000) return res.status(400).json({ error: 'L’enregistrement doit durer entre 1 et 15 secondes.' });
  const name = `${new Date().toISOString().slice(0, 10)}-${crypto.randomBytes(9).toString('hex')}.${AUDIO_TYPES[type]}`;
  fs.writeFileSync(path.join(AUDIO_DIR, name), file.buffer);
  db.prepare("INSERT INTO items (kind, contributor_id, prompt_id, bm, fr, audio_file, duration_ms, texte_auto, created_at) VALUES ('voix', ?, ?, ?, ?, ?, ?, ?, ?)").run(req.contributor.id, prompt.id, prompt.bm, prompt.fr, name, duration, libre ? clean(req.body.auto, 300) || null : null, now());
  res.json({ ok: true });
});

app.post('/api/phrase', contributeLimit, requireContributor, (req, res) => {
  const bm = clean(req.body?.bm, 300); const fr = clean(req.body?.fr, 300);
  if (bm.length < 2) return res.status(400).json({ error: 'Écrivez une phrase en bambara.' });
  if (db.prepare("SELECT 1 FROM items WHERE kind = 'phrase' AND lower(bm) = lower(?) AND status != 'rejetee'").get(bm)) return res.status(409).json({ error: 'Cette phrase existe déjà. Proposez-en une autre.' });
  db.prepare("INSERT INTO items (kind, contributor_id, bm, fr, created_at) VALUES ('phrase', ?, ?, ?, ?)").run(req.contributor.id, bm, fr || null, now());
  res.json({ ok: true });
});

app.post('/api/traduction', contributeLimit, requireContributor, (req, res) => {
  const prompt = db.prepare("SELECT * FROM prompts WHERE id = ? AND kind = 'traduire'").get(Number(req.body?.consigne));
  const bm = clean(req.body?.bm, 300);
  if (!prompt) return res.status(400).json({ error: 'Phrase introuvable. Changez de phrase et recommencez.' });
  if (bm.length < 2) return res.status(400).json({ error: 'Écrivez la traduction en bambara.' });
  db.prepare("INSERT INTO items (kind, contributor_id, prompt_id, bm, fr, created_at) VALUES ('traduction', ?, ?, ?, ?, ?)").run(req.contributor.id, prompt.id, bm, prompt.fr, now());
  res.json({ ok: true });
});

const SANS_TEXTE = "kind = 'voix' AND COALESCE(bm, '') = ''";
app.get('/api/a-valider', requireContributor, (req, res) => {
  const kinds = req.query.type === 'voix' ? ['voix'] : ['phrase', 'traduction'];
  const skip = String(req.query.sauf || '').split(',').map(Number).filter((n) => Number.isInteger(n) && n > 0).slice(0, 50);
  const item = db.prepare(`SELECT id, kind, bm, fr, audio_file, duration_ms FROM items
    WHERE kind IN (${kinds.map(() => '?').join(',')}) AND contributor_id != ? AND COALESCE(texte_par, '') != ?
    AND ((status = 'en_attente' AND id NOT IN (SELECT item_id FROM votes WHERE contributor_id = ?)) OR (status = 'validee' AND ${SANS_TEXTE}))${skip.length ? ` AND id NOT IN (${skip.map(() => '?').join(',')})` : ''}
    ORDER BY (up + down) DESC, created_at ASC LIMIT 1`).get(...kinds, req.contributor.id, req.contributor.id, req.contributor.id, ...skip);
  if (!item) return res.json({ votesRequis: VOTES, element: null });
  res.json({ votesRequis: VOTES, element: { id: item.id, type: item.kind, bm: item.bm, fr: item.fr, audio: item.audio_file ? `/audio/${item.audio_file}` : null } });
});

app.post('/api/vote', contributeLimit, requireContributor, (req, res) => {
  const id = Number(req.body?.element); const value = req.body?.valeur === 1 ? 1 : req.body?.valeur === -1 ? -1 : 0;
  const item = db.prepare('SELECT * FROM items WHERE id = ?').get(id);
  if (!item || !value) return res.status(400).json({ error: 'Vote invalide.' });
  if (item.contributor_id === req.contributor.id) return res.status(403).json({ error: 'Vous ne pouvez pas valider votre propre contribution.' });
  if (item.texte_par === req.contributor.id) return res.status(403).json({ error: 'Vous avez écrit ce texte : une autre personne doit le vérifier.' });
  if (value === 1 && item.kind === 'voix' && !item.bm) return res.status(400).json({ error: 'Écrivez d’abord le texte de cette voix.' });
  const done = db.transaction(() => {
    const inserted = db.prepare('INSERT OR IGNORE INTO votes (item_id, contributor_id, value, created_at) VALUES (?, ?, ?, ?)').run(id, req.contributor.id, value, now()).changes;
    if (inserted) db.prepare(`UPDATE items SET ${value === 1 ? 'up = up + 1' : 'down = down + 1'} WHERE id = ?`).run(id);
    return inserted;
  })();
  if (done) decide(id);
  res.json({ ok: true });
});

app.post('/api/transcription', contributeLimit, requireContributor, (req, res) => {
  const id = Number(req.body?.element); const bm = clean(req.body?.bm, 300); const fr = clean(req.body?.fr, 300);
  if (bm.length < 2) return res.status(400).json({ error: 'Écrivez en bambara ce que dit la voix.' });
  const ecrit = db.transaction(() => {
    const n = db.prepare(`UPDATE items SET bm = ?, fr = COALESCE(?, fr), texte_par = ?, status = 'en_attente', decided_at = NULL, up = 0, down = 0
      WHERE id = ? AND contributor_id != ? AND status != 'rejetee' AND ${SANS_TEXTE}`).run(bm, fr || null, req.contributor.id, id, req.contributor.id).changes;
    if (n) db.prepare('DELETE FROM votes WHERE item_id = ?').run(id);
    return n;
  })();
  if (!ecrit) return res.status(409).json({ error: 'Cette voix a déjà un texte. Passez à la suivante.' });
  res.json({ ok: true });
});

app.get('/audio/:file', requireContributor, (req, res) => {
  const name = path.basename(req.params.file);
  const file = path.join(AUDIO_DIR, name);
  if (!/^[\w-]+\.(webm|ogg|m4a|mp3|wav|aac)$/.test(name) || !fs.existsSync(file)) return res.sendStatus(404);
  res.set('Cache-Control', 'private, max-age=3600');
  res.sendFile(file);
});

const bonJeton = (token) => {
  const recu = Buffer.from(String(token || '')); const attendu = Buffer.from(ADMIN_TOKEN);
  return Boolean(ADMIN_TOKEN) && recu.length === attendu.length && crypto.timingSafeEqual(recu, attendu);
};
function requireAdmin(req, res, next) {
  if (!bonJeton(req.get('x-admin-token') || req.query.token)) return res.status(403).json({ error: 'Accès réservé.' });
  next();
}
const ADMIN_JOURS = 30;
const adminEmpreinte = () => crypto.createHmac('sha256', SECRET).update(`admin:${ADMIN_TOKEN}`).digest('base64url').slice(0, 24);
const adminCookie = (valeur, age) => `dc_admin=${encodeURIComponent(valeur)}; Path=/; Max-Age=${age}; HttpOnly; SameSite=Strict${process.env.NODE_ENV === 'development' ? '' : '; Secure'}`;
function estAdmin(req) {
  if (!ADMIN_TOKEN) return false;
  const [role, fin, empreinte] = String(unsign(readCookie(req, 'dc_admin')) || '').split(':');
  return role === 'admin' && Number(fin) > Date.now() && empreinte === adminEmpreinte();
}
const JOURNAL_MAX = 500;
function noter(detail, alerte = false) {
  const { lastInsertRowid } = db.prepare('INSERT INTO admin_journal (created_at, detail, alerte) VALUES (?, ?, ?)').run(now(), detail, alerte ? 1 : 0);
  db.prepare('DELETE FROM admin_journal WHERE id <= ?').run(Number(lastInsertRowid) - JOURNAL_MAX);
}
const appareilDe = (req) => { const ua = String(req.get('user-agent') || ''); return /iPhone|iPad/.test(ua) ? 'iPhone ou iPad' : /Android/.test(ua) ? 'téléphone Android' : /Windows/.test(ua) ? 'ordinateur Windows' : /Macintosh/.test(ua) ? 'ordinateur Mac' : /Linux/.test(ua) ? 'ordinateur Linux' : 'appareil inconnu'; };
const adminLimit = rateLimit({ windowMs: 15 * 60 * 1000, limit: 10, standardHeaders: true, legacyHeaders: false, skipSuccessfulRequests: true, message: { error: 'Trop d’essais. Réessayez dans 15 minutes.' } });
const ouvrirAdmin = (res) => res.append('Set-Cookie', adminCookie(sign(`admin:${Date.now() + ADMIN_JOURS * 24 * 60 * 60 * 1000}:${adminEmpreinte()}`), ADMIN_JOURS * 24 * 60 * 60));
app.post('/api/admin/entrer', adminLimit, (req, res) => {
  const recu = crypto.createHash('sha256').update(String(req.body?.code || '').trim()).digest();
  const attendu = crypto.createHash('sha256').update(ADMIN_TOKEN).digest();
  if (!ADMIN_TOKEN || !crypto.timingSafeEqual(recu, attendu)) { noter(`Code admin refusé, ${appareilDe(req)}`, true); return res.status(403).json({ error: 'Code incorrect.' }); }
  noter(`Entrée admin, ${appareilDe(req)}`);
  ouvrirAdmin(res);
  res.json({ ok: true });
});
const billetsUtilises = new Map();
app.get('/admin/entrer', adminLimit, (req, res) => {
  res.set({ 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' });
  const billet = String(req.query.billet || '');
  const fin = Number(billet.split('.')[0]);
  const recu = Buffer.from(String(req.query.sceau || ''));
  const attendu = Buffer.from(crypto.createHmac('sha256', ADMIN_TOKEN).update(`entree:${billet}`).digest('base64url'));
  for (const [b, f] of billetsUtilises) if (f < Date.now()) billetsUtilises.delete(b);
  const bon = ADMIN_TOKEN && fin > Date.now() && fin < Date.now() + 2 * 60 * 1000 && !billetsUtilises.has(billet) && recu.length === attendu.length && crypto.timingSafeEqual(recu, attendu);
  if (!bon) return res.redirect('/admin');
  billetsUtilises.set(billet, fin);
  noter(`Entrée admin par le tableau de bord, ${appareilDe(req)}`);
  ouvrirAdmin(res);
  res.redirect('/admin');
});
app.post('/api/admin/sortir', (req, res) => { res.append('Set-Cookie', adminCookie('', 0)); res.json({ ok: true }); });
app.get('/api/admin/membres', (req, res) => {
  res.set('Cache-Control', 'no-store');
  if (!estAdmin(req)) return res.status(403).json({ error: 'Accès réservé.' });
  res.json({ ...membres.totaux(), membres: membres.complets() });
});
app.post('/api/admin/membres/supprimer', (req, res) => {
  if (!estAdmin(req)) return res.status(403).json({ error: 'Accès réservé.' });
  const membre = membres.parCode(String(req.body?.code || ''));
  if (!membre) return res.status(404).json({ error: 'Membre introuvable.' });
  supprimerContributeur(membre.id);
  noter(`Membre supprimé : ${membre.pseudo}`);
  res.json({ ok: true });
});
app.post('/api/admin/terrain', (req, res, next) => (estAdmin(req) ? next() : res.status(403).json({ error: 'Accès réservé.' })), uploadTerrain.single('audio'), (req, res) => {
  const b = req.body || {};
  const pseudo = clean(b.pseudo, 30); const bm = clean(b.bm, 300);
  if (pseudo.length < 2 || ressembleContact(pseudo)) return res.status(400).json({ error: 'Donnez un code à la personne, par exemple « Ancien 01 », sans téléphone ni e-mail.' });
  if (b.consentement !== '1') return res.status(400).json({ error: 'Sans l’accord de la personne, sa voix ne peut pas être envoyée.' });
  if (!bm) return res.status(400).json({ error: 'Écrivez le texte bambara de cet extrait.' });
  if (!req.file) return res.status(400).json({ error: 'Fichier audio absent.' });
  try { res.json({ ok: true, ...ajouterTerrain({ pseudo, region: pick(b.region, REGIONS), age: pick(b.age, AGES), genre: pick(b.genre, GENRES), publication: b.publication === '1', bm, fr: clean(b.fr, 300), buffer: req.file.buffer }) }); }
  catch (error) { if (!error.status) throw error; res.status(error.status).json({ error: error.message }); }
});
function espaceDisque() {
  const d = fs.statfsSync(DATA_DIR); const libre = (d.bavail * d.bsize) / 1e9;
  return libre < 2 ? { etat: 'erreur', detail: `Il reste seulement ${libre.toFixed(1)} Go sur le serveur.`, faire: 'Libérez de la place dans aaPanel.' } : { etat: 'ok', detail: `${Math.round(libre)} Go libres sur le serveur.` };
}
app.get('/api/admin/diagnostic', async (req, res) => {
  res.set('Cache-Control', 'no-store');
  if (!estAdmin(req) && !bonJeton(req.get('x-admin-token'))) return res.status(403).json({ error: 'Accès réservé.' });
  const saine = db.pragma('quick_check', { simple: true }) === 'ok';
  const t = db.prepare("SELECT COUNT(*) AS total, COALESCE(SUM(status = 'validee'), 0) AS validees, COALESCE(SUM(status = 'en_attente'), 0) AS attente FROM items").get();
  const sons = db.prepare('SELECT audio_file FROM items WHERE audio_file IS NOT NULL').all().filter((i) => !fs.existsSync(path.join(AUDIO_DIR, path.basename(i.audio_file)))).length;
  const mail = await verifierMail();
  const recents = db.prepare(`SELECT i.created_at AS date, i.kind, c.pseudo FROM items i JOIN contributors c ON c.id = i.contributor_id WHERE c.id != 'premiere-collecte' ORDER BY i.id DESC LIMIT 30`).all();
  const inscrits = db.prepare("SELECT created_at AS date, pseudo FROM contributors WHERE id != 'premiere-collecte' ORDER BY created_at DESC LIMIT 30").all();
  res.json({
    etats: [
      { nom: 'Base de données', ...(saine ? { etat: 'ok', detail: `${t.total} contributions, ${t.validees} validées, ${t.attente} en attente.` } : { etat: 'erreur', detail: 'La base a une erreur.', faire: 'Ne supprimez rien. Gardez une copie du dossier data, puis demandez de l’aide.' }) },
      { nom: 'Enregistrements', ...(sons ? { etat: 'erreur', detail: `${sons} fichiers audio sont introuvables.`, faire: 'Vérifiez le dossier data/audio du site.' } : { etat: 'ok', detail: 'Tous les fichiers audio sont présents.' }) },
      { nom: 'E-mails', ...(mail.etat !== 'ok' && { faire: 'Vérifiez BREVO_API_KEY et MAIL_FROM dans le .env de Data, puis redémarrez data_mintaservices_com.' }), ...mail },
      { nom: 'Espace disque', ...espaceDisque() }
    ],
    journal: [
      ...db.prepare('SELECT created_at AS date, detail, alerte FROM admin_journal ORDER BY id DESC LIMIT 40').all(),
      ...recents.map((r) => ({ date: r.date, detail: `${r.pseudo} : ${{ voix: 'nouvelle voix', phrase: 'nouvelle phrase', traduction: 'nouvelle traduction' }[r.kind]}` })),
      ...inscrits.map((c) => ({ date: c.date, detail: `Nouvelle inscription : ${c.pseudo}` }))
    ].sort((a, b) => b.date.localeCompare(a.date)).slice(0, 50)
  });
});
app.get('/diagnostic', (req, res) => res.redirect('/admin'));
const csvCell = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
function exportCsv(req, res) {
  const all = req.query.tout === '1';
  const rows = db.prepare(`SELECT i.id, i.kind, i.bm, i.fr, i.audio_file, i.duration_ms, i.status, i.up, i.down, i.created_at, c.region, c.age_range, c.gender
    FROM items i JOIN contributors c ON c.id = i.contributor_id ${all ? '' : "WHERE i.status = 'validee'"} ORDER BY i.id`).all();
  const head = ['id', 'type', 'bambara', 'francais', 'fichier_audio', 'duree_ms', 'statut', 'votes_pour', 'votes_contre', 'date', 'region', 'age', 'genre'];
  const body = rows.map((r) => [r.id, r.kind, r.bm, r.fr, r.audio_file, r.duration_ms, r.status, r.up, r.down, r.created_at, r.region, r.age_range, r.gender].map(csvCell).join(','));
  res.set('Content-Type', 'text/csv; charset=utf-8');
  res.set('Content-Disposition', `attachment; filename="data-collections-${all ? 'tout' : 'validees'}-${new Date().toISOString().slice(0, 10)}.csv"`);
  res.send('﻿' + [head.join(','), ...body].join('\n'));
}
app.get('/api/admin/export.csv', requireAdmin, exportCsv);
app.get('/api/export-csv', requireAdmin, exportCsv);

app.use(express.static(path.join(__dirname, 'public'), { extensions: ['html'], maxAge: '1h', setHeaders: (res, file) => { if (file.endsWith('.html')) res.set('Cache-Control', 'no-cache'); if (path.basename(file) === 'icon-192.png') res.set('Cross-Origin-Resource-Policy', 'cross-origin'); } }));
app.use('/api', (req, res) => res.status(404).json({ error: 'Adresse inconnue.' }));
app.use((error, req, res, next) => {
  if (error instanceof multer.MulterError) return res.status(413).json({ error: req.path === '/api/admin/terrain' ? 'Fichier trop lourd. Découpez-le en extraits de 30 secondes au plus.' : 'Enregistrement trop lourd. Gardez-le sous 15 secondes.' });
  console.error(error);
  res.status(500).json({ error: 'Erreur interne. Réessayez dans un instant.' });
});

app.listen(PORT, '127.0.0.1', () => console.log(`Data-Collections écoute sur le port ${PORT} (votes requis : ${VOTES}, objectif : ${OBJECTIF}).`));
