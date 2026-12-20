import { useState, type ChangeEvent } from 'react';
import {
  AlertCircle,
  ArrowDownToLine,
  ArrowUpRight,
  Atom,
  BookOpen,
  Check,
  ClipboardList,
  FileText,
  Film,
  GraduationCap,
  HeartPulse,
  LoaderCircle,
  Mail,
  MessageCircle,
  Network,
  Presentation,
  Search,
  ShieldCheck,
  Sparkles,
  UploadCloud,
  Volume2,
  WandSparkles,
  X,
  Youtube,
} from 'lucide-react';
import { api, apiBlob } from '../api';
import type {
  ExportItem,
  ExplorerScene,
  Format,
  Lesson,
  Material,
  SimulationSpec,
  TeacherAssessment,
  YoutubeVideo,
} from '../types';
import { AnimationStudio } from './AnimationStudio';
import { AnatomyStudio } from './AnatomyStudio';
import { DiagramStudio } from './DiagramStudio';
import { PhysicsStudio } from './PhysicsStudio';
import { VoiceStudio } from './VoiceStudio';

type TeacherSubTab = 'lesson' | 'quiz' | 'voice' | 'diagrams' | 'animations' | 'anatomy' | 'physics';

const formatLabels: Record<Format, string> = {
  pptx: 'Editable PowerPoint',
  'animated-pptx': 'Animated PowerPoint',
  pdf: 'Lesson PDF',
  docx: 'Teacher handout (DOCX)',
  mp4: 'Short film (MP4)',
  'interactive-zip': 'Interactive film (ZIP)',
};

const formatIcons: Record<Format, typeof FileText> = {
  pptx: Presentation,
  'animated-pptx': Presentation,
  pdf: FileText,
  docx: FileText,
  mp4: Film,
  'interactive-zip': Film,
};

interface Props {
  topic: string;
  setTopic: (v: string) => void;
  subject: string;
  setSubject: (v: string) => void;
  grade: string;
  setGrade: (v: string) => void;
  curriculum: string;
  setCurriculum: (v: string) => void;
  prompt: string;
  setPrompt: (v: string) => void;
  outputs: Format[];
  toggleFormat: (f: Format) => void;
  projectId: string;
  materials: Material[];
  pastedText: string;
  setPastedText: (v: string) => void;
  uploadBusy: boolean;
  uploadError: string;
  onFileChange: (e: ChangeEvent<HTMLInputElement>) => void;
  removeMaterial: (id: string) => Promise<void>;
  busy: boolean;
  busyLabel: string;
  generate: () => Promise<void>;
  lesson: Lesson | null;
  setLesson: (l: Lesson) => void;
  saveLesson: () => Promise<void>;
  exportMore: (formats: Format[]) => Promise<void>;
  exportsList: ExportItem[];
  onOpenExports: () => void;
  onError: (msg: string) => void;
  onNotice: (msg: string) => void;
}

export function TeacherWorkspace(props: Props) {
  const {
    topic,
    setTopic,
    subject,
    setSubject,
    grade,
    setGrade,
    curriculum,
    setCurriculum,
    prompt,
    setPrompt,
    outputs,
    toggleFormat,
    projectId,
    materials,
    pastedText,
    setPastedText,
    uploadBusy,
    uploadError,
    onFileChange,
    removeMaterial,
    busy,
    busyLabel,
    generate,
    lesson,
    setLesson,
    saveLesson,
    exportMore,
    exportsList,
    onOpenExports,
    onError,
    onNotice,
  } = props;

  const [subTab, setSubTab] = useState<TeacherSubTab>('lesson');
  const [activeTab, setActiveTab] = useState<'preview' | 'edit' | 'tutor'>('preview');
  const [activeSlide, setActiveSlide] = useState(0);
  const [explorerScene, setExplorerScene] = useState<ExplorerScene | null>(null);
  const [simulationSpec, setSimulationSpec] = useState<SimulationSpec | null>(null);
  const studioContext = [
    pastedText,
    ...materials.map(material => material.text || material.extracted_text || ''),
    lesson?.overview || '',
    ...(lesson?.keyConcepts || []).map(concept => `${concept.term}: ${concept.explanation}`),
  ].filter(Boolean).join('\n\n').slice(0, 28000);

  // YouTube Video Discovery
  const [searchQuery, setSearchQuery] = useState('');
  const [videos, setVideos] = useState<YoutubeVideo[]>([]);
  const [videoBusy, setVideoBusy] = useState(false);
  const [videoError, setVideoError] = useState('');

  // Teacher Lesson Tutor
  const [tutorQuestion, setTutorQuestion] = useState('');
  const [tutorAnswer, setTutorAnswer] = useState('');
  const [tutorBusy, setTutorBusy] = useState(false);

  // Teacher Quiz / Assessment Creator
  const [quizDifficulty, setQuizDifficulty] = useState<'easy' | 'moderate' | 'difficult' | 'mixed'>('mixed');
  const [quizCount, setQuizCount] = useState(10);
  const [quizTypes, setQuizTypes] = useState<Array<'mcq' | 'assertion_reason' | 'conceptual' | 'application' | 'short_answer'>>([
    'mcq',
    'assertion_reason',
    'conceptual',
    'application',
  ]);
  const [assessment, setAssessment] = useState<TeacherAssessment | null>(null);
  const [quizBusy, setQuizBusy] = useState(false);
  const [quizExportBusy, setQuizExportBusy] = useState(false);

  // Optional Resend Email Share
  const [shareEmail, setShareEmail] = useState('');
  const [shareBusy, setShareBusy] = useState(false);

  const currentSlide = lesson?.slides[Math.min(activeSlide, Math.max(0, (lesson?.slides.length || 1) - 1))];
  const combinedSourceText = [
    pastedText.trim(),
    ...materials.map(m => m.text || m.extracted_text || ''),
    lesson ? `${lesson.overview}\n${lesson.keyConcepts.map(c => `${c.term}: ${c.explanation}`).join('\n')}` : '',
  ]
    .filter(Boolean)
    .join('\n\n');

  const searchYoutube = async () => {
    if (searchQuery.trim().length < 2) return;
    setVideoBusy(true);
    setVideoError('');
    try {
      const result = await api<{ videos: YoutubeVideo[] }>('/api/youtube?q=' + encodeURIComponent(searchQuery));
      setVideos(result.videos);
    } catch (e) {
      setVideoError(e instanceof Error ? e.message : 'Video search failed.');
    } finally {
      setVideoBusy(false);
    }
  };

  const askTutor = async () => {
    if (!projectId || tutorQuestion.trim().length < 3) return;
    setTutorBusy(true);
    setTutorAnswer('');
    onError('');
    try {
      const result = await api<{ text: string; groundedOn: string[]; mode: string }>('/api/tutor', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ projectId, question: tutorQuestion }),
      });
      setTutorAnswer(`${result.text}\n\nBasis: ${result.mode}${result.groundedOn.length ? ` (${result.groundedOn.join(', ')})` : ''}`);
    } catch (e) {
      onError(e instanceof Error ? e.message : 'Tutor response failed.');
    } finally {
      setTutorBusy(false);
    }
  };

  const toggleQuizType = (t: 'mcq' | 'assertion_reason' | 'conceptual' | 'application' | 'short_answer') => {
    setQuizTypes(prev => (prev.includes(t) ? (prev.length > 1 ? prev.filter(x => x !== t) : prev) : [...prev, t]));
  };

  const generateAssessment = async () => {
    const t = topic.trim() || lesson?.title || '';
    if (t.length < 2) {
      onError('Enter a lesson topic before creating a classroom assessment.');
      return;
    }
    setQuizBusy(true);
    onError('');
    try {
      const res = await api<{ assessment: TeacherAssessment; provider: string }>('/api/teacher/quiz', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          topic: t,
          subject,
          grade,
          difficulty: quizDifficulty,
          questionCount: quizCount,
          questionTypes: quizTypes,
          sourceText: combinedSourceText,
        }),
      });
      setAssessment(res.assessment);
      onNotice(`Generated ${res.assessment.questions.length}-question assessment via ${res.provider}.`);
    } catch (e) {
      onError(e instanceof Error ? e.message : 'Teacher assessment generation failed.');
    } finally {
      setQuizBusy(false);
    }
  };

  const exportAssessment = async (format: 'pdf' | 'docx') => {
    if (!assessment) return;
    setQuizExportBusy(true);
    onError('');
    try {
      const blob = await apiBlob('/api/teacher/quiz/export', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ format, assessment }),
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `studystein-assessment.${format}`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (e) {
      onError(e instanceof Error ? e.message : 'Assessment export failed.');
    } finally {
      setQuizExportBusy(false);
    }
  };

  const sendShareEmail = async (subjectTitle: string, textBody: string) => {
    if (!shareEmail.trim()) {
      onError('Enter a recipient email address first.');
      return;
    }
    setShareBusy(true);
    onError('');
    try {
      await api('/api/share/email', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          to: shareEmail.trim(),
          subject: `StudyStein: ${subjectTitle}`,
          contentText: textBody,
        }),
      });
      onNotice(`Shared "${subjectTitle}" to ${shareEmail.trim()} via Resend.`);
    } catch (e) {
      onError(e instanceof Error ? e.message : 'Email delivery failed.');
    } finally {
      setShareBusy(false);
    }
  };

  const subTabs: Array<{ id: TeacherSubTab; label: string; icon: typeof WandSparkles }> = [
    { id: 'lesson', label: 'Lesson & PPT Studio', icon: WandSparkles },
    { id: 'quiz', label: 'Quiz & Assessment Creator', icon: ClipboardList },
    { id: 'voice', label: 'AI Voice Studio', icon: Volume2 },
    { id: 'diagrams', label: 'Diagrams & Visuals', icon: Network },
    { id: 'animations', label: 'Explainer Animations', icon: Film },
    { id: 'anatomy', label: '3D Explorer', icon: HeartPulse },
    { id: 'physics', label: 'Physics Lab', icon: Atom },
  ];

  return (
    <div className="workspace-stack">
      <section className="welcome-row">
        <div>
          <div className="eyebrow"><Sparkles size={14} /> YOUR TEACHING STUDIO</div>
          <h1>Make a lesson <span>come alive.</span></h1>
          <p>One topic, your materials, one prompt. StudyStein turns it into teachable content you can edit and take with you.</p>
        </div>
        <div className="welcome-badge">
          <div className="badge-icon"><GraduationCap size={21} /></div>
          <div><b>Built for teachers</b><span>Grades 7–12 · CBSE & State Boards</span></div>
        </div>
      </section>

      <nav className="studio-tab-bar" aria-label="Teacher studio tools">
        {subTabs.map(t => (
          <button
            key={t.id}
            type="button"
            className={`studio-tab-btn ${subTab === t.id ? 'active' : ''}`}
            onClick={() => setSubTab(t.id)}
          >
            <t.icon size={15} />
            <span>{t.label}</span>
          </button>
        ))}
      </nav>

      {subTab === 'lesson' && (
        <div className="create-grid">
          <section className="composer panel">
            <div className="panel-heading">
              <div className="step-number">01</div>
              <div><h2>Build your lesson</h2><p>Start with a topic, your textbook, or both.</p></div>
            </div>
            <label className="field-label" htmlFor="topic">TOPIC <span>Optional when you upload a chapter</span></label>
            <div className="topic-input-wrap">
              <BookOpen size={18} />
              <input id="topic" value={topic} maxLength={160} onChange={e => setTopic(e.target.value)} placeholder="e.g. How photosynthesis works" />
              <span className="optional-chip">Start here</span>
            </div>
            <div className="two-col-fields">
              <div>
                <label className="field-label" htmlFor="subject">SUBJECT</label>
                <select id="subject" value={subject} onChange={e => setSubject(e.target.value)}>
                  <option>Science</option>
                  <option>Mathematics</option>
                  <option>Social Science</option>
                  <option>English</option>
                  <option>Computer Science</option>
                  <option>Other</option>
                </select>
              </div>
              <div>
                <label className="field-label" htmlFor="grade">GRADE</label>
                <select id="grade" value={grade} onChange={e => setGrade(e.target.value)}>
                  {Array.from({ length: 6 }, (_, i) => <option key={i}>{i + 7}</option>)}
                </select>
              </div>
              <div className="curriculum-field">
                <label className="field-label" htmlFor="curriculum">CURRICULUM</label>
                <select id="curriculum" value={curriculum} onChange={e => setCurriculum(e.target.value)}>
                  <option>CBSE</option>
                  <option>ICSE</option>
                  <option>State Board</option>
                  <option>Other</option>
                </select>
              </div>
            </div>
            <div className="upload-zone">
              <input id="materials" className="visually-hidden" type="file" multiple accept=".pdf,.docx,.pptx,.jpg,.jpeg,.png" onChange={onFileChange} />
              <label htmlFor="materials" className={`upload-label ${uploadBusy ? 'upload-disabled' : ''}`}>
                <span className="upload-icon"><UploadCloud size={20} /></span>
                <span>
                  <b>{uploadBusy ? 'Extracting your materials…' : 'Add textbook or lesson material'}</b>
                  <small>PDF, DOCX, PPTX, JPG or PNG · up to 20 MB each</small>
                </span>
                <span className="browse-btn">Browse files</span>
              </label>
              {uploadError && <p className="inline-error">{uploadError}</p>}
              {materials.length > 0 && (
                <div className="material-list">
                  {materials.map(file => (
                    <div className="material-row" key={file.id}>
                      <FileText size={16} />
                      <span>
                        <b>{file.name || file.original_name}</b>
                        <small>{file.method || file.extraction_method} · {file.pages || file.page_count || 1} {((file.pages || file.page_count) === 1) ? 'page/slide' : 'pages/slides'}</small>
                      </span>
                      <button className="icon-btn" aria-label={`Delete uploaded material ${file.name || file.original_name}`} onClick={() => void removeMaterial(file.id)}>
                        <X size={15} />
                      </button>
                      <details className="material-preview">
                        <summary>Preview extracted text</summary>
                        <pre>{file.text || file.extracted_text}</pre>
                      </details>
                    </div>
                  ))}
                </div>
              )}
              <details className="paste-panel">
                <summary>Or paste source text</summary>
                <label className="visually-hidden" htmlFor="pasted-source">Paste lesson source material</label>
                <textarea id="pasted-source" value={pastedText} maxLength={30000} onChange={e => setPastedText(e.target.value)} placeholder="Paste a short excerpt, notes, or a lesson passage…" />
                <div className="paste-hint">{pastedText.length.toLocaleString()} / 30,000 characters · used only for this generation</div>
              </details>
            </div>
            <label className="field-label prompt-label" htmlFor="prompt">ONE SIMPLE PROMPT <span>Tell us what learners should understand</span></label>
            <textarea id="prompt" className="prompt-box" rows={4} maxLength={2400} value={prompt} onChange={e => setPrompt(e.target.value)} placeholder="Create a clear, engaging lesson that explains the main ideas…" />
            <div className="prompt-footer"><span>One prompt can create multiple outputs.</span><span>{prompt.length}/2400</span></div>
            <div className="outputs-head">
              <div><span className="field-label">CHOOSE OUTPUTS</span><p>Select one or several. Every format is a real file.</p></div>
              <span className="selection-count">{outputs.length} selected</span>
            </div>
            <div className="output-grid">
              {(Object.keys(formatLabels) as Format[]).map(format => {
                const OutputIcon = formatIcons[format];
                return (
                  <button
                    type="button"
                    key={format}
                    className={`output-option ${outputs.includes(format) ? 'checked' : ''}`}
                    aria-pressed={outputs.includes(format)}
                    onClick={() => toggleFormat(format)}
                  >
                    <span className="output-icon"><OutputIcon size={18} /></span>
                    <span>{formatLabels[format]}</span>
                    <span className="check-box">{outputs.includes(format) && <Check size={13} />}</span>
                  </button>
                );
              })}
            </div>
            <div className="composer-actions">
              <p><span className="secure-dot" /> Generated files are saved locally or in configured cloud storage.</p>
              <button
                className="primary-btn generate-btn"
                onClick={() => void generate()}
                disabled={busy || (!topic.trim() && !materials.length && !pastedText.trim())}
              >
                {busy ? <><LoaderCircle className="spin" size={18} />{busyLabel || 'Working…'}</> : <><WandSparkles size={18} /> Generate lesson <ArrowUpRight size={15} /></>}
              </button>
            </div>
          </section>

          <aside className="right-column">
            <section className="lesson-panel panel">
              <div className="panel-heading compact">
                <div className="step-number">02</div>
                <div><h2>Lesson preview</h2><p>{lesson ? 'Edit, refine and export.' : 'Your generated content will appear here.'}</p></div>
              </div>
              {!lesson ? (
                <div className="preview-empty">
                  <div className="empty-art"><div className="art-ring ring-a" /><div className="art-ring ring-b" /><div className="art-book"><BookOpen size={31} /><span className="art-spark">✦</span></div></div>
                  <b>A lesson worth leaning into.</b>
                  <p>We’ll organize explanations, slides, and scenes into one editable workspace.</p>
                  <div className="preview-features">
                    <span><Check size={14} />Grounded in your material</span>
                    <span><Check size={14} />Ready-to-use downloads</span>
                  </div>
                </div>
              ) : (
                <>
                  <div className="lesson-tabs">
                    <button className={activeTab === 'preview' ? 'selected' : ''} onClick={() => setActiveTab('preview')}>Preview</button>
                    <button className={activeTab === 'edit' ? 'selected' : ''} onClick={() => setActiveTab('edit')}>Edit</button>
                    <button className={activeTab === 'tutor' ? 'selected' : ''} onClick={() => setActiveTab('tutor')}><MessageCircle size={13} /> Ask Tutor</button>
                  </div>
                  {activeTab === 'preview' && (
                    <div className="lesson-preview-content">
                      <div className="lesson-meta"><span>{subject || 'Lesson'}</span><span>Grade {grade || '—'}</span><span>{curriculum || 'Board'}</span></div>
                      <h3>{lesson.title}</h3>
                      <p className="overview-text">{lesson.overview}</p>
                      <div className="concepts-row">
                        <span className="field-label">KEY IDEAS</span>
                        <div className="concept-tags">{lesson.keyConcepts.slice(0, 4).map(c => <span key={c.term}>{c.term}</span>)}</div>
                      </div>
                      {currentSlide && (
                        <div className="slide-card">
                          <div className="slide-topline">
                            <span>SLIDE {activeSlide + 1} / {lesson.slides.length}</span>
                            <div>
                              <button className="icon-btn mini" onClick={() => setActiveSlide(x => Math.max(0, x - 1))} aria-label="Previous slide">‹</button>
                              <button className="icon-btn mini" onClick={() => setActiveSlide(x => Math.min(lesson.slides.length - 1, x + 1))} aria-label="Next slide">›</button>
                            </div>
                          </div>
                          <h4>{currentSlide.title}</h4>
                          <ul>{currentSlide.bullets.slice(0, 4).map((b, i) => <li key={i}>{b}</li>)}</ul>
                          <div className="slide-visual">
                            <div className="visual-node gold-node" />
                            <span className="visual-arrow" />
                            <div className="visual-node">{currentSlide.visual || currentSlide.title}</div>
                            <span className="visual-arrow" />
                            <div className="visual-node">Next idea</div>
                          </div>
                        </div>
                      )}
                      {lesson.scenes.length > 0 && (
                        <div className="scene-strip">
                          <div className="field-label">SHORT-FILM STORYBOARD <span>{lesson.scenes.length} scenes</span></div>
                          {lesson.scenes.slice(0, 3).map((s, i) => (
                            <div className="scene-row" key={`${s.title}-${i}`}>
                              <span>{String(i + 1).padStart(2, '0')}</span>
                              <div><b>{s.title}</b><small>{s.visual}</small></div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                  {activeTab === 'edit' && (
                    <div className="edit-pane">
                      <label className="field-label" htmlFor="edit-overview">LESSON OVERVIEW</label>
                      <textarea id="edit-overview" value={lesson.overview} onChange={e => setLesson({ ...lesson, overview: e.target.value })} />
                      <div className="edit-slides">
                        {lesson.slides.map((slide, i) => (
                          <div key={i}>
                            <label className="field-label" htmlFor={`slide-${i}`}>SLIDE {i + 1} — {slide.title}</label>
                            <textarea
                              id={`slide-${i}`}
                              value={slide.bullets.join('\n')}
                              onChange={e => setLesson({
                                ...lesson,
                                slides: lesson.slides.map((s, n) => (n === i ? { ...s, bullets: e.target.value.split('\n').filter(Boolean) } : s)),
                              })}
                            />
                          </div>
                        ))}
                      </div>
                      <button className="secondary-btn full" onClick={() => void saveLesson()}>Save lesson edits</button>
                    </div>
                  )}
                  {activeTab === 'tutor' && (
                    <div className="tutor-pane">
                      <div className="tutor-intro">
                        <div className="tutor-avatar"><Sparkles size={18} /></div>
                        <div><b>Ask about this lesson</b><p>Answers use the generated lesson and your uploaded sources. Missing source facts are labeled.</p></div>
                      </div>
                      <label className="visually-hidden" htmlFor="tutor-question">Ask a question</label>
                      <textarea id="tutor-question" value={tutorQuestion} onChange={e => setTutorQuestion(e.target.value)} placeholder="Why does this step happen?" rows={3} />
                      <button className="secondary-btn full" disabled={tutorBusy || tutorQuestion.trim().length < 3} onClick={() => void askTutor()}>
                        {tutorBusy ? <><LoaderCircle className="spin" size={15} /> Asking…</> : <>Ask the tutor <ArrowUpRight size={15} /></>}
                      </button>
                      {tutorAnswer && <div className="tutor-answer"><b>StudyStein Tutor</b><p>{tutorAnswer}</p></div>}
                    </div>
                  )}
                  <div className="export-quick">
                    <div>
                      <span className="field-label">DOWNLOAD THIS LESSON</span>
                      <small>{exportsList.filter(x => x.status === 'complete' && x.project_id === projectId).length} validated export(s)</small>
                    </div>
                    <button className="secondary-btn" disabled={busy} onClick={() => void exportMore(['pptx', 'pdf'])}>
                      <ArrowDownToLine size={16} /> PPTX + PDF
                    </button>
                    <button className="icon-btn" aria-label="Open export history" onClick={onOpenExports}>
                      <ArrowUpRight size={16} />
                    </button>
                  </div>
                </>
              )}
            </section>

            <section className="youtube-panel panel">
              <div className="side-section-head">
                <div className="yt-icon"><Youtube size={17} /></div>
                <div><h2>Video discovery</h2><p>Find existing educational videos.</p></div>
                <span className="official-tag">OFFICIAL API</span>
              </div>
              <div className="search-row">
                <label className="visually-hidden" htmlFor="video-search">Search educational videos</label>
                <input
                  id="video-search"
                  value={searchQuery}
                  onChange={e => setSearchQuery(e.target.value)}
                  onKeyDown={e => {
                    if (e.key === 'Enter') void searchYoutube();
                  }}
                  placeholder="Search a topic…"
                />
                <button aria-label="Search YouTube" disabled={videoBusy || searchQuery.trim().length < 2} onClick={() => void searchYoutube()}>
                  {videoBusy ? <LoaderCircle className="spin" size={17} /> : <Search size={17} />}
                </button>
              </div>
              {videoError && <p className="inline-error">{videoError}</p>}
              {videos.length > 0 && (
                <div className="video-list">
                  {videos.map(video => (
                    <a key={video.id} className="video-result" href={video.url} target="_blank" rel="noreferrer">
                      <img src={video.thumbnail} alt="" />
                      <span><b>{video.title}</b><small>{video.channel}</small></span>
                      <ArrowUpRight size={14} />
                    </a>
                  ))}
                </div>
              )}
              <div className="yt-note"><ShieldCheck size={13} /> Real results only · no invented links</div>
            </section>
          </aside>
        </div>
      )}

      {subTab === 'quiz' && (
        <div className="panel studio-card">
          <div className="panel-heading compact-inline">
            <div className="step-number"><ClipboardList size={15} /></div>
            <div>
              <h2>Teacher Quiz & Assessment Creator</h2>
              <p>Create classroom tests with difficulty selection, mixed question types, answer keys, marks, and PDF/DOCX export.</p>
            </div>
          </div>

          <div className="studio-form-grid">
            <div>
              <label className="field-label" htmlFor="tq-topic">ASSESSMENT TOPIC</label>
              <input id="tq-topic" className="studio-input" value={topic} onChange={e => setTopic(e.target.value)} placeholder="e.g. Force and Laws of Motion" />
            </div>
            <div>
              <label className="field-label" htmlFor="tq-difficulty">DIFFICULTY</label>
              <select id="tq-difficulty" className="studio-select" value={quizDifficulty} onChange={e => setQuizDifficulty(e.target.value as typeof quizDifficulty)}>
                <option value="easy">Easy</option>
                <option value="moderate">Moderate</option>
                <option value="difficult">Difficult</option>
                <option value="mixed">Mixed</option>
              </select>
            </div>
            <div>
              <label className="field-label" htmlFor="tq-count">QUESTION COUNT (DEFAULT 10)</label>
              <input
                id="tq-count"
                type="number"
                min={1}
                max={30}
                className="studio-input"
                value={quizCount}
                onChange={e => setQuizCount(Math.min(30, Math.max(1, Number(e.target.value) || 10)))}
              />
            </div>
          </div>

          <div className="notes-section">
            <span className="field-label">QUESTION TYPES</span>
            <div className="heading-check-grid">
              {([
                ['mcq', 'MCQ'],
                ['assertion_reason', 'Assertion-Reason'],
                ['conceptual', 'Conceptual'],
                ['application', 'Application'],
                ['short_answer', 'Short Answer'],
              ] as const).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  className={`heading-chip ${quizTypes.includes(id) ? 'checked' : ''}`}
                  onClick={() => toggleQuizType(id)}
                >
                  {quizTypes.includes(id) && <Check size={12} />} {label}
                </button>
              ))}
            </div>
          </div>

          <div className="studio-btn-group">
            <button type="button" className="primary-btn" onClick={() => void generateAssessment()} disabled={quizBusy}>
              {quizBusy ? <><LoaderCircle size={15} className="spin" /> Generating {quizCount} Questions…</> : <><Sparkles size={15} /> Generate Assessment</>}
            </button>
            {assessment && (
              <>
                <button type="button" className="secondary-btn" onClick={() => void exportAssessment('pdf')} disabled={quizExportBusy}>
                  <ArrowDownToLine size={14} /> Export PDF (with Key)
                </button>
                <button type="button" className="secondary-btn" onClick={() => void exportAssessment('docx')} disabled={quizExportBusy}>
                  <ArrowDownToLine size={14} /> Export DOCX
                </button>
              </>
            )}
          </div>

          {assessment && (
            <div className="quiz-stage">
              <div className="quiz-meta-banner">
                <b>{assessment.title}</b>
                <span className="pill-tag">Difficulty: {assessment.difficulty} · {assessment.totalMarks} marks · {assessment.questions.length} questions</span>
              </div>

              {assessment.questions.map((q, idx) => (
                <div key={q.id} className="question-card">
                  <div className="question-top">
                    <span>Q{idx + 1} · {q.type} · {q.difficulty}</span>
                    <span>{q.marks} mark(s)</span>
                  </div>
                  <input
                    className="studio-input"
                    value={q.question}
                    onChange={e => setAssessment({
                      ...assessment,
                      questions: assessment.questions.map((item, n) => (n === idx ? { ...item, question: e.target.value } : item)),
                    })}
                  />
                  {q.choices && q.choices.length > 0 && (
                    <ul className="teacher-choices">
                      {q.choices.map((c, ci) => (
                        <li key={ci} className={q.answerIndex === ci ? 'correct-choice' : ''}>
                          {String.fromCharCode(65 + ci)}. {c}
                        </li>
                      ))}
                    </ul>
                  )}
                  <div className="answer-key-box">
                    <b>Answer Key:</b> {q.answerText}
                    <br />
                    <small>{q.explanation}</small>
                  </div>
                </div>
              ))}

              <div className="share-email-bar">
                <Mail size={15} />
                <input
                  className="studio-input studio-grow"
                  type="email"
                  value={shareEmail}
                  onChange={e => setShareEmail(e.target.value)}
                  placeholder="Optional: Email this assessment + answer key via Resend…"
                />
                <button
                  type="button"
                  className="secondary-btn"
                  disabled={shareBusy}
                  onClick={() => void sendShareEmail(
                    assessment.title,
                    assessment.questions.map((q, i) => `Q${i + 1} (${q.marks}m): ${q.question}\nAnswer: ${q.answerText}\nExplanation: ${q.explanation}`).join('\n\n'),
                  )}
                >
                  {shareBusy ? 'Sending…' : 'Send Email'}
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {subTab === 'voice' && <VoiceStudio mode="teacher" />}
      {subTab === 'diagrams' && <DiagramStudio defaultTopic={topic} grade={grade} />}
      {subTab === 'animations' && (
        <AnimationStudio
          defaultTopic={topic}
          defaultSubject={subject}
          grade={grade}
          sourceText={combinedSourceText}
          workspaceRole="teacher"
        />
      )}
      {subTab === 'anatomy' && (
        <AnatomyStudio
          scene={explorerScene}
          onSceneChange={setExplorerScene}
          topic={topic}
          grade={grade}
          context={studioContext}
        />
      )}
      {subTab === 'physics' && (
        <PhysicsStudio
          spec={simulationSpec}
          onSpecChange={setSimulationSpec}
          topic={topic}
          subject={subject}
          grade={grade}
          context={studioContext}
        />
      )}
    </div>
  );
}
