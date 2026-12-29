const crypto = require('crypto');
const path = require('path');
const rateLimit = require('express-rate-limit');
const CATALOGUE = require('./catalogue.json');
const { crediter, annuler } = require('./parrainage');

const ADMIN_PAGE = path.join(__dirname, 'commandes.html');
const STATUTS = ['en_attente', 'payee', 'livree', 'annulee'];
const REF_CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const DOMAIN_NAME = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;

function reference() {
  let code = '';
  for (let i = 0; i < 6; i += 1) code += REF_CHARS[crypto.randomInt(REF_CHARS.length)];
  return `MS-${code}`;
}

const DEMANDE_OFFRES = {
  'formation-tech': { libelle: 'Formation tech Minta Academy', prix: 75000 },
  'formation-etudiant': { libelle: 'Formation tech Minta Academy, tarif étudiant', prix: 50000 },
  'formation-atelier': { libelle: 'Atelier d’une journée Minta Academy', prix: 15000 },
  'formation-entreprise': { libelle: 'Formation Minta Academy en entreprise (devis)', prix: null },
  'practical-english': { libelle: 'Practical English Minta Academy (par mois)', prix: 15000 },
  'maquette-vitrine': { libelle: 'Maquette gratuite de site vitrine', prix: 0 },
  'vitrine-essentiel': { libelle: 'Pack site vitrine Essentiel (1re année)', prix: 45000 },
  'vitrine-business': { libelle: 'Pack site vitrine Business (1re année)', prix: 75000 },
  'mande-ia-entreprise': { libelle: 'Mande-IA installé en entreprise (devis)', prix: null },
};
const DEMANDE_STATUTS = ['nouvelle', 'contactee', 'payee', 'annulee'];
const clip = (v, n) => String(v ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, n);

function publicCatalogue() {
  return Object.entries(CATALOGUE).map(([type, item]) => ({ type, titre: item.titre, description: item.description, extensions: item.extensions || null, formules: item.formules || null }));
}

function price(type, detail) {
  const item = CATALOGUE[type];
  if (!item) return { ok: false };
  if (type === 'domaine') {
    const ext = item.extensions.find((e) => e.id === detail.extension);
    return ext ? { ok: true, prix: ext.prix, label: `${detail.nom}${ext.id}` } : { ok: false };
  }
  const formule = item.formules.find((f) => f.id === detail.formule);
  return formule ? { ok: true, prix: formule.prix, label: formule.nom } : { ok: false };
}

function setupCommandes(app, { db, getUser, now, id, manualInfo, sites }) {
  db.exec(`CREATE TABLE IF NOT EXISTS commandes (id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, reference TEXT UNIQUE NOT NULL, type TEXT NOT NULL, libelle TEXT NOT NULL, details TEXT NOT NULL, montant INTEGER, whatsapp TEXT NOT NULL, statut TEXT NOT NULL DEFAULT 'en_attente', note TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS commandes_user ON commandes(user_id);`);

  const orderLimit = rateLimit({ windowMs: 60 * 60 * 1000, limit: 10, standardHeaders: true, legacyHeaders: false, message: { error: 'Trop de commandes en une heure. Écrivez-nous sur WhatsApp.' } });
  const adminLimit = rateLimit({ windowMs: 60 * 1000, limit: 60, standardHeaders: true, legacyHeaders: false });
  const ownerEmail = () => String(process.env.PAIEMENT_ADMIN || process.env.STATS_PROPRIETAIRE || process.env.GMAIL_PROPRIETAIRE || process.env.DRIVE_PROPRIETAIRE || '').trim().toLowerCase();
  const isOwner = (req) => { const owner = ownerEmail(); const user = req.session?.userId ? getUser(req.session.userId) : null; return Boolean(owner && user && String(user.email || '').toLowerCase() === owner); };
  const adminJson = (req, res, next) => (isOwner(req) ? next() : res.status(404).json({ error: 'Introuvable.' }));
  const publicOrder = (row) => ({ reference: row.reference, type: row.type, libelle: row.libelle, montant: row.montant, statut: row.statut, createdAt: row.created_at, updatedAt: row.updated_at });

  db.exec(`CREATE TABLE IF NOT EXISTS demandes (id TEXT PRIMARY KEY, reference TEXT UNIQUE NOT NULL, offre TEXT NOT NULL, libelle TEXT NOT NULL, montant INTEGER, nom TEXT NOT NULL, whatsapp TEXT NOT NULL, ville TEXT, note TEXT, source TEXT, statut TEXT NOT NULL DEFAULT 'nouvelle', created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS demandes_date ON demandes(created_at);`);
  const demandeLimit = rateLimit({ windowMs: 60 * 60 * 1000, limit: 6, standardHeaders: true, legacyHeaders: false, message: { error: 'Trop de demandes en une heure. Écrivez-nous sur WhatsApp.' } });

  app.post('/api/demandes', demandeLimit, (req, res) => {
    if (req.body?.site_web) return res.status(201).json({ ok: true });
    const offre = DEMANDE_OFFRES[String(req.body?.offre || '')];
    if (!offre) return res.status(400).json({ error: 'Choisissez une offre.' });
    const nom = clip(req.body?.nom, 80);
    if (nom.length < 2) return res.status(400).json({ error: 'Entrez votre nom.' });
    const whatsapp = String(req.body?.whatsapp || '').replace(/[^\d+]/g, '').slice(0, 20);
    if (whatsapp.replace(/\D/g, '').length < 8) return res.status(400).json({ error: 'Entrez votre numéro WhatsApp.' });
    const source = clip(req.body?.source, 160);
    const ville = clip(req.body?.ville, 80) || null;
    const note = clip(req.body?.note, 600) || null;
    const offreId = String(req.body.offre);
    const existante = db.prepare("SELECT reference FROM demandes WHERE whatsapp = ? AND offre = ? AND statut = 'nouvelle' AND created_at > ?").get(whatsapp, offreId, new Date(Date.now() - 3 * 24 * 60 * 60 * 1000).toISOString());
    const stamp = now();
    const ref = existante?.reference || reference().replace('MS-', 'PUB-');
    if (!existante) db.prepare('INSERT INTO demandes (id, reference, offre, libelle, montant, nom, whatsapp, ville, note, source, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').run(id(), ref, offreId, offre.libelle, offre.prix, nom, whatsapp, ville, note, source || null, stamp, stamp);
    console.log(`Demande ${ref} : ${offre.libelle}${source ? ` (${source})` : ''}.`);
    const info = manualInfo();
    res.status(201).json({ reference: ref, libelle: offre.libelle, montant: offre.prix, paiement: offre.prix && info.moyens.length ? info : null, whatsapp: info.whatsapp });
  });

  app.get('/api/admin/demandes', adminLimit, adminJson, (req, res) => {
    const rows = db.prepare('SELECT * FROM demandes ORDER BY created_at DESC LIMIT 300').all();
    res.set('Cache-Control', 'no-store').json({ demandes: rows });
  });

  app.post('/api/admin/demandes/statut', adminLimit, adminJson, (req, res) => {
    const statut = String(req.body?.statut || '');
    if (!DEMANDE_STATUTS.includes(statut)) return res.status(400).json({ error: 'Statut inconnu.' });
    const updated = db.prepare('UPDATE demandes SET statut = ?, updated_at = ? WHERE reference = ?').run(statut, now(), String(req.body?.reference || '').trim().toUpperCase());
    if (!updated.changes) return res.status(404).json({ error: 'Demande introuvable.' });
    res.json({ ok: true });
  });

  app.get('/api/commandes/catalogue', (req, res) => res.json({ catalogue: publicCatalogue() }));

  app.get('/api/commandes', (req, res) => {
    if (!req.session.userId) return res.json({ commandes: [] });
    res.json({ commandes: db.prepare('SELECT * FROM commandes WHERE user_id = ? ORDER BY created_at DESC LIMIT 50').all(req.session.userId).map(publicOrder) });
  });

  app.post('/api/commandes', orderLimit, (req, res) => {
    const user = req.session.userId ? getUser(req.session.userId) : null;
    if (!user) return res.status(401).json({ error: 'Connectez-vous pour passer commande.' });
    const type = String(req.body?.type || '');
    if (!CATALOGUE[type]) return res.status(400).json({ error: 'Choisissez un service.' });
    const whatsapp = String(req.body?.whatsapp || '').replace(/[^\d+]/g, '').slice(0, 20);
    if (whatsapp.replace(/\D/g, '').length < 8) return res.status(400).json({ error: 'Entrez votre numéro WhatsApp pour recevoir la confirmation.' });
    const detail = { formule: String(req.body?.formule || ''), extension: String(req.body?.extension || ''), nom: String(req.body?.nom || '').trim().toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').replace(/\.[a-z.]+$/, ''), domaineExistant: String(req.body?.domaineExistant || '').trim().slice(0, 120), site: String(req.body?.site || '').slice(0, 60), note: String(req.body?.note || '').trim().slice(0, 600) };
    if (type === 'domaine' && !DOMAIN_NAME.test(detail.nom)) return res.status(400).json({ error: 'Le nom de domaine ne peut contenir que des lettres, des chiffres et des tirets.' });
    const offer = price(type, detail);
    if (!offer.ok) return res.status(400).json({ error: 'Choisissez une formule.' });
    const recent = db.prepare("SELECT COUNT(*) AS n FROM commandes WHERE user_id = ? AND statut = 'en_attente'").get(user.id).n;
    if (recent >= 5) return res.status(429).json({ error: 'Vous avez déjà 5 commandes en attente. Nous vous contactons sur WhatsApp.' });
    let siteSlug = '';
    if (detail.site) { const site = db.prepare('SELECT slug FROM sites WHERE id = ? AND user_id = ?').get(detail.site, user.id); siteSlug = site?.slug || ''; }
    const row = { id: id(), reference: reference(), stamp: now() };
    const details = JSON.stringify({ ...detail, site: siteSlug });
    db.prepare('INSERT INTO commandes (id, user_id, reference, type, libelle, details, montant, whatsapp, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').run(row.id, user.id, row.reference, type, offer.label, details, Number.isInteger(offer.prix) ? offer.prix : null, whatsapp, row.stamp, row.stamp);
    console.log(`Commande ${row.reference} : ${CATALOGUE[type].titre} · ${offer.label}.`);
    const info = manualInfo();
    res.status(201).json({ commande: publicOrder(db.prepare('SELECT * FROM commandes WHERE id = ?').get(row.id)), paiement: Number.isInteger(offer.prix) && info.moyens.length ? info : null, whatsapp: info.whatsapp });
  });

  app.get('/admin/commandes', adminLimit, (req, res) => {
    if (!isOwner(req)) return res.status(404).send('Introuvable.');
    res.set('Cache-Control', 'no-store').sendFile(ADMIN_PAGE);
  });

  app.get('/api/admin/commandes', adminLimit, adminJson, (req, res) => {
    const rows = db.prepare('SELECT c.*, u.email FROM commandes c JOIN users u ON u.id = c.user_id ORDER BY c.created_at DESC LIMIT 300').all();
    res.set('Cache-Control', 'no-store').json({ commandes: rows.map((r) => ({ ...publicOrder(r), email: r.email, whatsapp: r.whatsapp, details: JSON.parse(r.details || '{}'), note: r.note })), sites: sites.list() });
  });

  app.post('/api/admin/commandes/statut', adminLimit, adminJson, (req, res) => {
    const statut = String(req.body?.statut || '');
    if (!STATUTS.includes(statut)) return res.status(400).json({ error: 'Statut inconnu.' });
    const note = String(req.body?.note || '').trim().slice(0, 300) || null;
    const montant = Number.parseInt(String(req.body?.montant ?? '').replace(/\D/g, ''), 10);
    const reference = String(req.body?.reference || '').trim().toUpperCase();
    const updated = db.prepare('UPDATE commandes SET statut = ?, note = COALESCE(?, note), montant = COALESCE(montant, ?), updated_at = ? WHERE reference = ?').run(statut, note, Number.isInteger(montant) && montant > 0 ? montant : null, now(), reference);
    if (!updated.changes) return res.status(404).json({ error: 'Commande introuvable.' });
    const commande = db.prepare('SELECT user_id, montant FROM commandes WHERE reference = ?').get(reference);
    if (statut === 'payee' || statut === 'livree') crediter(db, { userId: commande.user_id, source: 'commande', ref: reference, achat: commande.montant }, now);
    if (statut === 'annulee') annuler(db, 'commande', reference);
    res.json({ ok: true });
  });

  app.post('/api/admin/sites/statut', adminLimit, adminJson, (req, res) => {
    const statut = req.body?.statut === 'suspendu' ? 'suspendu' : 'actif';
    if (!sites.setStatus(req.body?.id, statut)) return res.status(404).json({ error: 'Site introuvable.' });
    res.json({ ok: true });
  });
}

module.exports = { setupCommandes, publicCatalogue };
