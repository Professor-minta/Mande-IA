const $ = (s) => document.querySelector(s);
const json = async (url, options = {}) => { const r = await fetch(url, { credentials: 'same-origin', ...options, headers: { 'Content-Type': 'application/json', ...(options.headers || {}) } }); const d = await r.json().catch(() => ({})); if (!r.ok) throw new Error(d.error?.message || d.error || 'Erreur.'); return d; };
const date = (iso) => iso ? new Date(iso).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' }) : 'jamais';

function afficherCles({ cles, quota, max }) {
  $('#quota').textContent = `Plan ${quota.plan === 'pro' ? 'Pro' : 'gratuit'} · ${quota.used} / ${quota.limit} requêtes aujourd'hui · ${cles.length} / ${max} clés`;
  const liste = $('#cles-liste'); liste.replaceChildren();
  for (const c of cles) {
    const li = document.createElement('li');
    const info = document.createElement('div');
    const nom = document.createElement('strong'); nom.textContent = c.name;
    const meta = document.createElement('small'); meta.textContent = `${c.prefix} · créée le ${date(c.created_at)} · utilisée ${c.last_used_at ? 'le ' + date(c.last_used_at) : 'jamais'}`;
    info.append(nom, meta);
    const b = document.createElement('button'); b.type = 'button'; b.textContent = 'Révoquer';
    b.onclick = async () => { if (!confirm(`Révoquer « ${c.name} » ? Les applications qui l'utilisent s'arrêteront.`)) return; await json(`/api/cles/${c.id}`, { method: 'DELETE' }).catch((e) => alert(e.message)); charger(); };
    li.append(info, b); liste.append(li);
  }
}

async function charger() {
  try { const d = await json('/api/cles'); $('#cles-invite').hidden = true; $('#cles-zone').hidden = false; afficherCles(d); }
  catch { $('#cles-invite').hidden = false; $('#cles-zone').hidden = true; }
}

$('#cle-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  try {
    const d = await json('/api/cles', { method: 'POST', body: JSON.stringify({ nom: $('#cle-nom').value }) });
    $('#cle-texte').textContent = d.cle; $('#cle-nouvelle').hidden = false; $('#essai-cle').value = d.cle; $('#cle-nom').value = '';
    charger();
  } catch (err) { alert(err.message); }
});
$('#cle-copier').addEventListener('click', async () => { await navigator.clipboard.writeText($('#cle-texte').textContent); $('#cle-copier').textContent = 'Copiée ✓'; setTimeout(() => { $('#cle-copier').textContent = 'Copier'; }, 1800); });

document.querySelectorAll('.tab').forEach((t) => t.addEventListener('click', () => {
  document.querySelectorAll('.tab').forEach((x) => x.classList.toggle('is-on', x === t));
  document.querySelectorAll('.panel').forEach((p) => { p.hidden = p.dataset.panel !== t.dataset.tab; });
}));

$('#essai').addEventListener('submit', async (e) => {
  e.preventDefault();
  const cle = $('#essai-cle').value.trim(); const sortie = $('#essai-sortie'); const etat = $('#essai-etat');
  if (!cle) { etat.textContent = 'Collez d’abord une clé.'; return; }
  sortie.textContent = ''; sortie.classList.add('ecrit'); $('#essai-go').disabled = true; etat.textContent = 'Mande-IA réfléchit…';
  try {
    const r = await fetch('/api/v1/chat/completions', { method: 'POST', headers: { Authorization: `Bearer ${cle}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ model: $('#essai-modele').value, stream: true, messages: [{ role: 'user', content: $('#essai-texte').value }] }) });
    if (!r.ok) { const d = await r.json().catch(() => ({})); throw new Error(d.error?.message || `Erreur ${r.status}`); }
    const reader = r.body.getReader(); const decoder = new TextDecoder(); let buffer = '';
    etat.textContent = 'Mande-IA écrit…';
    for (;;) {
      const { value, done } = await reader.read(); if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const blocs = buffer.split('\n\n'); buffer = blocs.pop();
      for (const b of blocs) {
        const data = b.replace(/^data: /, '').trim(); if (!data || data === '[DONE]') continue;
        const ev = JSON.parse(data); if (ev.error) throw new Error(ev.error.message);
        sortie.textContent += ev.choices?.[0]?.delta?.content || '';
      }
    }
    etat.textContent = 'Terminé.';
    charger();
  } catch (err) { etat.textContent = err.message; }
  finally { sortie.classList.remove('ecrit'); $('#essai-go').disabled = false; }
});

charger();
