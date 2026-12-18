import { useEffect, useState } from 'react';
import { Film, Pause, Play, RotateCcw, SkipBack, SkipForward } from 'lucide-react';
import type { LessonScene } from '../types';

interface AnimationPreviewProps {
  scenes: LessonScene[];
  lessonTitle: string;
}

const SCENE_DURATION_MS = 5000;
const SPEEDS = [0.75, 1, 1.5] as const;

export function AnimationPreview({ scenes, lessonTitle }: AnimationPreviewProps) {
  const [activeScene, setActiveScene] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [progress, setProgress] = useState(0);
  const [speedIndex, setSpeedIndex] = useState(1);

  const safeIndex = Math.min(activeScene, Math.max(0, scenes.length - 1));
  const scene = scenes[safeIndex];
  const speed = SPEEDS[speedIndex];

  useEffect(() => {
    setActiveScene(0);
    setPlaying(false);
    setProgress(0);
  }, [scenes]);

  useEffect(() => {
    if (!playing || scenes.length === 0) return;

    const tickMs = 50;
    const step = (tickMs / (SCENE_DURATION_MS / speed)) * 100;

    const timer = window.setInterval(() => {
      setProgress((prev) => {
        const next = prev + step;
        if (next >= 100) {
          if (safeIndex < scenes.length - 1) {
            setActiveScene(safeIndex + 1);
            return 0;
          }
          setPlaying(false);
          return 100;
        }
        return next;
      });
    }, tickMs);

    return () => window.clearInterval(timer);
  }, [playing, safeIndex, scenes.length, speed]);

  if (!scene) return null;

  const goToScene = (index: number) => {
    const clamped = Math.max(0, Math.min(scenes.length - 1, index));
    setActiveScene(clamped);
    setProgress(0);
  };

  const togglePlay = () => {
    if (!playing && safeIndex === scenes.length - 1 && progress >= 100) {
      setActiveScene(0);
      setProgress(0);
    }
    setPlaying((p) => !p);
  };

  const cycleSpeed = () => {
    setSpeedIndex((i) => (i + 1) % SPEEDS.length);
  };

  // Derive deterministic accent positions from scene index for varied visual motion
  const motifRotation = (safeIndex * 45) % 360;

  return (
    <div className="anim-player" aria-label="Short-film animation preview">
      <div className="anim-header">
        <div className="anim-title-group">
          <span className="field-label">
            <Film size={12} /> SHORT-FILM ANIMATION PREVIEW
          </span>
          <span className="anim-counter">
            Scene {safeIndex + 1} of {scenes.length}
          </span>
        </div>
        <button
          type="button"
          className="anim-speed-btn"
          onClick={cycleSpeed}
          aria-label={`Playback speed ${speed}x`}
          title="Change playback speed"
        >
          {speed}x
        </button>
      </div>

      <div className={`anim-stage ${playing ? 'is-playing' : ''}`}>
        <svg
          className="anim-stage-bg"
          viewBox="0 0 480 210"
          preserveAspectRatio="xMidYMid slice"
          aria-hidden="true"
        >
          <defs>
            <linearGradient id="animStageGrad" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#172554" />
              <stop offset="100%" stopColor="#1e3a8a" />
            </linearGradient>
            <radialGradient id="animGlow" cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor="#60a5fa" stopOpacity="0.32" />
              <stop offset="100%" stopColor="#172554" stopOpacity="0" />
            </radialGradient>
          </defs>
          <rect width="480" height="210" fill="url(#animStageGrad)" />
          <circle cx="385" cy="52" r="90" fill="url(#animGlow)" />
          <g transform={`translate(385 52) rotate(${motifRotation})`}>
            <circle
              className="anim-orbit-ring"
              cx="0"
              cy="0"
              r="42"
              fill="none"
              stroke="#60a5fa"
              strokeOpacity="0.35"
              strokeWidth="1.5"
              strokeDasharray="6 6"
            />
            <circle
              className="anim-orbit-dot"
              cx="42"
              cy="0"
              r="5"
              fill="#fbbf24"
            />
            <circle
              cx="0"
              cy="0"
              r="14"
              fill="#a5b4fc"
              fillOpacity="0.22"
              stroke="#a5b4fc"
              strokeOpacity="0.55"
              strokeWidth="1.5"
            />
          </g>
          <path
            className="anim-wave"
            d="M0 178 Q 120 156 240 178 T 480 178 L 480 210 L 0 210 Z"
            fill="#60a5fa"
            fillOpacity="0.1"
          />
        </svg>

        <div className="anim-stage-content" key={safeIndex}>
          <span className="anim-lesson-kicker">{lessonTitle}</span>
          <h4 className="anim-scene-title">{scene.title}</h4>
          <p className="anim-visual-cue">{scene.visual}</p>
        </div>

        <div className="anim-caption-bar">
          <p>{scene.narration}</p>
        </div>
      </div>

      <div className="anim-timeline" role="tablist" aria-label="Scene timeline">
        {scenes.map((item, idx) => {
          const isCurrent = idx === safeIndex;
          const fillWidth = idx < safeIndex ? 100 : isCurrent ? progress : 0;
          return (
            <button
              key={`${item.title}-${idx}`}
              type="button"
              role="tab"
              aria-selected={isCurrent}
              aria-label={`Scene ${idx + 1}: ${item.title}`}
              className={`anim-segment ${isCurrent ? 'active' : ''}`}
              onClick={() => goToScene(idx)}
            >
              <span className="anim-segment-fill" style={{ width: `${fillWidth}%` }} />
            </button>
          );
        })}
      </div>

      <div className="anim-controls">
        <button
          type="button"
          className="icon-btn mini"
          onClick={() => goToScene(safeIndex - 1)}
          disabled={safeIndex === 0}
          aria-label="Previous scene"
        >
          <SkipBack size={15} />
        </button>
        <button
          type="button"
          className="anim-play-btn"
          onClick={togglePlay}
          aria-label={playing ? 'Pause animation preview' : 'Play animation preview'}
        >
          {playing ? <Pause size={14} /> : <Play size={14} />}
          <span>{playing ? 'Pause' : 'Play preview'}</span>
        </button>
        <button
          type="button"
          className="icon-btn mini"
          onClick={() => goToScene(safeIndex + 1)}
          disabled={safeIndex === scenes.length - 1}
          aria-label="Next scene"
        >
          <SkipForward size={15} />
        </button>
        <button
          type="button"
          className="icon-btn mini anim-reset-btn"
          onClick={() => {
            setPlaying(false);
            goToScene(0);
          }}
          aria-label="Restart animation preview"
          title="Restart"
        >
          <RotateCcw size={14} />
        </button>
      </div>
    </div>
  );
}
