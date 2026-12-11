(() => {
  const $ = (s) => document.querySelector(s);
  const body = document.body;
  const TAU = Math.PI * 2;
  const CYAN = [34, 211, 230];
  const OR = [252, 209, 22];
  const BRAISE = [255, 122, 61];
  const MALI = [[31, 191, 91], [252, 209, 22], [230, 59, 63]];
  const calme = matchMedia('(prefers-reduced-motion: reduce)').matches;

  const PROFIL = [[0.30, 0.06], [0.50, 0.02], [0.66, 0.07], [0.75, 0.16], [0.785, 0.28], [0.79, 0.345], [0.85, 0.42], [0.875, 0.455], [0.82, 0.49], [0.83, 0.535], [0.81, 0.565], [0.825, 0.6], [0.80, 0.665], [0.76, 0.72], [0.69, 0.745], [0.665, 0.8], [0.66, 0.9], [0.67, 1.0], [0.36, 1.0], [0.39, 0.86], [0.37, 0.76], [0.29, 0.68], [0.2, 0.56], [0.155, 0.4], [0.18, 0.22]];
  const CENTRE = [0.47, 0.4];

  const racine = document.createElement('section');
  racine.id = 'immersif';
  racine.className = 'immersif';
  racine.hidden = true;
  racine.setAttribute('aria-label', 'Mande-IA, mode immersif');
  racine.innerHTML = `
    <canvas class="im-toile"></canvas>
    <div class="im-haut"><span class="im-marque">MANDE-IA</span><span class="im-etat" id="im-etat">En veille</span><span class="im-heure" id="im-heure"></span></div>
    <p class="im-invite" id="im-invite">Tapez dans vos mains pour réveiller Mande-IA</p>
    <div class="im-preuve" id="im-preuve" hidden></div>
    <p class="im-dit" id="im-dit" aria-live="polite"></p>
    <ul class="im-agents" id="im-agents"></ul>
    <p class="im-aide">Clap ou Espace : parler · I ou Échap : quitter</p>`;
  document.body.append(racine);
  const toile = racine.querySelector('canvas');
  const c = toile.getContext('2d');

  let largeur = 0;
  let hauteur = 0;
  let ratio = 1;
  let particules = [];
  let tete = { x: 0, y: 0, t: 1 };
  let forme = 0;
  let cible = 0;
  let actif = false;
  let raf = 0;
  let avant = 0;

  const alea = (() => { let g = 20261211; return () => { g = (g * 1664525 + 1013904223) % 4294967296; return g / 4294967296; }; })();

  function chemin(t, ox, oy, echelle = 1) {
    const p = new Path2D();
    const pts = PROFIL.map(([x, y]) => [ox + (CENTRE[0] + (x - CENTRE[0]) * echelle) * t, oy + (CENTRE[1] + (y - CENTRE[1]) * echelle) * t]);
    p.moveTo((pts[0][0] + pts[pts.length - 1][0]) / 2, (pts[0][1] + pts[pts.length - 1][1]) / 2);
    for (let i = 0; i < pts.length; i += 1) {
      const a = pts[i];
      const b = pts[(i + 1) % pts.length];
      p.quadraticCurveTo(a[0], a[1], (a[0] + b[0]) / 2, (a[1] + b[1]) / 2);
    }
    p.closePath();
    return p;
  }

  function preparer() {
    ratio = Math.min(2, window.devicePixelRatio || 1);
    largeur = racine.clientWidth;
    hauteur = racine.clientHeight;
    toile.width = Math.round(largeur * ratio);
    toile.height = Math.round(hauteur * ratio);
    c.setTransform(ratio, 0, 0, ratio, 0, 0);
    const etroit = largeur < 700;
    const t = etroit ? Math.min(hauteur * 0.5, largeur * 0.92) : Math.min(hauteur * 0.66, largeur * 0.6);
    tete = { t, x: largeur * 0.5 - t * 0.52, y: etroit ? hauteur * 0.1 : hauteur * 0.07 };
    const contour = chemin(t, tete.x, tete.y);
    const nombre = largeur < 700 ? 1100 : 2200;
    particules = [];
    let essais = 0;
    while (particules.length < nombre && essais < nombre * 30) {
      essais += 1;
      const x = tete.x + alea() * t;
      const y = tete.y + alea() * t;
      if (!c.isPointInPath(contour, x * ratio, y * ratio)) continue;
      const dx = (x - (tete.x + CENTRE[0] * t)) / t;
      const dy = (y - (tete.y + CENTRE[1] * t)) / t;
      const coeur = Math.hypot(dx * 1.2, dy) < 0.16;
      if (!coeur && alea() < 0.35 && x > tete.x + t * 0.55) continue;
      const a = alea() * TAU;
      const r = Math.max(largeur, hauteur) * (0.45 + alea() * 0.5);
      particules.push({ x, y, z: alea() * 2 - 1, sx: largeur / 2 + Math.cos(a) * r, sy: hauteur / 2 + Math.sin(a) * r, coeur, mali: alea() < 0.04 ? MALI[(alea() * 3) | 0] : null, phase: alea() * TAU, retard: alea() * 0.35 });
    }
  }

  const doux = (v) => (v < 0.5 ? 4 * v * v * v : 1 - Math.pow(-2 * v + 2, 3) / 2);
  const rgba = (c3, a) => `rgba(${c3[0]}, ${c3[1]}, ${c3[2]}, ${a})`;

  function dessiner(temps) {
    raf = requestAnimationFrame(dessiner);
    const dt = Math.min(0.05, (temps - (avant || temps)) / 1000);
    avant = temps;
    forme += (cible - forme) * Math.min(1, dt * (cible > forme ? 0.9 : 2.2));
    const niveau = Math.min(1, Number(window.sceneNiveau) || 0);
    const etat = body.dataset.state || 'idle';
    const teinte = etat === 'working' ? BRAISE : niveau > 0.08 ? OR : CYAN;
    const lacet = calme ? 0 : Math.sin(temps / 2600) * 0.18;
    const respire = 1 + Math.sin(temps / 1400) * 0.006 + niveau * 0.02;

    c.clearRect(0, 0, largeur, hauteur);
    const fond = c.createRadialGradient(largeur / 2, hauteur * 0.45, 0, largeur / 2, hauteur * 0.45, Math.max(largeur, hauteur) * 0.7);
    fond.addColorStop(0, 'rgba(8, 30, 52, 1)');
    fond.addColorStop(1, 'rgba(2, 7, 14, 1)');
    c.fillStyle = fond;
    c.fillRect(0, 0, largeur, hauteur);

    const f = doux(Math.max(0, Math.min(1, forme)));
    const cx = tete.x + CENTRE[0] * tete.t;
    const cy = tete.y + CENTRE[1] * tete.t;

    if (f > 0.05) {
      c.save();
      c.translate(cx, cy);
      c.scale(respire * (1 - Math.abs(lacet) * 0.15), respire);
      c.translate(-cx, -cy);
      for (let i = 0; i < 9; i += 1) {
        const e = 1 - i * 0.075;
        c.strokeStyle = rgba(CYAN, (0.5 - i * 0.045) * f);
        c.lineWidth = i ? 1 : 2;
        c.stroke(chemin(tete.t, tete.x, tete.y, e));
      }
      c.restore();

      const halo = c.createRadialGradient(cx, cy, 0, cx, cy, tete.t * (0.2 + niveau * 0.14));
      halo.addColorStop(0, rgba(teinte, 0.85 * f));
      halo.addColorStop(0.35, rgba(teinte, 0.35 * f));
      halo.addColorStop(1, rgba(teinte, 0));
      c.fillStyle = halo;
      c.beginPath();
      c.arc(cx, cy, tete.t * 0.36, 0, TAU);
      c.fill();

      const cou = tete.y + tete.t * 0.78;
      for (let i = 0; i < 7; i += 1) {
        const x0 = tete.x + tete.t * (0.47 + i * 0.022);
        c.strokeStyle = rgba(OR, (0.18 + niveau * 0.5) * f);
        c.lineWidth = 1.2;
        c.beginPath();
        c.moveTo(cx, cy + tete.t * 0.12);
        const vague = Math.sin(temps / 300 + i) * 10 * (0.3 + niveau);
        c.bezierCurveTo(x0 + vague, cou - tete.t * 0.1, x0 - vague, cou + tete.t * 0.05, x0 + i * 2, tete.y + tete.t * 1.02);
        c.stroke();
      }
    }

    for (const p of particules) {
      const k = doux(Math.max(0, Math.min(1, (f - p.retard) / (1 - p.retard))));
      const jitter = niveau * 3.5 * (p.coeur ? 1.6 : 1);
      const bx = p.x + (p.x - cx) * (respire - 1) + p.z * lacet * tete.t * 0.18;
      const x = p.sx + (bx - p.sx) * k + Math.sin(temps / 500 + p.phase) * (jitter + (1 - k) * 6);
      const y = p.sy + (p.y - p.sy) * k + Math.cos(temps / 610 + p.phase) * (jitter + (1 - k) * 6);
      const profond = 0.55 + (p.z + 1) * 0.3;
      const couleur = p.mali || (p.coeur ? teinte : CYAN);
      c.fillStyle = rgba(couleur, (0.25 + 0.6 * profond) * (0.35 + 0.65 * k));
      const s = (p.coeur ? 2.2 : 1.5) * profond;
      c.fillRect(x - s / 2, y - s / 2, s, s);
    }
  }

  const ECOUTE = { flux: null, ctx: null, analyseur: null, donnees: null, ambiance: 0.01, dernier: 0, minuterie: 0, reveil: 0 };

  async function ecouterClaps() {
    if (ECOUTE.flux || window.sceneAppel?.()) return;
    try {
      ECOUTE.flux = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
    } catch {
      $('#im-invite').textContent = 'Autorisez le micro pour réveiller Mande-IA d’un clap, ou appuyez sur Espace.';
      return;
    }
    ECOUTE.ctx = ECOUTE.ctx || new AudioContext();
    if (ECOUTE.ctx.state === 'suspended') ECOUTE.ctx.resume().catch(() => {});
    const source = ECOUTE.ctx.createMediaStreamSource(ECOUTE.flux);
    ECOUTE.analyseur = ECOUTE.ctx.createAnalyser();
    ECOUTE.analyseur.fftSize = 512;
    ECOUTE.donnees = new Float32Array(ECOUTE.analyseur.fftSize);
    source.connect(ECOUTE.analyseur);
    let haut = 0;
    const lire = () => {
      if (!ECOUTE.analyseur) return;
      ECOUTE.analyseur.getFloatTimeDomainData(ECOUTE.donnees);
      let crete = 0;
      let somme = 0;
      for (const v of ECOUTE.donnees) { const a = Math.abs(v); if (a > crete) crete = a; somme += v * v; }
      const rms = Math.sqrt(somme / ECOUTE.donnees.length);
      const maintenant = performance.now();
      if (crete > 0.35 && crete > ECOUTE.ambiance * 9 && rms > ECOUTE.ambiance * 4) {
        if (!haut) haut = maintenant;
      } else if (haut) {
        const duree = maintenant - haut;
        haut = 0;
        if (duree < 160 && maintenant - ECOUTE.dernier > 1500) { ECOUTE.dernier = maintenant; reveiller(); return; }
      }
      ECOUTE.ambiance = ECOUTE.ambiance * 0.97 + Math.min(rms, 0.05) * 0.03;
      ECOUTE.minuterie = setTimeout(lire, 16);
    };
    lire();
  }

  function arreterEcoute() {
    clearTimeout(ECOUTE.minuterie);
    ECOUTE.analyseur = null;
    ECOUTE.flux?.getTracks().forEach((t) => t.stop());
    ECOUTE.flux = null;
  }

  function reveiller() {
    ECOUTE.reveil = Date.now();
    arreterEcoute();
    cible = 1;
    $('#im-invite').hidden = true;
    racine.classList.add('is-reveil');
    setTimeout(() => racine.classList.remove('is-reveil'), 900);
    if (!window.sceneAppel?.()) setTimeout(() => { if (!window.sceneAppel?.()) window.sceneBasculerAppel?.(); }, 700);
  }

  function majEtat() {
    const etat = body.dataset.state || 'idle';
    const textes = { idle: 'En veille', connecting: 'Connexion…', live: 'En écoute', working: 'Agents au travail' };
    const niveau = Number(window.sceneNiveau) || 0;
    $('#im-etat').textContent = etat === 'live' && niveau > 0.08 ? 'Mande-IA parle' : textes[etat] || 'En direct';
    $('#im-etat').dataset.etat = etat;
    if (etat === 'idle' && actif && Date.now() - ECOUTE.reveil > 8000) {
      cible = 0;
      $('#im-invite').hidden = false;
      ecouterClaps();
    }
    if (etat !== 'idle') { cible = 1; $('#im-invite').hidden = true; }
  }

  function ouvrir() {
    if (actif) return;
    actif = true;
    racine.hidden = false;
    body.classList.add('is-immersif');
    preparer();
    cible = window.sceneAppel?.() ? 1 : 0;
    forme = cible;
    $('#im-invite').hidden = Boolean(cible);
    avant = 0;
    raf = requestAnimationFrame(dessiner);
    document.documentElement.requestFullscreen?.().catch(() => {});
    if (!cible) ecouterClaps();
  }

  function fermer() {
    if (!actif) return;
    actif = false;
    racine.hidden = true;
    body.classList.remove('is-immersif');
    cancelAnimationFrame(raf);
    arreterEcoute();
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
  }

  const puces = new Map();
  document.addEventListener('scene:agents', (ev) => {
    puces.clear();
    $('#im-agents').replaceChildren(...(ev.detail || []).map((a) => {
      const li = document.createElement('li');
      li.innerHTML = '<i></i><b></b><small>prêt</small>';
      li.querySelector('b').textContent = a.nom;
      if (a.preuve === 'réel') li.classList.add('is-reel');
      puces.set(a.id, li);
      return li;
    }));
  });
  document.addEventListener('scene:agent', (ev) => {
    const li = puces.get(ev.detail.id);
    if (!li) return;
    li.className = `${li.classList.contains('is-reel') ? 'is-reel ' : ''}${ev.detail.mode ? `is-${ev.detail.mode}` : ''}`.trim();
    li.querySelector('small').textContent = ev.detail.text;
  });
  document.addEventListener('scene:dit', (ev) => {
    if (ev.detail.qui !== 'ia') return;
    $('#im-dit').textContent = ev.detail.texte || '';
  });
  let minuteriePreuve = 0;
  document.addEventListener('scene:preuve', (ev) => {
    const box = $('#im-preuve');
    box.replaceChildren(...ev.detail.lignes.map(({ texte, classe }) => { const p = document.createElement('p'); p.className = classe; p.textContent = texte; return p; }));
    box.hidden = false;
    clearTimeout(minuteriePreuve);
    minuteriePreuve = setTimeout(() => { box.hidden = true; }, 12000);
  });
  new MutationObserver(majEtat).observe(body, { attributes: true, attributeFilter: ['data-state'] });
  setInterval(() => { if (actif) { majEtat(); $('#im-heure').textContent = new Date().toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit', second: '2-digit' }); } }, 500);
  window.addEventListener('resize', () => { if (actif) preparer(); });

  document.addEventListener('keydown', (ev) => {
    if (ev.target.closest('select, input, textarea') || ev.repeat || ev.ctrlKey || ev.metaKey || ev.altKey) return;
    if (ev.key === 'i' || ev.key === 'I') { if (actif) fermer(); else ouvrir(); }
    else if (ev.key === 'Escape' && actif) fermer();
  });
  document.addEventListener('click', (ev) => { if (ev.target.closest('[data-cmd="immersif"]')) ouvrir(); });
  racine.addEventListener('pointerdown', () => {
    ECOUTE.ctx?.resume?.().catch(() => {});
    if (!window.sceneAppel?.() && cible === 0) reveiller();
  });
  window.sceneImmersif = { ouvrir, fermer, reveiller, actif: () => actif };
  if (new URLSearchParams(location.search).get('immersif') === '1') addEventListener('load', () => setTimeout(ouvrir, 300));
})();
