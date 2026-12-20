import { useEffect, useRef, useState } from 'react';
import { AlertCircle, LoaderCircle, Pause, Play, RotateCcw, Sparkles } from 'lucide-react';
import { api } from '../api';
import type { SimulationSpec } from '../types';

interface Props {
  spec: SimulationSpec | null;
  onSpecChange: (spec: SimulationSpec) => void;
  topic: string;
  subject: string;
  grade: string;
  context: string;
}

interface SimulationResponse {
  result:
    | { status: 'ready'; simulation: SimulationSpec }
    | { status: 'clarification'; question: string };
  provider: string;
}

function drawBackground(ctx: CanvasRenderingContext2D, width: number, height: number) {
  ctx.fillStyle = '#0f1b3d';
  ctx.fillRect(0, 0, width, height);
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.14)';
  ctx.lineWidth = 1;
  for (let x = 40; x < width; x += 40) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, height);
    ctx.stroke();
  }
  for (let y = 40; y < height; y += 40) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(width, y);
    ctx.stroke();
  }
}

function drawSimulation(ctx: CanvasRenderingContext2D, spec: SimulationSpec, time: number) {
  const width = ctx.canvas.width;
  const height = ctx.canvas.height;
  drawBackground(ctx, width, height);
  ctx.lineWidth = 3;
  ctx.strokeStyle = '#93c5fd';
  ctx.fillStyle = '#fbbf24';

  if (spec.model === 'pendulum') {
    const { initialAngleDeg, lengthM, gravityMps2 } = spec.parameters;
    const omega = Math.sqrt(gravityMps2 / lengthM);
    const angle = initialAngleDeg * Math.PI / 180 * Math.cos(omega * time);
    const lengthPx = Math.min(230, 110 + lengthM * 35);
    const pivotX = width / 2;
    const pivotY = 48;
    const bobX = pivotX + lengthPx * Math.sin(angle);
    const bobY = pivotY + lengthPx * Math.cos(angle);
    ctx.beginPath();
    ctx.moveTo(pivotX, pivotY);
    ctx.lineTo(bobX, bobY);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(pivotX, pivotY, 6, 0, Math.PI * 2);
    ctx.fillStyle = '#a5b4fc';
    ctx.fill();
    ctx.beginPath();
    ctx.arc(bobX, bobY, 18, 0, Math.PI * 2);
    ctx.fillStyle = '#fbbf24';
    ctx.fill();
    return;
  }

  if (spec.model === 'projectile') {
    const { initialSpeedMps, launchAngleDeg, gravityMps2 } = spec.parameters;
    const angle = launchAngleDeg * Math.PI / 180;
    const flightTime = 2 * initialSpeedMps * Math.sin(angle) / gravityMps2;
    const range = initialSpeedMps ** 2 * Math.sin(2 * angle) / gravityMps2;
    const maxHeight = initialSpeedMps ** 2 * Math.sin(angle) ** 2 / (2 * gravityMps2);
    const scale = Math.min((width - 100) / Math.max(range, 1), (height - 110) / Math.max(maxHeight, 1), 8);
    const groundY = height - 42;
    ctx.strokeStyle = '#64748b';
    ctx.beginPath();
    ctx.moveTo(32, groundY);
    ctx.lineTo(width - 32, groundY);
    ctx.stroke();
    ctx.strokeStyle = '#60a5fa';
    ctx.beginPath();
    for (let index = 0; index <= 80; index += 1) {
      const t = flightTime * index / 80;
      const x = 48 + initialSpeedMps * Math.cos(angle) * t;
      const y = initialSpeedMps * Math.sin(angle) * t - 0.5 * gravityMps2 * t * t;
      const px = 48 + initialSpeedMps * Math.cos(angle) * t * scale;
      if (index === 0) ctx.moveTo(px, groundY - y * scale);
      else ctx.lineTo(px, groundY - y * scale);
    }
    ctx.stroke();
    const t = Math.min(time % (flightTime + 0.6), flightTime);
    const x = 48 + initialSpeedMps * Math.cos(angle) * t * scale;
    const y = initialSpeedMps * Math.sin(angle) * t - 0.5 * gravityMps2 * t * t;
    ctx.fillStyle = '#fbbf24';
    ctx.beginPath();
    ctx.arc(x * scale, groundY - Math.max(0, y) * scale, 9, 0, Math.PI * 2);
    ctx.fill();
    return;
  }

  if (spec.model === 'wave') {
    const { amplitudeM, frequencyHz, wavelengthM } = spec.parameters;
    const midY = height / 2;
    const verticalScale = Math.min(95, 95 / amplitudeM);
    ctx.strokeStyle = '#60a5fa';
    ctx.beginPath();
    for (let x = 0; x <= width; x += 2) {
      const distance = x / width * wavelengthM * 2;
      const displacement = amplitudeM * Math.sin(2 * Math.PI * (distance / wavelengthM - frequencyHz * time));
      const y = midY - displacement * verticalScale;
      if (x === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
    return;
  }

  if (spec.model === 'force') {
    const { massKg, forceN, initialVelocityMps } = spec.parameters;
    const acceleration = forceN / massKg;
    const position = initialVelocityMps * time + 0.5 * acceleration * time * time;
    const x = Math.max(70, Math.min(width - 70, width / 2 + position * 9));
    const y = height / 2;
    ctx.fillStyle = '#fbbf24';
    ctx.fillRect(x - 24, y - 20, 48, 40);
    ctx.fillStyle = '#fff';
    ctx.font = '14px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(`${massKg} kg`, x, y + 5);
    ctx.strokeStyle = forceN >= 0 ? '#60a5fa' : '#f87171';
    ctx.beginPath();
    ctx.moveTo(x, y - 42);
    ctx.lineTo(x + Math.sign(forceN || 1) * 90, y - 42);
    ctx.stroke();
    ctx.fillStyle = '#fff';
    ctx.fillText(`F = ${forceN} N`, x + Math.sign(forceN || 1) * 55, y - 52);
    return;
  }

  const currentA = width / 2 - 200;
  const currentB = width / 2 + 200;
  const centerY = height / 2;
  ctx.strokeStyle = '#93c5fd';
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.moveTo(currentA, centerY);
  ctx.lineTo(width / 2 - 40, centerY);
  ctx.moveTo(width / 2 + 40, centerY);
  ctx.lineTo(currentB, centerY);
  ctx.stroke();
  ctx.strokeStyle = '#fbbf24';
  ctx.lineWidth = 3;
  ctx.strokeRect(width / 2 - 40, centerY - 38, 80, 76);
  ctx.fillStyle = '#fff';
  ctx.font = '14px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(`${spec.parameters.resistanceOhm} Ω`, width / 2, centerY + 5);
  ctx.fillStyle = '#60a5fa';
  ctx.beginPath();
  ctx.moveTo(currentA, centerY - 54);
  ctx.lineTo(currentA, centerY + 54);
  ctx.stroke();
  ctx.fillStyle = '#fbbf24';
  ctx.font = 'bold 16px sans-serif';
  ctx.fillText(`${spec.parameters.voltageV} V`, currentA, centerY + 80);
  ctx.fillStyle = '#a5b4fc';
  for (let index = 0; index < 5; index += 1) {
    const x = currentA + ((time * 90 + index * 75) % (currentB - currentA));
    ctx.beginPath();
    ctx.arc(x, centerY + 14, 5, 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawGraph(ctx: CanvasRenderingContext2D, spec: SimulationSpec) {
  const width = ctx.canvas.width;
  const height = ctx.canvas.height;
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, width, height);
  ctx.strokeStyle = '#e2e8f0';
  ctx.beginPath();
  ctx.moveTo(30, height - 20);
  ctx.lineTo(width - 16, height - 20);
  ctx.moveTo(30, 12);
  ctx.lineTo(30, height - 20);
  ctx.stroke();
  const values = Array.from({ length: 100 }, (_, index) => {
    const t = 5 * index / 99;
    if (spec.model === 'pendulum') return Math.cos(Math.sqrt(spec.parameters.gravityMps2 / spec.parameters.lengthM) * t);
    if (spec.model === 'projectile') {
      const { initialSpeedMps, launchAngleDeg, gravityMps2 } = spec.parameters;
      const angle = launchAngleDeg * Math.PI / 180;
      return initialSpeedMps * Math.sin(angle) * t - 0.5 * gravityMps2 * t * t;
    }
    if (spec.model === 'wave') return spec.parameters.amplitudeM * Math.sin(2 * Math.PI * spec.parameters.frequencyHz * t);
    if (spec.model === 'force') {
      const { massKg, forceN, initialVelocityMps } = spec.parameters;
      return initialVelocityMps * t + 0.5 * forceN / massKg * t * t;
    }
    return spec.parameters.voltageV / spec.parameters.resistanceOhm;
  });
  const min = Math.min(...values);
  const max = Math.max(...values);
  const range = Math.max(0.001, max - min);
  ctx.strokeStyle = '#2563eb';
  ctx.lineWidth = 2;
  ctx.beginPath();
  values.forEach((value, index) => {
    const x = 30 + index / (values.length - 1) * (width - 48);
    const y = 12 + (max - value) / range * (height - 32);
    if (index === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  });
  ctx.stroke();
  ctx.fillStyle = '#475569';
  ctx.font = '12px sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText(spec.model === 'circuit' ? 'Current (A) — steady-state Ohm’s law' : 'Model output over time (0–5 s)', 40, 20);
}

function getMeasurements(spec: SimulationSpec, time: number): Array<[string, string]> {
  if (spec.model === 'pendulum') {
    const { initialAngleDeg, lengthM, gravityMps2 } = spec.parameters;
    const period = 2 * Math.PI * Math.sqrt(lengthM / gravityMps2);
    const angle = initialAngleDeg * Math.cos(Math.sqrt(gravityMps2 / lengthM) * time);
    return [['Time', `${time.toFixed(2)} s`], ['Angle', `${angle.toFixed(1)}°`], ['Small-angle period', `${period.toFixed(2)} s`]];
  }
  if (spec.model === 'projectile') {
    const { initialSpeedMps, launchAngleDeg, gravityMps2 } = spec.parameters;
    const angle = launchAngleDeg * Math.PI / 180;
    const flightTime = 2 * initialSpeedMps * Math.sin(angle) / gravityMps2;
    const t = Math.min(time % (flightTime + 0.6), flightTime);
    const height = Math.max(0, initialSpeedMps * Math.sin(angle) * t - 0.5 * gravityMps2 * t * t);
    const range = initialSpeedMps ** 2 * Math.sin(2 * angle) / gravityMps2;
    return [['Flight time', `${flightTime.toFixed(2)} s`], ['Height now', `${height.toFixed(2)} m`], ['Ideal range', `${range.toFixed(2)} m`]];
  }
  if (spec.model === 'wave') {
    const { amplitudeM, frequencyHz, wavelengthM } = spec.parameters;
    return [['Frequency', `${frequencyHz.toFixed(2)} Hz`], ['Wavelength', `${wavelengthM.toFixed(2)} m`], ['Wave speed', `${(frequencyHz * wavelengthM).toFixed(2)} m/s`], ['Amplitude', `${amplitudeM.toFixed(2)} m`]];
  }
  if (spec.model === 'force') {
    const { massKg, forceN, initialVelocityMps } = spec.parameters;
    const acceleration = forceN / massKg;
    return [['Mass', `${massKg.toFixed(2)} kg`], ['Net force', `${forceN.toFixed(2)} N`], ['Acceleration', `${acceleration.toFixed(2)} m/s²`], ['Velocity now', `${(initialVelocityMps + acceleration * time).toFixed(2)} m/s`]];
  }
  const { voltageV, resistanceOhm } = spec.parameters;
  const current = voltageV / resistanceOhm;
  return [['Voltage', `${voltageV.toFixed(2)} V`], ['Resistance', `${resistanceOhm.toFixed(2)} Ω`], ['Current', `${current.toFixed(3)} A`], ['Power', `${(voltageV * current).toFixed(2)} W`]];
}

export function PhysicsStudio({ spec, onSpecChange, topic, subject, grade, context }: Props) {
  const [request, setRequest] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [provider, setProvider] = useState('');
  const [running, setRunning] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const elapsedRef = useRef(0);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const graphRef = useRef<HTMLCanvasElement | null>(null);
  const topicInput = topic || request;

  useEffect(() => {
    if (!spec) return;
    let frame = 0;
    let last = performance.now();
    let lastUpdate = 0;
    const render = (now: number) => {
      const delta = Math.min(0.05, (now - last) / 1000);
      last = now;
      if (running) elapsedRef.current += delta;
      const canvas = canvasRef.current;
      const context2d = canvas?.getContext('2d');
      if (context2d) drawSimulation(context2d, spec, elapsedRef.current);
      const graph = graphRef.current?.getContext('2d');
      if (graph) drawGraph(graph, spec);
      if (now - lastUpdate > 150) {
        setElapsed(elapsedRef.current);
        lastUpdate = now;
      }
      frame = requestAnimationFrame(render);
    };
    frame = requestAnimationFrame(render);
    return () => cancelAnimationFrame(frame);
  }, [spec, running]);

  const generate = async () => {
    const requested = request.trim() || topic.trim();
    if (requested.length < 3) {
      setError('Describe the physics system or motion you want to explore.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const response = await api<SimulationResponse>('/api/simulation/spec', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ request: requested, topic: topic || requested, subject, grade, context }),
      });
      setProvider(response.provider);
      if (response.result.status === 'clarification') {
        setError(response.result.question);
        return;
      }
      onSpecChange(response.result.simulation);
      elapsedRef.current = 0;
      setElapsed(0);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Simulation generation failed.');
    } finally {
      setBusy(false);
    }
  };

  const updateParameter = (key: string, value: number) => {
    if (!spec) return;
    if (spec.model === 'pendulum') {
      const parameters = { ...spec.parameters };
      if (key === 'initialAngleDeg') parameters.initialAngleDeg = value;
      if (key === 'lengthM') parameters.lengthM = value;
      if (key === 'gravityMps2') parameters.gravityMps2 = value;
      onSpecChange({ ...spec, parameters });
    } else if (spec.model === 'projectile') {
      const parameters = { ...spec.parameters };
      if (key === 'initialSpeedMps') parameters.initialSpeedMps = value;
      if (key === 'launchAngleDeg') parameters.launchAngleDeg = value;
      if (key === 'gravityMps2') parameters.gravityMps2 = value;
      onSpecChange({ ...spec, parameters });
    } else if (spec.model === 'wave') {
      const parameters = { ...spec.parameters };
      if (key === 'amplitudeM') parameters.amplitudeM = value;
      if (key === 'frequencyHz') parameters.frequencyHz = value;
      if (key === 'wavelengthM') parameters.wavelengthM = value;
      onSpecChange({ ...spec, parameters });
    } else if (spec.model === 'force') {
      const parameters = { ...spec.parameters };
      if (key === 'massKg') parameters.massKg = value;
      if (key === 'forceN') parameters.forceN = value;
      if (key === 'initialVelocityMps') parameters.initialVelocityMps = value;
      onSpecChange({ ...spec, parameters });
    } else {
      const parameters = { ...spec.parameters };
      if (key === 'voltageV') parameters.voltageV = value;
      if (key === 'resistanceOhm') parameters.resistanceOhm = value;
      onSpecChange({ ...spec, parameters });
    }
  };

  const parameterControls = spec ? Object.entries(spec.parameters).map(([key, value]) => {
    const label = key.replace(/([A-Z])/g, ' $1').replace(/^./, char => char.toUpperCase());
    const min = key.includes('Angle') ? 5 : key === 'forceN' ? -100 : key === 'initialVelocityMps' ? -10 : key === 'gravityMps2' ? 1 : key === 'lengthM' ? 0.3 : key === 'frequencyHz' ? 0.2 : key === 'wavelengthM' ? 0.5 : key === 'amplitudeM' ? 0.1 : key === 'massKg' ? 0.1 : key === 'resistanceOhm' ? 0.1 : 0.1;
    const max = key.includes('Angle') ? key === 'initialAngleDeg' ? 45 : 85 : key === 'forceN' ? 100 : key === 'initialVelocityMps' ? 10 : key === 'gravityMps2' ? 20 : key === 'lengthM' ? 3 : key === 'frequencyHz' ? 4 : key === 'wavelengthM' ? 8 : key === 'amplitudeM' ? 2 : key === 'massKg' ? 100 : key === 'resistanceOhm' ? 1000 : 24;
    const step = (max - min) > 100 ? 1 : (max - min) > 10 ? 0.5 : 0.1;
    return { key, label, value, min, max, step };
  }) : [];

  return (
    <div className="panel studio-card">
      <div className="panel-heading compact-inline">
        <div className="step-number"><Sparkles size={15} /></div>
        <div>
          <h2>AI Physics Simulation Lab</h2>
          <p>Gemini proposes a validated model; reviewed equations and allow-listed canvas renderers compute the motion.</p>
        </div>
        {provider && <span className="pill-tag">{provider}</span>}
      </div>
      <div className="studio-form-row">
        <input
          className="studio-input studio-grow"
          value={request}
          onChange={event => setRequest(event.target.value)}
          onKeyDown={event => {
            if (event.key === 'Enter') void generate();
          }}
          placeholder={topicInput ? `Try a simulation about ${topicInput}…` : 'e.g. Show how a pendulum moves'}
          aria-label="Physics simulation request"
        />
        <button type="button" className="primary-btn" onClick={() => void generate()} disabled={busy}>
          {busy ? <><LoaderCircle size={14} className="spin" /> Creating…</> : <><Sparkles size={14} /> Generate Simulation</>}
        </button>
      </div>
      {error && <p className="inline-error"><AlertCircle size={14} /> {error}</p>}
      {!spec ? (
        <div className="studio-empty">
          <b>Describe a motion or system to begin</b>
          <p>Supported reviewed models: pendulum, projectile motion, waves, net force, and a simple resistor circuit. Unsupported requests trigger a clarification rather than a substitute demo.</p>
        </div>
      ) : (
        <div className="simulation-stage">
          <div className="lesson-meta">
            <span>{spec.model}</span>
            <span>AI-generated, check against your textbook.</span>
          </div>
          <h3>{spec.title}</h3>
          <p>{spec.explanation}</p>
          <canvas ref={canvasRef} width={800} height={390} className="simulation-canvas" aria-label={`${spec.title} animated simulation`} />
          <div className="call-controls-bar">
            <button type="button" className="primary-btn" onClick={() => setRunning(value => !value)}>
              {running ? <><Pause size={14} /> Pause</> : <><Play size={14} /> Play</>}
            </button>
            <button type="button" className="secondary-btn" onClick={() => { elapsedRef.current = 0; setElapsed(0); }}>
              <RotateCcw size={14} /> Reset
            </button>
            <span className="muted-copy">Elapsed: {elapsed.toFixed(2)} s</span>
          </div>
          <div className="simulation-controls">
            {parameterControls.map(control => (
              <label key={control.key} className="simulation-control">
                <span>{control.label}: {control.value.toFixed(2)}</span>
                <input
                  type="range"
                  min={control.min}
                  max={control.max}
                  step={control.step}
                  value={control.value}
                  onChange={event => updateParameter(control.key, Number(event.target.value))}
                />
              </label>
            ))}
          </div>
          <div className="simulation-measurements">
            {getMeasurements(spec, elapsed).map(([label, value]) => (
              <div key={label} className="def-card"><b>{label}</b><p>{value}</p></div>
            ))}
          </div>
          <div className="notes-section">
            <h4>Model output graph</h4>
            <canvas ref={graphRef} width={800} height={160} className="simulation-graph" aria-label="Simulation model output graph" />
          </div>
          <p className="muted-copy">{spec.limitationsNote}</p>
        </div>
      )}
    </div>
  );
}
