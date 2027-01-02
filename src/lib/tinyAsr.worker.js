const base = (process.env.NEXT_PUBLIC_TINYASR_ASSET_BASE || '/tinyasr/web/').replace(/\/$/, '') + '/';

async function asset(path) {
  const response = await fetch(base + path, { cache: 'force-cache' });
  if (!response.ok) throw new Error('Could not download the speech model. Check your connection and retry.');
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (bytes[0] !== 31 || bytes[1] !== 139) return bytes;
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

async function load() {
  const [wasm, weights, vad] = await Promise.all([
    asset('tinyasr.wasm'), asset('../models/en-ru-uk.tzf.gz'), asset('../models/silero_vad.onnx.gz').catch(() => asset('../models/silero_vad.onnx')),
  ]);
  const { instance } = await WebAssembly.instantiate(wasm, { env: { now: () => performance.now() / 1000 } });
  const api = instance.exports;
  function copy(bytes) {
    const pointer = api.tinyasr_alloc(bytes.length);
    new Uint8Array(api.memory.buffer, pointer, bytes.length).set(bytes);
    return pointer;
  }
  const w = copy(weights), v = copy(vad), error = api.tinyasr_alloc(512);
  const model = api.tinyasr_load(w, weights.length, v, vad.length, error, 512);
  api.tinyasr_dealloc(w, weights.length);
  api.tinyasr_dealloc(v, vad.length);
  if (!model) throw new Error('Could not open the speech model.');
  const lang = copy(new Uint8Array([101, 110, 0]));
  return samples => {
    const file = api.tinyasr_file_new(model, lang, 1, error, 512);
    if (!file) throw new Error('Could not start transcription.');
    let text = '';
    function readWords() {
      for (let p; (p = api.tinyasr_file_next(file));) {
        const memory = new Uint8Array(api.memory.buffer);
        const json = new TextDecoder().decode(memory.subarray(p, memory.indexOf(0, p)));
        for (const word of JSON.parse(json)) text += (word.join ? '' : ' ') + word.text;
      }
    }
    try {
      for (let offset = 0; offset < samples.length; offset += 80000) {
        const chunk = samples.subarray(offset, offset + 80000);
        const p = copy(new Uint8Array(chunk.buffer, chunk.byteOffset, chunk.byteLength));
        api.tinyasr_file_push(file, p, chunk.length);
        api.tinyasr_dealloc(p, chunk.byteLength);
        readWords();
      }
      api.tinyasr_file_finish(file);
      readWords();
      return text.trim();
    } finally { api.tinyasr_file_free(file); }
  };
}

let engine;
self.onmessage = async ({ data }) => {
  try {
    engine ??= load();
    const recognize = await engine;
    if (data) self.postMessage({ text: recognize(data) });
  } catch (error) { self.postMessage({ error: error.message }); }
};
