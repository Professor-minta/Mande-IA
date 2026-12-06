const { AGENTS } = require('./scene');

const AGENTS_CHAT = ['developpeur', 'donnees', 'sites', 'bambara', 'stratege', 'marketing', 'finance', 'formateur', 'agriculture', 'historien'];
const RESUMES = {
  developpeur: 'Code, Node.js, Python, Git, serveurs et aaPanel',
  donnees: 'Collecte bambara, jeux de données, entraîner une IA',
  sites: 'Sites vitrines, domaines, hébergement',
  bambara: 'Traductions et leçons bambara ↔ français',
  stratege: 'Idées de business et plans d’action',
  marketing: 'Pubs, slogans, publications réseaux',
  finance: 'Prix, budgets et calculs en FCFA',
  formateur: 'Minta Academy, cours et modules',
  agriculture: 'Cultures, élevage et saisons',
  historien: 'Histoire du Mali et de l’Afrique'
};

const modelePro = () => process.env.ANTHROPIC_PRO_MODEL || 'claude-sonnet-5-5';
const modeleRapide = () => process.env.ANTHROPIC_FAST_MODEL || '';

function agentConsigne(agent) {
  return [
    `Tu réponds maintenant comme l’agent ${agent.nom} de Mande-IA. Ton domaine : ${agent.role}.`,
    agent.code ? 'Donne des exemples de code complets et propres dans des blocs Markdown avec le langage indiqué, puis explique-les simplement, étape par étape, pour un jeune développeur africain. Pour un serveur, pense aaPanel, Nginx, PM2 et Node.js 20.' : '',
    agent.id === 'bambara' || agent.donnees ? 'Quand c’est utile, donne les mots ou phrases en bambara avec leur traduction en français, sous la forme : bambara — français.' : '',
    agent.donnees ? 'Ne donne jamais de prix inventé pour un jeu de données : parle d’ordre de grandeur.' : '',
    'Si la question sort de ton domaine, réponds quand même simplement et propose un autre agent.'
  ].filter(Boolean).join(' ');
}

function catalogueModeles({ ollama = false, pro = false } = {}) {
  const agents = AGENTS_CHAT.map((id) => AGENTS.find((a) => a.id === id)).filter(Boolean);
  return [
    {
      id: 'discussion',
      titre: 'Discussion',
      description: 'Mande-IA répond en bambara, en français ou en anglais.',
      modeles: [
        { id: 'mande-ia-v3', nom: 'Mande-IA v3', detail: 'Le plus complet, en bambara, français et anglais', defaut: true },
        { id: 'mande-ia-rapide', nom: 'Mande-IA Rapide', detail: 'Réponses courtes, idéal sur petit réseau' },
        { id: 'mande-ia-souverain', nom: 'Mande-IA v3 Souverain', detail: 'Notre modèle local, tout reste sur nos serveurs (texte seulement)', disponible: ollama },
        { id: 'mande-ia-pro', nom: 'Mande-IA Pro', detail: 'Raisonnement plus poussé, réponses longues', pro: true, verrouille: !pro }
      ].filter((m) => m.disponible !== false)
    },
    {
      id: 'agents',
      titre: 'Agents experts',
      description: 'Un spécialiste de Mande-IA répond directement.',
      modeles: agents.map((a) => ({ id: `agent:${a.id}`, nom: `Agent ${a.nom}`, detail: RESUMES[a.id] || a.role }))
    },
    {
      id: 'design',
      titre: 'Design',
      description: 'Mande-IA écrit et publie votre site, prêt en une minute.',
      modeles: [{ id: 'site', nom: 'Créateur de sites', detail: 'Site vitrine sur nom.mintaservices.com', mode: 'site' }]
    }
  ];
}

function reglagesModele(id, { pro = false } = {}) {
  const base = { id: 'mande-ia-v3', claude: null, maxTokens: 1500, consigne: '', localDabord: false };
  if (id === 'mande-ia-rapide') return { ...base, id, claude: modeleRapide() || null, maxTokens: 600, consigne: 'Réponds en 80 mots maximum, sans détour, avec l’essentiel seulement.' };
  if (id === 'mande-ia-souverain') return { ...base, id, localDabord: true };
  if (id === 'mande-ia-pro' && pro) return { ...base, id, claude: modelePro(), maxTokens: 4000, consigne: 'Prends le temps de raisonner : réponses complètes, structurées et précises quand le sujet le demande.' };
  if (typeof id === 'string' && id.startsWith('agent:')) {
    const agent = AGENTS.find((a) => a.id === id.slice(6) && AGENTS_CHAT.includes(a.id));
    if (agent) return { ...base, id, maxTokens: agent.code ? 3000 : 1800, consigne: agentConsigne(agent), indice: agent.id === 'donnees' ? 'données collecte entraîner bambara ' : agent.id === 'developpeur' ? 'développeur code serveur aaPanel ' : agent.id === 'sites' ? 'site vitrine domaine ' : '' };
  }
  return base;
}

module.exports = { catalogueModeles, reglagesModele };
