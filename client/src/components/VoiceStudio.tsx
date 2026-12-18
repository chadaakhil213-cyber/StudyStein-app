import { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowDownToLine,
  LoaderCircle,
  Mic,
  MicOff,
  PhoneCall,
  Send,
  Volume2,
} from 'lucide-react';
import { api, apiBlob } from '../api';
import type { VoiceCapabilities } from '../types';

interface Props {
  mode: 'teacher' | 'call';
  defaultTopic?: string;
  defaultContext?: string;
  projectId?: string;
}

export function VoiceStudio({ mode, defaultTopic = '', defaultContext = '', projectId }: Props) {
  const [caps, setCaps] = useState<VoiceCapabilities | null>(null);
  const [loadingCaps, setLoadingCaps] = useState(true);
  const [browserVoices, setBrowserVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [selectedVoice, setSelectedVoice] = useState('');

  // Teacher TTS controls
  const [scriptText, setScriptText] = useState(
    'Welcome to today’s lesson. [pause 1s] Let us trace how the core concept works step by step.',
  );
  const [speed, setSpeed] = useState(1.0);
  const [stability, setStability] = useState(0.5);
  const [style, setStyle] = useState(0.2);
  const [speaking, setSpeaking] = useState(false);
  const [audioUrl, setAudioUrl] = useState('');

  // Student AI Call / Doubt session
  const [recording, setRecording] = useState(false);
  const [transcribing, setTranscribing] = useState(false);
  const [callInput, setCallInput] = useState('');
  const [callBusy, setCallBusy] = useState(false);
  const [transcriptLog, setTranscriptLog] = useState<Array<{ role: 'student' | 'tutor'; text: string; basis?: string }>>([]);
  const [error, setError] = useState('');

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<BlobPart[]>([]);

  useEffect(() => {
    let mounted = true;
    api<VoiceCapabilities>('/api/voice/capabilities')
      .then(data => {
        if (!mounted) return;
        setCaps(data);
        if (data.tts.voices.length > 0) setSelectedVoice(data.tts.voices[0].id);
      })
      .catch(e => {
        if (mounted) setError(e instanceof Error ? e.message : 'Unable to inspect voice capabilities.');
      })
      .finally(() => {
        if (mounted) setLoadingCaps(false);
      });

    const loadBrowserVoices = () => {
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        const list = window.speechSynthesis.getVoices();
        setBrowserVoices(list);
        if (!selectedVoice && list.length > 0) setSelectedVoice(list[0].name);
      }
    };
    loadBrowserVoices();
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.onvoiceschanged = loadBrowserVoices;
    }

    return () => {
      mounted = false;
    };
  }, []);

  const speakWithBrowser = (rawText: string) => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
      setError('Browser Speech Synthesis is unavailable in this browser.');
      return;
    }
    window.speechSynthesis.cancel();
    // Parse [pause Xs] tags into sequential utterances
    const segments = rawText.split(/\[pause\s+(\d+(?:\.\d+)?)s?\]/i);
    let idx = 0;
    const playNext = () => {
      if (idx >= segments.length) {
        setSpeaking(false);
        return;
      }
      const part = segments[idx++]?.trim();
      const pauseSec = idx < segments.length ? Number(segments[idx++]) || 0 : 0;
      if (part) {
        const utter = new SpeechSynthesisUtterance(part);
        utter.rate = speed;
        const match = browserVoices.find(v => v.name === selectedVoice);
        if (match) utter.voice = match;
        utter.onend = () => {
          if (pauseSec > 0) window.setTimeout(playNext, Math.min(pauseSec, 5) * 1000);
          else playNext();
        };
        window.speechSynthesis.speak(utter);
      } else if (pauseSec > 0) {
        window.setTimeout(playNext, Math.min(pauseSec, 5) * 1000);
      } else {
        playNext();
      }
    };
    setSpeaking(true);
    playNext();
  };

  const handleTeacherSpeak = async (download = false) => {
    setError('');
    if (!scriptText.trim()) return;
    if (caps?.tts.provider === 'elevenlabs') {
      setSpeaking(true);
      try {
        const cleanText = scriptText.replace(/\[pause\s+\d+(?:\.\d+)?s?\]/gi, ' ... ');
        const blob = await apiBlob('/api/voice/speak', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            text: cleanText,
            voiceId: selectedVoice || undefined,
            speed,
            stability,
            style,
          }),
        });
        if (audioUrl) URL.revokeObjectURL(audioUrl);
        const url = URL.createObjectURL(blob);
        setAudioUrl(url);
        if (download) {
          const a = document.createElement('a');
          a.href = url;
          a.download = 'studystein-narration.mp3';
          a.click();
        } else {
          const audio = new Audio(url);
          audio.onended = () => setSpeaking(false);
          await audio.play();
        }
      } catch (e) {
        setError(e instanceof Error ? e.message : 'ElevenLabs synthesis failed.');
        setSpeaking(false);
      }
      return;
    }

    if (download) {
      setError('MP3 download requires ElevenLabs TTS configuration. Browser voices support live playback only.');
      return;
    }
    speakWithBrowser(scriptText);
  };

  const submitDoubtQuestion = async (questionText: string) => {
    const q = questionText.trim();
    if (q.length < 3) return;
    setError('');
    setCallBusy(true);
    setTranscriptLog(prev => [...prev, { role: 'student', text: q }]);
    setCallInput('');
    try {
      const res = await api<{ text: string; mode: string; groundedOn: string[] }>('/api/tutor', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          projectId: projectId || undefined,
          topic: defaultTopic || 'Current Study Topic',
          contextText: defaultContext || undefined,
          question: q,
        }),
      });
      setTranscriptLog(prev => [
        ...prev,
        {
          role: 'tutor',
          text: res.text,
          basis: `${res.mode}${res.groundedOn.length ? ` (${res.groundedOn.join(', ')})` : ''}`,
        },
      ]);
      if (caps?.tts.provider === 'elevenlabs') {
        const blob = await apiBlob('/api/voice/speak', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ text: res.text.slice(0, 1200) }),
        });
        const url = URL.createObjectURL(blob);
        const audio = new Audio(url);
        audio.onended = () => URL.revokeObjectURL(url);
        await audio.play().catch(() => {});
      } else if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        const utter = new SpeechSynthesisUtterance(res.text.slice(0, 600));
        window.speechSynthesis.speak(utter);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Doubt tutor request failed.');
    } finally {
      setCallBusy(false);
    }
  };

  const toggleMic = async () => {
    setError('');
    if (recording) {
      mediaRecorderRef.current?.stop();
      setRecording(false);
      return;
    }

    // If cloud STT (Deepgram / Groq Whisper) is active, record audio and send to /api/voice/transcribe
    if (caps?.stt.deepgram || caps?.stt.groqWhisper) {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        const recorder = new MediaRecorder(stream);
        chunksRef.current = [];
        recorder.ondataavailable = ev => {
          if (ev.data.size > 0) chunksRef.current.push(ev.data);
        };
        recorder.onstop = async () => {
          stream.getTracks().forEach(t => t.stop());
          const blob = new Blob(chunksRef.current, { type: 'audio/webm' });
          const form = new FormData();
          form.append('audio', blob, 'student-question.webm');
          setTranscribing(true);
          try {
            const stt = await api<{ text: string }>('/api/voice/transcribe', { method: 'POST', body: form });
            if (stt.text) await submitDoubtQuestion(stt.text);
          } catch (e) {
            setError(e instanceof Error ? e.message : 'Audio transcription failed.');
          } finally {
            setTranscribing(false);
          }
        };
        mediaRecorderRef.current = recorder;
        recorder.start();
        setRecording(true);
      } catch (e) {
        setError(e instanceof Error ? e.message : 'Microphone permission denied or unavailable.');
      }
      return;
    }

    // Otherwise try browser SpeechRecognition
    const win = window as unknown as {
      SpeechRecognition?: new () => {
        lang: string;
        onresult: (ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void;
        onerror: (ev: { error: string }) => void;
        onend: () => void;
        start: () => void;
      };
      webkitSpeechRecognition?: new () => {
        lang: string;
        onresult: (ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void;
        onerror: (ev: { error: string }) => void;
        onend: () => void;
        start: () => void;
      };
    };
    const Rec = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!Rec) {
      setError('Microphone cloud STT (Deepgram/Groq) is not configured and browser SpeechRecognition is unavailable. Use text input below.');
      return;
    }
    const rec = new Rec();
    rec.lang = 'en-US';
    setRecording(true);
    rec.onresult = ev => {
      const spoken = ev.results[0]?.[0]?.transcript || '';
      setCallInput(spoken);
      if (spoken.trim().length >= 3) void submitDoubtQuestion(spoken);
    };
    rec.onerror = ev => {
      setError(`Voice recognition error: ${ev.error}. Type your question below instead.`);
      setRecording(false);
    };
    rec.onend = () => setRecording(false);
    rec.start();
  };

  if (mode === 'teacher') {
    const isCloud = caps?.tts.provider === 'elevenlabs';
    return (
      <div className="panel studio-card">
        <div className="panel-heading compact-inline">
          <div className="step-number"><Volume2 size={15} /></div>
          <div>
            <h2>Teacher AI Voice Studio</h2>
            <p>
              {loadingCaps
                ? 'Inspecting connected voice providers…'
                : isCloud
                  ? 'ElevenLabs Cloud TTS active — voice tone, stability, speed, and MP3 export enabled.'
                  : 'Browser Web Speech mode — ElevenLabs key not configured; showing only real browser-supported controls.'}
            </p>
          </div>
          <span className="pill-tag">{isCloud ? 'ElevenLabs TTS' : 'Browser Speech'}</span>
        </div>

        <div className="studio-form-grid">
          <div>
            <label className="field-label" htmlFor="voice-select">VOICE</label>
            <select
              id="voice-select"
              className="studio-select"
              value={selectedVoice}
              onChange={e => setSelectedVoice(e.target.value)}
            >
              {isCloud
                ? caps?.tts.voices.map(v => (
                    <option key={v.id} value={v.id}>
                      {v.name} {v.accent ? `(${v.accent})` : ''}
                    </option>
                  ))
                : browserVoices.length
                  ? browserVoices.map(v => (
                      <option key={v.name} value={v.name}>
                        {v.name} ({v.lang})
                      </option>
                    ))
                  : <option value="">Default System Voice</option>}
            </select>
          </div>

          <div>
            <label className="field-label" htmlFor="voice-speed">SPEED ({speed.toFixed(2)}x)</label>
            <input
              id="voice-speed"
              type="range"
              min={0.75}
              max={1.25}
              step={0.05}
              value={speed}
              onChange={e => setSpeed(Number(e.target.value))}
            />
          </div>

          {caps?.tts.supportsStabilityControl && (
            <div>
              <label className="field-label" htmlFor="voice-stability">STABILITY ({stability.toFixed(2)})</label>
              <input
                id="voice-stability"
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={stability}
                onChange={e => setStability(Number(e.target.value))}
              />
            </div>
          )}

          {caps?.tts.supportsStyleControl && (
            <div>
              <label className="field-label" htmlFor="voice-style">EXPRESSIVENESS ({style.toFixed(2)})</label>
              <input
                id="voice-style"
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={style}
                onChange={e => setStyle(Number(e.target.value))}
              />
            </div>
          )}
        </div>

        <label className="field-label" htmlFor="voice-script">
          NARRATION SCRIPT <span>Supports inline pause markers like [pause 1s]</span>
        </label>
        <textarea
          id="voice-script"
          className="prompt-box"
          rows={4}
          value={scriptText}
          onChange={e => setScriptText(e.target.value)}
        />

        {error && <p className="inline-error"><AlertCircle size={14} /> {error}</p>}

        <div className="studio-btn-group">
          <button type="button" className="primary-btn" onClick={() => void handleTeacherSpeak(false)} disabled={speaking}>
            {speaking ? <><LoaderCircle size={15} className="spin" /> Speaking…</> : <><Volume2 size={15} /> Test Voice Playback</>}
          </button>
          {caps?.tts.supportsAudioDownload && (
            <button type="button" className="secondary-btn" onClick={() => void handleTeacherSpeak(true)} disabled={speaking}>
              <ArrowDownToLine size={15} /> Download MP3
            </button>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="panel studio-card">
      <div className="panel-heading compact-inline">
        <div className="step-number"><PhoneCall size={15} /></div>
        <div>
          <h2>AI Call & Doubt Session</h2>
          <p>
            Ask doubts by voice or text. Answers stay grounded on your current study material and speak back aloud.
          </p>
        </div>
        <span className="pill-tag">
          {caps?.stt.deepgram ? 'Deepgram STT' : caps?.stt.groqWhisper ? 'Groq Whisper STT' : 'Browser / Text Fallback'}
        </span>
      </div>

      <div className="call-controls-bar">
        <button type="button" className={recording ? 'danger-btn' : 'primary-btn'} onClick={() => void toggleMic()} disabled={transcribing || callBusy}>
          {recording ? <><MicOff size={15} /> Stop & Send Voice</> : transcribing ? <><LoaderCircle size={15} className="spin" /> Transcribing…</> : <><Mic size={15} /> Ask by Microphone</>}
        </button>
        <span className="muted-copy">
          {caps?.stt.deepgram || caps?.stt.groqWhisper
            ? 'Server speech-to-text active.'
            : 'Using browser speech recognition when supported, with instant text fallback below.'}
        </span>
      </div>

      <div className="call-input-row">
        <input
          className="studio-input"
          value={callInput}
          onChange={e => setCallInput(e.target.value)}
          onKeyDown={e => {
            if (e.key === 'Enter') void submitDoubtQuestion(callInput);
          }}
          placeholder="Type any doubt or follow-up question…"
        />
        <button type="button" className="secondary-btn" onClick={() => void submitDoubtQuestion(callInput)} disabled={callBusy || callInput.trim().length < 3}>
          {callBusy ? <LoaderCircle size={14} className="spin" /> : <Send size={14} />} Ask
        </button>
      </div>

      {error && <p className="inline-error"><AlertCircle size={14} /> {error}</p>}

      <div className="call-transcript">
        {transcriptLog.length === 0 ? (
          <p className="muted-copy">No questions asked yet. Tap the microphone or type a question to begin.</p>
        ) : (
          transcriptLog.map((entry, idx) => (
            <div key={idx} className={`transcript-bubble ${entry.role}`}>
              <b>{entry.role === 'student' ? 'You' : 'StudyStein Tutor'}</b>
              <p>{entry.text}</p>
              {entry.basis && <small>Basis: {entry.basis}</small>}
            </div>
          ))
        )}
      </div>
    </div>
  );
}
