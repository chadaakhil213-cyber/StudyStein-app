import { useCallback, useEffect, useMemo, useState, type ChangeEvent } from 'react';
import {
  AlertCircle,
  ArrowDownToLine,
  ArrowUpRight,
  Atom,
  BookOpen,
  Brain,
  Check,
  CheckCircle2,
  ExternalLink,
  FileText,
  Film,
  GraduationCap,
  History,
  HeartPulse,
  LoaderCircle,
  MessageSquareText,
  Network,
  PhoneCall,
  Send,
  Search,
  Sparkles,
  UploadCloud,
  X,
  Youtube,
} from 'lucide-react';
import { api, apiBlob } from '../api';
import type {
  BlurtingEvaluation,
  ExplorerScene,
  Material,
  OpenAlexPaper,
  SimulationSpec,
  SmartNotes,
  StudentQuiz,
  YoutubeVideo,
} from '../types';
import { MindMapStudio } from './MindMapStudio';
import { AnimationStudio } from './AnimationStudio';
import { AnatomyStudio } from './AnatomyStudio';
import { PhysicsStudio } from './PhysicsStudio';
import { VoiceStudio } from './VoiceStudio';
import { ProblemVisualizer } from './ProblemVisualizer';
import { ChapterLibraryPanel } from './ChapterLibraryPanel';
import { ProgressDashboard } from './ProgressDashboard';
import {
  buildMasterySummary,
  loadChapterLibrary,
  normalizeTopicKey,
  saveChapterLibrary,
  upsertChapter,
  type ChapterActivityType,
  type ChapterMasterySummary,
  type ChapterRecord,
  type ProgressBlurtingItem,
  type ProgressQuizItem,
  type WeakConceptItem,
} from '../chapterLibrary';

type StudentTab =
  | 'notes'
  | 'mindmap'
  | 'animations'
  | 'anatomy'
  | 'physics'
  | 'problem'
  | 'discovery'
  | 'call'
  | 'blurting'
  | 'quiz'
  | 'progress';

interface Props {
  sessionScopeKey?: string;
  onError: (msg: string) => void;
  onNotice: (msg: string) => void;
}

interface OrchestrationResult {
  intent: { intent: string; topic: string | null; requiresClarification: boolean };
  action: string | null;
  status: 'complete' | 'clarification' | 'unavailable';
  message: string;
  provider?: string;
  recentTurns?: Array<{ role: 'student' | 'studystein'; text: string }>;
  output?: {
    text?: string;
    notes?: SmartNotes;
    quizId?: string;
    quiz?: StudentQuiz;
    title?: string;
    svg?: string;
    projectId?: string;
    slideCount?: number;
    narrated?: boolean;
    exports?: Array<{ id?: string; format: string; fileName?: string; status: string; downloadUrl?: string; error?: string }>;
    plan?: { summary: string; limitationsNote: string; scenes: Array<{ title: string; narration: string; visualCaption: string }> };
    visualization?: { problemRestatement: string; hints: string[]; clarificationQuestions: string[] };
    simulation?: SimulationSpec;
    scene?: ExplorerScene;
  };
}

export function StudentWorkspace({ sessionScopeKey = 'local', onError, onNotice }: Props) {
  const [tab, setTab] = useState<StudentTab>('notes');
  const [simulationSpec, setSimulationSpec] = useState<SimulationSpec | null>(null);
  const [explorerScene, setExplorerScene] = useState<ExplorerScene | null>(null);
  const [orchestrationSessionId] = useState(() => {
    const key = `studystein:learning-session-id:${sessionScopeKey}`;
    const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
    const saved = window.sessionStorage.getItem(key);
    if (saved && uuidPattern.test(saved)) return saved;
    const id = window.crypto.randomUUID();
    window.sessionStorage.setItem(key, id);
    return id;
  });
  const [orchestrationPrompt, setOrchestrationPrompt] = useState('');
  const [orchestrationBusy, setOrchestrationBusy] = useState(false);
  const [orchestrationResult, setOrchestrationResult] = useState<OrchestrationResult | null>(null);
  const [topic, setTopic] = useState('');
  const [subject, setSubject] = useState('Science');
  const [grade, setGrade] = useState('9');
  const [studyMode, setStudyMode] = useState<'first_time' | 'revision'>('first_time');
  const [scope, setScope] = useState<'entire' | 'sections'>('entire');
  const [selectedHeadings, setSelectedHeadings] = useState<string[]>([]);
  const [manualSection, setManualSection] = useState('');

  const [projectId, setProjectId] = useState('');
  const [materials, setMaterials] = useState<Material[]>([]);
  const [pastedText, setPastedText] = useState('');
  const [uploadBusy, setUploadBusy] = useState(false);

  // Smart Notes
  const [notesBusy, setNotesBusy] = useState(false);
  const [notesProvider, setNotesProvider] = useState('');
  const [notes, setNotes] = useState<SmartNotes | null>(null);
  const [exportBusy, setExportBusy] = useState(false);

  // Discovery (YouTube + OpenAlex)
  const [discQuery, setDiscQuery] = useState('');
  const [videos, setVideos] = useState<YoutubeVideo[]>([]);
  const [videoErr, setVideoErr] = useState('');
  const [papers, setPapers] = useState<OpenAlexPaper[]>([]);
  const [paperErr, setPaperErr] = useState('');
  const [discBusy, setDiscBusy] = useState(false);

  // Blurting
  const [recallText, setRecallText] = useState('');
  const [blurtBusy, setBlurtBusy] = useState(false);
  const [blurtResult, setBlurtResult] = useState<BlurtingEvaluation | null>(null);

  // Student Quiz (NO difficulty control allowed!)
  const [quizBusy, setQuizBusy] = useState(false);
  const [quiz, setQuiz] = useState<StudentQuiz | null>(null);
  const [quizId, setQuizId] = useState('');
  const [quizAnswers, setQuizAnswers] = useState<Record<string, number>>({});
  const [gradeBusy, setGradeBusy] = useState(false);
  const [gradeResult, setGradeResult] = useState<{
    score: number;
    total: number;
    percentage: number;
    weakConcepts: string[];
    recommendations: string[];
    breakdown: Array<{
      id: string;
      question: string;
      chosenIndex?: number;
      correctIndex?: number;
      correct: boolean;
      correctAnswer: string;
      explanation: string;
      concept: string;
    }>;
  } | null>(null);
  const [progressBusy, setProgressBusy] = useState(false);
  const [progressError, setProgressError] = useState('');
  const [chapters, setChapters] = useState<ChapterRecord[]>(() => loadChapterLibrary(sessionScopeKey));
  const [progress, setProgress] = useState<{
    quizzes: ProgressQuizItem[];
    blurting: ProgressBlurtingItem[];
  }>({ quizzes: [], blurting: [] });

  useEffect(() => {
    saveChapterLibrary(sessionScopeKey, chapters);
  }, [sessionScopeKey, chapters]);

  const activeTopicKey = useMemo(
    () => (topic.trim() || notes?.title ? normalizeTopicKey(topic || notes?.title || '') : ''),
    [topic, notes?.title],
  );

  const masteryOverview = useMemo(
    () => buildMasterySummary(chapters, progress.quizzes, progress.blurting),
    [chapters, progress.quizzes, progress.blurting],
  );

  const linkChapterActivity = useCallback((patch: {
    title: string;
    notes?: SmartNotes | null;
    sourcePreview?: string;
    lastActivityType: ChapterActivityType;
  }) => {
    if (!patch.title.trim()) return;
    setChapters(current =>
      upsertChapter(current, {
        title: patch.title,
        subject,
        grade,
        studyMode,
        notes: patch.notes,
        sourcePreview: patch.sourcePreview,
        lastActivityType: patch.lastActivityType,
      }).chapters,
    );
  }, [subject, grade, studyMode]);

  const availableHeadings = useMemo(() => {
    const set = new Set<string>();
    for (const m of materials) {
      for (const h of m.headings || []) set.add(h);
    }
    if (manualSection.trim()) {
      for (const s of manualSection.split(',').map(x => x.trim()).filter(Boolean)) set.add(s);
    }
    return Array.from(set);
  }, [materials, manualSection]);

  const combinedSourceText = useMemo(() => {
    const parts = [
      pastedText.trim(),
      ...materials.map(m => `[${m.name || m.original_name}]\n${m.text || m.extracted_text || ''}`),
      notes ? `[Notes Summary]\n${notes.conciseSummary}\n${notes.detailedNotes}` : '',
    ].filter(Boolean);
    return parts.join('\n\n').slice(0, 28000);
  }, [pastedText, materials, notes]);

  const orchestrationSourceText = useMemo(() => [
    pastedText.trim(),
    ...materials.map(material => material.text || material.extracted_text || ''),
    notes ? `[Current study notes]\n${notes.conciseSummary}\n${notes.detailedNotes}` : '',
  ].filter(Boolean).join('\n\n').slice(0, 28000), [pastedText, materials, notes]);

  const submitOrchestrationRequest = async () => {
    const message = orchestrationPrompt.trim();
    if (message.length < 2) return;
    setOrchestrationBusy(true);
    setOrchestrationResult(null);
    onError('');
    try {
      const result = await api<OrchestrationResult>('/api/orchestrate', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          sessionId: orchestrationSessionId,
          message,
          topic: topic.trim() || undefined,
          subject,
          grade,
          currentModule: tab,
          sourceText: orchestrationSourceText,
        }),
      });
      setOrchestrationResult(result);
      setOrchestrationPrompt('');
      if (result.intent.topic && !topic.trim()) setTopic(result.intent.topic);
      if (result.output?.notes) {
        setNotes(result.output.notes);
        setNotesProvider(result.provider || '');
        linkChapterActivity({
          title: result.output.notes.title || result.intent.topic || topic || 'Study Chapter',
          notes: result.output.notes,
          sourcePreview: orchestrationSourceText,
          lastActivityType: 'notes',
        });
      }
      if (result.output?.quiz && result.output.quizId) {
        setQuiz(result.output.quiz);
        setQuizId(result.output.quizId);
        setQuizAnswers({});
        setGradeResult(null);
      }
      if (result.output?.simulation) setSimulationSpec(result.output.simulation);
      if (result.output?.scene) setExplorerScene(result.output.scene);
      const destination: Partial<Record<string, StudentTab>> = {
        notes: 'notes',
        quiz: 'quiz',
        animations: 'animations',
        problem: 'problem',
        physics: 'physics',
        anatomy: 'anatomy',
        call: 'call',
        discovery: 'discovery',
        blurting: 'blurting',
      };
      if (result.action && destination[result.action]) setTab(destination[result.action]!);
    } catch (e) {
      onError(e instanceof Error ? e.message : 'StudyStein could not interpret that request.');
    } finally {
      setOrchestrationBusy(false);
    }
  };

  const downloadOrchestrationExport = async (downloadUrl: string, fileName: string) => {
    try {
      const blob = await apiBlob(downloadUrl);
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = fileName;
      link.click();
      URL.revokeObjectURL(url);
    } catch (e) {
      onError(e instanceof Error ? e.message : 'The generated file could not be downloaded.');
    }
  };

  const handleUpload = async (ev: ChangeEvent<HTMLInputElement>) => {
    const files = ev.target.files;
    ev.target.value = '';
    if (!files?.length) return;
    setUploadBusy(true);
    onError('');
    try {
      const form = new FormData();
      for (const f of Array.from(files)) form.append('files', f);
      form.append('workspaceType', 'student');
      if (projectId) form.append('projectId', projectId);
      if (topic) form.append('topic', topic);
      const res = await api<{ projectId: string; materials: Material[] }>('/api/materials/upload', {
        method: 'POST',
        body: form,
      });
      setProjectId(res.projectId);
      setMaterials(prev => [...prev, ...res.materials]);
      onNotice(`Extracted ${res.materials.length} study file(s) ready for notes, mind maps, and quizzes.`);
    } catch (e) {
      onError(e instanceof Error ? e.message : 'Material upload failed.');
    } finally {
      setUploadBusy(false);
    }
  };

  const removeMaterial = async (id: string) => {
    try {
      await api(`/api/materials/${id}`, { method: 'DELETE' });
      setMaterials(prev => prev.filter(m => m.id !== id));
    } catch (e) {
      onError(e instanceof Error ? e.message : 'Could not delete uploaded file.');
    }
  };

  const toggleHeading = (h: string) => {
    setSelectedHeadings(prev => (prev.includes(h) ? prev.filter(x => x !== h) : [...prev, h]));
  };

  const generateNotes = async () => {
    if (!topic.trim() && !materials.length && !pastedText.trim()) {
      onError('Enter a topic, upload study files, or paste textbook notes first.');
      return;
    }
    setNotesBusy(true);
    onError('');
    try {
      const headings = scope === 'sections' ? selectedHeadings : undefined;
      const res = await api<{ notes: SmartNotes; provider: string }>('/api/student/notes', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          topic: topic.trim() || undefined,
          subject,
          grade,
          studyMode,
          selectedHeadings: headings?.length ? headings : undefined,
          materialIds: materials.map(m => m.id),
          pastedText: pastedText.trim() || undefined,
        }),
      });
      setNotes(res.notes);
      setNotesProvider(res.provider);
      linkChapterActivity({
        title: res.notes.title || topic.trim() || 'Study Chapter',
        notes: res.notes,
        sourcePreview: combinedSourceText,
        lastActivityType: 'notes',
      });
      onNotice(`Smart Notes & Mind Map linked to chapter "${res.notes.title || topic.trim()}" via ${res.provider}.`);
    } catch (e) {
      onError(e instanceof Error ? e.message : 'Smart Notes generation failed.');
    } finally {
      setNotesBusy(false);
    }
  };

  const downloadNotes = async (format: 'pdf' | 'docx') => {
    if (!notes) return;
    setExportBusy(true);
    onError('');
    try {
      const blob = await apiBlob('/api/student/notes/export', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ format, notes }),
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `studystein-notes.${format}`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (e) {
      onError(e instanceof Error ? e.message : 'Notes export failed.');
    } finally {
      setExportBusy(false);
    }
  };

  const runDiscovery = async () => {
    const q = (discQuery || topic).trim();
    if (q.length < 2) {
      onError('Enter a topic to search YouTube & OpenAlex research works.');
      return;
    }
    setDiscBusy(true);
    setVideos([]);
    setPapers([]);
    setVideoErr('');
    setPaperErr('');
    const [ytRes, oaRes] = await Promise.allSettled([
      api<{ videos: YoutubeVideo[] }>(`/api/youtube?q=${encodeURIComponent(q)}`),
      api<{ papers: OpenAlexPaper[] }>(`/api/openalex?q=${encodeURIComponent(q)}`),
    ]);
    if (ytRes.status === 'fulfilled') setVideos(ytRes.value.videos);
    else setVideoErr(ytRes.reason instanceof Error ? ytRes.reason.message : 'YouTube search unavailable.');

    if (oaRes.status === 'fulfilled') setPapers(oaRes.value.papers);
    else setPaperErr(oaRes.reason instanceof Error ? oaRes.reason.message : 'OpenAlex search failed.');
    setDiscBusy(false);
  };

  const evaluateBlurtingSession = async () => {
    const effectiveTopic = topic.trim() || notes?.title || '';
    if (!effectiveTopic || recallText.trim().length < 10) {
      onError('Provide a topic and write at least a couple of sentences from memory before evaluating.');
      return;
    }
    setBlurtBusy(true);
    onError('');
    try {
      const res = await api<{ evaluation: BlurtingEvaluation }>('/api/student/blurting', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          topic: effectiveTopic,
          recallText: recallText.trim(),
          referenceText: combinedSourceText,
        }),
      });
      setBlurtResult(res.evaluation);
      linkChapterActivity({
        title: effectiveTopic,
        sourcePreview: combinedSourceText,
        lastActivityType: 'blurting',
      });
      void loadProgress(true);
    } catch (e) {
      onError(e instanceof Error ? e.message : 'Blurting evaluation failed.');
    } finally {
      setBlurtBusy(false);
    }
  };

  const generateAdaptiveQuiz = async () => {
    const effectiveTopic = topic.trim() || notes?.title || '';
    if (effectiveTopic.length < 2) {
      onError('Enter a topic or generate Smart Notes before starting a knowledge check.');
      return;
    }
    setQuizBusy(true);
    setGradeResult(null);
    setQuizAnswers({});
    onError('');
    try {
      const res = await api<{ quizId: string; quiz: StudentQuiz; provider: string }>('/api/student/quiz', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          topic: effectiveTopic,
          grade,
          studyMode,
          sourceText: combinedSourceText,
        }),
      });
      setQuiz(res.quiz);
      setQuizId(res.quizId);
      onNotice(`Personalized knowledge quiz generated via ${res.provider}.`);
    } catch (e) {
      onError(e instanceof Error ? e.message : 'Student quiz generation failed.');
    } finally {
      setQuizBusy(false);
    }
  };

  const submitStudentQuiz = async () => {
    if (!quiz || !quizId) return;
    if (Object.keys(quizAnswers).length !== quiz.questions.length) {
      onError('Answer every question before submitting the quiz.');
      return;
    }
    setGradeBusy(true);
    onError('');
    try {
      const res = await api<typeof gradeResult>('/api/student/quiz/grade', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          quizId,
          answers: quizAnswers,
        }),
      });
      setGradeResult(res);
      setQuizId('');
      linkChapterActivity({
        title: topic.trim() || quiz.title,
        sourcePreview: combinedSourceText,
        lastActivityType: 'quiz',
      });
      void loadProgress(true);
    } catch (e) {
      onError(e instanceof Error ? e.message : 'Grading failed.');
    } finally {
      setGradeBusy(false);
    }
  };

  const loadProgress = useCallback(async (silent = false) => {
    if (!silent) setProgressBusy(true);
    if (!silent) setProgressError('');
    try {
      setProgress(await api<typeof progress>('/api/student/progress'));
    } catch (e) {
      if (!silent) setProgressError(e instanceof Error ? e.message : 'Learning evidence could not be loaded.');
    } finally {
      if (!silent) setProgressBusy(false);
    }
  }, []);

  useEffect(() => {
    void loadProgress(true);
  }, [loadProgress]);

  const openLinkedChapter = (chapter: ChapterMasterySummary, targetTab: 'notes' | 'mindmap' | 'blurting' | 'quiz' = 'notes') => {
    setTopic(chapter.title);
    if (chapter.subject && chapter.subject !== 'General') setSubject(chapter.subject);
    if (chapter.grade) setGrade(chapter.grade);
    setStudyMode(chapter.studyMode);
    setNotes(chapter.record?.notes || null);
    setNotesProvider('');
    setQuiz(null);
    setQuizId('');
    setQuizAnswers({});
    setGradeResult(null);
    setBlurtResult(null);
    setRecallText('');
    setTab(targetTab);
    onNotice(`Opened linked chapter "${chapter.title}".`);
  };

  const handleReviewConcept = (item: WeakConceptItem, targetTab: 'notes' | 'blurting' | 'quiz') => {
    const matched = masteryOverview.chapters.find(c => c.topicKey === item.topicKey);
    if (matched) {
      setTopic(matched.title);
      if (matched.subject && matched.subject !== 'General') setSubject(matched.subject);
      if (matched.grade) setGrade(matched.grade);
      setNotes(matched.record?.notes || null);
    } else {
      setTopic(item.chapterTitle);
      setNotes(null);
    }
    setStudyMode('revision');
    setQuiz(null);
    setQuizId('');
    setQuizAnswers({});
    setGradeResult(null);
    setBlurtResult(null);
    setTab(targetTab);
    onNotice(`Revision mode ready for "${item.chapterTitle}" — focus on: ${item.concept}.`);
  };

  const startNewChapter = () => {
    setTopic('');
    setNotes(null);
    setNotesProvider('');
    setPastedText('');
    setMaterials([]);
    setProjectId('');
    setSelectedHeadings([]);
    setManualSection('');
    setQuiz(null);
    setQuizId('');
    setQuizAnswers({});
    setGradeResult(null);
    setBlurtResult(null);
    setRecallText('');
    setTab('notes');
    onNotice('Ready for a new chapter. Generate Smart Notes or start a quiz to auto-link it.');
  };

  const removeSavedChapter = (topicKey: string) => {
    setChapters(current => current.filter(c => c.topicKey !== topicKey));
    onNotice('Removed chapter from your local library. Verified quiz history remains in Progress Record.');
  };

  const tabs: Array<{ id: StudentTab; label: string; icon: typeof BookOpen }> = [
    { id: 'notes', label: 'Smart & Series Notes', icon: BookOpen },
    { id: 'mindmap', label: 'Mind Map', icon: Network },
    { id: 'animations', label: 'Animations', icon: Film },
    { id: 'anatomy', label: '3D Explorer', icon: HeartPulse },
    { id: 'physics', label: 'Physics Sim', icon: Atom },
    { id: 'problem', label: 'Problem Visualizer', icon: Sparkles },
    { id: 'discovery', label: 'Videos & Research', icon: Youtube },
    { id: 'call', label: 'AI Call & Doubts', icon: PhoneCall },
    { id: 'blurting', label: 'Blurting Recall', icon: Brain },
    { id: 'quiz', label: 'Knowledge Quiz', icon: CheckCircle2 },
    { id: 'progress', label: 'Progress Record', icon: History },
  ];

  return (
    <div className="workspace-stack">
      <section className="welcome-row">
        <div>
          <div className="eyebrow"><Sparkles size={14} /> EXAM-READY STUDENT STUDIO</div>
          <h1>Master any chapter <span>from recall to exam day.</span></h1>
          <p>
            Every chapter auto-links your Smart Notes, Mind Map, Blurting recall, and Knowledge Quizzes. Track mastery from verified attempts and clear weak concepts right from your review queue.
          </p>
        </div>
        <div className="welcome-badge">
          <div className="badge-icon"><GraduationCap size={21} /></div>
          <div><b>Student Workspace</b><span>Adaptive pacing · Active recall</span></div>
        </div>
      </section>

      {/* Study Setup Bar */}
      <section className="panel composer">
        <div className="studio-form-grid">
          <div className="studio-grow">
            <label className="field-label" htmlFor="st-topic">STUDY TOPIC</label>
            <input
              id="st-topic"
              className="studio-input"
              value={topic}
              onChange={e => setTopic(e.target.value)}
              placeholder="e.g. Cellular respiration, Laws of motion, French Revolution"
            />
          </div>
          <div>
            <label className="field-label" htmlFor="st-subject">SUBJECT</label>
            <select id="st-subject" className="studio-select" value={subject} onChange={e => setSubject(e.target.value)}>
              <option>Science</option>
              <option>Physics</option>
              <option>Chemistry</option>
              <option>Biology</option>
              <option>Mathematics</option>
              <option>Social Science</option>
              <option>History</option>
              <option>Computer Science</option>
            </select>
          </div>
          <div>
            <label className="field-label" htmlFor="st-grade">GRADE / LEVEL</label>
            <select id="st-grade" className="studio-select" value={grade} onChange={e => setGrade(e.target.value)}>
              {['7', '8', '9', '10', '11', '12', 'Undergraduate'].map(g => <option key={g} value={g}>{g}</option>)}
            </select>
          </div>
        </div>

        <div className="mode-scope-row">
          <div>
            <span className="field-label">STUDY MODE</span>
            <div className="segmented-control">
              <button
                type="button"
                className={studyMode === 'first_time' ? 'active' : ''}
                onClick={() => setStudyMode('first_time')}
              >
                First-time learning
              </button>
              <button
                type="button"
                className={studyMode === 'revision' ? 'active' : ''}
                onClick={() => setStudyMode('revision')}
              >
                Exam revision
              </button>
            </div>
          </div>

          <div>
            <span className="field-label">CHAPTER SCOPE</span>
            <div className="segmented-control">
              <button type="button" className={scope === 'entire' ? 'active' : ''} onClick={() => setScope('entire')}>
                Entire lesson
              </button>
              <button type="button" className={scope === 'sections' ? 'active' : ''} onClick={() => setScope('sections')}>
                Specific section(s)
              </button>
            </div>
          </div>

          <div className="upload-inline-box">
            <input id="student-upload" className="visually-hidden" type="file" multiple accept=".pdf,.docx,.pptx,.jpg,.jpeg,.png" onChange={handleUpload} />
            <label htmlFor="student-upload" className="secondary-btn">
              {uploadBusy ? <><LoaderCircle size={14} className="spin" /> Extracting…</> : <><UploadCloud size={14} /> Upload textbook / notes</>}
            </label>
          </div>
        </div>

        {materials.length > 0 && (
          <div className="material-list">
            {materials.map(m => (
              <div key={m.id} className="material-row">
                <FileText size={15} />
                <span>
                  <b>{m.name || m.original_name}</b>
                  <small>{m.method || m.extraction_method} · {m.pages || 1} page(s) · {(m.headings || []).length} detected heading(s)</small>
                </span>
                <button type="button" className="icon-btn" aria-label={`Remove ${m.name}`} onClick={() => void removeMaterial(m.id)}>
                  <X size={14} />
                </button>
              </div>
            ))}
          </div>
        )}

        {scope === 'sections' && (
          <div className="section-picker-box">
            <span className="field-label">SELECT SECTIONS OR TYPE HEADING NAMES (COMMA-SEPARATED)</span>
            <input
              className="studio-input"
              value={manualSection}
              onChange={e => setManualSection(e.target.value)}
              placeholder="e.g. Light Reaction, Calvin Cycle"
            />
            {availableHeadings.length > 0 && (
              <div className="heading-check-grid">
                {availableHeadings.map(h => (
                  <button
                    key={h}
                    type="button"
                    className={`heading-chip ${selectedHeadings.includes(h) ? 'checked' : ''}`}
                    onClick={() => toggleHeading(h)}
                  >
                    {selectedHeadings.includes(h) && <Check size={12} />} {h}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        <details className="paste-panel">
          <summary>Or paste notes / textbook excerpt</summary>
          <textarea
            value={pastedText}
            onChange={e => setPastedText(e.target.value)}
            placeholder="Paste textbook paragraphs or class notes here…"
          />
        </details>
      </section>

      <section className="panel studio-card" aria-label="Natural-language StudyStein assistant">
        <div className="panel-heading compact-inline">
          <div className="step-number"><MessageSquareText size={15} /></div>
          <div>
            <h2>Ask StudyStein to do something</h2>
            <p>Use the current topic, grade, uploaded material, and recent requests. For example: “Explain this simply”, “Make a quiz”, or “Create a PowerPoint”.</p>
          </div>
        </div>
        <div className="call-input-row">
          <textarea
            className="prompt-box"
            rows={2}
            value={orchestrationPrompt}
            onChange={event => setOrchestrationPrompt(event.target.value)}
            onKeyDown={event => {
              if (event.key === 'Enter' && !event.shiftKey) {
                event.preventDefault();
                void submitOrchestrationRequest();
              }
            }}
            placeholder="What would you like to learn or create?"
            aria-label="Natural-language request"
          />
          <button type="button" className="primary-btn" onClick={() => void submitOrchestrationRequest()} disabled={orchestrationBusy || orchestrationPrompt.trim().length < 2}>
            {orchestrationBusy ? <><LoaderCircle size={14} className="spin" /> Working…</> : <><Send size={14} /> Ask</>}
          </button>
        </div>
        {orchestrationBusy && <p className="muted-copy">Interpreting your request with the current learning context…</p>}
        {orchestrationResult && (
          <div className={`orchestration-result ${orchestrationResult.status}`}>
            <div className="lesson-meta">
              <span>{orchestrationResult.intent.intent.replaceAll('_', ' ')}</span>
              {orchestrationResult.provider && <span>Generated via {orchestrationResult.provider}</span>}
              <span>{orchestrationResult.status}</span>
            </div>
            <p>{orchestrationResult.message}</p>
            {orchestrationResult.recentTurns && orchestrationResult.recentTurns.length > 1 && (
              <div className="call-transcript">
                {orchestrationResult.recentTurns.slice(-6).map((turn, index) => (
                  <div key={`${turn.role}-${index}`} className={`transcript-bubble ${turn.role === 'student' ? 'student' : 'tutor'}`}>
                    <b>{turn.role === 'student' ? 'You' : 'StudyStein'}</b>
                    <p>{turn.text}</p>
                  </div>
                ))}
              </div>
            )}
            {orchestrationResult.output?.text && <p>{orchestrationResult.output.text}</p>}
            {orchestrationResult.output?.visualization && (
              <div>
                <b>{orchestrationResult.output.visualization.problemRestatement}</b>
                <ol>{orchestrationResult.output.visualization.hints.map((hint, index) => <li key={index}>{hint}</li>)}</ol>
                {orchestrationResult.output.visualization.clarificationQuestions.length > 0 && (
                  <p>{orchestrationResult.output.visualization.clarificationQuestions.join(' ')}</p>
                )}
              </div>
            )}
            {orchestrationResult.output?.plan && (
              <div>
                <b>{orchestrationResult.output.title}</b>
                <p>{orchestrationResult.output.plan.summary}</p>
                <small>{orchestrationResult.output.plan.limitationsNote}</small>
                <ol>
                  {orchestrationResult.output.plan.scenes.map((scene, index) => (
                    <li key={index}><b>{scene.title}</b> — {scene.narration || scene.visualCaption}</li>
                  ))}
                </ol>
              </div>
            )}
            {orchestrationResult.output?.svg && (
              <img
                className="orchestration-diagram"
                src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(orchestrationResult.output.svg)}`}
                alt={`AI-generated educational diagram: ${orchestrationResult.output.title || topic}`}
              />
            )}
            {orchestrationResult.output?.exports?.map(file => file.id && file.downloadUrl && file.status === 'complete' ? (
              <button
                key={file.id}
                type="button"
                className="secondary-btn"
                onClick={() => void downloadOrchestrationExport(file.downloadUrl!, file.fileName || `${orchestrationResult.output?.title || 'studystein'}.${file.format}`)}
              >
                <ArrowDownToLine size={14} /> Download {file.format.toUpperCase()}
              </button>
            ) : null)}
          </div>
        )}
      </section>

      <ChapterLibraryPanel
        chapters={masteryOverview.chapters}
        activeTopicKey={activeTopicKey}
        onSelectChapter={openLinkedChapter}
        onNewChapter={startNewChapter}
        onRemoveChapter={removeSavedChapter}
      />

      {/* Studio Sub-tabs */}
      <nav className="studio-tab-bar" aria-label="Student learning tools">
        {tabs.map(t => (
          <button
            key={t.id}
            type="button"
            className={`studio-tab-btn ${tab === t.id ? 'active' : ''}`}
            onClick={() => {
              setTab(t.id);
              if (t.id === 'progress') void loadProgress();
            }}
          >
            <t.icon size={15} />
            <span>{t.label}</span>
            {t.id === 'progress' && masteryOverview.weakConceptQueue.length > 0 && (
              <small className="tab-review-badge" aria-label={`${masteryOverview.weakConceptQueue.length} concepts to review`}>
                {masteryOverview.weakConceptQueue.length}
              </small>
            )}
          </button>
        ))}
      </nav>

      {/* Active Studio Panel */}
      {tab === 'notes' && (
        <div className="panel studio-card">
          <div className="panel-heading compact-inline">
            <div className="step-number">01</div>
            <div>
              <h2>Smart Notes & Sequential Series Notes</h2>
              <p>Structured summaries, key definitions, worked examples, and sequential continuity notes.</p>
            </div>
            <div className="studio-btn-group">
              <button type="button" className="primary-btn" onClick={() => void generateNotes()} disabled={notesBusy}>
                {notesBusy ? <><LoaderCircle size={15} className="spin" /> Building Notes…</> : <><Sparkles size={15} /> Generate Smart Notes</>}
              </button>
              {notes && (
                <>
                  <button type="button" className="secondary-btn" onClick={() => void downloadNotes('pdf')} disabled={exportBusy}>
                    <ArrowDownToLine size={14} /> PDF
                  </button>
                  <button type="button" className="secondary-btn" onClick={() => void downloadNotes('docx')} disabled={exportBusy}>
                    <ArrowDownToLine size={14} /> DOCX
                  </button>
                </>
              )}
            </div>
          </div>

          {!notes ? (
            <div className="studio-empty">
              <BookOpen size={28} />
              <b>Ready to build your study guide</b>
              <p>Enter a topic or upload your chapter above, choose First-time learning or Exam revision, and generate Smart Notes + an interactive Mind Map together.</p>
            </div>
          ) : (
            <div className="notes-layout">
              <div className="notes-hero">
                <div className="lesson-meta">
                  <span>{notes.studyMode === 'revision' ? 'Exam Revision Mode' : 'First-time Learning'}</span>
                  {notesProvider && <span>Generated by {notesProvider}</span>}
                </div>
                <h3>{notes.title}</h3>
                <p>{notes.conciseSummary}</p>
              </div>

              {notes.definitions.length > 0 && (
                <div className="notes-section">
                  <h4>Key Definitions</h4>
                  <div className="def-grid">
                    {notes.definitions.map((d, i) => (
                      <div key={i} className="def-card">
                        <b>{d.term}</b>
                        <p>{d.definition}</p>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div className="notes-section">
                <h4>Detailed Study Notes</h4>
                <pre className="notes-markdown-pre">{notes.detailedNotes}</pre>
              </div>

              {notes.examples.length > 0 && (
                <div className="notes-section">
                  <h4>Worked Examples</h4>
                  <div className="def-grid">
                    {notes.examples.map((ex, i) => (
                      <div key={i} className="def-card">
                        <b>{ex.title}</b>
                        <p>{ex.explanation}</p>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {notes.comparisonTable && notes.comparisonTable.headers.length > 0 && (
                <div className="notes-section">
                  <h4>Comparison Table</h4>
                  <div className="table-scroll">
                    <table className="comparison-table">
                      <thead>
                        <tr>{notes.comparisonTable.headers.map((h, i) => <th key={i}>{h}</th>)}</tr>
                      </thead>
                      <tbody>
                        {notes.comparisonTable.rows.map((row, r) => (
                          <tr key={r}>{row.map((cell, c) => <td key={c}>{cell}</td>)}</tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {notes.seriesParts.length > 0 && (
                <div className="notes-section">
                  <h4>Sequential Series Notes</h4>
                  <div className="series-list">
                    {notes.seriesParts.map(part => (
                      <div key={part.partNumber} className="series-card">
                        <span className="pill-tag">Part {part.partNumber}</span>
                        <h5>{part.heading}</h5>
                        <p>{part.summary}</p>
                        <ul>
                          {part.keyPoints.map((kp, i) => <li key={i}>{kp}</li>)}
                        </ul>
                        <small className="continuity-bridge">Continuity bridge: {part.connectionToNext}</small>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {tab === 'mindmap' && (
        <div className="studio-stack">
          <MindMapStudio root={notes?.mindMap || null} title={notes?.title || topic || 'Study Mind Map'} />
          {!notes && (
            <div className="panel studio-card">
              <p className="muted-copy">
                Generate Smart Notes above to populate this interactive Mind Map with your chapter’s concept hierarchy.
              </p>
              <button type="button" className="primary-btn" onClick={() => void generateNotes()} disabled={notesBusy}>
                {notesBusy ? <><LoaderCircle size={15} className="spin" /> Generating…</> : <><Sparkles size={15} /> Generate Notes & Mind Map</>}
              </button>
            </div>
          )}
        </div>
      )}

      {tab === 'animations' && (
        <AnimationStudio
          defaultTopic={topic}
          defaultSubject={subject}
          grade={grade}
          sourceText={combinedSourceText}
          workspaceRole="student"
        />
      )}

      {tab === 'anatomy' && (
        <AnatomyStudio
          scene={explorerScene}
          onSceneChange={setExplorerScene}
          topic={topic}
          grade={grade}
          context={orchestrationSourceText}
        />
      )}
      {tab === 'physics' && (
        <PhysicsStudio
          spec={simulationSpec}
          onSpecChange={setSimulationSpec}
          topic={topic}
          subject={subject}
          grade={grade}
          context={orchestrationSourceText}
        />
      )}
      {tab === 'problem' && (
        <ProblemVisualizer
          topic={topic}
          subject={subject}
          grade={grade}
          context={combinedSourceText}
          onNotice={onNotice}
        />
      )}

      {tab === 'discovery' && (
        <div className="panel studio-card">
          <div className="panel-heading compact-inline">
            <div className="step-number"><Search size={15} /></div>
            <div>
              <h2>Video & Academic Research Discovery</h2>
              <p>Live search across YouTube Data API v3 and OpenAlex scholarly works — no fabricated links.</p>
            </div>
          </div>

          <div className="studio-form-row">
            <input
              className="studio-input studio-grow"
              value={discQuery}
              onChange={e => setDiscQuery(e.target.value)}
              onKeyDown={e => {
                if (e.key === 'Enter') void runDiscovery();
              }}
              placeholder={topic ? `Search "${topic}" or enter another topic…` : 'Search any concept, theorem, or historical event…'}
            />
            <button type="button" className="primary-btn" onClick={() => void runDiscovery()} disabled={discBusy}>
              {discBusy ? <><LoaderCircle size={15} className="spin" /> Searching…</> : <><Search size={15} /> Search Sources</>}
            </button>
          </div>

          <div className="discovery-columns">
            <div>
              <h3><Youtube size={16} /> Educational Videos (YouTube)</h3>
              {videoErr && <p className="inline-error"><AlertCircle size={14} /> {videoErr}</p>}
              {videos.length === 0 && !videoErr ? (
                <p className="muted-copy">Run a search to discover real YouTube educational videos.</p>
              ) : (
                <div className="video-list">
                  {videos.map(v => (
                    <a key={v.id} className="video-result" href={v.url} target="_blank" rel="noreferrer">
                      <img src={v.thumbnail} alt="" />
                      <span>
                        <b>{v.title}</b>
                        <small>{v.channel}{v.duration ? ` · ${v.duration}` : ''}</small>
                      </span>
                      <ArrowUpRight size={14} />
                    </a>
                  ))}
                </div>
              )}
            </div>

            <div>
              <h3><BookOpen size={16} /> Research & Papers (OpenAlex)</h3>
              {paperErr && <p className="inline-error"><AlertCircle size={14} /> {paperErr}</p>}
              {papers.length === 0 && !paperErr ? (
                <p className="muted-copy">OpenAlex works even without an API key — run a search to fetch scholarly articles.</p>
              ) : (
                <div className="paper-list">
                  {papers.map(p => (
                    <div key={p.id} className="paper-card">
                      <b>{p.title}</b>
                      <small>
                        {p.authors.join(', ') || 'Unknown authors'} {p.year ? `(${p.year})` : ''} · Cited {p.citedByCount}x
                      </small>
                      {p.abstractSnippet && <p>{p.abstractSnippet}</p>}
                      <div className="paper-links">
                        {p.openAccessUrl && (
                          <a href={p.openAccessUrl} target="_blank" rel="noreferrer">
                            Open Access PDF <ExternalLink size={12} />
                          </a>
                        )}
                        {p.doiUrl && (
                          <a href={p.doiUrl} target="_blank" rel="noreferrer">
                            DOI Link <ExternalLink size={12} />
                          </a>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {tab === 'call' && (
        <VoiceStudio
          mode="call"
          defaultTopic={topic || notes?.title || 'Study Topic'}
          defaultContext={combinedSourceText}
          projectId={projectId || undefined}
        />
      )}

      {tab === 'blurting' && (
        <div className="panel studio-card">
          <div className="panel-heading compact-inline">
            <div className="step-number"><Brain size={15} /></div>
            <div>
              <h2>Blurting — Active Recall Practice</h2>
              <p>Hide your notes and write everything you remember in your own words. StudyStein evaluates conceptual accuracy, gaps, and misconceptions.</p>
            </div>
          </div>

          <label className="field-label" htmlFor="blurt-recall">YOUR RECALL FROM MEMORY</label>
          <textarea
            id="blurt-recall"
            className="prompt-box"
            rows={7}
            value={recallText}
            onChange={e => setRecallText(e.target.value)}
            placeholder="Write down all concepts, steps, causes, formulas, or connections you recall without looking at your textbook…"
          />

          <div className="studio-btn-group">
            <button type="button" className="primary-btn" onClick={() => void evaluateBlurtingSession()} disabled={blurtBusy || recallText.trim().length < 10}>
              {blurtBusy ? <><LoaderCircle size={15} className="spin" /> Evaluating Recall…</> : <><MessageSquareText size={15} /> Evaluate Conceptual Recall</>}
            </button>
          </div>

          {blurtResult && (
            <div className="blurt-report">
              <div className="blurt-score-row">
                <div className="score-badge">{blurtResult.coverageScore}%</div>
                <div>
                  <b>Conceptual Coverage Score</b>
                  <p>{blurtResult.conceptualSummary}</p>
                </div>
              </div>

              <div className="blurt-columns">
                <div className="def-card">
                  <b>Remembered Accurately</b>
                  <ul>{blurtResult.rememberedIdeas.map((x, i) => <li key={i}>{x}</li>)}</ul>
                </div>
                <div className="def-card">
                  <b>Missing Key Ideas</b>
                  <ul>{blurtResult.missingIdeas.map((x, i) => <li key={i}>{x}</li>)}</ul>
                </div>
              </div>

              {blurtResult.misunderstandings.length > 0 && (
                <div className="notes-section">
                  <h4>Misunderstandings to Correct</h4>
                  {blurtResult.misunderstandings.map((m, i) => (
                    <div key={i} className="misconception-card">
                      <b>Your idea:</b> {m.claim}
                      <br />
                      <b>Correction:</b> {m.correction}
                    </div>
                  ))}
                </div>
              )}

              <div className="def-card">
                <b>Concept Connections & Sections to Revisit</b>
                <p>{blurtResult.conceptConnections}</p>
                {blurtResult.sectionsToRevisit.length > 0 && (
                  <p><b>Revisit:</b> {blurtResult.sectionsToRevisit.join(', ')}</p>
                )}
                <p>{blurtResult.feedback}</p>
              </div>
            </div>
          )}
        </div>
      )}

      {tab === 'quiz' && (
        <div className="panel studio-card">
          <div className="panel-heading compact-inline">
            <div className="step-number"><CheckCircle2 size={15} /></div>
            <div>
              <h2>Student Knowledge Check</h2>
              <p>
                Difficulty is adapted automatically from your study mode and recent accuracy — focus cleanly on mastery.
              </p>
            </div>
            <button type="button" className="primary-btn" onClick={() => void generateAdaptiveQuiz()} disabled={quizBusy}>
              {quizBusy ? <><LoaderCircle size={15} className="spin" /> Creating Quiz…</> : <><Sparkles size={15} /> Start Knowledge Quiz</>}
            </button>
          </div>

          {!quiz ? (
            <div className="studio-empty">
              <CheckCircle2 size={28} />
              <b>Adaptive student quiz ready</b>
              <p>Click Start Knowledge Quiz to generate questions calibrated automatically for {studyMode === 'revision' ? 'Exam Revision' : 'First-time Learning'}.</p>
            </div>
          ) : (
            <div className="quiz-stage">
              <div className="quiz-meta-banner">
                <b>{quiz.title}</b>
                <span className="pill-tag">Auto-calibrated: {quiz.derivedDifficulty}</span>
                <p>{quiz.rationale}</p>
              </div>

              {quiz.questions.map((q, idx) => (
                <div key={q.id} className="question-card">
                  <div className="question-top">
                    <span>Question {idx + 1} · {q.concept}</span>
                    <span>{q.type}</span>
                  </div>
                  <p className="question-text">{q.question}</p>
                  <div className="choice-stack">
                    {(q.choices || []).map((c, ci) => (
                      <label key={ci} className={`choice-option ${quizAnswers[q.id] === ci ? 'selected' : ''}`}>
                        <input
                          type="radio"
                          name={`sq-${q.id}`}
                          checked={quizAnswers[q.id] === ci}
                          onChange={() => setQuizAnswers(prev => ({ ...prev, [q.id]: ci }))}
                        />
                        <span>{c}</span>
                      </label>
                    ))}
                  </div>
                </div>
              ))}

              <button
                type="button"
                className="primary-btn"
                onClick={() => void submitStudentQuiz()}
                disabled={gradeBusy || !quizId || quiz.questions.some(question => quizAnswers[question.id] === undefined)}
              >
                {gradeBusy ? <><LoaderCircle size={15} className="spin" /> Grading…</> : 'Submit Quiz & Inspect Mistakes'}
              </button>

              {gradeResult && (
                <div className="blurt-report">
                  <div className="blurt-score-row">
                    <div className="score-badge">{gradeResult.percentage}%</div>
                    <div>
                      <b>Score: {gradeResult.score} / {gradeResult.total}</b>
                      <p>
                        {gradeResult.weakConcepts.length
                          ? `Concepts to reinforce: ${gradeResult.weakConcepts.join(', ')}`
                          : 'Every tested concept answered accurately.'}
                      </p>
                    </div>
                  </div>
                  <ul>
                    {gradeResult.recommendations.map((rec, i) => <li key={i}>{rec}</li>)}
                  </ul>
                  {gradeResult.breakdown.map((b, i) => (
                    <div key={b.id} className={`misconception-card ${b.correct ? 'ok' : ''}`}>
                      <b>Q{i + 1}: {b.correct ? 'Correct' : 'Needs review'}</b> — {b.question}
                      <br />
                      <small>Answer: {b.correctAnswer} · {b.explanation}</small>
                    </div>
                  ))}
                  <div className="studio-btn-group">
                    <button type="button" className="secondary-btn" onClick={() => { setTab('progress'); void loadProgress(); }}>
                      <History size={14} /> Open Progress & Review Queue
                    </button>
                    {gradeResult.weakConcepts.length > 0 && (
                      <button type="button" className="primary-btn" onClick={() => { setStudyMode('revision'); setTab('blurting'); }}>
                        <Brain size={14} /> Practice weak concepts with Blurting
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {tab === 'progress' && (
        <ProgressDashboard
          overview={masteryOverview}
          quizzes={progress.quizzes}
          blurting={progress.blurting}
          busy={progressBusy}
          error={progressError}
          onRefresh={() => void loadProgress()}
          onOpenChapter={openLinkedChapter}
          onReviewConcept={handleReviewConcept}
        />
      )}
    </div>
  );
}
