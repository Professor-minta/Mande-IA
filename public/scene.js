(() => {
  const $ = (selector) => document.querySelector(selector);
  const SVG = 'http://www.w3.org/2000/svg';
  const CX = 500;
  const CY = 330;
  const LANGS = { auto: 'Automatique', fr: 'Français', bm: 'Bambara', en: 'Anglais' };
  const SERVICES = [
    ['live', 'Voix en direct'],
    ['claude', 'Agents spécialistes'],
    ['djelia', 'Lecture en bambara'],
    ['files', 'Photos et PDF'],
    ['whatsapp', 'WhatsApp'],
    ['ollama', 'IA locale hors ligne']
  ];

  const SPEC = 72;
  const state = { agents: [], nodes: new Map(), call: null, pro: false, count: 0, totalMs: 0, audioCtx: null, spec: [] };

  const svg = (tag, attrs = {}) => {
    const el = document.createElementNS(SVG, tag);
    for (const [key, value] of Object.entries(attrs)) el.setAttribute(key, value);
    return el;
  };
  const clock = (seconds) => { const s = Math.max(0, Math.floor(seconds)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
  const setState = (value, label) => { document.body.dataset.state = value; if (label) $('#status-text').textContent = label; };
  const notice = (text) => { $('#notice').textContent = text || ''; $('#notice').hidden = !text; };
  const masquer = (texte) => String(texte || '').replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, '•••@•••').replace(/\+?\d[\d \-.]{6,}\d/g, (m, offset, tout) => {
    if (m.replace(/\D/g, '').length < 8 || /^\d{4}[-./]\d{1,2}[-./]\d{1,2}/.test(m) || /^\s*(F\s?CFA|FCFA|francs|XOF)/i.test(tout.slice(offset + m.length, offset + m.length + 8))) return m;
    return '•• •• •• ••';
  });
  const heureCourte = (iso) => { try { return new Date(iso).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit', second: '2-digit' }); } catch { return ''; } };

  function textePreuve(p) {
    if (!p.relie) return `${p.source} : ${p.erreur ? 'lecture impossible' : 'non relié'}`;
    const parts = [p.source, `lu à ${heureCourte(p.lu_a)}`];
    if (p.sites?.length) parts.push(p.sites.join(', '));
    else if (p.elements) parts.push(`${p.elements} élément${p.elements > 1 ? 's' : ''} lu${p.elements > 1 ? 's' : ''}`);
    return parts.join(' · ');
  }

  function afficherBilan(bilan) {
    if (!bilan) return;
    const el = $('#journal-bilan');
    if (!el) return;
    el.textContent = `${bilan.en_attente} en attente · ${bilan.faites_aujourdhui} faites`;
    el.classList.toggle('is-attente', bilan.en_attente > 0);
  }

  const flash = { timer: 0 };
  function montrerPreuve(nom, preuves, brouillon) {
    if (!preuves?.length && !brouillon) return;
    const scene = document.querySelector('.stage');
    if (!scene) return;
    let box = document.querySelector('#preuve-flash');
    if (!box) { box = document.createElement('div'); box.id = 'preuve-flash'; box.className = 'preuve-flash'; box.setAttribute('aria-live', 'polite'); scene.append(box); }
    const titre = document.createElement('p');
    titre.className = 'preuve-flash-titre';
    titre.textContent = `Agent ${nom} · sources vérifiables`;
    const lignes = (preuves || []).map((p) => { const li = document.createElement('p'); li.className = p.relie ? 'is-reel' : 'is-absent'; li.textContent = masquer(textePreuve(p)); return li; });
    if (brouillon) { const li = document.createElement('p'); li.className = 'is-attente'; li.textContent = 'Brouillon en attente de votre approbation · rien n’est envoyé'; lignes.push(li); }
    box.replaceChildren(titre, ...lignes);
    document.dispatchEvent(new CustomEvent('scene:preuve', { detail: { agent: nom, lignes: [titre, ...lignes].map((l) => ({ texte: l.textContent, classe: l.className })) } }));
    box.classList.remove('is-on'); void box.offsetWidth; box.classList.add('is-on');
    clearTimeout(flash.timer);
    flash.timer = setTimeout(() => box.classList.remove('is-on'), 12000);
  }

  function ajouterPreuves(item, preuves) {
    if (!preuves?.length) return;
    const ul = document.createElement('ul');
    ul.className = 'log-preuves';
    preuves.forEach((p) => {
      const li = document.createElement('li');
      li.className = p.relie ? 'is-reel' : 'is-absent';
      li.textContent = masquer(textePreuve(p));
      ul.append(li);
    });
    item.append(ul);
  }

  function ajouterBrouillon(item, journalId, brouillon, statut) {
    const box = document.createElement('div');
    box.className = `log-brouillon is-${statut}`;
    const titre = document.createElement('p');
    titre.className = 'log-brouillon-titre';
    const corps = document.createElement('p');
    corps.className = 'log-brouillon-corps';
    corps.textContent = masquer(brouillon);
    const actions = document.createElement('div');
    actions.className = 'log-actions';
    const etiquette = { en_attente: 'Brouillon · en attente de votre approbation · rien n’est envoyé', approuve: 'Brouillon approuvé · copié', rejete: 'Brouillon rejeté' };
    titre.textContent = etiquette[statut] || etiquette.en_attente;
    const decider = async (decision) => {
      actions.querySelectorAll('button').forEach((b) => { b.disabled = true; });
      try {
        const response = await fetch(`/api/scene/journal/${encodeURIComponent(journalId)}`, { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ decision }) });
        const data = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(data.error || 'Décision non enregistrée.');
        if (decision === 'approuve' && data.brouillon) { try { await navigator.clipboard.writeText(data.brouillon); } catch {} }
        box.className = `log-brouillon is-${data.statut}`;
        titre.textContent = etiquette[data.statut];
        actions.remove();
        afficherBilan(data.bilan);
        document.dispatchEvent(new CustomEvent('scene:decision', { detail: { id: journalId, statut: data.statut } }));
      } catch (error) {
        notice(error.message);
        actions.querySelectorAll('button').forEach((b) => { b.disabled = false; });
      }
    };
    if (statut === 'en_attente' && journalId) {
      const oui = document.createElement('button');
      oui.type = 'button'; oui.className = 'log-ok'; oui.textContent = 'Approuver';
      oui.addEventListener('click', () => decider('approuve'));
      const non = document.createElement('button');
      non.type = 'button'; non.className = 'log-non'; non.textContent = 'Rejeter';
      non.addEventListener('click', () => decider('rejete'));
      actions.append(oui, non);
    }
    box.append(titre, corps);
    if (actions.childElementCount) box.append(actions);
    item.append(box);
  }

  function drawStrands() {
    const group = $('#strands');
    for (let i = 0; i < 40; i += 1) {
      const angle = (i / 40) * Math.PI * 2 + (i % 3) * 0.05;
      const r1 = 222 + (i % 4) * 6;
      const r2 = 420 + (i % 5) * 45;
      const bend = (i % 2 ? 1 : -1) * (30 + (i % 7) * 6);
      const x1 = CX + r1 * Math.cos(angle);
      const y1 = CY + r1 * Math.sin(angle) * 0.82;
      const x2 = CX + r2 * Math.cos(angle);
      const y2 = CY + r2 * Math.sin(angle) * 0.62;
      const mx = (x1 + x2) / 2 - Math.sin(angle) * bend;
      const my = (y1 + y2) / 2 + Math.cos(angle) * bend;
      group.append(svg('path', { d: `M${x1} ${y1}Q${mx} ${my} ${x2} ${y2}`, style: `animation-delay:${-(i % 9) * 0.6}s` }));
      group.append(svg('circle', { cx: x2, cy: y2, r: 1.8 }));
    }
  }

  function drawBars() {
    const group = $('#orb-bars');
    const heights = [0.36, 0.56, 0.8, 1, 0.8, 0.56, 0.36];
    const colors = ['#1fbf5b', '#1fbf5b', '#fcd116', '#fcd116', '#fcd116', '#e63b3f', '#e63b3f'];
    state.bars = heights.map((h, i) => {
      const height = 96 * h;
      const rect = svg('rect', { x: CX - 87 + i * 24, y: CY - height / 2, width: 14, height, rx: 7, fill: colors[i] });
      group.append(rect);
      return rect;
    });
  }

  // L'anneau de fréquences autour du logo : 72 traits qui suivent le micro (cyan) ou la voix de Mande-IA (or).
  function drawSpectrum() {
    const ticks = $('#ticks');
    for (let i = 0; i < 60; i += 1) {
      const a = (i / 60) * Math.PI * 2;
      const long = i % 5 === 0;
      ticks.append(svg('line', { x1: CX + 184 * Math.cos(a), y1: CY + 184 * Math.sin(a), x2: CX + (long ? 194 : 189) * Math.cos(a), y2: CY + (long ? 194 : 189) * Math.sin(a), class: long ? 'is-long' : '' }));
    }
    const group = $('#spectrum');
    for (let i = 0; i < SPEC; i += 1) {
      const a = (i / SPEC) * Math.PI * 2 - Math.PI / 2;
      const line = svg('line', { x1: CX + 132 * Math.cos(a), y1: CY + 132 * Math.sin(a), x2: CX + 137 * Math.cos(a), y2: CY + 137 * Math.sin(a) });
      group.append(line);
      state.spec.push({ line, cos: Math.cos(a), sin: Math.sin(a) });
    }
  }
  function paintSpectrum(m, gain) {
    if (m) m.analyser.getByteFrequencyData(m.freq);
    state.spec.forEach((s, i) => {
      const k = i < SPEC / 2 ? i : SPEC - 1 - i;
      const v = m ? (m.freq[2 + Math.floor(k * 2.4)] / 255) * gain : 0;
      const r = 137 + Math.min(1, v) * 27;
      s.line.setAttribute('x2', CX + r * s.cos);
      s.line.setAttribute('y2', CY + r * s.sin);
    });
  }
  function paintWave(m, color) {
    const canvas = $('#wave');
    const c = canvas.getContext('2d');
    const { width: w, height: h } = canvas;
    c.clearRect(0, 0, w, h);
    c.strokeStyle = 'rgba(34, 211, 230, .14)';
    c.lineWidth = 1;
    c.beginPath(); c.moveTo(0, h / 2); c.lineTo(w, h / 2); c.stroke();
    if (!m) return;
    c.strokeStyle = color;
    c.lineWidth = 2.5;
    c.beginPath();
    const step = m.data.length / w;
    for (let x = 0; x < w; x += 2) {
      const y = h / 2 + ((m.data[Math.floor(x * step)] - 128) / 128) * h * 1.6;
      if (x) c.lineTo(x, Math.max(2, Math.min(h - 2, y))); else c.moveTo(x, y);
    }
    c.stroke();
  }
  function paintVitals(mic, ai, pending) {
    const pct = (v) => `${Math.round(Math.min(1, v) * 100)}`;
    $('#vu-mic').style.width = `${pct(mic)}%`; $('#vu-mic-val').textContent = pct(mic);
    $('#vu-ai').style.width = `${pct(ai)}%`; $('#vu-ai-val').textContent = pct(ai);
    const total = state.agents.length || 1;
    $('#vu-agents').style.width = `${Math.min(100, (pending / total) * 100)}%`; $('#vu-agents-val').textContent = String(pending);
  }

  function drawAgents(agents) {
    const links = $('#links');
    const nodes = $('#nodes');
    links.replaceChildren();
    nodes.replaceChildren();
    state.nodes.clear();
    agents.forEach((agent, i) => {
      const angle = ((-90 + 180 / agents.length + (i * 360) / agents.length) * Math.PI) / 180;
      const cos = Math.cos(angle);
      const sin = Math.sin(angle);
      const x = CX + 352 * cos;
      const y = CY + 238 * sin;
      const sx = CX + 128 * cos;
      const sy = CY + 128 * sin;
      const ex = x - 31 * cos;
      const ey = y - 31 * sin;
      const bend = i % 2 ? 26 : -26;
      const mx = (sx + ex) / 2 - sin * bend;
      const my = (sy + ey) / 2 + cos * bend;
      const link = svg('path', { class: 'link', d: `M${sx} ${sy}Q${mx} ${my} ${ex} ${ey}` });
      links.append(link);
      const node = svg('g', { class: 'node' });
      const right = cos >= 0;
      const tx = right ? x + 38 : x - 38;
      const anchor = right ? 'start' : 'end';
      node.append(svg('circle', { class: 'halo', cx: x, cy: y, r: 30 }));
      node.append(svg('circle', { class: 'core', cx: x, cy: y, r: 27 }));
      if (window.sceneTetes) node.append(window.sceneTetes.creerSvg(agent.id, x, y, 25));
      const name = svg('text', { class: 'name', x: tx, y: y + 3, 'text-anchor': anchor });
      name.textContent = agent.nom;
      const status = svg('text', { class: 'state', x: tx, y: y + 27, 'text-anchor': anchor });
      status.textContent = 'prêt';
      node.append(name, status);
      nodes.append(node);
      state.nodes.set(agent.id, { node, link, status, timer: 0 });
    });
  }

  function markAgent(id, mode, text) {
    const entry = state.nodes.get(id);
    if (!entry) return;
    clearTimeout(entry.timer);
    for (const el of [entry.node, entry.link]) el.classList.remove('is-working', 'is-speaking', 'is-done', 'is-error');
    if (mode) { entry.node.classList.add(`is-${mode}`); entry.link.classList.add(`is-${mode}`); }
    entry.status.textContent = text || 'prêt';
    document.dispatchEvent(new CustomEvent('scene:agent', { detail: { id, mode, text: text || 'prêt' } }));
    if (mode === 'done' || mode === 'error') entry.timer = setTimeout(() => markAgent(id, null), 9000);
  }

  function logEntry(agent, demande) {
    $('#log-empty').hidden = true;
    const item = document.createElement('li');
    item.className = 'is-working';
    const head = document.createElement('div');
    head.className = 'log-head';
    const name = document.createElement('strong');
    name.textContent = agent.nom;
    const meta = document.createElement('span');
    meta.textContent = new Date().toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
    head.append(name, meta);
    const ask = document.createElement('p');
    ask.className = 'log-ask';
    ask.textContent = masquer(demande);
    const answer = document.createElement('p');
    answer.className = 'log-answer';
    answer.textContent = 'Au travail…';
    item.append(head, ask, answer);
    $('#log').prepend(item);
    document.dispatchEvent(new CustomEvent('scene:log', { detail: { id: agent.id, nom: agent.nom, demande } }));
    return { item, meta, answer };
  }

  const defile = { raf: 0, timer: 0 };
  function stopDefile() {
    cancelAnimationFrame(defile.raf);
    clearTimeout(defile.timer);
    defile.raf = 0;
  }
  function defiler(item) {
    stopDefile();
    const log = $('#log');
    log.scrollTop = 0;
    defile.timer = setTimeout(() => {
      let position = log.scrollTop;
      let avant = performance.now();
      const pas = (instant) => {
        const fin = Math.min(item.offsetTop + item.offsetHeight - log.clientHeight, log.scrollHeight - log.clientHeight);
        if (position >= fin) return;
        position = Math.min(fin, position + (instant - avant) * 0.016);
        avant = instant;
        log.scrollTop = position;
        defile.raf = requestAnimationFrame(pas);
      };
      defile.raf = requestAnimationFrame(pas);
    }, 3000);
  }

  function montrer(element, texte, fin = true) {
    if (fin && texte && texte !== '…') document.dispatchEvent(new CustomEvent('scene:dit', { detail: { qui: element.id === 'said-ai' ? 'ia' : 'vous', texte } }));
    if (element.id === 'said-ai' && !fin) document.dispatchEvent(new CustomEvent('scene:dit-debut'));
    const st = window.sceneSousTitres;
    if (st && element.id === 'said-ai') st.ia(texte, fin);
    else if (st && element.id === 'said-user') st.utilisateur(texte, fin);
    else element.textContent = texte;
  }

  function updateStats() {
    $('#stat-count').textContent = String(state.count);
    $('#stat-avg').textContent = state.count ? `${(state.totalMs / state.count / 1000).toFixed(1).replace('.', ',')} s` : '–';
  }

  function tickClock() {
    const now = new Date();
    $('#clock').textContent = now.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit', second: '2-digit', timeZone: 'Africa/Bamako' });
    $('#date').textContent = now.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'Africa/Bamako' });
  }

  async function loadServices() {
    try {
      const health = await (await fetch('/api/health')).json();
      $('#services').replaceChildren(...SERVICES.map(([key, label]) => {
        const li = document.createElement('li');
        li.className = health[key] ? 'on' : 'off';
        li.textContent = health[key] ? label : `${label} · non branché`;
        return li;
      }));
    } catch { $('#services').replaceChildren(); }
  }

  async function loadAccount() {
    try {
      const response = await fetch('/api/auth', { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action: 'check' }) });
      const data = await response.json();
      state.pro = data.user?.plan === 'pro';
      if (!data.user) notice('Mode scène : connectez-vous avec votre compte Pro sur ia.mintaservices.com, puis rechargez cette page.');
      else if (!state.pro) notice('Mode scène : ce compte n’est pas Pro. Activez Pro pour lancer la démonstration.');
    } catch { notice('Le serveur ne répond pas. Vérifiez la connexion internet.'); }
  }

  function audioContext() {
    if (!state.audioCtx) { const Ctx = window.AudioContext || window.webkitAudioContext; if (Ctx) state.audioCtx = new Ctx(); }
    if (state.audioCtx?.state === 'suspended') state.audioCtx.resume().catch(() => {});
    return state.audioCtx;
  }
  function meter(stream) {
    const ctx = audioContext();
    if (!ctx) return null;
    try {
      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 512;
      analyser.smoothingTimeConstant = 0.78;
      source.connect(analyser);
      return { source, analyser, data: new Uint8Array(analyser.fftSize), freq: new Uint8Array(analyser.frequencyBinCount) };
    } catch { return null; }
  }
  function level(m) {
    if (!m) return 0;
    m.analyser.getByteTimeDomainData(m.data);
    let sum = 0;
    for (let i = 0; i < m.data.length; i += 1) { const v = (m.data[i] - 128) / 128; sum += v * v; }
    return Math.min(1, Math.sqrt(sum / m.data.length) * 5);
  }

  window.sceneSon = { jauge: meter, niveau: level };

  function animate(call) {
    let lastAi = 0;
    let label = '';
    let source = null;
    const tick = () => {
      if (state.call !== call) return;
      const parole = window.sceneVoix?.parole();
      const chef = level(call.aiMeter);
      if (chef > 0.06) call.derniereVoix = Date.now();
      const ai = Math.max(chef, parole?.niveau || 0);
      window.sceneParole = parole ? { id: parole.id, niveau: parole.niveau } : null;
      const mic = call.muted ? 0 : level(call.micMeter);
      if (ai > 0.06) lastAi = Date.now();
      const value = Math.max(ai, mic * 0.8);
      window.sceneNiveau = value;
      window.sceneNiveauIA = chef;
      $('#orb').style.transform = `scale(${1 + value * 0.07})`;
      state.bars.forEach((bar, i) => { bar.style.transform = `scaleY(${0.5 + value * (0.5 + ((i * 37) % 10) / 14)})`; });
      const working = call.pending > 0;
      const speaking = Boolean(parole) || Date.now() - lastAi < 450;
      const nomAgent = parole ? state.agents.find((a) => a.id === parole.id)?.nom : '';
      if (!parole && call.nomAgent) quiParle('Mande-IA');
      call.nomAgent = nomAgent;
      const next = nomAgent ? `${nomAgent.toUpperCase()} PARLE` : working ? 'L’IA RÉFLÉCHIT' : speaking ? 'MANDE-IA PARLE' : call.muted ? 'MICRO COUPÉ' : 'ÉCOUTE EN COURS';
      if (next !== label) { label = next; $('#orb-label').textContent = next; document.body.dataset.voice = nomAgent ? 'ai' : working ? 'think' : speaking ? 'ai' : 'mic'; document.body.dataset.agent = nomAgent || ''; $('#wave-source').textContent = speaking ? nomAgent || 'Mande-IA' : call.muted ? 'micro coupé' : 'micro'; }
      source = speaking ? parole?.jauge || call.aiMeter : call.muted ? null : call.micMeter;
      paintSpectrum(source, speaking ? 1.5 : 1.9);
      paintWave(source, speaking ? '#fcd116' : '#22d3e6');
      paintVitals(mic, ai, call.pending || 0);
      call.frame = requestAnimationFrame(tick);
    };
    tick();
  }

  // Après une reprise, OpenAI ne connaît plus les demandes d'outils de l'ancienne liaison : leur résultat est transmis en message.
  function adapter(call, payload) {
    if (payload.item?.type !== 'function_call_output' || !call.anciens?.has(payload.item.call_id)) return payload;
    return { type: 'conversation.item.create', item: { type: 'message', role: 'system', content: [{ type: 'input_text', text: `Résultat de la demande faite avant la coupure : ${payload.item.output}` }] } };
  }
  function send(call, payload) {
    if (call.file) { if (['conversation.item.create', 'response.create'].includes(payload.type)) call.file.push(payload); return; }
    if (call.channel?.readyState === 'open') call.channel.send(JSON.stringify(adapter(call, payload)));
  }
  function viderFile(call) {
    const file = call.file || [];
    call.file = null;
    file.filter((p) => p.type !== 'response.create').forEach((p) => send(call, p));
    const reponse = file.findLast((p) => p.type === 'response.create');
    if (reponse) send(call, reponse);
  }

  const AGENTS_PRIVES = new Set(['courrier', 'reseaux']);
  const ALIAS_AGENTS = { gmail: 'courrier', email: 'courrier', emails: 'courrier', mail: 'courrier', mails: 'courrier', courriel: 'courrier', courriels: 'courrier', messagerie: 'courrier', boite: 'courrier', meta: 'reseaux', facebook: 'reseaux', instagram: 'reseaux', messenger: 'reseaux', whatsapp: 'reseaux', social: 'reseaux', reseau: 'reseaux', pubs: 'reseaux', publicites: 'reseaux', paiements: 'caisse', paiement: 'caisse', ventes: 'caisse', argent: 'caisse', recherche: 'chercheur', web: 'chercheur', historien: 'chercheur', strategie: 'stratege', redacteur: 'editeur', marketing: 'editeur', formation: 'formateur', academy: 'formateur', code: 'developpeur', dev: 'developpeur', github: 'developpeur', site: 'sites', sitesweb: 'sites', data: 'donnees', bamanankan: 'bambara' };
  function idAgent(valeur) {
    const brut = String(valeur || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/^agent\s+/, '').replace(/[^a-z]/g, '');
    if (state.agents.some((a) => a.id === brut)) return brut;
    if (ALIAS_AGENTS[brut]) return ALIAS_AGENTS[brut];
    const parNom = state.agents.find((a) => String(a.nom).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z]/g, '') === brut);
    return parNom ? parNom.id : brut;
  }

  const aDire = (texte) => masquer(texte).replace(/•••@•••/g, 'une adresse masquée').replace(/\b(au|du|le)(\s+)•• •• •• ••/gi, '$1$2numéro masqué').replace(/•• •• •• ••/g, 'un numéro masqué');

  const ANNONCES = { courrier: 'J’ouvre la boîte Gmail.', reseaux: 'Je regarde les réseaux.', caisse: 'Je vérifie la caisse.', chercheur: 'Je cherche tout de suite.' };

  function donnerLaParole(call, agent, demande) {
    const parole = { travail: true, surDebut: null };
    let reponse = null;
    parole.montrer = (detail) => {
      reponse = { id: agent.id, nom: agent.nom, demande, ...detail };
      document.dispatchEvent(new CustomEvent('scene:reponse', { detail: reponse }));
    };
    let dit = '';
    const precedent = call.tourAgent || Promise.resolve();
    let liberer;
    call.tourAgent = new Promise((resolve) => { liberer = resolve; });
    parole.tour = window.sceneVoix.prendreLaParole(agent.id, {
      avantDeParler: async () => {
        await precedent;
        const limite = Date.now() + 20000;
        while (state.call === call && !parole.tour.coupe() && Date.now() < limite && (call.personneParle || Date.now() - (call.derniereVoix || 0) < 350)) await new Promise((resolve) => { setTimeout(resolve, 60); });
      },
      surDebut: () => { parole.surDebut?.(); markAgent(agent.id, 'speaking', 'parle…'); document.body.dataset.agent = agent.nom; quiParle(agent.nom); window.sceneSousTitres?.iaVider(); if (reponse) parole.montrer(reponse); },
      surPhrase: (phrase) => { dit = `${dit} ${phrase}`.trim(); montrer($('#said-ai'), dit, false); },
      surFin: (coupe) => { liberer(); if (dit) { if (coupe) window.sceneSousTitres?.iaVider(); else window.sceneSousTitres?.iaFin(); document.dispatchEvent(new CustomEvent('scene:dit', { detail: { qui: 'ia', texte: `${agent.nom} : ${dit}` } })); } }
    });
    return parole;
  }

  function quiParle(nom) {
    const etiquette = document.querySelector('.line-ai .who');
    if (etiquette) etiquette.lastChild.textContent = nom;
  }

  // Lit la réponse de l'agent phrase par phrase (SSE), pendant qu'il l'écrit.
  async function demanderAgent(corps, surPhrase) {
    const response = await fetch('/api/scene/agent', { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ...corps, flux: true }) });
    if (!response.ok || !response.body) { const data = await response.json().catch(() => ({})); throw new Error(data.error || 'Cet agent ne répond pas.'); }
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let tampon = '';
    let resultat = null;
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      tampon += decoder.decode(value, { stream: true });
      let i;
      while ((i = tampon.indexOf('\n\n')) !== -1) {
        const ligne = tampon.slice(0, i).trim();
        tampon = tampon.slice(i + 2);
        if (!ligne.startsWith('data:')) continue;
        const ev = JSON.parse(ligne.slice(5));
        if (ev.type === 'phrase') surPhrase(ev.texte);
        else if (ev.type === 'fin') resultat = ev;
        else if (ev.type === 'erreur') throw new Error(ev.error);
      }
    }
    if (!resultat) throw new Error('La réponse de cet agent a été interrompue.');
    return resultat;
  }

  async function runAgent(call, callId, rawArgs) {
    call.handled = call.handled || new Set();
    if (call.handled.has(callId)) return;
    call.handled.add(callId);
    let args = {};
    try { args = JSON.parse(rawArgs || '{}'); } catch {}
    const cle = idAgent(args.agent);
    const agent = state.agents.find((a) => a.id === cle);
    const demande = String(args.demande || args.question || args.tache || '').trim() || String($('#said-user')?.textContent || '').trim();
    if (!agent || !demande) {
      const raison = !agent && AGENTS_PRIVES.has(cle)
        ? 'Cet agent est réservé au compte du Professeur. La personne est connectée avec un autre compte : dis-lui de se reconnecter avec son adresse de propriétaire.'
        : !agent ? `Agent inconnu. Agents disponibles : ${state.agents.map((a) => a.id).join(', ')}. Rappelle consulter_agent avec l’un d’eux.` : 'Demande vide. Rappelle consulter_agent avec la demande précise de la personne.';
      send(call, { type: 'conversation.item.create', item: { type: 'function_call_output', call_id: callId, output: JSON.stringify({ erreur: raison }) } });
      send(call, { type: 'response.create' });
      return;
    }
    call.pending += 1;
    call.enCours = (call.enCours || 0) + 1;
    setState('working', 'Agents au travail');
    markAgent(agent.id, 'working', 'au travail…');
    const log = logEntry(agent, demande);
    let output;
    let aParle = false;
    const parole = donnerLaParole(call, agent, demande);
    const finTravail = () => { if (!parole.travail) return; parole.travail = false; call.pending -= 1; if (state.call === call && !call.pending) setState('live', 'En direct'); };
    parole.surDebut = finTravail;
    try {
      let ecrit = '';
      if (agent.preuve && $('#lang').value !== 'bm') parole.tour.ajouter($('#lang').value === 'en' ? 'I’m checking now.' : ANNONCES[agent.id] || 'Je regarde tout de suite.');
      const data = await demanderAgent({ agent: agent.id, demande, langue: $('#lang').value }, (phrase) => {
        ecrit = `${ecrit} ${phrase}`.trim();
        log.answer.textContent = masquer(ecrit);
        parole.montrer({ texte: log.answer.textContent, duree: 'répond…', partiel: true });
        parole.tour.ajouter(aDire(phrase));
      });
      if (data.brouillon) parole.tour.ajouter($('#lang').value === 'en' ? 'The draft is waiting for your approval. Nothing has been sent.' : 'Le brouillon attend votre approbation, rien n’est envoyé.');
      state.count += 1;
      state.totalMs += data.ms || 0;
      updateStats();
      const seconds = `${((data.ms || 0) / 1000).toFixed(1).replace('.', ',')} s`;
      if (parole.travail) markAgent(agent.id, 'done', `répondu en ${seconds}`);
      log.item.className = '';
      log.meta.textContent = seconds;
      log.answer.textContent = masquer(data.code ? `${data.texte}\n\n[code affiché à l’écran]` : data.texte);
      parole.montrer({ texte: log.answer.textContent, duree: `répondu en ${seconds}` });
      ajouterPreuves(log.item, data.preuves);
      const immersif = window.sceneImmersif?.actif?.();
      if (immersif) montrerPreuve(agent.nom, data.preuves, data.brouillon);
      if (data.brouillon) ajouterBrouillon(log.item, data.journal?.id, data.brouillon, data.journal?.statut || 'en_attente');
      afficherBilan(data.bilan);
      defiler(log.item);
      output = { agent: agent.nom, reponse: data.texte };
      if (data.preuves?.length) output.sources = data.preuves.map((p) => ({ source: p.source, relie: p.relie, lu_a: p.lu_a, sites: p.sites }));
      if (data.brouillon) { output.brouillon_en_attente = true; output.consigne = 'Un brouillon s’affiche dans le journal : ne le lis pas en entier, dis en une phrase ce qu’il contient et qu’il attend l’approbation du Professeur, rien n’est envoyé.'; }
      if (data.bilan) output.journal = `${data.bilan.faites_aujourdhui} tâches faites aujourd’hui, ${data.bilan.en_attente} brouillon(s) en attente d’approbation`;
      if (data.code) { window.sceneProjection?.code(`Agent ${agent.nom} · ${data.langage || 'code'}`, data.code, data.langage); output.code_affiche_a_l_ecran = true; output.consigne = 'Le code est affiché à l’écran : ne le lis pas, dis en une phrase ce qu’il fait.'; }
      if (agent.id === 'donnees') window.sceneProjection?.donnees(data.stats || null, data.texte);
      aParle = await parole.tour.terminer();
      if (!immersif) montrerPreuve(agent.nom, data.preuves, data.brouillon);
      if (aParle) markAgent(agent.id, 'done', `répondu en ${seconds}`);
      parole.interrompu = parole.tour.coupe();
      if (parole.interrompu) output.consigne = `La personne a interrompu les agents${aParle ? '' : ` avant que l’agent ${agent.nom} parle`} : réponds seulement à ce qu’elle vient de dire, et ne donne cette réponse que si elle la redemande.`;
      else if (aParle) {
        output.deja_dit_a_voix_haute = true;
        output.consigne = `L’agent ${agent.nom} vient de dire cette réponse lui-même à voix haute : ne la répète pas et ne la résume pas. S’il reste un autre agent à consulter pour cette demande, appelle-le tout de suite. Sinon, dis une seule phrase de moins de huit mots pour proposer la suite.`;
      }
    } catch (error) {
      parole.tour.abandonner();
      markAgent(agent.id, 'error', 'indisponible');
      log.item.className = 'is-error';
      log.answer.textContent = error.message;
      document.dispatchEvent(new CustomEvent('scene:reponse', { detail: { id: agent.id, nom: agent.nom, texte: error.message, erreur: true } }));
      output = { agent: agent.nom, erreur: error.message, consigne: 'Dis simplement que cet agent ne répond pas pour le moment, et propose de réessayer.' };
    }
    finTravail();
    call.enCours -= 1;
    if (state.call !== call) return;
    send(call, { type: 'conversation.item.create', item: { type: 'function_call_output', call_id: callId, output: JSON.stringify(output) } });
    if (!call.enCours && !parole.interrompu) send(call, { type: 'response.create' });
  }

  async function runDrive(call, callId, rawArgs) {
    call.handled = call.handled || new Set();
    if (call.handled.has(callId)) return;
    call.handled.add(callId);
    let args = {};
    try { args = JSON.parse(rawArgs || '{}'); } catch {}
    const titre = String(args.titre || 'Document Mande-IA').trim();
    const log = logEntry({ id: 'drive', nom: 'Google Drive' }, `Enregistrer « ${titre.slice(0, 80)} »`);
    let output;
    try {
      const response = await fetch('/api/drive/enregistrer', { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ titre, contenu: args.contenu }) });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || 'L’enregistrement dans le Drive a échoué.');
      log.item.className = '';
      log.meta.textContent = 'enregistré';
      log.answer.textContent = `Document « ${data.titre} » ajouté au Drive.`;
      output = { enregistre: true, titre: data.titre };
    } catch (error) {
      log.item.className = 'is-error';
      log.answer.textContent = error.message;
      output = { enregistre: false, erreur: error.message, consigne: 'Dis simplement que l’enregistrement dans le Drive n’a pas marché.' };
    }
    if (state.call !== call) return;
    send(call, { type: 'conversation.item.create', item: { type: 'function_call_output', call_id: callId, output: JSON.stringify(output) } });
    send(call, { type: 'response.create' });
  }

  async function runDriveLire(call, callId, rawArgs) {
    call.handled = call.handled || new Set();
    if (call.handled.has(callId)) return;
    call.handled.add(callId);
    let args = {};
    try { args = JSON.parse(rawArgs || '{}'); } catch {}
    const titre = String(args.titre || '').trim();
    const log = logEntry({ id: 'drive', nom: 'Google Drive' }, titre ? `Lire « ${titre.slice(0, 80)} »` : 'Voir les documents du Drive');
    let output;
    try {
      const response = await fetch('/api/drive/consulter', { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ titre }) });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || 'La lecture du Drive a échoué.');
      log.item.className = '';
      log.meta.textContent = 'lu';
      if (data.texte !== undefined) {
        log.answer.textContent = `« ${data.titre} »\n\n${data.texte.slice(0, 1500)}${data.coupe || data.texte.length > 1500 ? '…' : ''}`;
        defiler(log.item);
      }
      else if (data.documents?.length) log.answer.textContent = `${data.documents.length} document${data.documents.length > 1 ? 's' : ''} : ${data.documents.slice(0, 5).map((d) => d.titre).join(', ')}`;
      else log.answer.textContent = 'Le dossier est encore vide.';
      output = data;
    } catch (error) {
      log.item.className = 'is-error';
      log.answer.textContent = error.message;
      output = { erreur: error.message, consigne: 'Dis simplement que la lecture du Drive n’a pas marché.' };
    }
    if (state.call !== call) return;
    send(call, { type: 'conversation.item.create', item: { type: 'function_call_output', call_id: callId, output: JSON.stringify(output) } });
    send(call, { type: 'response.create' });
  }

  async function runGmail(call, callId, rawArgs) {
    call.handled = call.handled || new Set();
    if (call.handled.has(callId)) return;
    call.handled.add(callId);
    let args = {};
    try { args = JSON.parse(rawArgs || '{}'); } catch {}
    const recherche = String(args.recherche || '').trim();
    const id = String(args.id || '').trim();
    const log = logEntry({ id: 'gmail', nom: 'Gmail' }, id ? 'Lire un e-mail' : recherche ? `Chercher « ${recherche.slice(0, 60)} »` : 'Voir les nouveaux e-mails');
    let output;
    try {
      const response = await fetch('/api/gmail/consulter', { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ recherche, id }) });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || 'La lecture de Gmail a échoué.');
      log.item.className = '';
      log.meta.textContent = 'lu';
      if (data.texte !== undefined) log.answer.textContent = `${data.de} — « ${data.sujet} »`;
      else if (data.emails?.length) log.answer.textContent = data.emails.slice(0, 5).map((e) => `${e.non_lu ? '● ' : ''}${e.de} — ${e.sujet}`).join('\n');
      else log.answer.textContent = 'Aucun e-mail trouvé.';
      output = data;
    } catch (error) {
      log.item.className = 'is-error';
      log.answer.textContent = error.message;
      output = { erreur: error.message, consigne: 'Dis simplement que la lecture de Gmail n’a pas marché.' };
    }
    if (state.call !== call) return;
    send(call, { type: 'conversation.item.create', item: { type: 'function_call_output', call_id: callId, output: JSON.stringify(output) } });
    send(call, { type: 'response.create' });
  }

  async function runReseaux(call, callId, rawArgs, pubs) {
    call.handled = call.handled || new Set();
    if (call.handled.has(callId)) return;
    call.handled.add(callId);
    let args = {};
    try { args = JSON.parse(rawArgs || '{}'); } catch {}
    const log = logEntry(pubs ? { id: 'pubs', nom: 'Publicités Meta' } : { id: 'reseaux', nom: 'Réseaux sociaux' }, pubs ? 'Rapport des publicités' : 'Voir les notifications');
    let output;
    try {
      const response = await fetch(pubs ? '/api/reseaux/pubs' : '/api/reseaux/notifications', { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: JSON.stringify(args) });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || 'La lecture a échoué.');
      log.item.className = '';
      log.meta.textContent = 'lu';
      if (pubs) {
        const t = data.total;
        log.answer.textContent = t ? `${t.portee.toLocaleString('fr-FR')} personnes touchées · ${t.clics.toLocaleString('fr-FR')} clics · ${data.campagnes.length} campagne${data.campagnes.length > 1 ? 's' : ''}` : data.note || 'Aucune publicité.';
      } else {
        const parts = [];
        if (data.facebook) parts.push(`Facebook : ${data.facebook.nouveaux} commentaire${data.facebook.nouveaux > 1 ? 's' : ''}`);
        if (data.messenger) parts.push(`Messenger : ${data.messenger.non_lus} non lu${data.messenger.non_lus > 1 ? 's' : ''}`);
        if (data.instagram) parts.push(`Instagram : ${data.instagram.nouveaux} commentaire${data.instagram.nouveaux > 1 ? 's' : ''}`);
        log.answer.textContent = parts.join('\n') || 'Rien de nouveau.';
      }
      output = data;
    } catch (error) {
      log.item.className = 'is-error';
      log.answer.textContent = error.message;
      output = { erreur: error.message, consigne: 'Dis simplement que la lecture n’a pas marché.' };
    }
    if (state.call !== call) return;
    send(call, { type: 'conversation.item.create', item: { type: 'function_call_output', call_id: callId, output: JSON.stringify(output) } });
    send(call, { type: 'response.create' });
  }

  function claimCall(call, callId) {
    call.handled = call.handled || new Set();
    if (call.handled.has(callId)) return false;
    call.handled.add(callId);
    return true;
  }
  function reply(call, callId, output) {
    if (state.call !== call) return;
    send(call, { type: 'conversation.item.create', item: { type: 'function_call_output', call_id: callId, output: JSON.stringify(output) } });
    send(call, { type: 'response.create' });
  }

  async function runSite(call, callId, rawArgs) {
    if (!claimCall(call, callId)) return;
    let args = {};
    try { args = JSON.parse(rawArgs || '{}'); } catch {}
    const description = String(args.description || '').trim();
    const node = { id: 'sites', nom: 'Sites web' };
    const log = logEntry(node, `Créer un site : ${description.slice(0, 90)}`);
    call.pending += 1;
    setState('working', 'Création du site');
    markAgent('sites', 'working', 'écrit le site…');
    const projection = window.sceneProjection;
    projection?.chantier('Création d’un site vitrine en direct');
    let output;
    try {
      if (description.length < 4) throw new Error('Décrivez l’activité du site.');
      const started = Date.now();
      const response = await fetch('/api/sites', { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ prompt: description, slug: String(args.adresse || '') }) });
      if (!response.ok || !response.body) { const data = await response.json().catch(() => ({})); throw new Error(data.error || 'La création du site a échoué.'); }
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      let site = null;
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        let i;
        while ((i = buffer.indexOf('\n\n')) !== -1) {
          const line = buffer.slice(0, i).split('\n').filter((l) => l.startsWith('data:')).map((l) => l.slice(5).trim()).join('');
          buffer = buffer.slice(i + 2);
          if (!line) continue;
          let ev; try { ev = JSON.parse(line); } catch { continue; }
          if (ev.type === 'progress') { projection?.progression(ev.chars); log.answer.textContent = `${ev.chars.toLocaleString('fr-FR')} caractères écrits…`; }
          else if (ev.type === 'done') site = ev.site;
          else if (ev.type === 'error') throw new Error(ev.error);
        }
      }
      if (!site) throw new Error('La création du site a été interrompue.');
      projection?.progression(99999);
      const preview = await (await fetch(`/api/sites/${encodeURIComponent(site.id)}/apercu`, { credentials: 'same-origin' })).json().catch(() => ({}));
      if (preview.html) projection?.site(site, preview.html);
      const seconds = `${((Date.now() - started) / 1000).toFixed(0)} s`;
      markAgent('sites', 'done', `site prêt en ${seconds}`);
      log.item.className = '';
      log.meta.textContent = seconds;
      log.answer.textContent = `« ${site.title} » est en ligne : ${site.url}`;
      output = { cree: true, titre: site.title, adresse: site.url, consigne: 'Annonce que le site est en ligne, donne son adresse et dis qu’on peut le modifier en continuant à écrire dans Mande-IA, menu Créer un site.' };
    } catch (error) {
      markAgent('sites', 'error', 'indisponible');
      log.item.className = 'is-error';
      log.answer.textContent = error.message;
      output = { cree: false, erreur: error.message, consigne: 'Dis simplement pourquoi le site n’a pas pu être créé.' };
    }
    call.pending -= 1;
    if (state.call === call && !call.pending) setState('live', 'En direct');
    reply(call, callId, output);
  }

  async function runProjection(call, callId, rawArgs) {
    if (!claimCall(call, callId)) return;
    let args = {};
    try { args = JSON.parse(rawArgs || '{}'); } catch {}
    const log = logEntry({ id: 'projection', nom: 'Projection' }, args.question ? `Regarder : ${String(args.question).slice(0, 80)}` : 'Regarder l’écran');
    call.pending += 1;
    setState('working', 'Mande-IA regarde');
    let output;
    try {
      output = await window.sceneProjection.regarder(args.question);
      log.item.className = '';
      log.meta.textContent = 'vu';
      log.answer.textContent = output.analyse || output.nom || output.titre || output.consigne || 'Vu.';
    } catch (error) {
      log.item.className = 'is-error';
      log.answer.textContent = error.message;
      output = { erreur: error.message, consigne: 'Dis simplement que tu ne peux pas voir l’écran pour le moment.' };
    }
    call.pending -= 1;
    if (state.call === call && !call.pending) setState('live', 'En direct');
    reply(call, callId, output);
  }

  window.scenePreparer = preparerAppel;
  window.sceneAppel = () => state.call;
  window.sceneAgents = () => state.agents;
  window.sceneCommande = (texte) => {
    if (window.sceneParler(texte)) return;
    if (state.call) { state.call.enAttente = texte; return; }
    startCall(texte);
  };
  window.sceneEnDirect = () => Boolean(state.call?.startedAt && state.call.channel?.readyState === 'open');
  window.sceneParler = (texte) => {
    const call = state.call;
    if (!window.sceneEnDirect()) return false;
    send(call, { type: 'conversation.item.create', item: { type: 'message', role: 'user', content: [{ type: 'input_text', text: `[Écrit] ${texte}` }] } });
    send(call, { type: 'response.create' });
    montrer($('#said-user'), texte);
    return true;
  };

  function onEvent(call, data) {
    switch (data.type) {
      case 'input_audio_buffer.speech_started':
        call.personneParle = true;
        lireAvance(call);
        window.sceneVoix?.couper();
        call.userText = '';
        montrer($('#said-user'), '…');
        break;
      case 'input_audio_buffer.speech_stopped':
        call.personneParle = false;
        call.finParole = Date.now();
        call.derniereVoix = Date.now() + 900;
        break;
      case 'conversation.item.input_audio_transcription.delta':
        call.userText = (call.userText || '') + (data.delta || '');
        montrer($('#said-user'), call.userText, false);
        break;
      case 'conversation.item.input_audio_transcription.completed':
        if (data.transcript?.trim()) montrer($('#said-user'), data.transcript.trim());
        break;
      case 'output_audio_buffer.started':
        if (call.finParole) { document.body.dataset.delai = ((Date.now() - call.finParole) / 1000).toFixed(1).replace('.', ','); call.finParole = 0; }
        break;
      case 'response.created':
        call.aiText = '';
        window.sceneSousTitres?.iaVider();
        break;
      case 'response.output_audio_transcript.done':
      case 'response.audio_transcript.done':
        if (data.transcript) call.aiText = data.transcript;
        montrer($('#said-ai'), call.aiText || '', true);
        break;
      case 'response.done':
        if (call.aiText) window.sceneSousTitres?.iaFin();
        break;
      case 'response.output_audio_transcript.delta':
      case 'response.audio_transcript.delta':
        call.aiText = (call.aiText || '') + (data.delta || '');
        montrer($('#said-ai'), call.aiText, false);
        break;
      case 'response.output_item.done':
        if (data.item?.type === 'function_call' && data.item.name === 'consulter_agent') runAgent(call, data.item.call_id, data.item.arguments);
        if (data.item?.type === 'function_call' && data.item.name === 'enregistrer_dans_drive') runDrive(call, data.item.call_id, data.item.arguments);
        if (data.item?.type === 'function_call' && data.item.name === 'consulter_drive') runDriveLire(call, data.item.call_id, data.item.arguments);
        if (data.item?.type === 'function_call' && data.item.name === 'consulter_gmail') runGmail(call, data.item.call_id, data.item.arguments);
        if (data.item?.type === 'function_call' && data.item.name === 'consulter_reseaux') runReseaux(call, data.item.call_id, data.item.arguments, false);
        if (data.item?.type === 'function_call' && data.item.name === 'creer_site_vitrine') runSite(call, data.item.call_id, data.item.arguments);
        if (data.item?.type === 'function_call' && data.item.name === 'regarder_projection') runProjection(call, data.item.call_id, data.item.arguments);
        if (data.item?.type === 'function_call' && data.item.name === 'rapport_pubs') runReseaux(call, data.item.call_id, data.item.arguments, true);
        break;
      case 'response.function_call_arguments.done':
        if (data.name === 'consulter_agent') runAgent(call, data.call_id, data.arguments);
        if (data.name === 'enregistrer_dans_drive') runDrive(call, data.call_id, data.arguments);
        if (data.name === 'consulter_drive') runDriveLire(call, data.call_id, data.arguments);
        if (data.name === 'consulter_gmail') runGmail(call, data.call_id, data.arguments);
        if (data.name === 'consulter_reseaux') runReseaux(call, data.call_id, data.arguments, false);
        if (data.name === 'rapport_pubs') runReseaux(call, data.call_id, data.arguments, true);
        break;
      case 'error':
        console.warn('Mande-IA scène :', data.error?.message || data.error);
        break;
      default:
    }
  }

  function cleanup(call) {
    if (!call) return;
    clearInterval(call.timer);
    window.sceneVoix?.fermer();
    window.sceneParole = null;
    quiParle('Mande-IA');
    if (call.liaison) { call.liaison.surCoupure = null; fermerLiaison(call.liaison); }
    cancelAnimationFrame(call.frame);
    try { call.channel?.close(); } catch {}
    try { call.pc?.close(); } catch {}
    call.mic?.getTracks().forEach((track) => track.stop());
    try { call.micMeter?.source.disconnect(); } catch {}
    try { call.aiMeter?.source.disconnect(); } catch {}
    if (call.audio) { call.audio.pause(); call.audio.srcObject = null; }
    if (call.billed) { call.billed = false; if (!navigator.sendBeacon?.('/api/live/end')) fetch('/api/live/end', { method: 'POST', credentials: 'same-origin', keepalive: true }).catch(() => {}); }
    call.wakeLock?.release?.().catch(() => {});
    if (state.call === call) state.call = null;
    $('#orb').style.transform = '';
    state.bars.forEach((bar) => { bar.style.transform = ''; });
    $('#orb-label').textContent = 'EN ATTENTE';
    delete document.body.dataset.voice;
    delete document.body.dataset.agent;
    $('#wave-source').textContent = 'en attente';
    paintSpectrum(null, 0); paintWave(null); paintVitals(0, 0, 0);
    $('#call span').textContent = 'Démarrer';
    $('#mute').disabled = true;
    $('#mute').setAttribute('aria-pressed', 'false');
    $('#lang').disabled = false;
    $('#voix').disabled = false;
    veille.prochain = Date.now() + 2000;
    window.sceneNiveau = 0;
    window.sceneNiveauIA = 0;
    setState('idle', 'Prêt');
  }

  function endCall(message) {
    cleanup(state.call);
    if (message) notice(message);
  }

  // La liaison avec OpenAI se prépare pendant la veille : au clap, il ne reste que le micro à brancher.
  const veille = { liaison: null, enCours: false, prochain: 0, cle: '' };
  const cleLiaison = () => `${$('#lang').value}|${$('#voix').value}`;

  function fermerLiaison(l) {
    if (!l) return;
    l.fermee = true;
    clearTimeout(l.perte);
    try { l.channel?.close(); } catch {}
    try { l.pc?.close(); } catch {}
    l.audio.pause();
    l.audio.srcObject = null;
  }

  async function ouvrirLiaison(preparation, liaison, reprise = false) {
    const response = await fetch('/api/live/session', { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ language: $('#lang').value, voix: $('#voix').value, mode: 'scene', preparation, reprise }) });
    const session = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(session.error || 'L’appel n’a pas pu démarrer.');
    liaison.facturee = !preparation;
    if (liaison.fermee) return liaison;
    liaison.session = session;
    const pc = new RTCPeerConnection();
    liaison.pc = pc;
    pc.ontrack = (event) => { liaison.flux = event.streams[0] || new MediaStream([event.track]); liaison.audio.srcObject = liaison.flux; liaison.audio.play().catch(() => {}); liaison.surFlux?.(); };
    const piste = liaison.piste || audioContext()?.createMediaStreamDestination().stream.getAudioTracks()[0];
    liaison.emetteur = piste ? pc.addTrack(piste, new MediaStream([piste])) : pc.addTransceiver('audio', { direction: 'sendrecv' }).sender;
    const channel = pc.createDataChannel('oai-events');
    liaison.channel = channel;
    liaison.ouverte = new Promise((resolve, reject) => { channel.onopen = resolve; channel.onclose = () => { reject(new Error('La connexion a été coupée. Vérifiez le réseau, puis relancez.')); if (!liaison.fermee) liaison.surCoupure?.(); }; });
    liaison.ouverte.catch(() => {});
    channel.onmessage = (event) => { let data; try { data = JSON.parse(event.data); } catch { return; } liaison.surMessage?.(data); };
    pc.onconnectionstatechange = () => {
      clearTimeout(liaison.perte);
      if (liaison.fermee) return;
      if (['failed', 'closed'].includes(pc.connectionState)) liaison.surCoupure?.();
      else if (pc.connectionState === 'disconnected') liaison.perte = setTimeout(() => { if (!liaison.fermee && pc.connectionState === 'disconnected') liaison.surCoupure?.(); }, 5000);
    };
    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);
    const answer = await fetch(session.callsUrl, { method: 'POST', body: offer.sdp, signal: AbortSignal.timeout(20000), headers: { Authorization: `Bearer ${session.clientSecret}`, 'Content-Type': 'application/sdp' } });
    if (!answer.ok) throw new Error(`L’appel n’a pas pu démarrer. (code realtime-${answer.status})`);
    await pc.setRemoteDescription({ type: 'answer', sdp: await answer.text() });
    await Promise.race([liaison.ouverte, new Promise((_, reject) => { setTimeout(() => reject(new Error('La connexion est trop lente. Vérifiez le réseau, puis relancez.')), 15000); })]);
    send(liaison, { type: 'session.update', session: { type: 'realtime', instructions: session.instructions, tools: session.tools || [], tool_choice: 'auto' } });
    liaison.creeA = Date.now();
    return liaison;
  }

  function nouvelleLiaison() {
    const liaison = { audio: new Audio() };
    liaison.audio.autoplay = true;
    liaison.audio.playsInline = true;
    return liaison;
  }

  async function preparerAppel() {
    if (state.call || veille.enCours || !state.pro || document.hidden) return;
    const actuelle = veille.liaison;
    if (actuelle) {
      if (veille.cle === cleLiaison() && Date.now() - actuelle.creeA < 600000 && actuelle.channel.readyState === 'open') return;
      veille.liaison = null;
      fermerLiaison(actuelle);
    }
    if (Date.now() < veille.prochain) return;
    veille.enCours = true;
    veille.prochain = Date.now() + 60000;
    const cle = cleLiaison();
    const liaison = nouvelleLiaison();
    veille.promesse = ouvrirLiaison(true, liaison).then(() => {
      veille.liaison = liaison;
      veille.cle = cle;
      liaison.surCoupure = () => { if (veille.liaison === liaison) { veille.liaison = null; fermerLiaison(liaison); } };
      return liaison;
    }).catch((error) => { console.warn('Préparation de l’appel :', error.message); veille.prochain = Date.now() + 180000; fermerLiaison(liaison); return null; }).finally(() => { veille.enCours = false; });
  }

  // Un téléphone en veille ou un réseau 4G qui change laisse une liaison morte qui paraît ouverte : on lui demande un signe de vie.
  function repond(liaison) {
    return new Promise((resolve) => {
      const minuterie = setTimeout(() => resolve(false), 900);
      liaison.surMessage = (data) => { if (data.type === 'input_audio_buffer.cleared') { clearTimeout(minuterie); resolve(true); } };
      send(liaison, { type: 'input_audio_buffer.clear' });
    });
  }

  async function prendreLiaison() {
    if (veille.enCours) await veille.promesse;
    const liaison = veille.liaison;
    veille.liaison = null;
    if (!liaison) return null;
    if (veille.cle === cleLiaison() && liaison.channel.readyState === 'open' && liaison.pc.connectionState === 'connected' && Date.now() - liaison.creeA < 1200000 && await repond(liaison)) return liaison;
    fermerLiaison(liaison);
    return null;
  }

  function brancher(call, liaison) {
    call.audio = liaison.audio;
    call.liaison = liaison;
    call.aiMeter = null;
    liaison.surMessage = (data) => { if (state.call === call && call.liaison === liaison) onEvent(call, data); };
    liaison.surCoupure = () => { if (state.call === call && call.liaison === liaison && call.startedAt) reprendre(call); };
    liaison.surFlux = () => { if (!call.aiMeter && state.call === call) call.aiMeter = meter(liaison.flux); };
  }

  // Réseau coupé pendant l'appel : on rétablit la liaison sans raccrocher ni rejouer la musique.
  async function reprendre(call) {
    call.reprises = (call.reprises || 0) + 1;
    if (call.reprises > 3) { endCall('La connexion a été coupée. Vérifiez le réseau, puis relancez.'); return; }
    call.file = call.file || [];
    call.anciens = new Set(call.handled);
    fermerLiaison(call.liaison);
    call.personneParle = false;
    setState('connecting', 'Reconnexion…');
    const liaison = nouvelleLiaison();
    [liaison.piste] = call.mic.getAudioTracks();
    brancher(call, liaison);
    try {
      await ouvrirLiaison(false, liaison, true);
      if (state.call !== call) { fermerLiaison(liaison); return; }
      call.pc = liaison.pc;
      call.channel = liaison.channel;
      const dernier = [call.userText && `La personne a dit : ${call.userText.slice(-400)}`, call.aiText && `Tu as dit : ${call.aiText.slice(-400)}`].filter(Boolean).join(' ');
      if (dernier) send(liaison, { type: 'conversation.item.create', item: { type: 'message', role: 'system', content: [{ type: 'input_text', text: `La liaison vient d’être rétablie. ${dernier} Continue normalement, sans saluer de nouveau.` }] } });
      viderFile(call);
      setState(call.pending ? 'working' : 'live', call.pending ? 'Agents au travail' : 'En direct');
    } catch (error) {
      if (state.call !== call) return;
      await new Promise((resolve) => { setTimeout(resolve, 1500); });
      if (state.call === call) reprendre(call);
    }
  }

  // Gmail et les réseaux sont lus pendant que la personne parle : l'agent a déjà les données quand on l'appelle.
  function lireAvance(call) {
    if (Date.now() - (call.lectureA || 0) < 90000 || !state.agents.some((a) => a.id === 'courrier')) return;
    call.lectureA = Date.now();
    fetch('/api/scene/lecture', { method: 'POST', credentials: 'same-origin' }).catch(() => {});
  }

  async function startCall(texte = '') {
    if (state.call) return;
    if (!state.pro) { await loadAccount(); if (!state.pro) return; }
    notice('');
    const call = { muted: false, pending: 0, enAttente: texte };
    state.call = call;
    audioContext();
    setState('connecting', 'Connexion…');
    $('#orb-label').textContent = 'CONNEXION';
    $('#call span').textContent = 'Raccrocher';
    $('#lang').disabled = true;
    $('#voix').disabled = true;
    try {
      const micro = navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
      micro.then((flux) => { if (state.call !== call) flux.getTracks().forEach((track) => track.stop()); }, () => {});
      const prete = await prendreLiaison();
      call.mic = await micro;
      if (state.call !== call) { fermerLiaison(prete); return; }
      const attente = window.sceneImmersif?.silenceRestant?.() || 0;
      if (attente) {
        call.mic.getAudioTracks().forEach((track) => { track.enabled = false; });
        setTimeout(() => { if (state.call === call && !call.muted) call.mic.getAudioTracks().forEach((track) => { track.enabled = true; }); }, attente);
      }
      call.micMeter = meter(call.mic);
      const liaison = prete || nouvelleLiaison();
      brancher(call, liaison);
      const [piste] = call.mic.getAudioTracks();
      if (prete) {
        await prete.emetteur.replaceTrack(piste);
        prete.audio.play().catch(() => {});
        if (prete.flux) prete.surFlux();
      } else {
        liaison.piste = piste;
        try { await ouvrirLiaison(false, liaison); } finally { call.billed = Boolean(liaison.facturee); }
      }
      if (state.call !== call) { fermerLiaison(liaison); return; }
      call.pc = liaison.pc;
      call.channel = liaison.channel;
      call.maxSeconds = Math.min(Number(liaison.session.maxSeconds) || 900, 3540 - Math.floor((Date.now() - liaison.creeA) / 1000));
      if (call.enAttente) {
        const demande = call.enAttente;
        call.enAttente = '';
        send(call, { type: 'conversation.item.create', item: { type: 'message', role: 'user', content: [{ type: 'input_text', text: `[Écrit] ${demande}` }] } });
        send(call, { type: 'response.create' });
        montrer($('#said-user'), demande);
      } else if (!window.sceneImmersif?.actif?.()) send(call, { type: 'response.create', response: { instructions: 'Salue le public en une ou deux phrases : présente-toi comme Mande-IA, créé au Mali par le Professeur Issa Minta, et dis que ton équipe d’agents est prête.' } });
      call.startedAt = Date.now();
      lireAvance(call);
      setTimeout(() => { if (state.call === call) ['courrier', 'reseaux'].filter((id) => state.agents.some((a) => a.id === id)).forEach((id) => window.sceneVoix?.preparer(id)); }, 1500);
      setState('live', 'En direct');
      $('#mute').disabled = false;
      window.sceneSousTitres?.vider();
      $('#stat-lang').textContent = LANGS[$('#lang').value];
      navigator.wakeLock?.request('screen').then((verrou) => { if (state.call === call) call.wakeLock = verrou; else verrou.release(); }).catch(() => {});
      const tick = () => {
        const elapsed = (Date.now() - call.startedAt) / 1000;
        $('#stat-time').textContent = `${clock(elapsed)} / ${clock(call.maxSeconds)}`;
        if (elapsed >= call.maxSeconds) endCall('Durée maximale de l’appel atteinte. Relancez pour continuer.');
      };
      tick();
      call.timer = setInterval(tick, 500);
      animate(call);
    } catch (error) {
      if (state.call !== call) return;
      cleanup(call);
      notice(error.name === 'NotAllowedError' ? 'Autorisez le microphone dans le navigateur, puis relancez.' : error.message);
    }
  }

  function reglerVoix({ voix = {}, voixChef = 'marin', agents = [] }) {
    const option = ([id, nom]) => { const o = document.createElement('option'); o.value = id; o.textContent = nom; return o; };
    const chef = $('#voix');
    chef.replaceChildren(...Object.values(voix).flat().map(option));
    let choisie = '';
    try { choisie = localStorage.getItem('scene-voix-chef') || ''; } catch {}
    chef.value = voixChef;
    if ([...chef.options].some((o) => o.value === choisie)) chef.value = choisie;
    $('#voix-agents').replaceChildren(...agents.map((a) => {
      const ligne = document.createElement('label');
      ligne.className = 'voix-agent';
      const nom = document.createElement('span');
      nom.textContent = a.nom;
      const liste = document.createElement('select');
      liste.append(...(voix[a.genre] || []).map(option));
      liste.value = a.voix;
      const garde = window.sceneVoix?.choix()[a.id];
      if ([...liste.options].some((o) => o.value === garde)) liste.value = garde;
      liste.addEventListener('change', () => window.sceneVoix?.choisir(a.id, liste.value === a.voix ? '' : liste.value));
      if (window.sceneTetes) ligne.append(window.sceneTetes.creer(a.id, a.nom));
      ligne.append(nom, liste);
      return ligne;
    }));
  }

  function toggleCall() { if (state.call) endCall(); else startCall(); }
  window.sceneBasculerAppel = toggleCall;
  function toggleMute() {
    const call = state.call;
    if (!call?.mic) return;
    call.muted = !call.muted;
    call.mic.getAudioTracks().forEach((track) => { track.enabled = !call.muted; });
    $('#mute').setAttribute('aria-pressed', String(call.muted));
  }
  function toggleFullscreen() {
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    else document.documentElement.requestFullscreen?.().catch(() => {});
  }

  const onClick = (action) => (event) => { event.currentTarget.blur(); action(); };
  $('#call').addEventListener('click', onClick(() => toggleCall()));
  $('#mute').addEventListener('click', onClick(toggleMute));
  $('#full').addEventListener('click', onClick(toggleFullscreen));
  $('#lang').addEventListener('change', () => { $('#stat-lang').textContent = LANGS[$('#lang').value]; });
  $('#voix').addEventListener('change', () => { try { localStorage.setItem('scene-voix-chef', $('#voix').value); } catch {} });
  ['wheel', 'touchstart', 'pointerdown'].forEach((type) => $('#log').addEventListener(type, stopDefile, { passive: true }));
  $('#ask').addEventListener('submit', async (event) => {
    event.preventDefault();
    const field = $('#ask-text');
    const texte = field.value.trim();
    if (!texte) return;
    field.value = '';
    if (window.sceneParler(texte)) return;
    montrer($('#said-user'), texte);
    window.sceneSousTitres?.iaVider();
    const box = window.sceneProjection;
    box.chat(texte);
    try {
      const reponse = await box.demander(texte, { titre: 'Mande-IA' });
      montrer($('#said-ai'), reponse);
    } catch (error) { notice(error.message); }
  });
  document.addEventListener('keydown', (event) => {
    if (event.target.closest('select, input, textarea') || event.repeat) return;
    if (event.code === 'Space') { event.preventDefault(); toggleCall(); }
    else if (event.key === 'm' || event.key === 'M') toggleMute();
    else if (event.key === 'f' || event.key === 'F') toggleFullscreen();
  });
  window.addEventListener('pagehide', () => cleanup(state.call));

  setState('idle', 'Prêt');
  drawStrands();
  drawSpectrum();
  drawBars();
  paintWave(null);
  tickClock();
  setInterval(tickClock, 1000);
  loadServices();
  loadAccount();
  fetch('/api/scene/journal', { credentials: 'same-origin' }).then((r) => (r.ok ? r.json() : null)).then((data) => afficherBilan(data?.bilan)).catch(() => {});
  fetch('/api/scene/agents').then((r) => r.json()).then((data) => { state.agents = data.agents || []; reglerVoix(data); state.proprietaire = data.proprietaire !== false; drawAgents(state.agents); document.dispatchEvent(new CustomEvent('scene:agents', { detail: state.agents })); if (data.proprietaire === false) document.dispatchEvent(new CustomEvent('scene:compte', { detail: { compte: data.compte || '' } })); }).catch(() => notice('Impossible de charger les agents. Rechargez la page.'));
})();
