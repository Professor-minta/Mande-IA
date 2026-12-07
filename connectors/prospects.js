const crypto = require('crypto');
const path = require('path');
const multer = require('multer');
const rateLimit = require('express-rate-limit');
const { slugify } = require('./sites');

const ADMIN_PAGE = path.join(__dirname, 'prospects.html');
const STATUTS = ['maquette', 'envoye', 'interesse', 'client', 'refuse'];
const SECTEURS = ['hotel', 'restaurant', 'clinique', 'pharmacie', 'ecole', 'quincaillerie', 'immobilier', 'ong', 'transport', 'salon', 'boutique', 'garage', 'agriculture', 'evenementiel', 'autre'];
const HOSTNAME = /^(?=.{4,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,24}$/;
const DUREE = () => Math.min(Math.max(Number.parseInt(process.env.DEMO_JOURS || '14', 10) || 14, 1), 90);
const MAX_IMAGE = 1500 * 1024;

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_IMAGE, files: 6, fields: 20, fieldSize: 8000 } });

function imageType(buffer) {
  if (buffer.length > 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return { mime: 'image/jpeg', ext: 'jpg' };
  if (buffer.length > 8 && buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return { mime: 'image/png', ext: 'png' };
  if (buffer.length > 12 && buffer.toString('ascii', 0, 4) === 'RIFF' && buffer.toString('ascii', 8, 12) === 'WEBP') return { mime: 'image/webp', ext: 'webp' };
  return null;
}

function telephone(value) {
  const digits = String(value || '').replace(/\D/g, '').replace(/^00/, '');
  if (!digits) return '';
  return digits.length === 8 ? `223${digits}` : digits.slice(0, 15);
}

function clean(value, max) {
  return String(value || '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').trim().slice(0, max);
}

function messageWhatsapp(p, url) {
  if (p.langue === 'en') {
    return `Hello ${p.nom},\n\nThis is Professor Issa Minta from Minta Services (Mali). We have prepared a website for ${p.nom}, based on your public ${p.source_type} page.\n\nYou can review it, ask for any change, and choose to publish it on your own address (for example ${p.slug}.com) with professional e-mail addresses. It stays unpublished without your approval.\n\nSee your prepared website: ${url}\n\nFree preview, no commitment. Just reply here with what you think.`;
  }
  return `Bonjour ${p.nom},\n\nIci le Professeur Issa Minta, de Minta Services (Ségou). Nous avons préparé un site internet pour ${p.nom}, à partir de votre page ${p.source_type}.\n\nVous pourrez le relire, nous demander toutes les modifications, et choisir de le publier sur votre propre adresse (par exemple ${p.slug}.com) avec vos e-mails professionnels. Il n’est pas publié sans votre accord.\n\nVoir votre site préparé : ${url}\n\nMaquette gratuite, sans engagement. Répondez-moi simplement ici pour me dire ce que vous en pensez.`;
}

function sourceType(url) {
  const value = String(url || '').toLowerCase();
  if (/facebook\.com|fb\.com|fb\.me/.test(value)) return 'Facebook';
  if (/instagram\.com/.test(value)) return 'Instagram';
  if (/google\.[a-z.]+\/maps|maps\.app\.goo\.gl|goo\.gl\/maps|maps\.google/.test(value)) return 'Google Maps';
  return 'Internet';
}

function construirePrompt(p, images) {
  const lignes = [
    'Maquette de site vitrine pour une entreprise réelle, préparée par Minta Services pour lui être présentée avant tout engagement. Elle doit donner envie au gérant de dire oui : moderne, crédible, très soignée sur téléphone.',
    `Nom de l’entreprise : ${p.nom}`,
    p.secteur && `Secteur : ${p.secteur}`,
    `Ville et pays : ${[p.ville, p.pays].filter(Boolean).join(', ')}`,
    p.adresse && `Adresse ou repère : ${p.adresse}`,
    p.telephone && `Téléphone et WhatsApp de l’entreprise : +${p.telephone} (bouton WhatsApp principal vers https://wa.me/${p.telephone})`,
    p.horaires && `Horaires : ${p.horaires}`,
    p.services && `Services, produits et prix :\n${p.services}`,
    p.infos && `Informations relevées sur leur page publique :\n${p.infos}`,
    p.style && `Style souhaité : ${p.style}`,
    images.length && `Images du client, à utiliser telles quelles :\n${images.map((i) => `- ${i.chemin} : ${i.role}`).join('\n')}`,
    p.langue === 'en' ? 'Écris tout le site en anglais.' : 'Écris tout le site en français.',
    'Adapte le ton et les exemples au marché local d’Afrique de l’Ouest. Mets une carte des services claire, un appel à l’action WhatsApp visible en haut et en bas, et la ville dans le titre pour le référencement local.'
  ];
  return lignes.filter(Boolean).join('\n\n');
}

function setupProspects(app, { db, getUser, now, id, sites, isOwner }) {
  db.exec(`CREATE TABLE IF NOT EXISTS prospects (id TEXT PRIMARY KEY, site_id TEXT UNIQUE REFERENCES sites(id) ON DELETE SET NULL, nom TEXT NOT NULL, secteur TEXT, ville TEXT, pays TEXT, telephone TEXT, source TEXT, langue TEXT NOT NULL DEFAULT 'fr', notes TEXT, statut TEXT NOT NULL DEFAULT 'maquette', expire_le TEXT, vues INTEGER NOT NULL DEFAULT 0, derniere_vue TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS prospects_statut ON prospects(statut, updated_at);`);

  const adminLimit = rateLimit({ windowMs: 60 * 1000, limit: 60, standardHeaders: true, legacyHeaders: false });
  const buildLimit = rateLimit({ windowMs: 10 * 60 * 1000, limit: 20, standardHeaders: true, legacyHeaders: false, message: { error: 'Trop de maquettes en 10 minutes. Patientez un peu.' } });
  const adminJson = (req, res, next) => (isOwner(req) ? next() : res.status(404).json({ error: 'Introuvable.' }));
  const expireDans = (jours) => new Date(Date.now() + jours * 86400000).toISOString();
  const byId = (prospectId) => db.prepare('SELECT * FROM prospects WHERE id = ?').get(String(prospectId || ''));
  const bySite = db.prepare('SELECT statut, expire_le FROM prospects WHERE site_id = ?');
  const vue = db.prepare('UPDATE prospects SET vues = vues + 1, derniere_vue = ? WHERE site_id = ?');

  sites.hooks.view = (site) => {
    const p = bySite.get(site.id);
    if (!p) return null;
    if (p.statut === 'client') return { etat: 'client' };
    if (p.statut === 'refuse' || (p.expire_le && p.expire_le < now())) return { etat: 'expire' };
    return { etat: 'demo' };
  };
  sites.hooks.seen = (site) => { try { vue.run(now(), site.id); } catch (error) { console.error('Prospects :', error.message); } };

  const publicProspect = (p) => {
    const site = p.site_id ? db.prepare('SELECT slug, title, domaine, updated_at FROM sites WHERE id = ?').get(p.site_id) : null;
    const url = site ? (site.domaine ? `https://${site.domaine}` : p.statut === 'client' ? sites.siteUrl(site.slug) : sites.demoUrl(site.slug)) : null;
    const expire = p.statut !== 'client' && (p.statut === 'refuse' || (p.expire_le && p.expire_le < now()));
    const message = url ? messageWhatsapp({ ...p, slug: (slugify(p.nom) || site.slug).replace(/-/g, ''), source_type: sourceType(p.source) }, url) : '';
    return { id: p.id, nom: p.nom, secteur: p.secteur, ville: p.ville, pays: p.pays, telephone: p.telephone, source: p.source, langue: p.langue, notes: p.notes, statut: p.statut, expire, expireLe: p.expire_le, vues: p.vues, derniereVue: p.derniere_vue, createdAt: p.created_at, updatedAt: p.updated_at, site: site ? { slug: site.slug, title: site.title, domaine: site.domaine, url } : null, message, whatsapp: p.telephone ? `https://wa.me/${p.telephone}?text=${encodeURIComponent(message)}` : null };
  };

  function stream(res) {
    res.status(200).set({ 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache, no-transform', 'X-Accel-Buffering': 'no', Connection: 'keep-alive' });
    res.flushHeaders?.();
    return (event) => res.write(`data: ${JSON.stringify(event)}\n\n`);
  }

  async function run(req, res, work) {
    const send = stream(res);
    const controller = new AbortController();
    res.on('close', () => { if (!res.writableEnded) controller.abort(); });
    const keepAlive = setInterval(() => send({ type: 'ping' }), 15000);
    send({ type: 'start' });
    try {
      const prospect = await work({ signal: controller.signal, onProgress: (chars) => send({ type: 'progress', chars }) });
      send({ type: 'done', prospect: publicProspect(prospect) });
    } catch (error) {
      if (error.name !== 'AbortError') { console.error('Prospects :', error.message); send({ type: 'error', error: error.status ? error.message : 'La création de la maquette a échoué. Réessayez.' }); }
    } finally {
      clearInterval(keepAlive);
      res.end();
    }
  }

  app.get('/admin/prospects', adminLimit, (req, res) => {
    if (!isOwner(req)) return res.status(404).send('Introuvable.');
    res.set('Cache-Control', 'no-store').sendFile(ADMIN_PAGE);
  });

  app.get('/api/admin/prospects', adminLimit, adminJson, (req, res) => {
    const rows = db.prepare('SELECT * FROM prospects ORDER BY updated_at DESC LIMIT 500').all();
    const stats = Object.fromEntries(STATUTS.map((s) => [s, 0]));
    for (const row of rows) stats[row.statut] = (stats[row.statut] || 0) + 1;
    res.set('Cache-Control', 'no-store').json({ prospects: rows.map(publicProspect), stats, duree: DUREE(), secteurs: SECTEURS });
  });

  app.post('/api/admin/prospects', adminLimit, buildLimit, (req, res, next) => {
    if (!isOwner(req)) return res.status(404).json({ error: 'Introuvable.' });
    upload.fields([{ name: 'logo', maxCount: 1 }, { name: 'photos', maxCount: 5 }])(req, res, (error) => {
      if (error) return res.status(400).json({ error: error.code === 'LIMIT_FILE_SIZE' ? 'Une image dépasse 1,5 Mo. Réduisez-la et réessayez.' : 'Images refusées. Utilisez au plus 1 logo et 5 photos JPEG, PNG ou WebP.' });
      const b = req.body || {};
      const p = { nom: clean(b.nom, 90), secteur: clean(b.secteur, 40), ville: clean(b.ville, 60), pays: clean(b.pays, 40) || 'Mali', adresse: clean(b.adresse, 160), telephone: telephone(b.telephone), horaires: clean(b.horaires, 160), services: clean(b.services, 2000), infos: clean(b.infos, 2500), style: clean(b.style, 200), source: clean(b.source, 400), langue: b.langue === 'en' ? 'en' : 'fr', notes: clean(b.notes, 600) };
      if (p.nom.length < 2) return res.status(400).json({ error: 'Indiquez le nom de l’entreprise.' });
      if (!p.ville) return res.status(400).json({ error: 'Indiquez la ville.' });
      if (p.source && !/^https?:\/\//i.test(p.source)) return res.status(400).json({ error: 'Le lien Google Maps ou Facebook doit commencer par https://' });
      const images = [];
      const files = [...(req.files?.logo || []).map((f) => ({ f, role: 'logo de l’entreprise' })), ...(req.files?.photos || []).map((f, i) => ({ f, role: `photo ${i + 1} de l’entreprise` }))];
      for (const { f, role } of files) {
        const type = imageType(f.buffer);
        if (!type) return res.status(400).json({ error: `${f.originalname || 'Une image'} n’est pas une image JPEG, PNG ou WebP.` });
        const imageId = crypto.randomUUID();
        images.push({ id: imageId, mime: type.mime, data: f.buffer, role, chemin: `/m/${imageId}.${type.ext}` });
      }
      const wanted = slugify(b.slug || '');
      if (wanted && !sites.slugFree(wanted)) return res.status(409).json({ error: `L’adresse ${wanted} est déjà prise. Choisissez-en une autre.` });
      const slug = wanted || sites.uniqueSlug([p.nom, p.ville].join(' '));
      run(req, res, async ({ signal, onProgress }) => {
        const html = await sites.generate({ prompt: construirePrompt(p, images), signal, onProgress });
        const site = sites.createSite({ userId: req.session.userId, slug: sites.slugFree(slug) ? slug : sites.uniqueSlug(slug), html, images });
        const prospectId = id();
        const stamp = now();
        db.prepare('INSERT INTO prospects (id, site_id, nom, secteur, ville, pays, telephone, source, langue, notes, statut, expire_le, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').run(prospectId, site.id, p.nom, p.secteur || null, p.ville, p.pays, p.telephone || null, p.source || null, p.langue, p.notes || null, 'maquette', expireDans(DUREE()), stamp, stamp);
        console.log(`Maquette prospect : ${p.nom} (${p.ville}) sur ${sites.demoUrl(site.slug)}.`);
        return byId(prospectId);
      }).catch(next);
    });
  });

  app.post('/api/admin/prospects/:id/modifier', adminLimit, buildLimit, adminJson, (req, res, next) => {
    const p = byId(req.params.id);
    const site = p?.site_id ? db.prepare('SELECT * FROM sites WHERE id = ?').get(p.site_id) : null;
    if (!site) return res.status(404).json({ error: 'Maquette introuvable.' });
    const consigne = clean(req.body?.prompt, 2000);
    if (consigne.length < 4) return res.status(400).json({ error: 'Décrivez la modification.' });
    const images = db.prepare('SELECT id, mime FROM site_images WHERE site_id = ?').all(site.id).map((i) => `/m/${i.id}.${i.mime.split('/')[1].replace('jpeg', 'jpg')}`);
    const prompt = images.length ? `${consigne}\n\nGarde les images existantes avec leurs chemins exacts : ${images.join(', ')}.` : consigne;
    run(req, res, async ({ signal, onProgress }) => {
      const html = await sites.generate({ prompt, current: site.html, signal, onProgress });
      sites.updateHtml(site.id, html);
      db.prepare('UPDATE prospects SET updated_at = ? WHERE id = ?').run(now(), p.id);
      return byId(p.id);
    }).catch(next);
  });

  app.post('/api/admin/prospects/:id/statut', adminLimit, adminJson, (req, res) => {
    const statut = String(req.body?.statut || '');
    if (!STATUTS.includes(statut) || statut === 'client') return res.status(400).json({ error: 'Statut inconnu.' });
    const notes = req.body?.notes === undefined ? null : clean(req.body.notes, 600);
    const done = db.prepare('UPDATE prospects SET statut = ?, notes = COALESCE(?, notes), updated_at = ? WHERE id = ?').run(statut, notes, now(), String(req.params.id)).changes;
    if (!done) return res.status(404).json({ error: 'Prospect introuvable.' });
    res.json({ prospect: publicProspect(byId(req.params.id)) });
  });

  app.post('/api/admin/prospects/:id/prolonger', adminLimit, adminJson, (req, res) => {
    const jours = Math.min(Math.max(Number.parseInt(req.body?.jours, 10) || DUREE(), 1), 90);
    const p = byId(req.params.id);
    if (!p) return res.status(404).json({ error: 'Prospect introuvable.' });
    if (p.statut === 'client') return res.status(409).json({ error: 'Ce site est déjà celui d’un client.' });
    db.prepare("UPDATE prospects SET expire_le = ?, statut = CASE WHEN statut = 'refuse' THEN 'maquette' ELSE statut END, updated_at = ? WHERE id = ?").run(expireDans(jours), now(), p.id);
    res.json({ prospect: publicProspect(byId(p.id)) });
  });

  app.post('/api/admin/prospects/:id/convertir', adminLimit, adminJson, (req, res) => {
    const p = byId(req.params.id);
    if (!p?.site_id) return res.status(404).json({ error: 'Maquette introuvable.' });
    const email = clean(req.body?.email, 160).toLowerCase();
    const domaine = clean(req.body?.domaine, 253).toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '').replace(/^www\./, '');
    if (domaine && !HOSTNAME.test(domaine)) return res.status(400).json({ error: 'Nom de domaine invalide. Exemple : hotel-djoliba.com' });
    if (domaine && db.prepare('SELECT 1 FROM sites WHERE domaine = ? AND id != ?').get(domaine, p.site_id)) return res.status(409).json({ error: 'Ce domaine est déjà relié à un autre site.' });
    let client = null;
    if (email) {
      client = db.prepare('SELECT id FROM users WHERE lower(email) = ?').get(email);
      if (!client) return res.status(404).json({ error: 'Aucun compte Mande-IA avec cet e-mail. Demandez au client de se connecter une fois sur ia.mintaservices.com, ou laissez vide.' });
    }
    db.transaction(() => {
      if (client) sites.setOwner(p.site_id, client.id);
      if (req.body?.domaine !== undefined) sites.setDomain(p.site_id, domaine);
      db.prepare("UPDATE prospects SET statut = 'client', expire_le = NULL, updated_at = ? WHERE id = ?").run(now(), p.id);
    })();
    console.log(`Prospect devenu client : ${p.nom}${domaine ? ` sur ${domaine}` : ''}.`);
    res.json({ prospect: publicProspect(byId(p.id)) });
  });

  app.delete('/api/admin/prospects/:id', adminLimit, adminJson, (req, res) => {
    const p = byId(req.params.id);
    if (!p) return res.status(404).json({ error: 'Prospect introuvable.' });
    if (p.statut === 'client') return res.status(409).json({ error: 'Ce site appartient à un client. Suspendez-le depuis /admin/commandes si besoin.' });
    db.transaction(() => { if (p.site_id) sites.remove(p.site_id); db.prepare('DELETE FROM prospects WHERE id = ?').run(p.id); })();
    res.json({ ok: true });
  });
}

module.exports = { setupProspects, messageWhatsapp, construirePrompt, imageType, telephone };
