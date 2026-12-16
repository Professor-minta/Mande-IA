const crypto = require('crypto');
const rateLimit = require('express-rate-limit');
const { mailActif, envoyerEmail } = require('./mail');

const DUREE_MINUTES = 60;
const empreinte = (jeton) => crypto.createHash('sha256').update(jeton).digest('hex');
const echapper = (texte) => String(texte).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

function migrate(db) {
  db.exec('CREATE TABLE IF NOT EXISTS password_resets (token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, expires_at TEXT NOT NULL, created_at TEXT NOT NULL)');
}

function messageEmail(lien, nom) {
  const bonjour = nom ? `Bonjour ${nom},` : 'Bonjour,';
  const texte = `${bonjour}\n\nVous avez demandé à changer le mot de passe de votre compte Mande-IA.\nOuvrez ce lien pour choisir un nouveau mot de passe (valable ${DUREE_MINUTES} minutes) :\n${lien}\n\nSi ce n’est pas vous, ignorez cet e-mail : votre mot de passe ne change pas.\n\nMande-IA, Minta Services`;
  const html = `<div style="font-family:Arial,sans-serif;max-width:480px;margin:auto;color:#1f1d1a"><h2 style="margin:0 0 12px">Mande-IA</h2><p>${echapper(bonjour)}</p><p>Vous avez demandé à changer le mot de passe de votre compte Mande-IA.</p><p style="margin:24px 0"><a href="${echapper(lien)}" style="background:#e8b339;color:#1f1a0a;padding:12px 22px;border-radius:999px;text-decoration:none;font-weight:bold">Choisir un nouveau mot de passe</a></p><p style="color:#6b665c;font-size:14px">Ce lien est valable ${DUREE_MINUTES} minutes. Si ce n’est pas vous, ignorez cet e-mail : votre mot de passe ne change pas.</p><p style="color:#6b665c;font-size:13px">Mande-IA, Minta Services</p></div>`;
  return { texte, html };
}

function setupMotDePasse(app, { db, now, bcrypt, connecter }) {
  migrate(db);
  const limite = rateLimit({ windowMs: 60 * 60 * 1000, limit: 6, standardHeaders: true, legacyHeaders: false, message: { error: 'Trop de demandes. Réessayez dans une heure.' } });
  const base = () => String(process.env.APP_URL || 'https://ia.mintaservices.com').replace(/\/+$/, '');

  app.post('/api/auth/oubli', limite, async (req, res, next) => {
    try {
      const email = String(req.body?.email || '').trim().toLowerCase();
      if (!email || !email.includes('@')) return res.status(400).json({ error: 'Entrez l’adresse e-mail de votre compte.' });
      if (!mailActif()) return res.status(503).json({ error: 'La récupération par e-mail n’est pas encore activée. Écrivez-nous sur WhatsApp au +223 92 27 58 84 pour retrouver votre compte.' });
      const compte = db.prepare('SELECT id, name FROM users WHERE email = ?').get(email);
      if (compte) {
        const jeton = crypto.randomBytes(32).toString('base64url');
        const expire = new Date(Date.now() + DUREE_MINUTES * 60 * 1000).toISOString();
        db.transaction(() => { db.prepare('DELETE FROM password_resets WHERE user_id = ?').run(compte.id); db.prepare('INSERT INTO password_resets (token_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)').run(empreinte(jeton), compte.id, expire, now()); })();
        const { texte, html } = messageEmail(`${base()}/app?reinitialiser=${jeton}`, compte.name || '');
        await envoyerEmail({ a: email, sujet: 'Votre nouveau mot de passe Mande-IA', texte, html });
      }
      res.json({ ok: true, message: 'Si un compte existe avec cette adresse, un lien vient de partir. Regardez aussi dans les spams.' });
    } catch (error) { if (error.status) return res.status(error.status).json({ error: 'L’e-mail n’a pas pu partir. Réessayez dans quelques minutes.' }); next(error); }
  });

  app.post('/api/auth/reinitialiser', limite, async (req, res, next) => {
    try {
      const jeton = String(req.body?.token || '').trim();
      const password = String(req.body?.password || '');
      if (password.length < 8) return res.status(400).json({ error: 'Le mot de passe doit avoir au moins 8 caractères.' });
      const ligne = jeton ? db.prepare('SELECT user_id, expires_at FROM password_resets WHERE token_hash = ?').get(empreinte(jeton)) : null;
      if (!ligne || ligne.expires_at < new Date().toISOString()) return res.status(400).json({ error: 'Ce lien n’est plus valable. Demandez un nouveau lien.' });
      const hash = await bcrypt.hash(password, 12);
      db.transaction(() => { db.prepare('UPDATE users SET password_hash = ?, password_set = 1 WHERE id = ?').run(hash, ligne.user_id); db.prepare('DELETE FROM password_resets WHERE user_id = ?').run(ligne.user_id); })();
      console.log('Mot de passe réinitialisé par lien e-mail.');
      return connecter(req, res, next, ligne.user_id);
    } catch (error) { next(error); }
  });
}

module.exports = { setupMotDePasse };
