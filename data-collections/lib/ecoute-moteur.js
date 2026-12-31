// Processus séparé : il charge le modèle bambara et transforme une voix en texte. S'il s'arrête, le site continue.
const path = require('path');
const { execFileSync } = require('child_process');

const DOSSIER = process.argv[2];
const sherpa = require(path.join(DOSSIER, 'node_modules', 'sherpa-onnx-node'));
const moteur = new sherpa.OfflineRecognizer({
  featConfig: { sampleRate: 16000, featureDim: 80 },
  modelConfig: { nemoCtc: { model: path.join(DOSSIER, 'model.int8.onnx') }, tokens: path.join(DOSSIER, 'tokens.txt'), numThreads: 2, provider: 'cpu', debug: 0 },
});

process.on('message', ({ id, fichier }) => {
  try {
    const son = execFileSync('ffmpeg', ['-v', 'error', '-protocol_whitelist', 'file,pipe', '-i', fichier, '-t', '16', '-ac', '1', '-ar', '16000', '-f', 'f32le', '-'], { timeout: 15000, maxBuffer: 4 * 1024 * 1024 });
    const samples = new Float32Array(son.length >> 2);
    Buffer.from(samples.buffer).set(son.subarray(0, samples.length * 4));
    const flux = moteur.createStream();
    flux.acceptWaveform({ sampleRate: 16000, samples });
    moteur.decode(flux);
    process.send({ id, texte: moteur.getResult(flux).text });
  } catch (error) { process.send({ id, erreur: error.message }); }
});
process.on('disconnect', () => process.exit(0));
