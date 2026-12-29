const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const rateLimit = require('express-rate-limit');
const { mailActif, envoyerEmail } = require('./mail');
const { PLAN_DEVELOPPEUR, accesDeveloppeur, manualInfo } = require('./paiement');

const NIVEAUX = ['apprend', 'publie', 'regulier'];
const COMPETENCES = ['HTML et CSS', 'JavaScript', 'PHP ou WordPress', 'Node.js', 'Python', 'Bases de données', 'Git et GitHub', 'Serveurs Linux et aaPanel', 'API et IA', 'Applications mobiles', 'Design d’interface'];
const PSEUDO = /^[a-z0-9][a-z0-9._-]{2,19}$/;
const TYPES_ANNONCE = ['reunion', 'nouvelle', 'lien'];
const SITE = 'https://mintaservices.com';
const echapper = (t) => String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const ETATS_PROJET = ['actif', 'pause', 'termine'];
const PROJETS_DEPART = [
  { id: 'mande-ia', titre: 'Mande-IA', resume: 'L’assistant qui parle bambara, français et anglais, sur le web et sur WhatsApp. Serveur Node.js, code ouvert.', lien: 'https://github.com/Professor-minta/Mande-IA' },
  { id: 'data-collections', titre: 'Data-Collections', resume: 'L’outil qui recueille des phrases et des voix en bambara pour entraîner nos modèles.', lien: 'https://data.mintaservices.com' },
  { id: 'sites-vitrines', titre: 'Sites vitrines Minta Services', resume: 'Le site principal et les modèles de sites livrés aux entreprises, écoles et cliniques.', lien: 'https://github.com/Professor-minta/Minta-services' }
];
const EN_LIGNE_MS = 5 * 60 * 1000;
const JOURNAL_MAX = 1000;
const DOSSIER_DONNEES = path.join(__dirname, '..', 'data');
const pluriel = (n, mot) => `${n} ${mot}${n > 1 ? 's' : ''}`;
const appareilDe = (req) => { const ua = String(req.get('user-agent') || ''); return /iPhone|iPad/.test(ua) ? 'iPhone ou iPad' : /Android/.test(ua) ? 'téléphone Android' : /Windows/.test(ua) ? 'ordinateur Windows' : /Macintosh/.test(ua) ? 'ordinateur Mac' : /Linux/.test(ua) ? 'ordinateur Linux' : 'appareil inconnu'; };
const texte = (valeur, max) => String(valeur ?? '').replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, ' ').trim().slice(0, max);
const ligne = (valeur, max) => texte(valeur, max * 2).replace(/\s+/g, ' ').slice(0, max);
function lienSur(valeur) {
  const brut = ligne(valeur, 200);
  if (!brut) return '';
  try { const url = new URL(/^https?:\/\//i.test(brut) ? brut : `https://${brut}`); return ['http:', 'https:'].includes(url.protocol) && url.hostname.includes('.') ? url.href : null; } catch { return null; }
}

function migrate(db, now) {
  const neuve = !db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'dev_projets'").get();
  db.exec(`CREATE TABLE IF NOT EXISTS developpeurs (user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE, nom TEXT NOT NULL, pseudo TEXT NOT NULL COLLATE NOCASE UNIQUE, whatsapp TEXT NOT NULL, ville TEXT, niveau TEXT NOT NULL, competences TEXT NOT NULL, lien TEXT, statut TEXT NOT NULL DEFAULT 'actif', numero TEXT UNIQUE, carte_at TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS dev_bienvenue (user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS dev_presence (user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE, vu_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS dev_journal (id INTEGER PRIMARY KEY, created_at TEXT NOT NULL, type TEXT NOT NULL, email TEXT, detail TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS dev_annonces (id TEXT PRIMARY KEY, type TEXT NOT NULL, titre TEXT NOT NULL, texte TEXT, lien TEXT, quand TEXT, lieu TEXT, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS dev_entrees (user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, created_at TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS dev_entrees_membre ON dev_entrees(user_id, created_at);
CREATE TABLE IF NOT EXISTS dev_projets (id TEXT PRIMARY KEY, titre TEXT NOT NULL, resume TEXT NOT NULL, lien TEXT, etat TEXT NOT NULL DEFAULT 'actif', created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS dev_equipe (projet_id TEXT NOT NULL REFERENCES dev_projets(id) ON DELETE CASCADE, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, PRIMARY KEY(projet_id, user_id));
CREATE TABLE IF NOT EXISTS dev_taches (id TEXT PRIMARY KEY, projet_id TEXT NOT NULL REFERENCES dev_projets(id) ON DELETE CASCADE, titre TEXT NOT NULL, statut TEXT NOT NULL DEFAULT 'libre', user_id TEXT REFERENCES users(id) ON DELETE SET NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS dev_messages (id TEXT PRIMARY KEY, projet_id TEXT REFERENCES dev_projets(id) ON DELETE CASCADE, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, texte TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS dev_messages_date ON dev_messages(created_at);
CREATE TABLE IF NOT EXISTS dev_idees (id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, titre TEXT NOT NULL, detail TEXT, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS dev_votes (idee_id TEXT NOT NULL REFERENCES dev_idees(id) ON DELETE CASCADE, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, PRIMARY KEY(idee_id, user_id));`);
  if (neuve) for (const p of PROJETS_DEPART) db.prepare('INSERT INTO dev_projets (id, titre, resume, lien, created_at) VALUES (?, ?, ?, ?, ?)').run(p.id, p.titre, p.resume, p.lien, now());
}

function setupDeveloppeurs(app, { db, getUser, now, id, isOwner }) {
  migrate(db, now);
  const ecritures = rateLimit({ windowMs: 60 * 60 * 1000, limit: 120, standardHeaders: true, legacyHeaders: false, message: { error: 'Trop d’actions en une heure. Réessayez plus tard.' } });
  const profilDe = (userId) => db.prepare('SELECT * FROM developpeurs WHERE user_id = ?').get(userId);
  const profilPublic = (p) => p && { nom: p.nom, pseudo: p.pseudo, whatsapp: p.whatsapp, ville: p.ville || '', niveau: p.niveau, competences: JSON.parse(p.competences), lien: p.lien || '', carte: p.numero ? { numero: p.numero, depuis: p.carte_at } : null };

  function etapeDe(req) {
    const user = req.session.userId ? getUser(req.session.userId) : null;
    if (!user) return { etape: 'compte' };
    const profil = profilDe(user.id);
    const proprietaire = isOwner(req);
    if (proprietaire) return { etape: 'ouvert', user, profil, proprietaire };
    if (profil && profil.statut !== 'actif') return { etape: 'suspendu', user, profil };
    if (!profil) return { etape: 'profil', user };
    return { etape: accesDeveloppeur(db, user.id) ? 'ouvert' : 'paiement', user, profil };
  }

  app.use('/api/developers', rateLimit({ windowMs: 15 * 60 * 1000, limit: 600, standardHeaders: true, legacyHeaders: false, message: { error: 'Trop de demandes. Patientez quelques minutes.' } }), (req, res, next) => {
    res.set('Cache-Control', 'no-store');
    if (req.method === 'POST' && !req.is('application/json')) return res.status(415).json({ error: 'JSON attendu.' });
    req.dev = etapeDe(req);
    if (req.dev.user) db.prepare('INSERT INTO dev_presence (user_id, vu_at) VALUES (?, ?) ON CONFLICT(user_id) DO UPDATE SET vu_at = excluded.vu_at').run(req.dev.user.id, now());
    next();
  });
  function noter(type, email, detail) {
    const { lastInsertRowid } = db.prepare('INSERT INTO dev_journal (created_at, type, email, detail) VALUES (?, ?, ?, ?)').run(now(), type, email || null, detail);
    db.prepare('DELETE FROM dev_journal WHERE id <= ?').run(Number(lastInsertRowid) - JOURNAL_MAX);
  }
  function connexion(req, compte, reussie) {
    const admin = compte.id === proprietaireId();
    if (!admin && req.body?.espace !== 'developers') return;
    noter(reussie ? 'connexion' : 'echec', compte.email, `${reussie ? 'Connexion' : 'Mot de passe refusé'}${admin ? ' au compte admin' : ''}, ${appareilDe(req)}`);
  }
  const enLigne = (vu) => Boolean(vu) && Date.now() - Date.parse(vu) < EN_LIGNE_MS;
  function membresOuverts() {
    const proprio = proprietaireId();
    const lignes = db.prepare("SELECT d.*, p.vu_at FROM developpeurs d LEFT JOIN dev_presence p ON p.user_id = d.user_id WHERE d.statut = 'actif' ORDER BY d.created_at").all().filter((d) => d.user_id !== proprio && accesDeveloppeur(db, d.user_id));
    if (!proprio) return lignes;
    const fondateur = profilDe(proprio) || { user_id: proprio, nom: 'Issa Minta', pseudo: '', niveau: '', competences: '[]' };
    return [{ ...fondateur, fondateur: true, vu_at: db.prepare('SELECT vu_at FROM dev_presence WHERE user_id = ?').get(proprio)?.vu_at }, ...lignes];
  }
  const compter = (liste) => ({ membres: liste.length, enLigne: liste.filter((d) => enLigne(d.vu_at)).length });
  const membre = (req, res, next) => {
    const { etape } = req.dev;
    if (etape === 'ouvert') return next();
    if (etape === 'compte') return res.status(401).json({ error: 'Connectez-vous pour entrer.', etape });
    if (etape === 'suspendu') return res.status(403).json({ error: 'Votre accès est suspendu. Écrivez-nous sur WhatsApp.', etape });
    return res.status(402).json({ error: 'L’espace s’ouvre après le paiement confirmé.', etape });
  };
  const proprietaire = (req, res, next) => (req.dev.proprietaire ? next() : res.status(404).json({ error: 'Introuvable.' }));

  app.get('/api/developers/etat', (req, res) => {
    const { etape, user, profil } = req.dev;
    const compte = user ? db.prepare('SELECT name, phone FROM users WHERE id = ?').get(user.id) : null;
    const attente = user && etape === 'paiement' ? db.prepare("SELECT reference, status FROM payments WHERE user_id = ? AND plan = ? ORDER BY created_at DESC LIMIT 1").get(user.id, PLAN_DEVELOPPEUR.id) : null;
    res.json({
      etape,
      prix: PLAN_DEVELOPPEUR.price,
      competences: COMPETENCES,
      whatsapp: manualInfo().whatsapp,
      groupe: compter(membresOuverts()),
      proprietaire: Boolean(req.dev.proprietaire),
      compte: user ? { email: user.email, nom: compte?.name || '', whatsapp: compte?.phone || '' } : null,
      profil: profilPublic(profil) || null,
      paiement: attente || null
    });
  });

  app.post('/api/developers/profil', ecritures, (req, res) => {
    const { user, etape, profil } = req.dev;
    if (!user) return res.status(401).json({ error: 'Créez d’abord votre compte.' });
    if (etape === 'suspendu') return res.status(403).json({ error: 'Votre accès est suspendu.' });
    const nom = ligne(req.body?.nom, 80);
    const pseudo = String(req.body?.pseudo || '').trim().replace(/^@/, '').toLowerCase();
    const whatsapp = String(req.body?.whatsapp || '').replace(/[^\d+]/g, '').slice(0, 20);
    const niveau = String(req.body?.niveau || '');
    const competences = COMPETENCES.filter((c) => Array.isArray(req.body?.competences) && req.body.competences.includes(c));
    const lien = lienSur(req.body?.lien);
    if (nom.length < 2) return res.status(400).json({ error: 'Entrez votre nom complet.' });
    if (!PSEUDO.test(pseudo)) return res.status(400).json({ error: 'Le nom d’utilisateur a 3 à 20 caractères : lettres sans accent, chiffres, point ou tiret.' });
    if (db.prepare('SELECT 1 FROM developpeurs WHERE pseudo = ? AND user_id != ?').get(pseudo, user.id)) return res.status(409).json({ error: 'Ce nom d’utilisateur est déjà pris. Choisissez-en un autre.' });
    if (whatsapp.replace(/\D/g, '').length < 8) return res.status(400).json({ error: 'Entrez votre numéro de téléphone.' });
    if (!NIVEAUX.includes(niveau)) return res.status(400).json({ error: 'Choisissez votre niveau.' });
    if (!competences.length) return res.status(400).json({ error: 'Cochez au moins une connaissance. Si vous débutez complètement, commencez par Minta Academy.' });
    if (lien === null) return res.status(400).json({ error: 'Ce lien n’est pas valable. Exemple : github.com/votre-nom' });
    const ville = ligne(req.body?.ville, 60) || null;
    db.prepare(`INSERT INTO developpeurs (user_id, nom, pseudo, whatsapp, ville, niveau, competences, lien, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(user_id) DO UPDATE SET nom = excluded.nom, pseudo = excluded.pseudo, whatsapp = excluded.whatsapp, ville = excluded.ville, niveau = excluded.niveau, competences = excluded.competences, lien = excluded.lien, updated_at = excluded.updated_at`).run(user.id, nom, pseudo, whatsapp, ville, niveau, JSON.stringify(competences), lien || null, now(), now());
    if (!profil) { noter('inscription', user.email, `${nom} a rempli son profil`); bienvenue({ ...user, name: nom }); }
    res.json({ ok: true });
  });

  app.post('/api/developers/carte', membre, ecritures, (req, res) => {
    const { user, profil } = req.dev;
    if (!profil) return res.status(400).json({ error: 'Remplissez d’abord votre profil.' });
    if (!profil.numero) {
      let numero;
      do numero = String(crypto.randomInt(1000000, 10000000)); while (db.prepare('SELECT 1 FROM developpeurs WHERE numero = ?').get(numero));
      db.prepare('UPDATE developpeurs SET numero = ?, carte_at = ? WHERE user_id = ? AND numero IS NULL').run(numero, now(), user.id);
    }
    res.json({ carte: profilPublic(profilDe(user.id)).carte });
  });

  app.get('/api/developers/tableau', membre, (req, res) => {
    const moi = req.dev.user.id;
    const equipe = db.prepare('SELECT e.projet_id, d.nom, e.user_id FROM dev_equipe e LEFT JOIN developpeurs d ON d.user_id = e.user_id').all();
    const taches = db.prepare(`SELECT t.id, t.projet_id AS projet, t.titre, t.statut, t.user_id, COALESCE(d.nom, u.name) AS nom FROM dev_taches t LEFT JOIN users u ON u.id = t.user_id LEFT JOIN developpeurs d ON d.user_id = t.user_id ORDER BY t.statut = 'faite', t.created_at`).all();
    const proprio = proprietaireId();
    const messages = db.prepare('SELECT m.id, m.projet_id AS projet, m.texte, m.created_at AS date, m.user_id, COALESCE(d.nom, u.name) AS nom FROM dev_messages m JOIN users u ON u.id = m.user_id LEFT JOIN developpeurs d ON d.user_id = m.user_id ORDER BY m.created_at DESC LIMIT 100').all();
    const idees = db.prepare('SELECT i.id, i.titre, i.detail, i.created_at AS date, i.user_id, COALESCE(d.nom, u.name) AS nom, (SELECT COUNT(*) FROM dev_votes v WHERE v.idee_id = i.id) AS votes, EXISTS(SELECT 1 FROM dev_votes v WHERE v.idee_id = i.id AND v.user_id = ?) AS vote FROM dev_idees i JOIN users u ON u.id = i.user_id LEFT JOIN developpeurs d ON d.user_id = i.user_id ORDER BY votes DESC, i.created_at DESC LIMIT 100').all(moi);
    const signe = ({ user_id, nom, ...reste }) => ({ ...reste, nom: nom || (user_id === proprio ? 'Issa Minta' : 'Membre'), moi: user_id === moi, fondateur: user_id === proprio });
    res.json({
      annonces: db.prepare('SELECT id, type, titre, texte, lien, quand, lieu, created_at AS date FROM dev_annonces ORDER BY created_at DESC LIMIT 30').all(),
      projets: db.prepare("SELECT id, titre, resume, lien, etat FROM dev_projets ORDER BY etat = 'termine', created_at").all().map((p) => ({ ...p, equipe: equipe.filter((e) => e.projet_id === p.id).map((e) => e.nom || 'Issa Minta'), rejoint: equipe.some((e) => e.projet_id === p.id && e.user_id === moi) })),
      taches: taches.map((t) => (t.user_id ? signe(t) : { id: t.id, projet: t.projet, titre: t.titre, statut: t.statut, nom: null, moi: false })),
      messages: messages.reverse().map(signe),
      idees: idees.map((i) => ({ ...signe(i), vote: Boolean(i.vote) })),
      membres: membresOuverts().map((d) => ({ nom: d.nom, pseudo: d.pseudo, ville: d.ville || '', niveau: d.niveau, competences: JSON.parse(d.competences), lien: d.lien || '', projets: equipe.filter((e) => e.user_id === d.user_id).map((e) => e.projet_id), moi: d.user_id === moi, fondateur: Boolean(d.fondateur), enLigne: enLigne(d.vu_at) }))
    });
  });

  app.get('/api/developers/presence', membre, (req, res) => {
    const liste = membresOuverts();
    res.json({ membres: liste.length, enLigne: liste.filter((d) => enLigne(d.vu_at)).map((d) => d.pseudo) });
  });
  const proprietaireId = () => {
    const email = String(process.env.PAIEMENT_ADMIN || process.env.STATS_PROPRIETAIRE || process.env.GMAIL_PROPRIETAIRE || process.env.DRIVE_PROPRIETAIRE || '').trim().toLowerCase();
    return email ? db.prepare('SELECT id FROM users WHERE email = ?').get(email)?.id || null : null;
  };

  const projet = (projetId) => db.prepare('SELECT * FROM dev_projets WHERE id = ?').get(String(projetId || ''));

  app.post('/api/developers/projets/:id/rejoindre', membre, ecritures, (req, res) => {
    const p = projet(req.params.id);
    if (!p) return res.status(404).json({ error: 'Projet introuvable.' });
    if (req.body?.oui === false) db.prepare('DELETE FROM dev_equipe WHERE projet_id = ? AND user_id = ?').run(p.id, req.dev.user.id);
    else db.prepare('INSERT OR IGNORE INTO dev_equipe (projet_id, user_id) VALUES (?, ?)').run(p.id, req.dev.user.id);
    res.json({ ok: true });
  });

  app.post('/api/developers/projets', membre, proprietaire, (req, res) => {
    const titre = ligne(req.body?.titre, 80);
    const resume = ligne(req.body?.resume, 300);
    const lien = lienSur(req.body?.lien);
    const etat = ETATS_PROJET.includes(req.body?.etat) ? req.body.etat : 'actif';
    if (titre.length < 2 || resume.length < 5) return res.status(400).json({ error: 'Donnez un titre et une description.' });
    if (lien === null) return res.status(400).json({ error: 'Ce lien n’est pas valable.' });
    if (req.body?.id) {
      const maj = db.prepare('UPDATE dev_projets SET titre = ?, resume = ?, lien = ?, etat = ? WHERE id = ?').run(titre, resume, lien || null, etat, String(req.body.id));
      if (!maj.changes) return res.status(404).json({ error: 'Projet introuvable.' });
    } else db.prepare('INSERT INTO dev_projets (id, titre, resume, lien, etat, created_at) VALUES (?, ?, ?, ?, ?, ?)').run(id(), titre, resume, lien || null, etat, now());
    res.json({ ok: true });
  });

  app.post('/api/developers/taches', membre, ecritures, (req, res) => {
    const p = projet(req.body?.projet);
    const titre = ligne(req.body?.titre, 160);
    if (!p) return res.status(404).json({ error: 'Projet introuvable.' });
    if (titre.length < 3) return res.status(400).json({ error: 'Décrivez la tâche.' });
    db.prepare('INSERT INTO dev_taches (id, projet_id, titre, created_at, updated_at) VALUES (?, ?, ?, ?, ?)').run(id(), p.id, titre, now(), now());
    res.status(201).json({ ok: true });
  });

  app.post('/api/developers/taches/:id', membre, ecritures, (req, res) => {
    const moi = req.dev.user.id;
    const action = String(req.body?.action || '');
    const tache = db.prepare('SELECT * FROM dev_taches WHERE id = ?').get(req.params.id);
    if (!tache) return res.status(404).json({ error: 'Tâche introuvable.' });
    const autorise = tache.user_id === moi || req.dev.proprietaire;
    if (action === 'prendre') {
      const prise = db.prepare("UPDATE dev_taches SET statut = 'en-cours', user_id = ?, updated_at = ? WHERE id = ? AND statut = 'libre'").run(moi, now(), tache.id);
      if (!prise.changes) return res.status(409).json({ error: 'Un autre membre vient de prendre cette tâche.' });
    } else if (['laisser', 'finir', 'supprimer'].includes(action) && !autorise) return res.status(403).json({ error: 'Seul le membre qui a pris la tâche peut la modifier.' });
    else if (action === 'laisser') db.prepare("UPDATE dev_taches SET statut = 'libre', user_id = NULL, updated_at = ? WHERE id = ?").run(now(), tache.id);
    else if (action === 'finir') db.prepare("UPDATE dev_taches SET statut = 'faite', updated_at = ? WHERE id = ?").run(now(), tache.id);
    else if (action === 'supprimer' && req.dev.proprietaire) db.prepare('DELETE FROM dev_taches WHERE id = ?').run(tache.id);
    else return res.status(400).json({ error: 'Action inconnue.' });
    res.json({ ok: true });
  });

  app.post('/api/developers/messages', membre, ecritures, (req, res) => {
    const contenu = texte(req.body?.texte, 2000);
    const p = req.body?.projet ? projet(req.body.projet) : null;
    if (!contenu) return res.status(400).json({ error: 'Écrivez votre message.' });
    if (req.body?.projet && !p) return res.status(404).json({ error: 'Projet introuvable.' });
    db.prepare('INSERT INTO dev_messages (id, projet_id, user_id, texte, created_at) VALUES (?, ?, ?, ?, ?)').run(id(), p?.id || null, req.dev.user.id, contenu, now());
    res.status(201).json({ ok: true });
  });

  app.post('/api/developers/idees', membre, ecritures, (req, res) => {
    const titre = ligne(req.body?.titre, 100);
    if (titre.length < 3) return res.status(400).json({ error: 'Donnez un titre à votre idée.' });
    db.prepare('INSERT INTO dev_idees (id, user_id, titre, detail, created_at) VALUES (?, ?, ?, ?, ?)').run(id(), req.dev.user.id, titre, texte(req.body?.detail, 1000) || null, now());
    res.status(201).json({ ok: true });
  });

  app.post('/api/developers/idees/:id/vote', membre, ecritures, (req, res) => {
    if (!db.prepare('SELECT 1 FROM dev_idees WHERE id = ?').get(req.params.id)) return res.status(404).json({ error: 'Idée introuvable.' });
    const retire = db.prepare('DELETE FROM dev_votes WHERE idee_id = ? AND user_id = ?').run(req.params.id, req.dev.user.id);
    if (!retire.changes) db.prepare('INSERT INTO dev_votes (idee_id, user_id) VALUES (?, ?)').run(req.params.id, req.dev.user.id);
    res.json({ ok: true, vote: !retire.changes });
  });

  app.post('/api/developers/supprimer', membre, (req, res) => {
    const table = { message: 'dev_messages', idee: 'dev_idees', ...(req.dev.proprietaire && { annonce: 'dev_annonces' }) }[String(req.body?.type)];
    if (!table) return res.status(400).json({ error: 'Élément inconnu.' });
    const efface = req.dev.proprietaire ? db.prepare(`DELETE FROM ${table} WHERE id = ?`).run(String(req.body.id)) : db.prepare(`DELETE FROM ${table} WHERE id = ? AND user_id = ?`).run(String(req.body.id), req.dev.user.id);
    if (!efface.changes) return res.status(404).json({ error: 'Introuvable.' });
    if (req.dev.proprietaire) noter('admin', req.dev.user.email, `Suppression : ${req.body.type}`);
    res.json({ ok: true });
  });

  app.post('/api/developers/annonces', membre, proprietaire, (req, res) => {
    const type = TYPES_ANNONCE.includes(req.body?.type) ? req.body.type : 'nouvelle';
    const titre = ligne(req.body?.titre, 120);
    const lien = lienSur(req.body?.lien);
    const quand = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(String(req.body?.quand || '')) ? req.body.quand : null;
    if (titre.length < 3) return res.status(400).json({ error: 'Donnez un titre à l’annonce.' });
    if (lien === null) return res.status(400).json({ error: 'Ce lien n’est pas valable.' });
    if (type === 'reunion' && !quand) return res.status(400).json({ error: 'Choisissez la date et l’heure de la réunion.' });
    db.prepare('INSERT INTO dev_annonces (id, type, titre, texte, lien, quand, lieu, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').run(id(), type, titre, texte(req.body?.texte, 2000) || null, lien || null, type === 'reunion' ? quand : null, type === 'reunion' ? ligne(req.body?.lieu, 120) || null : null, now());
    noter('admin', req.dev.user.email, `Annonce publiée : ${titre}`);
    res.status(201).json({ ok: true });
  });

  app.post('/api/developers/scan', membre, proprietaire, (req, res) => {
    const numero = String(req.body?.code || '').replace(/\s/g, '').match(/^(?:MSD-?)?(\d{7})$/i)?.[1];
    const profil = numero ? db.prepare('SELECT * FROM developpeurs WHERE numero = ?').get(numero) : null;
    if (!profil) return res.json({ ok: false, raison: 'Ce code n’existe pas dans nos cartes.' });
    const fiche = { nom: profil.nom, pseudo: profil.pseudo, numero: profil.numero };
    if (profil.statut !== 'actif') return res.json({ ok: false, raison: 'Ce membre n’a plus accès au groupe.', ...fiche });
    if (profil.user_id !== req.dev.user.id && !accesDeveloppeur(db, profil.user_id)) return res.json({ ok: false, raison: 'Le paiement n’est pas confirmé.', ...fiche });
    const depuis = new Date(Date.now() - 12 * 60 * 60 * 1000).toISOString();
    const dejaVu = db.prepare('SELECT created_at FROM dev_entrees WHERE user_id = ? AND created_at > ? ORDER BY created_at DESC LIMIT 1').get(profil.user_id, depuis)?.created_at || null;
    db.prepare('INSERT INTO dev_entrees (user_id, created_at) VALUES (?, ?)').run(profil.user_id, now());
    noter('entree', null, `${profil.nom} est entré à la réunion`);
    res.json({ ok: true, ...fiche, dejaVu });
  });

  app.get('/api/developers/inscriptions', membre, proprietaire, (req, res) => {
    const rows = db.prepare(`SELECT d.*, u.email, p.vu_at FROM developpeurs d JOIN users u ON u.id = d.user_id LEFT JOIN dev_presence p ON p.user_id = d.user_id ORDER BY d.created_at DESC LIMIT 300`).all();
    const sansProfil = db.prepare('SELECT u.name AS nom, u.email, p.vu_at AS vu FROM dev_presence p JOIN users u ON u.id = p.user_id LEFT JOIN developpeurs d ON d.user_id = p.user_id WHERE d.user_id IS NULL AND p.user_id != ? ORDER BY p.vu_at DESC LIMIT 100').all(req.dev.user.id);
    res.json({ sansProfil: sansProfil.map((c) => ({ ...c, enLigne: enLigne(c.vu) })), inscriptions: rows.map((d) => ({ id: d.user_id, email: d.email, ...profilPublic(d), statut: d.statut, date: d.created_at, vu: d.vu_at, enLigne: enLigne(d.vu_at), paye: accesDeveloppeur(db, d.user_id), reference: db.prepare('SELECT reference FROM payments WHERE user_id = ? AND plan = ? ORDER BY status = \'paid\' DESC, created_at DESC LIMIT 1').get(d.user_id, PLAN_DEVELOPPEUR.id)?.reference || null })) });
  });

  app.post('/api/developers/inscriptions/statut', membre, proprietaire, (req, res) => {
    const cible = profilDe(String(req.body?.id || ''));
    const statut = String(req.body?.statut || '');
    if (!cible) return res.status(404).json({ error: 'Membre introuvable.' });
    if (cible.user_id === req.dev.user.id) return res.status(400).json({ error: 'Votre compte est permanent.' });
    if (!['actif', 'suspendu', 'supprime'].includes(statut)) return res.status(400).json({ error: 'Statut inconnu.' });
    db.transaction(() => {
      db.prepare('UPDATE developpeurs SET statut = ?, updated_at = ? WHERE user_id = ?').run(statut, now(), cible.user_id);
      if (statut !== 'supprime') return;
      for (const table of ['dev_messages', 'dev_idees', 'dev_votes', 'dev_equipe', 'dev_entrees']) db.prepare(`DELETE FROM ${table} WHERE user_id = ?`).run(cible.user_id);
      db.prepare("UPDATE dev_taches SET statut = 'libre', user_id = NULL, updated_at = ? WHERE user_id = ? AND statut = 'en-cours'").run(now(), cible.user_id);
      db.prepare('UPDATE developpeurs SET numero = NULL, carte_at = NULL WHERE user_id = ?').run(cible.user_id);
    })();
    noter('admin', req.dev.user.email, `${cible.nom} : ${{ actif: 'accès réactivé', suspendu: 'accès suspendu', supprime: 'retiré du groupe' }[statut]}`);
    res.json({ ok: true });
  });

  async function essai(nom, lire, faire) {
    try { return { nom, etat: 'ok', detail: await lire() }; }
    catch (error) { return { nom, etat: 'erreur', detail: error.visible || 'Pas de réponse. Réessayez dans quelques minutes.', faire }; }
  }
  const probleme = (visible) => { throw Object.assign(new Error(visible), { visible }); };
  const enAttente = () => db.prepare("SELECT COUNT(*) AS n FROM payments WHERE plan = ? AND status = 'pending'").get(PLAN_DEVELOPPEUR.id).n;
  function chiffres() {
    const groupe = compter(membresOuverts());
    return { ...groupe, inscrits: db.prepare('SELECT COUNT(*) AS n FROM developpeurs').get().n, paiements: enAttente() };
  }
  const etats = () => Promise.all([
    essai('Compte admin', () => (proprietaireId() ? 'Votre compte est reconnu, accès permanent.' : probleme('L’e-mail admin n’a pas encore de compte.')), 'Vérifiez PAIEMENT_ADMIN dans le .env de Mande-IA, puis créez le compte avec cet e-mail.'),
    essai('Page du dashboard', async () => { const r = await fetch(PLAN_DEVELOPPEUR.retour, { signal: AbortSignal.timeout(10000) }); return r.ok ? 'La page est en ligne.' : probleme(`Le site répond avec le code ${r.status}.`); }, 'Relancez la mise à jour du site Minta Services.'),
    essai('Base de données', () => { if (db.pragma('quick_check', { simple: true }) !== 'ok') probleme('La base a une erreur.'); const c = chiffres(); return `${pluriel(c.inscrits, 'inscription')}, ${pluriel(c.membres, 'membre')} avec accès, ${c.enLigne} en ligne.`; }, 'Ne supprimez rien. Gardez une copie du dossier data, puis demandez de l’aide.'),
    essai('Paiements', () => { const moyens = manualInfo().moyens.map((m) => m.nom); if (!moyens.length) probleme('Aucun numéro de paiement n’est réglé.'); const n = enAttente(); return `${moyens.join(', ')}. ${n ? `${pluriel(n, 'paiement')} à vérifier.` : 'Aucun paiement à vérifier.'}`; }, 'Ajoutez vos numéros PAIEMENT_MANUEL_... dans le .env de Mande-IA, puis redémarrez.'),
    essai('E-mails', async () => {
      if (!mailActif()) probleme('L’envoi d’e-mails n’est pas réglé.');
      const r = await fetch('https://api.brevo.com/v3/account', { headers: { 'api-key': process.env.BREVO_API_KEY, accept: 'application/json' }, signal: AbortSignal.timeout(10000) });
      return r.ok ? 'Brevo accepte la clé, les e-mails de bienvenue peuvent partir.' : probleme(`Brevo refuse la clé (code ${r.status}).`);
    }, 'Vérifiez BREVO_API_KEY et MAIL_FROM dans le .env de Mande-IA, puis redémarrez.'),
    essai('Espace disque', () => { const d = fs.statfsSync(fs.existsSync(DOSSIER_DONNEES) ? DOSSIER_DONNEES : __dirname); const libre = (d.bavail * d.bsize) / 1e9; return libre < 2 ? probleme(`Il reste seulement ${libre.toFixed(1)} Go sur le serveur.`) : `${Math.round(libre)} Go libres sur le serveur.`; }, 'Libérez de la place sur le serveur dans aaPanel.')
  ]);

  app.get('/api/developers/diagnostic', membre, proprietaire, async (req, res, next) => {
    try {
      const paiements = db.prepare("SELECT p.paid_at, p.amount, u.email FROM payments p JOIN users u ON u.id = p.user_id WHERE p.plan = ? AND p.status = 'paid' AND p.paid_at IS NOT NULL ORDER BY p.paid_at DESC LIMIT 30").all(PLAN_DEVELOPPEUR.id);
      const journal = [
        ...db.prepare('SELECT created_at AS date, type, email, detail FROM dev_journal ORDER BY id DESC LIMIT 60').all(),
        ...paiements.map((p) => ({ date: p.paid_at, type: 'paiement', email: p.email, detail: `Paiement confirmé, ${p.amount.toLocaleString('fr-FR').replace(/\s/g, ' ')} FCFA` }))
      ].sort((a, b) => b.date.localeCompare(a.date)).slice(0, 60);
      res.json({ etats: await etats(), chiffres: chiffres(), journal });
    } catch (error) { next(error); }
  });

  function envoyerA(user, { sujet, titre, lignes, bouton, note }) {
    const bonjour = user.name ? `Bonjour ${user.name},` : 'Bonjour,';
    const lien = PLAN_DEVELOPPEUR.retour;
    return envoyerEmail({
      a: user.email,
      nom: 'Minta Services',
      sujet,
      texte: `${bonjour}\n\n${lignes.join('\n\n')}\n\n${bouton} : ${lien}\n\n${note}\n\nMinta Services`,
      html: `<div style="font-family:Arial,sans-serif;max-width:480px;margin:auto;color:#0f2557"><p style="margin:0 0 12px"><img src="${SITE}/assets/logos/minta-services.png" alt="Minta Services" width="64" height="64" style="display:block;border:0"></p><h2 style="margin:0 0 12px">${titre}</h2><p>${echapper(bonjour)}</p>${lignes.map((l) => `<p>${echapper(l)}</p>`).join('')}<p style="margin:24px 0"><a href="${lien}" style="background:#f28c28;color:#1d1205;padding:12px 22px;border-radius:10px;text-decoration:none;font-weight:bold">${bouton}</a></p><p style="color:#475569;font-size:14px">${echapper(note)}</p><p style="color:#475569;font-size:13px">Minta Services</p></div>`
    });
  }

  function bienvenue(user) {
    if (!user?.email || user.id === proprietaireId() || !mailActif() || !db.prepare('INSERT OR IGNORE INTO dev_bienvenue (user_id, created_at) VALUES (?, ?)').run(user.id, now()).changes) return;
    envoyerA(user, {
      sujet: 'Merci d’avoir créé votre compte sur le Developer Dashboard',
      titre: 'Bienvenue chez Minta Services',
      lignes: ['Merci d’avoir créé votre compte sur le Developer Dashboard. Minta Services vous remercie de vouloir construire nos outils avec nous.', `Pour entrer, remplissez votre profil puis réglez le droit d’entrée de ${PLAN_DEVELOPPEUR.price.toLocaleString('fr-FR').replace(/\s/g, ' ')} FCFA. L’espace s’ouvre dès que le paiement est confirmé.`],
      bouton: 'Continuer mon inscription',
      note: 'Si vous n’avez pas créé ce compte, écrivez-nous à contact@mintaservices.com.'
    }).catch((error) => { db.prepare('DELETE FROM dev_bienvenue WHERE user_id = ?').run(user.id); console.error('E-mail de bienvenue développeur :', error.message); });
  }

  return {
    connexion,
    etats,
    chiffres,
    bienvenue: (userId) => bienvenue(getUser(userId)),
    annoncerAcces(user) {
      if (!user?.email || !mailActif()) return;
      envoyerA(user, {
        sujet: 'Votre accès au Developer Dashboard est ouvert',
        titre: 'Votre accès est ouvert',
        lignes: ['Merci, votre paiement est confirmé. Le Developer Dashboard vous est ouvert.', 'Créez votre carte développeur : son QR code vous sera demandé à l’entrée de nos réunions. Choisissez ensuite un projet et prenez votre première tâche.'],
        bouton: 'Ouvrir le dashboard',
        note: `Connectez-vous avec ${user.email}.`
      }).catch((error) => console.error('E-mail accès développeur :', error.message));
    }
  };
}

module.exports = { setupDeveloppeurs };
