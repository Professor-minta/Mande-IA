// Chaque agent parle avec sa propre voix : une liaison audio par agent, ouverte à la demande et gardée pendant l'appel.
(() => {
  const CLE = 'scene-voix';
  const liaisons = new Map();
  let tour = null;
  const file = new Set();

  const choix = () => { try { return JSON.parse(localStorage.getItem(CLE) || '{}') || {}; } catch { return {}; } };
  function choisir(id, voix) {
    const tous = choix();
    if (voix) tous[id] = voix; else delete tous[id];
    try { localStorage.setItem(CLE, JSON.stringify(tous)); } catch {}
    if (liaisons.has(id)) fermerLiaison(id);
  }

  const envoyer = (l, message) => { if (l.canal?.readyState === 'open') l.canal.send(JSON.stringify(message)); };
  const pause = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

  function fermerLiaison(id) {
    const l = liaisons.get(id);
    if (!l) return;
    liaisons.delete(id);
    l.morte = true;
    l.reveil?.();
    try { l.canal?.close(); } catch {}
    try { l.pc?.close(); } catch {}
    try { l.jauge?.source.disconnect(); } catch {}
    l.audio.pause();
    l.audio.srcObject = null;
  }

  async function ouvrir(l, id) {
    const reponse = await fetch('/api/scene/voix', { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ agent: id, voix: choix()[id] }) });
    const session = await reponse.json().catch(() => ({}));
    if (!reponse.ok) throw new Error(session.error || 'Voix indisponible.');
    if (l.morte) throw new Error('Liaison fermée.');
    const pc = new RTCPeerConnection();
    l.pc = pc;
    pc.addTransceiver('audio', { direction: 'recvonly' });
    pc.ontrack = (ev) => {
      const flux = ev.streams[0] || new MediaStream([ev.track]);
      l.audio.srcObject = flux;
      l.audio.play().catch(() => {});
      l.jauge = window.sceneSon?.jauge(flux);
    };
    pc.onconnectionstatechange = () => { if (['failed', 'closed'].includes(pc.connectionState) && liaisons.get(id) === l) fermerLiaison(id); };
    const canal = pc.createDataChannel('oai-events');
    l.canal = canal;
    const ouvert = new Promise((resolve, reject) => { canal.onopen = resolve; canal.onclose = () => { reject(new Error('Liaison coupée.')); if (liaisons.get(id) === l) fermerLiaison(id); }; });
    ouvert.catch(() => {});
    canal.onmessage = (ev) => { let data; try { data = JSON.parse(ev.data); } catch { return; } recevoir(l, data); };
    const offre = await pc.createOffer();
    await pc.setLocalDescription(offre);
    const retour = await fetch(session.callsUrl, { method: 'POST', body: offre.sdp, signal: AbortSignal.timeout(12000), headers: { Authorization: `Bearer ${session.clientSecret}`, 'Content-Type': 'application/sdp' } });
    if (!retour.ok) throw new Error(`Voix indisponible (${retour.status}).`);
    await pc.setRemoteDescription({ type: 'answer', sdp: await retour.text() });
    await ouvert;
  }

  function preparer(id) {
    if (liaisons.has(id)) return liaisons.get(id);
    const l = { audio: new Audio(), enReponse: false, enLecture: false, entendu: false, morte: false };
    l.audio.autoplay = true;
    l.audio.playsInline = true;
    liaisons.set(id, l);
    l.prete = Promise.race([ouvrir(l, id), pause(9000).then(() => { throw new Error('Voix trop lente à se connecter.'); })]).then(() => true).catch((error) => { console.warn('Voix agent :', error.message); if (liaisons.get(id) === l) fermerLiaison(id); return false; });
    return l;
  }

  function recevoir(l, data) {
    if (data.type === 'output_audio_buffer.started') { l.enLecture = true; l.entendu = true; }
    else if (data.type === 'output_audio_buffer.stopped' || data.type === 'output_audio_buffer.cleared') l.enLecture = false;
    else if (data.type === 'response.done') { l.enReponse = false; if (data.response?.status === 'failed') l.echec = true; }
    else if (data.type === 'error') { console.warn('Voix agent :', data.error?.message || data.error); l.enReponse = false; l.echec = true; }
    else return;
    l.reveil?.();
  }

  const attendre = (l, ms) => new Promise((resolve) => {
    const minuterie = setTimeout(resolve, ms);
    l.reveil = () => { clearTimeout(minuterie); l.reveil = null; resolve(); };
  });

  function dire(l, texte) {
    l.enReponse = true;
    envoyer(l, { type: 'response.create', response: { conversation: 'none', input: [{ type: 'message', role: 'user', content: [{ type: 'input_text', text: `Dis ce texte mot pour mot : « ${texte} »` }] }] } });
  }

  // Un tour de parole : les phrases arrivent pendant que l'agent travaille, l'agent les dit dans l'ordre.
  function prendreLaParole(id, { avantDeParler, surDebut, surPhrase, surFin } = {}) {
    const l = preparer(id);
    const t = { id, l, phrases: [], fini: false, coupe: false, parle: false };
    file.add(t);
    const fait = (async () => {
      if (!(await l.prete)) return false;
      while (!t.phrases.length && !t.fini && !t.coupe && !l.morte) await pause(30);
      if (t.coupe || l.morte || !t.phrases.length) return false;
      await avantDeParler?.();
      if (t.coupe || l.morte) return false;
      tour = t;
      t.parle = true;
      l.echec = false;
      l.entendu = false;
      l.audio.play().catch(() => {});
      surDebut?.();
      while (!t.coupe && !l.morte && !l.echec) {
        if (t.phrases.length) {
          const phrase = t.phrases.splice(0, t.phrases.length).join(' ');
          surPhrase?.(phrase);
          dire(l, phrase);
          const limite = Date.now() + 15000;
          while (l.enReponse && !t.coupe && !l.morte && Date.now() < limite) await attendre(l, 1000);
          if (l.enReponse && !t.coupe) l.echec = true;
        } else if (t.fini) break;
        else await pause(30);
      }
      if (!t.coupe && !l.morte && !l.echec) {
        await pause(300);
        const limite = Date.now() + 90000;
        while (l.enLecture && !t.coupe && !l.morte && Date.now() < limite) await attendre(l, 500);
      }
      return l.entendu && (t.coupe || (!l.echec && !l.morte));
    })().catch((error) => { console.warn('Voix agent :', error.message); return false; }).finally(() => { t.parle = false; file.delete(t); if (tour === t) tour = null; surFin?.(t.coupe); });
    return {
      ajouter: (phrase) => { if (phrase) t.phrases.push(phrase); },
      terminer: () => { t.fini = true; return fait; },
      abandonner: () => { t.coupe = true; l.reveil?.(); return fait; },
      coupe: () => t.coupe
    };
  }

  // Couper un agent qui parle fait taire aussi ceux qui attendent leur tour.
  function couper() {
    if (!tour) return false;
    file.forEach((t) => { t.coupe = true; });
    const { l } = tour;
    if (l.enReponse) envoyer(l, { type: 'response.cancel' });
    envoyer(l, { type: 'output_audio_buffer.clear' });
    l.enReponse = false;
    l.enLecture = false;
    l.reveil?.();
    return true;
  }

  function parole() {
    if (!tour?.parle) return null;
    return { id: tour.id, jauge: tour.l.jauge, niveau: window.sceneSon?.niveau(tour.l.jauge) || 0 };
  }

  function fermer() { couper(); tour = null; [...liaisons.keys()].forEach(fermerLiaison); }

  window.sceneVoix = { preparer, prendreLaParole, couper, parole, fermer, choix, choisir };
})();
