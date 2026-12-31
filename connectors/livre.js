const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const express = require('express');
const rateLimit = require('express-rate-limit');
const { mailActif, envoyerEmail } = require('./mail');
const { PLAN_LIVRE, aPaye, manualInfo } = require('./paiement');

const DOSSIER = path.join(__dirname, '..', 'data', 'livre');
const FICHIER = path.join(DOSSIER, 'livre.pdf');
const NOM_FICHIER = 'architecture-minta-services.pdf';
const TAILLE_MAX_MO = 40;
const LECTEUR = `${(process.env.PUBLIC_URL || 'https://ia.mintaservices.com').replace(/\/+$/, '')}/livre/lire`;
const echapper = (t) => String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

function setupLivre(app, { db, getUser, now, isOwner }) {
  fs.mkdirSync(DOSSIER, { recursive: true });
  db.exec('CREATE TABLE IF NOT EXISTS livre (id INTEGER PRIMARY KEY CHECK (id = 1), en_vente INTEGER NOT NULL DEFAULT 0, version TEXT, taille INTEGER, maj TEXT); INSERT OR IGNORE INTO livre (id) VALUES (1);');
  const livre = () => db.prepare('SELECT * FROM livre WHERE id = 1').get();
  const present = () => fs.existsSync(FICHIER);
  const enVente = () => Boolean(livre().en_vente) && present();

  const limite = rateLimit({ windowMs: 15 * 60 * 1000, limit: 600, standardHeaders: true, legacyHeaders: false, message: { error: 'Trop de demandes. Patientez quelques minutes.' } });
  const compteDe = (req) => (req.session.userId ? getUser(req.session.userId) : null);
  const reserve = (req, res, next) => (isOwner(req) ? next() : res.status(404).json({ error: 'introuvable' }));

  app.use('/api/livre', limite, (req, res, next) => { res.set('Cache-Control', 'private, no-store'); next(); });

  app.get('/api/livre/etat', (req, res) => {
    const compte = compteDe(req);
    const proprietaire = isOwner(req);
    const etat = { prix: PLAN_LIVRE.price, enVente: enVente(), whatsapp: manualInfo().whatsapp, lecteur: LECTEUR, etape: 'compte' };
    if (!compte) return res.json(etat);
    const achete = aPaye(db, compte.id, PLAN_LIVRE.id);
    etat.compte = { email: compte.email, nom: compte.name || '' };
    etat.etape = proprietaire || achete ? 'ouvert' : 'paiement';
    etat.proprietaire = proprietaire;
    etat.disponible = present();
    etat.paiement = db.prepare('SELECT reference, status FROM payments WHERE user_id = ? AND plan = ? ORDER BY created_at DESC LIMIT 1').get(compte.id, PLAN_LIVRE.id) || null;
    if (proprietaire) {
      const { taille, maj } = livre();
      const ventes = db.prepare("SELECT COUNT(*) AS nombre, COALESCE(SUM(amount), 0) AS montant FROM payments WHERE plan = ? AND status = 'paid'").get(PLAN_LIVRE.id);
      const attente = db.prepare("SELECT COUNT(*) AS n FROM payments WHERE plan = ? AND status = 'pending' AND provider = 'manuel'").get(PLAN_LIVRE.id).n;
      etat.admin = { taille, maj, ventes, attente };
    }
    res.json(etat);
  });

  app.get('/api/livre/pdf', (req, res, next) => {
    const compte = compteDe(req);
    if (!compte) return res.status(401).json({ error: 'Connectez-vous pour lire le livre.' });
    if (!isOwner(req) && !aPaye(db, compte.id, PLAN_LIVRE.id)) return res.status(402).json({ error: 'Ce livre s’ouvre après le paiement confirmé.' });
    if (!present()) return res.status(404).json({ error: 'Le livre n’est pas encore disponible.' });
    const mode = req.query.telecharger === '1' ? 'attachment' : 'inline';
    res.set({ 'Content-Type': 'application/pdf', 'Content-Disposition': `${mode}; filename="${NOM_FICHIER}"`, 'X-Robots-Tag': 'noindex' });
    res.sendFile(FICHIER, { cacheControl: false, dotfiles: 'allow' }, (error) => { if (error && !res.headersSent) next(error); });
  });

  app.post('/api/livre/fichier', reserve, express.raw({ type: 'application/pdf', limit: `${TAILLE_MAX_MO}mb` }), async (req, res, next) => {
    const pdf = req.body;
    if (!Buffer.isBuffer(pdf) || pdf.subarray(0, 5).toString('latin1') !== '%PDF-') return res.status(415).json({ error: 'Choisissez un fichier PDF.' });
    const temporaire = `${FICHIER}.${crypto.randomUUID()}.tmp`;
    try {
      await fs.promises.writeFile(temporaire, pdf, { mode: 0o600 });
      await fs.promises.rename(temporaire, FICHIER);
      db.prepare('UPDATE livre SET version = ?, taille = ?, maj = ? WHERE id = 1').run(crypto.createHash('sha256').update(pdf).digest('hex').slice(0, 12), pdf.length, now());
      res.json({ ok: true, taille: pdf.length });
    } catch (error) { fs.promises.rm(temporaire, { force: true }).catch(() => {}); next(error); }
  });

  app.post('/api/livre/vente', reserve, (req, res) => {
    if (!req.is('application/json') || typeof req.body?.ouverte !== 'boolean') return res.status(400).json({ error: 'Demande invalide.' });
    if (req.body.ouverte && !present()) return res.status(409).json({ error: 'Envoyez d’abord le PDF du livre.' });
    db.prepare('UPDATE livre SET en_vente = ? WHERE id = 1').run(req.body.ouverte ? 1 : 0);
    console.log(`Livre : vente ${req.body.ouverte ? 'ouverte' : 'fermée'}.`);
    res.json({ ok: true, enVente: enVente() });
  });

  app.use('/api/livre', (error, req, res, next) => (error.type === 'entity.too.large' ? res.status(413).json({ error: `Le PDF dépasse ${TAILLE_MAX_MO} Mo.` }) : next(error)));

  return {
    enVente,
    annoncerAchat(user) {
      if (!user?.email || !mailActif()) return;
      const bonjour = user.name ? `Bonjour ${user.name},` : 'Bonjour,';
      const lignes = ['Merci, votre paiement est confirmé. Le livre est à vous.', `Connectez-vous avec ${user.email} pour le lire en ligne ou le télécharger en PDF, autant de fois que vous voulez.`, 'Votre exemplaire est personnel. Merci de ne pas partager le fichier.'];
      envoyerEmail({
        a: user.email,
        nom: 'Minta Services',
        sujet: 'Votre livre est prêt',
        texte: `${bonjour}\n\n${lignes.join('\n\n')}\n\nOuvrir mon livre : ${PLAN_LIVRE.retour}\n\nMinta Services`,
        html: `<div style="font-family:Arial,sans-serif;max-width:480px;margin:auto;color:#0f2557"><h2 style="margin:0 0 12px">Votre livre est prêt</h2><p>${echapper(bonjour)}</p>${lignes.map((l) => `<p>${echapper(l)}</p>`).join('')}<p style="margin:24px 0"><a href="${PLAN_LIVRE.retour}" style="background:#f28c28;color:#1d1205;font-weight:bold;padding:12px 20px;border-radius:8px;text-decoration:none">Ouvrir mon livre</a></p><p>Minta Services</p></div>`
      }).catch((error) => console.error('E-mail livre :', error.message));
    }
  };
}

module.exports = { setupLivre };
