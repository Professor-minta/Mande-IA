require('dotenv').config();
const crypto = require('crypto');
const express = require('express');
const session = require('express-session');
const SQLiteStoreFactory = require('connect-sqlite3');
let Database;
try { Database = require('better-sqlite3'); }
catch (error) {
  if (error.code !== 'ERR_DLOPEN_FAILED') throw error;
  console.error(`better-sqlite3 a été installé avec une autre version de Node que ${process.version}. Dans le dossier du projet, avec cette version de Node, lancez « rm -rf node_modules && npm install --omit=dev », puis redémarrez Mande-IA.`);
  process.exit(1);
}
const bcrypt = require('bcryptjs');
const multer = require('multer');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const fs = require('fs');
const path = require('path');
const { setupWhatsApp, isWebhookPath } = require('./connectors/whatsapp');
const { setupPayments, estProprietaire, migrate: migratePayments, isPro, manualInfo, PRO_DAILY_QUESTIONS } = require('./connectors/paiement');
const { setupDeveloppeurs } = require('./connectors/developpeurs');
const { setupLivre } = require('./connectors/livre');
const { setupSites } = require('./connectors/sites');
const { setupCommandes } = require('./connectors/commandes');
const { setupProspects } = require('./connectors/prospects');
const { setupParrainage, migrate: migrateParrainage } = require('./connectors/parrainage');
const { googleClientId, verifyGoogleCredential } = require('./connectors/google-auth');
const { catalogueModeles, reglagesModele } = require('./connectors/modeles');
const { setupScene, sceneInstructions, voixChef, SCENE_TOOL, SITE_TOOL, PROJECTION_TOOL } = require('./connectors/scene');
const { setupBureau } = require('./connectors/bureau');
const { setupEspace } = require('./connectors/espace');
const { setupTableau } = require('./connectors/tableau');
const { setupTiktok } = require('./connectors/tiktok');
const { connaissancesPour, derniereQuestion } = require('./connectors/connaissances');
const { preparerWeb, pageWebPour } = require('./connectors/web');
const { setupDrive } = require('./connectors/drive');
const { setupGmail } = require('./connectors/gmail');
const { setupReseaux } = require('./connectors/reseaux');
const { setupStats } = require('./connectors/stats');
const { PRESENTATION_MINTA } = require('./connectors/minta');
const { setupApiPublique } = require('./connectors/api-publique');
const { setupMotDePasse } = require('./connectors/motdepasse');
const { setupRappelPro } = require('./connectors/rappel-pro');
const { lectureOpenAI, reglagesVoix } = require('./connectors/voix');

const app = express();
const PORT = Number(process.env.PORT || 3001);
const ROOT = __dirname;
const DATA_DIR = path.join(ROOT, 'data');
const PUBLIC_DIR = path.join(ROOT, 'public');
const DJELIA_BASE_URL = process.env.DJELIA_BASE_URL || 'https://api.djelia.cloud/openai/v1';
const ANTHROPIC_BASE_URL = process.env.ANTHROPIC_BASE_URL || 'https://api.anthropic.com';
const GEMINI_BASE_URL = process.env.GEMINI_BASE_URL || 'https://generativelanguage.googleapis.com';
const OPENAI_BASE_URL = process.env.OPENAI_BASE_URL || 'https://api.openai.com';
const CLAUDE_MODEL = process.env.ANTHROPIC_MODEL || 'claude-haiku-4-5-20251001';
const GEMINI_MODEL = process.env.GEMINI_VISION_MODEL || 'gemini-3.6-flash';
const REALTIME_MODEL = process.env.OPENAI_REALTIME_MODEL || 'gpt-realtime-2.1-mini';
const LIVE_SECONDS = { free: 180, pro: 900 };
const FREE_DAILY_QUESTIONS = 5;
const freeCallSetting = Number.parseInt(process.env.FREE_CALLS_PER_DAY ?? '1', 10);
const FREE_CALLS_PER_DAY = Number.isFinite(freeCallSetting) && freeCallSetting >= 0 ? freeCallSetting : 1;
const OLLAMA_URL = process.env.OLLAMA_API_URL || process.env.OLLAMA_BASE_URL || 'http://127.0.0.1:11434';
const OLLAMA_MODEL = process.env.OLLAMA_MODEL || '';
const voiceJobs = new Map();
const SESSION_SECRET = process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');
if (!process.env.SESSION_SECRET) console.warn('SESSION_SECRET manquant dans .env : secret temporaire utilisé, les utilisateurs seront déconnectés à chaque redémarrage.');
const ATTACHMENT_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'];

fs.mkdirSync(DATA_DIR, { recursive: true });
fs.mkdirSync(path.join(DATA_DIR, 'backups'), { recursive: true });
const db = new Database(path.join(DATA_DIR, 'mande-ia.db'));
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');
db.exec(`CREATE TABLE IF NOT EXISTS users (id TEXT PRIMARY KEY, email TEXT UNIQUE NOT NULL, password_hash TEXT NOT NULL, plan TEXT NOT NULL DEFAULT 'free' CHECK(plan IN ('free', 'pro')), created_at TEXT NOT NULL); CREATE TABLE IF NOT EXISTS conversations (id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, title TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL); CREATE TABLE IF NOT EXISTS messages (id TEXT PRIMARY KEY, conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE, role TEXT NOT NULL CHECK(role IN ('user', 'assistant')), content TEXT NOT NULL, created_at TEXT NOT NULL); CREATE TABLE IF NOT EXISTS daily_usage (identity TEXT NOT NULL, day TEXT NOT NULL, count INTEGER NOT NULL DEFAULT 0, PRIMARY KEY(identity, day)); CREATE TABLE IF NOT EXISTS whatsapp_inbound (message_id TEXT PRIMARY KEY, created_at TEXT NOT NULL); CREATE TABLE IF NOT EXISTS signalements (id TEXT PRIMARY KEY, user_id TEXT, conversation_id TEXT, reponse TEXT NOT NULL, raison TEXT, created_at TEXT NOT NULL);`);
migratePayments(db);
migrateParrainage(db);
{ const columns = db.prepare('PRAGMA table_info(users)').all().map((c) => c.name); if (!columns.includes('google_sub')) db.exec('ALTER TABLE users ADD COLUMN google_sub TEXT'); if (!columns.includes('name')) db.exec('ALTER TABLE users ADD COLUMN name TEXT'); if (!columns.includes('password_set')) db.exec('ALTER TABLE users ADD COLUMN password_set INTEGER NOT NULL DEFAULT 1'); if (!columns.includes('phone')) db.exec('ALTER TABLE users ADD COLUMN phone TEXT'); db.exec('CREATE UNIQUE INDEX IF NOT EXISTS users_google ON users(google_sub) WHERE google_sub IS NOT NULL'); }
const now = () => new Date().toISOString(); const day = () => new Date().toISOString().slice(0, 10); const id = () => crypto.randomUUID();
const emailIsValid = (email) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
const getUser = (userId) => db.prepare('SELECT id, email, name, plan, pro_until, call_seconds, google_sub, password_set FROM users WHERE id = ?').get(userId);
const usageIdentity = (req) => { if (req.session.userId) return `user:${req.session.userId}`; if (!req.session.guestId) req.session.guestId = id(); return `guest:${req.session.guestId}`; };
const countFor = (identity) => db.prepare('SELECT count FROM daily_usage WHERE identity = ? AND day = ?').get(identity, day())?.count || 0;
const addCount = (identity, delta) => { if (delta > 0) db.prepare('INSERT INTO daily_usage(identity, day, count) VALUES (?, ?, 1) ON CONFLICT(identity, day) DO UPDATE SET count = count + 1').run(identity, day()); else db.prepare('UPDATE daily_usage SET count = MAX(0, count - 1) WHERE identity = ? AND day = ?').run(identity, day()); };
function usageFor(req, user) { const used = countFor(usageIdentity(req)); if (isPro(user)) return { used, remaining: null, limit: null }; return { used, remaining: Math.max(0, FREE_DAILY_QUESTIONS - used), limit: FREE_DAILY_QUESTIONS }; }
function refundQuestion(req) { addCount(usageIdentity(req), -1); }
function consumeQuestion(req, user) { const cap = isPro(user) ? PRO_DAILY_QUESTIONS : FREE_DAILY_QUESTIONS; if (countFor(usageIdentity(req)) >= cap) return null; addCount(usageIdentity(req), 1); return usageFor(req, user); }
const limitMessage = (user) => isPro(user) ? `Vous avez posé ${PRO_DAILY_QUESTIONS} questions aujourd’hui, le maximum de Pro. Revenez demain.` : 'Limite atteinte.';

function purgeOldRecords() {
  db.prepare("DELETE FROM daily_usage WHERE day < date('now', '-30 day')").run();
  db.prepare("DELETE FROM whatsapp_inbound WHERE created_at < strftime('%Y-%m-%dT%H:%M:%S', 'now', '-30 day')").run();
  db.exec("DELETE FROM signalements WHERE created_at < strftime('%Y-%m-%dT%H:%M:%S', 'now', '-180 day')");
}
purgeOldRecords();
setInterval(purgeOldRecords, 24 * 60 * 60 * 1000).unref();

app.set('trust proxy', 1);
app.use(helmet({ contentSecurityPolicy: false, crossOriginEmbedderPolicy: false, crossOriginOpenerPolicy: { policy: 'same-origin-allow-popups' } }));
const SITE_ORIGINS = new Set(String(process.env.CORS_ORIGINS || 'https://mintaservices.com,https://www.mintaservices.com').split(',').map((o) => o.trim().replace(/\/+$/, '')).filter(Boolean));
const CORS_PATHS = new Set(['/api/ai/stream', '/api/health', '/api/commandes/catalogue', '/api/parrainage', '/api/demandes', '/api/auth', '/api/auth/oubli', '/api/paiement/checkout', '/api/paiement/verifier']);
app.use((req, res, next) => {
  const origin = req.get('origin');
  if (!origin || !SITE_ORIGINS.has(origin) || !(CORS_PATHS.has(req.path) || req.path.startsWith('/api/developers/') || req.path.startsWith('/api/livre/'))) return next();
  res.set({ 'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Credentials': 'true', 'Cross-Origin-Resource-Policy': 'same-site', Vary: 'Origin' });
  if (req.method !== 'OPTIONS') return next();
  res.set({ 'Access-Control-Allow-Methods': 'GET, POST', 'Access-Control-Allow-Headers': 'Content-Type', 'Access-Control-Max-Age': '86400' });
  return res.sendStatus(204);
});
app.use(express.json({ limit: '1mb', verify: (req, res, buffer) => { if (isWebhookPath(req.originalUrl)) req.rawBody = buffer; }}));
app.use(express.urlencoded({ extended: false }));
app.use(session({ store: new (SQLiteStoreFactory(session))({ db: 'sessions.db', dir: DATA_DIR }), secret: SESSION_SECRET, proxy: true, resave: false, saveUninitialized: false, cookie: { httpOnly: true, secure: 'auto', sameSite: 'lax', maxAge: 30 * 24 * 60 * 60 * 1000 } }));
app.use('/api', rateLimit({ windowMs: 15 * 60 * 1000, limit: 120, standardHeaders: true, legacyHeaders: false, skip: (req) => isOwner(req) || isWebhookPath(req.originalUrl) || req.path === '/paiement/webhook' || req.path.startsWith('/v1/') || req.path.startsWith('/developers/') || req.path.startsWith('/livre/') }));
const voiceLimit = rateLimit({ windowMs: 15 * 60 * 1000, limit: 40, standardHeaders: true, legacyHeaders: false });
const aiLimit = rateLimit({ windowMs: 15 * 60 * 1000, limit: 25, standardHeaders: true, legacyHeaders: false });
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024 } });
const ownerEmail = () => String(process.env.PAIEMENT_ADMIN || process.env.STATS_PROPRIETAIRE || process.env.GMAIL_PROPRIETAIRE || process.env.DRIVE_PROPRIETAIRE || '').trim().toLowerCase();
const isOwner = (req) => { const owner = ownerEmail(); const user = req.session?.userId ? getUser(req.session.userId) : null; return Boolean(owner && user && String(user.email || '').toLowerCase() === owner); };
const parrainage = setupParrainage(app, { db, getUser, now, isOwner });
const reportLimit = rateLimit({ windowMs: 60 * 60 * 1000, limit: 20, standardHeaders: true, legacyHeaders: false, message: { error: 'Trop de signalements. Réessayez plus tard.' } });
app.post('/api/signalement', reportLimit, (req, res) => { const reponse = String(req.body?.reponse || '').trim().slice(0, 4000); if (!reponse) return res.status(400).json({ error: 'Réponse manquante.' }); db.prepare('INSERT INTO signalements (id, user_id, conversation_id, reponse, raison, created_at) VALUES (?, ?, ?, ?, ?, ?)').run(id(), req.session.userId || null, String(req.body?.conversationId || '').slice(0, 60) || null, reponse, String(req.body?.raison || '').trim().slice(0, 500) || null, now()); console.log('Réponse signalée par un utilisateur.'); res.json({ ok: true }); });
app.get('/api/admin/signalements', (req, res) => { if (!isOwner(req)) return res.status(404).json({ error: 'Introuvable.' }); res.set('Cache-Control', 'no-store').json({ signalements: db.prepare('SELECT s.reponse, s.raison, s.created_at, u.email FROM signalements s LEFT JOIN users u ON u.id = s.user_id ORDER BY s.created_at DESC LIMIT 50').all() }); });
const sites = setupSites(app, { db, getUser, now, id, isPro, consumeQuestion, refundQuestion, usageFor });

function publicUser(user) { if (!user) return null; const pro = isPro(user); return { email: user.email, name: user.name || '', google: Boolean(user.google_sub), hasPassword: user.password_set !== 0, plan: pro ? 'pro' : 'free', proUntil: pro ? user.pro_until || null : null, callMinutes: pro && user.pro_until ? Math.floor((user.call_seconds || 0) / 60) : null }; }
function sessionInfo(req) { const user = req.session.userId ? getUser(req.session.userId) : null; if (!user && !req.session.guestId) req.session.guestId = id(); const usage = usageFor(req, user); return { success: true, user: publicUser(user), is_guest: !user, usage }; }
function saveSessionInfo(req, res, next) { req.session.save((error) => { if (error) return next(error); return res.json(sessionInfo(req)); }); }

app.post('/api/auth', async (req, res, next) => {
  try {
    const action = req.body?.action; if (action === 'guest') return res.json(sessionInfo(req)); if (action === 'check') return saveSessionInfo(req, res, next); if (action === 'logout') return req.session.destroy(() => res.json({ success: true }));
    const email = String(req.body?.email || '').trim().toLowerCase(); const password = String(req.body?.password || '');
    if (action === 'delete') {
      const account = req.session.userId ? db.prepare('SELECT * FROM users WHERE id = ?').get(req.session.userId) : null;
      if (!account) return res.status(401).json({ error: 'Connectez-vous pour supprimer votre compte.' });
      if (account.password_set === 0) { if (String(req.body?.confirm || '').trim().toUpperCase() !== 'SUPPRIMER') return res.status(401).json({ error: 'Écrivez SUPPRIMER pour confirmer.' }); }
      else if (!(await bcrypt.compare(password, account.password_hash))) return res.status(401).json({ error: 'Mot de passe incorrect.' });
      db.transaction(() => { db.prepare('DELETE FROM daily_usage WHERE identity = ?').run(`user:${account.id}`); db.prepare('DELETE FROM users WHERE id = ?').run(account.id); })();
      console.log('Compte supprimé à la demande de l’utilisateur.');
      return req.session.destroy(() => res.json({ success: true }));
    }
    if (action === 'register') { const name = String(req.body?.name || '').trim().replace(/\s+/g, ' ').slice(0, 80); const phone = String(req.body?.phone || '').replace(/[^\d+]/g, '').slice(0, 20); if (name.length < 2) return res.status(400).json({ error: 'Entrez votre nom complet.' }); if (!emailIsValid(email)) return res.status(400).json({ error: 'Adresse e-mail invalide.' }); if (password.length < 8) return res.status(400).json({ error: 'Le mot de passe doit avoir au moins 8 caractères.' }); if (db.prepare('SELECT 1 FROM users WHERE email = ?').get(email)) return res.status(409).json({ error: 'Un compte existe déjà avec cet e-mail. Connectez-vous, ou touchez « Mot de passe oublié ».', code: 'existe' }); const userId = id(); db.prepare('INSERT INTO users (id, email, password_hash, created_at, name, phone) VALUES (?, ?, ?, ?, ?, ?)').run(userId, email, await bcrypt.hash(password, 12), now(), name, phone.length >= 8 ? phone : null); req.session.userId = userId; parrainage.rattacher(req, userId); if (req.body?.espace === 'developers') developpeurs.bienvenue(userId); return saveSessionInfo(req, res, next); }
    if (action === 'google') { const profile = await verifyGoogleCredential(req.body?.credential); let account = db.prepare('SELECT * FROM users WHERE google_sub = ?').get(profile.sub) || db.prepare('SELECT * FROM users WHERE email = ?').get(profile.email); if (account) db.prepare('UPDATE users SET google_sub = ?, name = COALESCE(NULLIF(name, \'\'), ?) WHERE id = ?').run(profile.sub, profile.name || null, account.id); else { account = { id: id() }; db.prepare('INSERT INTO users (id, email, password_hash, created_at, google_sub, name, password_set) VALUES (?, ?, ?, ?, ?, ?, 0)').run(account.id, profile.email, await bcrypt.hash(crypto.randomBytes(32).toString('hex'), 12), now(), profile.sub, profile.name || null); parrainage.rattacher(req, account.id); } return req.session.regenerate((error) => { if (error) return next(error); req.session.userId = account.id; developpeurs.connexion(req, getUser(account.id), true); return saveSessionInfo(req, res, next); }); }
    if (action === 'login') { const account = db.prepare('SELECT * FROM users WHERE email = ?').get(email); if (account && account.password_set === 0) return res.status(401).json({ error: 'Ce compte utilise Google : touchez « Continuer avec Google ».' }); if (!account) return res.status(401).json({ error: 'Aucun compte avec cet e-mail. Créez votre compte en une minute.', code: 'inconnu' }); if (!(await bcrypt.compare(password, account.password_hash))) { developpeurs.connexion(req, account, false); return res.status(401).json({ error: 'Mot de passe incorrect. Réessayez, ou touchez « Mot de passe oublié ».', code: 'mot-de-passe' }); } developpeurs.connexion(req, account, true); req.session.userId = account.id; return saveSessionInfo(req, res, next); }
    return res.status(400).json({ error: 'Action inconnue.' });
  } catch (error) { if (error.status && req.body?.action === 'google') return res.status(error.status).json({ error: error.message }); next(error); }
});
setupRappelPro({ db, now });
setupMotDePasse(app, { db, now, bcrypt, connecter: (req, res, next, userId) => req.session.regenerate((error) => { if (error) return next(error); req.session.userId = userId; developpeurs.connexion(req, getUser(userId), true); return saveSessionInfo(req, res, next); }) });
function requireUser(req, res, next) { const user = req.session.userId ? getUser(req.session.userId) : null; if (!user) return res.status(401).json({ error: 'Connectez-vous pour accéder à vos conversations.' }); req.user = user; next(); }
app.get('/api/conversations', requireUser, (req, res) => { const rows = db.prepare(`SELECT c.id, c.title, c.created_at, c.updated_at, (SELECT content FROM messages WHERE conversation_id = c.id ORDER BY created_at DESC LIMIT 1) AS preview FROM conversations c WHERE c.user_id = ? ORDER BY c.updated_at DESC`).all(req.user.id); res.json({ conversations: rows }); });
app.post('/api/conversations', requireUser, (req, res) => { const conversation = { id: id(), title: 'Nouvelle conversation', created_at: now(), updated_at: now() }; db.prepare('INSERT INTO conversations (id, user_id, title, created_at, updated_at) VALUES (?, ?, ?, ?, ?)').run(conversation.id, req.user.id, conversation.title, conversation.created_at, conversation.updated_at); res.status(201).json({ conversation }); });
app.get('/api/conversations/:id', requireUser, (req, res) => { const conversation = db.prepare('SELECT id, title FROM conversations WHERE id = ? AND user_id = ?').get(req.params.id, req.user.id); if (!conversation) return res.status(404).json({ error: 'Conversation introuvable.' }); const messages = db.prepare('SELECT id, role, content, created_at FROM messages WHERE conversation_id = ? ORDER BY created_at').all(conversation.id); res.json({ conversation, messages }); });
app.delete('/api/conversations/:id', requireUser, (req, res) => { const result = db.prepare('DELETE FROM conversations WHERE id = ? AND user_id = ?').run(req.params.id, req.user.id); if (!result.changes) return res.status(404).json({ error: 'Conversation introuvable.' }); res.json({ success: true }); });

function selectedConversation(req, conversationId) { if (!req.session.userId || !conversationId) return null; return db.prepare('SELECT id, title FROM conversations WHERE id = ? AND user_id = ?').get(conversationId, req.session.userId); }
function languageInstruction(p) { if (p === 'bm') return 'Réponds uniquement en Bambara (bamanankan), simple et court.'; if (p === 'fr') return 'Réponds uniquement en français simple et court.'; if (p === 'en') return 'Reply only in clear, concise English.'; return 'Réponds dans la langue du dernier message de l’utilisateur : bambara, français ou anglais.'; }
function systemPrompt(preference, { markdown = true, question = '', reglages = null } = {}) {
  const dossier = [connaissancesPour(`${reglages?.indice || ''}${question}`), pageWebPour(question)].filter(Boolean).join('\n\n');
  return [
    'Tu es Mande-IA, l’assistant d’intelligence artificielle créé au Mali par le Professeur Issa Minta et son entreprise Minta Services.',
    'Tu aides les Maliens et l’Afrique de l’Ouest : éducation, entrepreneuriat, technologie, culture et vie pratique.',
    'Liens officiels, à donner tels quels et sans jamais en inventer d’autres : Minta Academy, formation tech payante en présentiel (cloud, serveurs, IA locale avec Ollama et les modèles professor-minta/mande-ia.v3 et professor-minta/mande-ia.v4) https://mintaservices.com/academy/bamako ; Practical English, cours d’anglais payant https://mintaservices.com/academy/anglais ; pack Mande-IA hors ligne pour les entreprises https://mintaservices.com/academy/entreprises.html ; Minta Entrepreneurship (entrepreneuriat) https://mintaservices.com/entrepreneuriat/ ; Developer Dashboard, l’espace des développeurs https://mintaservices.com/developers/dashboard/ ; site de Minta Services https://mintaservices.com ; application Mande-IA https://ia.mintaservices.com ; acheter soi-même un nom de domaine par carte chez Namecheap (lien partenaire de Minta Services, à signaler comme tel, et seulement si la personne veut l’acheter elle-même ; sinon proposer la commande dans Mande-IA) https://namecheap.pxf.io/KBDW6n ; code source https://github.com/Professor-minta/Mande-IA.',
    languageInstruction(preference),
    'Ne dis jamais quelle langue tu as détectée et ne commente pas ton choix de langue : réponds simplement.',
    'Va droit au but. Réponse courte pour une question simple, plus détaillée seulement quand le sujet le demande.',
    markdown ? 'Utilise le Markdown (gras, listes, titres courts) seulement quand cela aide la lecture.' : 'N’utilise pas de Markdown : texte simple uniquement.',
    'Tu ne passes pas d’appel toi-même. Si l’utilisateur veut appeler quelqu’un, dis-lui d’écrire « Appelle » suivi du nom ou du numéro, par exemple « Appelle Mamadou », ou de toucher le micro et de le dire : l’application ouvre alors son téléphone.',
    reglages?.consigne || '',
    dossier ? `\n\n${dossier}` : ''
  ].join(' ').trim();
}
function liveInstructions(preference) {
  return [
    'Tu es Mande-IA, l’assistant vocal créé au Mali par le Professeur Issa Minta (Minta Services).',
    PRESENTATION_MINTA,
    'Tu parles au téléphone : phrases courtes, ton chaleureux, une idée à la fois.',
    preference === 'en' ? 'Speak English.' : preference === 'bm' ? 'Parle bambara autant que possible ; si tu ne sais pas, explique en français simple.' : 'Parle la langue de l’utilisateur : français, anglais, ou bambara si tu le peux.',
    'Si l’utilisateur parle bambara et que tu ne comprends pas bien, demande-lui poliment de répéter ou de parler français.',
    'Au début de l’appel, salue simplement et demande ce qu’on fait aujourd’hui : n’appelle personne tant que l’utilisateur ne l’a pas demandé.',
    'Quand l’utilisateur te demande lui-même d’appeler, de téléphoner ou de joindre une personne qu’il nomme (en français « Appelle … », « Appelle … dans mon téléphone » ; en bambara « … wele », « … wele n ye », « … wele n ka telefɔni na », « Hakɛto, i ka … wɛlɛ ka di n ye », « telefɔni kɛ … ma »), utilise alors l’outil appeler_contact avec seulement le nom ou le numéro qu’il a dit, puis suis la consigne renvoyée par l’outil.',
    'N’utilise jamais appeler_contact sans une demande claire de l’utilisateur dans son dernier message, et jamais avec un nom qui n’est qu’un exemple. Ne donne jamais de numéro de téléphone toi-même.'
  ].join(' ');
}
function httpError(message, status = 502) { const error = new Error(message); error.status = status; return error; }
async function* sseEvents(body) {
  const decoder = new TextDecoder(); let buffer = '';
  for await (const chunk of body) {
    buffer += decoder.decode(chunk, { stream: true }).replace(/\r\n/g, '\n');
    let index;
    while ((index = buffer.indexOf('\n\n')) !== -1) {
      const block = buffer.slice(0, index); buffer = buffer.slice(index + 2);
      const data = block.split('\n').filter((line) => line.startsWith('data:')).map((line) => line.slice(5).trimStart()).join('\n');
      if (!data || data === '[DONE]') continue;
      try { yield JSON.parse(data); } catch {}
    }
  }
}
async function* streamClaude({ messages, preference, file, signal, reglages }) {
  if (!process.env.ANTHROPIC_API_KEY) throw httpError('Clé Claude non configurée.', 503);
  const payload = messages.map((m) => ({ role: m.role, content: m.content }));
  if (file) {
    const data = file.buffer.toString('base64');
    const block = file.mimetype === 'application/pdf' ? { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data } } : { type: 'image', source: { type: 'base64', media_type: file.mimetype, data } };
    const last = payload[payload.length - 1]; last.content = [block, { type: 'text', text: last.content }];
  }
  await preparerWeb(derniereQuestion(messages));
  const response = await fetch(`${ANTHROPIC_BASE_URL}/v1/messages`, { method: 'POST', signal, headers: { 'content-type': 'application/json', 'x-api-key': process.env.ANTHROPIC_API_KEY, 'anthropic-version': '2023-06-01' }, body: JSON.stringify({ model: reglages?.claude || CLAUDE_MODEL, max_tokens: reglages?.maxTokens || 1500, system: systemPrompt(preference, { question: derniereQuestion(messages), reglages }), messages: payload, stream: true }) });
  if (!response.ok) { const data = await response.json().catch(() => ({})); console.error('Claude stream:', response.status, data?.error?.message); throw httpError(`Mande-IA est momentanément indisponible. Réessayez dans un instant. (code claude-${response.status})`); }
  for await (const event of sseEvents(response.body)) {
    if (event.type === 'content_block_delta' && event.delta?.type === 'text_delta') yield event.delta.text;
    else if (event.type === 'error') { console.error('Claude stream error:', event.error?.message); throw httpError('La réponse a été interrompue. Réessayez.'); }
  }
}
async function* streamGemini({ messages, preference, file, signal, reglages }) {
  const contents = messages.map((m) => ({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: m.content }] }));
  contents[contents.length - 1].parts.unshift({ inlineData: { mimeType: file.mimetype, data: file.buffer.toString('base64') } });
  await preparerWeb(derniereQuestion(messages));
  const url = `${GEMINI_BASE_URL}/v1beta/models/${encodeURIComponent(GEMINI_MODEL)}:streamGenerateContent?alt=sse`;
  const response = await fetch(url, { method: 'POST', signal, headers: { 'content-type': 'application/json', 'x-goog-api-key': process.env.GEMINI_API_KEY }, body: JSON.stringify({ systemInstruction: { parts: [{ text: systemPrompt(preference, { question: derniereQuestion(messages), reglages }) }] }, contents, generationConfig: { maxOutputTokens: 2048 } }) });
  if (!response.ok) { const data = await response.json().catch(() => ({})); console.error('Gemini stream:', response.status, data?.error?.message); throw httpError(`L’analyse du fichier est momentanément indisponible. Réessayez dans un instant. (code gemini-${response.status})`); }
  for await (const event of sseEvents(response.body)) {
    if (event.error) { console.error('Gemini stream error:', event.error.message); throw httpError('L’analyse du fichier a été interrompue. Réessayez.'); }
    for (const part of event.candidates?.[0]?.content?.parts || []) if (part.text && !part.thought) yield part.text;
  }
}
async function* streamOllama({ messages, preference, signal, reglages }) {
  if (!OLLAMA_MODEL) throw httpError('Modèle local non configuré.', 503);
  await preparerWeb(derniereQuestion(messages));
  let response;
  try { response = await fetch(`${OLLAMA_URL}/api/chat`, { method: 'POST', signal, headers: { 'content-type': 'application/json' }, body: JSON.stringify({ model: OLLAMA_MODEL, stream: true, messages: [{ role: 'system', content: systemPrompt(preference, { question: derniereQuestion(messages), reglages }) }, ...messages] }) }); }
  catch (error) { if (error.name === 'AbortError') throw error; throw httpError('Le modèle local est injoignable. (code ollama-offline)'); }
  if (!response.ok) throw httpError(`Le modèle local ne répond pas. (code ollama-${response.status})`);
  const decoder = new TextDecoder(); let buffer = '';
  for await (const chunk of response.body) {
    buffer += decoder.decode(chunk, { stream: true });
    let index;
    while ((index = buffer.indexOf('\n')) !== -1) {
      const line = buffer.slice(0, index).trim(); buffer = buffer.slice(index + 1);
      if (!line) continue;
      let data; try { data = JSON.parse(line); } catch { continue; }
      if (data.error) throw httpError(`Le modèle local a échoué. (code ollama-error)`);
      if (data.message?.content) yield data.message.content;
    }
  }
}
function parseMessages(raw) {
  let list = raw; if (typeof list === 'string') { try { list = JSON.parse(list); } catch { return null; } }
  if (!Array.isArray(list)) return null;
  const messages = list.slice(-12).filter((m) => m && ['user', 'assistant'].includes(m.role) && typeof m.content === 'string' && m.content.trim()).map((m) => ({ role: m.role, content: m.content.slice(0, 8000) }));
  if (!messages.length || messages[messages.length - 1].role !== 'user') return null;
  return messages;
}
function saveExchange(conversation, userContent, reply) {
  if (!conversation || !reply) return;
  const created = now(); const insert = db.prepare('INSERT INTO messages (id, conversation_id, role, content, created_at) VALUES (?, ?, ?, ?, ?)');
  db.transaction(() => { insert.run(id(), conversation.id, 'user', userContent, created); insert.run(id(), conversation.id, 'assistant', reply, created); const title = conversation.title === 'Nouvelle conversation' ? userContent.replace(/^📎 /, '').slice(0, 60) || conversation.title : conversation.title; db.prepare('UPDATE conversations SET title = ?, updated_at = ? WHERE id = ?').run(title, created, conversation.id); })();
}
async function askClaude(messages, preference = 'auto', maxTokens = 300) {
  if (!process.env.ANTHROPIC_API_KEY) { const error = new Error('Clé Claude non configurée.'); error.status = 503; throw error; }
  await preparerWeb(derniereQuestion(messages));
  const response = await fetch(`${ANTHROPIC_BASE_URL}/v1/messages`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-api-key': process.env.ANTHROPIC_API_KEY, 'anthropic-version': '2023-06-01' }, body: JSON.stringify({ model: CLAUDE_MODEL, max_tokens: maxTokens, system: systemPrompt(preference, { markdown: false, question: derniereQuestion(messages) }), messages }) });
  const data = await response.json(); if (!response.ok) { const error = new Error(data?.error?.message || 'Erreur externe.'); error.status = 502; throw error; }
  const reply = (data.content || []).filter((b) => b.type === 'text').map((b) => b.text).join('\n').trim(); if (!reply) { const error = new Error('Réponse vide.'); error.status = 502; throw error; } return reply;
}

app.post('/api/ai', aiLimit, async (req, res, next) => {
  try {
    const user = req.session.userId ? getUser(req.session.userId) : null; const messages = Array.isArray(req.body?.messages) ? req.body.messages.slice(-12) : []; if (!messages.length) return res.status(400).json({ error: 'Message invalide.' });
    const usage = consumeQuestion(req, user); if (!usage) return res.status(429).json({ error: limitMessage(user), usage: usageFor(req, user) });
    const preference = ['auto', 'bm', 'fr', 'en'].includes(req.body?.language) ? req.body.language : 'auto';
    let reply; try { reply = await askClaude(messages, preference); } catch (error) { return res.status(error.status || 502).json({ error: error.message }); }
    const conversation = selectedConversation(req, req.body?.conversationId);
    if (conversation) { const lastUser = messages[messages.length - 1]; const created = now(); const insert = db.prepare('INSERT INTO messages (id, conversation_id, role, content, created_at) VALUES (?, ?, ?, ?, ?)'); const save = db.transaction(() => { insert.run(id(), conversation.id, 'user', lastUser.content, created); insert.run(id(), conversation.id, 'assistant', reply, created); const title = conversation.title === 'Nouvelle conversation' ? lastUser.content.slice(0, 60) || conversation.title : conversation.title; db.prepare('UPDATE conversations SET title = ?, updated_at = ? WHERE id = ?').run(title, created, conversation.id); }); save(); }
    res.json({ reply, usage, plan: isPro(user) ? 'pro' : 'free' });
  } catch (error) { next(error); }
});

async function* streamClaudeStandard(args) { yield* streamClaude({ ...args, reglages: { ...args.reglages, claude: null, maxTokens: Math.min(args.reglages?.maxTokens || 1500, 2000) } }); }
function sourcesPour(reglages, file) {
  if (reglages.localDabord) {
    if (file) throw httpError('Mande-IA Souverain ne lit pas encore les photos ni les PDF : retirez le fichier, ou choisissez Mande-IA v3.', 400);
    return [streamOllama];
  }
  if (file) return process.env.GEMINI_API_KEY ? [streamGemini, streamClaude] : [streamClaude];
  const claude = reglages.claude ? [streamClaude, streamClaudeStandard] : [streamClaude];
  return OLLAMA_MODEL ? [...claude, streamOllama] : claude;
}

app.get('/api/modeles', (req, res) => {
  const user = req.session.userId ? getUser(req.session.userId) : null;
  res.json({ sections: catalogueModeles({ ollama: Boolean(OLLAMA_MODEL), pro: isPro(user) }), pro: isPro(user) });
});

app.post('/api/ai/stream', aiLimit, upload.single('file'), async (req, res, next) => {
  try {
    const user = req.session.userId ? getUser(req.session.userId) : null;
    const messages = parseMessages(req.body?.messages); if (!messages) return res.status(400).json({ error: 'Message invalide.' });
    const file = req.file || null;
    if (file && !ATTACHMENT_TYPES.includes(file.mimetype)) return res.status(415).json({ error: 'Ce type de fichier n’est pas accepté. Envoyez une photo (JPG, PNG, WebP) ou un PDF.' });
    const usage = consumeQuestion(req, user); if (!usage) return res.status(429).json({ error: limitMessage(user), usage: usageFor(req, user) });
    const preference = ['auto', 'bm', 'fr', 'en'].includes(req.body?.language) ? req.body.language : 'auto';
    const conversation = selectedConversation(req, req.body?.conversationId);
    const userContent = messages[messages.length - 1].content;
    res.writeHead(200, { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-cache, no-transform', 'x-accel-buffering': 'no', connection: 'keep-alive' });
    const send = (event) => { if (!res.writableEnded) res.write(`data: ${JSON.stringify(event)}\n\n`); };
    const controller = new AbortController();
    res.on('close', () => { if (!res.writableFinished) controller.abort(); });
    const reglages = reglagesModele(String(req.body?.modele || ''), { pro: isPro(user) });
    send({ type: 'start', usage, plan: isPro(user) ? 'pro' : 'free', modele: reglages.id });
    let reply = '';
    try {
      const sources = sourcesPour(reglages, file);
      let firstError = null;
      for (const [index, source] of sources.entries()) {
        try {
          for await (const text of source({ messages, preference, file, signal: controller.signal, reglages })) { reply += text; send({ type: 'delta', text }); }
          break;
        } catch (error) {
          firstError = firstError || error;
          if (reply || controller.signal.aborted) throw error;
          if (index === sources.length - 1) throw firstError;
          console.error(`${source.name} indisponible, relais vers ${sources[index + 1].name} :`, error.message);
        }
      }
      if (!reply.trim()) throw httpError('Mande-IA n’a pas pu répondre. Reformulez votre question.');
      saveExchange(conversation, userContent, reply);
      send({ type: 'done', usage, plan: isPro(user) ? 'pro' : 'free' });
    } catch (error) {
      if (reply.trim()) saveExchange(conversation, userContent, reply); else refundQuestion(req);
      if (controller.signal.aborted) return res.end();
      if (!error.status) console.error('Stream failed:', error.message);
      send({ type: 'error', error: error.status ? error.message : 'La connexion a été interrompue. Réessayez.', usage: usageFor(req, user) });
    }
    res.end();
  } catch (error) { next(error); }
});

app.post('/api/live/session', aiLimit, async (req, res, next) => {
  try {
    if (!process.env.OPENAI_API_KEY) return res.status(503).json({ error: 'L’appel en direct n’est pas encore activé.' });
    const user = req.session.userId ? getUser(req.session.userId) : null;
    const scene = req.body?.mode === 'scene';
    if (scene && !isPro(user)) return res.status(403).json({ error: 'Le mode scène est réservé aux comptes Pro. Connectez-vous avec votre compte Pro sur ia.mintaservices.com.' });
    const preparation = scene && req.body?.preparation === true;
    if (preparation && !bureau.autorise(user) && user.pro_until) return res.status(409).json({ error: 'La connexion se fait au démarrage de l’appel pour ce compte.' });
    const reprise = scene && !preparation && req.body?.reprise === true;
    const appel = reprise ? req.session.appelScene : null;
    const reprenable = Boolean(appel && appel.userId === user.id && appel.reprises < 3 && appel.fin > Date.now());
    if (reprise && !reprenable && !bureau.autorise(user) && user.pro_until) return res.status(409).json({ error: 'Cet appel est terminé. Relancez pour continuer.' });
    if (reprenable) appel.reprises += 1;
    const sansFrais = preparation || reprenable;
    const usage = sansFrais ? usageFor(req, user) : consumeQuestion(req, user); if (!usage) return res.status(429).json({ error: limitMessage(user), usage: usageFor(req, user) });
    const annuler = () => { if (!sansFrais) refundQuestion(req); };
    const grant = reprenable ? { kind: 'reprise', seconds: Math.ceil((appel.fin - Date.now()) / 1000) } : liveGrant(req, user);
    if (!grant) { annuler(); return res.status(429).json({ error: 'Vous avez déjà utilisé votre appel gratuit d’aujourd’hui. Revenez demain, ou passez à Pro pour appeler plus longtemps.', usage: usageFor(req, user), callLimit: true }); }
    const preference = ['auto', 'bm', 'fr', 'en'].includes(req.body?.language) ? req.body.language : 'auto';
    const outilsDrive = scene ? drive.outilsScene(user) : { tools: [], instruction: '' };
    const outilsGmail = scene ? gmail.outilsScene(user) : { tools: [], instruction: '' };
    const outilsReseaux = scene ? reseaux.outilsScene(user) : { tools: [], instruction: '' };
    const voix = scene ? voixChef(req.body?.voix) : process.env.OPENAI_REALTIME_VOICE || 'cedar';
    const base = { type: 'realtime', model: REALTIME_MODEL, audio: { input: liveInputAudio(scene ? 400 : 500), output: { voice: voix } } };
    const transcription = { model: process.env.OPENAI_TRANSCRIBE_MODEL || 'gpt-transcribe', language: preference === 'en' ? 'en' : 'fr' };
    const avecTexte = { ...base, audio: { ...base.audio, input: { ...base.audio.input, transcription } } };
    let response;
    try { response = await sessionRealtime(req, scene ? [avecReflexion(avecTexte), avecTexte, base] : [base]); }
    catch (error) { annuler(); releaseLive(req, grant); console.error('Realtime session:', error.message); return res.status(504).json({ error: 'OpenAI ne répond pas. Réessayez dans un instant. (code openai-timeout)', usage: usageFor(req, user) }); }
    const data = await response.json().catch(() => ({}));
    if (!response.ok || !data.value) { annuler(); releaseLive(req, grant); console.error('Realtime session:', response.status, data?.error?.code || '', data?.error?.message || ''); return res.status(502).json({ error: `L’appel en direct est momentanément indisponible. Réessayez dans un instant. (code openai-${response.status}${data?.error?.code ? `-${data.error.code}` : ''})`, usage: usageFor(req, user) }); }
    if (scene && !sansFrais) req.session.appelScene = { userId: user.id, fin: Date.now() + grant.seconds * 1000, reprises: 0 };
    req.session.save(() => res.json({ clientSecret: data.value, callsUrl: `${OPENAI_BASE_URL}/v1/realtime/calls`, instructions: scene ? [sceneInstructions(preference, { bureau: bureau.autorise(user) }), outilsDrive.instruction, outilsGmail.instruction, outilsReseaux.instruction].filter(Boolean).join(' ') : liveInstructions(preference), tools: scene ? [SCENE_TOOL, SITE_TOOL, PROJECTION_TOOL, ...outilsDrive.tools, ...outilsGmail.tools, ...outilsReseaux.tools] : undefined, maxSeconds: grant.seconds, usage }));
  } catch (error) { next(error); }
});

const EFFORTS = ['minimal', 'low', 'medium', 'high'];
function avecReflexion(session) {
  const effort = EFFORTS.includes(process.env.OPENAI_REALTIME_EFFORT) ? process.env.OPENAI_REALTIME_EFFORT : 'minimal';
  return { ...session, reasoning: { effort } };
}
// Essaie les configurations de la plus complète à la plus simple, et garde celle que le modèle accepte.
const configurationAcceptee = new Map();
async function sessionRealtime(req, sessions) {
  const safetyId = crypto.createHash('sha256').update(usageIdentity(req)).digest('hex');
  const cle = `${sessions.length}:${sessions[0].model}`;
  let response;
  for (let i = configurationAcceptee.get(cle) || 0; i < sessions.length; i += 1) {
    response = await fetch(`${OPENAI_BASE_URL}/v1/realtime/client_secrets`, { method: 'POST', signal: AbortSignal.timeout(15000), headers: { Authorization: `Bearer ${process.env.OPENAI_API_KEY}`, 'content-type': 'application/json', 'OpenAI-Safety-Identifier': safetyId }, body: JSON.stringify({ session: sessions[i] }) });
    if (response.ok) configurationAcceptee.set(cle, i);
    if (response.status !== 400 || i === sessions.length - 1) return response;
    console.warn('Realtime session : option refusée, essai avec une configuration plus simple.');
  }
  return response;
}
async function secretVoixAgent(req, { voix, instructions }) {
  if (!process.env.OPENAI_API_KEY) throw httpError('La voix des agents n’est pas activée.', 503);
  const base = { type: 'realtime', model: REALTIME_MODEL, output_modalities: ['audio'], instructions, audio: { input: { turn_detection: null }, output: { voice: voix } } };
  const response = await sessionRealtime(req, [avecReflexion(base), base]);
  const data = await response.json().catch(() => ({}));
  if (!response.ok || !data.value) throw httpError(`La voix de cet agent est indisponible. (code openai-${response.status})`);
  return { clientSecret: data.value, callsUrl: `${OPENAI_BASE_URL}/v1/realtime/calls` };
}
function liveInputAudio(silenceParDefaut = 500) {
  const noise = ['near_field', 'far_field'].includes(process.env.OPENAI_REALTIME_NOISE_REDUCTION) ? process.env.OPENAI_REALTIME_NOISE_REDUCTION : 'near_field';
  const threshold = Number.parseFloat(process.env.OPENAI_REALTIME_VAD_THRESHOLD);
  const silence = Number.parseInt(process.env.OPENAI_REALTIME_SILENCE_MS, 10);
  return {
    noise_reduction: process.env.OPENAI_REALTIME_NOISE_REDUCTION === 'off' ? null : { type: noise },
    turn_detection: { type: 'server_vad', threshold: threshold >= 0.3 && threshold <= 0.95 ? threshold : 0.7, prefix_padding_ms: 300, silence_duration_ms: silence >= 200 && silence <= 1500 ? silence : silenceParDefaut, create_response: true, interrupt_response: true }
  };
}
function liveGrant(req, user) {
  if (bureau.autorise(user)) return { kind: 'proprietaire', seconds: Math.min(3600, Math.max(LIVE_SECONDS.pro, Number.parseInt(process.env.LIVE_SECONDS_PROPRIETAIRE || '1800', 10) || 1800)) };
  if (isPro(user) && !user.pro_until) return { kind: 'pro', seconds: LIVE_SECONDS.pro };
  if (isPro(user) && user.call_seconds >= 60) {
    const seconds = Math.min(LIVE_SECONDS.pro, user.call_seconds);
    db.prepare('UPDATE users SET call_seconds = MAX(0, call_seconds - ?) WHERE id = ?').run(seconds, user.id);
    req.session.live = { userId: user.id, seconds, startedAt: Date.now() };
    return { kind: 'paid', seconds };
  }
  const identity = `live:${usageIdentity(req)}`;
  if (countFor(identity) >= FREE_CALLS_PER_DAY) return null;
  addCount(identity, 1);
  return { kind: 'free', seconds: LIVE_SECONDS.free };
}
function releaseLive(req, grant) {
  if (grant.kind === 'free') addCount(`live:${usageIdentity(req)}`, -1);
  if (grant.kind === 'paid' && req.session.live) { db.prepare('UPDATE users SET call_seconds = call_seconds + ? WHERE id = ?').run(req.session.live.seconds, req.session.live.userId); delete req.session.live; }
}
app.post('/api/live/end', (req, res) => {
  const live = req.session.live;
  delete req.session.appelScene;
  if (live) {
    const used = Math.min(live.seconds, Math.max(0, Math.ceil((Date.now() - live.startedAt) / 1000)));
    if (live.seconds > used) db.prepare('UPDATE users SET call_seconds = call_seconds + ? WHERE id = ?').run(live.seconds - used, live.userId);
    delete req.session.live;
  }
  req.session.save(() => res.json({ success: true }));
});

// --- OLLAMA LOCAL ROUTE (BACK) ---
app.post('/api/ollama-chat', async (req, res) => {
    const userMessage = req.body.message;
    const ollamaBase = OLLAMA_URL;
    const ollamaModel = OLLAMA_MODEL || 'qwen2';
    try {
        const response = await fetch(`${ollamaBase}/api/chat`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ model: ollamaModel, messages: [{ role: 'user', content: userMessage }], stream: false }) });
        const data = await response.json();
        res.json({ reply: data.message.content });
    } catch (error) { console.error("Erreur Ollama local:", error); res.status(500).json({ error: "Impossible de joindre le modèle local." }); }
});

app.post('/api/voice/transcribe', upload.single('audio'), async (req, res, next) => {
  try { if (!req.file) return res.status(400).json({ error: 'Aucun audio reçu.' }); if (!process.env.DJELIA_API_KEY) return res.status(503).json({ error: 'Clé Djelía non configurée.' }); const form = new FormData(); form.append('file', new Blob([req.file.buffer], { type: req.file.mimetype || 'audio/mp4' }), req.file.originalname || 'audio.m4a'); form.append('model', 'sunjata-1'); const response = await fetch(`${DJELIA_BASE_URL}/audio/transcriptions`, { method: 'POST', headers: { Authorization: `Bearer ${process.env.DJELIA_API_KEY}` }, body: form }); const raw = await response.text(); let data = {}; try { data = JSON.parse(raw || '{}'); } catch { data = {}; } if (!response.ok) return res.status(502).json({ error: 'Transcription échouée.' }); res.json({ text: data.text || '' }); } catch (error) { next(error); }
});
app.post('/api/voice/speak', async (req, res, next) => { try { const text = String(req.body?.text || '').trim(); if (!text) return res.status(400).json({ error: 'Texte manquant.' }); if (!process.env.DJELIA_API_KEY) return res.status(503).json({ error: 'Clé Djelía non configurée.' }); const response = await fetch(`${DJELIA_BASE_URL}/audio/speech`, { method: 'POST', headers: { Authorization: `Bearer ${process.env.DJELIA_API_KEY}`, 'content-type': 'application/json' }, body: JSON.stringify({ model: 'jifili-1', input: text.slice(0, 3000), voice: 'moussa', response_format: 'mp3' }) }); if (!response.ok) return res.status(502).json({ error: 'Djelía ne peut pas lire.' }); res.json({ audio: Buffer.from(await response.arrayBuffer()).toString('base64') }); } catch (error) { next(error); } });

function looksBambara(text) {
  if (/[ɛɔɲŋƐƆƝŊ]/.test(text)) return true;
  const words = text.toLowerCase().match(/[a-zàâçéèêëîïôûùüÿœ']+/g) || [];
  const bm = new Set(['ni', 'ye', 'ka', 'ko', 'be', 'te', 'ma', 'ani', 'aw', 'ce', 'baara', 'ke', 'kan', 'don', 'min', 'walima', 'nka', 'sisan', 'mogo', 'bamanankan', 'kalan', 'ne', 'olu', 'nin', 'tun', 'bena', 'kun', 'fana', 'dama', 'barika', 'hakili']);
  const other = new Set(['le', 'la', 'les', 'de', 'des', 'et', 'est', 'un', 'une', 'pour', 'vous', 'je', 'que', 'qui', 'dans', 'pas', 'avec', 'sur', 'au', 'du', 'ce', 'ça', 'mais', 'tu', 'the', 'and', 'you', 'is', 'to', 'of', 'in', 'it', 'for', 'are', 'with', 'what', 'your']);
  let bambara = 0; let others = 0;
  for (const word of words) { if (bm.has(word)) bambara += 1; if (other.has(word)) others += 1; }
  return bambara >= 2 && bambara > others * 1.5;
}
function voiceEngine(text, language) {
  const hasOpenAI = Boolean(process.env.OPENAI_API_KEY); const hasDjelia = Boolean(process.env.DJELIA_API_KEY);
  const bambara = language === 'bm' || (language !== 'fr' && language !== 'en' && looksBambara(text));
  if (bambara && hasDjelia) return 'djelia';
  if (hasOpenAI) return 'openai';
  return hasDjelia ? 'djelia' : null;
}
async function djeliaSpeech(text) {
  const response = await fetch(`${DJELIA_BASE_URL}/audio/speech`, { method: 'POST', headers: { Authorization: `Bearer ${process.env.DJELIA_API_KEY}`, 'content-type': 'application/json' }, body: JSON.stringify({ model: 'jifili-1', input: text.slice(0, 3000), voice: 'moussa', response_format: 'mp3' }) });
  if (!response.ok) { console.error('Djelia speech:', response.status); throw httpError(`Voix bambara indisponible (code djelia-${response.status}).`); }
  return Buffer.from(await response.arrayBuffer());
}
app.post('/api/voice/prepare', voiceLimit, (req, res) => {
  const text = String(req.body?.text || '').trim().slice(0, 3000);
  if (!text) return res.status(400).json({ error: 'Texte manquant.' });
  const engine = voiceEngine(text, req.body?.language);
  if (!engine) return res.status(503).json({ error: 'La lecture à voix haute n’est pas encore activée.' });
  const { modele, voix } = reglagesVoix();
  const jobId = crypto.createHash('sha256').update(`${engine}|${modele}|${voix}|${text}`).digest('hex').slice(0, 32);
  const cutoff = Date.now() - 20 * 60 * 1000;
  for (const [key, job] of voiceJobs) if (job.created < cutoff) voiceJobs.delete(key);
  while (voiceJobs.size >= 60) voiceJobs.delete(voiceJobs.keys().next().value);
  if (!voiceJobs.has(jobId)) voiceJobs.set(jobId, { text, engine, created: Date.now(), audio: null });
  res.json({ url: `/api/voice/stream/${jobId}`, engine });
});
// Une seule lecture par texte, partagée entre les demandes : Safari ouvre plusieurs connexions pour un même son.
function demarrerLecture(job) {
  const controller = new AbortController();
  const lecture = { chunks: [], auditeurs: new Set(), arret: null, controller };
  job.lecture = lecture;
  const ajouter = (chunk) => { lecture.chunks.push(chunk); for (const res of lecture.auditeurs) res.write(chunk); };
  (async () => {
    try {
      if (job.engine === 'djelia') ajouter(await djeliaSpeech(job.text));
      else {
        try { for await (const chunk of lectureOpenAI(job.text, { url: OPENAI_BASE_URL, cle: process.env.OPENAI_API_KEY, signal: controller.signal })) ajouter(chunk); }
        catch (error) {
          if (controller.signal.aborted || lecture.chunks.length || !process.env.DJELIA_API_KEY) throw error;
          ajouter(await djeliaSpeech(job.text));
        }
      }
      job.audio = Buffer.concat(lecture.chunks);
      for (const res of lecture.auditeurs) res.end();
    } catch (error) {
      if (!controller.signal.aborted) console.error('Voice stream:', error.message);
      controller.abort();
      for (const res of lecture.auditeurs) {
        if (res.headersSent) res.end();
        else res.status(502).set('cache-control', 'no-store').type('json').send({ error: error.message });
      }
    } finally { clearTimeout(lecture.arret); if (job.lecture === lecture) job.lecture = null; }
  })();
  return lecture;
}
app.get('/api/voice/stream/:id', (req, res) => {
  const job = voiceJobs.get(req.params.id);
  if (!job) return res.status(404).json({ error: 'Audio expiré. Appuyez à nouveau sur Écouter.' });
  res.set({ 'content-type': 'audio/mpeg', 'cache-control': 'private, max-age=600', 'x-accel-buffering': 'no' });
  if (job.audio) return res.end(job.audio);
  const lecture = job.lecture || demarrerLecture(job);
  clearTimeout(lecture.arret);
  for (const chunk of lecture.chunks) res.write(chunk);
  lecture.auditeurs.add(res);
  res.on('close', () => {
    lecture.auditeurs.delete(res);
    if (!lecture.auditeurs.size && !job.audio) lecture.arret = setTimeout(() => { if (job.lecture === lecture) job.lecture = null; lecture.controller.abort(); }, 3000);
  });
});

setupWhatsApp(app, { db, day, now });
const developpeurs = setupDeveloppeurs(app, { db, getUser, now, id, isOwner });
const livre = setupLivre(app, { db, getUser, now, isOwner: estProprietaire(getUser) });
setupPayments(app, { db, getUser, now, id, surAccesDeveloppeur: developpeurs.annoncerAcces, surAchatLivre: livre.annoncerAchat, livreEnVente: livre.enVente });
setupCommandes(app, { db, getUser, now, id, manualInfo, sites });
setupProspects(app, { db, getUser, now, id, sites, isOwner });
const drive = setupDrive(app, { db, getUser, now, secret: SESSION_SECRET });
const gmail = setupGmail(app, { db, getUser, now });
const reseaux = setupReseaux(app, { getUser });
const proprietaireBureau = () => String(process.env.BUREAU_PROPRIETAIRE || process.env.GMAIL_PROPRIETAIRE || process.env.DRIVE_PROPRIETAIRE || process.env.META_PROPRIETAIRE || '').trim().toLowerCase();
const estProprietaireBureau = (user) => Boolean(user && proprietaireBureau() && String(user.email || '').toLowerCase() === proprietaireBureau());
const tiktok = setupTiktok(app, { db, getUser, now });
const bureau = setupBureau({ db, gmail, reseaux, drive, tiktok, estProprietaire: estProprietaireBureau });
setupScene(app, { db, getUser, isPro, bureau, now, id, secretVoix: secretVoixAgent });
const stats = setupStats(app, { db, getUser });
const espace = setupEspace(app, { getUser, bureau, tiktok, reseaux, gmail, drive, developpeurs });
setupTableau(app, { db, getUser, bureau, espace, developpeurs, stats });

setupApiPublique(app, { db, getUser, now, id, isPro, countFor, addCount, limites: { free: FREE_DAILY_QUESTIONS, pro: PRO_DAILY_QUESTIONS }, catalogueModeles, reglagesModele, sourcesPour, parseMessages, ollama: Boolean(OLLAMA_MODEL) });
app.get(['/app', '/app/'], (req, res) => res.sendFile(path.join(PUBLIC_DIR, 'index.html')));
app.get(['/api', '/api/', '/docs/api'], (req, res) => res.sendFile(path.join(PUBLIC_DIR, 'api.html')));
app.get('/api/health', (req, res) => res.json({ status: 'ok', app: 'mande-ia.v3', googleClientId: googleClientId() || null, sites: Boolean(process.env.ANTHROPIC_API_KEY), sitesDomain: String(process.env.SITES_DOMAIN || 'mintaservices.com'), whatsapp: Boolean((process.env.WHATSAPP_ACCESS_TOKEN || process.env.WHATSAPP_ROOT_TOKEN) && process.env.WHATSAPP_PHONE_NUMBER_ID), multiAgent: true, chatManager: true, ollama: Boolean(OLLAMA_MODEL), stream: true, claude: Boolean(process.env.ANTHROPIC_API_KEY), djelia: Boolean(process.env.DJELIA_API_KEY), files: Boolean(process.env.GEMINI_API_KEY || process.env.ANTHROPIC_API_KEY), live: Boolean(process.env.OPENAI_API_KEY), voice: Boolean(process.env.OPENAI_API_KEY || process.env.DJELIA_API_KEY) }));
app.get('/sitemap.xml', (req, res) => { res.type('application/xml'); res.sendFile(path.join(PUBLIC_DIR, 'sitemap.xml')); });
app.get('/robots.txt', (req, res) => { res.type('text/plain'); res.sendFile(path.join(PUBLIC_DIR, 'robots.txt')); });
app.use(express.static(PUBLIC_DIR, { extensions: ['html'] }));
app.get(/.*/, (req, res) => res.sendFile(path.join(PUBLIC_DIR, 'index.html')));
app.use((error, req, res, next) => { if (error instanceof multer.MulterError) return res.status(413).json({ error: error.code === 'LIMIT_FILE_SIZE' ? 'Ce fichier dépasse 10 Mo. Choisissez un fichier plus léger.' : 'Fichier refusé.' }); console.error(error); if (res.headersSent) return res.end(); res.status(500).json({ error: 'Erreur interne.' }); });
process.on('unhandledRejection', (error) => console.error('Erreur non gérée :', error?.stack || error));
const HOST = process.env.HOST || '127.0.0.1';
app.listen(PORT, HOST, (error) => {
  if (!error) return console.log(`Mande-IA écoute sur ${HOST}:${PORT} (Node ${process.version})`);
  console.error(error.code === 'EADDRINUSE' ? `Le port ${PORT} est déjà utilisé : Mande-IA tourne déjà ailleurs (aaPanel ou PM2). Gardez un seul gestionnaire et arrêtez l’autre.` : `Serveur : ${error.message}`);
  process.exit(1);
});