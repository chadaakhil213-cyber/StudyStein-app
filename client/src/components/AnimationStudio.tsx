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

const DEMO_PLANS: Record<string, AnimationPlan> = {
  Physics: {
    title: 'Simple Harmonic Motion & Restoring Force (Schematic Demo)',
    subject: 'Physics',
    visualDomain: 'physics',
    summary: 'Built-in schematic preview showing oscillation phase, restoring force vectors, and energy exchange.',
    limitationsNote: 'Built-in 2D vector schematic: neglects air damping and large-angle nonlinearity.',
    scenes: [
      {
        id: 's1',
        title: 'Equilibrium & Displacement',
        durationSec: 6,
        narration: 'When displaced from equilibrium, gravity creates a restoring force pulling the bob back toward the center.',
        subtitle: 'Restoring force F = -kx points toward equilibrium.',
        visualCaption: 'Vector oscillation around x = 0',
        elements: ['Equilibrium line', 'Restoring force', 'Displacement x', 'Velocity vector'],
        mathExpression: 'x(t) = A cos(ωt)',
      },
      {
        id: 's2',
        title: 'Energy Exchange Cycle',
        durationSec: 6,
        narration: 'Potential energy peaks at turning points while kinetic energy reaches its maximum through equilibrium.',
        subtitle: 'Total mechanical energy remains conserved in ideal SHM.',
        visualCaption: 'Kinetic and potential energy swap smoothly',
        elements: ['Potential max', 'Kinetic max', 'Phase angle', 'Period T'],
        mathExpression: 'T = 2π√(L/g)',
      },
    ],
  },
  Chemistry: {
    title: 'Covalent Bonding & Electron Sharing (Schematic Demo)',
    subject: 'Chemistry',
    visualDomain: 'chemistry',
    summary: 'Built-in schematic preview illustrating valence electron shells overlapping into a shared bonding pair.',
    limitationsNote: 'Uses a simplified Bohr/Lewis orbital schematic rather than 3D quantum probability clouds.',
    scenes: [
      {
        id: 'c1',
        title: 'Valence Shell Approach',
        durationSec: 6,
        narration: 'Two nonmetal atoms approach closely so their outer valence shells experience mutual electrostatic attraction.',
        subtitle: 'Nuclei attract shared electrons while shells overlap.',
        visualCaption: 'Valence shells approaching bonding distance',
        elements: ['Nucleus +', 'Valence shell', 'Shared pair', 'Octet stability'],
      },
      {
        id: 'c2',
        title: 'Stable Shared Pair',
        durationSec: 6,
        narration: 'The shared electron pair orbits between both nuclei, lowering potential energy and stabilizing the molecule.',
        subtitle: 'Covalent bond locks atoms at equilibrium bond length.',
        visualCaption: 'Shared electron density between atoms',
        elements: ['Sigma overlap', 'Bond length', 'Stable molecule'],
      },
    ],
  },
  Mathematics: {
    title: 'Sine & Cosine Wave Transformations (Schematic Demo)',
    subject: 'Mathematics',
    visualDomain: 'math',
    summary: 'Built-in coordinate plane animation plotting periodic waves and amplitude/frequency modulation.',
    limitationsNote: 'Plots discrete sampled values over a bounded domain [-2π, 2π].',
    scenes: [
      {
        id: 'm1',
        title: 'Periodic Oscillation Curve',
        durationSec: 6,
        narration: 'As angle theta sweeps along the horizontal axis, vertical height traces a smooth periodic wave.',
        subtitle: 'y = sin(x) completes one full cycle every 2π radians.',
        visualCaption: 'Plotted curve with moving tangent marker',
        elements: ['x-axis (rad)', 'y = sin(x)', 'Amplitude A', 'Period 2π'],
        mathExpression: 'y = A sin(kx + φ)',
      },
    ],
  },
};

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
  const [isDemoPlan, setIsDemoPlan] = useState(false);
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

      // Subtle Blueprint Grid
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

      const domain = plan?.visualDomain || (subject.toLowerCase() as AnimationPlan['visualDomain']);
      const cx = w * 0.5;
      const cy = h * 0.46;

      if (domain === 'chemistry') {
        const a1 = { x: cx - 105 + Math.sin(t * 1.1) * 14, y: cy };
        const a2 = { x: cx + 105 - Math.sin(t * 1.1) * 14, y: cy };
        [a1, a2].forEach((atom, i) => {
          ctx.strokeStyle = 'rgba(96, 165, 250, 0.5)';
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.arc(atom.x, atom.y, 76, 0, Math.PI * 2);
          ctx.stroke();
          ctx.beginPath();
          ctx.arc(atom.x, atom.y, 44, 0, Math.PI * 2);
          ctx.stroke();

          ctx.fillStyle = i === 0 ? '#60A5FA' : '#A5B4FC';
          ctx.beginPath();
          ctx.arc(atom.x, atom.y, 16, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = '#0f1b3d';
          ctx.font = 'bold 12px sans-serif';
          ctx.textAlign = 'center';
          ctx.fillText('+', atom.x, atom.y + 4);
        });
        // Orbiting shared valence electrons
        for (let e = 0; e < 4; e++) {
          const ang = t * 2.2 + (e * Math.PI) / 2;
          const ex = cx + Math.cos(ang) * 95;
          const ey = cy + Math.sin(ang * 2) * 34;
          ctx.fillStyle = '#FBBF24';
          ctx.beginPath();
          ctx.arc(ex, ey, 6, 0, Math.PI * 2);
          ctx.fill();
        }
      } else if (domain === 'biology') {
        // Cell membrane + active diffusion particles
        ctx.strokeStyle = '#60A5FA';
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.ellipse(cx, cy, 200, 108, 0, 0, Math.PI * 2);
        ctx.stroke();
        ctx.fillStyle = 'rgba(96, 165, 250, 0.1)';
        ctx.fill();
        ctx.fillStyle = '#A5B4FC';
        ctx.beginPath();
        ctx.arc(cx - 28, cy, 34, 0, Math.PI * 2);
        ctx.fill();
        for (let p = 0; p < 8; p++) {
          const phase = (t * 0.7 + p * 0.8) % (Math.PI * 2);
          const px = cx + Math.cos(phase) * (150 + Math.sin(t + p) * 28);
          const py = cy + Math.sin(phase) * 76;
          ctx.fillStyle = p % 2 === 0 ? '#FBBF24' : '#34D399';
          ctx.beginPath();
          ctx.arc(px, py, 7, 0, Math.PI * 2);
          ctx.fill();
        }
      } else if (domain === 'math') {
        ctx.strokeStyle = 'rgba(255,255,255,0.28)';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(60, cy);
        ctx.lineTo(w - 60, cy);
        ctx.moveTo(cx, 55);
        ctx.lineTo(cx, h - 85);
        ctx.stroke();

        ctx.strokeStyle = '#60A5FA';
        ctx.lineWidth = 3;
        ctx.beginPath();
        for (let px = 65; px <= w - 65; px += 4) {
          const norm = ((px - cx) / (w * 0.36)) * Math.PI * 2;
          const py = cy - Math.sin(norm - t * 1.4) * 74;
          if (px === 65) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.stroke();

        const dotX = cx + Math.sin(t * 0.9) * 160;
        const dotNorm = ((dotX - cx) / (w * 0.36)) * Math.PI * 2;
        const dotY = cy - Math.sin(dotNorm - t * 1.4) * 74;
        ctx.fillStyle = '#FBBF24';
        ctx.beginPath();
        ctx.arc(dotX, dotY, 7, 0, Math.PI * 2);
        ctx.fill();
      } else if (domain === 'astronomy') {
        ctx.fillStyle = '#FBBF24';
        ctx.beginPath();
        ctx.arc(cx, cy, 24, 0, Math.PI * 2);
        ctx.fill();
        [80, 132, 185].forEach((r, idx) => {
          ctx.strokeStyle = 'rgba(165, 180, 252, 0.32)';
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.ellipse(cx, cy, r * 1.25, r * 0.72, 0, 0, Math.PI * 2);
          ctx.stroke();
          const ang = t * (1.5 / (idx + 1));
          const px = cx + Math.cos(ang) * r * 1.25;
          const py = cy + Math.sin(ang) * r * 0.72;
          ctx.fillStyle = idx === 0 ? '#93C5FD' : idx === 1 ? '#60A5FA' : '#A5B4FC';
          ctx.beginPath();
          ctx.arc(px, py, 8 + idx, 0, Math.PI * 2);
          ctx.fill();
        });
      } else if (domain === 'history' || domain === 'geography') {
        const items = currentScene?.elements?.length ? currentScene.elements.slice(0, 4) : ['Context', 'Turning Point', 'Impact', 'Legacy'];
        ctx.strokeStyle = '#60A5FA';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(90, cy);
        ctx.lineTo(w - 90, cy);
        ctx.stroke();
        const activeMilestone = Math.floor(t * 0.45) % items.length;
        items.forEach((label, idx) => {
          const mx = 115 + (idx * (w - 230)) / Math.max(1, items.length - 1);
          const active = idx === activeMilestone;
          ctx.fillStyle = active ? '#FBBF24' : '#60A5FA';
          ctx.beginPath();
          ctx.arc(mx, cy, active ? 13 : 9, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = '#E2E8F0';
          ctx.font = active ? 'bold 12px sans-serif' : '11px sans-serif';
          ctx.textAlign = 'center';
          ctx.fillText(label.slice(0, 22), mx, cy + (idx % 2 === 0 ? -24 : 32));
        });
      } else {
        // Physics / Engineering / Technology / General schematic
        const pivotX = cx;
        const pivotY = 58;
        const rope = 148;
        const theta = 0.55 * Math.cos(t * 2.1);
        const bobX = pivotX + Math.sin(theta) * rope;
        const bobY = pivotY + Math.cos(theta) * rope;

        ctx.strokeStyle = 'rgba(255,255,255,0.22)';
        ctx.setLineDash([5, 5]);
        ctx.beginPath();
        ctx.moveTo(pivotX, pivotY);
        ctx.lineTo(pivotX, pivotY + rope + 20);
        ctx.stroke();
        ctx.setLineDash([]);

        ctx.strokeStyle = '#A5B4FC';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(pivotX, pivotY);
        ctx.lineTo(bobX, bobY);
        ctx.stroke();

        // Force arrow
        ctx.strokeStyle = '#FBBF24';
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.moveTo(bobX, bobY);
        ctx.lineTo(bobX - Math.sin(theta) * 58, bobY + 12);
        ctx.stroke();

        ctx.fillStyle = '#60A5FA';
        ctx.beginPath();
        ctx.arc(bobX, bobY, 18, 0, Math.PI * 2);
        ctx.fill();
      }

      // Scene element pills inside canvas
      const elements = currentScene?.elements || [subject, 'Visual Model', 'Interactive Step'];
      ctx.textAlign = 'left';
      ctx.font = '600 11px sans-serif';
      elements.slice(0, 4).forEach((el, idx) => {
        const bx = 24 + idx * 176;
        const by = 22;
        ctx.fillStyle = 'rgba(255,255,255,0.09)';
        ctx.fillRect(bx, by, 164, 24);
        ctx.fillStyle = '#DCE7FF';
        ctx.fillText(el.slice(0, 22), bx + 9, by + 16);
      });

      // Math expression / timeline tag
      if (currentScene?.mathExpression || currentScene?.timelineYear) {
        const badge = currentScene.mathExpression || currentScene.timelineYear || '';
        ctx.fillStyle = 'rgba(251, 191, 36, 0.18)';
        ctx.fillRect(w - 220, h - 108, 196, 26);
        ctx.fillStyle = '#FBBF24';
        ctx.font = 'bold 12px monospace';
        ctx.fillText(badge.slice(0, 24), w - 210, h - 90);
      }

      // Subtitle bar at bottom
      ctx.fillStyle = 'rgba(9, 17, 42, 0.88)';
      ctx.fillRect(0, h - 68, w, 68);
      ctx.fillStyle = '#FFFFFF';
      ctx.font = '600 13px sans-serif';
      const subtitleText =
        currentScene?.subtitle ||
        currentScene?.visualCaption ||
        'Generate a topic animation plan or load a built-in schematic demo.';
      ctx.fillText(subtitleText.slice(0, 92), 24, h - 40);
      ctx.fillStyle = '#93C5FD';
      ctx.font = '11px sans-serif';
      ctx.fillText(
        currentScene ? `Scene ${sceneIdx + 1}/${plan?.scenes.length}: ${currentScene.title}` : `${subject} Canvas Engine Ready`,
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
  }, [playing, plan, sceneIdx, currentScene, subject]);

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
      setIsDemoPlan(false);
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

  const loadDemo = () => {
    const demo = DEMO_PLANS[subject] || DEMO_PLANS.Physics;
    setPlan({ ...demo, subject });
    setIsDemoPlan(true);
    setSceneIdx(0);
    timeRef.current = 0;
    setPlaying(true);
    setError('');
    setNotice('Loaded built-in schematic demo animation (no AI key required).');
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
            <button type="button" className="secondary-btn" onClick={loadDemo}>
              Load Schematic Demo
            </button>
          </div>
        </div>

        {error && <p className="inline-error"><AlertCircle size={14} /> {error}</p>}
        {notice && <p className="inline-notice">{notice}</p>}

        <div className="animation-stage-wrap">
          <canvas ref={canvasRef} width={760} height={380} className="animation-canvas" />
          <div className="animation-controls">
            <div className="studio-btn-group">
              <button type="button" className="secondary-btn" onClick={() => setPlaying(p => !p)}>
                {playing ? <><Pause size={14} /> Pause</> : <><Play size={14} /> Play</>}
              </button>
              <button
                type="button"
                className="secondary-btn"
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
              <button type="button" className="secondary-btn" onClick={() => setSpeakNarration(s => !s)}>
                {speakNarration ? <><Volume2 size={14} /> Narration On</> : <><VolumeX size={14} /> Narration Off</>}
              </button>
            </div>
            <button type="button" className="secondary-btn" onClick={() => void recordWebM()} disabled={recordingBusy}>
              {recordingBusy ? <><LoaderCircle size={14} className="spin" /> Recording 4s…</> : <><ArrowDownToLine size={14} /> Export WebM Clip</>}
            </button>
          </div>
        </div>

        {plan && (
          <div className="studio-meta-box">
            <div className="studio-meta-head">
              <b>{plan.title}</b>
              <span className="pill-tag">{isDemoPlan ? 'Schematic Demo' : `Domain: ${plan.visualDomain}`}</span>
            </div>
            <p className="muted-copy">{plan.summary}</p>
            <p className="honesty-note">Honest Scope Note: {plan.limitationsNote}</p>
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
