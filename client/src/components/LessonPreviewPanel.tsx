import { useState } from 'react';
import {
  ArrowDownToLine,
  ArrowUpRight,
  BookOpen,
  Check,
  ChevronLeft,
  ChevronRight,
  LoaderCircle,
  MessageCircle,
  Save,
  Sparkles,
} from 'lucide-react';
import type { ExportItem, Format, Lesson, LessonTab } from '../types';
import { AnimationPreview } from './AnimationPreview';
import { ConceptVisualizer } from './ConceptVisualizer';
import { QuizPreview } from './QuizPreview';

interface LessonPreviewPanelProps {
  lesson: Lesson | null;
  subject: string;
  grade: string;
  curriculum: string;
  projectId: string;
  activeTab: LessonTab;
  setActiveTab: (tab: LessonTab) => void;
  activeSlide: number;
  setActiveSlide: (updater: number | ((prev: number) => number)) => void;
  onChangeLesson: (lesson: Lesson) => void;
  onSaveLesson: () => Promise<void>;
  savingLesson: boolean;
  tutorQuestion: string;
  setTutorQuestion: (q: string) => void;
  tutorAnswer: string;
  tutorBusy: boolean;
  onAskTutor: () => Promise<void>;
  exportsList: ExportItem[];
  busy: boolean;
  onExportMore: (formats: Format[]) => Promise<void>;
  onOpenExports: () => void;
}

export function LessonPreviewPanel({
  lesson,
  subject,
  grade,
  curriculum,
  projectId,
  activeTab,
  setActiveTab,
  activeSlide,
  setActiveSlide,
  onChangeLesson,
  onSaveLesson,
  savingLesson,
  tutorQuestion,
  setTutorQuestion,
  tutorAnswer,
  tutorBusy,
  onAskTutor,
  exportsList,
  busy,
  onExportMore,
  onOpenExports,
}: LessonPreviewPanelProps) {
  const [editError, setEditError] = useState('');

  const slideCount = lesson?.slides.length || 0;
  const safeSlideIndex = Math.min(activeSlide, Math.max(0, slideCount - 1));
  const currentSlide = lesson?.slides[safeSlideIndex];

  const handleSave = async () => {
    if (!lesson) return;
    if (!lesson.title.trim() || !lesson.overview.trim()) {
      setEditError('Lesson title and overview cannot be empty.');
      return;
    }
    const emptySlideIndex = lesson.slides.findIndex(
      (s) => !s.title.trim() || s.bullets.length === 0,
    );
    if (emptySlideIndex !== -1) {
      setEditError(`Slide ${emptySlideIndex + 1} needs a title and at least one bullet point.`);
      return;
    }
    setEditError('');
    await onSaveLesson();
  };

  const completedForProject = exportsList.filter(
    (x) => x.status === 'complete' && x.project_id === projectId,
  ).length;

  return (
    <section className="lesson-panel panel">
      <div className="panel-heading compact">
        <div className="step-number">02</div>
        <div>
          <h2>Lesson preview</h2>
          <p>{lesson ? 'Preview, animate, edit and export.' : 'Your generated content will appear here.'}</p>
        </div>
      </div>

      {!lesson ? (
        <div className="preview-empty">
          <div className="empty-art">
            <div className="art-ring ring-a" />
            <div className="art-ring ring-b" />
            <div className="art-book">
              <BookOpen size={31} />
              <span className="art-spark">✦</span>
            </div>
          </div>
          <b>A lesson worth leaning into.</b>
          <p>
            We’ll organize explanations, interactive concept maps, slides, and short-film scenes into one editable workspace.
          </p>
          <div className="preview-features">
            <span>
              <Check size={14} /> Grounded in your material
            </span>
            <span>
              <Check size={14} /> Interactive animations &amp; quiz
            </span>
            <span>
              <Check size={14} /> Ready-to-use downloads
            </span>
          </div>
        </div>
      ) : (
        <>
          <div className="lesson-tabs" role="tablist" aria-label="Lesson workspace tabs">
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'preview'}
              className={activeTab === 'preview' ? 'selected' : ''}
              onClick={() => setActiveTab('preview')}
            >
              Preview
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'edit'}
              className={activeTab === 'edit' ? 'selected' : ''}
              onClick={() => setActiveTab('edit')}
            >
              Edit
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'tutor'}
              className={activeTab === 'tutor' ? 'selected' : ''}
              onClick={() => setActiveTab('tutor')}
            >
              <MessageCircle size={13} /> Ask Tutor
            </button>
          </div>

          {activeTab === 'preview' && (
            <div className="lesson-preview-content">
              <div className="lesson-meta">
                <span>{subject || 'Lesson'}</span>
                <span>Grade {grade || '—'}</span>
                <span>{curriculum || 'Board'}</span>
              </div>
              <h3>{lesson.title}</h3>
              <p className="overview-text">{lesson.overview}</p>

              <ConceptVisualizer
                lessonTitle={lesson.title}
                keyConcepts={lesson.keyConcepts}
                slides={lesson.slides}
                activeSlide={safeSlideIndex}
                onSelectSlide={(idx) => setActiveSlide(idx)}
              />

              {currentSlide && (
                <div className="slide-card">
                  <div className="slide-topline">
                    <span>
                      SLIDE {safeSlideIndex + 1} / {lesson.slides.length}
                    </span>
                    <div className="slide-nav-btns">
                      <button
                        type="button"
                        className="icon-btn mini"
                        disabled={safeSlideIndex === 0}
                        onClick={() => setActiveSlide((x) => Math.max(0, x - 1))}
                        aria-label="Previous slide"
                      >
                        <ChevronLeft size={16} />
                      </button>
                      <button
                        type="button"
                        className="icon-btn mini"
                        disabled={safeSlideIndex === lesson.slides.length - 1}
                        onClick={() =>
                          setActiveSlide((x) => Math.min(lesson.slides.length - 1, x + 1))
                        }
                        aria-label="Next slide"
                      >
                        <ChevronRight size={16} />
                      </button>
                    </div>
                  </div>
                  <h4>{currentSlide.title}</h4>
                  <ul>
                    {currentSlide.bullets.map((b, i) => (
                      <li key={i}>{b}</li>
                    ))}
                  </ul>
                  {currentSlide.speakerNotes && (
                    <div className="speaker-notes">
                      <b>Speaker notes:</b> {currentSlide.speakerNotes}
                    </div>
                  )}
                  <div className="slide-visual">
                    <div className="visual-node gold-node" />
                    <span className="visual-arrow" />
                    <div className="visual-node">{currentSlide.visual || currentSlide.title}</div>
                    <span className="visual-arrow" />
                    <div className="visual-node">
                      {lesson.slides[safeSlideIndex + 1]?.title || 'Knowledge check'}
                    </div>
                  </div>
                </div>
              )}

              {lesson.scenes.length > 0 && (
                <AnimationPreview scenes={lesson.scenes} lessonTitle={lesson.title} />
              )}

              {lesson.quiz.length > 0 && <QuizPreview quiz={lesson.quiz} />}

              {lesson.sources.length > 0 && (
                <div className="sources-box">
                  <span className="field-label">SOURCES CITED</span>
                  <div className="source-pills">
                    {lesson.sources.map((src, idx) => (
                      <span key={`${src.label}-${idx}`} className="source-pill">
                        {src.label}
                        {src.page ? ` · p. ${src.page}` : ''}
                      </span>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {activeTab === 'edit' && (
            <div className="edit-pane">
              {editError && (
                <p className="inline-error edit-error" role="alert">
                  {editError}
                </p>
              )}
              <label className="field-label" htmlFor="edit-title">
                LESSON TITLE
              </label>
              <input
                id="edit-title"
                className="edit-input"
                value={lesson.title}
                maxLength={160}
                onChange={(e) => onChangeLesson({ ...lesson, title: e.target.value })}
              />

              <label className="field-label" htmlFor="edit-overview">
                LESSON OVERVIEW
              </label>
              <textarea
                id="edit-overview"
                value={lesson.overview}
                maxLength={2400}
                onChange={(e) => onChangeLesson({ ...lesson, overview: e.target.value })}
              />

              <div className="edit-slides">
                {lesson.slides.map((slide, i) => (
                  <div className="edit-slide-block" key={i}>
                    <label className="field-label" htmlFor={`slide-title-${i}`}>
                      SLIDE {i + 1} TITLE
                    </label>
                    <input
                      id={`slide-title-${i}`}
                      className="edit-input"
                      value={slide.title}
                      maxLength={140}
                      onChange={(e) =>
                        onChangeLesson({
                          ...lesson,
                          slides: lesson.slides.map((s, n) =>
                            n === i ? { ...s, title: e.target.value } : s,
                          ),
                        })
                      }
                    />
                    <label className="field-label" htmlFor={`slide-${i}`}>
                      SLIDE {i + 1} BULLETS (ONE PER LINE)
                    </label>
                    <textarea
                      id={`slide-${i}`}
                      value={slide.bullets.join('\n')}
                      onChange={(e) => {
                        const bullets = e.target.value
                          .split('\n')
                          .map((line) => line.trim())
                          .filter(Boolean);
                        onChangeLesson({
                          ...lesson,
                          slides: lesson.slides.map((s, n) =>
                            n === i ? { ...s, bullets: bullets.slice(0, 7) } : s,
                          ),
                        });
                      }}
                    />
                  </div>
                ))}
              </div>
              <button
                type="button"
                className="secondary-btn full"
                disabled={savingLesson}
                onClick={() => void handleSave()}
              >
                {savingLesson ? (
                  <>
                    <LoaderCircle className="spin" size={15} /> Saving edits…
                  </>
                ) : (
                  <>
                    <Save size={15} /> Save lesson edits
                  </>
                )}
              </button>
            </div>
          )}

          {activeTab === 'tutor' && (
            <div className="tutor-pane">
              <div className="tutor-intro">
                <div className="tutor-avatar">
                  <Sparkles size={18} />
                </div>
                <div>
                  <b>Ask about this lesson</b>
                  <p>
                    Answers use the generated lesson and your uploaded sources. Missing source facts are labeled.
                  </p>
                </div>
              </div>
              <label className="visually-hidden" htmlFor="tutor-question">
                Ask a question
              </label>
              <textarea
                id="tutor-question"
                value={tutorQuestion}
                maxLength={1000}
                onChange={(e) => setTutorQuestion(e.target.value)}
                placeholder="Why does this step happen?"
                rows={3}
              />
              <button
                type="button"
                className="secondary-btn full"
                disabled={tutorBusy || tutorQuestion.trim().length < 3}
                onClick={() => void onAskTutor()}
              >
                {tutorBusy ? (
                  <>
                    <LoaderCircle className="spin" size={15} /> Asking…
                  </>
                ) : (
                  <>
                    Ask the tutor <ArrowUpRight size={15} />
                  </>
                )}
              </button>
              {tutorAnswer && (
                <div className="tutor-answer">
                  <b>StudyStein Tutor</b>
                  <p>{tutorAnswer}</p>
                </div>
              )}
            </div>
          )}

          <div className="export-quick">
            <div>
              <span className="field-label">DOWNLOAD THIS LESSON</span>
              <small>{completedForProject} validated export(s)</small>
            </div>
            <button
              type="button"
              className="secondary-btn"
              disabled={busy}
              onClick={() => void onExportMore(['pptx', 'pdf'])}
            >
              <ArrowDownToLine size={16} /> PPTX + PDF
            </button>
            <button
              type="button"
              className="icon-btn"
              aria-label="Open export history"
              onClick={onOpenExports}
            >
              <ArrowUpRight size={16} />
            </button>
          </div>
        </>
      )}
    </section>
  );
}
