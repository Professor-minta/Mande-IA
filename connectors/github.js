const API = () => (process.env.GITHUB_API_URL || 'https://api.github.com').replace(/\/+$/, '');
const DEPOT = () => (process.env.GITHUB_SCENE_REPO || 'Professor-minta/Mande-IA').trim();
const CACHE_MS = 10 * 60 * 1000;
let cache = { at: 0, cle: '', valeur: null };

async function appel(chemin) {
  const headers = { 'user-agent': 'Mande-IA', accept: 'application/vnd.github+json', 'x-github-api-version': '2022-11-28' };
  if (process.env.GITHUB_TOKEN) headers.authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
  const response = await fetch(`${API()}${chemin}`, { signal: AbortSignal.timeout(8000), headers });
  if (!response.ok) throw new Error(`GitHub ${response.status}`);
  return response.json();
}

async function pointGithub() {
  const depot = DEPOT();
  if (!/^[\w.-]+\/[\w.-]+$/.test(depot)) return null;
  if (cache.cle === depot && Date.now() - cache.at < CACHE_MS && cache.valeur) return cache.valeur;
  const depuis = new Date(Date.now() - 7 * 86400000).toISOString();
  const [infos, commits, ouvertes, fermees] = await Promise.all([
    appel(`/repos/${depot}`),
    appel(`/repos/${depot}/commits?since=${encodeURIComponent(depuis)}&per_page=30`),
    appel(`/repos/${depot}/pulls?state=open&per_page=30`),
    appel(`/repos/${depot}/pulls?state=closed&sort=updated&direction=desc&per_page=30`)
  ]);
  const fusionnees = (fermees || []).filter((p) => p.merged_at && p.merged_at >= depuis);
  const valeur = {
    depot,
    lien: `https://github.com/${depot}`,
    etoiles: infos.stargazers_count,
    forks: infos.forks_count,
    langage: infos.language,
    dernier_push: infos.pushed_at,
    commits_7_jours: commits.length,
    derniers_commits: commits.slice(0, 6).map((c) => ({ message: String(c.commit?.message || '').split('\n')[0].slice(0, 120), quand: c.commit?.author?.date })),
    pr_ouvertes: ouvertes.length,
    pr_fusionnees_7_jours: fusionnees.length,
    dernieres_pr_fusionnees: fusionnees.slice(0, 5).map((p) => ({ numero: p.number, titre: String(p.title || '').slice(0, 120), quand: p.merged_at }))
  };
  cache = { at: Date.now(), cle: depot, valeur };
  return valeur;
}

module.exports = { pointGithub };
