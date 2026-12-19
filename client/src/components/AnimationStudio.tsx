import { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowDownToLine,
  ChevronLeft,
  ChevronRight,
  Film,
  LoaderCircle,
  Pause,
  Play,
  RotateCcw,
  Sparkles,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { api } from '../api';
import type { AnimationPlan } from '../types';

interface Props {
  defaultTopic?: string;
  defaultSubject?: string;
  grade?: string;
  sourceText?: string;
  workspaceRole?: 'student' | 'teacher';
}

const SUBJECTS = [
  'Physics',
  'Chemistry',
  'Biology',
  'Mathematics',
  'Astronomy',
  'Geography',
  'History',
  'Technology',
  'Engineering',
  'General',
];

export function AnimationStudio({
  defaultTopic = '',
  defaultSubject = 'Physics',
  grade = '9',
  sourceText = '',
  workspaceRole = 'teacher',
}: Props) {
  const [topic, setTopic] = useState(defaultTopic);
  const [subject, setSubject] = useState(SUBJECTS.includes(defaultSubject) ? defaultSubject : 'Physics');
  const [plan, setPlan] = useState<AnimationPlan | null>(null);
  const [sceneIdx, setSceneIdx] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speakNarration, setSpeakNarration] = useState(false);
  const [busy, setBusy] = useState(false);
  const [recordingBusy, setRecordingBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const timeRef = useRef(0);

  useEffect(() => {
    if (defaultTopic && !topic) setTopic(defaultTopic);
  }, [defaultTopic, topic]);

  const currentScene = plan?.scenes[Math.min(sceneIdx, Math.max(0, (plan?.scenes.length || 1) - 1))];

  useEffect(() => {
    if (!speakNarration || !playing || !currentScene || typeof window === 'undefined' || !('speechSynthesis' in window)) {
      return;
    }
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(currentScene.narration);
    utter.rate = 0.98;
    window.speechSynthesis.speak(utter);
    return () => {
      window.speechSynthesis.cancel();
    };
  }, [speakNarration, playing, sceneIdx, currentScene]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let raf = 0;
    let lastTs = performance.now();

    const drawFrame = (t: number) => {
      const w = canvas.width;
      const h = canvas.height;
      ctx.clearRect(0, 0, w, h);

      // Clean Navy/Slate Canvas Backdrop
      const bg = ctx.createLinearGradient(0, 0, 0, h);
      bg.addColorStop(0, '#0f1b3d');
      bg.addColorStop(1, '#172554');
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, w, h);

      // Generic sequence renderer: only AI-validated scene labels determine the visual.
      ctx.strokeStyle = 'rgba(165, 180, 252, 0.08)';
      ctx.lineWidth = 1;
      for (let gx = 40; gx < w; gx += 48) {
        ctx.beginPath();
        ctx.moveTo(gx, 0);
        ctx.lineTo(gx, h);
        ctx.stroke();
      }
      for (let gy = 40; gy < h; gy += 48) {
        ctx.beginPath();
        ctx.moveTo(0, gy);
        ctx.lineTo(w, gy);
        ctx.stroke();
      }

      const elements = currentScene?.elements || [];
      if (elements.length) {
        const columns = Math.min(4, elements.length);
        const gap = 14;
        const cardWidth = (w - 64 - gap * (columns - 1)) / columns;
        const cardHeight = 76;
        const positions = elements.map((_, index) => ({
          x: 32 + (index % columns) * (cardWidth + gap),
          y: 82 + Math.floor(index / columns) * 118,
        }));
        const activeIndex = Math.floor(t * 0.7) % elements.length;

        positions.forEach((position, index) => {
          const next = positions[index + 1];
          if (next && Math.floor(index / columns) === Math.floor((index + 1) / columns)) {
            const startX = position.x + cardWidth;
            const endX = next.x;
            const midY = position.y + cardHeight / 2;
            ctx.strokeStyle = '#93c5fd';
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.moveTo(startX, midY);
            ctx.lineTo(endX, midY);
            ctx.stroke();
            ctx.fillStyle = '#93c5fd';
            ctx.beginPath();
            ctx.moveTo(endX, midY);
            ctx.lineTo(endX - 7, midY - 5);
            ctx.lineTo(endX - 7, midY + 5);
            ctx.fill();
          }

          ctx.fillStyle = index === activeIndex ? 'rgba(251, 191, 36, 0.2)' : 'rgba(96, 165, 250, 0.14)';
          ctx.strokeStyle = index === activeIndex ? '#fbbf24' : 'rgba(165, 180, 252, 0.55)';
          ctx.lineWidth = index === activeIndex ? 2 : 1;
          ctx.beginPath();
          ctx.roundRect(position.x, position.y, cardWidth, cardHeight, 10);
          ctx.fill();
          ctx.stroke();

          ctx.fillStyle = '#93c5fd';
          ctx.font = '600 10px sans-serif';
          ctx.textAlign = 'left';
          ctx.fillText(`STEP ${index + 1}`, position.x + 10, position.y + 18);
          ctx.fillStyle = '#f8fafc';
          ctx.font = '12px sans-serif';
          const words = elements[index].split(/\s+/);
          let line = '';
          let lineNumber = 0;
          for (const word of words) {
            const candidate = line ? `${line} ${word}` : word;
            if (ctx.measureText(candidate).width > cardWidth - 20 && line) {
              ctx.fillText(line, position.x + 10, position.y + 40 + lineNumber * 16);
              line = word;
              lineNumber += 1;
              if (lineNumber === 2) break;
            } else {
              line = candidate;
            }
          }
          if (lineNumber < 2 && line) ctx.fillText(line, position.x + 10, position.y + 40 + lineNumber * 16);
        });
      } else {
        ctx.fillStyle = '#dbeafe';
        ctx.font = '15px sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('Generate an AI animation to see its validated scene sequence.', w / 2, h / 2);
      }

      if (currentScene?.mathExpression || currentScene?.timelineYear) {
        ctx.fillStyle = '#fbbf24';
        ctx.font = 'bold 13px monospace';
        ctx.textAlign = 'left';
        ctx.fillText((currentScene.mathExpression || currentScene.timelineYear || '').slice(0, 48), 32, h - 84);
      }

      // Subtitle bar at bottom
      ctx.fillStyle = 'rgba(9, 17, 42, 0.88)';
      ctx.fillRect(0, h - 68, w, 68);
      ctx.fillStyle = '#FFFFFF';
      ctx.font = '600 13px sans-serif';
      const subtitleText =
        currentScene?.subtitle ||
        currentScene?.visualCaption ||
        'Generate a topic animation plan to view its scenes.';
      ctx.fillText(subtitleText.slice(0, 92), 24, h - 40);
      ctx.fillStyle = '#93C5FD';
      ctx.font = '11px sans-serif';
      ctx.fillText(
        currentScene ? `Scene ${sceneIdx + 1}/${plan?.scenes.length}: ${currentScene.title}` : 'No animation generated',
        24,
        h - 18,
      );
    };

    const tick = (now: number) => {
      const dt = Math.min(0.05, (now - lastTs) / 1000);
      lastTs = now;
      if (playing) {
        timeRef.current += dt;
        if (plan && currentScene && timeRef.current >= currentScene.durationSec) {
          timeRef.current = 0;
          setSceneIdx(idx => (idx + 1) % plan.scenes.length);
        }
      }
      drawFrame(timeRef.current);
      raf = requestAnimationFrame(tick);
    };

    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing, plan, sceneIdx, currentScene]);

  const handleGenerate = async () => {
    if (topic.trim().length < 2) {
      setError('Enter a topic before generating an animation plan.');
      return;
    }
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const res = await api<{ plan: AnimationPlan; provider: string }>('/api/animation/plan', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ topic: topic.trim(), subject, grade, sourceText }),
      });
      setPlan(res.plan);
      setSceneIdx(0);
      timeRef.current = 0;
      setPlaying(true);
      setNotice(`Animation storyboard planned via ${res.provider}.`);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Animation plan generation failed.');
    } finally {
      setBusy(false);
    }
  };

  const recordWebM = async () => {
    const canvas = canvasRef.current;
    if (!canvas || typeof MediaRecorder === 'undefined' || !canvas.captureStream) {
      setError('Browser MediaRecorder canvas capture is unavailable in this environment.');
      return;
    }
    setRecordingBusy(true);
    setError('');
    setPlaying(true);
    try {
      const stream = canvas.captureStream(24);
      const recorder = new MediaRecorder(stream, { mimeType: MediaRecorder.isTypeSupported('video/webm') ? 'video/webm' : undefined });
      const chunks: BlobPart[] = [];
      recorder.ondataavailable = ev => {
        if (ev.data.size > 0) chunks.push(ev.data);
      };
      const done = new Promise<Blob>(resolve => {
        recorder.onstop = () => resolve(new Blob(chunks, { type: 'video/webm' }));
      });
      recorder.start();
      window.setTimeout(() => recorder.stop(), 4000);
      const blob = await done;
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `studystein-animation-${subject.toLowerCase()}.webm`;
      a.click();
      URL.revokeObjectURL(url);
      setNotice('Exported 4-second WebM canvas animation clip.');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Canvas video export failed.');
    } finally {
      setRecordingBusy(false);
    }
  };

  return (
    <div className="studio-stack">
      <div className="panel studio-card">
        <div className="panel-heading compact-inline">
          <div className="step-number"><Film size={15} /></div>
          <div>
            <h2>Educational Animation & Explainer Studio</h2>
            <p>
              {workspaceRole === 'student'
                ? 'Generate visual step-by-step concept animations across Science, Math, History, and Engineering.'
                : 'Plan and record narrated instructional animations aligned to classroom topics.'}
            </p>
          </div>
        </div>

        <div className="studio-form-row">
          <div className="studio-grow">
            <label className="field-label" htmlFor="anim-topic">CONCEPT OR TOPIC</label>
            <input
              id="anim-topic"
              className="studio-input"
              value={topic}
              onChange={e => setTopic(e.target.value)}
              placeholder="e.g. Electromagnetic induction, Mitosis, Plate tectonics"
            />
          </div>
          <div>
            <label className="field-label" htmlFor="anim-subject">SUBJECT DOMAIN</label>
            <select id="anim-subject" className="studio-select" value={subject} onChange={e => setSubject(e.target.value)}>
              {SUBJECTS.map(s => <option key={s} value={s}>{s}</option>)}
            </select>
          </div>
          <div className="studio-btn-group">
            <button type="button" className="primary-btn" onClick={() => void handleGenerate()} disabled={busy || topic.trim().length < 2}>
              {busy ? <><LoaderCircle size={15} className="spin" /> Planning…</> : <><Sparkles size={15} /> Generate Animation</>}
            </button>
          </div>
        </div>

        {error && (
          <p className="inline-error" role="alert">
            <AlertCircle size={14} /> {error}
            <button type="button" className="secondary-btn" onClick={() => void handleGenerate()} disabled={busy || topic.trim().length < 2}>Retry</button>
          </p>
        )}
        {notice && <p className="inline-notice">{notice}</p>}

        <div className="animation-stage-wrap">
          <canvas ref={canvasRef} width={760} height={380} className="animation-canvas" />
          <div className="animation-controls">
            <div className="studio-btn-group">
              <button type="button" className="secondary-btn" onClick={() => setPlaying(p => !p)} disabled={!plan}>
                {playing ? <><Pause size={14} /> Pause</> : <><Play size={14} /> Play</>}
              </button>
              <button
                type="button"
                className="secondary-btn"
                disabled={!plan}
                onClick={() => {
                  timeRef.current = 0;
                  setSceneIdx(0);
                }}
              >
                <RotateCcw size={14} /> Restart
              </button>
              {plan && plan.scenes.length > 1 && (
                <>
                  <button
                    type="button"
                    className="secondary-btn"
                    onClick={() => {
                      timeRef.current = 0;
                      setSceneIdx(i => Math.max(0, i - 1));
                    }}
                  >
                    <ChevronLeft size={14} /> Prev
                  </button>
                  <button
                    type="button"
                    className="secondary-btn"
                    onClick={() => {
                      timeRef.current = 0;
                      setSceneIdx(i => (i + 1) % plan.scenes.length);
                    }}
                  >
                    Next <ChevronRight size={14} />
                  </button>
                </>
              )}
              <button type="button" className="secondary-btn" onClick={() => setSpeakNarration(s => !s)} disabled={!plan}>
                {speakNarration ? <><Volume2 size={14} /> Narration On</> : <><VolumeX size={14} /> Narration Off</>}
              </button>
            </div>
            <button type="button" className="secondary-btn" onClick={() => void recordWebM()} disabled={recordingBusy || !plan}>
              {recordingBusy ? <><LoaderCircle size={14} className="spin" /> Recording 4s…</> : <><ArrowDownToLine size={14} /> Export WebM Clip</>}
            </button>
          </div>
        </div>

        {plan && (
          <div className="studio-meta-box">
            <div className="studio-meta-head">
              <b>{plan.title}</b>
              <span className="pill-tag">AI plan · {plan.visualDomain}</span>
            </div>
            <p className="muted-copy">{plan.summary}</p>
            <p className="honesty-note">Honest Scope Note: {plan.limitationsNote}</p>
            <p className="honesty-note">AI-generated, check against your textbook.</p>
            {currentScene && (
              <div className="scene-script-box">
                <span className="field-label">SCENE {sceneIdx + 1} NARRATION</span>
                <p>{currentScene.narration}</p>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
