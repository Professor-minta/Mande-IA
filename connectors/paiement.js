const crypto = require('crypto');
const { crediter } = require('./parrainage');
const path = require('path');
const rateLimit = require('express-rate-limit');

const PLANS = {
  semaine: { id: 'semaine', label: 'Pro Semaine', price: 1000, days: 7, minutes: 15 },
  mois: { id: 'mois', label: 'Pro Mois', price: 3000, days: 30, minutes: 60 },
  trimestre: { id: 'trimestre', label: 'Pro 3 mois', price: 8000, days: 90, minutes: 180 }
};
const PLAN_DEVELOPPEUR = { id: 'developpeur', label: 'Accès développeur', price: 4500, description: 'Accès au Developer Dashboard de Minta Services', retour: `${(process.env.DEVELOPPEURS_URL || 'https://mintaservices.com/developers/dashboard').replace(/\/+$/, '')}/` };
const PLAN_LIVRE = { id: 'livre', label: 'Livre d’architecture', price: Math.round(Number(process.env.LIVRE_PRIX)) || 30000, description: 'Livre PDF : construire sa plateforme web et son assistant IA', retour: `${(process.env.LIVRE_URL || 'https://mintaservices.com/developers/livre').replace(/\/+$/, '')}/` };
const PLANS_UNIQUES = { developpeur: PLAN_DEVELOPPEUR, livre: PLAN_LIVRE };
const planDe = (planId) => (Object.hasOwn(PLANS_UNIQUES, String(planId)) ? PLANS_UNIQUES[planId] : Object.hasOwn(PLANS, String(planId)) ? PLANS[planId] : undefined);
const descriptionDe = (plan) => plan.description || `${plan.label} : ${plan.days} jours de Mande-IA Pro`;
const adresseAnnulation = (plan) => `${plan.retour || `${PUBLIC_URL}/`}?paiement=annule`;
const dejaPaye = (plan) => (plan === PLAN_LIVRE ? 'Vous avez déjà acheté ce livre.' : 'Votre accès est déjà payé.');
const SESSION_UNIQUE_MS = 24 * 60 * 60 * 1000;
const PRO_DAILY_QUESTIONS = 100;
const PUBLIC_URL = (process.env.PUBLIC_URL || 'https://ia.mintaservices.com').replace(/\/+$/, '');
const PAYDUNYA_BASE = process.env.PAYDUNYA_MODE === 'test' ? 'https://app.paydunya.com/sandbox-api/v1' : 'https://app.paydunya.com/api/v1';
const CINETPAY_BASE = 'https://api-checkout.cinetpay.com/v2';
const WAVE_BASE = 'https://api.wave.com/v1';
const HUB2_BASE = 'https://api.hub2.io';
const MANUEL_MOYENS = [
  { id: 'orange', nom: 'Orange Money', env: 'PAIEMENT_MANUEL_ORANGE' },
  { id: 'moov', nom: 'Moov Money', env: 'PAIEMENT_MANUEL_MOOV' },
  { id: 'wave', nom: 'Wave', env: 'PAIEMENT_MANUEL_WAVE' }
];
const REFERENCE_CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const ADMIN_PAGE = path.join(__dirname, 'paiements.html');

function migrate(db) {
  const columns = db.prepare('PRAGMA table_info(users)').all().map((c) => c.name);
  if (!columns.includes('pro_until')) db.exec('ALTER TABLE users ADD COLUMN pro_until TEXT');
  if (!columns.includes('call_seconds')) db.exec('ALTER TABLE users ADD COLUMN call_seconds INTEGER NOT NULL DEFAULT 0');
  db.exec(`CREATE TABLE IF NOT EXISTS payments (id TEXT PRIMARY KEY, user_id TEXT NOT NULL, plan TEXT NOT NULL, amount INTEGER NOT NULL, provider TEXT NOT NULL, reference TEXT UNIQUE, status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'paid', 'failed')), created_at TEXT NOT NULL, paid_at TEXT); CREATE INDEX IF NOT EXISTS payments_user ON payments(user_id);`);
  const paymentColumns = db.prepare('PRAGMA table_info(payments)').all().map((c) => c.name);
  if (!paymentColumns.includes('note')) db.exec('ALTER TABLE payments ADD COLUMN note TEXT');
  if (!paymentColumns.includes('provider_id')) db.exec('ALTER TABLE payments ADD COLUMN provider_id TEXT');
  if (!paymentColumns.includes('url')) db.exec('ALTER TABLE payments ADD COLUMN url TEXT');
  db.exec('CREATE INDEX IF NOT EXISTS payments_provider_id ON payments(provider_id)');
}

function isPro(user) {
  return user?.plan === 'pro' && (!user.pro_until || user.pro_until > new Date().toISOString());
}

function aPaye(db, userId, planId) {
  return Boolean(db.prepare("SELECT 1 FROM payments WHERE user_id = ? AND plan = ? AND status = 'paid'").get(userId, planId));
}
const accesDeveloppeur = (db, userId) => aPaye(db, userId, PLAN_DEVELOPPEUR.id);

const estProprietaire = (getUser) => (req) => {
  const owner = String(process.env.PAIEMENT_ADMIN || process.env.STATS_PROPRIETAIRE || process.env.GMAIL_PROPRIETAIRE || process.env.DRIVE_PROPRIETAIRE || process.env.META_PROPRIETAIRE || '').trim().toLowerCase();
  const user = req.session?.userId ? getUser(req.session.userId) : null;
  return Boolean(owner && user && String(user.email || '').toLowerCase() === owner);
};

function manualInfo() {
  return {
    moyens: MANUEL_MOYENS.map((m) => ({ id: m.id, nom: m.nom, valeur: String(process.env[m.env] || '').trim() })).filter((m) => m.valeur),
    nom: String(process.env.PAIEMENT_MANUEL_NOM || 'Minta Services').trim(),
    whatsapp: String(process.env.PAIEMENT_WHATSAPP || '22377295259').replace(/\D/g, '')
  };
}

function manualReference() {
  let code = '';
  for (let i = 0; i < 6; i += 1) code += REFERENCE_CHARS[crypto.randomInt(REFERENCE_CHARS.length)];
  return `MIA-${code}`;
}

function makeActivator(db, now = () => new Date().toISOString()) {
  return db.transaction((payment, plan, note) => {
    const updated = db.prepare("UPDATE payments SET status = 'paid', paid_at = ?, note = COALESCE(?, note) WHERE id = ? AND status != 'paid'").run(now(), note || null, payment.id);
    if (!updated.changes) return false;
    if (Object.hasOwn(PLANS_UNIQUES, payment.plan)) return true;
    const user = db.prepare('SELECT pro_until FROM users WHERE id = ?').get(payment.user_id);
    if (!user) return true;
    const start = user.pro_until && user.pro_until > now() ? new Date(user.pro_until) : new Date();
    const until = new Date(start.getTime() + plan.days * 24 * 60 * 60 * 1000).toISOString();
    db.prepare("UPDATE users SET plan = 'pro', pro_until = ?, call_seconds = call_seconds + ? WHERE id = ?").run(until, plan.minutes * 60, payment.user_id);
    crediter(db, { userId: payment.user_id, source: 'pro', ref: payment.reference || payment.id, achat: payment.amount ?? plan.price }, now);
    return true;
  });
}

function provider() {
  const name = String(process.env.PAIEMENT_PROVIDER || '').trim().toLowerCase();
  if (name === 'manuel' && manualInfo().moyens.length) return 'manuel';
  if (name === 'paydunya' && process.env.PAYDUNYA_MASTER_KEY && process.env.PAYDUNYA_PRIVATE_KEY && process.env.PAYDUNYA_TOKEN) return 'paydunya';
  if (name === 'cinetpay' && process.env.CINETPAY_API_KEY && process.env.CINETPAY_SITE_ID) return 'cinetpay';
  if (name === 'wave' && process.env.WAVE_API_KEY) return 'wave';
  if (name === 'hub2' && process.env.HUB2_API_KEY && process.env.HUB2_MERCHANT_ID) return 'hub2';
  return '';
}

async function call(url, options = {}) {
  try {
    const response = await fetch(url, { ...options, signal: AbortSignal.timeout(20000) });
    const data = await response.json().catch(() => ({}));
    return { ok: response.ok, status: response.status, data };
  } catch (error) { return { ok: false, status: 0, data: { message: error.message } }; }
}

const paydunyaHeaders = () => ({
  'content-type': 'application/json',
  'PAYDUNYA-MASTER-KEY': process.env.PAYDUNYA_MASTER_KEY,
  'PAYDUNYA-PRIVATE-KEY': process.env.PAYDUNYA_PRIVATE_KEY,
  'PAYDUNYA-TOKEN': process.env.PAYDUNYA_TOKEN
});

const waveHeaders = () => ({ 'content-type': 'application/json', Authorization: `Bearer ${process.env.WAVE_API_KEY}` });
const hub2Headers = () => ({
  'content-type': 'application/json',
  ApiKey: process.env.HUB2_API_KEY,
  MerchantId: process.env.HUB2_MERCHANT_ID,
  Environment: process.env.HUB2_ENVIRONMENT === 'live' ? 'live' : 'sandbox'
});
const hub2Providers = () => String(process.env.HUB2_PROVIDERS || 'orange,moov').split(',').map((p) => p.trim().toLowerCase()).filter(Boolean);
const isReference = (value) => /^MIA[0-9A-F]{18}$/.test(String(value || ''));

const PROVIDERS = {
  paydunya: {
    async create(payment, plan, user) {
      const res = await call(`${PAYDUNYA_BASE}/checkout-invoice/create`, {
        method: 'POST',
        headers: paydunyaHeaders(),
        body: JSON.stringify({
          invoice: { total_amount: plan.price, description: descriptionDe(plan), customer: { email: user.email } },
          store: { name: 'Mande-IA', tagline: 'Votre voix, notre intelligence', website_url: PUBLIC_URL, logo_url: `${PUBLIC_URL}/icons/icon-512.png` },
          custom_data: { payment_id: payment.id },
          actions: { cancel_url: adresseAnnulation(plan), return_url: `${PUBLIC_URL}/paiement/retour`, callback_url: `${PUBLIC_URL}/api/paiement/webhook` }
        })
      });
      if (res.data?.response_code !== '00' || !res.data?.token) throw new Error(`PayDunya ${res.status} ${res.data?.response_text || res.data?.message || ''}`.trim());
      return { url: res.data.response_text, reference: res.data.token };
    },
    async check(reference) {
      const res = await call(`${PAYDUNYA_BASE}/checkout-invoice/confirm/${encodeURIComponent(reference)}`, { headers: paydunyaHeaders() });
      const status = res.data?.status;
      return { status: status === 'completed' ? 'paid' : status === 'cancelled' || status === 'failed' ? 'failed' : 'pending', amount: Number(res.data?.invoice?.total_amount) };
    },
    reference(req) {
      const body = req.body || {};
      return body['data[invoice][token]'] || body.data?.invoice?.token || req.query.token || body.token || '';
    }
  },
  cinetpay: {
    async create(payment, plan, user) {
      const res = await call(`${CINETPAY_BASE}/payment`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          apikey: process.env.CINETPAY_API_KEY,
          site_id: process.env.CINETPAY_SITE_ID,
          transaction_id: payment.reference,
          amount: plan.price,
          currency: 'XOF',
          description: plan.description || `${plan.label} Mande-IA`,
          customer_email: user.email,
          notify_url: `${PUBLIC_URL}/api/paiement/webhook`,
          return_url: `${PUBLIC_URL}/paiement/retour`,
          channels: 'MOBILE_MONEY',
          lang: 'fr',
          metadata: payment.id
        })
      });
      if (res.data?.code !== '201' || !res.data?.data?.payment_url) throw new Error(`CinetPay ${res.status} ${res.data?.message || ''} ${res.data?.description || ''}`.trim());
      return { url: res.data.data.payment_url, reference: payment.reference };
    },
    async check(reference) {
      const res = await call(`${CINETPAY_BASE}/payment/check`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ apikey: process.env.CINETPAY_API_KEY, site_id: process.env.CINETPAY_SITE_ID, transaction_id: reference })
      });
      const status = res.data?.data?.status;
      return { status: status === 'ACCEPTED' ? 'paid' : status === 'REFUSED' ? 'failed' : 'pending', amount: Number(res.data?.data?.amount) };
    },
    reference(req) {
      const body = req.body || {};
      return body.cpm_trans_id || body.transaction_id || req.query.transaction_id || '';
    }
  },
  wave: {
    // Wave Checkout : https://docs.wave.com/checkout. Notre référence MIA… part en client_reference, l'id cos-… est gardé en provider_id.
    async create(payment, plan) {
      const res = await call(`${WAVE_BASE}/checkout/sessions`, {
        method: 'POST',
        headers: waveHeaders(),
        body: JSON.stringify({
          amount: String(plan.price),
          currency: 'XOF',
          client_reference: payment.reference,
          success_url: `${PUBLIC_URL}/paiement/retour?ref=${payment.reference}`,
          error_url: adresseAnnulation(plan)
        })
      });
      if (!res.ok || !res.data?.wave_launch_url || !res.data?.id) throw new Error(`Wave ${res.status} ${res.data?.code || ''} ${res.data?.message || ''}`.trim());
      return { url: res.data.wave_launch_url, reference: payment.reference, providerId: res.data.id };
    },
    async check(reference, payment) {
      if (!payment?.provider_id) return { status: 'pending' };
      const res = await call(`${WAVE_BASE}/checkout/sessions/${encodeURIComponent(payment.provider_id)}`, { headers: waveHeaders() });
      if (!res.ok) return { status: 'pending' };
      const d = res.data || {};
      if (d.payment_status === 'succeeded') return { status: 'paid', amount: Number(d.amount) };
      return { status: d.checkout_status === 'expired' ? 'failed' : 'pending' };
    },
    reference(req) {
      const body = req.body || {};
      if (String(body.type || '').startsWith('checkout.session')) return body.data?.client_reference || '';
      return isReference(req.query.ref) ? req.query.ref : '';
    }
  },
  hub2: {
    // Hub2 Payment Links : https://docs.hub2.io (Orange Money, Moov…). Notre référence MIA… part en purchaseReference, l'id pl_… est gardé en provider_id.
    async create(payment, plan, user) {
      const res = await call(`${HUB2_BASE}/payment-links`, {
        method: 'POST',
        headers: hub2Headers(),
        body: JSON.stringify({
          purchaseReference: payment.reference,
          description: descriptionDe(plan),
          amount: plan.price,
          currency: 'XOF',
          country: String(process.env.HUB2_COUNTRY || 'ML').toUpperCase(),
          type: 'single_use',
          expirationDate: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
          paymentMethods: ['mobile_money'],
          providers: hub2Providers(),
          successUrl: `${PUBLIC_URL}/paiement/retour?ref=${payment.reference}`,
          failureUrl: adresseAnnulation(plan)
        })
      });
      if (!res.ok || !res.data?.url || !res.data?.id) throw new Error(`Hub2 ${res.status} ${res.data?.code || ''} ${res.data?.message || ''}`.trim());
      return { url: res.data.url, reference: payment.reference, providerId: res.data.id };
    },
    async check(reference, payment) {
      if (!payment?.provider_id) return { status: 'pending' };
      const res = await call(`${HUB2_BASE}/payment-links/${encodeURIComponent(payment.provider_id)}`, { headers: hub2Headers() });
      if (!res.ok) return { status: 'pending' };
      const d = res.data || {};
      const ok = (d.paymentAttempts || []).find((a) => a.status === 'successful');
      if (ok) return { status: 'paid', amount: Number(ok.amount) };
      return { status: d.status === 'expired' || d.status === 'closed' ? 'failed' : 'pending' };
    },
    reference(req) {
      const body = req.body || {};
      const data = body.data || {};
      const candidates = [data.purchaseReference, data.paymentLink?.purchaseReference, data.payment_link?.purchaseReference, data.paymentLinkId, data.id, req.query.ref];
      return candidates.find((v) => isReference(v) || /^pl_/.test(String(v || ''))) || '';
    }
  },
  manuel: {
    async check() { return { status: 'pending' }; },
    reference() { return ''; }
  }
};

function setupPayments(app, { db, getUser, now, id, surAccesDeveloppeur = () => {}, surAchatLivre = () => {}, livreEnVente = () => false }) {
  migrate(db);
  const active = provider();
  console.log(active ? `Paiement : ${active}${active === 'paydunya' && process.env.PAYDUNYA_MODE === 'test' ? ' (mode test)' : ''}${active === 'hub2' ? ` (${hub2Headers().Environment})` : ''}${active === 'manuel' ? ` (${manualInfo().moyens.map((m) => m.nom).join(', ')} ; validation sur /admin/paiements)` : ''}.` : 'Paiement : désactivé (PAIEMENT_PROVIDER vide ou clés manquantes). « Passer à Pro » ouvre WhatsApp.');

  const activer = makeActivator(db, now);
  const activate = (payment, plan, note) => {
    const fait = activer(payment, plan, note);
    if (fait && payment.plan === PLAN_DEVELOPPEUR.id) surAccesDeveloppeur(getUser(payment.user_id));
    if (fait && payment.plan === PLAN_LIVRE.id) surAchatLivre(getUser(payment.user_id));
    return fait;
  };
  const isOwner = estProprietaire(getUser);
  const ouvertures = new Set();
  const adminLimit = rateLimit({ windowMs: 60 * 1000, limit: 60, standardHeaders: true, legacyHeaders: false });

  async function confirm(reference) {
    const payment = reference ? db.prepare('SELECT * FROM payments WHERE reference = ? OR provider_id = ?').get(String(reference), String(reference)) : null;
    if (!payment) return null;
    if (payment.status !== 'pending') return payment.status;
    const plan = planDe(payment.plan);
    const result = await PROVIDERS[payment.provider].check(payment.reference, payment);
    if (result.status === 'paid') {
      if (result.amount !== payment.amount) { console.error(`Paiement ${payment.id} : montant reçu ${result.amount} au lieu de ${payment.amount}, Pro non activé.`); return 'pending'; }
      if (activate(payment, plan)) console.log(`Paiement ${payment.id} : ${plan.label} activé.`);
      return 'paid';
    }
    if (result.status === 'failed') db.prepare("UPDATE payments SET status = 'failed' WHERE id = ? AND status = 'pending'").run(payment.id);
    return result.status;
  }

  async function sessionEnCours(userId, plan) {
    const depuis = new Date(Date.now() - SESSION_UNIQUE_MS).toISOString();
    const lignes = db.prepare("SELECT reference, url, provider, amount FROM payments WHERE user_id = ? AND plan = ? AND provider != 'manuel' AND status = 'pending' AND created_at > ? ORDER BY created_at DESC LIMIT 5").all(userId, plan.id, depuis);
    let url = null;
    for (const ligne of lignes) {
      const statut = await confirm(ligne.reference);
      if (statut === 'paid') return { paye: true };
      if (statut === 'pending' && !url && ligne.url && ligne.provider === active && ligne.amount === plan.price) url = ligne.url;
    }
    return { url };
  }

  app.get('/api/paiement/offres', (req, res) => {
    res.json({ enabled: Boolean(active), mode: active === 'manuel' ? 'manuel' : active ? 'en-ligne' : null, plans: Object.values(PLANS), proDailyQuestions: PRO_DAILY_QUESTIONS, manuel: active === 'manuel' ? manualInfo() : null });
  });

  app.post('/api/paiement/checkout', async (req, res, next) => {
    let verrou = null;
    try {
      if (!active) return res.status(503).json({ error: 'Le paiement en ligne n’est pas encore ouvert.' });
      const user = req.session.userId ? getUser(req.session.userId) : null;
      if (!user) return res.status(401).json({ error: 'Connectez-vous ou créez un compte pour payer.' });
      const plan = planDe(req.body?.plan);
      if (!plan) return res.status(400).json({ error: 'Formule inconnue.' });
      if (Object.hasOwn(PLANS_UNIQUES, plan.id) && aPaye(db, user.id, plan.id)) return res.status(409).json({ error: dejaPaye(plan) });
      if (plan === PLAN_LIVRE && !livreEnVente()) return res.status(409).json({ error: 'Le livre n’est pas encore en vente.' });
      if (active === 'manuel') {
        const since = new Date(Date.now() - 3 * 24 * 60 * 60 * 1000).toISOString();
        let pending = db.prepare("SELECT reference FROM payments WHERE user_id = ? AND plan = ? AND provider = 'manuel' AND status = 'pending' AND created_at > ? ORDER BY created_at DESC").get(user.id, plan.id, since);
        if (!pending) {
          const recent = db.prepare("SELECT COUNT(*) AS n FROM payments WHERE user_id = ? AND provider = 'manuel' AND status = 'pending' AND created_at > ?").get(user.id, since).n;
          if (recent >= 3) return res.status(429).json({ error: 'Vous avez déjà des demandes en attente. Envoyez votre capture sur WhatsApp, nous les vérifions.' });
          pending = { reference: manualReference() };
          db.prepare('INSERT INTO payments (id, user_id, plan, amount, provider, reference, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)').run(id(), user.id, plan.id, plan.price, 'manuel', pending.reference, now());
        }
        return res.json({ manual: { ...manualInfo(), reference: pending.reference, plan: plan.label, amount: plan.price, email: user.email } });
      }
      if (Object.hasOwn(PLANS_UNIQUES, plan.id)) {
        const cle = `${user.id}:${plan.id}`;
        if (ouvertures.has(cle)) return res.status(409).json({ error: 'Votre paiement est en cours d’ouverture. Patientez un instant.' });
        ouvertures.add(cle);
        verrou = cle;
        const enCours = await sessionEnCours(user.id, plan);
        if (enCours.paye) return res.status(409).json({ error: dejaPaye(plan) });
        if (enCours.url) return res.json({ url: enCours.url });
      }
      const payment = { id: id(), reference: `MIA${crypto.randomBytes(9).toString('hex').toUpperCase()}` };
      let checkout;
      try { checkout = await PROVIDERS[active].create(payment, plan, user); }
      catch (error) { console.error('Paiement :', error.message); return res.status(502).json({ error: 'Le service de paiement ne répond pas. Réessayez dans un instant.' }); }
      db.prepare('INSERT INTO payments (id, user_id, plan, amount, provider, reference, provider_id, url, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)').run(payment.id, user.id, plan.id, plan.price, active, checkout.reference, checkout.providerId || null, checkout.url, now());
      res.json({ url: checkout.url });
    } catch (error) { next(error); } finally { if (verrou) ouvertures.delete(verrou); }
  });

  app.post('/api/paiement/verifier', async (req, res, next) => {
    try {
      const reference = String(req.body?.reference || '');
      const owned = req.session.userId && db.prepare('SELECT 1 FROM payments WHERE reference = ? AND user_id = ?').get(reference, req.session.userId);
      if (!owned) return res.status(404).json({ error: 'Paiement introuvable.' });
      const status = await confirm(reference);
      const user = getUser(req.session.userId);
      res.json({ status, pro: isPro(user), proUntil: user?.pro_until || null });
    } catch (error) { next(error); }
  });

  app.get('/api/paiement/webhook', (req, res) => res.sendStatus(200));
  app.post('/api/paiement/webhook', (req, res) => {
    res.sendStatus(200);
    const reference = Object.values(PROVIDERS).map((p) => p.reference(req)).find(Boolean);
    if (reference) confirm(reference).catch((error) => console.error('Paiement webhook :', error.message));
  });

  app.all('/paiement/retour', (req, res) => {
    const reference = Object.values(PROVIDERS).map((p) => p.reference(req)).find(Boolean) || '';
    const paiement = reference ? db.prepare('SELECT plan, reference FROM payments WHERE reference = ? OR provider_id = ?').get(String(reference), String(reference)) : null;
    const retour = PLANS_UNIQUES[paiement?.plan]?.retour;
    if (retour) return res.redirect(303, `${retour}?paiement=retour&ref=${encodeURIComponent(paiement.reference)}`);
    res.redirect(303, `/?paiement=retour&ref=${encodeURIComponent(reference)}`);
  });

  const adminJson = (req, res, next) => {
    if (!isOwner(req)) return res.status(404).json({ error: 'introuvable' });
    res.set('Cache-Control', 'no-store');
    if (req.method === 'POST' && !req.is('application/json')) return res.status(415).json({ error: 'JSON attendu.' });
    next();
  };
  const cleanNote = (value) => String(value || '').replace(/\s+/g, ' ').trim().slice(0, 120) || null;
  const paymentRows = (where, ...args) => db.prepare(`SELECT p.id, p.reference, p.plan, p.amount, p.provider, p.status, p.created_at, p.paid_at, p.note, u.email FROM payments p LEFT JOIN users u ON u.id = p.user_id WHERE ${where}`).all(...args);

  app.get('/admin/paiements', adminLimit, (req, res) => {
    if (!isOwner(req)) return res.redirect('/');
    res.set('Cache-Control', 'no-store');
    res.sendFile(ADMIN_PAGE);
  });

  app.get('/api/admin/paiements', adminLimit, adminJson, (req, res) => {
    const total = db.prepare("SELECT COALESCE(SUM(amount), 0) AS montant, COUNT(*) AS nombre FROM payments WHERE status = 'paid'").get();
    res.json({
      mode: active || null,
      manuel: manualInfo(),
      plans: [...Object.values(PLANS), ...Object.values(PLANS_UNIQUES)],
      attente: paymentRows("p.status = 'pending' AND p.provider = 'manuel' ORDER BY p.created_at DESC LIMIT 50"),
      recents: paymentRows("p.status != 'pending' ORDER BY COALESCE(p.paid_at, p.created_at) DESC LIMIT 30"),
      total
    });
  });

  app.post('/api/admin/paiements/valider', adminLimit, adminJson, (req, res) => {
    const payment = db.prepare('SELECT * FROM payments WHERE reference = ?').get(String(req.body?.reference || '').trim().toUpperCase());
    if (!payment) return res.status(404).json({ error: 'Référence introuvable.' });
    if (payment.status === 'paid') return res.status(409).json({ error: 'Ce paiement est déjà validé.' });
    activate(payment, planDe(payment.plan), cleanNote(req.body?.note));
    const user = getUser(payment.user_id);
    console.log(`Paiement ${payment.reference} : ${planDe(payment.plan).label} validé à la main.`);
    res.json({ ok: true, plan: payment.plan, email: user?.email || null, proUntil: user?.pro_until || null });
  });

  app.post('/api/admin/paiements/refuser', adminLimit, adminJson, (req, res) => {
    const updated = db.prepare("UPDATE payments SET status = 'failed', note = COALESCE(?, note) WHERE reference = ? AND status = 'pending'").run(cleanNote(req.body?.note), String(req.body?.reference || '').trim().toUpperCase());
    if (!updated.changes) return res.status(404).json({ error: 'Aucune demande en attente avec cette référence.' });
    res.json({ ok: true });
  });

  app.post('/api/admin/paiements/activer', adminLimit, adminJson, (req, res) => {
    const plan = planDe(req.body?.plan);
    if (!plan) return res.status(400).json({ error: 'Formule inconnue.' });
    const target = db.prepare('SELECT id FROM users WHERE email = ?').get(String(req.body?.email || '').trim().toLowerCase());
    if (!target) return res.status(404).json({ error: 'Aucun compte avec cette adresse. La personne doit d’abord créer son compte sur ia.mintaservices.com.' });
    if (Object.hasOwn(PLANS_UNIQUES, plan.id) && aPaye(db, target.id, plan.id)) return res.status(409).json({ error: `Ce compte a déjà payé : ${plan.label}.` });
    const payment = { id: id(), user_id: target.id, plan: plan.id, amount: plan.price, reference: manualReference() };
    db.prepare('INSERT INTO payments (id, user_id, plan, amount, provider, reference, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)').run(payment.id, target.id, plan.id, plan.price, 'manuel', payment.reference, now());
    activate(payment, plan, cleanNote(req.body?.note));
    const user = getUser(target.id);
    console.log(`Paiement ${payment.reference} : ${plan.label} enregistré et activé à la main.`);
    res.json({ ok: true, plan: plan.id, reference: payment.reference, email: user.email, proUntil: user.pro_until });
  });
}

module.exports = { setupPayments, estProprietaire, migrate, isPro, manualInfo, makeActivator, PLANS, PLAN_DEVELOPPEUR, PLAN_LIVRE, planDe, aPaye, accesDeveloppeur, PRO_DAILY_QUESTIONS };
