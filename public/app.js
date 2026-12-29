const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
const WHATSAPP = '22377295259';
const MAX_RECORDING_MS = 10000;
const MAX_FILE_BYTES = 10 * 1024 * 1024;
const LANGS = ['auto', 'bm', 'fr', 'en'];

const store = {
  get(key, fallback) { try { return localStorage.getItem(key) ?? fallback; } catch { return fallback; } },
  set(key, value) { try { localStorage.setItem(key, value); } catch {} }
};

const state = {
  user: null, usage: null, conversationId: null, messages: [], conversations: [],
  djelia: false, voiceEnabled: false, canStream: false, filesEnabled: false, liveEnabled: false,
  installEvent: null, busy: false, streamController: null, attachment: null, drive: { proprietaire: false, connecte: false, dossier: '' }, gmail: { proprietaire: false, connecte: false },
  recorder: null, chunks: [], recordingStartedAt: 0, recordingTimer: null, transcribing: false,
  speechCache: new Map(), activeAudio: null, activeSpeechButton: null, speechLoading: false,
  audioCtx: null, meterFrame: 0, call: null, camera: null,
  composeMode: 'chat', modele: store.get('mande-modele', 'mande-ia-v3'), modeles: null, modelesPro: null, sites: [], siteLimit: 1, siteTarget: null, sitesDomain: 'mintaservices.com', sitesEnabled: false, googleClientId: null, catalogue: null, orders: [], search: ''
};

const savedLanguage = store.get('mande-language', 'auto');
const preferences = {
  theme: store.get('mande-theme', 'dark') === 'light' ? 'light' : 'dark',
  language: LANGS.includes(savedLanguage) ? savedLanguage : 'auto',
  voice: store.get('mande-voice', 'false') === 'true'
};

function apiError(data, status) {
  const error = new Error(data?.error || 'Le serveur ne répond pas correctement. Réessayez dans un instant.');
  error.payload = data || {}; error.status = status; error.detail = data?.detail || '';
  return error;
}
async function api(url, options = {}) {
  const response = await fetch(url, { credentials: 'same-origin', ...options });
  let data = {};
  try { data = await response.json(); } catch {}
  if (!response.ok) throw apiError(data, response.status);
  return data;
}
const postJSON = (url, body) => api(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });

let statusTimer = 0;
function setStatus(message, { timeout = 0 } = {}) {
  clearTimeout(statusTimer);
  $('#status').textContent = message || '';
  if (timeout) statusTimer = setTimeout(() => { $('#status').textContent = ''; }, timeout);
}
function setMode(mode) {
  document.body.dataset.mode = mode;
  if (mode !== 'listening' && mode !== 'speaking') resetLevels();
}

function escapeHTML(value) {
  return value.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
function inlineMarkdown(value) {
  return escapeHTML(value)
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/__([^_]+)__/g, '<strong>$1</strong>')
    .replace(/(^|[\s(])\*([^*\s][^*]*?)\*(?=[\s).,;:!?]|$)/g, '$1<em>$2</em>')
    .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>');
}
function renderMarkdown(source) {
  const lines = String(source).replace(/\r\n/g, '\n').split('\n');
  const html = [];
  let paragraph = [];
  let list = null;
  let code = null;
  const flushParagraph = () => { if (paragraph.length) { html.push(`<p>${paragraph.map(inlineMarkdown).join('<br>')}</p>`); paragraph = []; } };
  const flushList = () => { if (list) { html.push(`<${list.type}>${list.items.map((item) => `<li>${inlineMarkdown(item)}</li>`).join('')}</${list.type}>`); list = null; } };
  for (const line of lines) {
    if (code !== null) {
      if (/^\s*```/.test(line)) { html.push(`<pre><code>${escapeHTML(code.join('\n'))}</code></pre>`); code = null; }
      else code.push(line);
      continue;
    }
    if (/^\s*```/.test(line)) { flushParagraph(); flushList(); code = []; continue; }
    const heading = line.match(/^\s*#{1,6}\s+(.*)$/);
    const bullet = line.match(/^\s*[-*•]\s+(.*)$/);
    const numbered = line.match(/^\s*\d+[.)]\s+(.*)$/);
    if (!line.trim()) { flushParagraph(); flushList(); continue; }
    if (heading) { flushParagraph(); flushList(); html.push(`<p class="md-h">${inlineMarkdown(heading[1])}</p>`); continue; }
    if (bullet || numbered) {
      flushParagraph();
      const type = bullet ? 'ul' : 'ol';
      if (list && list.type !== type) flushList();
      if (!list) list = { type, items: [] };
      list.items.push((bullet || numbered)[1]);
      continue;
    }
    flushList();
    paragraph.push(line.trim());
  }
  if (code !== null) html.push(`<pre><code>${escapeHTML(code.join('\n'))}</code></pre>`);
  flushParagraph(); flushList();
  return html.join('');
}
function plainText(source) {
  return String(source)
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/^📎 .*$/gm, '')
    .replace(/[*_`#>]+/g, '')
    .replace(/^\s*[-•]\s+/gm, '')
    .replace(/\n{2,}/g, '\n')
    .trim();
}

function icon(name) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  const use = document.createElementNS('http://www.w3.org/2000/svg', 'use');
  use.setAttribute('href', `#i-${name}`);
  svg.append(use);
  svg.setAttribute('aria-hidden', 'true');
  return svg;
}
function actionButton(iconName, label, handler) {
  const button = document.createElement('button');
  button.type = 'button'; button.className = 'msg-action';
  button.setAttribute('aria-label', label); button.title = label;
  button.append(icon(iconName), Object.assign(document.createElement('span'), { textContent: label }));
  button.onclick = () => handler(button);
  return button;
}
function setButtonLabel(button, iconName, label) {
  if (!button) return;
  button.replaceChildren(icon(iconName), Object.assign(document.createElement('span'), { textContent: label }));
  button.setAttribute('aria-label', label); button.title = label;
}

const chatView = () => $('#view-home');
function nearBottom() { const view = chatView(); return view.scrollHeight - view.scrollTop - view.clientHeight < 140; }
function scrollToEnd(smooth = true) { const view = chatView(); view.scrollTo({ top: view.scrollHeight, behavior: smooth ? 'smooth' : 'auto' }); }

function splitAttachment(content) {
  const match = String(content).match(/^📎 (.+)(?:\n([\s\S]*))?$/);
  return match ? { name: match[1], text: match[2] || '' } : null;
}
function addMessage(role, content, { pending = false, error = false, preview = null } = {}) {
  document.body.classList.add('has-chat');
  $('#new-chat').hidden = false;
  const item = document.createElement('article');
  item.className = `msg ${role}${pending ? ' pending' : ''}${error ? ' error' : ''}`;
  if (role === 'user') {
    const bubble = document.createElement('div'); bubble.className = 'bubble';
    const file = splitAttachment(content);
    if (file) {
      const pill = document.createElement('div'); pill.className = 'file-pill';
      if (preview) pill.append(Object.assign(document.createElement('img'), { src: preview, alt: file.name }));
      else pill.append(icon('file'), Object.assign(document.createElement('span'), { textContent: file.name }));
      bubble.append(pill);
      if (file.text) bubble.append(document.createTextNode(file.text));
    } else bubble.textContent = content;
    item.append(bubble);
  } else {
    const avatar = Object.assign(document.createElement('img'), { className: 'avatar', src: '/icons/mande-ia.svg', alt: '' });
    const body = document.createElement('div'); body.className = 'msg-body';
    const md = document.createElement('div'); md.className = 'md';
    if (pending) md.innerHTML = '<span class="mini-bars" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i><i></i><i></i></span><span>Mande-IA réfléchit…</span>';
    else if (error) md.textContent = content;
    else md.innerHTML = renderMarkdown(content);
    body.append(md);
    item.append(avatar, body);
    if (!pending && !error) addActions(item, content);
  }
  $('#messages').append(item);
  requestAnimationFrame(() => scrollToEnd());
  return item;
}
function addActions(item, content) {
  const body = $('.msg-body', item);
  if (!body || $('.msg-actions', body)) return;
  const actions = document.createElement('div'); actions.className = 'msg-actions';
  const buttons = [actionButton('copy', 'Copier', (button) => copyText(content, button)), actionButton('share', 'Partager', (button) => shareText(content, button))];
  if (state.voiceEnabled) buttons.unshift(actionButton('speaker', 'Écouter', (button) => say(content, button)));
  if (state.drive.connecte) buttons.push(actionButton('cloud', 'Drive', (button) => saveToDrive(content, button)));
  buttons.push(actionButton('flag', 'Signaler', (button) => reportReply(content, button)));
  actions.append(...buttons);
  body.append(actions);
}
function renderAssistant(item, text, streaming) {
  const stick = nearBottom();
  item.classList.remove('pending');
  const md = $('.md', item);
  md.innerHTML = renderMarkdown(text) || '<p></p>';
  md.classList.toggle('is-streaming', streaming);
  if (stick) scrollToEnd(false);
}
function renderMessages() {
  $('#messages').replaceChildren();
  const hasChat = state.messages.length > 0;
  document.body.classList.toggle('has-chat', hasChat);
  $('#new-chat').hidden = !hasChat;
  state.messages.forEach((message) => addMessage(message.role, message.content));
  if (!hasChat) chatView().scrollTop = 0;
}

function createTypewriter(onUpdate) {
  let shown = '';
  let queue = '';
  let finished = false;
  let resolveDone;
  const done = new Promise((resolve) => { resolveDone = resolve; });
  const tick = () => {
    if (queue) {
      const step = Math.max(2, Math.ceil(queue.length / 12));
      shown += queue.slice(0, step);
      queue = queue.slice(step);
      onUpdate(shown, true);
    }
    if (queue || !finished) requestAnimationFrame(tick);
    else { onUpdate(shown, false); resolveDone(shown); }
  };
  requestAnimationFrame(tick);
  return {
    push(text) { queue += text; },
    finish() { finished = true; },
    flush() { shown += queue; queue = ''; finished = true; },
    get text() { return shown + queue; },
    done
  };
}
async function readEvents(response, onEvent) {
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true }).replace(/\r\n/g, '\n');
    let index;
    while ((index = buffer.indexOf('\n\n')) !== -1) {
      const block = buffer.slice(0, index);
      buffer = buffer.slice(index + 2);
      const data = block.split('\n').filter((line) => line.startsWith('data:')).map((line) => line.slice(5).trimStart()).join('\n');
      if (!data) continue;
      try { onEvent(JSON.parse(data)); } catch {}
    }
  }
}

async function copyText(content, button) {
  try {
    if (navigator.clipboard?.writeText) await navigator.clipboard.writeText(content);
    else {
      const helper = Object.assign(document.createElement('textarea'), { value: content });
      helper.style.position = 'fixed'; helper.style.opacity = '0';
      document.body.append(helper); helper.select(); document.execCommand('copy'); helper.remove();
    }
    if (button) { setButtonLabel(button, 'check', 'Copié'); setTimeout(() => setButtonLabel(button, 'copy', 'Copier'), 1500); }
  } catch { setStatus('La copie a échoué. Sélectionnez le texte pour le copier.', { timeout: 4000 }); }
}
async function reportReply(content, button) {
  if (button.classList.contains('is-done')) return;
  const raison = prompt('Qu’est-ce qui ne va pas dans cette réponse ? (facultatif)');
  if (raison === null) return;
  try {
    await postJSON('/api/signalement', { reponse: content.slice(0, 4000), raison: raison.slice(0, 500), conversationId: state.conversationId || '' });
    button.classList.add('is-done'); setButtonLabel(button, 'check', 'Signalé');
    setStatus('Merci : la réponse a été signalée à l’équipe Mande-IA.', { timeout: 4000 });
  } catch (error) { setStatus(error.message, { timeout: 5000 }); }
}
async function shareText(content, button) {
  if (navigator.share) {
    try { await navigator.share({ title: 'Mande-IA', text: content }); return; } catch (error) { if (error.name === 'AbortError') return; }
  }
  await copyText(content, button);
}

function proSummary() {
  const until = state.user?.proUntil ? new Date(state.user.proUntil) : null;
  if (!until || Number.isNaN(until.getTime())) return 'Plan Pro : questions illimitées.';
  const date = until.toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' });
  const minutes = Number(state.user.callMinutes) || 0;
  return `Plan Pro jusqu’au ${date} · ${minutes} min d’appel restante${minutes > 1 ? 's' : ''}.`;
}
function renderUsage() {
  const usage = state.usage;
  const remaining = Number(usage?.remaining);
  const isPro = state.user?.plan === 'pro';
  const limitReached = !isPro && Boolean(usage?.limit) && Number.isFinite(remaining) && remaining <= 0;
  $('#composer').hidden = limitReached;
  $('#attachment').hidden = limitReached || !state.attachment;
  $('#upgrade-gate').hidden = !limitReached;
  const line = $('#usage');
  line.replaceChildren();
  if (isPro) line.textContent = proSummary();
  else if (usage?.limit && !limitReached) {
    line.append(`${remaining} question${remaining === 1 ? '' : 's'} gratuite${remaining === 1 ? '' : 's'} restante${remaining === 1 ? '' : 's'} aujourd'hui. `);
    const upgrade = Object.assign(document.createElement('button'), { type: 'button', textContent: 'Passer à Pro' });
    upgrade.onclick = openUpgrade;
    line.append(upgrade);
  }
  renderAccount();
  $('#settings-account').textContent = state.user ? state.user.email : 'Invité';
  $('#settings-plan').textContent = isPro ? proSummary() : 'Plan gratuit : 5 questions par jour';
  $('#settings-auth').textContent = state.user ? 'Gérer' : 'Se connecter';
  $('#settings-upgrade').hidden = isPro;
  $('#settings-scene').hidden = !isPro;
  $('#delete-conversation').disabled = !state.user || !state.conversationId;
}

function applyPreferences() {
  document.documentElement.dataset.theme = preferences.theme;
  document.querySelector('meta[name="theme-color"]').setAttribute('content', preferences.theme === 'dark' ? '#1b1a18' : '#f7f4ed');
  $('#theme-toggle').checked = preferences.theme === 'dark';
  $('#language-select').value = preferences.language;
  $('#voice-toggle').checked = preferences.voice;
  $('#voice-toggle').disabled = !state.voiceEnabled;
  $('#voice-description').textContent = state.voiceEnabled ? 'Bambara avec Djelia, français et anglais avec une voix naturelle' : 'La voix sera bientôt disponible';
  $('#am-voice').setAttribute('aria-checked', String(preferences.voice && state.voiceEnabled));
  $('#am-voice').hidden = !state.voiceEnabled;
  $('#am-theme-value').textContent = preferences.theme === 'dark' ? 'Sombre' : 'Clair';
  $('#am-lang-value').textContent = LANG_NAMES[preferences.language] || 'Automatique';
}
function applyCapabilities() {
  $('#attach-button').hidden = !state.filesEnabled;
  $('#camera-button').hidden = !state.filesEnabled;
  $('#dictate-button').hidden = !state.djelia;
  updateRoundAction();
}

function showView(name) {
  document.body.dataset.view = name;
  $$('.view').forEach((view) => { view.hidden = view.dataset.viewName !== name; });
  $$('.tab').forEach((tab) => { if (tab.dataset.target === name) tab.setAttribute('aria-current', 'page'); else tab.removeAttribute('aria-current'); });
  if (name === 'conversations') loadConversations().catch(() => {});
  if (name === 'sites') loadSites().catch((error) => setStatus(error.message, { timeout: 5000 }));
  if (name === 'commandes') loadCommandes().catch((error) => setStatus(error.message, { timeout: 5000 }));
  if (name === 'settings') { renderUsage(); refreshSettingsGroups(); }
  if (name === 'affiliation') loadAffiliation().catch((error) => setStatus(error.message, { timeout: 5000 }));
}

const REF_KEY = 'mande-ref';
function savedRef() {
  const [code, quand] = String(store.get(REF_KEY, '')).split('.');
  return code && Date.now() - Number(quand) < 30 * 86400000 ? code : undefined;
}
const formatFcfa = (n) => `${Number(n || 0).toLocaleString('fr-FR')} FCFA`;
async function loadAffiliation() {
  const data = await api('/api/parrainage');
  state.affiliation = data;
  $$('[data-aff]').forEach((el) => { el.textContent = data.regle[el.dataset.aff]; });
  $('#aff-stats').hidden = !data.connecte;
  $('#aff-payout').hidden = !data.connecte;
  $('#aff-link').hidden = true;
  if (!data.connecte) { $('#aff-history-title').hidden = true; $('#aff-history').replaceChildren(); return; }
  $('#aff-filleuls').textContent = data.filleuls;
  $('#aff-due').textContent = formatFcfa(data.gains.aRecevoir);
  $('#aff-recus').textContent = formatFcfa(data.gains.recus);
  $('#aff-numero').value = data.numero || '';
  $('#aff-history-title').hidden = !data.commissions.length;
  $('#aff-history').hidden = !data.commissions.length;
  $('#aff-history').replaceChildren(...data.commissions.map((c) => {
    const row = Object.assign(document.createElement('div'), { className: 'row is-static' });
    const text = Object.assign(document.createElement('span'), { className: 'row-text', textContent: c.source === 'pro' ? 'Mande-IA Pro' : 'Commande Minta Services' });
    text.append(Object.assign(document.createElement('small'), { textContent: `${formatDay(c.date.slice(0, 10))} · achat de ${formatFcfa(c.achat)} · ${c.statut === 'payee' ? 'payée' : 'à recevoir'}` }));
    row.append(text, Object.assign(document.createElement('span'), { className: 'aff-amount', textContent: `+${formatFcfa(c.montant)}` }));
    return row;
  }));
}
function showAffiliateLink() {
  const data = state.affiliation;
  if (!data?.connecte) { openAuth(); return; }
  $('#aff-url').value = data.lien;
  const message = `Je vous recommande Mande-IA, l’assistant IA du Mali : il répond en bambara, en français et en anglais, et crée votre site gratuitement. ${data.lien}`;
  $('#aff-whatsapp').href = `https://wa.me/?text=${encodeURIComponent(message)}`;
  $('#aff-share').onclick = () => shareText(message, null);
  $('#aff-link').hidden = false;
  $('#aff-url').select();
}

async function checkHealth() {
  const data = await api('/api/health');
  state.djelia = Boolean(data.djelia);
  state.voiceEnabled = data.voice === undefined ? state.djelia : Boolean(data.voice);
  state.canStream = data.stream === true;
  state.filesEnabled = state.canStream && data.files !== false;
  state.liveEnabled = data.live === true;
  state.googleClientId = data.googleClientId || null;
  state.sitesEnabled = data.sites === true;
  if (data.sitesDomain) state.sitesDomain = data.sitesDomain;
  $('#sites-domain-example').textContent = `votre-nom.${state.sitesDomain}`;
  $('#site-suffix').textContent = `.${state.sitesDomain}`;
  applyPreferences();
  applyCapabilities();
}
async function checkAuth() {
  const data = await postJSON('/api/auth', { action: 'check' });
  state.user = data.user; state.usage = data.usage;
  renderUsage();
  loadDrive().catch(() => {});
  loadGmail().catch(() => {});
  if (state.user) await loadConversations();
}
async function loadDrive() {
  const before = state.drive.connecte;
  state.drive = state.user ? await api('/api/drive/etat') : { proprietaire: false, connecte: false, dossier: '' };
  const row = $('#settings-drive');
  row.hidden = !state.drive.proprietaire;
  $('#settings-drive-text').textContent = state.drive.connecte ? `Relié : les textes vont dans le dossier « ${state.drive.dossier} ». Touchez pour délier.` : 'Reliez votre Drive pour y enregistrer les réponses de Mande-IA et de ses agents';
  if (before !== state.drive.connecte && !state.busy) renderMessages();
}
async function toggleDrive() {
  if (!state.drive.connecte) { location.href = '/api/drive/connecter'; return; }
  if (!confirm('Délier Google Drive de Mande-IA ? Les documents déjà enregistrés restent dans votre Drive.')) return;
  try { await postJSON('/api/drive/deconnecter', {}); await loadDrive(); setStatus('Google Drive est délié.', { timeout: 5000 }); }
  catch (error) { setStatus(error.message, { timeout: 6000 }); }
}
async function loadGmail() {
  state.gmail = state.user ? await api('/api/gmail/etat') : { proprietaire: false, connecte: false };
  $('#settings-gmail').hidden = !state.gmail.proprietaire;
  $('#settings-gmail-text').textContent = state.gmail.connecte ? 'Relié en lecture seule : en mode scène, demandez « mes nouveaux e-mails ». Touchez pour délier.' : 'Reliez Gmail pour que Mande-IA lise vos e-mails en mode scène (lecture seule)';
}
async function toggleGmail() {
  if (!state.gmail.connecte) { location.href = '/api/gmail/connecter'; return; }
  if (!confirm('Délier Gmail de Mande-IA ?')) return;
  try { await postJSON('/api/gmail/deconnecter', {}); await loadGmail(); setStatus('Gmail est délié.', { timeout: 5000 }); }
  catch (error) { setStatus(error.message, { timeout: 6000 }); }
}
async function saveToDrive(content, button) {
  const first = content.split('\n').map((line) => line.replace(/[#*_>`]/g, '').trim()).find(Boolean) || 'Réponse';
  const titre = `Mande-IA · ${first.length > 60 ? `${first.slice(0, 57)}…` : first}`;
  button.disabled = true;
  setButtonLabel(button, 'cloud', 'Envoi…');
  try {
    const data = await postJSON('/api/drive/enregistrer', { titre, contenu: content });
    setButtonLabel(button, 'check', 'Enregistré');
    setStatus(`Enregistré dans Google Drive : « ${data.titre} ».`, { timeout: 6000 });
  } catch (error) {
    button.disabled = false;
    setButtonLabel(button, 'cloud', 'Drive');
    setStatus(error.message, { timeout: 7000 });
    if (error.status === 409) loadDrive().catch(() => {});
  }
}
function handleDriveReturn() {
  const gmail = new URLSearchParams(location.search).get('gmail');
  if (gmail) {
    history.replaceState(null, '', location.pathname);
    const textes = { ok: 'Gmail est relié en lecture seule. Ouvrez le mode scène et demandez vos nouveaux e-mails.', annule: 'Liaison avec Gmail annulée.', refuse: 'Connectez-vous d’abord avec le compte propriétaire.', erreur: 'La liaison avec Gmail a échoué. Réessayez depuis Paramètres.' };
    setStatus(textes[gmail] || '', { timeout: 8000 });
    return;
  }
  const result = new URLSearchParams(location.search).get('drive');
  if (!result) return;
  history.replaceState(null, '', location.pathname);
  const messages = { ok: 'Google Drive est relié. Le bouton « Drive » apparaît sous les réponses.', annule: 'Liaison avec Google Drive annulée.', refuse: 'Connectez-vous d’abord avec le compte propriétaire du Drive.', erreur: 'La liaison avec Google Drive a échoué. Réessayez depuis Paramètres.' };
  setStatus(messages[result] || '', { timeout: 8000 });
}

const VUES_AUTH = {
  connexion: { titre: 'Se connecter', intro: 'Content de vous revoir.', bouton: 'Continuer', mdp: 'Mot de passe', auto: 'current-password' },
  inscription: { titre: 'Créer un compte', intro: 'Gratuit. Gardez vos discussions et vos sites sur tous vos appareils.', bouton: 'Créer mon compte', mdp: 'Mot de passe', auto: 'new-password' },
  oubli: { titre: 'Mot de passe oublié', intro: 'Entrez votre e-mail : nous vous envoyons un lien pour choisir un nouveau mot de passe.', bouton: 'Envoyer le lien', mdp: '', auto: 'off' },
  nouveau: { titre: 'Nouveau mot de passe', intro: 'Choisissez votre nouveau mot de passe.', bouton: 'Enregistrer et me connecter', mdp: 'Nouveau mot de passe', auto: 'new-password' }
};
function vueAuth(vue) {
  const v = VUES_AUTH[vue] || VUES_AUTH.connexion;
  const form = $('#auth-form');
  form.dataset.vue = vue;
  $('#auth-title').textContent = v.titre;
  $('#account-state').textContent = v.intro;
  $('#auth-submit').textContent = v.bouton;
  $('#password-label').textContent = v.mdp;
  $('#password').autocomplete = v.auto;
  $('#auth-error').textContent = '';
  $('#auth-ok').textContent = '';
  $('#auth-submit').disabled = false;
  $('#google-zone').hidden = Boolean(state.user) || !state.googleClientId || vue === 'oubli' || vue === 'nouveau';
  if (!$('#google-zone').hidden) renderGoogleButton();
}
function openAuth(vue = 'connexion') {
  if (typeof vue !== 'string') vue = 'connexion';
  $('#email').value = state.user?.email || '';
  $('#password').value = '';
  const signedIn = Boolean(state.user) && vue !== 'nouveau';
  $('#auth-form').hidden = signedIn;
  if (signedIn) {
    $('#auth-title').textContent = 'Mon compte';
    $('#account-state').textContent = `Connecté avec ${state.user.email}.`;
    $('#google-zone').hidden = true;
  } else vueAuth(vue);
  $('#logout').hidden = !signedIn;
  $('#delete-zone').hidden = !signedIn;
  const passwordless = signedIn && state.user.hasPassword === false;
  $('#delete-intro').textContent = passwordless ? 'Votre compte, vos discussions et vos sites seront effacés définitivement. Écrivez SUPPRIMER pour confirmer.' : 'Votre compte, vos discussions et vos sites seront effacés définitivement. Entrez votre mot de passe pour confirmer.';
  $('#delete-password-label').firstChild.textContent = passwordless ? 'Confirmation' : 'Mot de passe';
  $('#delete-password').type = passwordless ? 'text' : 'password';
  $('#delete-password').autocomplete = passwordless ? 'off' : 'current-password';
  $('#delete-form').hidden = true;
  $('#delete-account-open').hidden = false;
  $('#delete-password').value = '';
  $('#delete-error').textContent = '';
  if (!$('#auth-dialog').open) $('#auth-dialog').showModal();
  if (!signedIn) setTimeout(() => (vue === 'inscription' ? $('#auth-name') : vue === 'nouveau' ? $('#password') : $('#email')).focus(), 50);
}
async function apresConnexion(message) {
  $('#auth-dialog').close();
  renderUsage();
  await loadConversations();
  loadSites().catch(() => {});
  setStatus(message, { timeout: 4000 });
}
const SUITE = { agentconnector: '/agentconnector', diagnostic: '/diagnostic', tableau: '/tableau', stats: '/admin/stats' }[new URLSearchParams(location.search).get('suite')];
async function submitAuth() {
  const vue = $('#auth-form').dataset.vue || 'connexion';
  const email = $('#email').value.trim();
  const password = $('#password').value;
  const erreur = (texte) => { $('#auth-error').textContent = texte; };
  erreur(''); $('#auth-ok').textContent = '';
  if (vue === 'inscription' && $('#auth-name').value.trim().length < 2) return erreur('Entrez votre nom complet.');
  if (vue !== 'nouveau' && !email) return erreur('Entrez votre adresse e-mail.');
  if (vue !== 'oubli' && !password) return erreur('Entrez votre mot de passe.');
  if ((vue === 'inscription' || vue === 'nouveau') && password.length < 8) return erreur('Le mot de passe doit avoir au moins 8 caractères.');
  const bouton = $('#auth-submit');
  bouton.disabled = true;
  try {
    if (vue === 'oubli') {
      const data = await postJSON('/api/auth/oubli', { email });
      $('#auth-ok').textContent = data.message;
      return;
    }
    if (vue === 'nouveau') {
      const data = await postJSON('/api/auth/reinitialiser', { token: state.jetonReset, password });
      state.jetonReset = null;
      state.user = data.user; state.usage = data.usage;
      await apresConnexion('Mot de passe changé. Vous êtes connecté.');
      return;
    }
    const corps = vue === 'inscription'
      ? { action: 'register', email, password, name: $('#auth-name').value.trim(), phone: $('#auth-phone').value.trim(), ref: savedRef() }
      : { action: 'login', email, password, ref: savedRef() };
    const data = await postJSON('/api/auth', corps);
    if (SUITE) { location.replace(SUITE); return; }
    state.user = data.user; state.usage = data.usage;
    await apresConnexion(vue === 'inscription' ? 'Compte créé. Vos discussions sont maintenant sauvegardées.' : 'Vous êtes connecté.');
  } catch (error) {
    erreur(error.message);
    const code = error.payload?.code;
    if (code === 'existe' || code === 'inconnu') {
      const cible = code === 'existe' ? 'connexion' : 'inscription';
      const lien = Object.assign(document.createElement('button'), { type: 'button', className: 'lien', textContent: code === 'existe' ? 'Se connecter' : 'Créer un compte' });
      lien.onclick = () => { const mail = $('#email').value; vueAuth(cible); $('#email').value = mail; };
      $('#auth-error').append(' ', lien);
    }
  } finally { bouton.disabled = false; }
}
function handleResetLink() {
  const params = new URLSearchParams(location.search);
  const jeton = params.get('reinitialiser');
  if (!jeton) return false;
  params.delete('reinitialiser');
  history.replaceState(null, '', location.pathname + (params.toString() ? `?${params}` : ''));
  state.jetonReset = jeton;
  openAuth('nouveau');
  return true;
}
async function logout() {
  await postJSON('/api/auth', { action: 'logout' });
  $('#auth-dialog').close();
  state.user = null; state.conversationId = null; state.messages = []; state.conversations = [];
  renderMessages();
  await checkAuth();
  renderConversations();
}

async function deleteAccount() {
  const password = $('#delete-password').value;
  const passwordless = state.user?.hasPassword === false;
  if (!password) { $('#delete-error').textContent = passwordless ? 'Écrivez SUPPRIMER.' : 'Entrez votre mot de passe.'; return; }
  try {
    await postJSON('/api/auth', passwordless ? { action: 'delete', confirm: password } : { action: 'delete', password });
    $('#auth-dialog').close();
    state.user = null; state.conversationId = null; state.messages = []; state.conversations = [];
    renderMessages();
    await checkAuth();
    renderConversations();
    setStatus('Votre compte et vos discussions ont été supprimés.', { timeout: 6000 });
  } catch (error) { $('#delete-error').textContent = error.message; }
}

function relativeDay(iso) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const days = Math.floor((Date.now() - date.getTime()) / 86400000);
  if (days <= 0) return "Aujourd'hui";
  if (days === 1) return 'Hier';
  if (days < 7) return `Il y a ${days} jours`;
  return date.toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' });
}
function renderConversations() {
  renderSideChats();
  const list = $('#conversation-list');
  list.replaceChildren();
  const empty = $('#history-empty');
  if (!state.user) {
    empty.hidden = false;
    $('#history-empty-text').textContent = 'Connectez-vous pour retrouver vos discussions sur tous vos appareils.';
    $('#history-empty-action').textContent = 'Se connecter';
    $('#history-empty-action').onclick = openAuth;
    return;
  }
  if (!state.conversations.length) {
    empty.hidden = false;
    $('#history-empty-text').textContent = "Aucune discussion pour l'instant. Posez votre première question depuis l'accueil.";
    $('#history-empty-action').textContent = 'Commencer';
    $('#history-empty-action').onclick = () => newConversation();
    return;
  }
  empty.hidden = true;
  state.conversations.forEach((conversation) => {
    const button = document.createElement('button');
    button.className = `conversation${conversation.id === state.conversationId ? ' is-active' : ''}`;
    const title = Object.assign(document.createElement('strong'), { textContent: conversation.title });
    const meta = document.createElement('small');
    meta.textContent = [relativeDay(conversation.updated_at), plainText(conversation.preview || '').slice(0, 90)].filter(Boolean).join(' – ');
    button.append(title, meta);
    button.onclick = () => openConversation(conversation.id).catch((error) => setStatus(error.message, { timeout: 5000 }));
    list.append(button);
  });
}
async function loadConversations() {
  if (!state.user) { state.conversations = []; renderConversations(); return; }
  const data = await api('/api/conversations');
  state.conversations = data.conversations.filter((c) => c.title !== 'Nouvelle conversation' && Boolean(c.preview));
  renderConversations();
}
function newConversation() {
  stopSpeech();
  state.streamController?.abort();
  state.messages = []; state.conversationId = null;
  clearAttachment();
  renderMessages(); renderUsage(); renderConversations();
  showView('home');
  $('#prompt').focus();
}
async function openConversation(id) {
  const data = await api(`/api/conversations/${id}`);
  stopSpeech();
  state.conversationId = id;
  state.messages = data.messages.map(({ role, content }) => ({ role, content }));
  showView('home');
  renderMessages(); renderUsage(); renderConversations();
}
async function deleteConversation() {
  if (!state.user || !state.conversationId) return;
  if (!confirm('Effacer définitivement cette discussion ?')) return;
  await api(`/api/conversations/${state.conversationId}`, { method: 'DELETE' });
  state.conversationId = null; state.messages = [];
  renderMessages(); renderUsage();
  await loadConversations();
  setStatus('Discussion effacée.', { timeout: 3000 });
}

function autoresize() {
  const input = $('#prompt');
  input.style.height = 'auto';
  if (input.value) input.style.height = `${Math.min(input.scrollHeight, 132)}px`;
  updateRoundAction();
}
function updateRoundAction() {
  const button = $('#round-action');
  const recording = state.recorder?.state === 'recording';
  const hasInput = $('#prompt').value.trim().length > 0 || Boolean(state.attachment);
  let mode = 'live';
  if (state.streamController) mode = 'stop';
  else if (hasInput || !state.liveEnabled) mode = 'send';
  button.dataset.state = mode;
  $('.composer').classList.toggle('has-text', $('#prompt').value.length > 0);
  const labels = { live: 'Appeler Mande-IA en direct', send: 'Envoyer le message', stop: 'Arrêter la réponse' };
  button.setAttribute('aria-label', labels[mode]); button.title = labels[mode];
  button.disabled = recording || state.transcribing || (mode === 'send' && (!hasInput || state.busy));
  const dictate = $('#dictate-button');
  dictate.classList.toggle('is-recording', recording);
  dictate.replaceChildren(icon(recording ? 'stop' : 'mic'));
  dictate.setAttribute('aria-label', recording ? 'Arrêter et transcrire' : 'Dicter votre message');
  dictate.title = dictate.getAttribute('aria-label');
  dictate.disabled = state.transcribing || state.busy;
  $('#attach-button').disabled = recording || state.busy;
  $('#camera-button').disabled = recording || state.busy;
}

function formatBytes(bytes) { return bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} Ko` : `${(bytes / 1024 / 1024).toFixed(1).replace('.', ',')} Mo`; }
async function decodeImage(file) {
  if ('createImageBitmap' in window) { try { return await createImageBitmap(file); } catch {} }
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = URL.createObjectURL(file);
  });
}
async function compressImage(file) {
  const image = await decodeImage(file);
  const width = image.width || image.naturalWidth;
  const height = image.height || image.naturalHeight;
  const scale = Math.min(1, 1600 / Math.max(width, height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(width * scale);
  canvas.height = Math.round(height * scale);
  canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
  image.close?.();
  return new Promise((resolve, reject) => canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('compress'))), 'image/jpeg', 0.85));
}
async function pickFile(file) {
  if (!file) return;
  const isPdf = file.type === 'application/pdf';
  const isImage = file.type.startsWith('image/') || /\.(heic|heif)$/i.test(file.name);
  if (!isPdf && !isImage) { setStatus('Envoyez une photo ou un fichier PDF.', { timeout: 5000 }); return; }
  let blob = file;
  let name = file.name || (isPdf ? 'document.pdf' : 'photo.jpg');
  if (isImage) {
    setStatus('Préparation de la photo…');
    try { blob = await compressImage(file); name = `${name.replace(/\.[^.]+$/, '') || 'photo'}.jpg`; }
    catch {
      if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) { setStatus('Ce format de photo n’est pas accepté. Choisissez une photo JPG ou PNG.', { timeout: 6000 }); return; }
    }
    setStatus('');
  }
  if (blob.size > MAX_FILE_BYTES) { setStatus('Ce fichier dépasse 10 Mo. Choisissez un fichier plus léger.', { timeout: 6000 }); return; }
  clearAttachment();
  state.attachment = { blob, name, kind: isPdf ? 'pdf' : 'image', previewUrl: isPdf ? null : URL.createObjectURL(blob), size: blob.size };
  renderAttachment();
  $('#prompt').focus();
}
async function openCamera() {
  if (!navigator.mediaDevices?.getUserMedia) { $('#camera-input').click(); return; }
  let stream;
  try { stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 960 } } }); }
  catch (error) {
    if (error.name === 'NotAllowedError') setStatus('Autorisez la caméra dans votre navigateur, ou choisissez une photo avec le bouton +.', { timeout: 6000 });
    else $('#camera-input').click();
    return;
  }
  state.camera = stream;
  const video = $('#camera-video');
  video.srcObject = stream;
  $('#camera-shoot').disabled = false;
  $('#camera').hidden = false;
  video.play().catch(() => {});
}
function closeCamera() {
  state.camera?.getTracks().forEach((track) => track.stop());
  state.camera = null;
  $('#camera-video').srcObject = null;
  $('#camera').hidden = true;
}
async function shootPhoto() {
  const video = $('#camera-video');
  if (!state.camera || !video.videoWidth) return;
  $('#camera-shoot').disabled = true;
  const scale = Math.min(1, 1600 / Math.max(video.videoWidth, video.videoHeight));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(video.videoWidth * scale);
  canvas.height = Math.round(video.videoHeight * scale);
  canvas.getContext('2d').drawImage(video, 0, 0, canvas.width, canvas.height);
  closeCamera();
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.85));
  if (!blob) { setStatus('La photo n’a pas pu être prise. Réessayez.', { timeout: 5000 }); return; }
  pickFile(new File([blob], 'photo.jpg', { type: 'image/jpeg' }));
}
function renderAttachment() {
  const box = $('#attachment');
  const attachment = state.attachment;
  box.hidden = !attachment;
  if (attachment) {
    const thumb = $('#attachment-thumb');
    thumb.replaceChildren();
    thumb.style.backgroundImage = attachment.previewUrl ? `url("${attachment.previewUrl}")` : '';
    if (!attachment.previewUrl) thumb.append(icon('file'));
    $('#attachment-name').textContent = attachment.name;
    $('#attachment-meta').textContent = `${attachment.kind === 'pdf' ? 'PDF' : 'Photo'} · ${formatBytes(attachment.size)}`;
  }
  updateRoundAction();
}
function clearAttachment({ keepPreview = false } = {}) {
  if (state.attachment?.previewUrl && !keepPreview) URL.revokeObjectURL(state.attachment.previewUrl);
  state.attachment = null;
  $('#file-input').value = '';
  $('#camera-input').value = '';
  renderAttachment();
}

async function send(prefill, { allowCall = true } = {}) {
  const fromInput = prefill === undefined;
  const typed = (fromInput ? $('#prompt').value : prefill).trim();
  const attachment = fromInput ? state.attachment : null;
  if ((!typed && !attachment) || state.busy) return;
  if (state.composeMode === 'site' && !attachment) { if (fromInput) { $('#prompt').value = ''; autoresize(); } return buildSite(typed); }
  const callIntent = allowCall && !attachment ? parseCallIntent(typed) : null;
  if (callIntent) {
    if (fromInput) { $('#prompt').value = ''; autoresize(); }
    startPhoneCall(callIntent, typed);
    return;
  }
  showView('home');
  stopSpeech();
  state.busy = true;
  updateRoundAction();
  try {
    if (state.user && !state.conversationId) {
      const data = await api('/api/conversations', { method: 'POST' });
      state.conversationId = data.conversation.id;
    }
  } catch (error) {
    state.busy = false; updateRoundAction();
    setStatus(error.message, { timeout: 5000 });
    return;
  }
  const question = typed || (attachment?.kind === 'pdf' ? 'Résume ce document en quelques points.' : 'Décris cette photo et dis-moi ce qui est important.');
  const content = attachment ? `📎 ${attachment.name}\n${question}` : question;
  if (fromInput) { $('#prompt').value = ''; autoresize(); }
  if (attachment) clearAttachment({ keepPreview: true });
  state.messages.push({ role: 'user', content });
  const userItem = addMessage('user', content, { preview: attachment?.previewUrl });
  const item = addMessage('assistant', '', { pending: true });
  setMode('thinking');
  const controller = new AbortController();
  state.streamController = controller;
  updateRoundAction();
  const writer = createTypewriter((text, streaming) => renderAssistant(item, text, streaming));
  let failure = null;
  try {
    if (state.canStream) {
      const options = { method: 'POST', credentials: 'same-origin', signal: controller.signal };
      if (attachment) {
        const form = new FormData();
        form.append('messages', JSON.stringify(state.messages));
        form.append('language', preferences.language);
        form.append('modele', state.modele);
        if (state.conversationId) form.append('conversationId', state.conversationId);
        form.append('file', attachment.blob, attachment.name);
        options.body = form;
      } else {
        options.headers = { 'content-type': 'application/json' };
        options.body = JSON.stringify({ messages: state.messages, conversationId: state.conversationId, language: preferences.language, modele: state.modele });
      }
      const response = await fetch('/api/ai/stream', options);
      if (!response.ok) { let data = {}; try { data = await response.json(); } catch {} throw apiError(data, response.status); }
      await readEvents(response, (event) => {
        if (event.type === 'delta') { setMode('idle'); writer.push(event.text); }
        else if (event.type === 'start' || event.type === 'done') { state.usage = event.usage; renderUsage(); }
        else if (event.type === 'error') { failure = event; if (event.usage) state.usage = event.usage; }
      });
    } else {
      const data = await postJSON('/api/ai', { messages: state.messages, conversationId: state.conversationId, language: preferences.language });
      state.usage = data.usage;
      setMode('idle');
      writer.push(data.reply);
    }
    writer.finish();
  } catch (error) {
    if (error.name === 'AbortError') writer.flush();
    else { writer.finish(); failure = { error: error.message, status: error.status, usage: error.payload?.usage }; if (failure.usage) state.usage = failure.usage; }
  }
  const reply = (await writer.done).trim();
  state.streamController = null;
  state.busy = false;
  setMode('idle');
  if (reply) {
    state.messages.push({ role: 'assistant', content: reply });
    renderAssistant(item, reply, false);
    addActions(item, reply);
    if (failure) setStatus('La réponse a été coupée. Vous pouvez reposer la question.', { timeout: 6000 });
    else if (preferences.voice && state.voiceEnabled) say(reply);
  } else {
    item.remove();
    if (failure) {
      state.messages.pop();
      userItem.remove();
      if (fromInput && !$('#prompt').value) { $('#prompt').value = typed; autoresize(); }
      const limit = failure.status === 429 && failure.usage;
      if (!limit || state.user?.plan === 'pro') addMessage('assistant', failure.error || 'Mande-IA n’a pas pu répondre. Réessayez.', { error: true });
    } else {
      state.messages.pop();
      userItem.remove();
      if (fromInput && !$('#prompt').value) { $('#prompt').value = typed; autoresize(); }
      postJSON('/api/auth', { action: 'check' }).then((data) => { state.usage = data.usage; renderUsage(); }).catch(() => {});
    }
    if (!state.messages.length && !$('#messages').children.length) renderMessages();
  }
  renderUsage();
  updateRoundAction();
  if (state.user) loadConversations().catch(() => {});
}
function stopReply() { state.streamController?.abort(); }

const CONTACTS_KEY = 'mande-contacts';
const canPickContacts = 'contacts' in navigator && 'ContactsManager' in window;
const CALL_NAME = '(?:(?:ok|he|hey|eh|dis|dis moi|bonjour|salut|hello|hi)\\s+)?((?:mande ?i[ae]|mandeia|mande ?ya|mandia|monde ia)\\s+)?';
const CALL_POLITE = '(?:est ce que tu peux|est ce que tu peut|est ce que vous pouvez|je veux|je voudrais|j aimerais|je souhaite|il faut|peux tu|peut tu|tu peux|tu peut|pourrais tu|pouvez vous|vous pouvez|pourriez vous|veux tu|veuillez|merci de|i want you to|i want to|i would like to|i d like to|i need you to|i need to|can you|could you|would you|will you|please|stp|svp|s il te plait|s il vous plait|n b a fe ka|a b a fe ka)';
const CALL_PREFIX = `${CALL_NAME}((?:${CALL_POLITE}\\s+){0,2})`;
const CALL_STRONG = new RegExp(`^${CALL_PREFIX}(?:ap+el+(?:e|es|er|ez|i)|telephone[rz]? a|(?:lance|lancer|lancez|passe|passer|passez|fais|faire|faites|donne|donner|donnez) (?:l |le |un )?(?:appel|coup de fil)(?: (?:a|au|pour|vers|avec))?|(?:make|place|start) a (?:phone )?call (?:to|with)|we+le)(?:\\s+(?:moi|me))?(?:\\s+(.+))?$`);
const CALL_GIVE = new RegExp(`^${CALL_PREFIX}give (.+?) a (?:phone )?call((?: .+)?)$`);
const CALL_WEAK = new RegExp(`^${CALL_PREFIX}(?:appel(?: a)?|telephone|telephoner|compose|composer|call|phone|ring)\\s+(.+)$`);
const CALL_BM_ASK = '(?:(?:hake ?to|hakto|hakili to)\\s+)?(?:(?:n b a fe ka|a b a fe ka|n be a fe ka|i ka|ika|aw ka|i be se ka|i bi se ka)\\s+)?';
const CALL_BM_TAIL = '(?:\\s+(?:n ye|ne ye|nye|nie|n ie|ka diya|ka di n ye|n ma|n ka telefoni (?:na|la|fe)|ne ka telefoni (?:na|la|fe)|telefoni (?:na|la|fe)|sisan))*';
const CALL_BAMBARA = new RegExp(`^${CALL_NAME}${CALL_BM_ASK}(.+?)\\s+we+le${CALL_BM_TAIL}$`);
const CALL_BAMBARA_TEL = new RegExp(`^${CALL_NAME}${CALL_BM_ASK}telefoni (?:ke|ci) (.+?) (?:ma|fe)${CALL_BM_TAIL}$`);
const CALL_TAIL = /\s+(?:s il te plait|s il vous plait|stp|svp|please|merci|thanks|thank you|maintenant|now|right now|tout de suite|pour moi|for me|au telephone|on the phone|dans mon telephone|sur mon telephone|n ye|ne ye|nye|nie|n ie|ka diya|n ka telefoni (?:na|la|fe)|ne ka telefoni (?:na|la|fe)|telefoni (?:na|la|fe)|sisan)$/;
const NOT_A_NAME = /^(?:t on|t il|t elle|on|ca|cela|ceci|comment|quoi|qui|quel|quelle|pourquoi|en|un|une|des|du|de|what|how|who|it|this|that|me|us|back|later|again|plus tard)(?:\s|$)/;
const PRONOUNS = new Set(['le', 'la', 'les', 'lui', 'moi', 'toi', 'nous', 'vous', 'eux', 'elle', 'il', 'me', 'him', 'her', 'them', 'a']);
const CALL_SPEECH = {
  fr: {
    ready: (name) => `Touchez le bouton vert pour appeler ${name}.`,
    choose: (name) => `J'ai trouvé plusieurs ${name}. Touchez celui que vous voulez appeler.`,
    missing: (name) => `Je ne trouve pas ${name} dans vos contacts Mande-IA. ${canPickContacts ? 'Touchez « Choisir dans mes contacts ».' : 'Entrez son numéro une seule fois.'}`,
    who: 'Qui voulez-vous appeler ? Dites par exemple « Mande-IA, appelle Mamadou ».'
  },
  en: {
    ready: (name) => `Tap the green button to call ${name}.`,
    choose: (name) => `I found several contacts named ${name}. Tap the one you want to call.`,
    missing: (name) => `I can't find ${name} in your Mande-IA contacts. ${canPickContacts ? 'Tap “Choisir dans mes contacts”.' : 'Enter the number once.'}`,
    who: 'Who do you want to call? Say for example “Mande-IA, call Mamadou”.'
  },
  bm: {
    ready: (name) => `Maka bɔton la ka ${name} wɛlɛ yɛn.`,
    missing: (name) => `Nɛmɛ ${name} sɔrɔ ika contact la.`,
    who: 'Ɛ bɛna djoɔni wɛlɛ ?'
  }
};
function speechLanguage(text) {
  if (['fr', 'en', 'bm'].includes(preferences.language)) return preferences.language;
  return /(^|\s)we+le($|\s)/.test(foldText(text)) || /[ɛɔɲŋ]/i.test(text) ? 'bm' : 'fr';
}

function foldText(value) {
  return String(value || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/ŉ/g, 'n').replace(/ɛ/g, 'e').replace(/ɔ/g, 'o').replace(/ɲ/g, 'ny').replace(/ŋ/g, 'ng')
    .replace(/[^a-z0-9+ ]+/g, ' ').replace(/\s+/g, ' ').trim();
}
function nameKey(value) { return foldText(value).replace(/ou/g, 'u').replace(/dj/g, 'j').replace(/([a-z])\1+/g, '$1'); }
function cleanNumber(value) {
  const raw = String(value || '').trim();
  const digits = raw.replace(/\D/g, '').replace(/^00/, '');
  if (digits.length < 6 || digits.length > 15) return '';
  return raw.startsWith('+') || raw.startsWith('00') ? `+${digits}` : digits;
}
function sameNumber(a, b) { return a.replace(/\D/g, '').slice(-8) === b.replace(/\D/g, '').slice(-8); }
function formatNumber(tel) {
  const match = tel.match(/^(\+223)?(\d{8})$/);
  return match ? `${match[1] ? '+223 ' : ''}${match[2].replace(/(\d{2})(?=\d)/g, '$1 ')}` : tel;
}
function mdSafe(text) { return String(text).replace(/[*_`[\]#]/g, ''); }
function titleCase(text) { return text.replace(/(^|\s)\S/g, (c) => c.toUpperCase()); }
function contactLabel(contact) { const number = formatNumber(contact.tel); return contact.name && contact.name !== number ? contact.name : number; }

function parseCallIntent(text, { voice = false } = {}) {
  if (!text || text.length > 80) return null;
  const folded = foldText(text);
  let weak = false;
  let target = '';
  const strong = folded.match(CALL_STRONG) || folded.match(CALL_GIVE);
  if (strong) target = `${strong[3] || ''}${strong[4] || ''}`;
  else {
    const bambara = folded.match(CALL_BAMBARA) || folded.match(CALL_BAMBARA_TEL);
    const loose = bambara ? null : folded.match(CALL_WEAK);
    if (!bambara && !loose) return null;
    target = bambara ? bambara[2] : loose[3];
    weak = Boolean(loose) && !loose[1] && !loose[2];
  }
  target = target.trim();
  while (CALL_TAIL.test(target)) target = target.replace(CALL_TAIL, '').trim();
  if (!target) return { type: 'TRIGGER_PHONE_CALL', name: '', number: '' };
  const withNumber = target.match(/^(.*?)\s*(?:\b(?:au|a|on|at|sur le)\s+)?(\+?\d[\d ]{4,}\d)$/);
  if (withNumber && cleanNumber(withNumber[2])) {
    const name = withNumber[1].trim();
    return { type: 'TRIGGER_PHONE_CALL', name: name && !PRONOUNS.has(name) ? titleCase(name) : '', number: cleanNumber(withNumber[2]) };
  }
  const name = target.replace(/^(?:mon|ma|mes|le|la|les|l|my|the|n)\s+/, '');
  if (!name || /\d/.test(name) || PRONOUNS.has(name) || NOT_A_NAME.test(target) || name.split(' ').length > 4) return null;
  if (weak && !findContacts(name).length && (!voice || name.split(' ').length > 2)) return null;
  return { type: 'TRIGGER_PHONE_CALL', name: titleCase(name), number: '' };
}

function loadContacts() {
  try {
    const list = JSON.parse(store.get(CONTACTS_KEY, '[]'));
    return Array.isArray(list) ? list.filter((c) => c && typeof c.name === 'string' && typeof c.tel === 'string') : [];
  } catch { return []; }
}
function saveContacts(list) { store.set(CONTACTS_KEY, JSON.stringify(list.slice(0, 500))); }
function addContact(name, tel, alias = '') {
  const contacts = loadContacts();
  const label = (name || formatNumber(tel)).trim().slice(0, 60);
  let contact = contacts.find((c) => sameNumber(c.tel, tel));
  if (!contact) { contact = { name: label, tel, aliases: [] }; contacts.unshift(contact); }
  const known = [contact.name, ...(contact.aliases || [])].map(nameKey);
  const spoken = nameKey(alias);
  if (spoken && !known.some((n) => n === spoken || n.split(' ').includes(spoken))) contact.aliases = [...(contact.aliases || []), alias].slice(-5);
  saveContacts(contacts);
  renderContactList();
  return contact;
}
function removeContact(tel) { saveContacts(loadContacts().filter((c) => c.tel !== tel)); renderContactList(); }
function findContacts(name) {
  const wanted = nameKey(name);
  if (!wanted) return [];
  const score = (contact) => {
    const names = [contact.name, ...(contact.aliases || [])].map(nameKey);
    if (names.includes(wanted)) return 3;
    if (names.some((n) => n.startsWith(`${wanted} `) || n.split(' ').includes(wanted))) return 2;
    return wanted.length >= 3 && names.some((n) => n.includes(wanted)) ? 1 : 0;
  };
  const scored = loadContacts().map((contact) => [score(contact), contact]).filter(([points]) => points > 0);
  const best = Math.max(0, ...scored.map(([points]) => points));
  return scored.filter(([points]) => points === best).map(([, contact]) => contact).slice(0, 6);
}
async function pickPhoneContacts(multiple) {
  const picked = await navigator.contacts.select(['name', 'tel'], { multiple });
  return picked.map((c) => ({ name: String(c.name?.[0] || '').trim(), tel: cleanNumber(c.tel?.[0]) })).filter((c) => c.tel);
}

function telLink(contact, label, extraClass = '') {
  const link = Object.assign(document.createElement('a'), { className: `pill-button is-call ${extraClass}`.trim(), href: `tel:${contact.tel}` });
  link.append(icon('phone'), document.createTextNode(label));
  return link;
}
function canDialNow() {
  const touch = matchMedia('(pointer: coarse)').matches;
  return touch && (navigator.userActivation ? navigator.userActivation.isActive : true);
}
async function speakHint(key, name = '', voice = 'fr') {
  if (!state.voiceEnabled) return;
  const language = CALL_SPEECH[voice]?.[key] ? voice : 'fr';
  const line = CALL_SPEECH[language][key];
  const text = typeof line === 'function' ? line(name) : line;
  try {
    stopSpeech();
    const data = await postJSON('/api/voice/prepare', { text, language });
    const player = new Audio(data.url);
    state.activeAudio = player; state.activeSpeechButton = null;
    player.onended = () => { if (state.activeAudio === player) stopSpeech(); };
    await player.play();
  } catch {}
}
function callCardButton(label, handler, ghost = true) {
  const button = Object.assign(document.createElement('button'), { type: 'button', className: `pill-button is-small${ghost ? ' is-ghost' : ''}` });
  button.textContent = label;
  button.onclick = handler;
  return button;
}
function fillCallCard(card, markdown, ...controls) {
  card.classList.remove('pending');
  $('.md', card).innerHTML = renderMarkdown(markdown);
  const actions = $('.call-actions', card) || Object.assign(document.createElement('div'), { className: 'call-actions' });
  actions.replaceChildren(...controls);
  $('.msg-body', card).append(actions);
  requestAnimationFrame(() => scrollToEnd());
}
function pickButton(name, onPicked, ghost = false) {
  return callCardButton('Choisir dans mes contacts', async () => {
    try {
      const [picked] = await pickPhoneContacts(false);
      if (picked) onPicked(addContact(picked.name, picked.tel, name));
    } catch { setStatus('Impossible d’ouvrir vos contacts. Entrez le numéro à la main.', { timeout: 5000 }); }
  }, ghost);
}
function showCallReady(card, contact, { voice = false } = {}) {
  const label = contactLabel(contact);
  const who = label === contact.name ? `**${mdSafe(label)}** au ${formatNumber(contact.tel)}` : `le ${label}`;
  const link = telLink(contact, label === contact.name ? `Appeler ${label}` : `Appeler le ${label}`);
  const dialNow = canDialNow();
  fillCallCard(card, `J'appelle ${who}.\n\n${dialNow ? 'Votre téléphone s\'ouvre' : 'Touchez le bouton vert'} : appuyez ensuite sur le bouton vert de votre téléphone pour lancer l'appel.`, link);
  if (dialNow) link.click();
  else if (voice) speakHint('ready', label, voice);
}
function showCallChoices(card, contacts, { voice = false, name = '' } = {}) {
  fillCallCard(card, 'J\'ai trouvé plusieurs contacts. Lequel voulez-vous appeler ?', ...contacts.map((c) => telLink(c, `${c.name} · ${formatNumber(c.tel)}`)));
  if (voice) speakHint('choose', name, voice);
}
function showCallForm(card, name, text) {
  const form = Object.assign(document.createElement('form'), { className: 'call-form' });
  const nameInput = Object.assign(document.createElement('input'), { type: 'text', value: name, placeholder: 'Nom', autocomplete: 'name', required: true });
  const telInput = Object.assign(document.createElement('input'), { type: 'tel', placeholder: 'Numéro, ex. 77 29 52 59', inputMode: 'tel', autocomplete: 'tel', required: true });
  const error = Object.assign(document.createElement('p'), { className: 'form-error', role: 'alert' });
  const submit = Object.assign(document.createElement('button'), { type: 'submit', className: 'pill-button is-small', textContent: 'Enregistrer et appeler' });
  form.append(nameInput, telInput, error, submit);
  form.onsubmit = (event) => {
    event.preventDefault();
    const tel = cleanNumber(telInput.value);
    if (!tel) { error.textContent = 'Entrez un numéro valide.'; return; }
    showCallReady(card, addContact(nameInput.value.trim() || name, tel, name));
  };
  fillCallCard(card, `Entrez le numéro de **${mdSafe(name)}**. Il restera seulement sur ce téléphone.`, form, callCardButton('Annuler', () => showCallMissing(card, name, text)));
  telInput.focus({ preventScroll: true });
}
function showCallMissing(card, name, text, { voice = false } = {}) {
  const controls = [];
  if (canPickContacts) controls.push(pickButton(name, (contact) => showCallReady(card, contact)));
  controls.push(callCardButton('Entrer le numéro', () => showCallForm(card, name, text), canPickContacts));
  controls.push(callCardButton('Demander à Mande-IA', () => { card.remove(); send(text, { allowCall: false }); }));
  fillCallCard(card, `Je n'ai pas encore **${mdSafe(name)}** dans vos contacts Mande-IA.`, ...controls);
  if (voice) speakHint('missing', name, voice);
}
function showCallWho(card, { voice = false } = {}) {
  const recent = loadContacts().slice(0, 6).map((c) => telLink(c, contactLabel(c)));
  const controls = canPickContacts ? [pickButton('', (contact) => showCallReady(card, contact), recent.length > 0), ...recent] : recent;
  fillCallCard(card, `Qui voulez-vous appeler ? Dites ou écrivez par exemple « Mande-IA, peux-tu appeler Mamadou pour moi ? ».${controls.length ? '' : '\n\nAjoutez d\'abord vos contacts dans Paramètres, puis Mes contacts pour les appels.'}`, ...controls);
  if (voice) speakHint('who', '', voice);
}
function startPhoneCall(intent, text, { voice = false } = {}) {
  showView('home');
  stopSpeech();
  addMessage('user', text);
  const card = addMessage('assistant', '', { pending: true });
  if (intent.number) return showCallReady(card, intent.name ? addContact(intent.name, intent.number) : { name: formatNumber(intent.number), tel: intent.number }, { voice });
  if (!intent.name) return showCallWho(card, { voice });
  const matches = findContacts(intent.name);
  if (matches.length === 1) return showCallReady(card, matches[0], { voice });
  if (matches.length > 1) return showCallChoices(card, matches, { voice, name: intent.name });
  return showCallMissing(card, intent.name, text, { voice });
}

const CALL_TOOL = {
  type: 'function',
  name: 'appeler_contact',
  description: 'Ouvre le téléphone de l’utilisateur pour appeler une personne de ses contacts ou un numéro. À utiliser seulement quand l’utilisateur vient de demander lui-même, dans son dernier message, d’appeler, de téléphoner ou de joindre une personne qu’il a nommée, en français, en anglais ou en bambara (« … wele », « … wele n ye », « telefoni kɛ … ma »). Jamais pour saluer, jamais pour un nom donné en exemple.',
  parameters: { type: 'object', properties: { nom: { type: 'string', description: 'Nom de la personne à appeler, tel que l’utilisateur l’a dit, ou numéro de téléphone.' } }, required: ['nom'] }
};
function showLiveDial(controls) {
  const box = $('#call-dial');
  box.replaceChildren(...controls);
  box.hidden = !controls.length;
}
function liveDialLink(contact) {
  const link = telLink(contact, `Appeler ${contactLabel(contact)}`, 'is-big');
  link.addEventListener('click', () => endCall());
  return link;
}
function answerLiveTool(call, callId, result) {
  if (state.call !== call || call.channel?.readyState !== 'open') return;
  call.channel.send(JSON.stringify({ type: 'conversation.item.create', item: { type: 'function_call_output', call_id: callId, output: JSON.stringify(result) } }));
  call.channel.send(JSON.stringify({ type: 'response.create' }));
}
function handleLiveTool(call, item) {
  call.toolCalls = call.toolCalls || new Set();
  if (item.name !== CALL_TOOL.name || call.toolCalls.has(item.call_id)) return;
  call.toolCalls.add(item.call_id);
  if (!call.userTurns) {
    answerLiveTool(call, item.call_id, { statut: 'ignore', consigne: 'L’utilisateur n’a encore rien demandé : n’appelle personne. Salue-le et demande-lui en une phrase ce qu’on fait aujourd’hui, puis attends sa demande.' });
    return;
  }
  let args = {};
  try { args = JSON.parse(item.arguments || '{}'); } catch {}
  const asked = String(args.nom || args.name || '').trim().slice(0, 60);
  const intent = parseCallIntent(`appelle ${asked}`, { voice: true }) || { name: titleCase(foldText(asked)), number: '' };
  const ready = (contact) => {
    showLiveDial([liveDialLink(contact)]);
    return { statut: 'pret', contact: contactLabel(contact), consigne: `Dis en une phrase courte que l’utilisateur doit toucher le gros bouton vert à l’écran pour appeler ${contactLabel(contact)}. Ne dis pas le numéro. Si l’utilisateur parle bambara, dis exactement : « ${CALL_SPEECH.bm.ready(contactLabel(contact))} »` };
  };
  let result;
  if (intent.number) result = ready(intent.name ? addContact(intent.name, intent.number) : { name: formatNumber(intent.number), tel: intent.number });
  else if (!intent.name) {
    showLiveDial(loadContacts().slice(0, 4).map(liveDialLink));
    result = { statut: 'nom_manquant', consigne: `Demande à l’utilisateur, en une phrase courte, qui il veut appeler. En bambara, dis exactement : « ${CALL_SPEECH.bm.who} »` };
  } else {
    const matches = findContacts(intent.name);
    if (matches.length === 1) result = ready(matches[0]);
    else if (matches.length > 1) {
      showLiveDial(matches.map(liveDialLink));
      result = { statut: 'plusieurs', contacts: matches.map(contactLabel), consigne: 'Dis en une phrase courte qu’il y a plusieurs personnes avec ce nom et qu’il doit toucher le bon bouton vert à l’écran.' };
    } else {
      showLiveDial(canPickContacts ? [pickButton(intent.name, (contact) => showLiveDial([liveDialLink(contact)]))] : []);
      result = canPickContacts
        ? { statut: 'introuvable', consigne: `Dis en une phrase courte que tu ne trouves pas ${intent.name} dans ses contacts Mande-IA et qu’il peut toucher le bouton « Choisir dans mes contacts » à l’écran. En bambara, dis exactement : « ${CALL_SPEECH.bm.missing(intent.name)} »` }
        : { statut: 'introuvable', consigne: `Dis en une phrase courte que ${intent.name} n’est pas encore enregistré, et qu’il doit raccrocher puis l’ajouter dans Paramètres, Mes contacts pour les appels. En bambara, commence par dire exactement : « ${CALL_SPEECH.bm.missing(intent.name)} »` };
    }
  }
  answerLiveTool(call, item.call_id, result);
}

function renderContactList() {
  const list = $('#contact-list');
  if (!list) return;
  const contacts = loadContacts().sort((a, b) => a.name.localeCompare(b.name, 'fr', { sensitivity: 'base' }));
  $('#contacts-empty').hidden = contacts.length > 0;
  list.hidden = !contacts.length;
  list.replaceChildren(...contacts.map((contact) => {
    const row = Object.assign(document.createElement('div'), { className: 'row is-static' });
    const text = Object.assign(document.createElement('span'), { className: 'row-text', textContent: contact.name });
    text.append(Object.assign(document.createElement('small'), { textContent: [formatNumber(contact.tel), ...(contact.aliases || [])].join(' · ') }));
    const remove = Object.assign(document.createElement('button'), { type: 'button', className: 'icon-button is-small', title: `Retirer ${contact.name}` });
    remove.setAttribute('aria-label', `Retirer ${contact.name}`);
    remove.append(icon('trash'));
    remove.onclick = () => removeContact(contact.tel);
    row.append(text, telLink(contact, 'Appeler'), remove);
    return row;
  }));
}
function openContacts() {
  renderContactList();
  $('#contacts-import').hidden = !canPickContacts;
  $('#contact-error').textContent = '';
  $('#contacts-dialog').showModal();
}
async function importContacts() {
  try {
    const picked = await pickPhoneContacts(true);
    picked.forEach((c) => addContact(c.name, c.tel));
    if (picked.length) setStatus(`${picked.length} contact${picked.length > 1 ? 's' : ''} ajouté${picked.length > 1 ? 's' : ''}.`, { timeout: 3000 });
  } catch { $('#contact-error').textContent = 'Impossible d’ouvrir vos contacts. Ajoutez-les à la main.'; }
}
function submitContact(event) {
  event.preventDefault();
  const name = $('#contact-name').value.trim();
  const tel = cleanNumber($('#contact-tel').value);
  if (!name || !tel) { $('#contact-error').textContent = 'Entrez un nom et un numéro valide.'; return; }
  addContact(name, tel);
  $('#contact-form').reset();
  $('#contact-error').textContent = '';
}

function audioContext() {
  if (!state.audioCtx) {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return null;
    state.audioCtx = new Ctx();
  }
  if (state.audioCtx.state === 'suspended') state.audioCtx.resume().catch(() => {});
  return state.audioCtx;
}
function makeAnalyser(stream) {
  const ctx = audioContext();
  if (!ctx) return null;
  try {
    const source = ctx.createMediaStreamSource(stream);
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 512;
    source.connect(analyser);
    return { source, analyser, data: new Uint8Array(analyser.fftSize) };
  } catch { return null; }
}
function levelOf(meter) {
  if (!meter) return 0;
  meter.analyser.getByteTimeDomainData(meter.data);
  let sum = 0;
  for (let i = 0; i < meter.data.length; i += 1) { const v = (meter.data[i] - 128) / 128; sum += v * v; }
  return Math.min(1, Math.sqrt(sum / meter.data.length) * 5);
}
function paintBars(bars, level, base = 0.5) {
  bars.forEach((bar) => { bar.style.transform = `scaleY(${base + level * (0.4 + Math.random() * 0.5)})`; });
}
function resetLevels() {
  cancelAnimationFrame(state.meterFrame);
  $$('#welcome .orb-bars i, #recording .mini-bars i').forEach((bar) => { bar.style.transform = ''; });
}
function startRecordingMeter(meter) {
  const orb = $$('#welcome .orb-bars i');
  const mini = $$('#recording .mini-bars i');
  const tick = () => {
    const level = levelOf(meter);
    paintBars(orb, level);
    paintBars(mini, level, 0.2);
    state.meterFrame = requestAnimationFrame(tick);
  };
  cancelAnimationFrame(state.meterFrame);
  tick();
}

function formatClock(seconds) { const s = Math.max(0, Math.floor(seconds)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; }
function setRecordingUI(on) {
  $('#prompt').hidden = on;
  $('#recording').hidden = !on;
  updateRoundAction();
}
async function startRecording() {
  if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') { setStatus("Ce navigateur ne permet pas d'enregistrer la voix. Écrivez votre message.", { timeout: 5000 }); return; }
  stopSpeech();
  let stream;
  try { stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } }); }
  catch { setStatus('Autorisez le microphone dans votre navigateur pour dicter votre message.', { timeout: 6000 }); return; }
  state.chunks = [];
  const mimeType = ['audio/mp4', 'audio/webm;codecs=opus', 'audio/webm'].find((type) => MediaRecorder.isTypeSupported(type));
  state.recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
  state.recorder.ondataavailable = (event) => { if (event.data.size) state.chunks.push(event.data); };
  state.recorder.onstop = () => finishRecording(stream);
  const meter = makeAnalyser(stream);
  state.recorder.meter = meter;
  if (meter) startRecordingMeter(meter);
  state.recordingStartedAt = Date.now();
  state.recorder.start();
  setMode('listening');
  setRecordingUI(true);
  setStatus("J'écoute… Parlez : je m'arrête quand vous avez fini.");
  let heardAt = 0;
  let loud = 0;
  const ambient = [];
  const tickTimer = () => {
    const elapsed = Date.now() - state.recordingStartedAt;
    const level = meter ? levelOf(meter) : 0;
    if (elapsed < 700) { if (elapsed >= 150) ambient.push(level); }
    else {
      const floor = ambient.length ? ambient.reduce((sum, value) => sum + value, 0) / ambient.length : 0;
      if (level > Math.min(0.6, Math.max(0.22, floor * 2.5))) { loud += 1; if (loud >= 2) heardAt = Date.now(); }
      else loud = 0;
    }
    $('#recording-time').textContent = `${formatClock(Math.max(1, Math.ceil(elapsed / 1000)))} / 0:10`;
    const silent = heardAt && Date.now() - heardAt > 1800;
    if ((elapsed >= MAX_RECORDING_MS || silent) && state.recorder?.state === 'recording') state.recorder.stop();
  };
  tickTimer();
  state.recordingTimer = setInterval(tickTimer, 100);
  if ('vibrate' in navigator) navigator.vibrate(30);
}
function stopRecording() { if (state.recorder?.state === 'recording') state.recorder.stop(); }
async function finishRecording(stream) {
  clearInterval(state.recordingTimer);
  stream.getTracks().forEach((track) => track.stop());
  try { state.recorder.meter?.source.disconnect(); } catch {}
  setMode('idle');
  setRecordingUI(false);
  const duration = Date.now() - state.recordingStartedAt;
  if (duration < 700) { setStatus('Parlez au moins une seconde, puis réessayez.', { timeout: 4000 }); return; }
  state.transcribing = true; updateRoundAction();
  setMode('thinking');
  setStatus('Transcription de votre voix…');
  const mime = state.recorder.mimeType || 'audio/webm';
  const form = new FormData();
  form.append('audio', new Blob(state.chunks, { type: mime }), `mande-ia-audio.${mime.includes('mp4') ? 'm4a' : 'webm'}`);
  try {
    const data = await api('/api/voice/transcribe', { method: 'POST', body: form });
    const transcript = data.text?.trim();
    if (!transcript) throw new Error('Aucun mot reconnu. Parlez plus près du microphone et réessayez.');
    const input = $('#prompt');
    const callIntent = !input.value.trim() && !state.attachment && parseCallIntent(transcript, { voice: true });
    if (callIntent) { setStatus(''); startPhoneCall(callIntent, transcript, { voice: speechLanguage(transcript) }); return; }
    input.value = input.value.trim() ? `${input.value.trim()} ${transcript}` : transcript;
    autoresize();
    setStatus('Vérifiez le texte, puis appuyez sur la flèche pour envoyer.', { timeout: 6000 });
    input.focus();
  } catch (error) {
    setStatus(error.status >= 500 ? 'La transcription est momentanément indisponible. Écrivez votre message.' : error.message, { timeout: 6000 });
  } finally {
    state.transcribing = false;
    setMode('idle'); updateRoundAction();
  }
}

function stopSpeech() {
  if (!state.activeAudio) return false;
  state.activeAudio.pause();
  state.activeAudio.currentTime = 0;
  setButtonLabel(state.activeSpeechButton, 'speaker', 'Écouter');
  state.activeSpeechButton?.classList.remove('is-active');
  state.activeAudio = null; state.activeSpeechButton = null;
  return true;
}
async function playAudio(player, url) {
  try { await player.play(); }
  catch (error) {
    if (error.name === 'NotAllowedError') throw error;
    const response = await fetch(url, { credentials: 'same-origin' });
    if (!response.ok) { let data = {}; try { data = await response.json(); } catch {} throw apiError(data, response.status); }
    player.src = URL.createObjectURL(await response.blob());
    await player.play();
  }
}
async function say(content, button) {
  if (!state.voiceEnabled) { setStatus("La lecture à voix haute n'est pas encore activée.", { timeout: 4000 }); return; }
  if (state.speechLoading) return;
  if (state.activeAudio) { const same = state.activeSpeechButton === button; stopSpeech(); if (same) return; }
  state.speechLoading = true;
  if (button) { button.disabled = true; setButtonLabel(button, 'speaker', 'Chargement…'); }
  const text = plainText(content);
  try {
    let url = state.speechCache.get(text);
    if (!url) {
      const data = await postJSON('/api/voice/prepare', { text, language: preferences.language });
      url = data.url;
      state.speechCache.set(text, url);
    }
    const player = new Audio();
    player.preload = 'auto';
    player.src = url;
    state.activeAudio = player; state.activeSpeechButton = button;
    player.onended = () => { if (state.activeAudio === player) stopSpeech(); };
    await playAudio(player, url);
    if (state.activeAudio !== player) { player.pause(); return; }
    if (button) { setButtonLabel(button, 'stop', 'Arrêter'); button.classList.add('is-active'); }
  } catch (error) {
    state.speechCache.delete(text);
    state.activeAudio = null; state.activeSpeechButton = null;
    setButtonLabel(button, 'speaker', 'Écouter');
    setStatus(error.name === 'NotAllowedError' ? 'Touchez Écouter pour lancer la lecture.' : error.message && error.status ? error.message : 'La lecture à voix haute est momentanément indisponible.', { timeout: 6000 });
  } finally {
    state.speechLoading = false;
    if (button) button.disabled = false;
  }
}

function setCallState(mode, status, note = '') {
  const screen = $('#call');
  screen.dataset.state = mode;
  $('#call-status').textContent = status;
  $('#call-note').textContent = note;
  const over = mode === 'error' || mode === 'ended';
  $('#call-mute').disabled = mode !== 'live';
  const hangup = $('#call-hangup');
  hangup.replaceChildren(icon(over ? 'close' : 'phone-down'), Object.assign(document.createElement('span'), { textContent: over ? 'Fermer' : 'Raccrocher' }));
  hangup.setAttribute('aria-label', over ? 'Fermer' : 'Raccrocher');
  hangup.classList.toggle('is-hangup', !over);
  if (!over) $('#call-upgrade').hidden = true;
  $$('#call .orb-bars i').forEach((bar) => { bar.style.transform = ''; });
}
function openCallScreen() {
  const screen = $('#call');
  screen.hidden = false;
  $('#call-timer').textContent = '0:00';
  showLiveDial([]);
  $('#call-mute').setAttribute('aria-pressed', 'false');
  $('#call-mute').replaceChildren(icon('mic'), Object.assign(document.createElement('span'), { textContent: 'Micro' }));
  document.body.style.overflow = 'hidden';
  $('#call-hangup').focus();
}
function closeCallScreen() {
  $('#call').hidden = true;
  document.body.style.overflow = '';
  $('#round-action').focus();
}
function cleanupCall(call) {
  if (!call) return;
  clearInterval(call.timer);
  cancelAnimationFrame(call.frame);
  try { call.channel?.close(); } catch {}
  try { call.pc?.close(); } catch {}
  call.mic?.getTracks().forEach((track) => track.stop());
  try { call.micMeter?.source.disconnect(); } catch {}
  try { call.aiMeter?.source.disconnect(); } catch {}
  if (call.audio) { call.audio.pause(); call.audio.srcObject = null; }
  if (call.billed) { call.billed = false; if (!navigator.sendBeacon?.('/api/live/end')) fetch('/api/live/end', { method: 'POST', credentials: 'same-origin', keepalive: true }).catch(() => {}); }
  if (state.call === call) state.call = null;
}
addEventListener('pagehide', () => { if (state.call) cleanupCall(state.call); });
function greeting(language) {
  if (language === 'en') return 'Greet the user in one short, warm sentence, then ask what we are doing today. Do not use any tool and do not call anyone: wait for the user to ask.';
  if (language === 'bm') return 'Salue l’utilisateur en bambara en une phrase courte, par exemple « I ni ce ! Ne ye Mande-IA ye. An bɛ mun kɛ bi ? », puis attends sa demande. N’utilise aucun outil et n’appelle personne.';
  return 'Salue l’utilisateur en une ou deux phrases courtes et chaleureuses, puis demande ce qu’on fait aujourd’hui, par exemple « I ni ce ! Je suis Mande-IA. Qu’est-ce qu’on fait aujourd’hui ? » N’utilise aucun outil et n’appelle personne : attends sa demande.';
}
function runCallMeter(call) {
  const bars = $$('#call .orb-bars i');
  let lastAiAt = 0;
  let label = '';
  const tick = () => {
    if (state.call !== call) return;
    const ai = levelOf(call.aiMeter);
    const mic = call.muted ? 0 : levelOf(call.micMeter);
    if (ai > 0.06) lastAiAt = Date.now();
    const speaking = Date.now() - lastAiAt < 450;
    paintBars(bars, Math.max(ai, mic * 0.75), 0.45);
    const next = speaking ? 'Mande-IA parle' : call.muted ? 'Micro coupé' : 'Je vous écoute';
    if (next !== label) { label = next; $('#call-status').textContent = next; }
    call.frame = requestAnimationFrame(tick);
  };
  tick();
}
function endCall(message) {
  const call = state.call;
  cleanupCall(call);
  if (message) setCallState('ended', 'Appel terminé', message);
  else closeCallScreen();
  setMode('idle');
}
async function startCall() {
  if (state.call) return;
  if (!state.liveEnabled) { setStatus("L'appel en direct n'est pas encore activé.", { timeout: 4000 }); return; }
  stopSpeech();
  const call = { muted: false, maxSeconds: 180 };
  state.call = call;
  call.audio = new Audio();
  call.audio.autoplay = true;
  call.audio.playsInline = true;
  audioContext();
  openCallScreen();
  setCallState('connecting', 'Connexion…');
  try {
    const session = await postJSON('/api/live/session', { language: preferences.language });
    if (state.call !== call) return;
    state.usage = session.usage; renderUsage();
    call.maxSeconds = Number(session.maxSeconds) || 180;
    call.billed = true;
    call.mic = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
    if (state.call !== call) { call.mic.getTracks().forEach((track) => track.stop()); return; }
    const pc = new RTCPeerConnection();
    call.pc = pc;
    pc.ontrack = (event) => {
      call.audio.srcObject = event.streams[0];
      call.audio.play().catch(() => {});
      call.aiMeter = makeAnalyser(event.streams[0]);
    };
    call.mic.getTracks().forEach((track) => pc.addTrack(track, call.mic));
    call.micMeter = makeAnalyser(call.mic);
    const channel = pc.createDataChannel('oai-events');
    call.channel = channel;
    channel.onopen = () => {
      channel.send(JSON.stringify({ type: 'session.update', session: { type: 'realtime', instructions: session.instructions, tools: [CALL_TOOL], tool_choice: 'auto' } }));
      channel.send(JSON.stringify({ type: 'response.create', response: { instructions: greeting(preferences.language), tool_choice: 'none' } }));
    };
    channel.onmessage = (event) => {
      let data; try { data = JSON.parse(event.data); } catch { return; }
      if (data.type === 'error') console.warn('Mande-IA appel :', data.error?.message || data.error);
      else if (data.type === 'input_audio_buffer.committed') call.userTurns = (call.userTurns || 0) + 1;
      else if (data.type === 'response.output_item.done' && data.item?.type === 'function_call') handleLiveTool(call, data.item);
      else if (data.type === 'response.function_call_arguments.done' && data.name) handleLiveTool(call, data);
    };
    pc.onconnectionstatechange = () => {
      if (state.call === call && pc.connectionState === 'failed') endCall('La connexion a été coupée. Vérifiez votre réseau, puis rappelez.');
    };
    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);
    let answer;
    try { answer = await fetch(session.callsUrl, { method: 'POST', body: offer.sdp, signal: AbortSignal.timeout(20000), headers: { Authorization: `Bearer ${session.clientSecret}`, 'Content-Type': 'application/sdp' } }); }
    catch { throw new Error('La connexion à Mande-IA prend trop de temps. Vérifiez votre réseau, puis rappelez.'); }
    if (!answer.ok) throw new Error(`L’appel n’a pas pu démarrer. Réessayez dans un instant. (code realtime-${answer.status})`);
    await pc.setRemoteDescription({ type: 'answer', sdp: await answer.text() });
    if (state.call !== call) return;
    call.startedAt = Date.now();
    setCallState('live', 'Je vous écoute', call.maxSeconds < 600 ? `Appel gratuit : ${formatClock(call.maxSeconds)} maximum.` : '');
    const tickClock = () => {
      const elapsed = (Date.now() - call.startedAt) / 1000;
      $('#call-timer').textContent = `${formatClock(elapsed)} / ${formatClock(call.maxSeconds)}`;
      if (elapsed >= call.maxSeconds) endCall(call.maxSeconds < 600 ? 'Les appels gratuits durent 3 minutes. Passez à Pro pour parler jusqu’à 15 minutes.' : 'Durée maximale de l’appel atteinte.');
    };
    tickClock();
    call.timer = setInterval(tickClock, 500);
    runCallMeter(call);
    setTimeout(() => { if (state.call === call && !call.aiMeter && pc.connectionState !== 'connected') endCall('La voix de Mande-IA n’arrive pas. Vérifiez votre réseau, puis rappelez.'); }, 25000);
    if ('vibrate' in navigator) navigator.vibrate(40);
  } catch (error) {
    if (state.call !== call) return;
    cleanupCall(call);
    if (error.payload?.usage) { state.usage = error.payload.usage; renderUsage(); }
    const limit = error.status === 429;
    const message = limit && (error.payload?.callLimit || state.user?.plan === 'pro') ? error.message
      : limit ? "Vos 5 questions gratuites d'aujourd'hui sont utilisées. Revenez demain, ou passez à Pro."
      : error.name === 'NotAllowedError' ? 'Autorisez le microphone dans votre navigateur pour appeler Mande-IA.'
      : error.message || 'L’appel n’a pas pu démarrer. Réessayez dans un instant.';
    setCallState('error', 'Appel impossible', message);
    $('#call-upgrade').hidden = !limit || state.user?.plan === 'pro';
  }
}
function hangUp() {
  const mode = $('#call').dataset.state;
  if (mode === 'error' || mode === 'ended') { closeCallScreen(); return; }
  endCall();
}
function toggleMute() {
  const call = state.call;
  if (!call?.mic) return;
  call.muted = !call.muted;
  call.mic.getAudioTracks().forEach((track) => { track.enabled = !call.muted; });
  const button = $('#call-mute');
  button.setAttribute('aria-pressed', String(call.muted));
  button.setAttribute('aria-label', call.muted ? 'Réactiver le micro' : 'Couper le micro');
  button.replaceChildren(icon(call.muted ? 'mic-off' : 'mic'), Object.assign(document.createElement('span'), { textContent: call.muted ? 'Micro coupé' : 'Micro' }));
}

function waLink(message) { return `https://wa.me/${WHATSAPP}?text=${encodeURIComponent(message)}`; }
const UPGRADE_MESSAGE = 'Bonjour, je souhaite passer à Mande-IA Pro. Quels sont les moyens de paiement disponibles ?';
const formatFCFA = (value) => `${Number(value).toLocaleString('fr-FR').replace(/\u202f|\u00a0/g, ' ')} FCFA`;
async function openUpgrade(event) {
  event?.preventDefault?.();
  let offers = null;
  try { offers = await api('/api/paiement/offres'); } catch {}
  if (!offers?.enabled) { window.open(waLink(UPGRADE_MESSAGE), '_blank', 'noopener'); return; }
  const list = $('#plan-list');
  list.replaceChildren(...offers.plans.map((plan, index) => {
    const label = document.createElement('label');
    label.className = 'plan-option';
    const input = Object.assign(document.createElement('input'), { type: 'radio', name: 'plan', value: plan.id, checked: index === 1 });
    const text = document.createElement('span');
    text.className = 'plan-text';
    text.append(Object.assign(document.createElement('strong'), { textContent: plan.label }), Object.assign(document.createElement('small'), { textContent: `${plan.days}\u00a0jours · ${plan.minutes >= 60 ? `${plan.minutes / 60}\u00a0h` : `${plan.minutes}\u00a0min`} d’appel` }));
    label.append(input, text, Object.assign(document.createElement('span'), { className: 'plan-price', textContent: formatFCFA(plan.price) }));
    return label;
  }));
  $('#plan-error').textContent = '';
  $('#plan-note').textContent = `Questions illimitées (jusqu’à ${offers.proDailyQuestions} par jour), appels jusqu’à 15 minutes, photos, PDF et voix.`;
  const methods = offers.mode === 'manuel' ? offers.manuel.moyens.map((m) => m.nom).join(', ').replace(/, ([^,]*)$/, ' ou $1') : 'Orange Money ou Moov';
  $('#plan-pay').textContent = state.user ? `Payer avec ${methods}` : 'Se connecter pour payer';
  $('#plan-pay').disabled = false;
  showManual(null);
  $('#upgrade-dialog').showModal();
}
function showManual(info) {
  $('#plan-form').hidden = Boolean(info);
  $('#manual-pay').hidden = !info;
  if (!info) return;
  const price = formatFCFA(info.amount);
  $('#manual-amount').textContent = `${info.plan} : ${price}`;
  $('#manual-price').textContent = price;
  $('#manual-name').textContent = info.nom;
  $('#manual-ref').textContent = info.reference;
  $('#manual-methods').replaceChildren(...info.moyens.map((method) => {
    const row = Object.assign(document.createElement('div'), { className: 'manual-method' });
    const isLink = /^https:\/\//i.test(method.valeur);
    const text = document.createElement('span');
    text.append(Object.assign(document.createElement('small'), { textContent: method.nom }), Object.assign(document.createElement('strong'), { textContent: isLink ? 'Lien de paiement' : method.valeur }));
    let action;
    if (isLink) action = Object.assign(document.createElement('a'), { href: method.valeur, target: '_blank', rel: 'noopener', textContent: 'Ouvrir' });
    else {
      action = Object.assign(document.createElement('button'), { type: 'button', textContent: 'Copier' });
      action.onclick = () => navigator.clipboard?.writeText(method.valeur.replace(/\s+/g, '')).then(() => { action.textContent = 'Copié'; setTimeout(() => { action.textContent = 'Copier'; }, 2000); });
    }
    row.append(text, action);
    return row;
  }));
  const message = `Bonjour, j’ai payé ${price} pour ${info.plan} Mande-IA.\nRéférence : ${info.reference}\nCompte : ${info.email}\nVoici la capture du paiement.`;
  $('#manual-whatsapp').href = `https://wa.me/${info.whatsapp}?text=${encodeURIComponent(message)}`;
}
async function payPlan(event) {
  event.preventDefault();
  if (!state.user) { $('#upgrade-dialog').close(); openAuth(); return; }
  const plan = new FormData($('#plan-form')).get('plan');
  const button = $('#plan-pay');
  button.disabled = true;
  try {
    const data = await postJSON('/api/paiement/checkout', { plan });
    if (data.manual) { showManual(data.manual); button.disabled = false; return; }
    location.href = data.url;
  } catch (error) {
    $('#plan-error').textContent = error.message;
    button.disabled = false;
  }
}
async function handlePaymentReturn() {
  const params = new URLSearchParams(location.search);
  const kind = params.get('paiement');
  if (!kind) return;
  const reference = params.get('ref') || '';
  history.replaceState(null, '', location.pathname);
  if (kind === 'annule') { setStatus('Paiement annulé. Vous pouvez réessayer quand vous voulez.', { timeout: 6000 }); return; }
  if (!reference) return;
  setStatus('Vérification du paiement…');
  for (let attempt = 0; attempt < 6; attempt += 1) {
    try {
      const data = await postJSON('/api/paiement/verifier', { reference });
      if (data.status === 'paid') { await checkAuth(); setStatus('Merci ! Mande-IA Pro est activé.', { timeout: 8000 }); return; }
      if (data.status === 'failed') { setStatus('Le paiement n’a pas abouti. Aucun montant n’a été pris pour Pro. Réessayez.', { timeout: 8000 }); return; }
    } catch (error) { if (error.status === 404) break; }
    await new Promise((resolve) => setTimeout(resolve, 5000));
  }
  setStatus('Paiement en cours de confirmation. Pro s’activera tout seul dans quelques minutes.', { timeout: 10000 });
}
function shareApp() {
  const share = { title: 'Mande-IA', text: 'Parlez avec Mande-IA, l\'assistant IA qui parle bambara.', url: location.origin };
  if (navigator.share) navigator.share(share).catch(() => {});
  else navigator.clipboard?.writeText(location.origin).then(() => setStatus('Lien copié.', { timeout: 3000 }));
}

const aboutText = {
  bm: { title: 'Mande-IA kɔrɔ', paragraphs: ['Aw ni ce. Mande-IA ye Minta Services ka baara ye. A dabɔra Issa Minta fɛ, teknoloji karamɔgɔ ani Minta Services dabaga.', 'Mande-IA bɛ mɔgɔw dɛmɛ ka miiri kuraw sɔrɔ, ka baara kɛ ka ɲɛ, ani ka teknoloji nafa faamu. A laɲini ye ka teknoloji lase mɔgɔ bɛɛ ma, u ka kan na.', 'Aw ka miiri kura bɛ daminɛ yan, ni Mande-IA ye.'] },
  fr: { title: 'À propos de Mande-IA', paragraphs: ['Mande-IA est un assistant d\'intelligence artificielle pensé pour le Mali : il comprend et répond en bambara, en français et en anglais.', 'Il a été créé par Issa Minta, professeur de technologie et fondateur de Minta Services, et il est développé et hébergé au Mali.', 'Utilisez-le pour apprendre, trouver des idées, préparer vos projets et découvrir l\'intelligence artificielle dans votre langue.'] },
  en: { title: 'About Mande-IA', paragraphs: ['Mande-IA is an artificial intelligence assistant built for Mali: it understands and answers in Bambara, French and English.', 'It was created by Issa Minta, technology teacher and founder of Minta Services, and it is developed and hosted in Mali.', 'Use it to learn, find ideas, prepare your projects and discover artificial intelligence in your own language.'] }
};
function renderAbout(lang) {
  const copy = aboutText[lang];
  $('#about-title').textContent = copy.title;
  $('#about-content').replaceChildren(...copy.paragraphs.map((p) => Object.assign(document.createElement('p'), { textContent: p })));
  $$('.segmented button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.about === lang)));
}
const NEWS_KEY = 'mande-news-seen';
let news = null;
function formatDay(iso) {
  const date = new Date(`${iso}T12:00:00`);
  return Number.isNaN(date.getTime()) ? iso : date.toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' });
}
function renderNews() {
  const list = $('#news-list');
  list.replaceChildren(...news.entries.map((entry) => {
    const article = Object.assign(document.createElement('article'), { className: 'news-entry' });
    const time = Object.assign(document.createElement('time'), { dateTime: entry.date, textContent: formatDay(entry.date) });
    const items = document.createElement('ul');
    items.append(...(entry.points || []).map((point) => Object.assign(document.createElement('li'), { textContent: point })));
    article.append(Object.assign(document.createElement('h3'), { textContent: entry.titre }), time, items);
    return article;
  }));
}
function hideNewsBanner() {
  $('#notif-dot').hidden = true;
  if (news) store.set(NEWS_KEY, news.version);
}
function openNews() {
  if (!news) return;
  renderNews();
  hideNewsBanner();
  $('#news-dialog').showModal();
}
async function loadNews() {
  const response = await fetch('/nouveautes.json', { cache: 'no-store' });
  if (!response.ok) return;
  news = await response.json();
  if (!news?.version || !Array.isArray(news.entries) || !news.entries.length) { news = null; return; }
  const latest = news.entries[0];
  $('#discover-news-date').textContent = `${latest.titre} – ${formatDay(latest.date)}`;
  if (store.get(NEWS_KEY, '') !== news.version) {
    $('#notif-dot').hidden = false;
  }
}

function openAbout() { renderAbout(preferences.language === 'bm' ? 'bm' : preferences.language === 'en' ? 'en' : 'fr'); $('#about-dialog').showModal(); }

$('#composer').addEventListener('submit', (event) => {
  event.preventDefault();
  const mode = $('#round-action').dataset.state;
  if (mode === 'stop') return stopReply();
  if (mode === 'send') return send();
  return startCall();
});
$('#prompt').addEventListener('input', autoresize);
$('#prompt').addEventListener('keydown', (event) => {
  if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
    event.preventDefault();
    if (!state.streamController && ($('#prompt').value.trim() || state.attachment)) send();
  }
});
$('#prompt').addEventListener('paste', (event) => {
  const file = [...(event.clipboardData?.files || [])].find((f) => f.type.startsWith('image/') || f.type === 'application/pdf');
  if (file && state.filesEnabled) { event.preventDefault(); pickFile(file); }
});
$('#dictate-button').onclick = () => (state.recorder?.state === 'recording' ? stopRecording() : startRecording());
$('#attach-button').onclick = () => $('#file-input').click();
$('#camera-button').onclick = openCamera;
$('#camera-cancel').onclick = closeCamera;
$('#camera-shoot').onclick = shootPhoto;
$('#camera-gallery').onclick = () => { closeCamera(); $('#file-input').click(); };
document.addEventListener('visibilitychange', () => { if (document.hidden && state.camera) closeCamera(); });
$('#file-input').onchange = (event) => pickFile(event.target.files[0]);
$('#camera-input').onchange = (event) => pickFile(event.target.files[0]);
$('#attachment-remove').onclick = () => { clearAttachment(); $('#prompt').focus(); };
$('#call-hangup').onclick = hangUp;
$('#call-mute').onclick = toggleMute;
$('#call-upgrade').href = waLink(UPGRADE_MESSAGE);
$('#call-upgrade').onclick = openUpgrade;
$('#plan-form').onsubmit = payPlan;
$('#close-upgrade').onclick = () => $('#upgrade-dialog').close();
$('#manual-back').onclick = () => showManual(null);
document.addEventListener('keydown', (event) => { if (event.key === 'Escape' && !$('#call').hidden) hangUp(); });
$$('[data-prompt]').forEach((el) => { el.addEventListener('click', () => send(el.dataset.prompt)); });
const setMenu = (open) => { document.body.classList.toggle('menu-open', open); $('#open-history').setAttribute('aria-expanded', String(open)); };
$$('.tab[data-target]').forEach((tab) => { tab.onclick = () => { setMenu(false); showView(tab.dataset.target); }; });
$('#menu-new').onclick = () => { setMenu(false); newConversation(); };
$('#menu-scrim').onclick = () => setMenu(false);
$('.tabbar').addEventListener('click', (event) => { if (event.target.closest('.rail-brand, .rail-account')) setMenu(false); });
document.addEventListener('keydown', (event) => { if (event.key === 'Escape') setMenu(false); });
$('#account-card').onclick = (event) => { event.stopPropagation(); setMenu(false); toggleAccountMenu(true, 'side'); };
$('#account-pill').onclick = (event) => { event.stopPropagation(); toggleAccountMenu(true, 'top'); };
$('#open-history').onclick = () => setMenu(!document.body.classList.contains('menu-open'));
$('#new-chat').onclick = newConversation;
$('#history-new').onclick = newConversation;
$('#close-auth').onclick = () => $('#auth-dialog').close();
$('#auth-form').addEventListener('submit', (event) => { event.preventDefault(); submitAuth(); });
$('#auth-forgot').onclick = () => { const mail = $('#email').value; vueAuth('oubli'); $('#email').value = mail; $('#email').focus(); };
$$('[data-vue-lien]').forEach((b) => { b.onclick = () => { const mail = $('#email').value; vueAuth(b.dataset.vueLien); $('#email').value = mail; }; });
$('#top-login').onclick = () => openAuth('connexion');
$('#top-signup').onclick = () => openAuth('inscription');
$('#side-login').onclick = () => { setMenu(false); openAuth('connexion'); };
$('#side-signup').onclick = () => { setMenu(false); openAuth('inscription'); };
$('#side-guest-settings').onclick = (event) => { event.stopPropagation(); toggleAccountMenu(true, 'side'); };
$('#logout').onclick = () => logout().catch((error) => setStatus(error.message, { timeout: 5000 }));
$('#delete-account-open').onclick = () => { $('#delete-account-open').hidden = true; $('#delete-form').hidden = false; $('#delete-password').focus(); };
$('#delete-form').addEventListener('submit', (event) => { event.preventDefault(); deleteAccount(); });
$('#settings-auth').onclick = openAuth;
$('#settings-drive').onclick = toggleDrive;
$('#settings-gmail').onclick = toggleGmail;
$('#settings-upgrade').onclick = openUpgrade;
$('#upgrade-link').href = waLink(UPGRADE_MESSAGE);
$('#upgrade-link').onclick = openUpgrade;
$('#theme-toggle').onchange = (event) => { preferences.theme = event.target.checked ? 'dark' : 'light'; store.set('mande-theme', preferences.theme); applyPreferences(); };
const INVITE = { bm: 'Sɛbɛn yan…', fr: 'Écrivez ici…', en: 'Type here…' };
function marquerLangue() {
  $$('.langue').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.lang === preferences.language)));
  $('#prompt').placeholder = INVITE[preferences.language] || INVITE.fr;
}
function choisirLangue(langue) {
  preferences.language = langue; store.set('mande-language', langue);
  $('#language-select').value = langue; marquerLangue();
  $('#am-lang-value').textContent = LANG_NAMES[langue] || 'Automatique';
}
$('#language-select').onchange = (event) => { choisirLangue(event.target.value); };
$$('.langue').forEach((b) => { b.addEventListener('click', () => { choisirLangue(b.dataset.lang); $('#prompt').focus(); }); });
marquerLangue();
$('#voice-toggle').onchange = (event) => { preferences.voice = event.target.checked; store.set('mande-voice', String(preferences.voice)); };
$('#share-app').onclick = shareApp;
$('#support-link').href = waLink("Bonjour, j'ai besoin d'aide avec Mande-IA.");
$('#feedback-link').href = waLink('Bonjour, voici mon avis sur Mande-IA : ');
$('#meet-link').href = waLink('Bonjour Professor Minta, je souhaite échanger avec vous au sujet de Mande-IA.');
$('#about-app').onclick = openAbout;
$('#contacts-open').onclick = openContacts;
$('#discover-calls').onclick = openContacts;
$('#close-contacts').onclick = () => $('#contacts-dialog').close();
$('#contacts-import').onclick = importContacts;
$('#contact-form').addEventListener('submit', submitContact);
$('#discover-about').onclick = openAbout;
$('#discover-news').onclick = openNews;
$('#close-news').onclick = () => $('#news-dialog').close();
$('#close-about').onclick = () => $('#about-dialog').close();
$$('.segmented button').forEach((b) => { b.onclick = () => renderAbout(b.dataset.about); });
$('#delete-conversation').onclick = () => deleteConversation().catch((error) => setStatus(error.message, { timeout: 5000 }));
$$('dialog').forEach((dialog) => dialog.addEventListener('click', (event) => { if (event.target === dialog) dialog.close(); }));

const INSTALL_LATER_KEY = 'mande-install-later';
const isIOS = /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const isStandalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const INSTALL_STEPS = {
  ios: ['Touchez le bouton Partager de Safari (le carré avec une flèche vers le haut).', 'Choisissez « Sur l\'écran d\'accueil ».', 'Touchez « Ajouter ».'],
  menu: ['Ouvrez le menu du navigateur (les trois points ⋮).', 'Choisissez « Installer l\'application » ou « Ajouter à l\'écran d\'accueil ».', 'Confirmez : l\'icône Mande-IA apparaît sur votre écran d\'accueil.']
};
let installedApp = false;
function snoozeInstall(days) { store.set(INSTALL_LATER_KEY, String(Date.now() + days * 24 * 60 * 60 * 1000)); }
function installBlocked() {
  return installedApp || isStandalone() || Date.now() < Number(store.get(INSTALL_LATER_KEY, '0')) || Boolean($('dialog[open]')) || !$('#call').hidden || state.recorder?.state === 'recording';
}
function openInstall(mode) {
  const prompt = mode === 'prompt';
  $('#install-confirm').hidden = !prompt;
  $('#install-later').textContent = prompt ? 'Plus tard' : 'J\'ai compris';
  $('#install-steps').hidden = prompt;
  $('#install-steps').replaceChildren(...(prompt ? [] : INSTALL_STEPS[mode]).map((step) => Object.assign(document.createElement('li'), { textContent: step })));
  if (!$('#install-dialog').open) $('#install-dialog').showModal();
}
function offerInstall(mode, retry = true) {
  if (!installBlocked()) { openInstall(mode); return; }
  if (retry && !installedApp && !isStandalone()) setTimeout(() => offerInstall(state.installEvent ? 'prompt' : mode, false), 20000);
}
async function installApp() {
  if (!state.installEvent) { openInstall(isIOS ? 'ios' : 'menu'); return; }
  const event = state.installEvent;
  state.installEvent = null;
  event.prompt();
  const choice = await event.userChoice.catch(() => null);
  $('#install-dialog').close();
  if (choice?.outcome !== 'accepted') snoozeInstall(7);
}
window.addEventListener('beforeinstallprompt', (event) => {
  event.preventDefault();
  state.installEvent = event;
  $('#install-app').hidden = false;
  setTimeout(() => offerInstall('prompt'), 3000);
});
window.addEventListener('appinstalled', () => {
  installedApp = true;
  state.installEvent = null;
  $('#install-app').hidden = true;
  if ($('#install-dialog').open) $('#install-dialog').close();
  setStatus('Mande-IA est installé : retrouvez son icône sur votre écran d\'accueil.', { timeout: 6000 });
});
$('#install-app').onclick = installApp;
$('#install-confirm').onclick = installApp;
$('#install-later').onclick = () => { snoozeInstall(7); $('#install-dialog').close(); };
$('#close-install').onclick = () => { snoozeInstall(7); $('#install-dialog').close(); };
$('#install-dialog').addEventListener('close', () => { if (Date.now() >= Number(store.get(INSTALL_LATER_KEY, '0'))) snoozeInstall(3); });
async function setupInstall() {
  if (isStandalone()) return;
  try { installedApp = (await navigator.getInstalledRelatedApps?.())?.length > 0 || false; } catch {}
  if (installedApp) return;
  $('#install-app').hidden = false;
  if (isIOS) setTimeout(() => offerInstall('ios'), 5000);
  else if (matchMedia('(pointer: coarse)').matches) setTimeout(() => { if (!state.installEvent) offerInstall('menu'); }, 40000);
}

async function handleLaunchAction() {
  const action = new URLSearchParams(location.search).get('action');
  if (!action) return;
  history.replaceState(null, '', location.pathname);
  if (action === 'parler') { setStatus('Touchez le bouton rond pour parler à Mande-IA.', { timeout: 8000 }); return; }
  if (action !== 'appeler') return;
  let granted = false;
  try { granted = (await navigator.permissions.query({ name: 'microphone' })).state === 'granted'; } catch {}
  if (granted && !state.recorder) { startRecording(); return; }
  setStatus('Touchez le micro et dites « Appelle », puis le nom.', { timeout: 10000 });
  $('#dictate-button').classList.add('is-pulse');
  setTimeout(() => $('#dictate-button').classList.remove('is-pulse'), 10000);
}

const LANG_NAMES = { auto: 'Automatique', bm: 'Bamanankan', fr: 'Français', en: 'English' };
const ORDER_TYPES = { domaine: { icon: 'search', go: 'Chercher mon domaine' }, hebergement: { icon: 'globe', go: 'Héberger mon site' }, vps: { icon: 'server', go: 'Commander un serveur' }, email: { icon: 'mail', go: 'Créer mes e-mails' }, vitrine: { icon: 'globe', go: 'Demander ma maquette' } };
const ORDER_STATUS = { en_attente: 'En attente', payee: 'Payée', livree: 'Livrée', annulee: 'Annulée' };

function displayName() {
  if (!state.user) return '';
  if (state.user.name) return state.user.name;
  const local = state.user.email.split('@')[0].replace(/[._-]+/g, ' ').replace(/\d+/g, ' ').trim();
  return local ? titleCase(local) : state.user.email;
}
function initials(name) {
  const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return '?';
  return (parts[0][0] + (parts[1]?.[0] || '')).toUpperCase();
}
function renderAccount() {
  const name = displayName();
  const pro = state.user?.plan === 'pro';
  $$('.account-label').forEach((el) => { el.textContent = state.user ? name : 'Invité'; });
  $$('.account-mail').forEach((el) => { el.textContent = state.user ? state.user.email : 'Se connecter'; });
  $$('[data-avatar]').forEach((el) => { el.textContent = state.user ? initials(name) : '?'; });
  $$('[data-plan]').forEach((el) => { el.textContent = pro ? 'Pro' : 'Plan gratuit'; el.classList.toggle('is-pro', pro); el.hidden = !state.user; });
  $('#account-first').textContent = state.user ? name.split(' ')[0] : 'Se connecter';
  $('#am-name').textContent = state.user ? name : 'Invité';
  $('#am-mail').textContent = state.user ? state.user.email : 'Connectez-vous pour garder vos discussions et vos sites';
  $('#am-auth-label').textContent = state.user ? 'Se déconnecter' : 'Se connecter';
  $('#am-pro').hidden = pro;
  document.body.classList.toggle('is-pro', pro);
  if (state.modelesPro !== pro) { state.modelesPro = pro; loadModeles(); }
  document.body.classList.toggle('is-guest', !state.user);
  $('#titre-accueil').textContent = state.user ? `Par où commençons-nous, ${name.split(' ')[0]} ?` : 'Par où commençons-nous ?';
}

function toggleAccountMenu(open, from = 'top') {
  const menu = $('#account-menu');
  menu.hidden = !open;
  $('#account-scrim').hidden = !open;
  menu.classList.toggle('from-side', from === 'side');
  $('#account-pill').setAttribute('aria-expanded', String(open));
  $('#account-card').setAttribute('aria-expanded', String(open));
  if (open) { applyPreferences(); renderAccount(); menu.querySelector('button:not([hidden]):not(:disabled)')?.focus({ preventScroll: true }); }
}
function menuAction(handler) { return () => { toggleAccountMenu(false); setMenu(false); handler(); }; }

function renderSideChats() {
  const box = $('#side-chats');
  box.replaceChildren();
  if (!state.user) {
    const note = Object.assign(document.createElement('p'), { className: 'side-empty' });
    const link = Object.assign(document.createElement('button'), { type: 'button', textContent: 'Connectez-vous' });
    link.onclick = () => { setMenu(false); openAuth(); };
    note.append(link, ' pour retrouver vos discussions.');
    box.append(note);
    return;
  }
  const query = foldText(state.search);
  const list = state.conversations.filter((c) => !query || foldText(`${c.title} ${c.preview || ''}`).includes(query));
  if (!list.length) { box.append(Object.assign(document.createElement('p'), { className: 'side-empty', textContent: query ? 'Aucune discussion trouvée.' : 'Vos discussions apparaîtront ici.' })); return; }
  list.slice(0, 60).forEach((conversation) => {
    const button = Object.assign(document.createElement('button'), { type: 'button', className: `side-chat${conversation.id === state.conversationId ? ' is-active' : ''}` });
    button.append(Object.assign(document.createElement('span'), { textContent: conversation.title }));
    button.title = conversation.title;
    button.onclick = () => { setMenu(false); openConversation(conversation.id).catch((error) => setStatus(error.message, { timeout: 5000 })); };
    box.append(button);
  });
}

function setComposeMode(mode, { focus = true } = {}) {
  state.composeMode = mode === 'site' ? 'site' : 'chat';
  const site = state.composeMode === 'site';
  document.body.classList.toggle('mode-site', site);
  const choisi = modeleChoisi();
  const agent = state.modele.startsWith('agent:');
  $('#mode-label').textContent = site ? 'Site web' : choisi ? choisi.nom.replace(/^Agent /, '') : 'm-v3';
  $('#mode-chip').classList.toggle('is-agent', !site && agent);
  $('#mode-chip').classList.toggle('is-pro', !site && Boolean(choisi?.pro));
  $$('#mode-menu [data-mode]').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.mode === state.composeMode && (b.dataset.mode === 'site' || !b.dataset.modele || b.dataset.modele === state.modele))));
  renderSiteTarget();
  if (focus) $('#prompt').focus();
}
function renderSiteTarget() {
  const site = state.composeMode === 'site';
  const target = site && state.siteTarget;
  $('#site-target').hidden = !target;
  if (target) $('#site-target-name').textContent = target.slug;
  $('#prompt').placeholder = site ? (target ? 'Que faut-il changer ?' : 'Décrivez votre activité…') : (INVITE[preferences.language] || INVITE.fr);
}
function modeleChoisi() {
  for (const section of state.modeles || []) for (const m of section.modeles) if (m.id === state.modele) return m;
  return null;
}
function choisirModele(modele) {
  toggleModeMenu(false);
  if (modele.verrouille) { openUpgrade(); return; }
  if (modele.mode === 'site') {
    if (!state.siteTarget && state.sites.length >= state.siteLimit) state.siteTarget = state.sites[0] || null;
    setComposeMode('site');
    return;
  }
  state.modele = modele.id;
  store.set('mande-modele', modele.id);
  setComposeMode('chat');
}
function optionModele(modele) {
  const button = document.createElement('button');
  button.type = 'button';
  button.setAttribute('role', 'menuitemradio');
  button.dataset.mode = modele.mode === 'site' ? 'site' : 'chat';
  if (modele.mode !== 'site') button.dataset.modele = modele.id;
  button.className = 'mode-option';
  const text = document.createElement('span');
  const name = Object.assign(document.createElement('strong'), { textContent: modele.nom });
  if (modele.pro) name.append(Object.assign(document.createElement('em'), { className: 'badge-pro', textContent: 'Pro' }));
  text.append(name, Object.assign(document.createElement('small'), { textContent: modele.detail }));
  const check = icon('check');
  check.classList.add('mode-check');
  button.append(text, check);
  button.onclick = (event) => { event.stopPropagation(); choisirModele(modele); };
  return button;
}
function renderModeMenu() {
  const menu = $('#mode-menu');
  if (!state.modeles) return;
  const principaux = [];
  const autres = [];
  state.modeles.forEach((section) => {
    if (section.id === 'discussion') principaux.push(...section.modeles.map(optionModele));
    else {
      if (!section.plus) autres.push(Object.assign(document.createElement('p'), { className: 'mode-menu-title', textContent: section.titre }));
      autres.push(...section.modeles.map(optionModele));
    }
  });
  const plus = document.createElement('button');
  plus.type = 'button';
  plus.className = 'mode-plus';
  plus.setAttribute('aria-expanded', 'false');
  plus.append(Object.assign(document.createElement('span'), { textContent: 'Plus de modèles' }), icon('chevron'));
  const tiroir = Object.assign(document.createElement('div'), { className: 'mode-tiroir', hidden: true });
  tiroir.append(...autres);
  plus.onclick = (event) => { event.stopPropagation(); tiroir.hidden = !tiroir.hidden; plus.setAttribute('aria-expanded', String(!tiroir.hidden)); };
  menu.replaceChildren(...principaux, plus, tiroir);
  setComposeMode(state.composeMode, { focus: false });
}
async function loadModeles() {
  try {
    const data = await api('/api/modeles');
    state.modeles = data.sections || null;
    const choisi = modeleChoisi();
    if (!choisi || choisi.verrouille) state.modele = 'mande-ia-v3';
    renderModeMenu();
  } catch {}
}
function toggleModeMenu(open) {
  $('#mode-menu').hidden = !open;
  if (open) { const choisi = modeleChoisi(); const dansPlus = state.composeMode === 'site' || (choisi && !(state.modeles?.[0]?.modeles || []).some((m) => m.id === choisi.id)); const tiroir = $('#mode-menu .mode-tiroir'); if (tiroir) { tiroir.hidden = !dansPlus; $('#mode-menu .mode-plus').setAttribute('aria-expanded', String(dansPlus)); } }
  $('#mode-chip').setAttribute('aria-expanded', String(open));
}

function siteCard(site) {
  const box = document.createElement('div'); box.className = 'site-result';
  box.append(Object.assign(document.createElement('strong'), { textContent: site.title }));
  box.append(Object.assign(document.createElement('a'), { className: 'site-link', href: site.url, target: '_blank', rel: 'noopener', textContent: site.url.replace(/^https:\/\//, '') }));
  const actions = document.createElement('div'); actions.className = 'site-actions';
  const open = Object.assign(document.createElement('a'), { className: 'pill-button is-gold', href: site.url, target: '_blank', rel: 'noopener' });
  open.append(icon('external'), 'Ouvrir');
  const preview = Object.assign(document.createElement('button'), { type: 'button', className: 'pill-button is-ghost' });
  preview.append(icon('eye'), 'Aperçu');
  preview.onclick = () => openSite(site.id);
  const share = Object.assign(document.createElement('button'), { type: 'button', className: 'pill-button is-ghost' });
  share.append(icon('share'), 'Partager');
  share.onclick = () => shareText(`${site.title} : ${site.url}`, share);
  const domain = Object.assign(document.createElement('button'), { type: 'button', className: 'pill-button is-ghost' });
  domain.append(icon('globe'), 'Mon propre domaine');
  domain.onclick = () => openOrder('domaine', { site: site.id });
  actions.append(open, preview, share, domain);
  box.append(actions);
  return box;
}

async function buildSite(text) {
  if (!state.user) {
    setStatus('Connectez-vous pour créer votre site : c’est gratuit.', { timeout: 6000 });
    openAuth();
    if (!$('#prompt').value) { $('#prompt').value = text; autoresize(); }
    return;
  }
  if (!state.sitesEnabled) { setStatus('Le créateur de sites arrive bientôt.', { timeout: 5000 }); return; }
  showView('home');
  stopSpeech();
  state.busy = true;
  updateRoundAction();
  const editing = state.siteTarget;
  const userItem = addMessage('user', text);
  const item = addMessage('assistant', '', { pending: true });
  const md = $('.md', item);
  md.innerHTML = '';
  const progress = document.createElement('div'); progress.className = 'site-progress';
  progress.innerHTML = '<span class="mini-bars" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i><i></i><i></i></span>';
  const label = Object.assign(document.createElement('span'), { textContent: editing ? `Mande-IA modifie ${editing.slug}…` : 'Mande-IA écrit votre site…' });
  progress.append(label);
  md.append(progress);
  setMode('thinking');
  const controller = new AbortController();
  state.streamController = controller;
  updateRoundAction();
  let result = null; let failure = null;
  try {
    const response = await fetch(editing ? `/api/sites/${editing.id}/modifier` : '/api/sites', { method: 'POST', credentials: 'same-origin', signal: controller.signal, headers: { 'content-type': 'application/json' }, body: JSON.stringify({ prompt: text }) });
    if (!response.ok) { let data = {}; try { data = await response.json(); } catch {} throw Object.assign(apiError(data, response.status), { upgrade: data.upgrade }); }
    await readEvents(response, (event) => {
      if (event.type === 'progress') label.textContent = `${editing ? 'Modification' : 'Écriture'} du site… ${Math.max(1, Math.round(event.chars / 1024))} Ko`;
      else if (event.type === 'start' || (event.usage && event.type !== 'error')) { if (event.usage) { state.usage = event.usage; renderUsage(); } }
      if (event.type === 'done') result = event.site;
      else if (event.type === 'error') failure = event;
    });
  } catch (error) {
    failure = error.name === 'AbortError' ? { error: 'Création arrêtée.' } : { error: error.message, upgrade: error.upgrade };
  }
  state.streamController = null;
  state.busy = false;
  setMode('idle');
  item.classList.remove('pending');
  md.replaceChildren();
  if (result) {
    state.siteTarget = result;
    md.innerHTML = renderMarkdown(editing ? `C’est fait : **${result.title}** est à jour.` : `Votre site **${result.title}** est en ligne. Dites-moi ce qu’il faut changer : textes, couleurs, prix, horaires…`);
    md.append(siteCard(result));
    renderSiteTarget();
    loadSites().catch(() => {});
  } else {
    if (failure?.usage) state.usage = failure.usage;
    item.classList.add('error');
    md.textContent = failure?.error || 'La création a échoué. Réessayez.';
    if (failure?.upgrade) {
      const upgrade = Object.assign(document.createElement('button'), { type: 'button', className: 'pill-button is-gold', textContent: 'Passer à Pro' });
      upgrade.onclick = openUpgrade;
      md.append(document.createElement('br'), upgrade);
    }
    if (!$('#prompt').value) { $('#prompt').value = text; autoresize(); }
    userItem.classList.add('is-failed');
  }
  renderUsage();
  updateRoundAction();
}

async function loadSites() {
  if (!state.user) { state.sites = []; renderSites(); return; }
  const data = await api('/api/sites');
  state.sites = data.sites || [];
  state.siteLimit = data.limit || 1;
  if (data.domain) state.sitesDomain = data.domain;
  if (state.siteTarget) state.siteTarget = state.sites.find((s) => s.id === state.siteTarget.id) || null;
  renderSites();
  renderSiteTarget();
}
function renderSites() {
  const list = $('#site-list');
  list.replaceChildren();
  const count = $('#sites-count');
  count.hidden = !state.sites.length;
  count.textContent = String(state.sites.length);
  $('#sites-empty').hidden = state.sites.length > 0;
  $('#sites-empty-text').textContent = state.user ? 'Vous n’avez pas encore de site. Le premier est gratuit.' : 'Connectez-vous pour créer votre site. Le premier est gratuit.';
  $('#sites-new').hidden = !state.user || state.sites.length >= state.siteLimit && state.user.plan === 'pro';
  state.sites.forEach((site) => {
    const button = Object.assign(document.createElement('button'), { type: 'button', className: 'site-card' });
    const ico = Object.assign(document.createElement('span'), { className: 'site-card-icon' });
    ico.append(icon('globe'));
    const text = Object.assign(document.createElement('span'), { className: 'site-card-text' });
    text.append(Object.assign(document.createElement('strong'), { textContent: site.title }), Object.assign(document.createElement('small'), { textContent: site.url.replace(/^https:\/\//, '') }));
    if (site.status === 'suspendu') text.append(Object.assign(document.createElement('span'), { className: 'etat-suspendu', textContent: 'Suspendu' }));
    const chevron = icon('chevron'); chevron.classList.add('chevron');
    button.append(ico, text, chevron);
    button.onclick = () => openSite(site.id);
    list.append(button);
  });
}
function startNewSite() {
  if (!state.user) { setStatus('Connectez-vous pour créer votre site : c’est gratuit.', { timeout: 6000 }); openAuth(); return; }
  if (state.sites.length >= state.siteLimit) {
    if (state.user.plan !== 'pro') { setStatus('Le plan gratuit permet un site. Modifiez-le en discutant, ou passez à Pro pour en créer plus.', { timeout: 7000 }); openSite(state.sites[0].id); return; }
    setStatus('Vous avez atteint le nombre maximum de sites.', { timeout: 5000 }); return;
  }
  state.siteTarget = null;
  newConversation();
  setComposeMode('site');
}
let currentSite = null;
async function openSite(siteId) {
  const data = await api(`/api/sites/${siteId}/apercu`).catch((error) => { setStatus(error.message, { timeout: 5000 }); return null; });
  if (!data) return;
  currentSite = data.site;
  $('#site-title').textContent = data.site.title;
  $('#site-url').href = data.site.url;
  $('#site-url').textContent = data.site.url.replace(/^https:\/\//, '');
  $('#site-open').href = data.site.url;
  $('#site-frame').srcdoc = data.html;
  $('#site-slug').value = data.site.slug;
  $('#site-error').textContent = '';
  $('#site-undo').hidden = !data.versions;
  $('#site-edit').disabled = data.site.status !== 'actif';
  if (!$('#site-dialog').open) $('#site-dialog').showModal();
}
function editSite() {
  if (!currentSite) return;
  $('#site-dialog').close();
  state.siteTarget = currentSite;
  setMenu(false);
  showView('home');
  setComposeMode('site');
}
async function renameSite(event) {
  event.preventDefault();
  if (!currentSite) return;
  try {
    const data = await postJSON(`/api/sites/${currentSite.id}/adresse`, { slug: $('#site-slug').value.trim().toLowerCase() });
    await loadSites();
    await openSite(data.site.id);
    setStatus(`Nouvelle adresse : ${data.site.url.replace(/^https:\/\//, '')}`, { timeout: 6000 });
  } catch (error) { $('#site-error').textContent = error.message; }
}
async function undoSite() {
  if (!currentSite) return;
  try { await postJSON(`/api/sites/${currentSite.id}/annuler`, {}); await openSite(currentSite.id); setStatus('La version précédente est de retour.', { timeout: 4000 }); }
  catch (error) { $('#site-error').textContent = error.message; }
}
async function deleteSite() {
  if (!currentSite || !confirm(`Supprimer définitivement ${currentSite.url.replace(/^https:\/\//, '')} ?`)) return;
  try {
    await api(`/api/sites/${currentSite.id}`, { method: 'DELETE' });
    if (state.siteTarget?.id === currentSite.id) state.siteTarget = null;
    $('#site-dialog').close();
    currentSite = null;
    await loadSites();
    setStatus('Site supprimé.', { timeout: 4000 });
  } catch (error) { $('#site-error').textContent = error.message; }
}

async function loadCatalogue() {
  if (!state.catalogue) state.catalogue = (await api('/api/commandes/catalogue')).catalogue;
  return state.catalogue;
}
function offerPrice(prix, periode) {
  return Number.isInteger(prix) ? `${formatFCFA(prix)}${periode ? ` / ${periode}` : ''}` : 'Prix confirmé sur WhatsApp';
}
async function loadCommandes() {
  const catalogue = await loadCatalogue();
  $('#offer-grid').replaceChildren(...catalogue.map((offer) => {
    const card = Object.assign(document.createElement('button'), { type: 'button', className: 'offer-card' });
    const ico = Object.assign(document.createElement('span'), { className: 'offer-icon' });
    ico.append(icon(ORDER_TYPES[offer.type]?.icon || 'globe'));
    card.append(ico, Object.assign(document.createElement('strong'), { textContent: offer.titre }), Object.assign(document.createElement('small'), { textContent: offer.description }), Object.assign(document.createElement('span'), { className: 'offer-go', textContent: `${ORDER_TYPES[offer.type]?.go || 'Commander'} →` }));
    card.onclick = () => openOrder(offer.type);
    return card;
  }));
  state.orders = state.user ? (await api('/api/commandes')).commandes : [];
  const list = $('#order-list');
  list.replaceChildren(...state.orders.map((order) => {
    const row = Object.assign(document.createElement('div'), { className: 'row is-static order-row' });
    const text = Object.assign(document.createElement('span'), { className: 'row-text', textContent: order.libelle });
    const meta = document.createElement('small');
    meta.append(Object.assign(document.createElement('b'), { textContent: order.reference }), ` · ${relativeDay(order.createdAt)}${order.montant ? ` · ${formatFCFA(order.montant)}` : ''}`);
    text.append(meta);
    row.append(text, Object.assign(document.createElement('span'), { className: `order-status ${order.statut}`, textContent: ORDER_STATUS[order.statut] || order.statut }));
    return row;
  }));
  list.hidden = !state.orders.length;
  $('#orders-empty').hidden = state.orders.length > 0;
  $('#orders-empty').textContent = state.user ? 'Aucune commande pour le moment.' : 'Connectez-vous pour voir vos commandes.';
}
let orderType = 'domaine';
function updateOrderPrice() {
  const offer = state.catalogue?.find((o) => o.type === orderType);
  if (!offer) return;
  if (orderType === 'domaine') {
    const ext = offer.extensions.find((e) => e.id === $('#order-ext').value);
    $('#order-price').textContent = ext ? offerPrice(ext.prix, 'an') : '';
  } else {
    const formule = offer.formules.find((f) => f.id === $('#order-plan').value);
    $('#order-price').textContent = formule ? offerPrice(formule.prix, formule.periode) : '';
  }
}
async function openOrder(type, preset = {}) {
  if (!state.user) { setStatus('Connectez-vous pour passer commande.', { timeout: 5000 }); openAuth(); return; }
  let catalogue;
  try { catalogue = await loadCatalogue(); } catch (error) { setStatus(error.message, { timeout: 5000 }); return; }
  const offer = catalogue.find((o) => o.type === type);
  if (!offer) return;
  orderType = type;
  $('#order-title').textContent = offer.titre;
  $('#order-intro').textContent = offer.description;
  const domain = type === 'domaine';
  $('#order-name-label').hidden = !domain;
  $('#order-namecheap').hidden = !domain;
  $('#order-plan-label').hidden = domain;
  $('#order-existing-label').hidden = type !== 'hebergement' && type !== 'email';
  $('#order-site-label').hidden = !(domain || type === 'hebergement') || !state.sites.length;
  $('#order-ext').replaceChildren(...(offer.extensions || []).map((e) => Object.assign(document.createElement('option'), { value: e.id, textContent: e.id })));
  $('#order-plan').replaceChildren(...(offer.formules || []).map((f) => Object.assign(document.createElement('option'), { value: f.id, textContent: f.nom })));
  $('#order-site').replaceChildren(Object.assign(document.createElement('option'), { value: '', textContent: 'Aucun' }), ...state.sites.map((s) => Object.assign(document.createElement('option'), { value: s.id, textContent: `${s.title} (${s.slug})` })));
  $('#order-site').value = preset.site || '';
  $('#order-name').value = preset.site ? (state.sites.find((s) => s.id === preset.site)?.slug || '') : '';
  $('#order-name').required = domain;
  $('#order-error').textContent = '';
  $('#order-form').hidden = false;
  $('#order-done').hidden = true;
  $('#order-submit').disabled = false;
  updateOrderPrice();
  setMenu(false);
  $('#order-dialog').showModal();
}
async function submitOrder(event) {
  event.preventDefault();
  $('#order-error').textContent = '';
  $('#order-submit').disabled = true;
  try {
    const data = await postJSON('/api/commandes', { type: orderType, nom: $('#order-name').value.trim(), extension: $('#order-ext').value, formule: $('#order-plan').value, domaineExistant: $('#order-existing').value.trim(), site: $('#order-site').value, whatsapp: $('#order-whatsapp').value.trim(), note: $('#order-note').value.trim() });
    store.set('mande-whatsapp', $('#order-whatsapp').value.trim());
    const order = data.commande;
    $('#order-ref').textContent = order.reference;
    const pay = $('#order-pay');
    pay.replaceChildren();
    if (data.paiement && order.montant && order.type !== 'domaine') {
      const steps = document.createElement('ol'); steps.className = 'manual-steps';
      const first = document.createElement('li');
      first.append('Envoyez ', Object.assign(document.createElement('strong'), { textContent: formatFCFA(order.montant) }), ` au nom de ${data.paiement.nom} :`);
      const methods = document.createElement('div'); methods.className = 'manual-methods';
      data.paiement.moyens.forEach((m) => methods.append(Object.assign(document.createElement('p'), { textContent: `${m.nom} : ${m.valeur}` })));
      first.append(methods);
      const second = Object.assign(document.createElement('li'), { textContent: `Écrivez la référence ${order.reference} dans le motif si possible.` });
      const third = Object.assign(document.createElement('li'), { textContent: 'Envoyez la capture sur WhatsApp : nous lançons votre commande.' });
      steps.append(first, second, third);
      pay.append(steps);
    } else {
      pay.append(Object.assign(document.createElement('p'), { className: 'sheet-intro', textContent: order.montant ? `Nous vérifions que ce nom est libre, puis nous vous confirmons sur WhatsApp le paiement de ${formatFCFA(order.montant)}. Ne payez rien avant notre confirmation.` : 'Nous vérifions la disponibilité et vous envoyons le prix sur WhatsApp. Ne payez rien avant notre confirmation.' }));
    }
    const message = `Bonjour Minta Services, voici ma commande ${order.reference} : ${order.libelle}.`;
    $('#order-whatsapp-link').href = `https://wa.me/${data.whatsapp || WHATSAPP}?text=${encodeURIComponent(message)}`;
    $('#order-form').hidden = true;
    $('#order-done').hidden = false;
    if (document.body.dataset.view === 'commandes') loadCommandes().catch(() => {});
  } catch (error) { $('#order-error').textContent = error.message; }
  $('#order-submit').disabled = false;
}

let googleLoading = null;
function loadGoogleScript() {
  if (window.google?.accounts?.id) return Promise.resolve();
  if (!googleLoading) googleLoading = new Promise((resolve, reject) => {
    const script = Object.assign(document.createElement('script'), { src: 'https://accounts.google.com/gsi/client', async: true, defer: true });
    script.onload = resolve;
    script.onerror = () => { googleLoading = null; reject(new Error('Google ne répond pas.')); };
    document.head.append(script);
  });
  return googleLoading;
}
async function googleSignedIn(response) {
  try {
    const data = await postJSON('/api/auth', { action: 'google', credential: response.credential, ref: savedRef() });
    if (SUITE) { location.replace(SUITE); return; }
    state.user = data.user; state.usage = data.usage;
    if ($('#auth-dialog').open) $('#auth-dialog').close();
    renderUsage();
    await loadConversations();
    loadSites().catch(() => {});
    setStatus(`Bienvenue, ${displayName().split(' ')[0]}.`, { timeout: 4000 });
  } catch (error) { $('#auth-error').textContent = error.message; }
}
async function renderGoogleButton() {
  try {
    await loadGoogleScript();
    window.google.accounts.id.initialize({ client_id: state.googleClientId, callback: googleSignedIn, ux_mode: 'popup', context: 'signin', itp_support: true });
    const box = $('#google-button');
    box.replaceChildren();
    window.google.accounts.id.renderButton(box, { type: 'standard', theme: preferences.theme === 'dark' ? 'filled_black' : 'outline', size: 'large', text: 'continue_with', shape: 'pill', locale: 'fr', width: Math.min(360, box.clientWidth || 320) });
  } catch { $('#google-zone').hidden = true; }
}

function handleModeParam() {
  const params = new URLSearchParams(location.search);
  if (params.has('paiement')) return;
  const mode = params.get('mode');
  const ref = String(params.get('ref') || '').trim().toLowerCase();
  if (/^[a-z0-9]{4,16}$/.test(ref) && !savedRef()) store.set(REF_KEY, `${ref}.${Date.now()}`);
  const texte = String(params.get('texte') || '').trim().slice(0, 1500);
  if (!mode && !ref && !texte) return;
  history.replaceState(null, '', location.pathname);
  if (mode === 'site') setComposeMode('site', { focus: false });
  if (texte && (!mode || mode === 'site')) { const prompt = $('#prompt'); prompt.value = texte; prompt.dispatchEvent(new Event('input', { bubbles: true })); }
  if (['domaine', 'vps', 'hebergement', 'email'].includes(mode)) openOrder(mode).catch(() => {});
  if (mode === 'affiliation') showView('affiliation');
  if (mode === 'pro') openUpgrade();
}

$('#account-scrim').onclick = () => toggleAccountMenu(false);
document.addEventListener('keydown', (event) => { if (event.key === 'Escape') { toggleAccountMenu(false); toggleModeMenu(false); } });
$('#am-voice').onclick = () => { if (!state.voiceEnabled) return; preferences.voice = !preferences.voice; store.set('mande-voice', String(preferences.voice)); applyPreferences(); };
$('#am-theme').onclick = () => { preferences.theme = preferences.theme === 'dark' ? 'light' : 'dark'; store.set('mande-theme', preferences.theme); applyPreferences(); };
$('#am-lang').onclick = menuAction(() => { $$('#lang-choices [data-choice]').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.choice === preferences.language))); $('#lang-dialog').showModal(); });
$$('#lang-choices [data-choice]').forEach((b) => { b.onclick = () => { choisirLangue(b.dataset.choice); $('#lang-dialog').close(); }; });
$('#close-lang').onclick = () => $('#lang-dialog').close();
$('#am-sites').onclick = menuAction(() => showView('sites'));
$('#am-orders').onclick = menuAction(() => showView('commandes'));
$('#am-pro').onclick = menuAction(() => openUpgrade());
$('#am-affiliation').onclick = menuAction(() => showView('affiliation'));
$('#aff-get').onclick = () => showAffiliateLink();
$('#aff-copy').onclick = () => copyText($('#aff-url').value, null).then(() => setStatus('Lien copié.', { timeout: 2500 }));
$('#aff-payout').onsubmit = async (event) => {
  event.preventDefault();
  try { await postJSON('/api/parrainage/numero', { numero: $('#aff-numero').value }); setStatus('Numéro enregistré.', { timeout: 3000 }); }
  catch (error) { setStatus(error.message, { timeout: 5000 }); }
};
$('#am-notifs').onclick = menuAction(() => { if (news) openNews(); else setStatus('Aucune nouveauté pour le moment.', { timeout: 3000 }); });
function refreshSettingsGroups() {
  $$('.settings-group').forEach((group) => {
    const empty = ![...group.querySelectorAll('.list > *')].some((row) => !row.hidden);
    group.hidden = empty;
    const link = $(`.settings-nav a[href="#${group.id}"]`);
    if (link) link.hidden = empty;
  });
}
$$('.settings-nav a').forEach((link) => {
  link.addEventListener('click', (event) => {
    event.preventDefault();
    $$('.settings-nav a').forEach((other) => other.setAttribute('aria-current', String(other === link)));
    $(link.getAttribute('href'))?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  });
});
$('#am-api').onclick = menuAction(() => { location.href = '/api'; });
$('#am-settings').onclick = menuAction(() => showView('settings'));
$('#am-auth').onclick = menuAction(() => (state.user ? logout().catch((error) => setStatus(error.message, { timeout: 5000 })) : openAuth()));
$('#menu-search').onclick = () => {
  const box = $('#side-search');
  const open = box.hidden;
  box.hidden = !open;
  $('#menu-search').setAttribute('aria-expanded', String(open));
  if (open) $('#side-search-input').focus();
  else { $('#side-search-input').value = ''; state.search = ''; renderSideChats(); }
};
$('#side-search-input').oninput = (event) => { state.search = event.target.value; renderSideChats(); };
$('#mode-chip').onclick = (event) => { event.stopPropagation(); toggleModeMenu($('#mode-menu').hidden); };
$$('#mode-menu [data-mode]').forEach((b) => { b.onclick = () => { toggleModeMenu(false); if (b.dataset.mode === 'site' && !state.siteTarget && state.sites.length >= state.siteLimit) state.siteTarget = state.sites[0] || null; setComposeMode(b.dataset.mode); }; });
document.addEventListener('click', (event) => { if (!$('#mode-menu').hidden && !event.target.closest('#mode-menu, #mode-chip')) toggleModeMenu(false); });
$('#site-target-clear').onclick = () => { state.siteTarget = null; if (state.sites.length >= state.siteLimit) setComposeMode('chat'); else renderSiteTarget(); };
$$('[data-quick]').forEach((b) => { b.onclick = () => { const quick = b.dataset.quick; if (quick === 'site') { if (state.sites.length >= state.siteLimit && state.sites[0]) state.siteTarget = state.sites[0]; setComposeMode('site'); } else openOrder(quick); }; });
$('#sites-new').onclick = startNewSite;
$('#sites-empty-action').onclick = startNewSite;
$('#close-site').onclick = () => $('#site-dialog').close();
$('#site-dialog').addEventListener('close', () => { $('#site-frame').srcdoc = ''; });
$('#site-edit').onclick = editSite;
$('#site-share').onclick = () => currentSite && shareText(`${currentSite.title} : ${currentSite.url}`, $('#site-share'));
$('#site-domain').onclick = () => { const site = currentSite; $('#site-dialog').close(); if (site) openOrder('domaine', { site: site.id }); };
$('#site-undo').onclick = undoSite;
$('#site-delete').onclick = deleteSite;
$('#site-rename').onsubmit = renameSite;
$('#site-slug').oninput = (event) => { event.target.value = event.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ''); };
$('#order-form').onsubmit = submitOrder;
$('#order-ext').onchange = updateOrderPrice;
$('#order-plan').onchange = updateOrderPrice;
$('#order-name').oninput = (event) => { event.target.value = event.target.value.toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').replace(/[^a-z0-9.-]/g, ''); };
$('#order-whatsapp').value = store.get('mande-whatsapp', '');
$('#close-order').onclick = () => $('#order-dialog').close();
$('#order-close').onclick = () => $('#order-dialog').close();
setComposeMode('chat', { focus: false });

applyPreferences();
applyCapabilities();
renderMessages();
checkHealth().catch(() => {});
loadNews().catch(() => {});
handleLaunchAction().catch(() => {});
setupInstall().catch(() => {});
checkAuth().then(() => { loadSites().catch(() => {}); handleModeParam(); if (handleResetLink()) return; const params = new URLSearchParams(location.search); const vue = params.has('inscription') ? 'inscription' : params.has('connexion') ? 'connexion' : null; if (vue) { history.replaceState(null, '', location.pathname); if (!state.user) openAuth(vue); } }).then(handlePaymentReturn).then(handleDriveReturn).catch(() => setStatus('Impossible de joindre le serveur. Vérifiez votre connexion, puis rechargez la page.'));
if ('serviceWorker' in navigator) navigator.serviceWorker.register('/service-worker.js').catch(() => {});
