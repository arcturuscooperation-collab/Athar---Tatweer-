import { useCallback, useEffect, useRef, useState } from 'react';
import type { Language } from '../types/athar';

interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: {
    length: number;
    [index: number]: {
      isFinal: boolean;
      0: { transcript: string; confidence: number };
    };
  };
}

interface SpeechRecognitionErrorEventLike {
  error: string;
  message?: string;
}

interface SpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  start: () => void;
  stop: () => void;
  abort: () => void;
  onstart: (() => void) | null;
  onend: (() => void) | null;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: SpeechRecognitionErrorEventLike) => void) | null;
}

type SpeechRecognitionCtor = new () => SpeechRecognitionLike;

function getSpeechRecognitionCtor(): SpeechRecognitionCtor | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return w.SpeechRecognition || w.webkitSpeechRecognition || null;
}

export interface UseVoiceInputOptions {
  lang: Language;
  onTranscript?: (text: string, isFinal: boolean) => void;
  onFinalTranscript?: (text: string) => void;
}

export interface UseVoiceInputReturn {
  isListening: boolean;
  isSupported: boolean;
  hasMicStream: boolean;
  interimTranscript: string;
  levels: number[];
  error: string | null;
  startListening: () => Promise<void>;
  stopListening: () => void;
  toggleListening: () => Promise<void>;
  clearError: () => void;
}

const DEFAULT_LEVELS = [0.22, 0.35, 0.48, 0.32, 0.42, 0.28, 0.36];

/**
 * Real browser microphone + Web Speech API voicebox hook.
 * Requests actual microphone permission via `navigator.mediaDevices.getUserMedia({ audio: true })`,
 * drives live Web Audio `AnalyserNode` amplitude bars, and transcribes speech in
 * Emirati Arabic (`ar-AE`) or English (`en-US`) via `SpeechRecognition` / `webkitSpeechRecognition`.
 */
export function useVoiceInput({
  lang,
  onTranscript,
  onFinalTranscript,
}: UseVoiceInputOptions): UseVoiceInputReturn {
  const [isListening, setIsListening] = useState(false);
  const [hasMicStream, setHasMicStream] = useState(false);
  const [interimTranscript, setInterimTranscript] = useState('');
  const [levels, setLevels] = useState<number[]>(DEFAULT_LEVELS);
  const [error, setError] = useState<string | null>(null);

  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const rafRef = useRef<number | null>(null);
  const finalBufferRef = useRef<string>('');
  const isListeningRef = useRef(false);

  const onTranscriptRef = useRef(onTranscript);
  const onFinalRef = useRef(onFinalTranscript);
  useEffect(() => {
    onTranscriptRef.current = onTranscript;
    onFinalRef.current = onFinalTranscript;
  }, [onTranscript, onFinalTranscript]);

  const speechCtor = getSpeechRecognitionCtor();
  const hasMediaDevices =
    typeof navigator !== 'undefined' &&
    Boolean(navigator.mediaDevices && typeof navigator.mediaDevices.getUserMedia === 'function');
  const isSupported = Boolean(speechCtor || hasMediaDevices);

  const cleanupAudio = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    if (audioCtxRef.current) {
      audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
    setHasMicStream(false);
    setLevels(DEFAULT_LEVELS);
  }, []);

  const stopListening = useCallback(() => {
    isListeningRef.current = false;
    setIsListening(false);
    if (recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch {
        // ignore if already stopped
      }
      recognitionRef.current = null;
    }
    cleanupAudio();
  }, [cleanupAudio]);

  useEffect(() => {
    return () => {
      stopListening();
    };
  }, [stopListening]);

  const startVisualizerLoop = useCallback((analyser: AnalyserNode) => {
    const data = new Uint8Array(analyser.frequencyBinCount);
    const barCount = 7;
    const tick = () => {
      if (!isListeningRef.current) return;
      analyser.getByteFrequencyData(data);
      const next: number[] = [];
      const sliceSize = Math.max(1, Math.floor(data.length / (barCount * 2)));
      for (let i = 0; i < barCount; i++) {
        let sum = 0;
        for (let j = 0; j < sliceSize; j++) {
          sum += data[i * sliceSize + j] || 0;
        }
        const avg = sum / sliceSize / 255;
        next.push(Math.min(1, Math.max(0.18, avg * 1.65)));
      }
      setLevels(next);
      rafRef.current = requestAnimationFrame(tick);
    };
    rafRef.current = requestAnimationFrame(tick);
  }, []);

  const startListening = useCallback(async () => {
    setError(null);
    setInterimTranscript('');
    finalBufferRef.current = '';

    // 1. Request actual browser microphone permission & build Web Audio live waveform
    let micAcquired = false;
    if (hasMediaDevices) {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        streamRef.current = stream;
        micAcquired = true;
        setHasMicStream(true);

        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (AudioCtx) {
          const ctx = new AudioCtx();
          audioCtxRef.current = ctx;
          const source = ctx.createMediaStreamSource(stream);
          const analyser = ctx.createAnalyser();
          analyser.fftSize = 64;
          analyser.smoothingTimeConstant = 0.72;
          source.connect(analyser);
          isListeningRef.current = true;
          startVisualizerLoop(analyser);
        }
      } catch (err) {
        const domName = err instanceof Error ? err.name : '';
        if (domName === 'NotAllowedError' || domName === 'PermissionDeniedError') {
          setError(
            lang === 'ar'
              ? 'تم رفض إذن الميكروفون. فعّل الميكروفون من إعدادات المتصفح للمحادثة الصوتية.'
              : 'Microphone permission was denied. Allow mic access in your browser bar to use Voicebox.'
          );
          cleanupAudio();
          return;
        }
        // In environments without a physical mic device, still allow SpeechRecognition if available
        if (!speechCtor) {
          setError(
            lang === 'ar'
              ? 'لم يتم العثور على ميكروفون متصل بهذا الجهاز. يمكنك الكتابة مباشرة أو استخدام الاقتراحات.'
              : 'No microphone hardware detected on this device. You can type or tap a quick prompt.'
          );
          cleanupAudio();
          return;
        }
      }
    }

    // 2. Start Web Speech API transcription synced to Arabic (ar-AE) or English (en-US)
    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) {
      if (micAcquired) {
        isListeningRef.current = true;
        setIsListening(true);
        setError(
          lang === 'ar'
            ? 'الميكروفون متصل، لكن هذا المتصفح لا يدعم تحويل الصوت لنص (جرّب Chrome أو Safari).'
            : 'Microphone connected, but speech-to-text is not supported in this browser (try Chrome or Safari).'
        );
      } else {
        setError(
          lang === 'ar'
            ? 'البحث الصوتي غير مدعوم في هذا المتصفح.'
            : 'Voice recognition is not supported in this browser.'
        );
      }
      return;
    }

    try {
      const recognition = new Ctor();
      recognition.lang = lang === 'ar' ? 'ar-AE' : 'en-US';
      recognition.continuous = false;
      recognition.interimResults = true;
      recognition.maxAlternatives = 1;

      recognition.onstart = () => {
        isListeningRef.current = true;
        setIsListening(true);
      };

      recognition.onresult = (event) => {
        let interim = '';
        let finalChunk = '';
        for (let i = event.resultIndex; i < event.results.length; i++) {
          const piece = event.results[i][0]?.transcript || '';
          if (event.results[i].isFinal) {
            finalChunk += piece;
          } else {
            interim += piece;
          }
        }
        if (finalChunk) {
          finalBufferRef.current = `${finalBufferRef.current} ${finalChunk}`.trim();
        }
        const combined = `${finalBufferRef.current} ${interim}`.trim();
        setInterimTranscript(combined);
        onTranscriptRef.current?.(combined, Boolean(finalChunk && !interim));
      };

      recognition.onerror = (event) => {
        if (event.error === 'not-allowed' || event.error === 'service-not-allowed') {
          setError(
            lang === 'ar'
              ? 'يرجى السماح بالوصول إلى الميكروفون لاستخدام الصوت.'
              : 'Please allow microphone access to speak to Athar.'
          );
        } else if (event.error === 'no-speech') {
          setError(
            lang === 'ar'
              ? 'لم نسمع صوتاً — اضغط على الميكروفون وتحدث بوضوح.'
              : 'No speech detected — tap the mic and speak clearly.'
          );
        } else if (event.error !== 'aborted') {
          setError(
            lang === 'ar'
              ? `تعذّر التقاط الصوت (${event.error}).`
              : `Voice input paused (${event.error}).`
          );
        }
        stopListening();
      };

      recognition.onend = () => {
        const spoken = finalBufferRef.current.trim();
        isListeningRef.current = false;
        setIsListening(false);
        recognitionRef.current = null;
        cleanupAudio();
        if (spoken) {
          onFinalRef.current?.(spoken);
        }
      };

      recognitionRef.current = recognition;
      isListeningRef.current = true;
      setIsListening(true);
      recognition.start();
    } catch {
      setError(
        lang === 'ar'
          ? 'تعذّر تشغيل الميكروفون حالياً. حاول مرة أخرى.'
          : 'Could not start microphone recognition right now. Please try again.'
      );
      stopListening();
    }
  }, [cleanupAudio, hasMediaDevices, lang, speechCtor, startVisualizerLoop, stopListening]);

  const toggleListening = useCallback(async () => {
    if (isListeningRef.current) {
      stopListening();
    } else {
      await startListening();
    }
  }, [startListening, stopListening]);

  return {
    isListening,
    isSupported,
    hasMicStream,
    interimTranscript,
    levels,
    error,
    startListening,
    stopListening,
    toggleListening,
    clearError: () => setError(null),
  };
}
