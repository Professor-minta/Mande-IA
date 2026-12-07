const rateLimit = require('express-rate-limit');

const ANTHROPIC_BASE_URL = process.env.ANTHROPIC_BASE_URL || 'https://api.anthropic.com';
const SITE_MODEL = () => process.env.ANTHROPIC_SITE_MODEL || process.env.ANTHROPIC_MODEL || 'claude-haiku-4-5-20251001';
const SITES_DOMAIN = () => String(process.env.SITES_DOMAIN || 'mintaservices.com').trim().toLowerCase().replace(/^\.+|\.+$/g, '');
const DEMOS = () => { try { const u = new URL(String(process.env.DEMOS_URL || '').trim()); return ['https:', 'http:'].includes(u.protocol) ? { host: u.hostname.toLowerCase(), origin: u.origin } : null; } catch { return null; } };
const APP_URL = () => (process.env.PUBLIC_URL || 'https://ia.mintaservices.com').replace(/\/+$/, '');
const MAX_HTML = 220 * 1024;
const LIMITS = { free: 1, pro: 10 };
const RESERVED = new Set(['www', 'ia', 'data', 'mail', 'webmail', 'smtp', 'imap', 'pop', 'pop3', 'ftp', 'sftp', 'ns', 'ns1', 'ns2', 'ns3', 'dns', 'mx', 'api', 'app', 'admin', 'administrateur', 'root', 'panel', 'aapanel', 'cpanel', 'whm', 'webdisk', 'autodiscover', 'autoconfig', 'academy', 'entrepreneuriat', 'minta', 'mintaservices', 'mande', 'mande-ia', 'mandeia', 'support', 'aide', 'help', 'status', 'blog', 'shop', 'boutique', 'paiement', 'paiements', 'pay', 'payment', 'login', 'connexion', 'compte', 'account', 'secure', 'securite', 'banque', 'bank', 'orange', 'orangemoney', 'moov', 'wave', 'cdn', 'static', 'assets', 'img', 'media', 'dev', 'test', 'staging', 'demo', 'beta', 'vpn', 'git', 'github', 'ollama', 'webui', 'stats', 'sites', 'site', 'domaine', 'domaines', 'vps', 'hebergement', 'email', 'e-mail', 'officiel', 'gouv', 'gouvernement', 'police', 'impots', 'douane']);
const SLUG = /^[a-z0-9](?:[a-z0-9-]{1,38}[a-z0-9])$/;

const SYSTEM = [
  'Tu es le créateur de sites web de Mande-IA (Minta Services, Mali). Tu écris un site vitrine complet, professionnel et beau, en UN SEUL fichier HTML.',
  'Réponds uniquement avec le code, de <!doctype html> jusqu’à </html>, sans aucune explication avant ou après et sans bloc Markdown.',
  'Le site doit être pensé d’abord pour le téléphone et rapide sur une connexion lente : tout le CSS dans une balise <style>, aucun framework, aucune bibliothèque, JavaScript seulement s’il est vraiment utile (menu mobile) et très court.',
  'Aucune image externe : illustrations en SVG dessinées dans le code, dégradés, formes, quelques emoji si cela convient. Polices : system-ui, ou une seule famille Google Fonts.',
  'Seule exception : quand la demande donne des images du client avec un chemin qui commence par /m/, utilise-les telles quelles dans des balises <img> (alt précis, loading="lazy", width et height, object-fit: cover). Le logo va dans l’en-tête, les photos dans l’accroche, les services ou une galerie. Garde les chemins exacts.',
  'Pas de formulaire. Pour être contacté, utilise des liens : WhatsApp https://wa.me/<numéro au format international sans +>?text=<message encodé>, tel: et mailto:.',
  'Structure : en-tête avec le nom et un menu, une accroche forte avec un bouton d’action, les services ou produits (avec les prix s’ils sont donnés), à propos, adresse et horaires s’ils sont donnés, contact, pied de page.',
  'N’invente jamais de faux avis clients, de faux chiffres, de fausses récompenses ni de coordonnées. Quand une information manque, écris une mention claire entre crochets, par exemple [Votre numéro WhatsApp], que le client remplacera.',
  'Écris dans la langue de la demande (français par défaut). Ajoute du bambara seulement si le client le demande.',
  'Donne un <title> et une <meta name="description"> précis, l’attribut lang correct, des balises sémantiques, un bon contraste et des boutons faciles à toucher.',
  'Ne crée jamais de page de connexion, de champ de mot de passe, de carte bancaire ou de code Mobile Money, ni de page qui imite une banque, un opérateur, une administration ou une marque qui n’est pas celle du client. Si on te le demande, fais à la place un site vitrine honnête de l’activité du client.'
].join('\n');

function slugify(text) {
  return String(text || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40).replace(/-+$/g, '');
}

function extractHTML(text) {
  let source = String(text || '').replace(/^```(?:html)?\s*/i, '').replace(/```\s*$/i, '');
  const start = source.search(/<!doctype html|<html/i);
  if (start === -1) return null;
  source = source.slice(start);
  const end = source.toLowerCase().lastIndexOf('</html>');
  if (end === -1) return null;
  source = source.slice(0, end + 7).trim();
  if (source.length > MAX_HTML) return null;
  return source;
}

function titleOf(html) {
  const match = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html || '');
  return (match ? match[1] : '').replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim().slice(0, 80) || 'Mon site';
}

function siteHeaders(res) {
  res.set({
    'Content-Security-Policy': "default-src 'none'; img-src 'self' data: blob:; style-src 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com data:; script-src 'unsafe-inline'; connect-src 'none'; form-action 'none'; frame-ancestors 'none'; base-uri 'none'",
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Cache-Control': 'public, max-age=300'
  });
}

function badge(slug) {
  const link = `${APP_URL()}/?ref=site-${encodeURIComponent(slug)}`;
  return `<a href="${link}" target="_blank" rel="noopener" style="position:fixed;right:12px;bottom:12px;z-index:2147483647;display:inline-flex;align-items:center;gap:6px;padding:7px 12px;border-radius:999px;background:#1b1a18;color:#f3f0e8;font:600 12.5px/1.2 system-ui,Arial,sans-serif;text-decoration:none;box-shadow:0 4px 14px rgba(0,0,0,.3)"><span style="color:#e8b339">●</span>Créé avec Mande-IA</a>`;
}

function withBadge(html, slug) {
  const index = html.toLowerCase().lastIndexOf('</body>');
  return index === -1 ? html + badge(slug) : html.slice(0, index) + badge(slug) + html.slice(index);
}

function expiredPage(whatsapp) {
  const text = encodeURIComponent('Bonjour Minta Services, je souhaite réactiver la maquette de mon site.');
  return `<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>Maquette expirée</title><style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#0f1720;color:#f3f0e8;font:16px/1.5 system-ui,Arial,sans-serif;text-align:center;padding:24px}a{display:inline-block;margin-top:14px;padding:12px 20px;border-radius:999px;background:#e8b339;color:#1f1a0a;font-weight:700;text-decoration:none}</style></head><body><main><h1>Cette maquette a expiré</h1><p>Minta Services peut la réactiver et la mettre en ligne sur votre propre nom de domaine.</p><a href="https://wa.me/${whatsapp}?text=${text}">Écrire à Minta Services</a></main></body></html>`;
}

function demoBanner(whatsapp, name) {
  const safe = String(name || 'votre entreprise').replace(/[<>&"]/g, '');
  const text = encodeURIComponent(`Bonjour Minta Services, j’ai vu le site préparé pour ${safe}. Je souhaite l’activer.`);
  const chip = 'display:inline-block;margin:3px;padding:4px 10px;border-radius:999px;background:rgba(255,255,255,.07);border:1px solid rgba(255,255,255,.12);color:#eef2f5;font-weight:700;font-size:11.5px';
  return `<div role="note" style="position:relative;z-index:2147483647;margin:0;padding:10px 14px 12px;background:linear-gradient(120deg,#0b1118,#12293a);color:#eef2f5;font:500 13px/1.45 system-ui,Arial,sans-serif;text-align:center;border-bottom:2px solid #e8b339"><div style="font-size:11px;font-weight:800;letter-spacing:.14em;text-transform:uppercase;color:#4fd1e6">Site préparé par Minta Services</div><div style="margin:4px 0 2px"><span style="${chip}">Déjà prérempli</span><span style="${chip}">100 % modifiable</span><span style="${chip}">Non publié sans votre accord</span></div><a href="https://wa.me/${whatsapp}?text=${text}" target="_blank" rel="noopener" style="display:inline-block;margin-top:6px;padding:8px 16px;border-radius:999px;background:#e8b339;color:#1d1606;font-weight:800;text-decoration:none">Activer mon site officiel</a></div>`;
}

function withBanner(html, banner) {
  const match = /<body[^>]*>/i.exec(html);
  return match ? html.slice(0, match.index + match[0].length) + banner + html.slice(match.index + match[0].length) : banner + html;
}

function notFoundPage() {
  const app = APP_URL();
  return `<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>Site introuvable</title><style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#1b1a18;color:#f3f0e8;font:16px/1.5 system-ui,Arial,sans-serif;text-align:center;padding:24px}a{display:inline-block;margin-top:14px;padding:12px 20px;border-radius:999px;background:#e8b339;color:#1f1a0a;font-weight:700;text-decoration:none}</style></head><body><main><h1>Ce site n’existe pas encore</h1><p>Créez le vôtre gratuitement en discutant avec Mande-IA.</p><a href="${app}/?mode=site">Créer mon site</a></main></body></html>`;
}

function setupSites(app, { db, getUser, now, id, isPro, consumeQuestion, refundQuestion, usageFor }) {
  db.exec(`CREATE TABLE IF NOT EXISTS sites (id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, slug TEXT UNIQUE NOT NULL, title TEXT NOT NULL, html TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'actif' CHECK(status IN ('actif', 'suspendu')), created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS sites_user ON sites(user_id);
CREATE TABLE IF NOT EXISTS site_versions (id TEXT PRIMARY KEY, site_id TEXT NOT NULL REFERENCES sites(id) ON DELETE CASCADE, html TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS site_versions_site ON site_versions(site_id, created_at);
CREATE TABLE IF NOT EXISTS site_images (id TEXT PRIMARY KEY, site_id TEXT NOT NULL REFERENCES sites(id) ON DELETE CASCADE, mime TEXT NOT NULL, data BLOB NOT NULL, created_at TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS site_images_site ON site_images(site_id);`);
  if (!db.prepare('PRAGMA table_info(sites)').all().some((c) => c.name === 'domaine')) db.exec('ALTER TABLE sites ADD COLUMN domaine TEXT');
  db.exec('CREATE UNIQUE INDEX IF NOT EXISTS sites_domaine ON sites(domaine) WHERE domaine IS NOT NULL');
  const hooks = { view: null, seen: null };
  const contactWhatsapp = () => String(process.env.PAIEMENT_WHATSAPP || '22377295259').replace(/\D/g, '');

  const buildLimit = rateLimit({ windowMs: 10 * 60 * 1000, limit: 12, standardHeaders: true, legacyHeaders: false, message: { error: 'Trop de demandes. Patientez quelques minutes.' } });
  const siteUrl = (slug) => `https://${slug}.${SITES_DOMAIN()}`;
  const demoUrl = (slug) => { const demos = DEMOS(); return demos ? `${demos.origin}/${slug}` : siteUrl(slug); };
  const publicSite = (row) => row && ({ id: row.id, slug: row.slug, title: row.title, url: siteUrl(row.slug), status: row.status, createdAt: row.created_at, updatedAt: row.updated_at });
  const slugFree = (slug, exceptId = '') => SLUG.test(slug) && !RESERVED.has(slug) && !db.prepare('SELECT 1 FROM sites WHERE slug = ? AND id != ?').get(slug, exceptId);
  const uniqueSlug = (base) => {
    let root = slugify(base);
    if (!root || root.length < 3 || RESERVED.has(root)) root = `site-${root || 'mande'}`.slice(0, 34).replace(/-+$/g, '');
    if (slugFree(root)) return root;
    for (let n = 2; n < 500; n += 1) { const candidate = `${root.slice(0, 36)}-${n}`; if (slugFree(candidate)) return candidate; }
    return `site-${id().slice(0, 8)}`;
  };
  const userFrom = (req) => (req.session?.userId ? getUser(req.session.userId) : null);
  const ownSite = (req, siteId) => db.prepare('SELECT * FROM sites WHERE id = ? AND user_id = ?').get(String(siteId || ''), req.session.userId);
  const saveVersion = (site) => {
    db.prepare('INSERT INTO site_versions (id, site_id, html, created_at) VALUES (?, ?, ?, ?)').run(id(), site.id, site.html, now());
    const old = db.prepare('SELECT id FROM site_versions WHERE site_id = ? ORDER BY created_at DESC LIMIT -1 OFFSET 10').all(site.id);
    for (const row of old) db.prepare('DELETE FROM site_versions WHERE id = ?').run(row.id);
  };

  const appHost = () => { try { return new URL(APP_URL()).hostname; } catch { return ''; } };
  const customSite = (host) => {
    if (!host || host === SITES_DOMAIN() || host === `www.${SITES_DOMAIN()}` || host === appHost() || !host.includes('.') || /^[\d.]+$/.test(host) || host === 'localhost') return null;
    return db.prepare('SELECT slug FROM sites WHERE domaine = ? OR domaine = ?').get(host, host.replace(/^www\./, ''));
  };

  app.use((req, res, next) => {
    const host = String(req.headers.host || '').toLowerCase().replace(/:\d+$/, '');
    const suffix = `.${SITES_DOMAIN()}`;
    const demos = DEMOS();
    let slug = '';
    let base = '';
    let prefix = '';
    let path = req.path;
    if (demos && host === demos.host) {
      if (req.path === '/robots.txt') return res.type('text/plain').send('User-agent: *\nDisallow: /\n');
      const match = /^\/([a-z0-9-]{3,40})(\/.*)?$/.exec(req.path);
      if (!match || !SLUG.test(match[1])) return res.redirect(302, `https://${SITES_DOMAIN()}/`);
      slug = match[1];
      prefix = `/${slug}`;
      path = match[2] || '/';
      base = demoUrl(slug);
    } else if (host.endsWith(suffix)) {
      slug = host.slice(0, -suffix.length);
      if (!slug || slug.includes('.') || RESERVED.has(slug)) return next();
      base = siteUrl(slug);
    } else {
      const custom = customSite(host);
      if (!custom) return next();
      slug = custom.slug;
      base = `https://${host}`;
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') return res.status(405).end();
    siteHeaders(res);
    const site = SLUG.test(slug) ? db.prepare("SELECT s.id, s.slug, s.title, s.html, s.user_id, s.domaine FROM sites s WHERE s.slug = ? AND s.status = 'actif'").get(slug) : null;
    if (site && site.domaine && (prefix || host.endsWith(suffix))) return res.redirect(301, `https://${site.domaine}${prefix ? path : req.originalUrl}`);
    const view = site && hooks.view ? hooks.view(site) : null;
    if (prefix && site && view?.etat !== 'demo' && view?.etat !== 'expire') return res.redirect(301, siteUrl(slug));
    if (prefix || view?.etat === 'demo' || view?.etat === 'expire') res.set('X-Robots-Tag', 'noindex, nofollow');
    const image = /^\/m\/([a-f0-9-]{36})\.(jpg|png|webp)$/.exec(path);
    if (image) {
      const row = site && view?.etat !== 'expire' ? db.prepare('SELECT mime, data FROM site_images WHERE id = ? AND site_id = ?').get(image[1], site.id) : null;
      if (!row) return res.status(404).end();
      return res.set('Cache-Control', 'public, max-age=2592000, immutable').type(row.mime).send(row.data);
    }
    if (!prefix && req.path === '/robots.txt') return res.type('text/plain').send(view?.etat === 'demo' || view?.etat === 'expire' ? 'User-agent: *\nDisallow: /\n' : `User-agent: *\nAllow: /\nSitemap: ${base}/sitemap.xml\n`);
    if (!prefix && req.path === '/sitemap.xml') return res.type('application/xml').send(`<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><url><loc>${base}/</loc></url></urlset>`);
    if (path !== '/' && path !== '/index.html') return res.redirect(301, `${prefix}/`);
    if (!site) return res.status(404).type('html').send(notFoundPage());
    if (view?.etat === 'expire') return res.status(410).set('Cache-Control', 'no-store').type('html').send(expiredPage(contactWhatsapp()));
    if (view?.etat === 'demo') {
      if (req.method === 'GET' && hooks.seen && req.query.apercu === undefined && !/bot|crawl|spider|preview|facebookexternalhit|whatsapp|telegram/i.test(req.get('user-agent') || '')) hooks.seen(site);
      const html = prefix ? site.html.replace(/(["'(]\s*)\/m\/([a-f0-9-]{36}\.(?:jpg|png|webp))/g, `$1${prefix}/m/$2`) : site.html;
      return res.set('Cache-Control', 'no-store').type('html').send(withBanner(html, demoBanner(contactWhatsapp(), site.title)));
    }
    if (view?.etat === 'client') return res.type('html').send(site.html);
    const owner = getUser(site.user_id);
    res.type('html').send(isPro(owner) ? site.html : withBadge(site.html, site.slug));
  });

  async function generate({ prompt, current, signal, onProgress }) {
    if (!process.env.ANTHROPIC_API_KEY) { const error = new Error('Le créateur de sites n’est pas encore configuré.'); error.status = 503; throw error; }
    const content = current
      ? `Voici le site actuel du client :\n\n${current}\n\nModification demandée par le client : ${prompt}\n\nApplique la modification et renvoie le fichier HTML complet.`
      : `Demande du client : ${prompt}\n\nCrée le site complet.`;
    const response = await fetch(`${ANTHROPIC_BASE_URL}/v1/messages`, { method: 'POST', signal, headers: { 'content-type': 'application/json', 'x-api-key': process.env.ANTHROPIC_API_KEY, 'anthropic-version': '2023-06-01' }, body: JSON.stringify({ model: SITE_MODEL(), max_tokens: 16000, system: SYSTEM, messages: [{ role: 'user', content }], stream: true }) });
    if (!response.ok) { const data = await response.json().catch(() => ({})); console.error('Sites :', response.status, data?.error?.message); const error = new Error(`Le créateur de sites est momentanément indisponible. Réessayez dans un instant. (code claude-${response.status})`); error.status = 502; throw error; }
    const decoder = new TextDecoder(); let buffer = ''; let text = ''; let lastSent = 0;
    for await (const chunk of response.body) {
      buffer += decoder.decode(chunk, { stream: true }).replace(/\r\n/g, '\n');
      let index;
      while ((index = buffer.indexOf('\n\n')) !== -1) {
        const block = buffer.slice(0, index); buffer = buffer.slice(index + 2);
        const data = block.split('\n').filter((line) => line.startsWith('data:')).map((line) => line.slice(5).trimStart()).join('\n');
        if (!data) continue;
        let event; try { event = JSON.parse(data); } catch { continue; }
        if (event.type === 'content_block_delta' && event.delta?.type === 'text_delta') {
          text += event.delta.text;
          if (text.length - lastSent > 1500) { lastSent = text.length; onProgress(text.length); }
        } else if (event.type === 'error') { const error = new Error('La création a été interrompue. Réessayez.'); error.status = 502; throw error; }
      }
    }
    const html = extractHTML(text);
    if (!html) { const error = new Error('Le site reçu est incomplet. Réessayez avec une demande plus courte.'); error.status = 502; throw error; }
    return html;
  }

  function stream(res) {
    res.status(200).set({ 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache, no-transform', 'X-Accel-Buffering': 'no', Connection: 'keep-alive' });
    res.flushHeaders?.();
    return (event) => res.write(`data: ${JSON.stringify(event)}\n\n`);
  }

  async function build(req, res, next, { site }) {
    const user = userFrom(req);
    if (!user) return res.status(401).json({ error: 'Connectez-vous pour créer votre site. C’est gratuit.' });
    const prompt = String(req.body?.prompt || '').trim().slice(0, 3000);
    if (prompt.length < 4) return res.status(400).json({ error: 'Décrivez votre activité en quelques mots.' });
    if (!site) {
      const count = db.prepare('SELECT COUNT(*) AS n FROM sites WHERE user_id = ?').get(user.id).n;
      const max = isPro(user) ? LIMITS.pro : LIMITS.free;
      if (count >= max) return res.status(403).json({ error: isPro(user) ? `Vous avez déjà ${max} sites. Supprimez-en un pour en créer un autre.` : 'Le plan gratuit permet un site. Modifiez votre site actuel, ou passez à Pro pour en créer jusqu’à 10.', upgrade: !isPro(user) });
    }
    const wanted = site ? '' : slugify(req.body?.slug || '');
    if (wanted && !slugFree(wanted)) return res.status(409).json({ error: `L’adresse ${wanted}.${SITES_DOMAIN()} n’est pas disponible. Choisissez-en une autre.` });
    const usage = consumeQuestion(req, user);
    if (!usage) return res.status(429).json({ error: 'Vous avez utilisé toutes vos demandes d’aujourd’hui. Revenez demain, ou passez à Pro.', usage: usageFor(req, user), upgrade: !isPro(user) });
    const send = stream(res);
    const controller = new AbortController();
    res.on('close', () => { if (!res.writableEnded) controller.abort(); });
    const keepAlive = setInterval(() => send({ type: 'ping' }), 15000);
    send({ type: 'start', usage });
    try {
      const html = await generate({ prompt, current: site?.html, signal: controller.signal, onProgress: (chars) => send({ type: 'progress', chars }) });
      const stamp = now();
      let saved;
      if (site) {
        db.transaction(() => { saveVersion(site); db.prepare('UPDATE sites SET html = ?, title = ?, updated_at = ? WHERE id = ?').run(html, titleOf(html), stamp, site.id); })();
        saved = db.prepare('SELECT * FROM sites WHERE id = ?').get(site.id);
      } else {
        const slug = wanted || uniqueSlug(titleOf(html));
        const siteId = id();
        db.prepare('INSERT INTO sites (id, user_id, slug, title, html, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)').run(siteId, user.id, slug, titleOf(html), html, stamp, stamp);
        saved = db.prepare('SELECT * FROM sites WHERE id = ?').get(siteId);
      }
      send({ type: 'done', site: publicSite(saved), usage: usageFor(req, user) });
    } catch (error) {
      refundQuestion(req);
      if (error.name !== 'AbortError') { console.error('Sites :', error.message); send({ type: 'error', error: error.status ? error.message : 'La création a échoué. Réessayez.', usage: usageFor(req, user) }); }
    } finally {
      clearInterval(keepAlive);
      res.end();
    }
  }

  app.get('/api/sites', (req, res) => {
    const user = userFrom(req);
    if (!user) return res.json({ sites: [], domain: SITES_DOMAIN(), limit: LIMITS.free });
    const rows = db.prepare('SELECT * FROM sites WHERE user_id = ? ORDER BY updated_at DESC').all(user.id);
    res.json({ sites: rows.map(publicSite), domain: SITES_DOMAIN(), limit: isPro(user) ? LIMITS.pro : LIMITS.free });
  });

  app.get('/api/sites/adresse', (req, res) => {
    const slug = slugify(req.query.slug);
    res.json({ slug, available: slugFree(slug, String(req.query.site || '')), url: slug ? siteUrl(slug) : null });
  });

  app.post('/api/sites', buildLimit, (req, res, next) => { build(req, res, next, { site: null }).catch(next); });

  app.post('/api/sites/:id/modifier', buildLimit, (req, res, next) => {
    if (!req.session.userId) return res.status(401).json({ error: 'Connectez-vous pour modifier votre site.' });
    const site = ownSite(req, req.params.id);
    if (!site) return res.status(404).json({ error: 'Site introuvable.' });
    if (site.status !== 'actif') return res.status(403).json({ error: 'Ce site est suspendu. Contactez le support Minta Services.' });
    build(req, res, next, { site }).catch(next);
  });

  app.get('/api/sites/:id/apercu', (req, res) => {
    if (!req.session.userId) return res.status(401).json({ error: 'Connectez-vous.' });
    const site = ownSite(req, req.params.id);
    if (!site) return res.status(404).json({ error: 'Site introuvable.' });
    res.json({ site: publicSite(site), html: site.html, versions: db.prepare('SELECT COUNT(*) AS n FROM site_versions WHERE site_id = ?').get(site.id).n });
  });

  app.post('/api/sites/:id/adresse', (req, res) => {
    if (!req.session.userId) return res.status(401).json({ error: 'Connectez-vous.' });
    const site = ownSite(req, req.params.id);
    if (!site) return res.status(404).json({ error: 'Site introuvable.' });
    const slug = slugify(req.body?.slug);
    if (!slugFree(slug, site.id)) return res.status(409).json({ error: 'Cette adresse n’est pas disponible. Utilisez 3 à 40 lettres, chiffres ou tirets.' });
    db.prepare('UPDATE sites SET slug = ?, updated_at = ? WHERE id = ?').run(slug, now(), site.id);
    res.json({ site: publicSite(db.prepare('SELECT * FROM sites WHERE id = ?').get(site.id)) });
  });

  app.post('/api/sites/:id/annuler', (req, res) => {
    if (!req.session.userId) return res.status(401).json({ error: 'Connectez-vous.' });
    const site = ownSite(req, req.params.id);
    if (!site) return res.status(404).json({ error: 'Site introuvable.' });
    const previous = db.prepare('SELECT * FROM site_versions WHERE site_id = ? ORDER BY created_at DESC LIMIT 1').get(site.id);
    if (!previous) return res.status(409).json({ error: 'Aucune version précédente.' });
    db.transaction(() => { db.prepare('UPDATE sites SET html = ?, title = ?, updated_at = ? WHERE id = ?').run(previous.html, titleOf(previous.html), now(), site.id); db.prepare('DELETE FROM site_versions WHERE id = ?').run(previous.id); })();
    res.json({ site: publicSite(db.prepare('SELECT * FROM sites WHERE id = ?').get(site.id)) });
  });

  app.delete('/api/sites/:id', (req, res) => {
    if (!req.session.userId) return res.status(401).json({ error: 'Connectez-vous.' });
    const result = db.prepare('DELETE FROM sites WHERE id = ? AND user_id = ?').run(String(req.params.id), req.session.userId);
    if (!result.changes) return res.status(404).json({ error: 'Site introuvable.' });
    res.json({ success: true });
  });

  return {
    hooks,
    generate,
    siteUrl,
    demoUrl,
    uniqueSlug,
    slugFree,
    createSite: ({ userId, slug, html, images = [] }) => {
      const siteId = id();
      const stamp = now();
      db.transaction(() => {
        db.prepare('INSERT INTO sites (id, user_id, slug, title, html, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)').run(siteId, userId, slug, titleOf(html), html, stamp, stamp);
        for (const image of images) db.prepare('INSERT INTO site_images (id, site_id, mime, data, created_at) VALUES (?, ?, ?, ?, ?)').run(image.id, siteId, image.mime, image.data, stamp);
      })();
      return db.prepare('SELECT * FROM sites WHERE id = ?').get(siteId);
    },
    updateHtml: (siteId, html) => {
      const site = db.prepare('SELECT * FROM sites WHERE id = ?').get(String(siteId));
      if (!site) return null;
      db.transaction(() => { saveVersion(site); db.prepare('UPDATE sites SET html = ?, title = ?, updated_at = ? WHERE id = ?').run(html, titleOf(html), now(), site.id); })();
      return db.prepare('SELECT * FROM sites WHERE id = ?').get(site.id);
    },
    setOwner: (siteId, userId) => db.prepare('UPDATE sites SET user_id = ?, updated_at = ? WHERE id = ?').run(userId, now(), String(siteId)).changes,
    setDomain: (siteId, domaine) => db.prepare('UPDATE sites SET domaine = ?, updated_at = ? WHERE id = ?').run(domaine || null, now(), String(siteId)).changes,
    remove: (siteId) => db.prepare('DELETE FROM sites WHERE id = ?').run(String(siteId)).changes,
    list: () => db.prepare('SELECT s.id, s.slug, s.title, s.status, s.created_at, s.updated_at, u.email FROM sites s JOIN users u ON u.id = s.user_id ORDER BY s.updated_at DESC LIMIT 300').all().map((row) => ({ ...row, url: siteUrl(row.slug) })),
    setStatus: (siteId, status) => db.prepare('UPDATE sites SET status = ? WHERE id = ?').run(status, String(siteId)).changes
  };
}

module.exports = { setupSites, slugify, extractHTML, titleOf, RESERVED };
