(() => {
  const SOMMET = 3.97;
  const MENTON = -1.05;
  const FENTE = 0.44;
  const YEUX = [[-0.72, 1.74, 1.72], [0.72, 1.74, 1.72]];

  const SOMMETS = `#version 300 es
  precision highp float;
  in vec3 position;
  in vec3 normale;
  in float machoire;
  uniform vec2 ecran;
  uniform vec3 centre;
  uniform float echelle;
  uniform float lacet;
  uniform float tangage;
  uniform float bouche;
  out vec3 vModele;
  out vec3 vNormale;
  out float vMachoire;
  out float vProfond;
  vec3 tourner(vec3 p, float a, float b) {
    float ca = cos(a), sa = sin(a), cb = cos(b), sb = sin(b);
    p = vec3(p.x * ca + p.z * sa, p.y, -p.x * sa + p.z * ca);
    return vec3(p.x, p.y * cb - p.z * sb, p.y * sb + p.z * cb);
  }
  void main() {
    vec3 p = position;
    vec3 n = normale;
    float a = bouche * 0.085 * machoire;
    vec3 pivot = vec3(0.0, 1.05, -0.4);
    vec3 q = p - pivot;
    float ca = cos(a), sa = sin(a);
    p = pivot + vec3(q.x, q.y * ca - q.z * sa, q.y * sa + q.z * ca);
    n = vec3(n.x, n.y * ca - n.z * sa, n.y * sa + n.z * ca);
    vModele = position;
    vMachoire = machoire;
    vec3 r = tourner(p, lacet, tangage);
    vNormale = tourner(n, lacet, tangage);
    float f = 30.0 / (30.0 - r.z);
    vec2 px = centre.xy + vec2(r.x, -r.y) * echelle * f;
    vProfond = r.z;
    gl_Position = vec4(px.x / ecran.x * 2.0 - 1.0, 1.0 - px.y / ecran.y * 2.0, -r.z / 10.0, 1.0);
  }`;

  const PIXELS = `#version 300 es
  precision highp float;
  in vec3 vModele;
  in vec3 vNormale;
  in float vMachoire;
  in float vProfond;
  uniform float temps;
  uniform float revele;
  uniform float niveau;
  uniform float bouche;
  uniform vec3 chaud;
  uniform vec3 oeilG;
  uniform vec3 oeilD;
  uniform float paupiere;
  out vec4 couleur;
  void main() {
    if (vModele.y > revele) discard;
    vec3 n = normalize(vNormale);
    float face = gl_FrontFacing ? 1.0 : 0.0;
    float vers = max(dot(n, vec3(0.0, 0.0, 1.0)), 0.0);
    float bord = pow(1.0 - vers, 2.2);
    float rangee = vModele.y * 11.5;
    float l = abs(fract(rangee) - 0.5);
    float trait = 1.0 - smoothstep(0.0, fwidth(rangee) * 1.4, l - 0.035);
    float colonne = abs(fract(vModele.x * 5.0 + 0.5) - 0.5);
    float grille = (1.0 - smoothstep(0.0, fwidth(vModele.x * 5.0) * 1.2, colonne - 0.01)) * 0.18;
    vec2 c = vec2(vModele.x / 1.7, (vModele.y - 0.9) / 2.0);
    float masque = (1.0 - smoothstep(0.2, 1.15, length(c))) * smoothstep(0.6, 1.6, vModele.z);
    vec3 cyan = vec3(0.14, 0.82, 1.0);
    vec3 teinte = mix(cyan, chaud, masque);
    vec3 base = vec3(0.012, 0.035, 0.07);
    vec3 rgb = base + cyan * bord * 1.1 + teinte * trait * (0.55 + masque * 0.6 + niveau * 0.4) + cyan * grille * (1.0 - masque);
    rgb += chaud * masque * (0.22 + niveau * 0.25 + 0.04 * sin(temps * 1.7));
    for (int i = 0; i < 2; i++) {
      vec3 o = i == 0 ? oeilG : oeilD;
      vec2 d = (vModele.xy - o.xy) / vec2(0.34, 0.17 * paupiere + 0.01);
      float iris = exp(-dot(d, d) * 2.2) * step(1.2, vModele.z);
      float noyau = exp(-dot(d, d) * 14.0) * step(1.2, vModele.z);
      rgb += vec3(0.55, 0.95, 1.0) * iris * 0.9 + vec3(1.0) * noyau * 1.4;
    }
    float fente = (1.0 - smoothstep(0.02, 0.11, abs(vModele.y - FENTE_Y))) * (1.0 - smoothstep(0.25, 0.55, abs(vModele.x))) * smoothstep(0.02, 0.2, bouche);
    float interieur = max(1.0 - face, step(vModele.z, 1.95 - 0.9 * abs(vModele.x)) * step(1.0, vModele.z)) * (1.0 - smoothstep(0.3, 0.5, abs(vModele.x))) * step(abs(vModele.y - FENTE_Y), 0.35) * smoothstep(0.02, 0.2, bouche);
    rgb = mix(rgb, vec3(0.03, 0.01, 0.02) + chaud * 0.1, clamp(max(fente, interieur), 0.0, 1.0) * 0.92);
    float cou = step(vModele.y, -0.35) * step(-3.6, vModele.y) * (1.0 - smoothstep(0.4, 1.3, abs(vModele.x))) * step(0.4, vModele.z);
    float ondule = vModele.x + 0.12 * sin(vModele.y * 2.4 + floor(vModele.x * 3.0) * 1.7);
    float veine = 1.0 - smoothstep(0.0, fwidth(ondule * 3.0) * 1.3, abs(fract(ondule * 3.0) - 0.5) - 0.02);
    float flux = 0.55 + 0.45 * sin(vModele.y * 3.0 - temps * 2.5 + floor(vModele.x * 3.0));
    rgb += vec3(1.0, 0.74, 0.27) * veine * cou * flux * (0.8 + niveau * 0.6);
    vec2 coeur = (vModele.xy - vec2(0.0, -2.75)) / vec2(0.55, 0.42);
    rgb += vec3(0.55, 0.95, 1.0) * exp(-dot(coeur, coeur) * 2.5) * (0.9 + niveau * 0.8) * step(0.4, vModele.z);
    float balayage = smoothstep(revele - 0.25, revele, vModele.y);
    rgb += cyan * balayage * 1.4;
    float alpha = clamp(0.86 + bord * 0.14, 0.0, 1.0) * smoothstep(-3.95, -2.7, vModele.y);
    couleur = vec4(rgb * alpha, alpha);
  }`.replace(/FENTE_Y/g, FENTE.toFixed(3));

  let gl = null;
  let toile = null;
  let prog = null;
  let total = 0;
  let pret = false;
  let lieux = {};
  let ratio = 1;

  function compiler(type, source) {
    const s = gl.createShader(type);
    gl.shaderSource(s, source);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
    return s;
  }

  async function charger(parent, apres) {
    toile = document.createElement('canvas');
    toile.className = 'im-tete3d';
    toile.setAttribute('aria-hidden', 'true');
    gl = toile.getContext('webgl2', { premultipliedAlpha: true, alpha: true, antialias: true });
    if (!gl) return false;
    toile.addEventListener('webglcontextlost', (ev) => { ev.preventDefault(); pret = false; toile.remove(); });
    const reponse = await fetch('/assets/scene/tete-3d.bin');
    if (!reponse.ok) return false;
    const tampon = await reponse.arrayBuffer();
    const vue = new DataView(tampon);
    const nv = vue.getUint32(0, true);
    const ni = vue.getUint32(4, true);
    const mn = [0, 1, 2].map((i) => vue.getFloat32(8 + i * 4, true));
    const mx = [0, 1, 2].map((i) => vue.getFloat32(20 + i * 4, true));
    const brut = new Int16Array(tampon, 32, nv * 3);
    const debutIdx = 32 + Math.ceil((nv * 6) / 4) * 4;
    const indices = new Uint16Array(tampon, debutIdx, ni);
    const pos = new Float32Array(nv * 3);
    for (let i = 0; i < nv * 3; i += 1) { const k = i % 3; pos[i] = mn[k] + ((brut[i] + 32767) / 65534) * (mx[k] - mn[k]); }
    const nor = new Float32Array(nv * 3);
    for (let i = 0; i < ni; i += 3) {
      const [a, b, c] = [indices[i] * 3, indices[i + 1] * 3, indices[i + 2] * 3];
      const ux = pos[b] - pos[a]; const uy = pos[b + 1] - pos[a + 1]; const uz = pos[b + 2] - pos[a + 2];
      const vx = pos[c] - pos[a]; const vy = pos[c + 1] - pos[a + 1]; const vz = pos[c + 2] - pos[a + 2];
      const nx = uy * vz - uz * vy; const ny = uz * vx - ux * vz; const nz = ux * vy - uy * vx;
      for (const s of [a, b, c]) { nor[s] += nx; nor[s + 1] += ny; nor[s + 2] += nz; }
    }
    const mach = new Float32Array(nv);
    const lisse = (e0, e1, v) => { const k = Math.max(0, Math.min(1, (v - e0) / (e1 - e0))); return k * k * (3 - 2 * k); };
    for (let i = 0; i < nv; i += 1) {
      const x = pos[i * 3]; const y = pos[i * 3 + 1];
      const k = lisse(0.42, 1.25, Math.abs(x));
      mach[i] = lisse(FENTE + 0.015 + 0.55 * k, FENTE - 0.04 - 0.4 * k, y) * (1 - lisse(1.3, 2.3, Math.abs(x))) * lisse(-1.9, -0.9, y);
    }
    prog = gl.createProgram();
    gl.attachShader(prog, compiler(gl.VERTEX_SHADER, SOMMETS));
    gl.attachShader(prog, compiler(gl.FRAGMENT_SHADER, PIXELS));
    gl.bindAttribLocation(prog, 0, 'position');
    gl.bindAttribLocation(prog, 1, 'normale');
    gl.bindAttribLocation(prog, 2, 'machoire');
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog));
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    [[pos, 3], [nor, 3], [mach, 1]].forEach(([donnees, taille], i) => {
      const b = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, b);
      gl.bufferData(gl.ARRAY_BUFFER, donnees, gl.STATIC_DRAW);
      gl.enableVertexAttribArray(i);
      gl.vertexAttribPointer(i, taille, gl.FLOAT, false, 0, 0);
    });
    const ib = gl.createBuffer();
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(indices), gl.STATIC_DRAW);
    total = ni;
    ['ecran', 'centre', 'echelle', 'lacet', 'tangage', 'bouche', 'temps', 'revele', 'niveau', 'chaud', 'oeilG', 'oeilD', 'paupiere'].forEach((n) => { lieux[n] = gl.getUniformLocation(prog, n); });
    parent.insertBefore(toile, apres ? apres.nextSibling : null);
    pret = true;
    return true;
  }

  function dessiner({ largeur, hauteur, x, haut, t, forme, niveau, bouche, lacet, chaud, temps, paupiere }) {
    if (!pret) return;
    const r = Math.min(window.devicePixelRatio || 1, largeur < 700 ? 2 : 1.5);
    if (toile.width !== Math.round(largeur * r) || toile.height !== Math.round(hauteur * r) || r !== ratio) {
      ratio = r;
      toile.width = Math.round(largeur * r);
      toile.height = Math.round(hauteur * r);
    }
    gl.viewport(0, 0, toile.width, toile.height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    if (forme <= 0.001) return;
    gl.enable(gl.DEPTH_TEST);
    gl.useProgram(prog);
    const echelle = (0.6 * t) / (SOMMET - MENTON);
    gl.uniform2f(lieux.ecran, largeur, hauteur);
    gl.uniform3f(lieux.centre, x, haut + SOMMET * echelle, 0);
    gl.uniform1f(lieux.echelle, echelle);
    gl.uniform1f(lieux.lacet, lacet * 2.2);
    gl.uniform1f(lieux.tangage, -0.05 + Math.sin(temps / 4200) * 0.025);
    gl.uniform1f(lieux.bouche, bouche);
    gl.uniform1f(lieux.temps, temps / 1000);
    gl.uniform1f(lieux.revele, -2.8 + forme * (SOMMET + 3.2));
    gl.uniform1f(lieux.niveau, niveau);
    gl.uniform3f(lieux.chaud, chaud[0] / 255, chaud[1] / 255, chaud[2] / 255);
    gl.uniform3f(lieux.oeilG, ...YEUX[0]);
    gl.uniform3f(lieux.oeilD, ...YEUX[1]);
    gl.uniform1f(lieux.paupiere, paupiere);
    gl.drawElements(gl.TRIANGLES, total, gl.UNSIGNED_SHORT, 0);
  }

  window.sceneTete3D = { charger, dessiner, get pret() { return pret; } };
})();
