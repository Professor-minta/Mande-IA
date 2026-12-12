(() => {
  const $ = (s) => document.querySelector(s);
  const body = document.body;
  const TAU = Math.PI * 2;
  const CYAN = [34, 211, 230];
  const OR = [252, 209, 22];
  const BRAISE = [255, 122, 61];
  const calme = matchMedia('(prefers-reduced-motion: reduce)').matches;

  const racine = document.createElement('section');
  racine.id = 'immersif';
  racine.className = 'immersif';
  racine.hidden = true;
  racine.setAttribute('aria-label', 'Mande-IA, mode immersif');
  racine.innerHTML = `
    <canvas class="im-toile"></canvas>
    <div class="im-haut"><span class="im-marque">MANDE-IA</span><span class="im-etat" id="im-etat">En veille</span><span class="im-heure" id="im-heure"></span></div>
    <p class="im-invite" id="im-invite">Tapez dans vos mains pour réveiller Mande-IA</p>
    <div class="im-micro" id="im-micro" title="Ce que le micro entend"><i></i></div>
    <div class="im-preuve" id="im-preuve" hidden></div>
    <p class="im-dit" id="im-dit" aria-live="polite"></p>
    <ul class="im-agents" id="im-agents"></ul>
    <p class="im-compte" id="im-compte" hidden></p>
    <button class="im-raccrocher" id="im-raccrocher" type="button" hidden>Terminer l’appel</button>
    <p class="im-aide">Clap : réveiller · Espace ou bouton rouge : terminer l’appel · Échap : quitter</p>`;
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
  const doux = (v) => (v < 0.5 ? 4 * v * v * v : 1 - Math.pow(-2 * v + 2, 3) / 2);
  const borne = (v) => Math.max(0, Math.min(1, v));
  const rgba = (c3, a) => `rgba(${c3[0]}, ${c3[1]}, ${c3[2]}, ${a})`;

  const TETE_HAUT = 0;
  const MENTON = 0.56;
  const VISAGE = [0, 0.345];
  const lisse = (a, b, v) => { const k = borne((v - a) / (b - a)); return k * k * (3 - 2 * k); };
  function demiLargeur(y) {
    if (y < TETE_HAUT || y > MENTON) return 0;
    if (y < 0.25) return 0.2 * Math.pow(Math.max(0, 1 - Math.pow((0.25 - y) / 0.25, 2.3)), 1 / 2.3);
    const k = (y - 0.25) / (MENTON - 0.25);
    return 0.2 - 0.112 * Math.pow(k, 2.1);
  }
  const EPAULE = (() => {
    const pts = [];
    const [p0, p1, p2, p3] = [[0.08, 0.56], [0.1, 0.7], [0.3, 0.72], [0.47, 0.84]];
    for (let i = 0; i <= 60; i += 1) {
      const u = i / 60;
      const m = 1 - u;
      pts.push([m * m * m * p0[0] + 3 * m * m * u * p1[0] + 3 * m * u * u * p2[0] + u * u * u * p3[0], m * m * m * p0[1] + 3 * m * m * u * p1[1] + 3 * m * u * u * p2[1] + u * u * u * p3[1]]);
    }
    for (let y = 0.85; y <= 1.0001; y += 0.01) pts.push([0.47 + 0.035 * Math.sqrt((y - 0.84) / 0.16), y]);
    return pts;
  })();
  function corps(y) {
    if (y < EPAULE[0][1]) return 0;
    for (let i = 1; i < EPAULE.length; i += 1) {
      const [x0, y0] = EPAULE[i - 1];
      const [x1, y1] = EPAULE[i];
      if (y <= y1) return x0 + (x1 - x0) * ((y - y0) / Math.max(1e-6, y1 - y0));
    }
    return EPAULE[EPAULE.length - 1][0];
  }

  function preparer() {
    ratio = Math.min(2, window.devicePixelRatio || 1);
    largeur = racine.clientWidth;
    hauteur = racine.clientHeight;
    toile.width = Math.round(largeur * ratio);
    toile.height = Math.round(hauteur * ratio);
    c.setTransform(ratio, 0, 0, ratio, 0, 0);
    const etroit = largeur < 700;
    const t = etroit ? Math.min(hauteur * 0.56, largeur * 0.96) : Math.min(hauteur * 0.74, largeur * 0.62);
    tete = { t, x: largeur / 2, y: etroit ? hauteur * 0.12 : hauteur * 0.1 };
    const noeud = { x: 0, y: 0.86 };
    particules = [];
    const ajouter = (ux, uy, genre) => {
      const a = (alea() - 0.5) * 0.6;
      particules.push({ ux, uy, genre, z: alea() * 2 - 1, tour: 2.2 + alea() * 1.6 + a, phase: alea() * TAU, retard: alea() * 0.4, noeud });
    };
    const dense = etroit ? 0.55 : 1;
    for (let y = 0.004; y < MENTON; y += 0.0105) {
      const hw = demiLargeur(y);
      const n = Math.round(hw * 160 * dense);
      for (let i = 0; i <= n; i += 1) {
        const ux = -hw + (2 * hw * i) / n + (alea() - 0.5) * 0.004;
        const visage = Math.hypot(ux / 0.15, (y - VISAGE[1]) / 0.2) < 1;
        ajouter(ux, y + 0.012 * (1 - (ux / hw) ** 2), visage ? 'visage' : 'tete');
      }
    }
    for (let i = 0; i < 520 * dense; i += 1) {
      const ang = Math.PI + alea() * Math.PI;
      const r = 0.2 + Math.pow(alea(), 2) * 0.09;
      ajouter(Math.cos(ang) * r * (0.95 + alea() * 0.1), 0.25 + Math.sin(ang) * r * 1.15, 'aura');
    }
    for (let y = 0.6; y < 1; y += 0.016) {
      const hw = corps(y) * 0.96;
      const n = Math.round(hw * 70 * dense);
      for (let i = 0; i <= n; i += 1) ajouter(-hw + (2 * hw * i) / n, y + (alea() - 0.5) * 0.01, 'corps');
    }
    montagnes = [];
    const base = etroit ? Math.min(hauteur * 0.8, tete.y + t * 1.08) : hauteur * 0.8;
    const pas = etroit ? 6 : 4;
    for (let couche = 0; couche < 4; couche += 1) {
      const pts = [];
      const amp = hauteur * (0.2 - couche * 0.035);
      const graine = couche * 2.3 + 1;
      for (let x = 0; x <= largeur; x += pas) {
        const u = x / largeur;
        const creux = 1 - Math.exp(-(((u - 0.5) / 0.15) ** 2)) * 0.9;
        const pics = Math.pow(1 - Math.abs(Math.sin(u * 5.5 + graine)), 1.6) * 0.55 + Math.pow(1 - Math.abs(Math.sin(u * 13 + graine * 1.7)), 2) * 0.3 + (1 - Math.abs(Math.sin(u * 37 + graine * 3))) * 0.08 + Math.sin(u * 90 + graine) * 0.02;
        pts.push([x, base + couche * hauteur * 0.04 - pics * amp * creux]);
      }
      montagnes.push(pts);
    }
    veines = [];
    for (let i = 0; i < (etroit ? 6 : 12); i += 1) {
      const couche = montagnes[1 + (i % 3)];
      const debut = (alea() * couche.length) | 0;
      const long = 10 + ((alea() * 25) | 0);
      const pts = [];
      let derive = 0;
      for (let n = debut; n < Math.min(couche.length, debut + long); n += 1) {
        derive += (alea() - 0.4) * 5;
        pts.push([couche[n][0], couche[n][1] + 10 + Math.abs(derive)]);
      }
      if (pts.length > 4 && Math.abs(pts[0][0] - largeur / 2) > largeur * 0.12) veines.push(pts);
    }
    poussiere = Array.from({ length: etroit ? 700 : 1800 }, () => {
      const couche = montagnes[(alea() * montagnes.length) | 0];
      const p = couche[(alea() * couche.length) | 0];
      return [p[0] + (alea() - 0.5) * 8, p[1] + Math.pow(alea(), 1.8) * hauteur * 0.12, alea()];
    });
  }

  let montagnes = [];
  let veines = [];
  let poussiere = [];
  let decor = 0;

  function ligne(pts, x0, y0, t) {
    c.beginPath();
    pts.forEach(([ux, uy], i) => { const x = x0 + ux * t; const y = y0 + uy * t; if (i) c.lineTo(x, y); else c.moveTo(x, y); });
  }

  function dessiner(temps) {
    raf = requestAnimationFrame(dessiner);
    const dt = Math.min(0.05, (temps - (avant || temps)) / 1000);
    avant = temps;
    forme = cible > forme ? Math.min(cible, forme + dt / 3.4) : forme + (cible - forme) * Math.min(1, dt * 2);
    const niveau = Math.min(1, Number(window.sceneNiveau) || 0);
    const etat = body.dataset.state || 'idle';
    const parle = niveau > 0.08;
    const coeurCouleur = etat === 'working' ? [255, 90, 40] : parle ? [255, 160, 50] : [255, 120, 30];
    const lacet = calme ? 0 : Math.sin(temps / 3100) * 0.08 + (parle ? Math.sin(temps / 700) * 0.03 : 0);
    const { t, x: X, y: Y } = tete;
    const f = doux(borne(forme));
    decor += ((f > 0.92 ? 1 : 0) - decor) * Math.min(1, dt * 1.2);

    c.globalCompositeOperation = 'source-over';
    c.clearRect(0, 0, largeur, hauteur);
    const fond = c.createRadialGradient(X, Y + t * 0.35, 0, X, Y + t * 0.35, Math.max(largeur, hauteur) * 0.75);
    fond.addColorStop(0, 'rgb(7, 22, 40)');
    fond.addColorStop(1, 'rgb(2, 6, 12)');
    c.fillStyle = fond;
    c.fillRect(0, 0, largeur, hauteur);

    if (decor > 0.02) {
      const onde = borne(decor * 1.4);
      if (onde < 1) {
        c.strokeStyle = rgba(CYAN, 0.5 * (1 - onde));
        c.lineWidth = 2;
        c.beginPath();
        c.arc(X, Y + t * 0.3, Math.max(largeur, hauteur) * onde * 0.7, 0, TAU);
        c.stroke();
      }
      montagnes.forEach((pts, i) => {
        c.strokeStyle = rgba([90, 200, 255], (0.85 - i * 0.17) * decor);
        c.lineWidth = i ? 1 : 1.8;
        c.beginPath();
        pts.forEach(([x, y], n) => { if (n) c.lineTo(x, y); else c.moveTo(x, y); });
        c.stroke();
      });
      for (const [x, y, s] of poussiere) {
        c.fillStyle = rgba(s > 0.93 ? OR : CYAN, (0.25 + s * 0.6) * decor);
        c.fillRect(x, y, 0.8 + s * 1.4, 0.8 + s * 1.4);
      }
      c.globalCompositeOperation = 'lighter';
      veines.forEach((pts, i) => {
        c.strokeStyle = rgba([255, 190, 70], (0.6 + 0.3 * Math.sin(temps / 900 + i)) * decor);
        c.lineWidth = 1.6;
        c.beginPath();
        pts.forEach(([x, y], n) => { if (n) c.lineTo(x, y); else c.moveTo(x, y); });
        c.stroke();
      });
      c.globalCompositeOperation = 'source-over';
    }

    const lignes = borne((f - 0.55) / 0.45);
    if (lignes > 0) {
      const anneaux = etat === 'idle' ? 0.25 : 0.45 + niveau * 0.9;
      for (let i = 0; i < 7; i += 1) {
        const r = t * (0.3 + i * 0.05 + ((temps / 4000 + i / 7) % 1) * 0.02 * (1 + niveau * 4));
        c.strokeStyle = rgba(CYAN, (0.22 - i * 0.025) * anneaux * lignes);
        c.lineWidth = 1;
        c.beginPath();
        c.arc(X, Y + t * 0.3, r, Math.PI * 1.05, Math.PI * 1.95);
        c.stroke();
      }

      const decale = lacet * t;
      const traits = [];
      for (let y = 0.004; y < MENTON; y += 0.0105) {
        const hw = demiLargeur(y);
        const pts = [];
        for (let k = 0; k <= 28; k += 1) {
          const u = -1 + (2 * k) / 28;
          const ux = u * hw * (1 - Math.abs(lacet) * 0.5) + lacet * hw * Math.sqrt(Math.max(0, 1 - u * u));
          const onde = Math.hypot(ux / 0.155, (y - VISAGE[1]) / 0.2) < 1.1 ? Math.sin(u * 10 + temps / 240 + y * 40) * 0.0045 * (0.5 + niveau * 3) : 0;
          pts.push([ux, y + 0.012 * (1 - u * u) + onde]);
        }
        traits.push([y, pts]);
      }
      c.lineWidth = 1;
      for (const [y, pts] of traits) {
        c.strokeStyle = rgba([80, 200, 255], (0.38 + 0.18 * Math.sin(y * 30 + temps / 900)) * lignes);
        ligne(pts, X, Y, t);
        c.stroke();
      }
      c.save();
      c.beginPath();
      c.ellipse(X + decale * 0.4, Y + VISAGE[1] * t, t * 0.155, t * 0.2, 0, 0, TAU);
      c.clip();
      c.globalCompositeOperation = 'lighter';
      c.lineWidth = 1.6;
      for (const [y, pts] of traits) {
        const proche = 1 - Math.min(1, Math.abs(y - VISAGE[1]) / 0.2);
        c.strokeStyle = rgba(coeurCouleur, (0.5 + proche * 0.5) * lignes);
        ligne(pts, X, Y, t);
        c.stroke();
      }
      c.restore();

      c.save();
      c.shadowColor = rgba(CYAN, 0.9);
      c.shadowBlur = 18;
      c.strokeStyle = rgba([120, 235, 255], 0.95 * lignes);
      c.lineWidth = 3;
      const bord = [];
      for (let i = 0; i <= 90; i += 1) { const a = Math.PI + (i / 90) * Math.PI; bord.push([Math.cos(a) * 0.2, 0.25 + Math.sin(a) * 0.25]); }
      const bas = [];
      for (let y = 0.25; y <= MENTON; y += 0.01) bas.push(y);
      const gauche = bas.map((y) => [-demiLargeur(y), y]);
      const droite = bas.map((y) => [demiLargeur(y), y]);
      ligne([...gauche.reverse(), ...bord, ...droite], X + lacet * 0.02 * t, Y, t);
      c.stroke();
      c.lineWidth = 2;
      c.strokeStyle = rgba([120, 235, 255], 0.7 * lignes);
      for (const sens of [-1, 1]) {
        const pts = [];
        for (const [ex, ey] of EPAULE) pts.push([sens * ex, ey]);
        ligne(pts, X, Y, t);
        c.stroke();
      }
      c.restore();

      c.lineWidth = 1;
      for (let i = 1; i <= 9; i += 1) {
        for (const sens of [-1, 1]) {
          const pts = [];
          for (const [ex, ey] of EPAULE) if (ey > 0.6) pts.push([sens * Math.max(0.012, ex * (1 - i * 0.09)), ey + i * 0.012]);
          c.strokeStyle = rgba(CYAN, (0.32 - i * 0.025) * lignes);
          ligne(pts, X, Y, t);
          c.stroke();
        }
      }

      c.globalCompositeOperation = 'lighter';
      const visage = c.createRadialGradient(X + decale * 0.4, Y + VISAGE[1] * t, 0, X + decale * 0.4, Y + VISAGE[1] * t, t * (0.15 + niveau * 0.05));
      const intensite = (0.55 + niveau * 0.45 + Math.sin(temps / 1100) * 0.05) * lignes;
      visage.addColorStop(0, rgba([255, 200, 90], intensite * 0.8));
      visage.addColorStop(0.45, rgba(coeurCouleur, intensite * 0.45));
      visage.addColorStop(1, rgba(coeurCouleur, 0));
      c.fillStyle = visage;
      c.beginPath();
      c.ellipse(X + decale * 0.4, Y + VISAGE[1] * t, t * 0.16, t * 0.2, 0, 0, TAU);
      c.fill();

      for (let i = 0; i < 6; i += 1) {
        const sens = i % 2 ? 1 : -1;
        const ecart = (0.012 + Math.floor(i / 2) * 0.014) * sens;
        c.strokeStyle = rgba(OR, (0.35 + niveau * 0.5 + 0.1 * Math.sin(temps / 400 + i)) * lignes);
        c.lineWidth = 1.3;
        c.beginPath();
        c.moveTo(X + ecart * t * 0.4, Y + 0.55 * t);
        c.bezierCurveTo(X + ecart * t * 1.4, Y + 0.64 * t, X + ecart * t * 0.3, Y + 0.74 * t, X + ecart * t * 0.9, Y + 0.8 * t);
        c.quadraticCurveTo(X + ecart * t * 0.2, Y + 0.84 * t, X, Y + 0.86 * t);
        c.stroke();
      }
      c.globalCompositeOperation = 'source-over';
    }

    const nx = X;
    const ny = Y + 0.86 * t;
    const point = c.createRadialGradient(nx, ny, 0, nx, ny, t * (0.05 + (1 - f) * 0.04 + niveau * 0.03));
    point.addColorStop(0, 'rgba(255, 255, 255, 0.95)');
    point.addColorStop(0.3, rgba(CYAN, 0.8));
    point.addColorStop(1, rgba(CYAN, 0));
    c.fillStyle = point;
    c.beginPath();
    c.arc(nx, ny, t * 0.1, 0, TAU);
    c.fill();

    c.globalCompositeOperation = 'lighter';
    for (const p of particules) {
      const k = doux(borne((f - p.retard) / (1 - p.retard)));
            const vx = p.ux * (1 - Math.abs(lacet) * 0.5) + (p.genre === 'corps' ? 0 : lacet * 0.18 * Math.sqrt(Math.max(0, 1 - (p.ux / 0.2) ** 2)));
      const dx = vx;
      const dy = p.uy - p.noeud.y;
      if (k <= 0) continue;
      const ang = (1 - k) * p.tour;
      const r = Math.pow(k, 0.55);
      const ux = (dx * Math.cos(ang) - dy * Math.sin(ang)) * r;
      const uy = p.noeud.y + (dx * Math.sin(ang) + dy * Math.cos(ang)) * r;
      const flotte = p.genre === 'aura' ? 4 + niveau * 8 : niveau * (p.genre === 'visage' ? 3 : 1.2);
      const x = X + ux * t + Math.sin(temps / 520 + p.phase) * flotte;
      const y = Y + uy * t + Math.cos(temps / 640 + p.phase) * flotte;
      const profond = 0.55 + (p.z + 1) * 0.25;
      const couleur = p.genre === 'visage' ? coeurCouleur : p.genre === 'aura' ? [90, 200, 255] : CYAN;
      const vol = k < 1 ? 1 - k : 0;
      c.fillStyle = rgba(vol > 0.05 ? [140, 225, 255] : couleur, Math.min(1, (0.3 + 0.55 * profond) * (p.genre === 'aura' ? 0.7 : 1) + vol * 0.6));
      const s = ((p.genre === 'visage' ? 1.9 : 1.4) + vol * 1.4) * profond;
      c.fillRect(x - s / 2, y - s / 2, s, s);
    }
    c.globalCompositeOperation = 'source-over';

    if (lignes > 0.5 && largeur > 700) {
      c.font = '600 11px ui-monospace, monospace';
      c.fillStyle = rgba(CYAN, 0.75 * lignes);
      const statut = { idle: 'STATUT : VEILLE', connecting: 'STATUT : CONNEXION', live: parle ? 'STATUT : MANDE-IA PARLE' : 'STATUT : ÉCOUTE', working: 'STATUT : AGENTS AU TRAVAIL' }[etat] || 'STATUT : EN DIRECT';
      c.fillText(statut, X + t * 0.36, Y + t * 0.2);
    } else if (f > 0.02 && f < 0.95 && largeur > 700) {
      c.font = '600 11px ui-monospace, monospace';
      c.fillStyle = rgba(CYAN, 0.7);
      c.fillText(`ASSEMBLAGE… ${Math.round(f * 100)} %`, X + t * 0.36, Y + t * 0.2);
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
    if (ECOUTE.ctx.state !== 'running') await ECOUTE.ctx.resume().catch(() => {});
    if (ECOUTE.ctx.state !== 'running') {
      ECOUTE.bloque = true;
      $('#im-invite').textContent = 'Cliquez une fois sur l’écran pour activer le micro, puis tapez dans vos mains';
    }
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
      const jauge = $('#im-micro i');
      if (jauge) jauge.style.transform = `scaleX(${Math.min(1, crete / 0.3).toFixed(3)})`;
      if (crete > 0.14 && crete > ECOUTE.ambiance * 7 && rms > ECOUTE.ambiance * 2.5) {
        if (!haut) haut = maintenant;
      } else if (haut) {
        const duree = maintenant - haut;
        haut = 0;
        if (duree < 220 && maintenant - ECOUTE.dernier > 1500) { ECOUTE.dernier = maintenant; reveiller(); return; }
      } else {
        ECOUTE.ambiance = ECOUTE.ambiance * 0.97 + Math.min(rms, 0.03) * 0.03;
      }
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

  function sonReveil() {
    if (calme) return;
    try {
      const ctx = ECOUTE.ctx || (ECOUTE.ctx = new AudioContext());
      if (ctx.state === 'suspended') ctx.resume().catch(() => {});
      const t0 = ctx.currentTime + 0.02;
      const sortie = ctx.createGain();
      sortie.gain.value = 0.32;
      const reverb = ctx.createConvolver();
      const longueur = ctx.sampleRate * 2.4;
      const impulsion = ctx.createBuffer(2, longueur, ctx.sampleRate);
      for (let canal = 0; canal < 2; canal += 1) {
        const d = impulsion.getChannelData(canal);
        for (let i = 0; i < longueur; i += 1) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / longueur, 3);
      }
      reverb.buffer = impulsion;
      const humide = ctx.createGain();
      humide.gain.value = 0.55;
      sortie.connect(ctx.destination);
      sortie.connect(reverb).connect(humide).connect(ctx.destination);

      const grave = ctx.createOscillator();
      const gGrave = ctx.createGain();
      grave.type = 'sine';
      grave.frequency.setValueAtTime(110, t0);
      grave.frequency.exponentialRampToValueAtTime(42, t0 + 1.4);
      gGrave.gain.setValueAtTime(0, t0);
      gGrave.gain.linearRampToValueAtTime(0.9, t0 + 0.04);
      gGrave.gain.exponentialRampToValueAtTime(0.001, t0 + 2.2);
      grave.connect(gGrave).connect(sortie);
      grave.start(t0);
      grave.stop(t0 + 2.3);

      const bruit = ctx.createBufferSource();
      const tampon = ctx.createBuffer(1, ctx.sampleRate * 2.6, ctx.sampleRate);
      const b = tampon.getChannelData(0);
      for (let i = 0; i < b.length; i += 1) b[i] = Math.random() * 2 - 1;
      bruit.buffer = tampon;
      const filtre = ctx.createBiquadFilter();
      filtre.type = 'bandpass';
      filtre.Q.value = 3;
      filtre.frequency.setValueAtTime(220, t0);
      filtre.frequency.exponentialRampToValueAtTime(3200, t0 + 2.2);
      const gBruit = ctx.createGain();
      gBruit.gain.setValueAtTime(0, t0);
      gBruit.gain.linearRampToValueAtTime(0.35, t0 + 1.6);
      gBruit.gain.exponentialRampToValueAtTime(0.001, t0 + 2.6);
      bruit.connect(filtre).connect(gBruit).connect(sortie);
      bruit.start(t0);

      [220, 277.18, 329.63, 440, 554.37].forEach((f, i) => {
        const o = ctx.createOscillator();
        const g = ctx.createGain();
        o.type = i % 2 ? 'triangle' : 'sine';
        const debut = t0 + 0.9 + i * 0.22;
        o.frequency.setValueAtTime(f, debut);
        o.detune.setValueAtTime(-12, debut);
        o.detune.linearRampToValueAtTime(0, debut + 0.6);
        g.gain.setValueAtTime(0, debut);
        g.gain.linearRampToValueAtTime(0.16, debut + 0.25);
        g.gain.exponentialRampToValueAtTime(0.001, debut + 2.6);
        o.connect(g).connect(sortie);
        o.start(debut);
        o.stop(debut + 2.7);
      });
    } catch {}
  }

  function reveiller() {
    sonReveil();
    ECOUTE.reveil = Date.now();
    arreterEcoute();
    cible = 1;
    $('#im-invite').hidden = true;
    $('#im-micro').hidden = true;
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
      $('#im-micro').hidden = false;
      ecouterClaps();
    }
    if (etat !== 'idle') { cible = 1; $('#im-invite').hidden = true; $('#im-micro').hidden = true; }
    $('#im-raccrocher').hidden = etat === 'idle';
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
    $('#im-micro').hidden = Boolean(cible);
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
  const sourceDit = document.querySelector('#said-ai');
  function majDit() {
    if (!actif) return;
    const texte = (sourceDit?.querySelector('.flux')?.textContent || sourceDit?.textContent || '').replace(/\s+/g, ' ').trim();
    const max = largeur < 700 ? 110 : 170;
    const fin = texte.length > max ? `… ${texte.slice(texte.length - max).replace(/^\S*\s+/, '')}` : texte;
    if ($('#im-dit').textContent !== fin) $('#im-dit').textContent = fin;
  }
  if (sourceDit) new MutationObserver(majDit).observe(sourceDit, { childList: true, subtree: true, characterData: true });
  document.addEventListener('scene:dit', (ev) => { if (ev.detail.qui === 'ia' && !sourceDit) $('#im-dit').textContent = ev.detail.texte || ''; });
  document.addEventListener('scene:compte', (ev) => {
    const note = $('#im-compte');
    note.textContent = `Connecté avec ${ev.detail.compte || 'un autre compte'} : Courrier et Réseaux sont réservés au compte propriétaire (GMAIL_PROPRIETAIRE dans .env).`;
    note.hidden = false;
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
  $('#im-raccrocher').addEventListener('pointerdown', (ev) => ev.stopPropagation());
  $('#im-raccrocher').addEventListener('click', () => {
    if (window.sceneAppel?.()) window.sceneBasculerAppel?.();
    ECOUTE.reveil = 0;
  });
  function debloquer() {
    if (!ECOUTE.bloque) return false;
    ECOUTE.bloque = false;
    ECOUTE.ctx?.resume?.().catch(() => {});
    $('#im-invite').textContent = 'Tapez dans vos mains pour réveiller Mande-IA';
    return true;
  }
  document.addEventListener('keydown', () => { if (actif) debloquer(); }, true);
  racine.addEventListener('pointerdown', () => {
    if (debloquer()) return;
    ECOUTE.ctx?.resume?.().catch(() => {});
    if (!window.sceneAppel?.() && cible === 0) reveiller();
  });
  window.sceneImmersif = { ouvrir, fermer, reveiller, actif: () => actif };
  if (new URLSearchParams(location.search).get('immersif') === '1') addEventListener('load', () => setTimeout(ouvrir, 300));
})();
