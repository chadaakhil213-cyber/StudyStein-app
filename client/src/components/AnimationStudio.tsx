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

      const visuals = currentScene?.visuals || [];
      if (visuals.length) {
        const colors: Record<string, string> = {
          blue: '#60a5fa', indigo: '#a5b4fc', gold: '#fbbf24',
          red: '#f87171', green: '#4ade80', white: '#f8fafc',
        };
        visuals.forEach(visual => {
          const unit = Math.min(w, h);
          const size = (visual.size / 100) * unit;
          const motionPhase = (t / 3) * Math.PI * 2 * visual.direction;
          const offset = visual.motion === 'translate' ? Math.sin(motionPhase) * (visual.distance / 100) * w : 0;
          const verticalOffset = visual.motion === 'oscillate' ? Math.sin(motionPhase) * (visual.distance / 100) * h : 0;
          const pulse = visual.motion === 'pulse' ? 1 + 0.12 * Math.sin(motionPhase) : 1;
          const rotation = visual.motion === 'rotate' ? motionPhase : 0;
          const x = (visual.x / 100) * w + offset;
          const y = (visual.y / 100) * (h - 82) + verticalOffset;
          const color = colors[visual.color];

          ctx.save();
          ctx.translate(x, y);
          ctx.rotate(rotation);
          ctx.scale(pulse, pulse);
          ctx.fillStyle = `${color}33`;
          ctx.strokeStyle = color;
          ctx.lineWidth = 3;
          ctx.lineJoin = 'round';

          if (visual.kind === 'circle') {
            ctx.beginPath();
            ctx.arc(0, 0, size, 0, Math.PI * 2);
            ctx.fill();
            ctx.stroke();
          } else if (visual.kind === 'rectangle') {
            ctx.beginPath();
            ctx.roundRect(-size, -size * 0.65, size * 2, size * 1.3, 5);
            ctx.fill();
            ctx.stroke();
          } else if (visual.kind === 'gear') {
            const teeth = 12;
            ctx.beginPath();
            for (let point = 0; point < teeth * 4; point += 1) {
              const radius = point % 4 < 2 ? size : size * 0.78;
              const angle = (point / (teeth * 4)) * Math.PI * 2;
              const px = Math.cos(angle) * radius;
              const py = Math.sin(angle) * radius;
              if (point === 0) ctx.moveTo(px, py);
              else ctx.lineTo(px, py);
            }
            ctx.closePath();
            ctx.fill();
            ctx.stroke();
            ctx.beginPath();
            ctx.arc(0, 0, size * 0.25, 0, Math.PI * 2);
            ctx.stroke();
          } else if (visual.kind === 'arrow') {
            ctx.beginPath();
            ctx.moveTo(-size, 0);
            ctx.lineTo(size, 0);
            ctx.moveTo(size, 0);
            ctx.lineTo(size * 0.35, -size * 0.45);
            ctx.moveTo(size, 0);
            ctx.lineTo(size * 0.35, size * 0.45);
            ctx.stroke();
          } else {
            ctx.beginPath();
            for (let point = 0; point <= 40; point += 1) {
              const px = -size + (point / 40) * size * 2;
              const py = Math.sin((point / 40) * Math.PI * 4 - t * 2) * size * 0.55;
              if (point === 0) ctx.moveTo(px, py);
              else ctx.lineTo(px, py);
            }
            ctx.stroke();
          }

          ctx.fillStyle = '#f8fafc';
          ctx.font = '600 12px sans-serif';
          ctx.textAlign = 'center';
          ctx.fillText(visual.label.slice(0, 30), 0, size + 19);
          ctx.restore();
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
    setPlan(null);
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
    if (!canvas || !plan || typeof MediaRecorder === 'undefined' || !canvas.captureStream) {
      setError('Browser MediaRecorder canvas capture is unavailable in this environment.');
      return;
    }
    setRecordingBusy(true);
    setError('');
    setPlaying(true);
    let activeStream: MediaStream | null = null;
    let stopTimer = 0;
    try {
      const stream = canvas.captureStream(24);
      activeStream = stream;
      const mimeType = ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'].find(type => MediaRecorder.isTypeSupported(type));
      const recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
      const chunks: BlobPart[] = [];
      recorder.ondataavailable = ev => {
        if (ev.data.size > 0) chunks.push(ev.data);
      };
      const done = new Promise<Blob>((resolve, reject) => {
        recorder.onerror = () => reject(new Error('The browser could not encode this WebM recording.'));
        recorder.onstop = () => resolve(new Blob(chunks, { type: recorder.mimeType || 'video/webm' }));
      });
      timeRef.current = 0;
      setSceneIdx(0);
      recorder.start();
      const durationMs = plan.scenes.reduce((total, scene) => total + scene.durationSec * 1000, 0);
      stopTimer = window.setTimeout(() => {
        if (recorder.state === 'recording') recorder.stop();
      }, durationMs);
      const blob = await done;
      setPlaying(false);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `studystein-animation-${subject.toLowerCase()}.webm`;
      a.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      setNotice(`Exported full ${plan.scenes.length}-scene animation as silent WebM. Browser speech narration is available during preview but is not embedded in this video.`);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Canvas video export failed.');
      setPlaying(false);
    } finally {
      window.clearTimeout(stopTimer);
      activeStream?.getTracks().forEach(track => track.stop());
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
                ? 'Generate multi-scene concept animations across Science, Math, History, and Engineering.'
                : 'Create a multi-scene instructional animation with captions and optional browser narration.'}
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
          <canvas
            ref={canvasRef}
            width={760}
            height={380}
            className="animation-canvas"
            role="img"
            aria-label={currentScene ? `Educational animation scene: ${currentScene.title}. ${currentScene.subtitle}` : 'Generated educational animation preview'}
          />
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
              {recordingBusy ? <><LoaderCircle size={14} className="spin" /> Recording film…</> : <><ArrowDownToLine size={14} /> Export full WebM</>}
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
            <p className="muted-copy">Export is a browser-rendered silent WebM with scene captions. Browser speech synthesis can narrate the preview, but audio is not recorded or exported; MP4 is not offered.</p>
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
