// Som e vibração da leitura: agudo e curto quando deu certo, grave e longo quando foi negado.
let audio = null;
export function sinal(ok) {
  try {
    navigator.vibrate?.(ok ? 60 : [200, 80, 200]);
    audio ??= new AudioContext();
    const som = audio.createOscillator();
    const volume = audio.createGain();
    som.frequency.value = ok ? 1200 : 260;
    volume.gain.value = 0.15;
    som.connect(volume).connect(audio.destination);
    som.start();
    som.stop(audio.currentTime + (ok ? 0.08 : 0.35));
  } catch { /* aparelho sem som: o aviso continua na tela */ }
}
