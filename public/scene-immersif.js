(() => {
  const $ = (s) => document.querySelector(s);
  if (location.pathname.replace(/\/+$/, '') !== '/agentconnector') { $('[data-cmd="immersif"]')?.closest('.opt').remove(); return; }
  document.title = 'Mande-IA · Agent Connecteur';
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
    <canvas class="im-dessus"></canvas>
    <div class="im-haut"><span class="im-marque">MANDE-IA</span><span class="im-etat" id="im-etat">En veille</span><span class="im-heure" id="im-heure"></span></div>
    <p class="im-invite" id="im-invite">Tapez dans vos mains pour réveiller Mande-IA</p>
    <div class="im-micro" id="im-micro" title="Ce que le micro entend"><i></i></div>
    <div class="im-preuve" id="im-preuve" hidden></div>
    <aside class="im-tableau" id="im-tableau" hidden><div class="im-tab-tete" id="im-tab-tete"></div><header><i></i><b id="im-tab-agent"></b><small id="im-tab-etat"></small></header><p class="im-tab-demande" id="im-tab-demande"></p><p class="im-tab-texte" id="im-tab-texte"></p></aside>
    <p class="im-dit" id="im-dit" aria-live="polite"></p>
    <ul class="im-agents" id="im-agents"></ul>
    <p class="im-compte" id="im-compte" hidden></p>
    <button class="im-raccrocher" id="im-raccrocher" type="button" hidden>Terminer l’appel</button>
    <p class="im-aide">Clap : réveiller · Espace ou bouton rouge : terminer l’appel · Échap : quitter</p>
    <p class="im-credit">Tête 3D : Lee Perry-Smith, Infinite-Realities (CC BY 3.0)</p>`;
  document.body.append(racine);
  const toile = racine.querySelector('canvas');
  const c = toile.getContext('2d');
  const dessus = racine.querySelector('.im-dessus');
  const d = dessus.getContext('2d');
  let essai3D = false;
  const faisceaux = new Map();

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
  const VISAGE = [0, 0.35];
  const BOUCHE = 0.44;
  const lisse = (a, b, v) => { const k = borne((v - a) / (b - a)); return k * k * (3 - 2 * k); };
  const PROFIL = [[0.2, 0.19], [0.26, 0.191], [0.32, 0.187], [0.37, 0.18], [0.42, 0.167], [0.465, 0.147], [0.5, 0.12], [0.525, 0.092], [0.545, 0.062], [0.556, 0.034], [0.56, 0]];
  function demiLargeur(y) {
    if (y < TETE_HAUT || y > MENTON) return 0;
    if (y < 0.2) return 0.19 * Math.pow(Math.max(0, 1 - Math.pow((0.2 - y) / 0.2, 2.4)), 1 / 2.4);
    for (let i = 1; i < PROFIL.length; i += 1) {
      if (y <= PROFIL[i][0]) {
        const a = PROFIL[Math.max(0, i - 2)][1];
        const b = PROFIL[i - 1][1];
        const d = PROFIL[i][1];
        const e = PROFIL[Math.min(PROFIL.length - 1, i + 1)][1];
        const v = (y - PROFIL[i - 1][0]) / (PROFIL[i][0] - PROFIL[i - 1][0]);
        return Math.max(0, 0.5 * (2 * b + (d - a) * v + (2 * a - 5 * b + 4 * d - e) * v * v + (3 * b - a - 3 * d + e) * v * v * v));
      }
    }
    return 0;
  }
  const bosse = (x, y, cx, cy, sx, sy) => Math.exp(-(((x - cx) / sx) ** 2) - (((y - cy) / sy) ** 2));
  function relief(x, y) {
    if (y < 0.2 || y > MENTON) return 0;
    const ax = Math.abs(x);
    let z = 0.5 * bosse(ax, y, 0.068, 0.247, 0.05, 0.013) - 0.9 * bosse(ax, y, 0.071, 0.287, 0.036, 0.02);
    if (y > 0.25 && y < 0.4) {
      const n = borne((y - 0.255) / 0.12);
      z += (0.35 + 1.2 * n * n) * Math.exp(-((x / (0.009 + 0.017 * n)) ** 2)) * (1 - lisse(0.374, 0.394, y));
    }
    z += 0.6 * bosse(ax, y, 0.027, 0.375, 0.013, 0.01) + 0.35 * bosse(ax, y, 0.105, 0.345, 0.045, 0.04);
    z += 0.65 * bosse(x, y, 0, 0.429, 0.042, 0.008) + 0.75 * bosse(x, y, 0, 0.454, 0.036, 0.01) + 0.6 * bosse(x, y, 0, 0.522, 0.036, 0.022);
    return z;
  }
  function machoire(x, y, o) {
    if (o < 0.004 || y < 0.41) return 0;
    const m = Math.pow(Math.max(0, 1 - (x / 0.05) ** 2), 0.7);
    if (y < BOUCHE) return -o * 0.005 * m * lisse(0.41, BOUCHE, y);
    const bas = lisse(BOUCHE, 0.52, y);
    return o * (0.026 * m * (1 - bas * 0.5) + 0.013 * bas);
  }
  function oreille(y) {
    if (y < 0.258 || y > 0.383) return 0;
    return 0.036 * Math.pow(Math.sin((Math.PI * (y - 0.258)) / 0.125), 0.7) * (1 - 0.35 * lisse(0.33, 0.383, y));
  }
  function pose(x, y, o, lac, z = relief(x, y), hw = demiLargeur(y)) {
    const u = hw < 0.002 ? 1 : Math.max(-1, Math.min(1, x / hw));
    const r = Math.sqrt(1 - u * u);
    return [x * (1 - Math.abs(lac) * 0.5) + lac * hw * r, y + 0.012 * (1 - u * u) - z * 0.021 + machoire(x, y, o)];
  }
  const GRILLE = [];
  for (let y = 0.004; y < MENTON; y += 0.0105) {
    const hw = demiLargeur(y);
    const n = y > 0.22 ? 64 : 32;
    const xs = [];
    for (let k = 0; k <= n; k += 1) { const x = (-1 + (2 * k) / n) * hw; xs.push([x, relief(x, y)]); }
    GRILLE.push({ y, hw, ow: oreille(y), xs });
  }
  const EPAULE = (() => {
    const pts = [];
    const [p0, p1, p2, p3] = [[0.085, 0.53], [0.095, 0.68], [0.3, 0.72], [0.47, 0.84]];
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
    dessus.width = toile.width;
    dessus.height = toile.height;
    d.setTransform(ratio, 0, 0, ratio, 0, 0);
    const etroit = largeur < 700;
    const t = etroit ? Math.min(hauteur * 0.56, largeur * 0.96) : Math.min(hauteur * 0.74, largeur * 0.62);
    tete = { t, x: largeur / 2, y: etroit ? hauteur * 0.12 : hauteur * 0.1 };
    const noeud = { x: 0, y: 0.86 };
    particules = [];
    const ajouter = (ux, uy, genre) => {
      const a = (alea() - 0.5) * 0.6;
      particules.push({ ux, uy, rel: genre === 'corps' || genre === 'aura' ? 0 : relief(ux, uy), hw: demiLargeur(uy), genre, z: alea() * 2 - 1, tour: 2.2 + alea() * 1.6 + a, phase: alea() * TAU, retard: alea() * 0.4, noeud });
    };
    const dense = etroit ? 0.55 : 1;
    for (let y = 0.004; y < MENTON; y += 0.0105) {
      const hw = demiLargeur(y);
      const n = Math.round(hw * 160 * dense);
      for (let i = 0; i <= n; i += 1) {
        const ux = -hw + (2 * hw * i) / n + (alea() - 0.5) * 0.004;
        const visage = Math.hypot(ux / 0.15, (y - VISAGE[1]) / 0.2) < 1;
        ajouter(ux, y, visage ? 'visage' : 'tete');
      }
      const ow = oreille(y);
      if (ow > 0.004) {
        for (const sens of [-1, 1]) {
          const m = Math.max(1, Math.round(ow * 160 * dense));
          for (let i = 0; i <= m; i += 1) ajouter(sens * (hw + (ow * i) / m), y, 'oreille');
        }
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
  let bouche = 0;

  function ligne(pts, x0, y0, t) {
    c.beginPath();
    pts.forEach(([ux, uy], i) => { const x = x0 + ux * t; const y = y0 + uy * t; if (i) c.lineTo(x, y); else c.moveTo(x, y); });
  }

  function dessiner(temps) {
    raf = requestAnimationFrame(dessiner);
    const dt = Math.min(0.05, (temps - (avant || temps)) / 1000);
    avant = temps;
    forme = cible > forme ? Math.min(cible, forme + dt / 2) : forme + (cible - forme) * Math.min(1, dt * 2);
    const niveau = Math.min(1, Number(window.sceneNiveau) || 0);
    const voix = Math.min(1, Number(window.sceneNiveauIA) || 0);
    const vise = voix > 0.05 ? Math.min(1, voix * 1.8) * (0.55 + 0.45 * Math.abs(Math.sin(temps / 85) * Math.cos(temps / 230))) : 0;
    bouche += (vise - bouche) * Math.min(1, dt * (vise > bouche ? 22 : 12));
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
    const en3D = Boolean(window.sceneTete3D?.pret);
    const cycle = (temps % 4300) / 4300;
    const paupiere = cycle > 0.965 ? Math.abs(Math.cos(((cycle - 0.965) / 0.035) * Math.PI)) : 1;
    if (en3D) {
      window.sceneTete3D.dessiner({ largeur, hauteur, x: X, haut: Y, t, forme: f, niveau, bouche, lacet, chaud: coeurCouleur, temps, paupiere });
      dessinerDessus(temps, { X, Y, t, f, lignes, niveau, lacet });
    }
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

      if (!en3D) {
      const decale = lacet * t;
      const o = bouche;
      const P = (x, y, z) => pose(x, y, o, lacet, z);
      const traits = [];
      for (const { y, hw, ow, xs } of GRILLE) {
        const pts = [];
        for (const [x, z] of xs) {
          const [px, py] = pose(x, y, o, lacet, z, hw);
          const onde = Math.hypot(x / 0.155, (y - VISAGE[1]) / 0.2) < 1.1 ? Math.sin(x * 60 + temps / 240 + y * 40) * 0.0016 * (0.3 + niveau) : 0;
          pts.push([px, py + onde]);
        }
        traits.push([y, pts]);
        if (ow > 0.003) {
          for (const sens of [-1, 1]) {
            const bout = [];
            for (let k = 0; k <= 6; k += 1) bout.push(pose(sens * (hw + (ow * k) / 6), y, o, lacet, 0, hw));
            traits.push([y, bout, 'oreille']);
          }
        }
      }
      c.lineWidth = 1;
      for (const [y, pts, genre] of traits) {
        c.strokeStyle = rgba([80, 200, 255], (genre ? 0.5 : 0.38 + 0.18 * Math.sin(y * 30 + temps / 900)) * lignes);
        ligne(pts, X, Y, t);
        c.stroke();
      }
      c.save();
      c.beginPath();
      c.ellipse(X + decale * 0.4, Y + VISAGE[1] * t, t * 0.155, t * 0.2, 0, 0, TAU);
      c.clip();
      c.globalCompositeOperation = 'lighter';
      c.lineWidth = 1.6;
      for (const [y, pts, genre] of traits) {
        if (genre) continue;
        const proche = 1 - Math.min(1, Math.abs(y - VISAGE[1]) / 0.2);
        c.strokeStyle = rgba(coeurCouleur, (0.5 + proche * 0.5) * lignes);
        ligne(pts, X, Y, t);
        c.stroke();
      }
      c.restore();

      const levre = (s0, h) => { const v = 1 - s0 * s0; return h * Math.pow(Math.max(0, v), 0.8); };
      const LB = 0.048;
      const haut = [];
      const fente = [];
      const fenteBas = [];
      const bas = [];
      for (let i = 0; i <= 24; i += 1) {
        const s0 = -1 + i / 12;
        const x = s0 * LB;
        haut.push(P(x, BOUCHE - levre(s0, 0.012) + 0.004 * Math.exp(-((s0 / 0.2) ** 2)) * (1 - s0 * s0)));
        fente.push(P(x, BOUCHE - 0.0005));
        fenteBas.push(P(x, BOUCHE + 0.0005));
        bas.push(P(x, BOUCHE + levre(s0, 0.017)));
      }
      if (o > 0.03) {
        c.fillStyle = `rgba(6, 4, 10, ${0.92 * lignes})`;
        ligne([...fente, ...fenteBas.slice().reverse()], X, Y, t);
        c.fill();
        const gorge = c.createRadialGradient(X + fente[12][0] * t, Y + (fente[12][1] + fenteBas[12][1]) * 0.5 * t, 0, X + fente[12][0] * t, Y + (fente[12][1] + fenteBas[12][1]) * 0.5 * t, t * 0.04);
        gorge.addColorStop(0, rgba(BRAISE, 0.35 * o * lignes));
        gorge.addColorStop(1, rgba(BRAISE, 0));
        c.fillStyle = gorge;
        c.fill();
      }

      const regard = Math.sin(temps / 2300) * 0.006 + lacet * 0.02;
      c.save();
      c.globalCompositeOperation = 'lighter';
      c.lineCap = 'round';
      c.strokeStyle = rgba([150, 240, 255], 0.9 * lignes);
      c.lineWidth = 1.8;
      for (const sens of [-1, 1]) {
        const cx = sens * 0.071;
        const dessus = [];
        const dessous = [];
        const sourcil = [];
        for (let i = 0; i <= 16; i += 1) {
          const s0 = -1 + i / 8;
          const x = cx + s0 * 0.032;
          const bord = Math.pow(1 - s0 * s0, 0.75);
          dessus.push(P(x, 0.287 - (0.011 * bord - sens * s0 * 0.0015) * paupiere));
          dessous.push(P(x, 0.287 + 0.0075 * bord * paupiere));
          const sx = cx + s0 * 0.042 + sens * 0.004;
          sourcil.push(P(sx, 0.254 - 0.009 * Math.pow(1 - ((s0 - sens * 0.25) / 1.25) ** 2, 0.6) - niveau * 0.004));
        }
        ligne(dessus, X, Y, t);
        c.stroke();
        ligne(dessous, X, Y, t);
        c.stroke();
        c.lineWidth = 2.6;
        c.strokeStyle = rgba([120, 225, 255], 0.75 * lignes);
        ligne(sourcil, X, Y, t);
        c.stroke();
        c.lineWidth = 1.8;
        c.strokeStyle = rgba([150, 240, 255], 0.9 * lignes);
        if (paupiere > 0.25) {
          const [ix, iy] = P(cx + regard, 0.2875);
          const oeil = c.createRadialGradient(X + ix * t, Y + iy * t, 0, X + ix * t, Y + iy * t, t * 0.0105);
          oeil.addColorStop(0, `rgba(255, 255, 255, ${0.95 * lignes})`);
          oeil.addColorStop(0.35, rgba([110, 235, 255], 0.9 * lignes));
          oeil.addColorStop(1, rgba(CYAN, 0));
          c.fillStyle = oeil;
          c.beginPath();
          c.ellipse(X + ix * t, Y + iy * t, t * 0.0105, t * 0.0105 * Math.min(1, paupiere * 1.2), 0, 0, TAU);
          c.fill();
        }
      }
      c.lineWidth = 1.5;
      c.strokeStyle = rgba([150, 240, 255], 0.55 * lignes);
      for (const sens of [-1, 1]) {
        const arete = [];
        for (let y = 0.268; y <= 0.36; y += 0.004) arete.push(P(sens * (0.009 + 0.012 * borne((y - 0.27) / 0.09) ** 1.5), y));
        ligne(arete, X, Y, t);
        c.stroke();
      }
      c.lineWidth = 1.8;
      c.strokeStyle = rgba([255, 205, 120], 0.85 * lignes);
      const narines = [];
      for (let i = 0; i <= 30; i += 1) {
        const s0 = -1 + i / 15;
        narines.push(P(s0 * 0.034, 0.37 + 0.012 * Math.pow(1 - s0 * s0, 0.6) - 0.0035 * Math.exp(-((s0 / 0.25) ** 2))));
      }
      ligne(narines, X, Y, t);
      c.stroke();
      for (const sens of [-1, 1]) {
        const aile = [];
        for (let i = 0; i <= 10; i += 1) { const a = (i / 10) * Math.PI * 0.75; aile.push(P(sens * (0.029 + Math.sin(a) * 0.006), 0.36 + (1 - Math.cos(a)) * 0.006)); }
        ligne(aile, X, Y, t);
        c.stroke();
      }
      for (const [l, a] of [[7, 0.12], [2, 0.85]]) {
        c.lineWidth = l;
        c.strokeStyle = rgba([255, 175, 90], (a + o * 0.1) * lignes);
        ligne(haut, X, Y, t);
        c.stroke();
        ligne(bas, X, Y, t);
        c.stroke();
      }
      c.lineWidth = 1.4;
      c.strokeStyle = rgba([255, 220, 160], 0.9 * lignes);
      ligne(fente, X, Y, t);
      c.stroke();
      if (o > 0.03) { ligne(fenteBas, X, Y, t); c.stroke(); }
      c.restore();

      c.save();
      c.shadowColor = rgba(CYAN, 0.9);
      c.shadowBlur = 18;
      c.strokeStyle = rgba([120, 235, 255], 0.95 * lignes);
      c.lineWidth = 3;
      const ys = [];
      for (let y = 0; y < 0.06; y += 0.002) ys.push(y);
      for (let y = 0.06; y <= MENTON + 1e-6; y += 0.006) ys.push(Math.min(MENTON, y));
      const gauche = ys.map((y) => P(-demiLargeur(y), y, 0));
      const droite = ys.map((y) => P(demiLargeur(y), y, 0));
      ligne([...gauche.reverse(), ...droite], X, Y, t);
      c.stroke();
      c.lineWidth = 2.2;
      for (const sens of [-1, 1]) {
        const ext = [];
        const int = [];
        for (let y = 0.258; y <= 0.383; y += 0.003) {
          const hw = demiLargeur(y);
          ext.push(P(sens * (hw + oreille(y)), y, 0));
          if (y > 0.272 && y < 0.36) int.push(P(sens * (hw + oreille(y) * 0.55), y + 0.004, 0));
        }
        ligne(ext, X, Y, t);
        c.stroke();
        c.lineWidth = 1.4;
        ligne(int, X, Y, t);
        c.stroke();
        c.lineWidth = 2.2;
      }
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
    }

    const nx = X;
    const ny = Y + 0.86 * t;
    if (!en3D) {
    const point = c.createRadialGradient(nx, ny, 0, nx, ny, t * (0.05 + (1 - f) * 0.04 + niveau * 0.03));
    point.addColorStop(0, 'rgba(255, 255, 255, 0.95)');
    point.addColorStop(0.3, rgba(CYAN, 0.8));
    point.addColorStop(1, rgba(CYAN, 0));
    c.fillStyle = point;
    c.beginPath();
    c.arc(nx, ny, t * 0.1, 0, TAU);
    c.fill();
    }

    c.globalCompositeOperation = 'lighter';
    for (const p of particules) {
      const k = doux(borne((f - p.retard) / (1 - p.retard)));
      if (k <= 0 || (en3D && p.genre !== 'aura')) continue;
      const [vx, vy] = p.genre === 'corps' || p.genre === 'aura' ? [p.ux * (1 - Math.abs(lacet) * 0.5), p.uy] : pose(p.ux, p.uy, bouche, lacet, p.rel, p.hw);
      const dx = vx;
      const dy = vy - p.noeud.y;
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
      const statut = { idle: 'STATUT : VEILLE', connecting: 'STATUT : CONNEXION', live: body.dataset.voice === 'ai' ? `STATUT : ${(body.dataset.agent || 'Mande-IA').toUpperCase()} PARLE` : 'STATUT : ÉCOUTE', working: 'STATUT : AGENTS AU TRAVAIL' }[etat] || 'STATUT : EN DIRECT';
      c.fillText(statut, X + t * 0.36, Y + t * 0.2);
    } else if (f > 0.02 && f < 0.95 && largeur > 700) {
      c.font = '600 11px ui-monospace, monospace';
      c.fillStyle = rgba(CYAN, 0.7);
      c.fillText(`ASSEMBLAGE… ${Math.round(f * 100)} %`, X + t * 0.36, Y + t * 0.2);
    }
  }

  function dessinerDessus(temps, { X, Y, t, f, lignes, niveau, lacet }) {
    d.clearRect(0, 0, largeur, hauteur);
    if (lignes <= 0) return;
    const e = (0.6 * t) / 5.02;
    const yo = Y + 2.72 * e;
    const oreilles = [-1, 1].map((sens) => [X + sens * 2.5 * e * (1 - sens * lacet * 0.9), yo, sens]);
    d.globalCompositeOperation = 'lighter';
    for (const [ox, oy, sens] of oreilles) {
      const pulse = 1 + niveau * 0.35 + Math.sin(temps / 600) * 0.04;
      for (const [r, a, w] of [[0.07, 0.35, 1], [0.05, 0.6, 1.5], [0.03, 0.9, 2.2]]) {
        d.strokeStyle = rgba(r === 0.03 ? BRAISE : CYAN, a * lignes);
        d.lineWidth = w;
        d.beginPath();
        d.arc(ox, oy, r * t * pulse, 0, TAU);
        d.stroke();
      }
      const tour = temps / 900 * sens;
      d.strokeStyle = rgba([150, 240, 255], 0.85 * lignes);
      d.lineWidth = 2.2;
      for (let k = 0; k < 3; k += 1) { d.beginPath(); d.arc(ox, oy, 0.085 * t * pulse, tour + (k * TAU) / 3, tour + (k * TAU) / 3 + 0.9); d.stroke(); }
      const coeur = d.createRadialGradient(ox, oy, 0, ox, oy, 0.035 * t * pulse);
      coeur.addColorStop(0, `rgba(255, 255, 255, ${0.95 * lignes})`);
      coeur.addColorStop(0.4, rgba(CYAN, 0.7 * lignes));
      coeur.addColorStop(1, rgba(CYAN, 0));
      d.fillStyle = coeur;
      d.beginPath();
      d.arc(ox, oy, 0.035 * t * pulse, 0, TAU);
      d.fill();
      d.lineWidth = 1.2;
      for (let k = -2; k <= 2; k += 1) {
        const y = oy + k * 0.018 * t;
        const x0 = ox + sens * 0.1 * t;
        const long = (0.22 + 0.08 * Math.abs(Math.sin(k * 1.7 + 1))) * t;
        const x1 = x0 + sens * long;
        d.strokeStyle = rgba(k ? CYAN : BRAISE, (k ? 0.45 : 0.75) * lignes);
        d.beginPath();
        d.moveTo(x0, y);
        d.lineTo(x1, y);
        d.lineTo(x1 + sens * 0.03 * t, y + (k > 0 ? 1 : -1) * 0.025 * t);
        d.stroke();
        const curseur = x0 + sens * long * ((temps / 1400 + k * 0.23 + 2) % 1);
        d.fillStyle = rgba([200, 250, 255], 0.9 * lignes);
        d.fillRect(curseur - 2, y - 1.5, 4, 3);
      }
    }
    const maintenant = performance.now();
    for (const [id, fx] of faisceaux) {
      if (fx.fin && maintenant > fx.fin) { faisceaux.delete(id); continue; }
      const puce = puces.get(id);
      if (!puce) continue;
      const boite = puce.getBoundingClientRect();
      const base = racine.getBoundingClientRect();
      const cx = boite.left - base.left + boite.width / 2;
      const cy = boite.top - base.top;
      const [ox, oy] = cx < X ? oreilles[0] : oreilles[1];
      const fondu = fx.fin ? borne((fx.fin - maintenant) / 1800) : borne((maintenant - fx.debut) / 400);
      const couleur = fx.mode === 'error' ? [255, 90, 90] : fx.fin ? [255, 200, 90] : [120, 235, 255];
      const mx = (ox + cx) / 2 + (cx < X ? -1 : 1) * 0.08 * t;
      const my = (oy + cy) / 2;
      for (const [l, a] of [[7, 0.15], [2.2, 0.9]]) {
        d.strokeStyle = rgba(couleur, a * fondu);
        d.lineWidth = l;
        d.beginPath();
        d.moveTo(ox, oy);
        d.quadraticCurveTo(mx, my, cx, cy);
        d.stroke();
      }
      for (let k = 0; k < 3; k += 1) {
        const u = ((maintenant - fx.debut) / 900 + k / 3) % 1;
        const v = fx.fin ? 1 - u : u;
        const px = (1 - v) * (1 - v) * ox + 2 * (1 - v) * v * mx + v * v * cx;
        const py = (1 - v) * (1 - v) * oy + 2 * (1 - v) * v * my + v * v * cy;
        const g = d.createRadialGradient(px, py, 0, px, py, 9);
        g.addColorStop(0, `rgba(255, 255, 255, ${fondu})`);
        g.addColorStop(1, rgba(couleur, 0));
        d.fillStyle = g;
        d.beginPath();
        d.arc(px, py, 9, 0, TAU);
        d.fill();
      }
    }
    d.globalCompositeOperation = 'source-over';
  }

  const ECOUTE = { flux: null, ctx: null, analyseur: null, donnees: null, ambiance: 0.01, dernier: 0, minuterie: 0, reveil: 0 };

  // Un clap est bref, riche en aigus et entouré de silence ; une syllabe est suivie d'une autre. La voix ne réveille donc pas la scène.
  const SEC = 0.02;

  async function ecouterClaps() {
    if (ECOUTE.flux || ECOUTE.demande || window.sceneAppel?.()) return;
    ECOUTE.demande = true;
    try {
      const flux = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
      if (!actif || cible || window.sceneAppel?.()) { flux.getTracks().forEach((t) => t.stop()); return; }
      ECOUTE.flux = flux;
    } catch {
      $('#im-invite').textContent = 'Autorisez le micro pour réveiller Mande-IA d’un clap, ou appuyez sur Espace.';
      return;
    } finally { ECOUTE.demande = false; }
    ECOUTE.ctx = ECOUTE.ctx || new AudioContext();
    if (ECOUTE.ctx.state !== 'running') await ECOUTE.ctx.resume().catch(() => {});
    if (ECOUTE.ctx.state !== 'running') {
      ECOUTE.bloque = true;
      $('#im-invite').textContent = 'Cliquez une fois sur l’écran pour activer le micro, puis tapez dans vos mains';
    }
    if (!ECOUTE.flux) return;
    const source = ECOUTE.ctx.createMediaStreamSource(ECOUTE.flux);
    ECOUTE.analyseur = ECOUTE.ctx.createAnalyser();
    ECOUTE.analyseur.fftSize = 512;
    ECOUTE.donnees = new Float32Array(ECOUTE.analyseur.fftSize);
    source.connect(ECOUTE.analyseur);
    let haut = 0;
    let sec = false;
    let calmeAvant = false;
    let dernierBruit = 0;
    let clapA = 0;
    const lire = () => {
      if (!ECOUTE.analyseur) return;
      ECOUTE.analyseur.getFloatTimeDomainData(ECOUTE.donnees);
      let crete = 0;
      let somme = 0;
      let aigu = 0;
      let avant = ECOUTE.donnees[0];
      for (const v of ECOUTE.donnees) { const a = Math.abs(v); if (a > crete) crete = a; somme += v * v; aigu += (v - avant) ** 2; avant = v; }
      const rms = Math.sqrt(somme / ECOUTE.donnees.length);
      const maintenant = performance.now();
      const jauge = $('#im-micro i');
      if (jauge) jauge.style.transform = `scaleX(${Math.min(1, crete / 0.3).toFixed(3)})`;
      if (crete > 0.14 && crete > ECOUTE.ambiance * 7 && rms > ECOUTE.ambiance * 2.5) {
        if (!haut) { haut = maintenant; sec = false; calmeAvant = Boolean(clapA) || maintenant - dernierBruit > 250; clapA = 0; }
        if (aigu > somme * SEC) sec = true;
      } else if (haut) {
        const duree = maintenant - haut;
        haut = 0;
        dernierBruit = maintenant;
        if (sec && duree < 160 && calmeAvant) clapA = maintenant;
      } else {
        ECOUTE.ambiance = ECOUTE.ambiance * 0.97 + Math.min(rms, 0.03) * 0.03;
      }
      if (clapA && maintenant - clapA > 220 && maintenant - ECOUTE.dernier > 1500) { ECOUTE.dernier = maintenant; reveiller(); return; }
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

  const MICRO_OUVERT = 1500;

  function sonReveil() {
    if (calme) return;
    try {
      const ctx = ECOUTE.ctx || (ECOUTE.ctx = new AudioContext());
      if (ctx.state === 'suspended') ctx.resume().catch(() => {});
      const t0 = ctx.currentTime + 0.03;
      const compresseur = ctx.createDynamicsCompressor();
      compresseur.threshold.value = -14;
      compresseur.ratio.value = 4;
      const sortie = ctx.createGain();
      sortie.gain.value = 0.6;
      const saturation = ctx.createWaveShaper();
      saturation.curve = Float32Array.from({ length: 1024 }, (_, i) => Math.tanh((i / 511.5 - 1) * 2.2));
      const grave = ctx.createBiquadFilter();
      grave.type = 'lowpass';
      grave.frequency.value = 1400;
      sortie.connect(saturation).connect(grave).connect(compresseur).connect(ctx.destination);

      const tampon = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
      const donnees = tampon.getChannelData(0);
      for (let i = 0; i < donnees.length; i += 1) donnees[i] = Math.random() * 2 - 1;
      const bruit = (debut, fin, filtre, frequences, volume, montee) => {
        const source = ctx.createBufferSource();
        source.buffer = tampon;
        const f = ctx.createBiquadFilter();
        f.type = filtre;
        f.Q.value = 1.2;
        f.frequency.setValueAtTime(frequences[0], debut);
        f.frequency.exponentialRampToValueAtTime(frequences[1], fin);
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.0001, debut);
        g.gain.exponentialRampToValueAtTime(volume, debut + montee);
        g.gain.exponentialRampToValueAtTime(0.0001, fin);
        source.connect(f).connect(g).connect(sortie);
        source.start(debut);
        source.stop(fin + 0.05);
      };
      const ton = (type, debut, fin, frequences, volume, montee = 0.01) => {
        const o = ctx.createOscillator();
        const g = ctx.createGain();
        o.type = type;
        o.frequency.setValueAtTime(frequences[0], debut);
        o.frequency.exponentialRampToValueAtTime(frequences[1], fin);
        g.gain.setValueAtTime(0.0001, debut);
        g.gain.exponentialRampToValueAtTime(volume, debut + montee);
        g.gain.exponentialRampToValueAtTime(volume * 0.12, fin - 0.35);
        g.gain.linearRampToValueAtTime(0, fin);
        o.connect(g).connect(sortie);
        o.start(debut);
        o.stop(fin + 0.05);
      };

      bruit(t0, t0 + 0.22, 'bandpass', [400, 2600], 0.35, 0.18);
      const choc = t0 + 0.22;
      const fin = t0 + 2;
      ton('sine', choc, fin, [190, 40], 1, 0.008);
      ton('triangle', choc, fin, [240, 62], 0.45, 0.006);
      ton('sawtooth', choc, fin, [110, 55], 0.3, 0.02);
      ton('sawtooth', choc, fin, [111.5, 55.4], 0.3, 0.02);
      ton('sine', choc, fin, [55, 36], 0.7, 0.05);
      bruit(choc, choc + 0.4, 'lowpass', [1800, 160], 0.8, 0.004);
      bruit(choc + 0.05, choc + 1.5, 'bandpass', [1500, 500], 0.12, 0.2);
    } catch {}
  }

  const silenceRestant = () => (ECOUTE.reveil ? Math.max(0, ECOUTE.reveil + (calme ? 300 : MICRO_OUVERT) - Date.now()) : 0);

  function reveiller() {
    sonReveil();
    ECOUTE.reveil = Date.now();
    arreterEcoute();
    cible = 1;
    $('#im-invite').hidden = true;
    $('#im-micro').hidden = true;
    racine.classList.add('is-reveil');
    setTimeout(() => racine.classList.remove('is-reveil'), 900);
    if (!window.sceneAppel?.()) setTimeout(() => { if (!window.sceneAppel?.()) window.sceneBasculerAppel?.(); }, 50);
  }

  function majEtat() {
    const etat = body.dataset.state || 'idle';
    const textes = { idle: 'En veille', connecting: 'Connexion…', live: 'En écoute', working: 'Agents au travail' };
    const texte = body.dataset.voice === 'ai' ? `${body.dataset.agent || 'Mande-IA'} parle` : etat === 'live' && silenceRestant() > 0 ? 'Un instant…' : textes[etat] || 'En direct';
    if ($('#im-etat').textContent !== texte) $('#im-etat').textContent = texte;
    $('#im-etat').dataset.etat = etat;
    if (etat !== 'idle') ECOUTE.libre = Date.now() + 2500;
    if (etat === 'idle' && actif && Date.now() - ECOUTE.reveil > 8000 && Date.now() > (ECOUTE.libre || 0)) {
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
    if (!essai3D && window.sceneTete3D) {
      essai3D = true;
      window.sceneTete3D.charger(racine, toile).catch(() => false);
    }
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
      li.innerHTML = '<b></b><small>prêt</small>';
      li.prepend(window.sceneTetes ? window.sceneTetes.creer(a.id, a.nom) : document.createElement('i'));
      li.querySelector('b').textContent = a.nom;
      if (a.preuve === 'réel') li.classList.add('is-reel');
      puces.set(a.id, li);
      return li;
    }));
  });
  document.addEventListener('scene:agent', (ev) => {
    const { id, mode } = ev.detail;
    if (mode === 'speaking') { if (!faisceaux.has(id)) faisceaux.set(id, { debut: performance.now(), fin: 0, mode }); else faisceaux.get(id).fin = 0; }
    else if (mode === 'working') faisceaux.set(id, { debut: performance.now(), fin: 0, mode });
    else if (faisceaux.has(id)) Object.assign(faisceaux.get(id), { fin: performance.now() + 1800, mode });
    const li = puces.get(id);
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
  const TAB = { texte: '', n: 0, minuterie: 0, cache: 0 };
  function teteTableau(id) {
    const cadre = $('#im-tab-tete');
    if (cadre.dataset.id === id) return;
    cadre.dataset.id = id || '';
    cadre.replaceChildren(...(window.sceneTetes && puces.has(id) ? [window.sceneTetes.creer(id, '')] : []));
  }
  function ecrireTableau() {
    clearInterval(TAB.minuterie);
    TAB.enCours = true;
    TAB.n = 0;
    TAB.reste = 0;
    TAB.silence = 0;
    const cible = $('#im-tab-texte');
    TAB.minuterie = setInterval(() => {
      const parle = body.dataset.voice === 'ai';
      TAB.silence = parle ? 0 : TAB.silence + 0.05;
      const vitesse = parle ? 15 : TAB.silence > 3 ? 60 : 9;
      TAB.reste += vitesse * 0.05;
      const pas = Math.floor(TAB.reste);
      if (!pas) return;
      TAB.reste -= pas;
      TAB.n = Math.min(TAB.texte.length, TAB.n + pas);
      cible.textContent = TAB.texte.slice(0, TAB.n);
      if (cible.scrollHeight - cible.scrollTop - cible.clientHeight < 60) cible.scrollTop = cible.scrollHeight;
      cible.classList.toggle('is-ecrit', TAB.n < TAB.texte.length);
      if (TAB.n >= TAB.texte.length && !TAB.partiel) { clearInterval(TAB.minuterie); TAB.enCours = false; }
    }, 50);
  }

  const autreParle = (nom) => Boolean(body.dataset.agent) && body.dataset.agent !== nom;

  document.addEventListener('scene:log', (ev) => {
    if (autreParle(ev.detail.nom)) return;
    clearTimeout(TAB.cache);
    clearInterval(TAB.minuterie);
    TAB.enCours = false;
    TAB.partiel = false;
    teteTableau(ev.detail.id);
    $('#im-tab-agent').textContent = `Agent ${ev.detail.nom}`;
    $('#im-tab-etat').textContent = 'au travail…';
    $('#im-tab-demande').textContent = ev.detail.demande || '';
    $('#im-tab-texte').textContent = '';
    $('#im-tableau').className = 'im-tableau is-travail';
    $('#im-tableau').hidden = false;
  });
  document.addEventListener('scene:reponse', (ev) => {
    if (autreParle(ev.detail.nom)) return;
    if (ev.detail.demande) $('#im-tab-demande').textContent = ev.detail.demande;
    $('#im-tab-agent').textContent = `Agent ${ev.detail.nom}`;
    $('#im-tab-etat').textContent = ev.detail.erreur ? 'indisponible' : ev.detail.duree || 'réponse';
    $('#im-tableau').className = `im-tableau ${ev.detail.erreur ? 'is-erreur' : 'is-fait'}`;
    const texte = ev.detail.texte || '';
    const suite = TAB.enCours && texte.startsWith(TAB.texte.slice(0, TAB.n));
    TAB.texte = texte;
    TAB.partiel = Boolean(ev.detail.partiel);
    teteTableau(ev.detail.id);
    if (!suite) ecrireTableau();
    clearTimeout(TAB.cache);
    TAB.cache = setTimeout(() => { $('#im-tableau').hidden = true; }, 30000 + (TAB.texte.length / 15) * 1000);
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
  setInterval(() => { if (actif) { window.scenePreparer?.(); majEtat(); $('#im-heure').textContent = new Date().toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' }) + (body.dataset.delai ? ` · ${body.dataset.delai} s` : ''); } }, 500);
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
  window.sceneImmersif = { ouvrir, fermer, reveiller, silenceRestant, actif: () => actif };
  addEventListener('load', () => setTimeout(ouvrir, 300));
})();
