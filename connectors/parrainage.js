const crypto = require('crypto');
const rateLimit = require('express-rate-limit');

const TAUX = Number(process.env.AFFILIATION_TAUX || 15);
const MOIS = Number(process.env.AFFILIATION_MOIS || 12);
const JOURS_COOKIE = 30;
const COOKIE = 'mia_ref';
const CODE_CHARS = 'abcdefghjkmnpqrstuvwxyz23456789';
const CODE = /^[a-z0-9]{4,16}$/;

function migrate(db) {
  const columns = db.prepare('PRAGMA table_info(users)').all().map((c) => c.name);
  if (!columns.includes('ref_code')) db.exec('ALTER TABLE users ADD COLUMN ref_code TEXT');
  if (!columns.includes('parrain_id')) db.exec('ALTER TABLE users ADD COLUMN parrain_id TEXT');
  if (!columns.includes('parraine_le')) db.exec('ALTER TABLE users ADD COLUMN parraine_le TEXT');
  if (!columns.includes('gains_numero')) db.exec('ALTER TABLE users ADD COLUMN gains_numero TEXT');
  db.exec(`CREATE UNIQUE INDEX IF NOT EXISTS users_ref_code ON users(ref_code) WHERE ref_code IS NOT NULL;
CREATE TABLE IF NOT EXISTS commissions (id TEXT PRIMARY KEY, parrain_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, filleul_id TEXT, source TEXT NOT NULL, source_ref TEXT NOT NULL, achat INTEGER NOT NULL, montant INTEGER NOT NULL, statut TEXT NOT NULL DEFAULT 'due' CHECK(statut IN ('due', 'payee', 'annulee')), created_at TEXT NOT NULL, payee_le TEXT, UNIQUE(source, source_ref));
CREATE INDEX IF NOT EXISTS commissions_parrain ON commissions(parrain_id);`);
}

function nouveauCode() {
  let code = '';
  for (let i = 0; i < 7; i += 1) code += CODE_CHARS[crypto.randomInt(CODE_CHARS.length)];
  return code;
}

function codePour(db, userId) {
  const row = db.prepare('SELECT ref_code FROM users WHERE id = ?').get(userId);
  if (!row) return null;
  if (row.ref_code) return row.ref_code;
  for (let i = 0; i < 5; i += 1) {
    const code = nouveauCode();
    try { if (db.prepare('UPDATE users SET ref_code = ? WHERE id = ? AND ref_code IS NULL').run(code, userId).changes) return code; }
    catch (error) { if (!String(error.message).includes('UNIQUE')) throw error; }
  }
  return db.prepare('SELECT ref_code FROM users WHERE id = ?').get(userId)?.ref_code || null;
}

function lireCookie(req) {
  const raw = String(req.headers.cookie || '').split(';').map((p) => p.trim()).find((p) => p.startsWith(`${COOKIE}=`));
  if (!raw) return null;
  const [code, quand] = decodeURIComponent(raw.slice(COOKIE.length + 1)).split('.');
  const date = Number(quand);
  if (!CODE.test(code || '') || !Number.isFinite(date) || Date.now() - date > JOURS_COOKIE * 86400000) return null;
  return code;
}

function rattacher(db, req, userId, now) {
  const code = lireCookie(req) || (CODE.test(String(req.body?.ref || '')) ? String(req.body.ref) : null);
  if (!code) return false;
  const parrain = db.prepare('SELECT id FROM users WHERE ref_code = ?').get(code);
  if (!parrain || parrain.id === userId) return false;
  return db.prepare('UPDATE users SET parrain_id = ?, parraine_le = ? WHERE id = ? AND parrain_id IS NULL').run(parrain.id, now(), userId).changes > 0;
}

function crediter(db, { userId, source, ref, achat }, now = () => new Date().toISOString()) {
  const montantAchat = Number(achat);
  if (!userId || !ref || !Number.isInteger(montantAchat) || montantAchat <= 0) return null;
  const filleul = db.prepare('SELECT parrain_id, parraine_le FROM users WHERE id = ?').get(userId);
  if (!filleul?.parrain_id || !filleul.parraine_le) return null;
  const fin = new Date(filleul.parraine_le);
  fin.setMonth(fin.getMonth() + MOIS);
  if (new Date(now()) > fin) return null;
  const montant = Math.floor((montantAchat * TAUX) / 100);
  if (montant <= 0) return null;
  const result = db.prepare('INSERT OR IGNORE INTO commissions (id, parrain_id, filleul_id, source, source_ref, achat, montant, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').run(crypto.randomUUID(), filleul.parrain_id, userId, source, String(ref), montantAchat, montant, now());
  if (result.changes) console.log(`Affiliation : commission de ${montant} FCFA (${source} ${ref}).`);
  return result.changes ? montant : null;
}

function annuler(db, source, ref) {
  return db.prepare("UPDATE commissions SET statut = 'annulee' WHERE source = ? AND source_ref = ? AND statut = 'due'").run(source, String(ref)).changes > 0;
}

function setupParrainage(app, { db, getUser, now, isOwner }) {
  migrate(db);
  const publicUrl = () => String(process.env.PUBLIC_URL || 'https://ia.mintaservices.com').replace(/\/+$/, '');
  const limit = rateLimit({ windowMs: 60 * 1000, limit: 30, standardHeaders: true, legacyHeaders: false });

  app.use((req, res, next) => {
    const code = typeof req.query?.ref === 'string' ? req.query.ref.trim().toLowerCase() : '';
    if (req.method === 'GET' && CODE.test(code) && !lireCookie(req)) res.append('Set-Cookie', `${COOKIE}=${encodeURIComponent(`${code}.${Date.now()}`)}; Max-Age=${JOURS_COOKIE * 86400}; Path=/; SameSite=Lax; HttpOnly${req.secure ? '; Secure' : ''}`);
    next();
  });

  app.get('/api/parrainage', limit, (req, res) => {
    const user = req.session.userId ? getUser(req.session.userId) : null;
    const regle = { taux: TAUX, mois: MOIS, jours: JOURS_COOKIE };
    if (!user) return res.json({ regle, connecte: false });
    const code = codePour(db, user.id);
    const filleuls = db.prepare('SELECT COUNT(*) AS n FROM users WHERE parrain_id = ?').get(user.id).n;
    const totaux = db.prepare("SELECT COALESCE(SUM(CASE WHEN statut = 'due' THEN montant END), 0) AS due, COALESCE(SUM(CASE WHEN statut = 'payee' THEN montant END), 0) AS payee FROM commissions WHERE parrain_id = ?").get(user.id);
    const recentes = db.prepare("SELECT source, achat, montant, statut, created_at FROM commissions WHERE parrain_id = ? AND statut != 'annulee' ORDER BY created_at DESC LIMIT 20").all(user.id);
    const numero = db.prepare('SELECT gains_numero FROM users WHERE id = ?').get(user.id)?.gains_numero || '';
    res.set('Cache-Control', 'no-store').json({ regle, connecte: true, code, lien: `${publicUrl()}/?ref=${code}`, filleuls, gains: { aRecevoir: totaux.due, recus: totaux.payee }, commissions: recentes.map((c) => ({ source: c.source, achat: c.achat, montant: c.montant, statut: c.statut, date: c.created_at })), numero });
  });

  app.post('/api/parrainage/numero', limit, (req, res) => {
    if (!req.session.userId) return res.status(401).json({ error: 'Connectez-vous d’abord.' });
    const numero = String(req.body?.numero || '').replace(/[^\d+]/g, '').slice(0, 20);
    if (numero && numero.replace(/\D/g, '').length < 8) return res.status(400).json({ error: 'Numéro Orange Money, Moov ou Wave invalide.' });
    db.prepare('UPDATE users SET gains_numero = ? WHERE id = ?').run(numero || null, req.session.userId);
    res.json({ ok: true, numero });
  });

  app.get('/api/admin/parrainage', limit, (req, res) => {
    if (!isOwner(req)) return res.status(404).json({ error: 'Introuvable.' });
    const rows = db.prepare("SELECT u.email, u.gains_numero AS numero, c.parrain_id, SUM(c.montant) AS montant, COUNT(*) AS nombre FROM commissions c JOIN users u ON u.id = c.parrain_id WHERE c.statut = 'due' GROUP BY c.parrain_id ORDER BY montant DESC").all();
    res.set('Cache-Control', 'no-store').json({ regle: { taux: TAUX, mois: MOIS }, aPayer: rows.map((r) => ({ email: r.email, numero: r.numero || '', montant: r.montant, nombre: r.nombre })) });
  });

  app.post('/api/admin/parrainage/payer', limit, (req, res) => {
    if (!isOwner(req)) return res.status(404).json({ error: 'Introuvable.' });
    const parrain = db.prepare('SELECT id FROM users WHERE email = ?').get(String(req.body?.email || '').trim().toLowerCase());
    if (!parrain) return res.status(404).json({ error: 'Compte introuvable.' });
    const result = db.prepare("UPDATE commissions SET statut = 'payee', payee_le = ? WHERE parrain_id = ? AND statut = 'due'").run(now(), parrain.id);
    console.log(`Affiliation : ${result.changes} commission(s) marquée(s) payée(s).`);
    res.json({ ok: true, payees: result.changes });
  });

  return { rattacher: (req, userId) => rattacher(db, req, userId, now) };
}

module.exports = { setupParrainage, migrate, crediter, annuler, TAUX, MOIS };
