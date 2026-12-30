import { useCallback, useEffect, useRef, useState } from 'react';

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}

interface SpeechRecognitionResultLike {
  isFinal: boolean;
  0: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: ArrayLike<SpeechRecognitionResultLike>;
}

interface SpeechRecognitionLike {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((ev: SpeechRecognitionEventLike) => void) | null;
  onerror: (() => void) | null;
  start: () => void;
  stop: () => void;
}

type SpeechRecognitionCtor = new () => SpeechRecognitionLike;

declare global {
  interface Window {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  }
}

export interface RecordedAudioResult {
  base64: string;
  mimeType: string;
  durationSec: number;
  liveTranscript: string;
}

const BAR_COUNT = 12;
const NO_SPEECH_TIMEOUT_MS = 7000; // Stop listening cleanly if user stays silent for 7s
const END_OF_SPEECH_SILENCE_MS = 2600; // Generous pause tolerance so sentences don't cut off
const MIN_RECORDING_MS = 1800;

export function useVoiceRecorder(
  languagePreference: string,
  options?: {
    onAutoStop?: (result: RecordedAudioResult) => void;
    onSilenceTimeout?: () => void;
  }
) {
  const [isRecording, setIsRecording] = useState(false);
  const [durationSec, setDurationSec] = useState(0);
  const [levels, setLevels] = useState<number[]>(() => Array(BAR_COUNT).fill(0.18));
  const [liveTranscript, setLiveTranscript] = useState('');
  const [error, setError] = useState<string | null>(null);

  const mediaStreamRef = useRef<MediaStream | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const rafRef = useRef<number | null>(null);
  const timerRef = useRef<number | null>(null);
  const startedAtRef = useRef<number>(0);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const liveTranscriptRef = useRef('');
  const cancelledRef = useRef(false);
  const autoStopEnabledRef = useRef(false);
  const onAutoStopRef = useRef(options?.onAutoStop);
  onAutoStopRef.current = options?.onAutoStop;
  const onSilenceTimeoutRef = useRef(options?.onSilenceTimeout);
  onSilenceTimeoutRef.current = options?.onSilenceTimeout;

  // RMS silence-detection refs for hands-free auto-submit & 7s timeout
  const heardSpeechRef = useRef(false);
  const lastSoundAtRef = useRef(0);
  const noiseFloorRef = useRef(0.012);
  const stoppingRef = useRef(false);

  const cleanupResources = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch {
        // Ignore stop errors
      }
      recognitionRef.current = null;
    }
    if (audioCtxRef.current) {
      audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
    analyserRef.current = null;
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((track) => track.stop());
      mediaStreamRef.current = null;
    }
    mediaRecorderRef.current = null;
    stoppingRef.current = false;
    setLevels(Array(BAR_COUNT).fill(0.18));
  }, []);

  useEffect(() => {
    return () => {
      cleanupResources();
    };
  }, [cleanupResources]);

  const finalizeRecording = useCallback((): Promise<RecordedAudioResult | null> => {
    return new Promise((resolve) => {
      const recorder = mediaRecorderRef.current;
      if (!recorder || recorder.state === 'inactive') {
        setIsRecording(false);
        cleanupResources();
        resolve(null);
        return;
      }

      if (stoppingRef.current) {
        resolve(null);
        return;
      }
      stoppingRef.current = true;

      const elapsed = Math.max(1, Math.round((Date.now() - startedAtRef.current) / 1000));
      const mimeType = recorder.mimeType || 'audio/webm';
      const transcriptSnapshot = liveTranscriptRef.current;

      recorder.onstop = () => {
        const wasCancelled = cancelledRef.current;
        const blob = new Blob(chunksRef.current, { type: mimeType });
        chunksRef.current = [];
        setIsRecording(false);
        cleanupResources();

        if (wasCancelled || blob.size < 200) {
          resolve(null);
          return;
        }

        const reader = new FileReader();
        reader.onloadend = () => {
          const resultStr = String(reader.result || '');
          const base64 = resultStr.includes(',') ? resultStr.split(',')[1] : resultStr;
          resolve({
            base64,
            mimeType: mimeType.split(';')[0] || 'audio/webm',
            durationSec: elapsed,
            liveTranscript: transcriptSnapshot,
          });
        };
        reader.onerror = () => resolve(null);
        reader.readAsDataURL(blob);
      };

      try {
        recorder.stop();
      } catch {
        setIsRecording(false);
        cleanupResources();
        resolve(null);
      }
    });
  }, [cleanupResources]);

  const cancelRecording = useCallback(() => {
    cancelledRef.current = true;
    const recorder = mediaRecorderRef.current;
    if (recorder && recorder.state !== 'inactive') {
      try {
        recorder.stop();
      } catch {
        cleanupResources();
        setIsRecording(false);
      }
    } else {
      cleanupResources();
      setIsRecording(false);
    }
    setLiveTranscript('');
    liveTranscriptRef.current = '';
  }, [cleanupResources]);

  const startRecording = useCallback(
    async (opts?: { autoStopOnSilence?: boolean }) => {
      setError(null);
      setLiveTranscript('');
      liveTranscriptRef.current = '';
      cancelledRef.current = false;
      stoppingRef.current = false;
      heardSpeechRef.current = false;
      noiseFloorRef.current = 0.012;
      lastSoundAtRef.current = Date.now();
      autoStopEnabledRef.current = Boolean(opts?.autoStopOnSilence);
      chunksRef.current = [];

      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        setError('Microphone recording is not supported in this browser.');
        return false;
      }

      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
          },
        });
        mediaStreamRef.current = stream;

        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        if (AudioCtx) {
          const audioCtx = new AudioCtx();
          if (audioCtx.state === 'suspended') {
            await audioCtx.resume().catch(() => {});
          }
          const source = audioCtx.createMediaStreamSource(stream);
          const analyser = audioCtx.createAnalyser();
          analyser.fftSize = 256;
          analyser.smoothingTimeConstant = 0.65;
          source.connect(analyser);

          audioCtxRef.current = audioCtx;
          analyserRef.current = analyser;

          const freqArray = new Uint8Array(analyser.frequencyBinCount);
          const timeArray = new Float32Array(analyser.fftSize);

          const tick = () => {
            if (!analyserRef.current || stoppingRef.current || cancelledRef.current) return;

            // Visual level bars
            analyserRef.current.getByteFrequencyData(freqArray);
            const nextLevels: number[] = [];
            const step = Math.max(1, Math.floor((freqArray.length * 0.5) / BAR_COUNT));
            for (let i = 0; i < BAR_COUNT; i++) {
              const val = freqArray[Math.min(freqArray.length - 1, i * step)] ?? 0;
              nextLevels.push(Math.max(0.14, Math.min(1, val / 160)));
            }
            setLevels(nextLevels);

            // True time-domain RMS for reliable voice detection (no mid-sentence dropouts!)
            analyserRef.current.getFloatTimeDomainData(timeArray);
            let sumSq = 0;
            for (let i = 0; i < timeArray.length; i++) {
              sumSq += timeArray[i] * timeArray[i];
            }
            const rms = Math.sqrt(sumSq / Math.max(1, timeArray.length));
            const now = Date.now();

            // Track quiet noise floor before speech starts
            if (!heardSpeechRef.current && rms < noiseFloorRef.current * 2.2) {
              noiseFloorRef.current = noiseFloorRef.current * 0.94 + rms * 0.06;
            }

            const startThreshold = Math.max(0.018, Math.min(0.075, noiseFloorRef.current * 2.6 + 0.01));
            const keepAliveThreshold = startThreshold * 0.62; // Lower sustain threshold so soft syllables keep recording alive

            if (rms > (heardSpeechRef.current ? keepAliveThreshold : startThreshold)) {
              heardSpeechRef.current = true;
              lastSoundAtRef.current = now;
            }

            const elapsedMs = now - startedAtRef.current;

            if (autoStopEnabledRef.current) {
              // 1. User woke NOVA but stayed silent for 7 full seconds -> stop listening quietly
              if (!heardSpeechRef.current && elapsedMs >= NO_SPEECH_TIMEOUT_MS) {
                cancelledRef.current = true;
                const rec = mediaRecorderRef.current;
                if (rec && rec.state !== 'inactive') {
                  try {
                    rec.onstop = () => {
                      chunksRef.current = [];
                      setIsRecording(false);
                      cleanupResources();
                      onSilenceTimeoutRef.current?.();
                    };
                    rec.stop();
                  } catch {
                    setIsRecording(false);
                    cleanupResources();
                    onSilenceTimeoutRef.current?.();
                  }
                } else {
                  setIsRecording(false);
                  cleanupResources();
                  onSilenceTimeoutRef.current?.();
                }
                return;
              }

              // 2. User spoke and paused for 2.6s -> finalize and send to NOVA
              if (
                heardSpeechRef.current &&
                now - lastSoundAtRef.current >= END_OF_SPEECH_SILENCE_MS &&
                elapsedMs >= MIN_RECORDING_MS
              ) {
                void finalizeRecording().then((result) => {
                  if (result && onAutoStopRef.current) {
                    onAutoStopRef.current(result);
                  }
                });
                return;
              }
            }

            rafRef.current = requestAnimationFrame(tick);
          };
          rafRef.current = requestAnimationFrame(tick);
        }

        // Best-effort local SpeechRecognition preview while recording
        const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
        if (SpeechRec) {
          try {
            const rec = new SpeechRec();
            rec.continuous = true;
            rec.interimResults = true;
            rec.lang =
              languagePreference && languagePreference !== 'auto'
                ? languagePreference
                : navigator.language || 'en-US';
            rec.onresult = (event) => {
              let finalStr = '';
              let interimStr = '';
              for (let i = 0; i < event.results.length; i++) {
                const res = event.results[i];
                if (res.isFinal) finalStr += `${res[0].transcript} `;
                else interimStr += res[0].transcript;
              }
              const combined = `${finalStr}${interimStr}`.trim();
              if (combined) {
                heardSpeechRef.current = true;
                lastSoundAtRef.current = Date.now();
              }
              liveTranscriptRef.current = combined;
              setLiveTranscript(combined);
            };
            rec.onerror = () => {
              // Gemini transcription remains primary — stay silent
            };
            rec.start();
            recognitionRef.current = rec;
          } catch {
            // ignore
          }
        }

        const candidates = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus'];
        const chosenMime = candidates.find(
          (type) => typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported?.(type)
        );

        const recorder = chosenMime
          ? new MediaRecorder(stream, { mimeType: chosenMime })
          : new MediaRecorder(stream);

        recorder.ondataavailable = (e) => {
          if (e.data && e.data.size > 0) {
            chunksRef.current.push(e.data);
          }
        };

        mediaRecorderRef.current = recorder;
        recorder.start(250);
        startedAtRef.current = Date.now();
        setDurationSec(0);
        setIsRecording(true);

        timerRef.current = window.setInterval(() => {
          setDurationSec(Math.floor((Date.now() - startedAtRef.current) / 1000));
        }, 250);

        return true;
      } catch (err) {
        cleanupResources();
        const msg = err instanceof Error ? err.message : '';
        if (msg.toLowerCase().includes('denied') || msg.toLowerCase().includes('permission')) {
          setError('Microphone access was blocked. Allow mic permission in your browser settings.');
        } else {
          setError('Could not access microphone. Please check your audio device.');
        }
        return false;
      }
    },
    [cleanupResources, finalizeRecording, languagePreference]
  );

  return {
    isRecording,
    durationSec,
    levels,
    liveTranscript,
    error,
    clearError: () => setError(null),
    startRecording,
    stopRecording: finalizeRecording,
    cancelRecording,
  };
}
