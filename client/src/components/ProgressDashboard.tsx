import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Award,
  BookOpen,
  Brain,
  CheckCircle2,
  Flame,
  History,
  LoaderCircle,
  Network,
  RefreshCw,
  Target,
} from 'lucide-react';
import type {
  ChapterMasterySummary,
  ProgressBlurtingItem,
  ProgressQuizItem,
  StudyMasteryOverview,
  WeakConceptItem,
} from '../chapterLibrary';

interface Props {
  overview: StudyMasteryOverview;
  quizzes: ProgressQuizItem[];
  blurting: ProgressBlurtingItem[];
  busy: boolean;
  error: string;
  onRefresh: () => void;
  onOpenChapter: (chapter: ChapterMasterySummary, targetTab: 'notes' | 'mindmap' | 'blurting' | 'quiz') => void;
  onReviewConcept: (item: WeakConceptItem, targetTab: 'notes' | 'blurting' | 'quiz') => void;
}

const statusLabels: Record<ChapterMasterySummary['status'], string> = {
  mastered: 'Mastered',
  review: 'Needs review',
  in_progress: 'In progress',
  new: 'Saved',
};

export function ProgressDashboard({
  overview,
  quizzes,
  blurting,
  busy,
  error,
  onRefresh,
  onOpenChapter,
  onReviewConcept,
}: Props) {
  const [filter, setFilter] = useState<'all' | 'quiz' | 'blurting'>('all');

  const timeline = useMemo(() => {
    const items = [
      ...(filter !== 'blurting'
        ? quizzes.map(item => ({ ...item, sortTime: Date.parse(item.createdAt) || 0 }))
        : []),
      ...(filter !== 'quiz'
        ? blurting.map(item => ({ ...item, sortTime: Date.parse(item.createdAt) || 0 }))
        : []),
    ];
    return items.sort((a, b) => b.sortTime - a.sortTime);
  }, [quizzes, blurting, filter]);

  const hasAnyData = overview.totalChapters > 0 || quizzes.length > 0 || blurting.length > 0;

  return (
    <div className="studio-stack">
      <section className="panel studio-card">
        <div className="panel-heading compact-inline">
          <div className="step-number"><Target size={15} /></div>
          <div>
            <h2>Exam Mastery & Progress Dashboard</h2>
            <p>Track mastery strictly from completed knowledge quizzes and Blurting recall sessions across your auto-linked chapter library.</p>
          </div>
          <button type="button" className="secondary-btn" onClick={onRefresh} disabled={busy}>
            {busy ? <><LoaderCircle size={14} className="spin" /> Refreshing…</> : <><RefreshCw size={14} /> Refresh record</>}
          </button>
        </div>

        {error && <p className="inline-error" role="alert">{error}</p>}

        <div className="kpi-grid">
          <article className="kpi-card">
            <div className="kpi-icon"><BookOpen size={16} /></div>
            <div>
              <span>CHAPTERS LINKED</span>
              <b>{overview.totalChapters}</b>
              <small>{overview.reviewChapters > 0 ? `${overview.reviewChapters} need review` : 'Keep building coverage'}</small>
            </div>
          </article>
          <article className="kpi-card">
            <div className="kpi-icon green"><Award size={16} /></div>
            <div>
              <span>MASTERED (80%+)</span>
              <b>{overview.masteredChapters}</b>
              <small>Verified with zero weak tags</small>
            </div>
          </article>
          <article className="kpi-card">
            <div className="kpi-icon blue"><CheckCircle2 size={16} /></div>
            <div>
              <span>AVG QUIZ SCORE</span>
              <b>{overview.avgQuizPct !== null ? `${overview.avgQuizPct}%` : '—'}</b>
              <small>{quizzes.length} quiz{quizzes.length === 1 ? '' : 'zes'} completed</small>
            </div>
          </article>
          <article className="kpi-card">
            <div className="kpi-icon gold"><Flame size={16} /></div>
            <div>
              <span>STUDY STREAK</span>
              <b>{overview.streakDays} {overview.streakDays === 1 ? 'day' : 'days'}</b>
              <small>{overview.totalSessions} verified session{overview.totalSessions === 1 ? '' : 's'}</small>
            </div>
          </article>
        </div>
      </section>

      {busy && !hasAnyData ? (
        <section className="panel studio-card">
          <div className="studio-empty">
            <LoaderCircle size={24} className="spin" />
            <b>Loading exam progress and review queue…</b>
          </div>
        </section>
      ) : !hasAnyData ? (
        <section className="panel studio-card">
          <div className="studio-empty">
            <History size={28} />
            <b>No learning evidence recorded yet</b>
            <p>Generate Smart Notes to start a chapter, then complete a Knowledge Quiz or Blurting session to unlock mastery scores and your weak-concept review queue.</p>
          </div>
        </section>
      ) : (
        <>
          <section className="panel studio-card" aria-label="Weak-concept review queue">
            <div className="section-head-row">
              <div>
                <h3><AlertTriangle size={16} /> Weak-Concept Review Queue</h3>
                <p>Prioritized from missed quiz questions and low-coverage Blurting sessions. Jump right back in to fix gaps before your exam.</p>
              </div>
              <span className="review-count-badge">
                {overview.weakConceptQueue.length} to review
              </span>
            </div>

            {overview.weakConceptQueue.length === 0 ? (
              <div className="queue-empty-ok">
                <CheckCircle2 size={18} />
                <div>
                  <b>Review queue is clear</b>
                  <p>No weak concepts flagged right now. Take a revision quiz on a chapter to keep your memory sharp.</p>
                </div>
              </div>
            ) : (
              <div className="review-queue-list">
                {overview.weakConceptQueue.map(item => (
                  <article className="review-queue-row" key={item.id}>
                    <div className="review-queue-info">
                      <div className="review-queue-meta">
                        <span className="chapter-tag">{item.chapterTitle}</span>
                        <span className={`source-tag ${item.source}`}>
                          {item.source === 'quiz' ? `Missed ${item.missCount}x` : 'Recall gap'}
                        </span>
                      </div>
                      <b>{item.concept}</b>
                      <small>{item.detail} · Last seen {new Date(item.lastSeenAt).toLocaleDateString()}</small>
                    </div>
                    <div className="review-queue-actions">
                      <button type="button" className="secondary-btn" onClick={() => onReviewConcept(item, 'notes')}>
                        <BookOpen size={13} /> Notes
                      </button>
                      <button type="button" className="secondary-btn" onClick={() => onReviewConcept(item, 'blurting')}>
                        <Brain size={13} /> Recall
                      </button>
                      <button type="button" className="primary-btn" onClick={() => onReviewConcept(item, 'quiz')}>
                        <CheckCircle2 size={13} /> Retest
                      </button>
                    </div>
                  </article>
                ))}
              </div>
            )}
          </section>

          <section className="panel studio-card" aria-label="Chapter mastery overview">
            <div className="section-head-row">
              <div>
                <h3><BookOpen size={16} /> Chapter Mastery Matrix</h3>
                <p>Every chapter links your Smart Notes, Mind Map, Blurting Recall, and Knowledge Quizzes in one place.</p>
              </div>
            </div>

            <div className="chapter-mastery-grid">
              {overview.chapters.map(chapter => (
                <article className="chapter-mastery-card" key={chapter.topicKey}>
                  <div className="chapter-chip-top">
                    <span className={`mastery-pill ${chapter.status}`}>{statusLabels[chapter.status]}</span>
                    <span className="chapter-pct">{chapter.masteryPct !== null ? `${chapter.masteryPct}%` : '—'}</span>
                  </div>
                  <h4>{chapter.title}</h4>
                  <small className="chapter-chip-meta">{chapter.subject} · Grade {chapter.grade}</small>

                  <progress
                    className={`mastery-bar-progress ${chapter.status}`}
                    max={100}
                    value={chapter.masteryPct ?? 0}
                    aria-label={`Mastery ${chapter.masteryPct ?? 0}%`}
                  />

                  <div className="chapter-score-pair">
                    <span>Quiz: <b>{chapter.latestQuizPct !== null ? `${chapter.latestQuizPct}%` : 'Not taken'}</b> ({chapter.quizCount})</span>
                    <span>Recall: <b>{chapter.latestBlurtingPct !== null ? `${chapter.latestBlurtingPct}%` : 'Not done'}</b> ({chapter.blurtingCount})</span>
                  </div>

                  {chapter.weakConcepts.length > 0 && (
                    <p className="chapter-weak-note">Focus: {chapter.weakConcepts.slice(0, 3).join(', ')}</p>
                  )}

                  <div className="chapter-card-actions">
                    <button type="button" className="secondary-btn" onClick={() => onOpenChapter(chapter, 'notes')}>
                      <BookOpen size={13} /> Notes
                    </button>
                    {chapter.hasMindMap && (
                      <button type="button" className="secondary-btn" onClick={() => onOpenChapter(chapter, 'mindmap')}>
                        <Network size={13} /> Map
                      </button>
                    )}
                    <button type="button" className="secondary-btn" onClick={() => onOpenChapter(chapter, 'blurting')}>
                      <Brain size={13} /> Recall
                    </button>
                    <button type="button" className="primary-btn" onClick={() => onOpenChapter(chapter, 'quiz')}>
                      <CheckCircle2 size={13} /> Quiz
                    </button>
                  </div>
                </article>
              ))}
            </div>
          </section>

          <section className="panel studio-card" aria-label="Verified evidence history">
            <div className="section-head-row">
              <div>
                <h3><History size={16} /> Verified Evidence Timeline</h3>
                <p>Chronological record of every completed quiz and active-recall session.</p>
              </div>
              <div className="segmented-control" role="tablist" aria-label="Filter evidence">
                <button type="button" className={filter === 'all' ? 'active' : ''} onClick={() => setFilter('all')}>All</button>
                <button type="button" className={filter === 'quiz' ? 'active' : ''} onClick={() => setFilter('quiz')}>Quizzes</button>
                <button type="button" className={filter === 'blurting' ? 'active' : ''} onClick={() => setFilter('blurting')}>Blurting</button>
              </div>
            </div>

            {timeline.length === 0 ? (
              <p className="muted-copy">No entries match this filter yet.</p>
            ) : (
              <div className="series-list">
                {timeline.map((item, index) => (
                  <article className="series-card" key={`${item.evidenceType}-${item.createdAt}-${index}`}>
                    <div className="timeline-card-head">
                      <span className="pill-tag">{item.evidenceType === 'quiz' ? 'Knowledge quiz' : 'Blurting recall'}</span>
                      <small>{new Date(item.createdAt).toLocaleString()}</small>
                    </div>
                    <h5>{item.topic}</h5>
                    {item.evidenceType === 'quiz' ? (
                      <>
                        <p>Score: <b>{item.score}/{item.total}</b> ({item.total > 0 ? Math.round((item.score / item.total) * 100) : 0}%)</p>
                        {item.weakConcepts.length > 0 && <p className="chapter-weak-note">Review: {item.weakConcepts.join(', ')}</p>}
                      </>
                    ) : (
                      <>
                        <p>Concept coverage: <b>{item.coverageScore}%</b></p>
                        <p>{item.summary}</p>
                      </>
                    )}
                  </article>
                ))}
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
}
