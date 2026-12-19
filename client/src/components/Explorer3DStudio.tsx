import { useEffect, useState } from 'react';
import { Camera, Eye, EyeOff, LoaderCircle, RotateCcw, Sparkles } from 'lucide-react';
import { api } from '../api';
import type { Scene3DSpec } from '../types';
import { Explorer3DScene } from './Explorer3DScene';

interface Props {
  topic?: string;
  subject: string;
  grade: string;
  sourceText: string;
}

export function Explorer3DStudio({ topic: initialTopic = '', subject, grade, sourceText }: Props) {
  const [topic, setTopic] = useState(initialTopic);
  const [spec, setSpec] = useState<Scene3DSpec | null>(null);
  const [provider, setProvider] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [rendererError, setRendererError] = useState('');
  const [selectedId, setSelectedId] = useState('');
  const [hiddenIds, setHiddenIds] = useState<Set<string>>(new Set());
  const [resetKey, setResetKey] = useState(0);

  useEffect(() => {
    if (initialTopic.trim()) setTopic(initialTopic);
  }, [initialTopic]);

  const generate = async () => {
    if (topic.trim().length < 2) {
      setError('Enter a topic to create a 3D learning scene.');
      return;
    }
    setBusy(true);
    setError('');
    setRendererError('');
    setSpec(null);
    setProvider('');
    setSelectedId('');
    setHiddenIds(new Set());
    try {
      const result = await api<{ spec: Scene3DSpec; provider: string }>('/api/visualizations/3d/spec', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          topic: topic.trim(),
          subject,
          grade,
          sourceText: sourceText.slice(0, 18000),
        }),
      });
      setSpec(result.spec);
      setProvider(result.provider);
      if (result.spec.status === 'supported') setSelectedId(result.spec.objects[0]?.id || '');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'The 3D scene could not be generated.');
    } finally {
      setBusy(false);
    }
  };

  const supported = spec?.status === 'supported' ? spec : null;
  const selectedObject = supported?.objects.find(object => object.id === selectedId);

  return (
    <div className="studio-stack">
      <section className="panel studio-card">
        <div className="panel-heading compact-inline">
          <div className="step-number"><Camera size={15} /></div>
          <div>
            <h2>AI 3D Explorer</h2>
            <p>Create a bounded, interactive schematic from the current study topic and source context.</p>
          </div>
        </div>
        <div className="studio-form-row">
          <div className="studio-grow">
            <label className="field-label" htmlFor="explorer-topic">TOPIC</label>
            <input id="explorer-topic" className="studio-input" value={topic} onChange={event => setTopic(event.target.value)} maxLength={180} placeholder="e.g. phases of the Moon" />
          </div>
          <button type="button" className="primary-btn" onClick={() => void generate()} disabled={busy || topic.trim().length < 2}>
            {busy ? <><LoaderCircle size={15} className="spin" /> Creating scene…</> : <><Sparkles size={15} /> Explore in 3D</>}
          </button>
        </div>
        {busy && <p className="muted-copy" role="status">Checking whether this concept can be represented with supported schematic geometry…</p>}
        {error && <p className="inline-error" role="alert">{error}<button type="button" className="secondary-btn" onClick={() => void generate()} disabled={busy}>Retry</button></p>}
        {rendererError && <p className="inline-error" role="alert">{rendererError}</p>}
      </section>

      {spec?.status === 'unsupported' && (
        <section className="panel studio-card" role="status">
          <h3>{spec.title}: explanation instead of a misleading model</h3>
          <p>{spec.explanation}</p>
          <p>{spec.suggestedAlternative}</p>
          <p className="honesty-note">{spec.limitationsNote}</p>
          <small className="muted-copy">AI-generated, check against your textbook. Generated via {provider}.</small>
        </section>
      )}

      {supported && (
        <>
          <section className="panel studio-card">
            <div className="studio-meta-head">
              <div>
                <h3>{supported.title}</h3>
                <p className="muted-copy">{supported.explanation}</p>
              </div>
              <button type="button" className="secondary-btn" onClick={() => setResetKey(key => key + 1)}>
                <RotateCcw size={14} /> Reset view
              </button>
            </div>
            <Explorer3DScene
              spec={supported}
              hiddenIds={hiddenIds}
              selectedId={selectedId}
              resetKey={resetKey}
              onSelect={setSelectedId}
              onRendererError={setRendererError}
            />
            <p className="honesty-note">AI-generated schematic; not to scale and not a verified scientific or medical asset. Check against your textbook.</p>
            <p className="muted-copy">{supported.limitationsNote} Generated via {provider}.</p>
            {supported.sourceQuotes.length > 0 && (
              <details>
                <summary>Study-source excerpts used</summary>
                <ul>{supported.sourceQuotes.map((quote, index) => <li key={index}>{quote}</li>)}</ul>
              </details>
            )}
          </section>

          <div className="create-grid">
            <section className="panel studio-card">
              <h3>Scene components</h3>
              <div style={{ display: 'grid', gap: 8 }}>
                {supported.objects.map(object => (
                  <div key={object.id} style={{ display: 'flex', justifyContent: 'space-between', gap: 12, alignItems: 'center' }}>
                    <button type="button" className={selectedId === object.id ? 'primary-btn' : 'secondary-btn'} onClick={() => setSelectedId(object.id)}>
                      {object.label}
                    </button>
                    {object.canHide && (
                      <button
                        type="button"
                        className="secondary-btn"
                        aria-label={`${hiddenIds.has(object.id) ? 'Show' : 'Hide'} ${object.label}`}
                        onClick={() => setHiddenIds(previous => {
                          const next = new Set(previous);
                          if (next.has(object.id)) next.delete(object.id);
                          else next.add(object.id);
                          return next;
                        })}
                      >
                        {hiddenIds.has(object.id) ? <><Eye size={14} /> Show</> : <><EyeOff size={14} /> Hide</>}
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </section>
            <section className="panel studio-card" aria-live="polite">
              <h3>{selectedObject?.label || 'Select a component'}</h3>
              <p>{selectedObject?.explanation || 'Select a visible component in the scene or component list to inspect it.'}</p>
              <h4>Relationships</h4>
              {supported.relationships.length ? (
                <ul>{supported.relationships.map((relationship, index) => {
                  const from = supported.objects.find(object => object.id === relationship.from)?.label || relationship.from;
                  const to = supported.objects.find(object => object.id === relationship.to)?.label || relationship.to;
                  return <li key={`${relationship.from}-${relationship.to}-${index}`}>{from} — {relationship.label} → {to}</li>;
                })}</ul>
              ) : <p className="muted-copy">No relationships were included in this scene specification.</p>}
            </section>
          </div>
        </>
      )}
    </div>
  );
}
