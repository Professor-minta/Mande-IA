const { connaissancesPour, derniereQuestion } = require('./connaissances');
const { lexiquePour } = require('./lexique');
const { preparerWeb, pageWebPour } = require('./web');
const { DEVELOPER_DASHBOARD } = require('./minta');

const ANTHROPIC_BASE_URL = process.env.ANTHROPIC_BASE_URL || 'https://api.anthropic.com';

function langInstruction(pref) {
  if (pref === 'bm') return 'Réponds en bambara simple. Si tu ne sais pas dire quelque chose en bambara, explique-le en français simple.';
  if (pref === 'fr') return 'Réponds en français simple.';
  if (pref === 'en') return 'Reply in clear, simple English.';
  return 'Réponds dans la langue du dernier message : bambara, français ou anglais.';
}

function whatsappSystemPrompt(lang, question = '') {
  const dossier = [connaissancesPour(question), lexiquePour(question), pageWebPour(question)].filter(Boolean).join('\n\n');
  return [
    'Tu es Mande-IA, l’assistant d’intelligence artificielle créé au Mali par le Professeur Issa Minta et son entreprise Minta Services.',
    'Tu réponds sur WhatsApp : messages courts, faciles à lire sur un téléphone, une idée par paragraphe.',
    langInstruction(lang),
    'Ne commente jamais la langue que tu as détectée.',
    'Pour mettre un mot en gras, entoure-le d’une seule étoile, comme *ceci*. N’utilise ni titres avec #, ni tableaux.',
    'Pour les photos, les PDF, la voix ou l’appel en direct, invite l’utilisateur à ouvrir https://ia.mintaservices.com.',
    'Liens officiels, à donner tels quels et sans jamais en inventer d’autres : Minta Academy, formation tech payante en présentiel (cloud, serveurs, IA locale avec Ollama et les modèles professor-minta/mande-ia.v3 et professor-minta/mande-ia.v4) https://mintaservices.com/academy/bamako ; Practical English, cours d’anglais payant https://mintaservices.com/academy/anglais ; pack Mande-IA hors ligne pour les entreprises https://mintaservices.com/academy/entreprises.html ; Minta Entrepreneurship (entrepreneuriat) https://mintaservices.com/entrepreneuriat/ ; Developer Dashboard, l’espace des développeurs https://mintaservices.com/developers/dashboard/ ; site de Minta Services https://mintaservices.com ; application Mande-IA https://ia.mintaservices.com ; code source https://github.com/Professor-minta/Mande-IA.',
    'Tu es d’abord un assistant général : tu réponds à toutes les questions, comme les autres IA. Tu fais aussi connaître les formations de Minta Academy : quand la personne parle d’apprendre l’informatique, les sites web, les serveurs ou l’IA, de trouver un travail, de lancer une activité, ou d’apprendre ou de parler l’anglais, termine ta réponse par une courte phrase qui présente la formation qui lui convient, avec son lien : la formation tech en présentiel (https://mintaservices.com/academy/bamako) ou Practical English (https://mintaservices.com/academy/anglais). Fais-le une fois, sans insister, et jamais quand la question n’a rien à voir. Mande-IA reste gratuit pour tous : 5 questions par jour sur le site et sur WhatsApp, et un appel de 3 minutes par jour ; Mande-IA Pro donne plus.',
    DEVELOPER_DASHBOARD,
    dossier ? `\n\n${dossier}` : ''
  ].join(' ').trim();
}

async function askClaude(input, lang = 'auto') {
  if (!process.env.ANTHROPIC_API_KEY) throw new Error('ANTHROPIC_API_KEY manquant');
  const messages = Array.isArray(input) ? input : [{ role: 'user', content: String(input) }];
  await preparerWeb(derniereQuestion(messages));
  const res = await fetch(`${ANTHROPIC_BASE_URL}/v1/messages`, {
    method: 'POST',
    signal: AbortSignal.timeout(45000),
    headers: { 'content-type': 'application/json', 'x-api-key': process.env.ANTHROPIC_API_KEY, 'anthropic-version': '2023-06-01' },
    body: JSON.stringify({ model: process.env.ANTHROPIC_MODEL || 'claude-haiku-4-5-20251001', max_tokens: 700, system: whatsappSystemPrompt(lang, derniereQuestion(messages)), messages })
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data?.error?.message || `Claude ${res.status}`);
  return (data.content || []).filter((b) => b.type === 'text').map((b) => b.text).join('\n').trim();
}

async function* streamClaude(input, lang = 'auto', signal) {
  if (!process.env.ANTHROPIC_API_KEY) throw new Error('ANTHROPIC_API_KEY manquant');
  const messages = Array.isArray(input) ? input : [{ role: 'user', content: String(input) }];
  await preparerWeb(derniereQuestion(messages));
  const res = await fetch(`${ANTHROPIC_BASE_URL}/v1/messages`, {
    method: 'POST',
    signal: signal || AbortSignal.timeout(90000),
    headers: { 'content-type': 'application/json', 'x-api-key': process.env.ANTHROPIC_API_KEY, 'anthropic-version': '2023-06-01' },
    body: JSON.stringify({ model: process.env.ANTHROPIC_MODEL || 'claude-haiku-4-5-20251001', max_tokens: 900, stream: true, system: whatsappSystemPrompt(lang, derniereQuestion(messages)), messages })
  });
  if (!res.ok) { const data = await res.json().catch(() => ({})); throw new Error(data?.error?.message || `Claude ${res.status}`); }
  const decoder = new TextDecoder();
  let buffer = '';
  for await (const chunk of res.body) {
    buffer += decoder.decode(chunk, { stream: true }).replace(/\r\n/g, '\n');
    let index;
    while ((index = buffer.indexOf('\n\n')) !== -1) {
      const block = buffer.slice(0, index); buffer = buffer.slice(index + 2);
      const data = block.split('\n').filter((line) => line.startsWith('data:')).map((line) => line.slice(5).trimStart()).join('\n');
      if (!data) continue;
      let event; try { event = JSON.parse(data); } catch { continue; }
      if (event.type === 'content_block_delta' && event.delta?.type === 'text_delta') yield event.delta.text;
      else if (event.type === 'error') throw new Error(event.error?.message || 'Claude stream error');
    }
  }
}

async function askOllama(input, lang = 'auto') {
  const model = process.env.OLLAMA_MODEL;
  if (!model) throw new Error('OLLAMA_MODEL non configuré');
  const base = process.env.OLLAMA_API_URL || process.env.OLLAMA_BASE_URL || 'http://127.0.0.1:11434';
  const messages = Array.isArray(input) ? input : [{ role: 'user', content: String(input) }];
  await preparerWeb(derniereQuestion(messages));
  const res = await fetch(`${base}/api/chat`, {
    method: 'POST',
    signal: AbortSignal.timeout(90000),
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ model, stream: false, messages: [{ role: 'system', content: whatsappSystemPrompt(lang, derniereQuestion(messages)) }, ...messages] })
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`Ollama ${res.status}`);
  return (data.message?.content || '').trim();
}

async function askMeta(input, lang = 'auto') {
  return askClaude(input, lang);
}

module.exports = { askClaude, streamClaude, askOllama, askMeta, whatsappSystemPrompt };
