import { useRef, useState } from 'react';
import { CircleHelp, ImageUp, Lightbulb, LoaderCircle, RotateCcw, Sparkles } from 'lucide-react';
import { api } from '../api';

interface ProblemVisualization {
  problemRestatement: string;
  given: Array<{ label: string; value: string; unit: string; sourceQuote: string }>;
  unknowns: string[];
  relationships: Array<{ name: string; equation: string; explanation: string }>;
  diagram: {
    nodes: Array<{ id: string; label: string; x: number; y: number }>;
    edges: Array<{ from: string; to: string; label: string }>;
  };
  assumptions: string[];
  missingInformation: string[];
  clarificationQuestions: string[];
  confidence: 'low' | 'medium' | 'high';
  clarificationRequired: boolean;
  hints: string[];
}

interface Props {
  topic: string;
  subject: string;
  grade: string;
  context: string;
  onNotice: (message: string) => void;
}

export function ProblemVisualizer({ topic, subject, grade, context, onNotice }: Props) {
  const [problemText, setProblemText] = useState('');
  const [visualization, setVisualization] = useState<ProblemVisualization | null>(null);
  const [provider, setProvider] = useState('');
  const [visibleHints, setVisibleHints] = useState(0);
  const [busy, setBusy] = useState(false);
  const [ocrBusy, setOcrBusy] = useState(false);
  const [error, setError] = useState('');
  const [ocrNotice, setOcrNotice] = useState('');
  const imageInputRef = useRef<HTMLInputElement | null>(null);

  const generate = async () => {
    if (problemText.trim().length < 10) {
      setError('Enter the complete problem statement before asking for a visual breakdown.');
      return;
    }
    setBusy(true);
    setError('');
    setVisualization(null);
    setVisibleHints(0);
    try {
      const result = await api<{ visualization: ProblemVisualization; provider: string }>('/api/student/problem-visualization', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          problemText: problemText.trim(),
          subject,
          grade,
          context: context.slice(0, 16000),
        }),
      });
      setVisualization(result.visualization);
      setProvider(result.provider);
      onNotice(`Problem breakdown created via ${result.provider}.`);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Problem breakdown could not be generated.');
    } finally {
      setBusy(false);
    }
  };

  const extractImageText = async (file?: File) => {
    if (!file) return;
    setError('');
    setOcrNotice('');
    if (!['image/png', 'image/jpeg'].includes(file.type)) {
      setError('Choose a PNG or JPEG image.');
      return;
    }
    if (file.size > 20 * 1024 * 1024) {
      setError('The image must be smaller than 20 MB.');
      return;
    }
    setOcrBusy(true);
    setVisualization(null);
    setVisibleHints(0);
    try {
      const formData = new FormData();
      formData.append('image', file);
      const result = await api<{ text: string; method: string }>('/api/problem/ocr', { method: 'POST', body: formData });
      setProblemText(result.text);
      setOcrNotice(`Text extracted using ${result.method}. Review and correct the text below before generating a diagram.`);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Text could not be extracted from the image.');
    } finally {
      setOcrBusy(false);
      if (imageInputRef.current) imageInputRef.current.value = '';
    }
  };

  const nodeMap = new Map(visualization?.diagram.nodes.map(node => [node.id, node]) || []);

  return (
    <section className="panel studio-card">
      <div className="panel-heading compact-inline">
        <div className="step-number"><CircleHelp size={15} /></div>
        <div>
          <h2>Problem Visualization & Guided Hints</h2>
          <p>Separate givens from unknowns, map their relationships, and work toward the answer one hint at a time.</p>
        </div>
      </div>

      <label className="field-label" htmlFor="problem-statement">PROBLEM STATEMENT</label>
      <textarea
        id="problem-statement"
        className="prompt-box"
        rows={5}
        maxLength={5000}
        value={problemText}
        onChange={event => {
          setProblemText(event.target.value);
          setVisualization(null);
          setVisibleHints(0);
        }}
        placeholder={topic ? `Paste the full ${topic} problem here. Include all values, units, and conditions.` : 'Paste the complete problem, including all values, units, and conditions.'}
      />
      <input
        ref={imageInputRef}
        type="file"
        accept="image/png,image/jpeg"
        aria-label="Upload a problem image for text extraction"
        style={{ display: 'none' }}
        onChange={event => void extractImageText(event.target.files?.[0])}
      />
      <div className="studio-btn-group">
        <button type="button" className="secondary-btn" onClick={() => imageInputRef.current?.click()} disabled={ocrBusy || busy}>
          {ocrBusy ? <><LoaderCircle size={15} className="spin" /> Reading image…</> : <><ImageUp size={14} /> Extract from image</>}
        </button>
        <button type="button" className="primary-btn" onClick={() => void generate()} disabled={busy || ocrBusy || problemText.trim().length < 10}>
          {busy ? <><LoaderCircle size={15} className="spin" /> Interpreting…</> : <><Sparkles size={15} /> Visualize Problem</>}
        </button>
        {visualization && (
          <button type="button" className="secondary-btn" onClick={() => { setVisualization(null); setVisibleHints(0); }}>
            <RotateCcw size={14} /> Start over
          </button>
        )}
      </div>
      {ocrNotice && <p className="inline-notice" role="status">{ocrNotice}</p>}
      {error && (
        <p className="inline-error" role="alert">
          {error}
          <button type="button" className="secondary-btn" onClick={() => void generate()} disabled={busy || problemText.trim().length < 10}>Retry</button>
        </p>
      )}

      {visualization && (
        <div className="notes-section">
          <div className="def-card" role="status">
            <b>Interpretation confidence: {visualization.confidence}</b>
            <p>{visualization.clarificationRequired ? 'Clarification is needed before treating this interpretation as reliable.' : 'Review the extracted values and units against the original question.'}</p>
            {visualization.missingInformation.length > 0 && (
              <>
                <b>Information not provided</b>
                <ul>{visualization.missingInformation.map((item, index) => <li key={index}>{item}</li>)}</ul>
              </>
            )}
          </div>
          <div className="blurt-report">
            <h3>Problem in plain language</h3>
            <p>{visualization.problemRestatement}</p>
          </div>

          {visualization.clarificationQuestions.length > 0 && (
            <div className="misconception-card">
              <b>Clarify before solving</b>
              <ul>{visualization.clarificationQuestions.map((question, index) => <li key={index}>{question}</li>)}</ul>
            </div>
          )}

          <div className="blurt-columns">
            <div className="def-card">
              <b>Given in the problem</b>
              {visualization.given.length ? (
                <ul>
                  {visualization.given.map((item, index) => (
                    <li key={index}>
                      {item.label}: {item.value}{item.unit ? ` ${item.unit}` : ''}
                      <small style={{ display: 'block' }}>Source: “{item.sourceQuote}”</small>
                    </li>
                  ))}
                </ul>
              ) : <p>No explicit values identified.</p>}
            </div>
            <div className="def-card">
              <b>Find</b>
              <ul>{visualization.unknowns.map((unknown, index) => <li key={index}>{unknown}</li>)}</ul>
            </div>
          </div>

          <div className="def-card">
            <b>Relationship map</b>
            <svg viewBox="0 0 1000 560" role="img" aria-label="AI-generated problem relationship diagram" style={{ width: '100%', maxHeight: 420, background: '#0f1b3d', borderRadius: 10 }}>
              <defs>
                <marker id="problem-arrowhead" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto">
                  <path d="M0,0 L8,4 L0,8 Z" fill="#93c5fd" />
                </marker>
              </defs>
              {visualization.diagram.edges.map((edge, index) => {
                const from = nodeMap.get(edge.from);
                const to = nodeMap.get(edge.to);
                if (!from || !to) return null;
                const x1 = from.x * 10;
                const y1 = from.y * 5.6;
                const x2 = to.x * 10;
                const y2 = to.y * 5.6;
                return (
                  <g key={index}>
                    <line x1={x1} y1={y1} x2={x2} y2={y2} stroke="#93c5fd" strokeWidth="3" markerEnd="url(#problem-arrowhead)" />
                    {edge.label && <text x={(x1 + x2) / 2} y={(y1 + y2) / 2 - 8} fill="#fbbf24" textAnchor="middle" fontSize="18">{edge.label}</text>}
                  </g>
                );
              })}
              {visualization.diagram.nodes.map(node => (
                <g key={node.id} aria-label={node.label}>
                  <rect x={node.x * 10 - 92} y={node.y * 5.6 - 30} width="184" height="60" rx="12" fill="#1e3a8a" stroke="#a5b4fc" strokeWidth="2" />
                  <text x={node.x * 10} y={node.y * 5.6 + 6} fill="white" textAnchor="middle" fontSize="18">{node.label.slice(0, 28)}</text>
                </g>
              ))}
            </svg>
            {visualization.relationships.map((relationship, index) => (
              <p key={index}>
                <b>{relationship.name}:</b> <code>{relationship.equation}</code> — {relationship.explanation}
              </p>
            ))}
          </div>

          {visualization.assumptions.length > 0 && (
            <div className="def-card">
              <b>Assumptions to check</b>
              <ul>{visualization.assumptions.map((assumption, index) => <li key={index}>{assumption}</li>)}</ul>
            </div>
          )}

          <div className="def-card">
            <b><Lightbulb size={15} /> Progressive hints</b>
            {visualHints(visualization.hints, visibleHints)}
            {visibleHints < visualization.hints.length ? (
              <button type="button" className="secondary-btn" onClick={() => setVisibleHints(count => count + 1)}>
                Reveal next hint ({visibleHints + 1}/{visualization.hints.length})
              </button>
            ) : (
              <p>You have seen all available hints. Try the next step yourself before checking your textbook.</p>
            )}
          </div>
          <p className="honesty-note">AI-generated, check against your textbook. No final answer is provided by default.</p>
          <small className="muted-copy">Generated with {provider}. Verify every given against the original problem.</small>
        </div>
      )}
    </section>
  );
}

function visualHints(hints: string[], visibleCount: number) {
  if (visibleCount === 0) return <p>Reveal hints one at a time to keep the reasoning yours.</p>;
  return <ol>{hints.slice(0, visibleCount).map((hint, index) => <li key={index}>{hint}</li>)}</ol>;
}
