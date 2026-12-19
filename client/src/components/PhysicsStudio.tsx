import { useEffect, useRef, useState } from 'react';
import { Pause, Play, RotateCcw } from 'lucide-react';
import { api } from '../api';
import type { SimulationSpec } from '../types';
import { centralGravityAcceleration, pendulumAngularAcceleration, projectileAcceleration } from '../../../server/simulationMath.js';

type SimId = 'pendulum' | 'projectile' | 'wave' | 'orbit';

interface PhysicsStudioProps {
  topic?: string;
  subject?: string;
  grade?: string;
  sourceText?: string;
}

export function PhysicsStudio({ topic: initialTopic = '', subject = 'Physics', grade = '9', sourceText = '' }: PhysicsStudioProps) {
  const [simId, setSimId] = useState<SimId>('pendulum');
  const [running, setRunning] = useState(true);
  const [topic, setTopic] = useState(initialTopic);
  const [aiSpec, setAiSpec] = useState<SimulationSpec | null>(null);
  const [aiProvider, setAiProvider] = useState('');
  const [aiBusy, setAiBusy] = useState(false);
  const [aiError, setAiError] = useState('');

  // Adjustable parameters
  const [lengthM, setLengthM] = useState(1.6);
  const [gravity, setGravity] = useState(9.81);
  const [initAngleDeg, setInitAngleDeg] = useState(32);

  const [speedV0, setSpeedV0] = useState(26);
  const [launchAngleDeg, setLaunchAngleDeg] = useState(48);
  const [airDrag, setAirDrag] = useState(false);

  const [freq1, setFreq1] = useState(2.0);
  const [freq2, setFreq2] = useState(2.5);
  const [amp, setAmp] = useState(1.0);

  const [orbitVel, setOrbitVel] = useState(1.05);

  const [telemetry, setTelemetry] = useState<Record<string, string>>({});

  useEffect(() => {
    if (initialTopic.trim()) setTopic(initialTopic);
  }, [initialTopic]);

  const generateSimulation = async () => {
    if (topic.trim().length < 2) {
      setAiError('Enter a topic to select an appropriate simulation.');
      return;
    }
    setAiBusy(true);
    setAiError('');
    setAiSpec(null);
    setAiProvider('');
    try {
      const result = await api<{ spec: SimulationSpec; provider: string }>('/api/simulations/spec', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ topic: topic.trim(), subject, grade, sourceText: sourceText.slice(0, 16000) }),
      });
      setAiSpec(result.spec);
      setAiProvider(result.provider);
      if (result.spec.status === 'supported') {
        const { model } = result.spec;
        setSimId(model.id);
        if (model.id === 'pendulum') {
          setLengthM(model.parameters.lengthM);
          setGravity(model.parameters.gravity);
          setInitAngleDeg(model.parameters.initialAngleDeg);
        } else if (model.id === 'projectile') {
          setSpeedV0(model.parameters.speedMps);
          setLaunchAngleDeg(model.parameters.launchAngleDeg);
          setGravity(model.parameters.gravity);
          setAirDrag(model.parameters.airDrag);
        } else if (model.id === 'wave') {
          setFreq1(model.parameters.frequency1Hz);
          setFreq2(model.parameters.frequency2Hz);
          setAmp(model.parameters.amplitude);
        } else {
          setOrbitVel(model.parameters.initialTangentialSpeed);
        }
        setRunning(true);
      }
    } catch (reason) {
      setAiError(reason instanceof Error ? reason.message : 'The simulation could not be generated.');
    } finally {
      setAiBusy(false);
    }
  };

  const simCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const graphCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const stateRef = useRef({
    t: 0,
    theta: (32 * Math.PI) / 180,
    omega: 0,
    px: 0,
    py: 0,
    flightDone: false,
    vx: 0,
    vy: 0,
    trail: [] as Array<{ x: number; y: number }>,
    ox: 1.5,
    oy: 0,
    ovx: 0,
    ovy: 1.05,
    otrail: [] as Array<{ x: number; y: number }>,
    history: [] as Array<{ t: number; v1: number; v2: number }>,
  });

  const resetSim = () => {
    const theta0 = (initAngleDeg * Math.PI) / 180;
    const rad = (launchAngleDeg * Math.PI) / 180;
    stateRef.current = {
      t: 0,
      theta: theta0,
      omega: 0,
      px: 0,
      py: 0,
      flightDone: false,
      vx: speedV0 * Math.cos(rad),
      vy: speedV0 * Math.sin(rad),
      trail: [{ x: 0, y: 0 }],
      ox: 1.5,
      oy: 0,
      ovx: 0,
      ovy: orbitVel,
      otrail: [],
      history: [],
    };
  };

  useEffect(() => {
    resetSim();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [simId, initAngleDeg, speedV0, launchAngleDeg, orbitVel, gravity, lengthM, airDrag, freq1, freq2, amp]);

  useEffect(() => {
    let raf = 0;
    let last = performance.now();

    const step = (now: number) => {
      const dt = Math.min(0.032, (now - last) / 1000);
      last = now;
      const st = stateRef.current;

      if (running) {
        if (simId === 'pendulum') {
          // RK4 step for nonlinear pendulum: d²θ/dt² = -(g/L) sin(θ)
          const f = (th: number) => pendulumAngularAcceleration(th, gravity, lengthM);
          const k1t = st.omega;
          const k1w = f(st.theta);
          const k2t = st.omega + 0.5 * dt * k1w;
          const k2w = f(st.theta + 0.5 * dt * k1t);
          const k3t = st.omega + 0.5 * dt * k2w;
          const k3w = f(st.theta + 0.5 * dt * k2t);
          const k4t = st.omega + dt * k3w;
          const k4w = f(st.theta + dt * k3t);
          st.theta += (dt / 6) * (k1t + 2 * k2t + 2 * k3t + k4t);
          st.omega += (dt / 6) * (k1w + 2 * k2w + 2 * k3w + k4w);
          st.t += dt;
          const ke = 0.5 * (lengthM * st.omega) ** 2;
          const pe = gravity * lengthM * (1 - Math.cos(st.theta));
          st.history.push({ t: st.t, v1: ke, v2: pe });
          if (st.history.length > 180) st.history.shift();
          setTelemetry({
            'Time': `${st.t.toFixed(2)} s`,
            'Angle θ': `${((st.theta * 180) / Math.PI).toFixed(1)}°`,
            'Angular Vel ω': `${st.omega.toFixed(2)} rad/s`,
            'Small-Angle Period': `${(2 * Math.PI * Math.sqrt(lengthM / gravity)).toFixed(2)} s`,
          });
        } else if (simId === 'projectile') {
          if (!st.flightDone) {
            const acceleration = projectileAcceleration(st.vx, st.vy, gravity, airDrag ? 0.018 : 0);
            const ax = acceleration.x;
            const ay = acceleration.y;
            st.vx += ax * dt;
            st.vy += ay * dt;
            st.px += st.vx * dt;
            st.py += st.vy * dt;
            if (st.py < 0) {
              st.py = 0;
              st.flightDone = true;
            }
            st.t += dt;
            st.trail.push({ x: st.px, y: st.py });
            st.history.push({ t: st.t, v1: st.py, v2: Math.hypot(st.vx, st.vy) });
            if (st.history.length > 180) st.history.shift();
          }
          setTelemetry({
            'Flight Time': `${st.t.toFixed(2)} s`,
            'Range (x)': `${st.px.toFixed(2)} m`,
            'Altitude (y)': `${st.py.toFixed(2)} m`,
            'Speed': `${Math.hypot(st.vx, st.vy).toFixed(2)} m/s`,
          });
        } else if (simId === 'wave') {
          st.t += dt;
          const wave1 = amp * Math.sin(2 * Math.PI * freq1 * st.t);
          const wave2 = amp * Math.sin(2 * Math.PI * freq2 * st.t);
          st.history.push({ t: st.t, v1: wave1, v2: wave1 + wave2 });
          if (st.history.length > 180) st.history.shift();
          setTelemetry({
            'Wave 1 Freq': `${freq1.toFixed(1)} Hz`,
            'Wave 2 Freq': `${freq2.toFixed(1)} Hz`,
            'Beat Freq |f1-f2|': `${Math.abs(freq1 - freq2).toFixed(2)} Hz`,
            'Amplitude': `${amp.toFixed(1)} units`,
          });
        } else if (simId === 'orbit') {
          // Velocity Verlet for central 1/r^2 gravity (GM = 2.0)
          const GM = 2.0;
          const r = Math.max(0.35, Math.hypot(st.ox, st.oy));
          const initialAcceleration = centralGravityAcceleration(st.ox, st.oy, GM, 0.35);
          const ax = initialAcceleration.x;
          const ay = initialAcceleration.y;
          const nx = st.ox + st.ovx * dt + 0.5 * ax * dt * dt;
          const ny = st.oy + st.ovy * dt + 0.5 * ay * dt * dt;
          const nr = Math.max(0.35, Math.hypot(nx, ny));
          const nextAcceleration = centralGravityAcceleration(nx, ny, GM, 0.35);
          const nax = nextAcceleration.x;
          const nay = nextAcceleration.y;
          st.ovx += 0.5 * (ax + nax) * dt;
          st.ovy += 0.5 * (ay + nay) * dt;
          st.ox = nx;
          st.oy = ny;
          st.t += dt;
          st.otrail.push({ x: nx, y: ny });
          if (st.otrail.length > 260) st.otrail.shift();
          const speed = Math.hypot(st.ovx, st.ovy);
          st.history.push({ t: st.t, v1: speed, v2: nr });
          if (st.history.length > 180) st.history.shift();
          setTelemetry({
            'Orbital Radius r': `${nr.toFixed(2)} normalized distance units`,
            'Orbital Speed v': `${speed.toFixed(2)} normalized distance units/s`,
            'Specific Energy': `${(0.5 * speed * speed - GM / nr).toFixed(2)} normalized units²/s²`,
            'Elapsed': `${st.t.toFixed(1)} s`,
          });
        }
      }

      // Draw simulation canvas
      const simC = simCanvasRef.current;
      if (simC) {
        const ctx = simC.getContext('2d');
        if (ctx) {
          const w = simC.width;
          const h = simC.height;
          ctx.clearRect(0, 0, w, h);
          ctx.fillStyle = '#0f1b3d';
          ctx.fillRect(0, 0, w, h);

          // Subtle grid
          ctx.strokeStyle = 'rgba(148, 163, 184, 0.14)';
          ctx.lineWidth = 1;
          for (let gx = 40; gx < w; gx += 40) {
            ctx.beginPath(); ctx.moveTo(gx, 0); ctx.lineTo(gx, h); ctx.stroke();
          }
          for (let gy = 40; gy < h; gy += 40) {
            ctx.beginPath(); ctx.moveTo(0, gy); ctx.lineTo(w, gy); ctx.stroke();
          }

          if (simId === 'pendulum') {
            const pivotX = w / 2;
            const pivotY = 48;
            const pxLen = Math.min(210, 75 + lengthM * 48);
            const bobX = pivotX + pxLen * Math.sin(st.theta);
            const bobY = pivotY + pxLen * Math.cos(st.theta);

            ctx.strokeStyle = '#93c5fd';
            ctx.lineWidth = 3;
            ctx.beginPath(); ctx.moveTo(pivotX, pivotY); ctx.lineTo(bobX, bobY); ctx.stroke();

            ctx.fillStyle = '#a5b4fc';
            ctx.beginPath(); ctx.arc(pivotX, pivotY, 6, 0, Math.PI * 2); ctx.fill();

            ctx.fillStyle = '#fbbf24';
            ctx.beginPath(); ctx.arc(bobX, bobY, 18, 0, Math.PI * 2); ctx.fill();
          } else if (simId === 'projectile') {
            const groundY = h - 36;
            const scale = 4.8;
            ctx.strokeStyle = '#334155';
            ctx.lineWidth = 2;
            ctx.beginPath(); ctx.moveTo(20, groundY); ctx.lineTo(w - 20, groundY); ctx.stroke();

            ctx.strokeStyle = '#60a5fa';
            ctx.lineWidth = 2.5;
            ctx.beginPath();
            st.trail.forEach((pt, idx) => {
              const cx = 42 + pt.x * scale;
              const cy = groundY - pt.y * scale;
              if (idx === 0) ctx.moveTo(cx, cy);
              else ctx.lineTo(cx, cy);
            });
            ctx.stroke();

            const bx = 42 + st.px * scale;
            const by = groundY - st.py * scale;
            ctx.fillStyle = '#fbbf24';
            ctx.beginPath(); ctx.arc(bx, by, 8, 0, Math.PI * 2); ctx.fill();
          } else if (simId === 'wave') {
            const midY = h / 2;
            ctx.strokeStyle = 'rgba(96, 165, 250, 0.45)';
            ctx.lineWidth = 1.5;
            ctx.beginPath();
            for (let x = 0; x < w; x += 2) {
              const y = midY - amp * 32 * Math.sin(2 * Math.PI * freq1 * (x / 100 - st.t));
              if (x === 0) ctx.moveTo(x, y);
              else ctx.lineTo(x, y);
            }
            ctx.stroke();

            ctx.strokeStyle = 'rgba(165, 180, 252, 0.45)';
            ctx.beginPath();
            for (let x = 0; x < w; x += 2) {
              const y = midY - amp * 32 * Math.sin(2 * Math.PI * freq2 * (x / 100 - st.t));
              if (x === 0) ctx.moveTo(x, y);
              else ctx.lineTo(x, y);
            }
            ctx.stroke();

            ctx.strokeStyle = '#fbbf24';
            ctx.lineWidth = 2.8;
            ctx.beginPath();
            for (let x = 0; x < w; x += 2) {
              const y = midY - amp * 32 * (
                Math.sin(2 * Math.PI * freq1 * (x / 100 - st.t))
                + Math.sin(2 * Math.PI * freq2 * (x / 100 - st.t))
              );
              if (x === 0) ctx.moveTo(x, y);
              else ctx.lineTo(x, y);
            }
            ctx.stroke();
          } else if (simId === 'orbit') {
            const cx = w / 2;
            const cy = h / 2;
            const scale = 68;
            ctx.strokeStyle = '#60a5fa';
            ctx.lineWidth = 1.8;
            ctx.beginPath();
            st.otrail.forEach((pt, idx) => {
              const x = cx + pt.x * scale;
              const y = cy + pt.y * scale;
              if (idx === 0) ctx.moveTo(x, y);
              else ctx.lineTo(x, y);
            });
            ctx.stroke();

            ctx.fillStyle = '#fbbf24';
            ctx.beginPath(); ctx.arc(cx, cy, 16, 0, Math.PI * 2); ctx.fill();

            ctx.fillStyle = '#93c5fd';
            ctx.beginPath(); ctx.arc(cx + st.ox * scale, cy + st.oy * scale, 8, 0, Math.PI * 2); ctx.fill();
          }
        }
      }

      // Draw live measurement graph
      const gC = graphCanvasRef.current;
      if (gC) {
        const gctx = gC.getContext('2d');
        if (gctx) {
          const gw = gC.width;
          const gh = gC.height;
          gctx.clearRect(0, 0, gw, gh);
          gctx.fillStyle = '#ffffff';
          gctx.fillRect(0, 0, gw, gh);
          gctx.strokeStyle = '#e2e8f0';
          gctx.strokeRect(0, 0, gw, gh);

          const hist = st.history;
          if (hist.length > 1) {
            const maxVal = Math.max(1, ...hist.flatMap(p => [Math.abs(p.v1), Math.abs(p.v2)]));
            const plotLine = (key: 'v1' | 'v2', color: string) => {
              gctx.strokeStyle = color;
              gctx.lineWidth = 2;
              gctx.beginPath();
              hist.forEach((pt, i) => {
                const x = (i / Math.max(hist.length - 1, 1)) * (gw - 24) + 12;
                const y = gh / 2 - (pt[key] / maxVal) * ((gh - 34) / 2);
                if (i === 0) gctx.moveTo(x, y);
                else gctx.lineTo(x, y);
              });
              gctx.stroke();
            };
            plotLine('v1', '#2563eb');
            plotLine('v2', '#f59e0b');
          }
        }
      }

      raf = requestAnimationFrame(step);
    };

    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [simId, running, lengthM, gravity, airDrag, freq1, freq2, amp]);

  const descriptions: Record<SimId, { title: string; equation: string; note: string }> = {
    pendulum: {
      title: 'Nonlinear Simple Pendulum (RK4 Integration)',
      equation: 'd²θ/dt² = -(g / L) sin(θ)',
      note: 'Idealized model: assumes a massless rigid rod, a 1 kg point bob for the energy graph, and zero pivot friction or air resistance.',
    },
    projectile: {
      title: '2D Projectile Kinematics & Drag',
      equation: 'a_x = -k·|v|·v_x,  a_y = -g - k·|v|·v_y',
      note: 'Idealized uniform gravity over flat ground; the enabled quadratic drag coefficient is illustrative, not calibrated to a specific object or atmosphere.',
    },
    wave: {
      title: 'Wave Superposition & Beats',
      equation: 'y(x,t) = A sin(k₁x - ωt) + A sin(k₂x - ωt)',
      note: 'Demonstrates linear wave interference at an assumed propagation speed of 1 m/s; the golden curve is the resultant of the two component waves.',
    },
    orbit: {
      title: 'Keplerian Central-Force Orbit (Velocity Verlet)',
      equation: 'a = -GM r / |r|³',
      note: 'Two-body point-mass gravitational model with normalized units; energy drift stays bounded via symplectic Verlet integration.',
    },
  };

  return (
    <div style={{ display: 'grid', gap: '14px' }}>
      <section className="panel studio-card">
        <div className="panel-heading compact-inline">
          <div className="step-number">∑</div>
          <div>
            <h2>AI Simulation Lab</h2>
            <p>AI selects only a validated deterministic model; the existing solver performs every calculation.</p>
          </div>
        </div>
        <div className="studio-form-row">
          <div className="studio-grow">
            <label className="field-label" htmlFor="simulation-topic">TOPIC</label>
            <input id="simulation-topic" className="studio-input" value={topic} onChange={event => setTopic(event.target.value)} maxLength={180} placeholder="e.g. how pendulum length changes its period" />
          </div>
          <button type="button" className="primary-btn" onClick={() => void generateSimulation()} disabled={aiBusy || topic.trim().length < 2}>
            {aiBusy ? 'Selecting a model…' : 'Find a simulation'}
          </button>
        </div>
        {aiBusy && <p className="muted-copy" role="status">Checking the concept against the supported, validated solvers…</p>}
        {aiError && <p className="inline-error" role="alert">{aiError}<button type="button" className="secondary-btn" onClick={() => void generateSimulation()} disabled={aiBusy}>Retry</button></p>}
        {aiSpec?.status === 'unsupported' && (
          <div role="status">
            <h3>{aiSpec.title}: explanation instead of a misleading simulation</h3>
            <p>{aiSpec.explanation}</p>
            <p>{aiSpec.suggestedAlternative}</p>
            <p className="honesty-note">{aiSpec.limitationsNote}</p>
            <p className="muted-copy">The four existing physics models remain available below, but none was selected as a simulation for this topic.</p>
          </div>
        )}
        {aiSpec?.status === 'supported' && (
          <div role="status">
            <h3>{aiSpec.title}</h3>
            <p>{aiSpec.explanation}</p>
            <p className="honesty-note">{aiSpec.limitationsNote} AI-selected model; calculations remain deterministic. AI-generated, check against your textbook.</p>
            <small className="muted-copy">Selected via {aiProvider}. You can change parameters or choose another supported model below.</small>
          </div>
        )}
      </section>
      <div className="panel" style={{ padding: '16px 18px', display: 'flex', flexWrap: 'wrap', gap: '10px', justifyContent: 'space-between', alignItems: 'center' }}>
        <div>
          <span className="field-label">DETERMINISTIC SIMULATION ENGINE</span>
          <h2 style={{ margin: '4px 0 0', fontSize: '18px', color: '#172554' }}>{aiSpec?.status === 'supported' && aiSpec.model.id === simId ? aiSpec.title : descriptions[simId].title}</h2>
        </div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
          {([
            ['pendulum', 'Pendulum'],
            ['projectile', 'Projectile Motion'],
            ['wave', 'Wave Superposition'],
            ['orbit', 'Orbital Gravity'],
          ] as Array<[SimId, string]>).map(([id, label]) => (
            <button key={id} type="button" className={simId === id ? 'primary-btn' : 'secondary-btn'} onClick={() => setSimId(id)}>
              {label}
            </button>
          ))}
        </div>
      </div>

      <div className="create-grid">
        <section className="panel" style={{ padding: '16px' }}>
          <canvas ref={simCanvasRef} width={640} height={360} style={{ width: '100%', height: 'auto', borderRadius: '10px', display: 'block' }} />
          <div style={{ display: 'flex', gap: '8px', marginTop: '12px', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between' }}>
            <div style={{ display: 'flex', gap: '8px' }}>
              <button type="button" className="primary-btn" onClick={() => setRunning(r => !r)}>
                {running ? <><Pause size={14} /> Pause</> : <><Play size={14} /> Play</>}
              </button>
              <button type="button" className="secondary-btn" onClick={resetSim}>
                <RotateCcw size={14} /> Reset
              </button>
            </div>
            <code style={{ fontSize: '11px', padding: '5px 8px', background: '#f1f5f9', borderRadius: '6px', color: '#172554' }}>
              {descriptions[simId].equation}
            </code>
          </div>
          <p style={{ margin: '10px 0 0', fontSize: '11px', color: '#64748b' }}>
            <b>Model Boundary:</b> {descriptions[simId].note}
          </p>
        </section>

        <aside style={{ display: 'grid', gap: '12px' }}>
          <section className="panel" style={{ padding: '16px' }}>
            <span className="field-label">ADJUSTABLE PARAMETERS</span>
            <div style={{ display: 'grid', gap: '10px', marginTop: '10px', fontSize: '12px' }}>
              {simId === 'pendulum' && (
                <>
                  <label>Length L: <b>{lengthM.toFixed(1)} m</b><input style={{ width: '100%' }} type="range" min={0.5} max={3.0} step={0.1} value={lengthM} onChange={e => setLengthM(Number(e.target.value))} /></label>
                  <label>Gravity g: <b>{gravity.toFixed(2)} m/s²</b><input style={{ width: '100%' }} type="range" min={1.6} max={24.8} step={0.2} value={gravity} onChange={e => setGravity(Number(e.target.value))} /></label>
                  <label>Initial Angle θ₀: <b>{initAngleDeg}°</b><input style={{ width: '100%' }} type="range" min={5} max={75} step={1} value={initAngleDeg} onChange={e => setInitAngleDeg(Number(e.target.value))} /></label>
                </>
              )}
              {simId === 'projectile' && (
                <>
                  <label>Launch Speed v₀: <b>{speedV0} m/s</b><input style={{ width: '100%' }} type="range" min={10} max={45} step={1} value={speedV0} onChange={e => setSpeedV0(Number(e.target.value))} /></label>
                  <label>Launch Angle θ: <b>{launchAngleDeg}°</b><input style={{ width: '100%' }} type="range" min={10} max={80} step={1} value={launchAngleDeg} onChange={e => setLaunchAngleDeg(Number(e.target.value))} /></label>
                  <label>Gravity g: <b>{gravity.toFixed(2)} m/s²</b><input style={{ width: '100%' }} type="range" min={1.6} max={20} step={0.2} value={gravity} onChange={e => setGravity(Number(e.target.value))} /></label>
                  <label style={{ display: 'flex', alignItems: 'center', gap: '8px' }}><input type="checkbox" checked={airDrag} onChange={e => setAirDrag(e.target.checked)} /> Enable Quadratic Air Drag</label>
                </>
              )}
              {simId === 'wave' && (
                <>
                  <label>Wave 1 Frequency: <b>{freq1.toFixed(1)} Hz</b><input style={{ width: '100%' }} type="range" min={0.5} max={5} step={0.1} value={freq1} onChange={e => setFreq1(Number(e.target.value))} /></label>
                  <label>Wave 2 Frequency: <b>{freq2.toFixed(1)} Hz</b><input style={{ width: '100%' }} type="range" min={0.5} max={5} step={0.1} value={freq2} onChange={e => setFreq2(Number(e.target.value))} /></label>
                  <label>Amplitude: <b>{amp.toFixed(1)}</b><input style={{ width: '100%' }} type="range" min={0.4} max={1.8} step={0.1} value={amp} onChange={e => setAmp(Number(e.target.value))} /></label>
                </>
              )}
              {simId === 'orbit' && (
                <label>Initial Tangential Speed: <b>{orbitVel.toFixed(2)}</b><input style={{ width: '100%' }} type="range" min={0.65} max={1.45} step={0.02} value={orbitVel} onChange={e => setOrbitVel(Number(e.target.value))} /></label>
              )}
            </div>
          </section>

          <section className="panel" style={{ padding: '16px' }}>
            <span className="field-label">LIVE MEASUREMENTS & REAL-TIME GRAPH</span>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px', margin: '10px 0' }}>
              {Object.entries(telemetry).map(([k, v]) => (
                <div key={k} style={{ padding: '8px 10px', borderRadius: '8px', background: '#f8fafc', border: '1px solid #e2e8f0' }}>
                  <small style={{ display: 'block', color: '#64748b', fontSize: '9px' }}>{k}</small>
                  <b style={{ fontSize: '13px', color: '#172554' }}>{v}</b>
                </div>
              ))}
            </div>
            <canvas ref={graphCanvasRef} width={360} height={130} style={{ width: '100%', height: 'auto', borderRadius: '8px', display: 'block' }} />
            <small style={{ display: 'block', marginTop: '6px', color: '#64748b', fontSize: '10px' }}>
              Blue & Gold traces track primary dynamic quantities (e.g., KE vs PE, altitude vs speed) over time.
            </small>
          </section>
        </aside>
      </div>
    </div>
  );
}
