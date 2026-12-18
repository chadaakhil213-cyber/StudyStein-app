import { useCallback, useEffect, useMemo, useState, type ChangeEvent, type DragEvent } from 'react';
import {
  AlertCircle,
  ArrowDownToLine,
  ArrowUpRight,
  BookOpen,
  Check,
  ChevronDown,
  FileText,
  Film,
  FolderOpen,
  GraduationCap,
  HelpCircle,
  LoaderCircle,
  Menu,
  Plus,
  Presentation,
  RefreshCw,
  Settings,
  ShieldCheck,
  Sparkles,
  UploadCloud,
  WandSparkles,
  X,
} from 'lucide-react';
import { api, FORMAT_LABELS, normalizeExportItem } from './api';
import { ExportsView } from './components/ExportsView';
import { LessonPreviewPanel } from './components/LessonPreviewPanel';
import { ProjectsView } from './components/ProjectsView';
import { SettingsView } from './components/SettingsView';
import { YouTubePanel } from './components/YouTubePanel';
import type {
  AppView,
  ExportItem,
  Format,
  Lesson,
  LessonTab,
  Material,
  Project,
  VideoResult,
} from './types';

const DEFAULT_PROMPT =
  'Explain the key ideas clearly, show how the process works, and finish with a short knowledge check.';

const formatIcons: Record<Format, typeof FileText> = {
  pptx: Presentation,
  'animated-pptx': Presentation,
  pdf: FileText,
  docx: FileText,
  mp4: Film,
  'interactive-zip': Film,
};

export default function App() {
  const [view, setView] = useState<AppView>('create');
  const [menuOpen, setMenuOpen] = useState(false);

  const [topic, setTopic] = useState('');
  const [subject, setSubject] = useState('Science');
  const [grade, setGrade] = useState('9');
  const [curriculum, setCurriculum] = useState('CBSE');
  const [prompt, setPrompt] = useState(DEFAULT_PROMPT);
  const [outputs, setOutputs] = useState<Format[]>(['pptx', 'pdf']);

  const [projectId, setProjectId] = useState('');
  const [materials, setMaterials] = useState<Material[]>([]);
  const [pastedText, setPastedText] = useState('');
  const [uploadBusy, setUploadBusy] = useState(false);
  const [uploadError, setUploadError] = useState('');
  const [dragActive, setDragActive] = useState(false);

  const [busy, setBusy] = useState(false);
  const [busyLabel, setBusyLabel] = useState('');
  const [savingLesson, setSavingLesson] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const [lesson, setLesson] = useState<Lesson | null>(null);
  const [exportsList, setExportsList] = useState<ExportItem[]>([]);
  const [projects, setProjects] = useState<Project[]>([]);
  const [providers, setProviders] = useState<Record<string, boolean>>({});
  const [statusLoading, setStatusLoading] = useState(true);

  const [searchQuery, setSearchQuery] = useState('');
  const [videos, setVideos] = useState<VideoResult[]>([]);
  const [videoBusy, setVideoBusy] = useState(false);
  const [videoError, setVideoError] = useState('');

  const [tutorQuestion, setTutorQuestion] = useState('');
  const [tutorAnswer, setTutorAnswer] = useState('');
  const [tutorBusy, setTutorBusy] = useState(false);

  const [activeTab, setActiveTab] = useState<LessonTab>('preview');
  const [activeSlide, setActiveSlide] = useState(0);

  const refreshData = useCallback(async () => {
    try {
      const [p, e, s] = await Promise.all([
        api<{ projects: Project[] }>('/api/projects'),
        api<{ exports: ExportItem[] }>('/api/exports'),
        api<{ providers: Record<string, boolean> }>('/api/status'),
      ]);
      setProjects(p.projects);
      setExportsList(e.exports);
      setProviders(s.providers);
    } catch (e) {
      setError(
        e instanceof Error ? e.message : 'Could not connect to the local StudyStein service.',
      );
    } finally {
      setStatusLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshData();
    if ('serviceWorker' in navigator) {
      void navigator.serviceWorker.register('/sw.js').catch(() => {});
    }
  }, [refreshData]);

  useEffect(() => {
    if (!menuOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMenuOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [menuOpen]);

  const completedCount = useMemo(
    () => exportsList.filter((x) => x.status === 'complete').length,
    [exportsList],
  );

  const toggleFormat = (format: Format) =>
    setOutputs((current) =>
      current.includes(format) ? current.filter((x) => x !== format) : [...current, format],
    );

  const uploadFiles = async (fileList: FileList | null) => {
    if (!fileList?.length) return;
    setUploadError('');
    setUploadBusy(true);
    try {
      const form = new FormData();
      for (const file of Array.from(fileList)) {
        form.append('files', file);
      }
      if (projectId) form.append('projectId', projectId);
      if (topic) form.append('topic', topic);

      const result = await api<{ projectId: string; materials: Material[] }>(
        '/api/materials/upload',
        { method: 'POST', body: form },
      );
      setProjectId(result.projectId);
      setMaterials((current) => [...current, ...result.materials]);
      setNotice(
        `${result.materials.length} material${result.materials.length === 1 ? '' : 's'} extracted and ready to use.`,
      );
    } catch (e) {
      setUploadError(e instanceof Error ? e.message : 'Upload or extraction failed.');
    } finally {
      setUploadBusy(false);
    }
  };

  const onFileChange = (event: ChangeEvent<HTMLInputElement>) => {
    void uploadFiles(event.target.files);
    event.target.value = '';
  };

  const onDropFiles = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setDragActive(false);
    if (!uploadBusy && event.dataTransfer.files?.length) {
      void uploadFiles(event.dataTransfer.files);
    }
  };

  const removeMaterial = async (id: string) => {
    try {
      await api(`/api/materials/${id}`, { method: 'DELETE' });
      setMaterials((items) => items.filter((item) => item.id !== id));
      setNotice('The uploaded file and extracted text were removed from local storage.');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not remove this material.');
    }
  };

  const startNewLesson = () => {
    setProjectId('');
    setTopic('');
    setMaterials([]);
    setPastedText('');
    setLesson(null);
    setTutorQuestion('');
    setTutorAnswer('');
    setActiveSlide(0);
    setActiveTab('preview');
    setError('');
    setNotice('');
    setUploadError('');
    setView('create');
    setMenuOpen(false);
  };

  const generate = async () => {
    setError('');
    setNotice('');
    setBusy(true);
    setBusyLabel('Understanding your lesson…');
    try {
      const result = await api<{
        project: Project;
        lesson: Lesson;
        provider: string;
        materials: Material[];
        exports: ExportItem[];
      }>('/api/generate', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          projectId: projectId || undefined,
          topic: topic.trim() || undefined,
          subject,
          grade,
          curriculum,
          prompt,
          materialIds: materials.map((x) => x.id),
          pastedText: pastedText.trim() || undefined,
          outputs,
        }),
      });
      const normalized = result.exports.map((x) => normalizeExportItem(x, result.project.id));
      setProjectId(result.project.id);
      setLesson(result.lesson);
      setActiveTab('preview');
      setActiveSlide(0);
      setTutorQuestion('');
      setTutorAnswer('');
      setProjects((current) => [
        result.project,
        ...current.filter((x) => x.id !== result.project.id),
      ]);
      setExportsList((current) => [...normalized, ...current]);
      const failed = normalized.filter((x) => x.status === 'failed');
      setNotice(
        `Lesson generated with ${result.provider}. ${normalized.filter((x) => x.status === 'complete').length} file export(s) validated${failed.length ? `; ${failed.length} export(s) failed` : ''}.`,
      );
      await refreshData();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Generation failed.');
    } finally {
      setBusy(false);
      setBusyLabel('');
    }
  };

  const loadProject = async (id: string) => {
    setError('');
    try {
      const data = await api<{
        project: Project & { lesson: Lesson | null; prompt?: string; curriculum?: string };
        materials: Material[];
        exports: ExportItem[];
      }>(`/api/projects/${id}`);
      setProjectId(id);
      setTopic(data.project.title);
      setGrade(data.project.grade || '9');
      setSubject(data.project.subject || 'Science');
      setCurriculum(data.project.curriculum || 'CBSE');
      setPrompt(data.project.prompt || DEFAULT_PROMPT);
      setLesson(data.project.lesson);
      setMaterials(data.materials);
      setExportsList((current) => [
        ...data.exports.map((x) => normalizeExportItem(x, id)),
        ...current.filter((x) => x.project_id !== id),
      ]);
      setActiveSlide(0);
      setTutorQuestion('');
      setTutorAnswer('');
      setView('create');
      setActiveTab('preview');
      setMenuOpen(false);
      setNotice('Project opened.');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Project could not be opened.');
    }
  };

  const saveLesson = async () => {
    if (!lesson || !projectId) return;
    setError('');
    setSavingLesson(true);
    try {
      const result = await api<{ lesson: Lesson }>(`/api/projects/${projectId}/lesson`, {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ lesson }),
      });
      setLesson(result.lesson);
      setProjects((current) =>
        current.map((p) => (p.id === projectId ? { ...p, title: result.lesson.title } : p)),
      );
      setNotice('Lesson edits saved.');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save edits.');
    } finally {
      setSavingLesson(false);
    }
  };

  const exportMore = async (formats: Format[]) => {
    if (!projectId || !lesson) return;
    setBusy(true);
    setBusyLabel(`Preparing ${formats.map((x) => FORMAT_LABELS[x]).join(', ')}…`);
    setError('');
    try {
      const result = await api<{ exports: ExportItem[] }>(
        `/api/projects/${projectId}/exports`,
        {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ formats }),
        },
      );
      const normalized = result.exports.map((x) => normalizeExportItem(x, projectId));
      setExportsList((current) => [...normalized, ...current]);
      await refreshData();
      const failed = normalized.filter((x) => x.status === 'failed');
      setNotice(
        failed.length
          ? `${failed.length} requested export(s) failed; details are in Exports.`
          : 'Export ready. The file passed its local integrity check.',
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Export failed.');
    } finally {
      setBusy(false);
      setBusyLabel('');
    }
  };

  const searchYoutube = async () => {
    if (searchQuery.trim().length < 2) return;
    setVideoBusy(true);
    setVideoError('');
    try {
      const result = await api<{ videos: VideoResult[] }>(
        '/api/youtube?q=' + encodeURIComponent(searchQuery),
      );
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
    setError('');
    try {
      const result = await api<{ text: string; groundedOn: string[]; mode: string }>(
        '/api/tutor',
        {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ projectId, question: tutorQuestion }),
        },
      );
      setTutorAnswer(
        `${result.text}\n\nBasis: ${result.mode}${result.groundedOn.length ? ` (${result.groundedOn.join(', ')})` : ''}`,
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Tutor response failed.');
    } finally {
      setTutorBusy(false);
    }
  };

  const navItems: Array<{ id: AppView; label: string; icon: typeof WandSparkles }> = [
    { id: 'create', label: 'Create', icon: WandSparkles },
    { id: 'projects', label: 'My Projects', icon: FolderOpen },
    { id: 'exports', label: 'Exports', icon: ArrowDownToLine },
    { id: 'settings', label: 'Settings', icon: Settings },
  ];

  const hasProvider = Object.values(providers).some(Boolean);

  return (
    <div className="app-shell">
      <aside id="main-sidebar" className={`sidebar ${menuOpen ? 'sidebar-open' : ''}`}>
        <div className="brand-lockup">
          <img src="/brand-mark.svg" alt="" />
          <span>
            <b>StudyStein</b>
            <small>MAKE KNOWLEDGE COME ALIVE</small>
          </span>
          <button
            type="button"
            className="icon-btn sidebar-close"
            aria-label="Close navigation"
            onClick={() => setMenuOpen(false)}
          >
            <X size={18} />
          </button>
        </div>

        <div className="workspace-label">
          WORKSPACE <ChevronDown size={14} />
        </div>

        <nav aria-label="Main navigation" className="main-nav">
          {navItems.map((item) => (
            <button
              type="button"
              key={item.id}
              className={`nav-link ${view === item.id ? 'active' : ''}`}
              onClick={() => {
                setView(item.id);
                setMenuOpen(false);
                setError('');
              }}
            >
              <item.icon size={19} />
              <span>{item.label}</span>
              {item.id === 'exports' && completedCount > 0 && (
                <small className="nav-count">{completedCount}</small>
              )}
            </button>
          ))}
        </nav>

        <div className="sidebar-divider" />

        <div className="recent-head">
          <span>RECENT PROJECTS</span>
          <div className="recent-actions">
            <button
              type="button"
              className="icon-btn mini"
              aria-label="Start new lesson"
              title="New lesson"
              onClick={startNewLesson}
            >
              <Plus size={14} />
            </button>
            <button
              type="button"
              className="icon-btn mini"
              aria-label="Refresh projects"
              title="Refresh projects"
              onClick={() => void refreshData()}
            >
              <RefreshCw size={14} />
            </button>
          </div>
        </div>

        <div className="recent-list">
          {projects.slice(0, 5).map((item) => (
            <button
              type="button"
              key={item.id}
              className={`recent-item ${item.id === projectId ? 'selected' : ''}`}
              onClick={() => void loadProject(item.id)}
            >
              <span className="recent-dot" />
              <span className="recent-title">{item.title}</span>
            </button>
          ))}
          {projects.length === 0 && (
            <p className="empty-note">Your lesson projects will appear here.</p>
          )}
        </div>

        <div className="sidebar-bottom">
          <div className={`service-pill ${hasProvider ? 'online' : ''}`}>
            <span />
            <span>{hasProvider ? 'AI provider connected' : 'Local workspace'}</span>
          </div>
          <button
            type="button"
            className="help-link"
            onClick={() => {
              setView('settings');
              setMenuOpen(false);
            }}
          >
            <HelpCircle size={16} /> Help &amp; configuration
          </button>
          <div className="company-note">A Productivity Paradise product</div>
        </div>
      </aside>

      {menuOpen && (
        <button
          type="button"
          className="sidebar-scrim"
          onClick={() => setMenuOpen(false)}
          aria-label="Close menu"
        />
      )}

      <main className="main-area">
        <header className="topbar">
          <button
            type="button"
            className="icon-btn mobile-menu"
            aria-label="Open navigation"
            aria-expanded={menuOpen}
            aria-controls="main-sidebar"
            onClick={() => setMenuOpen(true)}
          >
            <Menu size={21} />
          </button>
          <div className="crumb">
            <span>Workspace</span>
            <span className="crumb-sep">/</span>
            <b>{navItems.find((x) => x.id === view)?.label}</b>
          </div>
          <div className="topbar-right">
            <span className="private-label">
              <ShieldCheck size={15} /> Local &amp; private
            </span>
            <button type="button" className="avatar" aria-label="StudyStein profile">
              S
            </button>
          </div>
        </header>

        <div className="page-wrap">
          {error && (
            <div className="alert error-alert" role="alert">
              <AlertCircle size={18} />
              <span>{error}</span>
              <button
                type="button"
                className="icon-btn"
                aria-label="Dismiss"
                onClick={() => setError('')}
              >
                <X size={16} />
              </button>
            </div>
          )}
          {notice && (
            <div className="alert success-alert" role="status">
              <Check size={17} />
              <span>{notice}</span>
              <button
                type="button"
                className="icon-btn"
                aria-label="Dismiss"
                onClick={() => setNotice('')}
              >
                <X size={16} />
              </button>
            </div>
          )}

          {view === 'create' && (
            <>
              <section className="welcome-row">
                <div>
                  <div className="eyebrow">
                    <Sparkles size={14} /> YOUR TEACHING STUDIO
                  </div>
                  <h1>
                    Make a lesson <span>come alive.</span>
                  </h1>
                  <p>
                    One topic, your materials, one prompt. StudyStein turns it into teachable content you can edit and take with you.
                  </p>
                </div>
                <div className="welcome-badge">
                  <div className="badge-icon">
                    <GraduationCap size={21} />
                  </div>
                  <div>
                    <b>Built for teachers</b>
                    <span>Grades 7–12 · CBSE &amp; State Boards</span>
                  </div>
                </div>
              </section>

              <div className="create-grid">
                <section className="composer panel">
                  <div className="panel-heading">
                    <div className="step-number">01</div>
                    <div>
                      <h2>Build your lesson</h2>
                      <p>Start with a topic, your textbook, or both.</p>
                    </div>
                    {(projectId || lesson) && (
                      <button
                        type="button"
                        className="secondary-btn new-draft-btn"
                        onClick={startNewLesson}
                      >
                        <Plus size={14} /> New
                      </button>
                    )}
                  </div>

                  <label className="field-label" htmlFor="topic">
                    TOPIC <span>Optional when you upload a chapter</span>
                  </label>
                  <div className="topic-input-wrap">
                    <BookOpen size={18} />
                    <input
                      id="topic"
                      value={topic}
                      maxLength={160}
                      onChange={(e) => setTopic(e.target.value)}
                      placeholder="e.g. How photosynthesis works"
                    />
                    <span className="optional-chip">Start here</span>
                  </div>

                  <div className="two-col-fields">
                    <div>
                      <label className="field-label" htmlFor="subject">
                        SUBJECT
                      </label>
                      <select
                        id="subject"
                        value={subject}
                        onChange={(e) => setSubject(e.target.value)}
                      >
                        <option>Science</option>
                        <option>Mathematics</option>
                        <option>Social Science</option>
                        <option>English</option>
                        <option>Computer Science</option>
                        <option>Other</option>
                      </select>
                    </div>
                    <div>
                      <label className="field-label" htmlFor="grade">
                        GRADE
                      </label>
                      <select id="grade" value={grade} onChange={(e) => setGrade(e.target.value)}>
                        {Array.from({ length: 6 }, (_, i) => (
                          <option key={i}>{i + 7}</option>
                        ))}
                      </select>
                    </div>
                    <div className="curriculum-field">
                      <label className="field-label" htmlFor="curriculum">
                        CURRICULUM
                      </label>
                      <select
                        id="curriculum"
                        value={curriculum}
                        onChange={(e) => setCurriculum(e.target.value)}
                      >
                        <option>CBSE</option>
                        <option>ICSE</option>
                        <option>State Board</option>
                        <option>Other</option>
                      </select>
                    </div>
                  </div>

                  <div
                    className={`upload-zone ${dragActive ? 'drag-active' : ''}`}
                    onDragOver={(e) => {
                      e.preventDefault();
                      setDragActive(true);
                    }}
                    onDragLeave={() => setDragActive(false)}
                    onDrop={onDropFiles}
                  >
                    <input
                      id="materials"
                      className="visually-hidden"
                      type="file"
                      multiple
                      accept=".pdf,.docx,.pptx,.jpg,.jpeg,.png"
                      onChange={onFileChange}
                    />
                    <label
                      htmlFor="materials"
                      className={`upload-label ${uploadBusy ? 'upload-disabled' : ''}`}
                    >
                      <span className="upload-icon">
                        <UploadCloud size={20} />
                      </span>
                      <span>
                        <b>
                          {uploadBusy
                            ? 'Extracting your materials…'
                            : 'Add textbook or lesson material'}
                        </b>
                        <small>
                          Drop files or browse · PDF, DOCX, PPTX, JPG or PNG · up to 20 MB each
                        </small>
                      </span>
                      <span className="browse-btn">Browse files</span>
                    </label>
                    {uploadError && (
                      <p className="inline-error" role="alert">
                        {uploadError}
                      </p>
                    )}

                    {materials.length > 0 && (
                      <div className="material-list">
                        {materials.map((file) => (
                          <div className="material-row" key={file.id}>
                            <FileText size={16} />
                            <span>
                              <b>{file.name || file.original_name}</b>
                              <small>
                                {file.method || file.extraction_method} ·{' '}
                                {file.pages || file.page_count || 1}{' '}
                                {(file.pages || file.page_count) === 1
                                  ? 'page/slide'
                                  : 'pages/slides'}
                              </small>
                            </span>
                            <button
                              type="button"
                              className="icon-btn"
                              aria-label={`Delete uploaded material ${file.name || file.original_name}`}
                              onClick={() => void removeMaterial(file.id)}
                            >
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
                      <label className="visually-hidden" htmlFor="pasted-source">
                        Paste lesson source material
                      </label>
                      <textarea
                        id="pasted-source"
                        value={pastedText}
                        maxLength={30000}
                        onChange={(e) => setPastedText(e.target.value)}
                        placeholder="Paste a short excerpt, notes, or a lesson passage…"
                      />
                      <div className="paste-hint">
                        {pastedText.length.toLocaleString()} / 30,000 characters · used only for this generation
                      </div>
                    </details>
                  </div>

                  <label className="field-label prompt-label" htmlFor="prompt">
                    ONE SIMPLE PROMPT <span>Tell us what learners should understand</span>
                  </label>
                  <textarea
                    id="prompt"
                    className="prompt-box"
                    rows={4}
                    maxLength={2400}
                    value={prompt}
                    onChange={(e) => setPrompt(e.target.value)}
                    placeholder="Create a clear, engaging lesson that explains the main ideas…"
                  />
                  <div className="prompt-footer">
                    <span>One prompt can create multiple outputs.</span>
                    <span>{prompt.length}/2400</span>
                  </div>

                  <div className="outputs-head">
                    <div>
                      <span className="field-label">CHOOSE OUTPUTS</span>
                      <p>Select one or several. Every format is a real file.</p>
                    </div>
                    <span className="selection-count">{outputs.length} selected</span>
                  </div>

                  <div className="output-grid">
                    {(Object.keys(FORMAT_LABELS) as Format[]).map((format) => {
                      const OutputIcon = formatIcons[format];
                      const isChecked = outputs.includes(format);
                      return (
                        <button
                          type="button"
                          key={format}
                          className={`output-option ${isChecked ? 'checked' : ''}`}
                          aria-pressed={isChecked}
                          onClick={() => toggleFormat(format)}
                        >
                          <span className="output-icon">
                            <OutputIcon size={18} />
                          </span>
                          <span>{FORMAT_LABELS[format]}</span>
                          <span className="check-box">{isChecked && <Check size={13} />}</span>
                        </button>
                      );
                    })}
                  </div>

                  <div className="composer-actions">
                    <p>
                      <span className="secure-dot" /> Generated files are saved locally on this device.
                    </p>
                    <button
                      type="button"
                      className="primary-btn generate-btn"
                      onClick={() => void generate()}
                      disabled={
                        busy ||
                        outputs.length === 0 ||
                        (!topic.trim() && !materials.length && !pastedText.trim())
                      }
                    >
                      {busy ? (
                        <>
                          <LoaderCircle className="spin" size={18} />
                          {busyLabel || 'Working…'}
                        </>
                      ) : (
                        <>
                          <WandSparkles size={18} /> Generate lesson <ArrowUpRight size={15} />
                        </>
                      )}
                    </button>
                  </div>
                </section>

                <aside className="right-column">
                  <LessonPreviewPanel
                    lesson={lesson}
                    subject={subject}
                    grade={grade}
                    curriculum={curriculum}
                    projectId={projectId}
                    activeTab={activeTab}
                    setActiveTab={setActiveTab}
                    activeSlide={activeSlide}
                    setActiveSlide={setActiveSlide}
                    onChangeLesson={setLesson}
                    onSaveLesson={saveLesson}
                    savingLesson={savingLesson}
                    tutorQuestion={tutorQuestion}
                    setTutorQuestion={setTutorQuestion}
                    tutorAnswer={tutorAnswer}
                    tutorBusy={tutorBusy}
                    onAskTutor={askTutor}
                    exportsList={exportsList}
                    busy={busy}
                    onExportMore={exportMore}
                    onOpenExports={() => setView('exports')}
                  />

                  <YouTubePanel
                    searchQuery={searchQuery}
                    setSearchQuery={setSearchQuery}
                    videos={videos}
                    videoBusy={videoBusy}
                    videoError={videoError}
                    onSearch={searchYoutube}
                  />
                </aside>
              </div>
            </>
          )}

          {view === 'projects' && (
            <ProjectsView
              projects={projects}
              onNewLesson={startNewLesson}
              onLoadProject={loadProject}
            />
          )}

          {view === 'exports' && (
            <ExportsView
              exportsList={exportsList}
              projects={projects}
              lesson={lesson}
              busy={busy}
              onExportPackage={() => exportMore(['pptx', 'pdf', 'mp4', 'interactive-zip'])}
              onGoToCreate={() => setView('create')}
            />
          )}

          {view === 'settings' && (
            <SettingsView
              providers={providers}
              statusLoading={statusLoading}
              onRefresh={refreshData}
            />
          )}

          <footer className="page-footer">
            <span>StudyStein · Productivity Paradise</span>
            <span>Make Knowledge Come Alive.</span>
          </footer>
        </div>
      </main>
    </div>
  );
}
