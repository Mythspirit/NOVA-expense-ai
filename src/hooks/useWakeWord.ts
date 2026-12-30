import { useEffect, useRef, useState } from 'react';

export interface WakeEventPayload {
  transcript: string;
  hasExpenseContent: boolean;
  languageCode: string;
  reply: string;
}

interface UseWakeWordOptions {
  enabled: boolean;
  paused: boolean;
  languagePreference: string;
  voiceLanguage: string;
  addressAs: 'sir' | 'mam';
  onWake: (payload: WakeEventPayload) => void;
}

export function isWakeWordSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof navigator !== 'undefined' &&
    Boolean(navigator.mediaDevices?.getUserMedia) &&
    Boolean(window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext)
  );
}

const TARGET_SAMPLE_RATE = 16000;
const PRE_ROLL_MS = 450;
const SILENCE_CUTOFF_MS = 600;
const MIN_SPEECH_MS = 200;
const MAX_UTTERANCE_MS = 4200;

function downsampleTo16k(input: Float32Array, sourceRate: number): Int16Array {
  if (sourceRate === TARGET_SAMPLE_RATE) {
    const out = new Int16Array(input.length);
    for (let i = 0; i < input.length; i++) {
      const s = Math.max(-1, Math.min(1, input[i]));
      out[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
    }
    return out;
  }
  const ratio = sourceRate / TARGET_SAMPLE_RATE;
  const newLength = Math.max(1, Math.round(input.length / ratio));
  const out = new Int16Array(newLength);
  for (let i = 0; i < newLength; i++) {
    const start = Math.floor(i * ratio);
    const end = Math.min(input.length, Math.floor((i + 1) * ratio));
    let sum = 0;
    let count = 0;
    for (let j = start; j < end; j++) {
      sum += input[j];
      count++;
    }
    const sample = count > 0 ? sum / count : input[start] ?? 0;
    const clamped = Math.max(-1, Math.min(1, sample));
    out[i] = clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff;
  }
  return out;
}

function encodeWavBase64(chunks: Int16Array[]): string {
  let totalSamples = 0;
  for (const c of chunks) totalSamples += c.length;
  const dataBytes = totalSamples * 2;
  const buffer = new ArrayBuffer(44 + dataBytes);
  const view = new DataView(buffer);

  const writeStr = (offset: number, s: string) => {
    for (let i = 0; i < s.length; i++) {
      view.setUint8(offset + i, s.charCodeAt(i));
    }
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + dataBytes, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, TARGET_SAMPLE_RATE, true);
  view.setUint32(28, TARGET_SAMPLE_RATE * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, dataBytes, true);

  let offset = 44;
  for (const c of chunks) {
    for (let i = 0; i < c.length; i++) {
      view.setInt16(offset, c[i], true);
      offset += 2;
    }
  }

  const bytes = new Uint8Array(buffer);
  let binary = '';
  const step = 0x8000;
  for (let i = 0; i < bytes.length; i += step) {
    binary += String.fromCharCode(...bytes.subarray(i, i + step));
  }
  return btoa(binary);
}

/**
 * Low-latency hands-free wake-word detector using:
 * - Time-domain RMS voice activity detection (reliable for quiet & normal voices)
 * - 450ms rolling PCM pre-roll buffer (never clips off "Hey")
 * - Fast 600ms silence cutoff + 16kHz mono WAV -> single-step /api/wake-check
 * Never depends on browser SpeechRecognition network errors.
 */
export function useWakeWord({
  enabled,
  paused,
  languagePreference,
  voiceLanguage,
  addressAs,
  onWake,
}: UseWakeWordOptions) {
  const [status, setStatus] = useState<'off' | 'listening' | 'paused' | 'unsupported' | 'blocked' | 'error'>('off');
  const [lastHeard, setLastHeard] = useState('');
  const [micLevel, setMicLevel] = useState(0);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const onWakeRef = useRef(onWake);
  onWakeRef.current = onWake;
  const langRef = useRef(languagePreference);
  langRef.current = languagePreference;
  const voiceLangRef = useRef(voiceLanguage);
  voiceLangRef.current = voiceLanguage;
  const addressRef = useRef(addressAs);
  addressRef.current = addressAs;
  const pausedRef = useRef(paused);
  pausedRef.current = paused;

  useEffect(() => {
    if (!enabled) {
      setStatus('off');
      setLastHeard('');
      setMicLevel(0);
      setErrorMessage(null);
      return;
    }

    if (!isWakeWordSupported()) {
      setStatus('unsupported');
      setErrorMessage('Microphone recording is not supported in this browser.');
      return;
    }

    if (paused) {
      setStatus('paused');
      setMicLevel(0);
      return;
    }

    let cancelled = false;
    let stream: MediaStream | null = null;
    let audioCtx: AudioContext | null = null;
    let processor: ScriptProcessorNode | null = null;
    let sourceNode: MediaStreamAudioSourceNode | null = null;
    let silentGain: GainNode | null = null;
    let currentAbort: AbortController | null = null;
    let wakeLock: { release?: () => Promise<void> } | null = null;
    let cooldownUntil = 0;

    const acquireWakeLock = async () => {
      try {
        const nav = navigator as Navigator & {
          wakeLock?: { request: (type: 'screen') => Promise<{ release: () => Promise<void> }> };
        };
        if (nav.wakeLock && !cancelled) {
          wakeLock = await nav.wakeLock.request('screen');
        }
      } catch {
        // Ignore if battery saver / unsupported browser blocks wake lock
      }
    };

    const handleVisibilityChange = () => {
      if (cancelled) return;
      if (audioCtx && audioCtx.state === 'suspended') {
        void audioCtx.resume().catch(() => {});
      }
      if (!document.hidden && !wakeLock) {
        void acquireWakeLock();
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);

    // RMS VAD + pre-roll buffer state
    const maxPreRollSamples = Math.round((TARGET_SAMPLE_RATE * PRE_ROLL_MS) / 1000);
    let preRollChunks: Int16Array[] = [];
    let preRollSamples = 0;
    let captureChunks: Int16Array[] = [];
    let noiseFloor = 0.008;
    let inSpeech = false;
    let speechStartAt = 0;
    let lastSpeechAt = 0;
    let uiLevelTick = 0;

    const sendUtteranceForWakeCheck = async (pcmChunks: Int16Array[]) => {
      if (cancelled || pausedRef.current || pcmChunks.length === 0) return;

      // Cancel any older stale check so fresh "Hey NOVA" ALWAYS wins immediately
      if (currentAbort) {
        currentAbort.abort();
      }
      const controller = new AbortController();
      currentAbort = controller;

      try {
        const audioBase64 = encodeWavBase64(pcmChunks);
        const res = await fetch('/api/wake-check', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            audioBase64,
            mimeType: 'audio/wav',
            languagePreference: langRef.current,
            voiceLanguage: voiceLangRef.current,
            addressAs: addressRef.current,
          }),
          signal: controller.signal,
        });

        const contentType = res.headers.get('content-type') || '';
        if (!res.ok || !contentType.includes('application/json')) return;

        const payload = await res.json();
        if (cancelled || pausedRef.current || controller.signal.aborted) return;

        if (payload.transcript) {
          setLastHeard(String(payload.transcript).slice(-52));
        }

        if (payload.triggered) {
          cooldownUntil = Date.now() + 2400;
          setErrorMessage(null);
          const honorific = addressRef.current === 'mam' ? "ma'am" : 'sir';
          onWakeRef.current({
            transcript: String(payload.transcript || ''),
            hasExpenseContent: Boolean(payload.hasExpenseContent),
            languageCode: String(payload.languageCode || voiceLangRef.current || 'ne-NP'),
            reply: String(
              payload.reply ||
                (voiceLangRef.current === 'ne-NP'
                  ? `Namaste ${honorific}! Aaja ko din kasto rahyo? Aaja kehi kharcha garnu bhayo?`
                  : `Hello ${honorific}! How was your day? Did you spend anything today?`)
            ),
          });
        }
      } catch (err) {
        if ((err as { name?: string })?.name === 'AbortError') return;
        // Stay quietly listening on transient blips
      } finally {
        if (currentAbort === controller) {
          currentAbort = null;
        }
      }
    };

    const init = async () => {
      try {
        void acquireWakeLock();
        stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
          },
        });

        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }

        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        audioCtx = new AudioCtx();
        if (audioCtx.state === 'suspended') {
          await audioCtx.resume().catch(() => {});
        }

        sourceNode = audioCtx.createMediaStreamSource(stream);
        processor = audioCtx.createScriptProcessor(2048, 1, 1);
        // Zero-gain sink keeps AudioProcess firing reliably across Chrome/Safari without echo
        silentGain = audioCtx.createGain();
        silentGain.gain.value = 0;

        const sampleRate = audioCtx.sampleRate || 48000;

        processor.onaudioprocess = (event) => {
          if (cancelled) return;
          const input = event.inputBuffer.getChannelData(0);

          // Time-domain RMS captures quiet & normal speech cleanly across all voices
          let sumSq = 0;
          for (let i = 0; i < input.length; i++) {
            sumSq += input[i] * input[i];
          }
          const rms = Math.sqrt(sumSq / Math.max(1, input.length));
          const now = Date.now();

          uiLevelTick++;
          if (uiLevelTick % 2 === 0) {
            setMicLevel(Math.min(1, rms * 10));
          }

          const pcm16 = downsampleTo16k(input, sampleRate);

          // Maintain rolling 450ms pre-roll ring buffer
          if (!inSpeech) {
            preRollChunks.push(pcm16);
            preRollSamples += pcm16.length;
            while (preRollSamples > maxPreRollSamples && preRollChunks.length > 1) {
              const dropped = preRollChunks.shift();
              preRollSamples -= dropped ? dropped.length : 0;
            }
          }

          // Smoothly track room noise floor during quiet moments
          if (!inSpeech && rms < noiseFloor * 2.2) {
            noiseFloor = noiseFloor * 0.94 + rms * 0.06;
          }

          const speechThreshold = Math.max(0.015, Math.min(0.08, noiseFloor * 2.8 + 0.008));
          const canListen = !pausedRef.current && now > cooldownUntil;

          if (canListen && rms > speechThreshold) {
            if (!inSpeech) {
              inSpeech = true;
              speechStartAt = now;
              lastSpeechAt = now;
              // Include the pre-roll so the beginning of "Hey" is NEVER clipped!
              captureChunks = [...preRollChunks, pcm16];
            } else {
              lastSpeechAt = now;
              captureChunks.push(pcm16);
            }
          } else if (inSpeech) {
            captureChunks.push(pcm16);
            const quietMs = now - lastSpeechAt;
            const totalMs = now - speechStartAt;
            if (quietMs >= SILENCE_CUTOFF_MS || totalMs >= MAX_UTTERANCE_MS) {
              const finalized = captureChunks;
              captureChunks = [];
              inSpeech = false;
              preRollChunks = [];
              preRollSamples = 0;

              if (totalMs >= MIN_SPEECH_MS) {
                void sendUtteranceForWakeCheck(finalized);
              }
            }
          }
        };

        sourceNode.connect(processor);
        processor.connect(silentGain);
        silentGain.connect(audioCtx.destination);

        setStatus('listening');
        setErrorMessage(null);
      } catch (err) {
        if (cancelled) return;
        const msg = err instanceof Error ? err.message : '';
        if (msg.toLowerCase().includes('denied') || msg.toLowerCase().includes('permission')) {
          setStatus('blocked');
          setErrorMessage('Microphone access is blocked. Allow mic permission in your browser bar.');
        } else {
          setStatus('error');
          setErrorMessage('Could not access microphone. Check your audio input device.');
        }
      }
    };

    void init();

    return () => {
      cancelled = true;
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      if (wakeLock?.release) {
        wakeLock.release().catch(() => {});
        wakeLock = null;
      }
      if (currentAbort) currentAbort.abort();
      if (processor) {
        processor.onaudioprocess = null;
        try { processor.disconnect(); } catch { /* ignore */ }
      }
      if (sourceNode) {
        try { sourceNode.disconnect(); } catch { /* ignore */ }
      }
      if (silentGain) {
        try { silentGain.disconnect(); } catch { /* ignore */ }
      }
      if (audioCtx) audioCtx.close().catch(() => {});
      if (stream) stream.getTracks().forEach((t) => t.stop());
      setMicLevel(0);
    };
  }, [enabled, paused]);

  return { status, lastHeard, micLevel, errorMessage };
}
