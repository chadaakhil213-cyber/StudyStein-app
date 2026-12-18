import { useState } from 'react';
import { GitBranch, Network } from 'lucide-react';
import type { KeyConcept, LessonSlide } from '../types';

interface ConceptVisualizerProps {
  lessonTitle: string;
  keyConcepts: KeyConcept[];
  slides: LessonSlide[];
  activeSlide: number;
  onSelectSlide: (index: number) => void;
}

export function ConceptVisualizer({
  lessonTitle,
  keyConcepts,
  slides,
  activeSlide,
  onSelectSlide,
}: ConceptVisualizerProps) {
  const [mode, setMode] = useState<'map' | 'flow'>('map');
  const [selectedConceptIndex, setSelectedConceptIndex] = useState(0);

  const visibleConcepts = keyConcepts.slice(0, 8);
  const safeConceptIdx = Math.min(selectedConceptIndex, Math.max(0, visibleConcepts.length - 1));
  const selectedConcept = visibleConcepts[safeConceptIdx];

  // Radial coordinates for up to 8 concept nodes around center (220, 125)
  const cx = 220;
  const cy = 125;
  const rx = 148;
  const ry = 82;

  return (
    <div className="visualizer-card" aria-label="Interactive lesson visualisation">
      <div className="visualizer-head">
        <span className="field-label">INTERACTIVE VISUALISATION</span>
        <div className="visualizer-toggle" role="tablist" aria-label="Visualisation mode">
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'map'}
            className={mode === 'map' ? 'active' : ''}
            onClick={() => setMode('map')}
          >
            <Network size={13} /> Concept map
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'flow'}
            className={mode === 'flow' ? 'active' : ''}
            onClick={() => setMode('flow')}
          >
            <GitBranch size={13} /> Slide flow
          </button>
        </div>
      </div>

      {mode === 'map' && visibleConcepts.length > 0 && (
        <>
          <div className="concept-map-wrap">
            <svg viewBox="0 0 440 250" className="concept-map-svg" role="img" aria-label="Concept map">
              {visibleConcepts.map((concept, idx) => {
                const angle = (idx / visibleConcepts.length) * Math.PI * 2 - Math.PI / 2;
                const nx = cx + Math.cos(angle) * rx;
                const ny = cy + Math.sin(angle) * ry;
                const isSelected = idx === safeConceptIdx;
                return (
                  <g key={concept.term}>
                    <line
                      x1={cx}
                      y1={cy}
                      x2={nx}
                      y2={ny}
                      stroke={isSelected ? '#60a5fa' : '#cbd5e1'}
                      strokeWidth={isSelected ? 2.5 : 1.5}
                      strokeDasharray={isSelected ? undefined : '4 3'}
                    />
                  </g>
                );
              })}

              {/* Center topic node */}
              <g>
                <rect
                  x={cx - 64}
                  y={cy - 24}
                  width="128"
                  height="48"
                  rx="24"
                  fill="#172554"
                />
                <text
                  x={cx}
                  y={cy + 4}
                  textAnchor="middle"
                  fill="#ffffff"
                  fontSize="11"
                  fontWeight="700"
                >
                  {lessonTitle.length > 18 ? `${lessonTitle.slice(0, 17)}…` : lessonTitle}
                </text>
              </g>

              {/* Outer concept nodes */}
              {visibleConcepts.map((concept, idx) => {
                const angle = (idx / visibleConcepts.length) * Math.PI * 2 - Math.PI / 2;
                const nx = cx + Math.cos(angle) * rx;
                const ny = cy + Math.sin(angle) * ry;
                const isSelected = idx === safeConceptIdx;
                const label = concept.term.length > 14 ? `${concept.term.slice(0, 13)}…` : concept.term;
                return (
                  <g
                    key={concept.term}
                    className="concept-node-group"
                    onClick={() => setSelectedConceptIndex(idx)}
                    role="button"
                    tabIndex={0}
                    aria-label={`Inspect concept: ${concept.term}`}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        setSelectedConceptIndex(idx);
                      }
                    }}
                  >
                    <rect
                      x={nx - 56}
                      y={ny - 17}
                      width="112"
                      height="34"
                      rx="10"
                      fill={isSelected ? '#eff6ff' : '#ffffff'}
                      stroke={isSelected ? '#60a5fa' : '#d5dfee'}
                      strokeWidth={isSelected ? 2 : 1.25}
                    />
                    <circle
                      cx={nx - 42}
                      cy={ny}
                      r="4"
                      fill={isSelected ? '#fbbf24' : '#a5b4fc'}
                    />
                    <text
                      x={nx + 4}
                      y={ny + 4}
                      textAnchor="middle"
                      fill="#172554"
                      fontSize="10"
                      fontWeight={isSelected ? '700' : '600'}
                    >
                      {label}
                    </text>
                  </g>
                );
              })}
            </svg>
          </div>

          {selectedConcept && (
            <div className="concept-detail-box">
              <div className="concept-detail-top">
                <b>{selectedConcept.term}</b>
                {selectedConcept.source && (
                  <span className="concept-source-pill">{selectedConcept.source}</span>
                )}
              </div>
              <p>{selectedConcept.explanation}</p>
            </div>
          )}
        </>
      )}

      {mode === 'flow' && (
        <div className="slide-flow-list" role="list">
          {slides.map((slide, idx) => {
            const isCurrent = idx === activeSlide;
            return (
              <button
                key={`${slide.title}-${idx}`}
                type="button"
                className={`slide-flow-node ${isCurrent ? 'active' : ''}`}
                onClick={() => onSelectSlide(idx)}
              >
                <span className="flow-step">{String(idx + 1).padStart(2, '0')}</span>
                <span className="flow-body">
                  <b>{slide.title}</b>
                  <small>{slide.visual || `${slide.bullets.length} key point(s)`}</small>
                </span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
