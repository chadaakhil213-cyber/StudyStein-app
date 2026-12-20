import { useMemo, useState } from 'react';
import { AlertCircle, ArrowDownToLine, LoaderCircle, Network, Sparkles } from 'lucide-react';
import { api } from '../api';

interface Props {
  defaultTopic?: string;
  grade?: string;
}

export function DiagramStudio({ defaultTopic = '', grade = '9' }: Props) {
  const [topic, setTopic] = useState(defaultTopic);
  const [diagramType, setDiagramType] = useState('');
  const [result, setResult] = useState<{ title: string; svg: string; provider: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const svgDataUrl = useMemo(() => {
    if (!result?.svg) return '';
    return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(result.svg)}`;
  }, [result]);

  const generate = async () => {
    if (topic.trim().length < 2) {
      setError('Enter a topic for the diagram.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const res = await api<{ title: string; svg: string; provider: string }>('/api/diagrams/generate', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ topic: topic.trim(), diagramType: diagramType.trim() || 'Concept diagram', grade }),
      });
      setResult(res);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Diagram generation failed.');
    } finally {
      setBusy(false);
    }
  };

  const downloadSvg = () => {
    if (!result?.svg) return;
    const blob = new Blob([result.svg], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'studystein-diagram.svg';
    a.click();
    URL.revokeObjectURL(url);
  };

  const downloadPng = () => {
    if (!svgDataUrl) return;
    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement('canvas');
      canvas.width = img.width || 1040;
      canvas.height = img.height || 520;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0);
      canvas.toBlob(blob => {
        if (!blob) return;
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = 'studystein-diagram.png';
        a.click();
        URL.revokeObjectURL(url);
      }, 'image/png');
    };
    img.src = svgDataUrl;
  };

  return (
    <div className="panel studio-card">
      <div className="panel-heading compact-inline">
        <div className="step-number"><Network size={15} /></div>
        <div>
          <h2>Diagram & Concept Visual Studio</h2>
          <p>Generate labelled educational vector diagrams ready for slides and handouts.</p>
        </div>
      </div>

      <div className="studio-form-row">
        <div className="studio-grow">
          <label className="field-label" htmlFor="diag-topic">DIAGRAM TOPIC</label>
          <input
            id="diag-topic"
            className="studio-input"
            value={topic}
            onChange={e => setTopic(e.target.value)}
            placeholder="e.g. Water cycle, Nitrogen fixation, Neural reflex arc"
          />
        </div>
        <div className="studio-grow">
          <label className="field-label" htmlFor="diag-type">DIAGRAM FOCUS (OPTIONAL)</label>
          <input
            id="diag-type"
            className="studio-input"
            value={diagramType}
            onChange={e => setDiagramType(e.target.value)}
            placeholder="Describe a comparison, sequence, cause, or concept relationship"
          />
        </div>
        <button type="button" className="primary-btn" onClick={() => void generate()} disabled={busy || topic.trim().length < 2}>
          {busy ? <><LoaderCircle size={15} className="spin" /> Generating…</> : <><Sparkles size={15} /> Create Diagram</>}
        </button>
      </div>

      {error && <p className="inline-error"><AlertCircle size={14} /> {error}</p>}

      {result && (
        <div className="diagram-output">
          <div className="studio-meta-head">
            <b>{result.title}</b>
            <div className="studio-btn-group">
              <button type="button" className="secondary-btn" onClick={downloadSvg}><ArrowDownToLine size={14} /> SVG</button>
              <button type="button" className="secondary-btn" onClick={downloadPng}><ArrowDownToLine size={14} /> PNG</button>
            </div>
          </div>
          <img src={svgDataUrl} alt={result.title} className="diagram-preview-img" />
        </div>
      )}
    </div>
  );
}
