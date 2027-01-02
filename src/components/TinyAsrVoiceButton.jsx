import React, { useEffect, useRef, useState } from 'react';
import { Mic, Square, X } from 'lucide-react';
import { toast } from './ui/toast';

const labels = {
  idle: 'Speak to type', permission: 'Cancel microphone request',
  recording: 'Stop recording and transcribe', processing: 'Cancel transcription',
};

export default function TinyAsrVoiceButton({ onTranscript, className = '' }) {
  const [phase, setPhase] = useState('idle');
  const active = useRef(null);
  const worker = useRef(null);
  const deliver = useRef(onTranscript);
  deliver.current = onTranscript;

  function release() {
    const job = active.current;
    active.current = null;
    clearTimeout(job?.timer);
    job?.stream?.getTracks().forEach(track => track.stop());
  }
  function reset(discardWorker = true) {
    release();
    if (discardWorker) { worker.current?.terminate(); worker.current = null; }
    setPhase('idle');
  }
  useEffect(() => () => {
    release();
    worker.current?.terminate();
    worker.current = null;
  }, []);

  async function toggle() {
    if (active.current) {
      if (phase === 'recording') active.current.stop();
      else reset();
      return;
    }
    const job = {};
    active.current = job;
    const current = () => active.current === job;
    function fail(message) {
      if (!current()) return;
      reset();
      toast({ state: 'error', message });
    }
    setPhase('permission');
    try {
      if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) throw new Error('Microphone recording requires a supported browser and HTTPS or localhost.');
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1 } });
      if (!current()) { stream.getTracks().forEach(track => track.stop()); return; }
      job.stream = stream;
      const recorder = new MediaRecorder(stream);
      const chunks = [];
      recorder.ondataavailable = ({ data }) => { if (data.size) chunks.push(data); };
      recorder.onerror = () => fail('Microphone recording failed. Please retry.');
      recorder.onstop = async () => {
        if (!current()) return;
        try {
          const blob = new Blob(chunks, { type: recorder.mimeType });
          const decoder = new OfflineAudioContext(1, 1, 16000);
          const audio = await decoder.decodeAudioData(await blob.arrayBuffer());
          if (!current()) return;
          const pcm = audio.getChannelData(0).slice();
          worker.current.postMessage(pcm, [pcm.buffer]);
        } catch { fail('Could not read that recording. Please try again.'); }
      };
      job.stop = () => {
        if (recorder.state !== 'recording') return;
        recorder.stop();
        stream.getTracks().forEach(track => track.stop());
        clearTimeout(job.timer);
        setPhase('processing');
        job.timer = setTimeout(() => fail('Transcription timed out. Check your connection and retry.'), 120000);
      };
      recorder.start();
      setPhase('recording');
      job.timer = setTimeout(job.stop, 60000);
      worker.current ??= new Worker(new URL('../lib/tinyAsr.worker.js', import.meta.url), { type: 'module' });
      worker.current.onerror = () => fail('The speech engine could not start. Please retry.');
      worker.current.onmessage = ({ data }) => {
        if (!current()) return;
        if (data.error) return fail(data.error);
        reset(false);
        if (data.text) deliver.current(data.text);
        else toast({ state: 'warning', message: 'No speech detected. Try again.' });
      };
      worker.current.postMessage(null);
    } catch (error) {
      fail(error.name === 'NotAllowedError' ? 'Allow microphone access to dictate a message.' : error.message);
    }
  }
  const Icon = phase === 'idle' ? Mic : phase === 'processing' ? X : Square;
  return <>
    <button type="button" className={className} data-state={phase} aria-label={labels[phase]}
      title={labels[phase]} onClick={toggle}><Icon size={17} fill={Icon === Square ? 'currentColor' : 'none'} /></button>
    {phase === 'processing' && <small role="status">Transcribing…</small>}
  </>;
}
