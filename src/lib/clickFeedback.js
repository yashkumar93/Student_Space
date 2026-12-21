// Mix a short, bright contact sound with a softer low resonance.
function createClickBuffer(context) {
  const rate = context.sampleRate;
  const buffer = context.createBuffer(1, Math.ceil(rate * 0.045), rate);
  const samples = buffer.getChannelData(0);
  for (let i = 0; i < samples.length; i++) {
    const t = i / rate;
    const contact = 0.09 * Math.sin(2 * Math.PI * 1650 * t) * Math.exp(-460 * t);
    const body = 0.14 * Math.sin(2 * Math.PI * 420 * t) * Math.exp(-185 * t);
    samples[i] = Math.min(1, t / 0.001) * (contact + body);
  }
  return buffer;
}

export default function installClickFeedback() {
  const Audio = window.AudioContext || window.webkitAudioContext;
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  let context;
  let buffer;

  function onClick(event) {
    if (!event.isTrusted || event.button !== 0) return;
    // A label forwards its click to its control. Play just the control's click.
    const label = event.target.closest?.('label');
    if (label?.control && !label.control.contains(event.target)) return;

    if (event.pointerType === 'touch' && !reducedMotion.matches) {
      navigator.vibrate?.(8);
    }
    if (!Audio) return;
    try {
      context ??= new Audio({ latencyHint: 'interactive' });
      if (context.state !== 'running') context.resume().catch(() => {});
      buffer ??= createClickBuffer(context);
      const source = context.createBufferSource();
      source.buffer = buffer;
      source.connect(context.destination);
      source.onended = () => source.disconnect();
      source.start();
    } catch {
      // Audio can be unavailable even when the browser exposes AudioContext.
    }
  }

  document.addEventListener('click', onClick, true);
  return () => {
    document.removeEventListener('click', onClick, true);
    context?.close().catch(() => {});
  };
}
