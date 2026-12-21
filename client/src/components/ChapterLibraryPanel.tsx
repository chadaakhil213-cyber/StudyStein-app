import { BookOpen, Brain, CheckCircle2, FolderPlus, Network, X } from 'lucide-react';
import type { ChapterMasterySummary } from '../chapterLibrary';

interface Props {
  chapters: ChapterMasterySummary[];
  activeTopicKey: string;
  onSelectChapter: (chapter: ChapterMasterySummary, targetTab?: 'notes' | 'mindmap' | 'blurting' | 'quiz') => void;
  onNewChapter: () => void;
  onRemoveChapter: (topicKey: string) => void;
}

const statusLabels: Record<ChapterMasterySummary['status'], string> = {
  mastered: 'Mastered',
  review: 'Needs review',
  in_progress: 'In progress',
  new: 'Saved',
};

export function ChapterLibraryPanel({
  chapters,
  activeTopicKey,
  onSelectChapter,
  onNewChapter,
  onRemoveChapter,
}: Props) {
  if (chapters.length === 0) return null;

  return (
    <section className="panel chapter-library-bar" aria-label="Auto-linked chapter library">
      <div className="chapter-library-head">
        <div>
          <span className="field-label">CHAPTER LIBRARY · AUTO-LINKED</span>
          <p>Switch chapters to load connected Smart Notes, Mind Maps, Blurting, and Quizzes together.</p>
        </div>
        <button type="button" className="secondary-btn" onClick={onNewChapter}>
          <FolderPlus size={14} /> New chapter
        </button>
      </div>

      <div className="chapter-strip" role="list">
        {chapters.slice(0, 8).map(chapter => {
          const isActive = chapter.topicKey === activeTopicKey;
          return (
            <article
              key={chapter.topicKey}
              role="listitem"
              className={`chapter-chip-card ${isActive ? 'active' : ''}`}
            >
              <button
                type="button"
                className="chapter-chip-main"
                onClick={() => onSelectChapter(chapter)}
              >
                <div className="chapter-chip-top">
                  <span className={`mastery-pill ${chapter.status}`}>{statusLabels[chapter.status]}</span>
                  {chapter.masteryPct !== null && (
                    <span className="chapter-pct">{chapter.masteryPct}%</span>
                  )}
                </div>
                <b className="chapter-chip-title">{chapter.title}</b>
                <small className="chapter-chip-meta">
                  {chapter.subject} · Grade {chapter.grade}
                </small>
                <div className="chapter-tool-dots" aria-label="Linked tools">
                  <span className={chapter.hasNotes ? 'ready' : ''} title="Smart Notes">
                    <BookOpen size={11} /> Notes
                  </span>
                  <span className={chapter.hasMindMap ? 'ready' : ''} title="Mind Map">
                    <Network size={11} /> Map
                  </span>
                  <span className={chapter.blurtingCount > 0 ? 'ready' : ''} title="Blurting Recall">
                    <Brain size={11} /> {chapter.blurtingCount}
                  </span>
                  <span className={chapter.quizCount > 0 ? 'ready' : ''} title="Knowledge Quiz">
                    <CheckCircle2 size={11} /> {chapter.quizCount}
                  </span>
                </div>
              </button>
              {chapter.record && (
                <button
                  type="button"
                  className="chapter-remove-btn"
                  aria-label={`Remove ${chapter.title} from chapter library`}
                  onClick={event => {
                    event.stopPropagation();
                    onRemoveChapter(chapter.topicKey);
                  }}
                >
                  <X size={12} />
                </button>
              )}
            </article>
          );
        })}
      </div>
    </section>
  );
}
