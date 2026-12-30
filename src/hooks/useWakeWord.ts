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
  onWake: (payload: WakeEventPayload) => void;
}

export function isWakeWordSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof navigator !== 'undefined' &&
    Boolean(navigator.mediaDevices?.getUserMedia) &&
    typeof MediaRecorder !== 'undefined'
  );
}

/**
 * Reliable hands-free wake-word engine using local Web Audio API voice activity
 * detection (VAD) + MediaRecorder -> server-side /api/wake-check.
 * Never depends on the browser's unreliable SpeechRecognition network service.
 */
export function useWakeWord({
  enabled,
  paused,
  languagePreference,
  voiceLanguage,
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
    let rafId: number | null = null;
    let activeRecorder: MediaRecorder | null = null;
    let checkingServer = false;
    let cooldownUntil = 0;

    // VAD state
    let noiseFloor = 10;
    let speechStarted = false;
    let speechStartAt = 0;
    let lastSpeechAt = 0;
    let chunks: Blob[] = [];

    const candidates = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus'];
    const chosenMime = candidates.find((t) => MediaRecorder.isTypeSupported?.(t));

    const sendUtteranceForWakeCheck = async (blob: Blob, mime: string) => {
      if (cancelled || pausedRef.current || checkingServer || blob.size < 1200) return;
      checkingServer = true;
      try {
        const base64 = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onloadend = () => {
            const s = String(reader.result || '');
            resolve(s.includes(',') ? s.split(',')[1] : s);
          };
          reader.onerror = () => reject(reader.error);
          reader.readAsDataURL(blob);
        });

        const res = await fetch('/api/wake-check', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            audioBase64: base64,
            mimeType: mime.split(';')[0] || 'audio/webm',
            languagePreference: langRef.current,
            voiceLanguage: voiceLangRef.current,
          }),
        });

        const contentType = res.headers.get('content-type') || '';
        if (!res.ok || !contentType.includes('application/json')) {
          // Do not spam UI on transient check failures; stay quietly listening
          return;
        }

        const payload = await res.json();
        if (cancelled || pausedRef.current) return;

        if (payload.transcript) {
          setLastHeard(String(payload.transcript).slice(-52));
        }

        if (payload.triggered) {
          cooldownUntil = Date.now() + 2800;
          setErrorMessage(null);
          onWakeRef.current({
            transcript: String(payload.transcript || ''),
            hasExpenseContent: Boolean(payload.hasExpenseContent),
            languageCode: String(payload.languageCode || voiceLangRef.current || 'ne-NP'),
            reply: String(
              payload.reply ||
                (voiceLangRef.current === 'ne-NP'
                  ? 'Huncha sir, ma suniraheko chu. Aaja kati kharcha bhayo?'
                  : 'Yes sir, I’m listening. What did you spend today?')
            ),
          });
        }
      } catch {
        // Silently stay alive on transient network blips
      } finally {
        checkingServer = false;
      }
    };

    const startSegmentRecorder = () => {
      if (!stream || cancelled || pausedRef.current || activeRecorder) return;
      chunks = [];
      try {
        const rec = chosenMime
          ? new MediaRecorder(stream, { mimeType: chosenMime })
          : new MediaRecorder(stream);
        const recMime = rec.mimeType || 'audio/webm';
        rec.ondataavailable = (e) => {
          if (e.data && e.data.size > 0) chunks.push(e.data);
        };
        rec.onstop = () => {
          const blob = new Blob(chunks, { type: recMime });
          chunks = [];
          activeRecorder = null;
          speechStarted = false;
          void sendUtteranceForWakeCheck(blob, recMime);
        };
        activeRecorder = rec;
        rec.start(200);
      } catch {
        activeRecorder = null;
        speechStarted = false;
      }
    };

    const init = async () => {
      try {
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
        const source = audioCtx.createMediaStreamSource(stream);
        const analyser = audioCtx.createAnalyser();
        analyser.fftSize = 64;
        analyser.smoothingTimeConstant = 0.65;
        source.connect(analyser);

        const data = new Uint8Array(analyser.frequencyBinCount);
        setStatus('listening');
        setErrorMessage(null);

        const tick = () => {
          if (cancelled) return;
          analyser.getByteFrequencyData(data);

          let sum = 0;
          for (let i = 0; i < data.length; i++) sum += data[i];
          const avg = sum / Math.max(1, data.length);
          const now = Date.now();

          setMicLevel(Math.min(1, avg / 95));

          // Gently adapt noise floor during quiet moments
          if (!speechStarted && avg < noiseFloor + 12) {
            noiseFloor = noiseFloor * 0.96 + avg * 0.04;
          }

          const threshold = Math.max(16, noiseFloor + 14);
          const canListen = !pausedRef.current && !checkingServer && now > cooldownUntil;

          if (canListen && avg > threshold) {
            if (!speechStarted) {
              speechStarted = true;
              speechStartAt = now;
              lastSpeechAt = now;
              startSegmentRecorder();
            } else {
              lastSpeechAt = now;
            }
          }

          if (speechStarted && activeRecorder && activeRecorder.state === 'recording') {
            const quietMs = now - lastSpeechAt;
            const totalMs = now - speechStartAt;
            if ((quietMs > 1250 && totalMs > 550) || totalMs > 7000) {
              try {
                activeRecorder.stop();
              } catch {
                activeRecorder = null;
                speechStarted = false;
              }
            }
          }

          rafId = requestAnimationFrame(tick);
        };

        rafId = requestAnimationFrame(tick);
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
      if (rafId !== null) cancelAnimationFrame(rafId);
      if (activeRecorder && activeRecorder.state !== 'inactive') {
        try {
          activeRecorder.onstop = null;
          activeRecorder.stop();
        } catch {
          // ignore
        }
      }
      if (audioCtx) audioCtx.close().catch(() => {});
      if (stream) stream.getTracks().forEach((t) => t.stop());
      setMicLevel(0);
    };
  }, [enabled, paused]);

  return { status, lastHeard, micLevel, errorMessage };
}
