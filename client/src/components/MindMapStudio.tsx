import { useMemo, useRef, useState } from 'react';
import { ArrowDownToLine, Expand, Minus, Plus, RotateCcw, Shrink } from 'lucide-react';
import type { MindMapNode } from '../types';

interface LayoutNode {
  node: MindMapNode;
  x: number;
  y: number;
  depth: number;
  parentX?: number;
  parentY?: number;
  hasChildren: boolean;
  collapsed: boolean;
}

interface Props {
  root: MindMapNode | null;
  title?: string;
}

export function MindMapStudio({ root, title }: Props) {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [collapsedIds, setCollapsedIds] = useState<Record<string, boolean>>({});
  const [selectedNode, setSelectedNode] = useState<MindMapNode | null>(root);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 40, y: 30 });
  const [dragging, setDragging] = useState<{ x: number; y: number } | null>(null);

  const layout = useMemo(() => {
    if (!root) return { nodes: [] as LayoutNode[], width: 960, height: 520 };
    const nodes: LayoutNode[] = [];
    let cursorY = 48;

    function measureLeafRows(n: MindMapNode): number {
      const children = n.children || [];
      if (!children.length || collapsedIds[n.id]) return 1;
      return children.reduce((sum, child) => sum + measureLeafRows(child), 0);
    }

    function walk(n: MindMapNode, depth: number, parentX?: number, parentY?: number): number {
      const children = n.children || [];
      const isCollapsed = Boolean(collapsedIds[n.id]);
      const x = 110 + depth * 260;

      if (!children.length || isCollapsed) {
        const y = cursorY;
        cursorY += 86;
        nodes.push({ node: n, x, y, depth, parentX, parentY, hasChildren: children.length > 0, collapsed: isCollapsed });
        return y;
      }

      const startY = cursorY;
      const totalRows = measureLeafRows(n);
      const midY = startY + ((totalRows - 1) * 86) / 2;
      for (const child of children) {
        walk(child, depth + 1, x, midY);
      }
      nodes.push({ node: n, x, y: midY, depth, parentX, parentY, hasChildren: true, collapsed: false });
      return midY;
    }

    walk(root, 0);
    const maxX = Math.max(940, ...nodes.map(n => n.x + 220));
    const maxY = Math.max(460, cursorY + 40);
    return { nodes, width: maxX, height: maxY };
  }, [root, collapsedIds]);

  if (!root) {
    return (
      <div className="empty-panel panel" style={{ padding: '28px' }}>
        <b>No concept map generated yet</b>
        <p>Generate Smart Notes in Learning Setup to explore an interactive, expandable concept map.</p>
      </div>
    );
  }

  const toggleCollapse = (id: string) => {
    setCollapsedIds(prev => ({ ...prev, [id]: !prev[id] }));
  };

  const downloadBlob = (blob: Blob, filename: string) => {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const exportSvg = () => {
    if (!svgRef.current) return;
    const serialized = new XMLSerializer().serializeToString(svgRef.current);
    downloadBlob(new Blob([serialized], { type: 'image/svg+xml;charset=utf-8' }), 'studystein-mindmap.svg');
  };

  const exportPng = () => {
    if (!svgRef.current) return;
    const serialized = new XMLSerializer().serializeToString(svgRef.current);
    const img = new Image();
    const svgBlob = new Blob([serialized], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(svgBlob);
    img.onload = () => {
      const canvas = document.createElement('canvas');
      canvas.width = layout.width * 2;
      canvas.height = layout.height * 2;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.scale(2, 2);
        ctx.drawImage(img, 0, 0);
        canvas.toBlob(blob => {
          if (blob) downloadBlob(blob, 'studystein-mindmap.png');
        }, 'image/png');
      }
      URL.revokeObjectURL(url);
    };
    img.src = url;
  };

  const exportHtml = () => {
    const escapeHtml = (value: string) =>
      value
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
    const safeTitle = escapeHtml(title || root.label || 'Study Mind Map');
    const dataJson = JSON.stringify(root)
      .replace(/</g, '\\u003c')
      .replace(/>/g, '\\u003e')
      .replace(/&/g, '\\u0026')
      .replace(/\u2028/g, '\\u2028')
      .replace(/\u2029/g, '\\u2029');
    const html = `<!doctype html><html lang="en"><meta charset="utf-8"><title>${safeTitle} — Mind Map</title><style>body{font-family:system-ui,sans-serif;margin:0;padding:24px;background:#f8fafc;color:#172554}ul{list-style:none;padding-left:22px;border-left:2px solid #93c5fd}li{margin:10px 0}.node{background:#fff;border:1px solid #cbd5e1;border-radius:10px;padding:10px 14px;display:inline-block}b{display:block;font-size:15px}small{color:#475569}</style><h1>${safeTitle}</h1><div id="map"></div><script>const tree=${dataJson};function render(n){const li=document.createElement('li');const box=document.createElement('div');box.className='node';const b=document.createElement('b');b.textContent=String(n.label??'');const small=document.createElement('small');small.textContent=String(n.summary??'');box.appendChild(b);box.appendChild(small);li.appendChild(box);if(Array.isArray(n.children)&&n.children.length){const ul=document.createElement('ul');n.children.forEach(c=>ul.appendChild(render(c)));li.appendChild(ul);}return li;}const ul=document.createElement('ul');ul.appendChild(render(tree));document.getElementById('map').appendChild(ul);</script></html>`;
    downloadBlob(new Blob([html], { type: 'text/html;charset=utf-8' }), 'studystein-mindmap.html');
  };

  const colors = ['#172554', '#2563eb', '#4f46e5', '#0f766e'];

  return (
    <div className="panel" style={{ padding: '18px' }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
        <div>
          <span className="field-label">INTERACTIVE CONCEPT MAP</span>
          <h3 style={{ margin: '4px 0 0', fontSize: '16px', color: '#172554' }}>{title || root.label}</h3>
        </div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
          <button type="button" className="secondary-btn" onClick={() => setZoom(z => Math.max(0.5, Number((z - 0.15).toFixed(2))))} aria-label="Zoom out"><Minus size={14} /></button>
          <button type="button" className="secondary-btn" onClick={() => setZoom(z => Math.min(2, Number((z + 0.15).toFixed(2))))} aria-label="Zoom in"><Plus size={14} /></button>
          <button type="button" className="secondary-btn" onClick={() => { setZoom(1); setPan({ x: 40, y: 30 }); }} aria-label="Reset view"><RotateCcw size={14} /> Reset</button>
          <button type="button" className="secondary-btn" onClick={() => setCollapsedIds({})}>Expand all</button>
          <button type="button" className="secondary-btn" onClick={exportSvg}><ArrowDownToLine size={14} /> SVG</button>
          <button type="button" className="secondary-btn" onClick={exportPng}><ArrowDownToLine size={14} /> PNG</button>
          <button type="button" className="secondary-btn" onClick={exportHtml}><ArrowDownToLine size={14} /> HTML</button>
        </div>
      </div>

      <div
        style={{
          position: 'relative',
          height: '460px',
          overflow: 'hidden',
          borderRadius: '12px',
          border: '1px solid #e2e8f0',
          background: '#f8fafc',
          cursor: dragging ? 'grabbing' : 'grab',
        }}
        onPointerDown={e => setDragging({ x: e.clientX - pan.x, y: e.clientY - pan.y })}
        onPointerMove={e => { if (dragging) setPan({ x: e.clientX - dragging.x, y: e.clientY - dragging.y }); }}
        onPointerUp={() => setDragging(null)}
        onPointerLeave={() => setDragging(null)}
      >
        <svg
          ref={svgRef}
          width={layout.width}
          height={layout.height}
          viewBox={`0 0 ${layout.width} ${layout.height}`}
          style={{
            transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
            transformOrigin: '0 0',
            userSelect: 'none',
          }}
        >
          <rect width={layout.width} height={layout.height} fill="#f8fafc" />
          {layout.nodes.map(item =>
            item.parentX !== undefined && item.parentY !== undefined ? (
              <path
                key={`edge-${item.node.id}`}
                d={`M ${item.parentX + 95} ${item.parentY} C ${item.parentX + 150} ${item.parentY}, ${item.x - 140} ${item.y}, ${item.x - 95} ${item.y}`}
                fill="none"
                stroke="#94a3b8"
                strokeWidth="2"
              />
            ) : null,
          )}
          {layout.nodes.map(item => {
            const accent = colors[Math.min(item.depth, colors.length - 1)];
            const isSelected = selectedNode?.id === item.node.id;
            return (
              <g
                key={item.node.id}
                transform={`translate(${item.x - 95}, ${item.y - 28})`}
                onClick={e => {
                  e.stopPropagation();
                  setSelectedNode(item.node);
                }}
                style={{ cursor: 'pointer' }}
              >
                <rect
                  width="190"
                  height="56"
                  rx="12"
                  fill={item.depth === 0 ? '#172554' : '#ffffff'}
                  stroke={isSelected ? '#fbbf24' : accent}
                  strokeWidth={isSelected ? 3 : 2}
                />
                <text
                  x="14"
                  y="32"
                  fill={item.depth === 0 ? '#ffffff' : '#172554'}
                  fontFamily="DM Sans, Arial, sans-serif"
                  fontSize="12"
                  fontWeight="700"
                >
                  {item.node.label.slice(0, 22)}
                </text>
                {item.hasChildren && (
                  <g
                    transform="translate(164, 16)"
                    onClick={e => {
                      e.stopPropagation();
                      toggleCollapse(item.node.id);
                    }}
                  >
                    <circle cx="10" cy="12" r="10" fill={item.depth === 0 ? '#3b82f6' : '#eef4ff'} />
                    <text x="10" y="16" textAnchor="middle" fill={item.depth === 0 ? '#ffffff' : '#172554'} fontSize="13" fontWeight="700">
                      {item.collapsed ? '+' : '−'}
                    </text>
                  </g>
                )}
              </g>
            );
          })}
        </svg>
      </div>

      {selectedNode && (
        <div style={{ marginTop: '12px', padding: '12px 14px', borderRadius: '10px', background: '#f8fafc', border: '1px solid #e2e8f0', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px' }}>
          <div>
            <b style={{ fontSize: '12px', color: '#172554' }}>{selectedNode.label}</b>
            <p style={{ margin: '4px 0 0', fontSize: '11px', color: '#475569', lineHeight: 1.5 }}>{selectedNode.summary}</p>
          </div>
          {selectedNode.children?.length ? (
            <button type="button" className="secondary-btn" onClick={() => toggleCollapse(selectedNode.id)}>
              {collapsedIds[selectedNode.id] ? <><Expand size={14} /> Expand branch</> : <><Shrink size={14} /> Collapse branch</>}
            </button>
          ) : null}
        </div>
      )}
    </div>
  );
}
