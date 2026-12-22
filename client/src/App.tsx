import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  AlertCircle,
  ArrowDownToLine,
  ArrowUpRight,
  BookOpen,
  Check,
  Clock3,
  FileText,
  Film,
  FolderOpen,
  GraduationCap,
  HelpCircle,
  LoaderCircle,
  LogOut,
  Menu,
  Presentation,
  RefreshCw,
  Settings,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  UserCheck,
  WandSparkles,
  X,
  Youtube,
} from 'lucide-react';
import { api, apiBlob, setAuthRefresher, setAuthToken } from './api';
import type { ExportItem, Format, Lesson, Material, Project, WorkspaceRole } from './types';
import { AdminWorkspace } from './components/AdminWorkspace';
const StudentWorkspace = lazy(() => import('./components/StudentWorkspace').then(module => ({ default: module.StudentWorkspace })));
const TeacherWorkspace = lazy(() => import('./components/TeacherWorkspace').then(module => ({ default: module.TeacherWorkspace })));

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

const formatBytes = (n = 0) => (n < 1024 ? `${n} B` : n < 1048576 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1048576).toFixed(1)} MB`);

export default function App() {
  const [workspaceRole, setWorkspaceRole] = useState<WorkspaceRole>('teacher');
  const [view, setView] = useState<'create' | 'projects' | 'exports' | 'settings'>('create');
  const [menuOpen, setMenuOpen] = useState(false);

  // Teacher Lesson Composer state (lifted so My Projects / Exports integrate seamlessly)
  const [topic, setTopic] = useState('');
  const [subject, setSubject] = useState('Science');
  const [grade, setGrade] = useState('9');
  const [curriculum, setCurriculum] = useState('CBSE');
  const [prompt, setPrompt] = useState('Explain the key ideas clearly, show how the process works, and finish with a short knowledge check.');
  const [outputs, setOutputs] = useState<Format[]>(['pptx', 'pdf']);
  const [projectId, setProjectId] = useState('');
  const [materials, setMaterials] = useState<Material[]>([]);
  const [pastedText, setPastedText] = useState('');
  const [uploadBusy, setUploadBusy] = useState(false);
  const [uploadError, setUploadError] = useState('');
  const [busy, setBusy] = useState(false);
  const [busyLabel, setBusyLabel] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [lesson, setLesson] = useState<Lesson | null>(null);
  const [exportsList, setExportsList] = useState<ExportItem[]>([]);
  const [projects, setProjects] = useState<Project[]>([]);
  const [providers, setProviders] = useState<Record<string, boolean>>({});
  const [deploymentInfo, setDeploymentInfo] = useState<{
    platform?: string;
    supabase?: { configured?: boolean; authEnabled?: boolean; storageEnabled?: boolean };
  }>({});
  const [statusLoading, setStatusLoading] = useState(true);

  // Optional Supabase Auth (in-memory Bearer token only)
  const [authStatus, setAuthStatus] = useState<{
    authEnabled: boolean;
    authenticated: boolean;
    user: { userId: string; email: string; role: WorkspaceRole } | null;
  }>({ authEnabled: false, authenticated: false, user: null });
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authMode, setAuthMode] = useState<'signin' | 'signup'>('signin');
  const [authEmail, setAuthEmail] = useState('');
  const [authPassword, setAuthPassword] = useState('');
  const [authSignupRole, setAuthSignupRole] = useState<'student' | 'teacher'>('student');
  const [teacherCode, setTeacherCode] = useState('');
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState('');
  const [authNotice, setAuthNotice] = useState('');
  const [showResendConfirmation, setShowResendConfirmation] = useState(false);
  const [resendBusy, setResendBusy] = useState(false);

  const didTryRefreshRef = useRef(false);
  const didCheckHashRef = useRef(false);

  const resetWorkspaceState = useCallback(() => {
    setProjectId('');
    setTopic('');
    setLesson(null);
    setMaterials([]);
    setPastedText('');
    setProjects([]);
    setExportsList([]);
    setUploadError('');
    setView('create');
  }, []);

  const refreshData = useCallback(async () => {
    try {
      const [s, initialAuth] = await Promise.all([
        api<{ providers: Record<string, boolean>; deployment?: typeof deploymentInfo }>('/api/status'),
        api<typeof authStatus>('/api/auth/status'),
      ]);
      setProviders(s.providers);
      setDeploymentInfo(s.deployment || {});

      let a = initialAuth;
      if (a.authEnabled && !a.authenticated && !didTryRefreshRef.current) {
        didTryRefreshRef.current = true;
        try {
          const refreshed = await api<{ accessToken: string; user: { userId: string; email: string; role: WorkspaceRole } }>('/api/auth/refresh', {
            method: 'POST',
            credentials: 'same-origin',
            headers: { 'X-Requested-With': 'StudyStein' },
          });
          setAuthToken(refreshed.accessToken);
          a = { authEnabled: true, authenticated: true, user: refreshed.user };
        } catch {
          setAuthToken(null);
        }
      }

      setAuthStatus(a);
      setAuthModalOpen(a.authEnabled && !a.authenticated);
      if (a.authEnabled && !a.authenticated) {
        setProjects([]);
        setExportsList([]);
        return;
      }

      const [p, e] = await Promise.all([
        api<{ projects: Project[] }>('/api/projects'),
        api<{ exports: ExportItem[] }>('/api/exports'),
      ]);
      setProjects(p.projects);
      setExportsList(e.exports);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not connect to the StudyStein service.');
    } finally {
      setStatusLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!authStatus.authEnabled || !authStatus.authenticated || !authStatus.user) return;
    setWorkspaceRole(authStatus.user.role);
  }, [authStatus]);

  useEffect(() => {
    setAuthRefresher(async () => {
      try {
        const refreshed = await api<{ accessToken: string; user: { userId: string; email: string; role: WorkspaceRole } }>('/api/auth/refresh', {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'X-Requested-With': 'StudyStein' },
        });
        setAuthStatus({ authEnabled: true, authenticated: true, user: refreshed.user });
        return refreshed.accessToken;
      } catch {
        setAuthStatus(prev => ({ ...prev, authenticated: false, user: null }));
        setAuthModalOpen(prev => prev || true);
        return null;
      }
    });
    return () => setAuthRefresher(null);
  }, []);

  useEffect(() => {
    const rawHash = window.location.hash;
    const rawSearch = window.location.search;
    const searchParams = new URLSearchParams(rawSearch);
    const queryError = searchParams.get('error_description');
    if (queryError && !didCheckHashRef.current) {
      didCheckHashRef.current = true;
      searchParams.delete('error_description');
      searchParams.delete('error');
      searchParams.delete('error_code');
      const nextSearch = searchParams.toString();
      window.history.replaceState(null, '', `${window.location.pathname}${nextSearch ? `?${nextSearch}` : ''}${rawHash}`);
      setAuthError(queryError.replace(/\+/g, ' '));
      setAuthModalOpen(true);
      void refreshData();
      return;
    }

    if (rawHash && !didCheckHashRef.current && (rawHash.includes('access_token=') || rawHash.includes('error_description='))) {
      didCheckHashRef.current = true;
      const hashParams = new URLSearchParams(rawHash.replace(/^#/, ''));
      const accessToken = hashParams.get('access_token');
      const refreshToken = hashParams.get('refresh_token');
      const hashError = hashParams.get('error_description');
      // Immediately strip tokens/errors from URL bar and history.
      window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}`);

      if (hashError) {
        setAuthError(hashError.replace(/\+/g, ' '));
        setAuthModalOpen(true);
        void refreshData();
        return;
      }
      if (accessToken) {
        void (async () => {
          try {
            const verified = await api<{ accessToken: string; user: { userId: string; email: string; role: WorkspaceRole } }>('/api/auth/session', {
              method: 'POST',
              credentials: 'same-origin',
              headers: { 'content-type': 'application/json', 'X-Requested-With': 'StudyStein' },
              body: JSON.stringify({ accessToken, ...(refreshToken ? { refreshToken } : {}) }),
            });
            resetWorkspaceState();
            setError('');
            setAuthToken(verified.accessToken);
            setAuthStatus({ authEnabled: true, authenticated: true, user: verified.user });
            setWorkspaceRole(verified.user.role);
            setAuthModalOpen(false);
            setAuthError('');
            setAuthNotice('');
            setShowResendConfirmation(false);
            didTryRefreshRef.current = false;
            setNotice(`Email verified! Signed in as ${verified.user.email}.`);
            await refreshData();
          } catch (e) {
            setAuthError(e instanceof Error ? e.message : 'Verification link is invalid or expired.');
            setAuthModalOpen(true);
            await refreshData();
          }
        })();
        return;
      }
    }

    void refreshData();
    if ('serviceWorker' in navigator) {
      void navigator.serviceWorker.register('/sw.js').catch(() => {});
    }
  }, [refreshData, resetWorkspaceState]);

  const completedCount = useMemo(() => exportsList.filter(x => x.status === 'complete').length, [exportsList]);
  const toggleFormat = (format: Format) =>
    setOutputs(current => (current.includes(format) ? current.filter(x => x !== format) : [...current, format]));

  const uploadFiles = async (fileList: FileList | null) => {
    if (!fileList?.length) return;
    setUploadError('');
    setUploadBusy(true);
    try {
      const form = new FormData();
      for (const file of Array.from(fileList)) form.append('files', file);
      if (projectId) form.append('projectId', projectId);
      if (topic) form.append('topic', topic);
      form.append('workspaceType', workspaceRole === 'student' ? 'student' : 'teacher');
      const result = await api<{ projectId: string; materials: Material[] }>('/api/materials/upload', { method: 'POST', body: form });
      setProjectId(result.projectId);
      setMaterials(current => [...current, ...result.materials]);
      setNotice(`${result.materials.length} material${result.materials.length === 1 ? '' : 's'} extracted and ready to use.`);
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

  const removeMaterial = async (id: string) => {
    try {
      await api(`/api/materials/${id}`, { method: 'DELETE' });
      setMaterials(items => items.filter(item => item.id !== id));
      setNotice('The uploaded file and extracted text were removed from storage.');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not remove this material.');
    }
  };

  const generate = async () => {
    setError('');
    setNotice('');
    setBusy(true);
    setBusyLabel('Understanding your lesson…');
    try {
      const result = await api<{ project: Project; lesson: Lesson; provider: string; materials: Material[]; exports: ExportItem[] }>('/api/generate', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          projectId: projectId || undefined,
          workspaceType: 'teacher',
          topic: topic.trim() || undefined,
          subject,
          grade,
          curriculum,
          prompt,
          materialIds: materials.map(x => x.id),
          pastedText: pastedText.trim() || undefined,
          outputs,
        }),
      });
      setProjectId(result.project.id);
      setLesson(result.lesson);
      setProjects(current => [result.project, ...current.filter(x => x.id !== result.project.id)]);
      setExportsList(current => [...result.exports.filter(x => x.id), ...current]);
      const failed = result.exports.filter(x => x.status === 'failed');
      setNotice(
        `Lesson generated with ${result.provider}. ${result.exports.filter(x => x.status === 'complete').length} file export(s) validated${failed.length ? `; ${failed.length} export(s) failed` : ''}.`,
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
      const data = await api<{ project: Project & { lesson: Lesson | null; prompt?: string }; materials: Material[]; exports: ExportItem[] }>(`/api/projects/${id}`);
      setProjectId(id);
      setTopic(data.project.title);
      setGrade(data.project.grade || '');
      setSubject(data.project.subject || '');
      setLesson(data.project.lesson);
      setMaterials(data.materials);
      setExportsList(current => [...(data.exports as ExportItem[]), ...current.filter(x => x.project_id !== id)]);
      setWorkspaceRole('teacher');
      setView('create');
      setNotice('Project opened.');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Project could not be opened.');
    }
  };

  const saveLesson = async () => {
    if (!lesson || !projectId) return;
    setError('');
    try {
      const result = await api<{ lesson: Lesson }>(`/api/projects/${projectId}/lesson`, {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ lesson }),
      });
      setLesson(result.lesson);
      setNotice('Lesson edits saved.');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save edits.');
    }
  };

  const exportMore = async (formats: Format[]) => {
    if (!projectId || !lesson) return;
    setBusy(true);
    setBusyLabel(`Preparing ${formats.map(x => formatLabels[x]).join(', ')}…`);
    setError('');
    try {
      const result = await api<{ exports: ExportItem[] }>(`/api/projects/${projectId}/exports`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ formats }),
      });
      setExportsList(current => [...result.exports.filter(x => x.id), ...current]);
      await refreshData();
      const failed = result.exports.filter(x => x.status === 'failed');
      setNotice(failed.length ? `${failed.length} requested export(s) failed; details are in Exports.` : 'Export ready. The file passed its local integrity check.');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Export failed.');
    } finally {
      setBusy(false);
      setBusyLabel('');
    }
  };

  const downloadExport = async (item: ExportItem) => {
    if (!item.id) return;
    setError('');
    try {
      const blob = await apiBlob(`/api/exports/${item.id}/download`);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = item.file_name || item.fileName || `studystein-export.${item.format}`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not download export.');
    }
  };

  const handleResendConfirmation = async () => {
    const normalizedEmail = authEmail.trim().toLowerCase();
    if (!normalizedEmail) {
      setAuthError('Enter your email address above first.');
      return;
    }
    setResendBusy(true);
    setAuthError('');
    setAuthNotice('');
    try {
      const res = await api<{ ok: boolean; message: string }>('/api/auth/resend-confirmation', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'content-type': 'application/json', 'X-Requested-With': 'StudyStein' },
        body: JSON.stringify({ email: normalizedEmail }),
      });
      setAuthNotice(res.message);
    } catch (e) {
      setAuthError(e instanceof Error ? e.message : 'Could not resend confirmation email.');
    } finally {
      setResendBusy(false);
    }
  };

  const handleAuthSubmit = async (ev: FormEvent) => {
    ev.preventDefault();
    setAuthBusy(true);
    setError('');
    setNotice('');
    setAuthError('');
    setAuthNotice('');
    const normalizedEmail = authEmail.trim().toLowerCase();
    try {
      if (authMode === 'signin') {
        const res = await api<{ accessToken: string; user: { userId: string; email: string; role: WorkspaceRole } }>('/api/auth/signin', {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'content-type': 'application/json', 'X-Requested-With': 'StudyStein' },
          body: JSON.stringify({ email: normalizedEmail, password: authPassword }),
        });
        resetWorkspaceState();
        setAuthToken(res.accessToken);
        setAuthStatus({ authEnabled: true, authenticated: true, user: res.user });
        setWorkspaceRole(res.user.role);
        setAuthModalOpen(false);
        setShowResendConfirmation(false);
        didTryRefreshRef.current = false;
        setNotice(`Signed in as ${res.user.email}.`);
        await refreshData();
      } else {
        const res = await api<{ accessToken: string | null; user: { userId: string; email: string; role: WorkspaceRole } | null; needsEmailVerification: boolean }>('/api/auth/signup', {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'content-type': 'application/json', 'X-Requested-With': 'StudyStein' },
          body: JSON.stringify({
            email: normalizedEmail,
            password: authPassword,
            role: authSignupRole,
            ...(authSignupRole === 'teacher' ? { teacherCode } : {}),
          }),
        });
        setTeacherCode('');
        if (res.accessToken && res.user) {
          resetWorkspaceState();
          setAuthToken(res.accessToken);
          setAuthStatus({ authEnabled: true, authenticated: true, user: res.user });
          setWorkspaceRole(res.user.role);
          setAuthModalOpen(false);
          setShowResendConfirmation(false);
          didTryRefreshRef.current = false;
          setNotice(`Account created for ${res.user.email}.`);
          await refreshData();
        } else {
          setAuthMode('signin');
          setShowResendConfirmation(true);
          setAuthNotice('Account created! Check your email to confirm before signing in. If using Supabase free tier and no email arrives, click Resend below or turn off "Confirm email" in Supabase Auth settings.');
        }
      }
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'Authentication failed.';
      setAuthError(msg);
      if (/not been confirmed|not confirmed/i.test(msg)) {
        setShowResendConfirmation(true);
      }
    } finally {
      setAuthPassword('');
      setAuthBusy(false);
    }
  };

  const signOut = async () => {
    try {
      await api('/api/auth/signout', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'X-Requested-With': 'StudyStein' },
      });
    } catch {
      // Proceed with local sign-out even if server revocation fails.
    }
    didTryRefreshRef.current = true;
    setAuthToken(null);
    resetWorkspaceState();
    setError('');
    setAuthError('');
    setAuthNotice('');
    setShowResendConfirmation(false);
    setAuthStatus(prev => ({ ...prev, authenticated: false, user: null }));
    setAuthMode('signin');
    setAuthModalOpen(true);
    setNotice('Signed out of cloud session.');
    await refreshData();
  };

  const availableRoles: WorkspaceRole[] = !authStatus.authEnabled
    ? ['student', 'teacher']
    : authStatus.authenticated && authStatus.user?.role === 'teacher'
      ? ['teacher', 'student']
      : authStatus.authenticated && authStatus.user?.role === 'admin'
        ? ['admin']
        : authStatus.authenticated
          ? ['student']
          : [];
  const navItems = [
    { id: 'create' as const, label: workspaceRole === 'student' ? 'Study Studio' : workspaceRole === 'admin' ? 'Admin' : 'Create', icon: WandSparkles },
    { id: 'projects' as const, label: 'My Projects', icon: FolderOpen },
    { id: 'exports' as const, label: 'Exports', icon: ArrowDownToLine },
    { id: 'settings' as const, label: 'Settings', icon: Settings },
  ];

  const aiProvidersList = [
    { key: 'gemini', label: 'Google Gemini', desc: 'Primary lesson, notes, mind map & quiz engine' },
    { key: 'groq', label: 'Groq', desc: 'Fast Llama inference & Whisper audio fallback' },
    { key: 'openrouter', label: 'OpenRouter', desc: 'Multi-model routing fallback' },
    { key: 'mistral', label: 'Mistral AI', desc: 'European open-weights reasoning route' },
    { key: 'nvidia', label: 'NVIDIA NIM', desc: 'Accelerated NIM LLM endpoint' },
    { key: 'huggingface', label: 'Hugging Face', desc: 'Router inference API' },
    { key: 'cohere', label: 'Cohere', desc: 'Command reasoning + document rerank' },
  ];

  const connectedAiCount = aiProvidersList.filter(p => providers[p.key]).length;

  return (
    <div className="app-shell">
      <aside className={`sidebar ${menuOpen ? 'sidebar-open' : ''}`}>
        <div className="brand-lockup">
          <img src="/brand-mark.svg" alt="" />
          <span><b>StudyStein</b><small>MAKE KNOWLEDGE COME ALIVE</small></span>
          <button className="icon-btn sidebar-close" aria-label="Close navigation" onClick={() => setMenuOpen(false)}>
            <X size={18} />
          </button>
        </div>

        <div className="workspace-label">WORKSPACE MODE</div>
        <div className="role-switcher" role="group" aria-label="Workspace selector">
          {([
            ['teacher', 'Teacher', GraduationCap],
            ['student', 'Student', BookOpen],
            ['admin', 'Admin', ShieldAlert],
          ] as const).filter(([roleId]) => availableRoles.includes(roleId)).map(([roleId, roleLabel, RoleIcon]) => (
            <button
              key={roleId}
              type="button"
              className={`role-btn ${workspaceRole === roleId ? 'active' : ''}`}
              onClick={() => {
                setWorkspaceRole(roleId);
                setView('create');
                setMenuOpen(false);
                setError('');
              }}
            >
              <RoleIcon size={14} />
              <span>{roleLabel}</span>
            </button>
          ))}
        </div>

        <nav aria-label="Main navigation" className="main-nav">
          {navItems.map(item => (
            <button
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
              {item.id === 'exports' && completedCount > 0 && <small className="nav-count">{completedCount}</small>}
            </button>
          ))}
        </nav>

        <div className="sidebar-divider" />
        <div className="recent-head">
          <span>RECENT PROJECTS</span>
          <button className="icon-btn mini" aria-label="Refresh projects" onClick={() => void refreshData()}>
            <RefreshCw size={14} />
          </button>
        </div>
        <div className="recent-list">
          {projects.slice(0, 5).map(item => (
            <button key={item.id} className={`recent-item ${item.id === projectId ? 'selected' : ''}`} onClick={() => void loadProject(item.id)}>
              <span className="recent-dot" />
              <span className="recent-title">{item.title}</span>
            </button>
          ))}
          {projects.length === 0 && <p className="empty-note">Your lesson projects will appear here.</p>}
        </div>

        <div className="sidebar-bottom">
          <div className={`service-pill ${connectedAiCount > 0 ? 'online' : ''}`}>
            <span />
            <span>{connectedAiCount > 0 ? `${connectedAiCount} AI provider(s) connected` : 'Local workspace'}</span>
          </div>
          <button className="help-link" onClick={() => { setView('settings'); setMenuOpen(false); }}>
            <HelpCircle size={16} /> Help & configuration
          </button>
          <div className="company-note">A Productivity Paradise product</div>
        </div>
      </aside>

      {menuOpen && <button className="sidebar-scrim" onClick={() => setMenuOpen(false)} aria-label="Close menu" />}

      <main className="main-area">
        <header className="topbar">
          <button className="icon-btn mobile-menu" aria-label="Open navigation" onClick={() => setMenuOpen(true)}>
            <Menu size={21} />
          </button>
          <div className="crumb">
            <span>{workspaceRole[0].toUpperCase() + workspaceRole.slice(1)}</span>
            <span className="crumb-sep">/</span>
            <b>{navItems.find(x => x.id === view)?.label}</b>
          </div>

          <div className="topbar-right">
            <div className="topbar-role-pills" aria-label="Quick workspace switch">
              {availableRoles.map(r => (
                <button
                  key={r}
                  type="button"
                  className={`top-role-pill ${workspaceRole === r ? 'active' : ''}`}
                  onClick={() => {
                    setWorkspaceRole(r);
                    setView('create');
                  }}
                >
                  {r[0].toUpperCase() + r.slice(1)}
                </button>
              ))}
            </div>
            <span className="private-label">
              <ShieldCheck size={15} /> {authStatus.authenticated ? authStatus.user?.email : deploymentInfo.platform === 'vercel' ? 'Vercel + Server APIs' : 'Local & private'}
            </span>
            {authStatus.authEnabled && (
              authStatus.authenticated ? (
                <button type="button" className="secondary-btn" onClick={() => void signOut()} title="Sign out">
                  <LogOut size={14} /> Sign out
                </button>
              ) : (
                <button type="button" className="secondary-btn" onClick={() => setAuthModalOpen(true)}>
                  <UserCheck size={14} /> Sign in
                </button>
              )
            )}
            <button
              className="avatar"
              aria-label="StudyStein profile"
              onClick={() => (authStatus.authEnabled && !authStatus.authenticated ? setAuthModalOpen(true) : setView('settings'))}
            >
              {authStatus.user?.email?.[0]?.toUpperCase() || 'S'}
            </button>
          </div>
        </header>

        <div className="page-wrap">
          {error && (
            <div className="alert error-alert" role="alert">
              <AlertCircle size={18} />
              <span>{error}</span>
              <button className="icon-btn" aria-label="Dismiss" onClick={() => setError('')}><X size={16} /></button>
            </div>
          )}
          {notice && (
            <div className="alert success-alert" role="status">
              <Check size={17} />
              <span>{notice}</span>
              <button className="icon-btn" aria-label="Dismiss" onClick={() => setNotice('')}><X size={16} /></button>
            </div>
          )}

          {(!authStatus.authEnabled || authStatus.authenticated) && (
            <>
              {workspaceRole === 'admin' && view === 'create' && <AdminWorkspace key={authStatus.user?.userId || 'local'} />}

              <Suspense fallback={<div className="studio-empty" role="status"><LoaderCircle size={24} className="spin" /><b>Opening workspace…</b></div>}>
                {workspaceRole === 'student' && view === 'create' && (
                  <StudentWorkspace
                    key={authStatus.user?.userId || 'local'}
                    sessionScopeKey={authStatus.user?.userId || 'local'}
                    onError={setError}
                    onNotice={setNotice}
                  />
                )}

                {workspaceRole === 'teacher' && view === 'create' && (
                  <TeacherWorkspace
                    key={authStatus.user?.userId || 'local'}
                    topic={topic}
                    setTopic={setTopic}
                    subject={subject}
                    setSubject={setSubject}
                    grade={grade}
                    setGrade={setGrade}
                    curriculum={curriculum}
                    setCurriculum={setCurriculum}
                    prompt={prompt}
                    setPrompt={setPrompt}
                    outputs={outputs}
                    toggleFormat={toggleFormat}
                    projectId={projectId}
                    materials={materials}
                    pastedText={pastedText}
                    setPastedText={setPastedText}
                    uploadBusy={uploadBusy}
                    uploadError={uploadError}
                    onFileChange={onFileChange}
                    removeMaterial={removeMaterial}
                    busy={busy}
                    busyLabel={busyLabel}
                    generate={generate}
                    lesson={lesson}
                    setLesson={setLesson}
                    saveLesson={saveLesson}
                    exportMore={exportMore}
                    exportsList={exportsList}
                    onOpenExports={() => setView('exports')}
                    onError={setError}
                    onNotice={setNotice}
                  />
                )}
              </Suspense>
            </>
          )}

          {view === 'projects' && (
            <section className="content-view">
              <div className="view-head">
                <div><div className="eyebrow">YOUR WORK</div><h1>My Projects</h1><p>Lessons and study sessions created in this workspace.</p></div>
                <button className="primary-btn" onClick={() => setView('create')}><WandSparkles size={17} /> New lesson</button>
              </div>
              {projects.length === 0 ? (
                <div className="empty-panel panel">
                  <FolderOpen size={28} />
                  <b>No projects yet</b>
                  <p>Generate a lesson and it will be saved here automatically.</p>
                  <button className="secondary-btn" onClick={() => setView('create')}>Start a lesson</button>
                </div>
              ) : (
                <div className="project-grid">
                  {projects.map(p => (
                    <button key={p.id} className="project-card panel" onClick={() => void loadProject(p.id)}>
                      <div className="project-icon"><BookOpen size={19} /></div>
                      <span className="project-status">{p.status || 'saved'}</span>
                      <h3>{p.title}</h3>
                      <p>{[p.subject, p.grade ? `Grade ${p.grade}` : null].filter(Boolean).join(' · ') || 'Lesson draft'}</p>
                      <div className="project-foot">
                        <span><Clock3 size={13} /> Updated {new Date(p.updatedAt || p.updated_at || p.created_at || Date.now()).toLocaleDateString()}</span>
                        <ArrowUpRight size={16} />
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </section>
          )}

          {view === 'exports' && (
            <section className="content-view">
              <div className="view-head">
                <div><div className="eyebrow">DOWNLOADS</div><h1>Exports</h1><p>Real files generated and validated by StudyStein.</p></div>
                {lesson && (
                  <button className="primary-btn" onClick={() => void exportMore(['pptx', 'pdf', 'mp4', 'interactive-zip'])} disabled={busy}>
                    <ArrowDownToLine size={17} /> Export lesson package
                  </button>
                )}
              </div>
              {exportsList.length === 0 ? (
                <div className="empty-panel panel">
                  <ArrowDownToLine size={28} />
                  <b>No exports yet</b>
                  <p>Choose outputs in the creation workspace to generate downloadable files.</p>
                  <button className="secondary-btn" onClick={() => setView('create')}>Go to Create</button>
                </div>
              ) : (
                <div className="export-table panel">
                  <div className="export-table-head"><span>FILE</span><span>PROJECT</span><span>STATUS</span><span>SIZE</span><span>DOWNLOAD</span></div>
                  {exportsList.map(item => {
                    const ItemIcon = formatIcons[item.format as Format] || FileText;
                    return (
                      <div key={item.id || `${item.project_id}-${item.format}-${item.created_at}`} className="export-row">
                        <div className="file-cell">
                          <span className="file-icon"><ItemIcon size={17} /></span>
                          <span><b>{item.file_name || item.fileName || formatLabels[item.format as Format] || item.format}</b><small>{new Date(item.created_at || Date.now()).toLocaleString()}</small></span>
                        </div>
                        <span className="project-cell">{projects.find(p => p.id === item.project_id)?.title || 'StudyStein lesson'}</span>
                        <span className={`status-badge ${item.status}`}>{item.status === 'complete' ? 'Ready' : item.status === 'failed' ? 'Failed' : 'Preparing'}</span>
                        <span className="size-cell">{formatBytes(item.byte_size || item.bytes)}</span>
                        {item.status === 'complete' && item.id ? (
                          <button type="button" className="download-link" onClick={() => void downloadExport(item)}><ArrowDownToLine size={16} />Download</button>
                        ) : (
                          <span className="export-error" title={item.error}>{item.error || 'Unavailable'}</span>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          )}

          {view === 'settings' && (
            <section className="content-view settings-view">
              <div className="view-head">
                <div>
                  <div className="eyebrow">PREFERENCES & PRIVACY</div>
                  <h1>Settings</h1>
                  <p>Provider connections are inspected server-side. Secret values are never returned to this browser.</p>
                </div>
              </div>

              <div className="settings-grid">
                <section className="panel settings-card">
                  <div className="settings-card-head">
                    <div className="settings-icon"><Sparkles size={18} /></div>
                    <div><h2>AI LLM & Rerank Providers</h2><p>Primary and fallback orchestration order via server <code>.env</code>.</p></div>
                  </div>
                  {aiProvidersList.map(p => (
                    <div className="provider-row" key={p.key}>
                      <span><b>{p.label}</b><small>{p.desc}</small></span>
                      <span className={`provider-state ${providers[p.key] ? 'configured' : ''}`}><span />{providers[p.key] ? 'Configured' : 'Not configured'}</span>
                    </div>
                  ))}
                  <p className="privacy-callout"><ShieldCheck size={17} /> API keys stay server-side. Never commit <code>.env</code>.</p>
                </section>

                <section className="panel settings-card">
                  <div className="settings-card-head">
                    <div className="settings-icon blue"><Youtube size={18} /></div>
                    <div><h2>Media, Voice, Research & Infrastructure</h2><p>Real-time integration readiness and Vercel runtime capabilities.</p></div>
                  </div>
                  {[
                    ['youtube', 'YouTube Data API v3', 'Official search & video duration API'],
                    ['openalex', 'OpenAlex Research API', 'Open academic papers (key optional)'],
                    ['elevenlabs', 'ElevenLabs TTS', 'Expressive narration & MP3 download'],
                    ['deepgram', 'Deepgram STT', 'Cloud speech-to-text transcription'],
                    ['resend', 'Resend Email', 'Share assessments & handouts via email'],
                    ['sentry', 'Sentry Error Telemetry', 'Secret-scrubbed error capture'],
                  ].map(([key, label, desc]) => (
                    <div className="provider-row" key={key}>
                      <span><b>{label}</b><small>{desc}</small></span>
                      <span className={`provider-state ${providers[key] ? 'configured' : ''}`}><span />{providers[key] ? 'Configured' : 'Not configured'}</span>
                    </div>
                  ))}
                  <div className="provider-row">
                    <span><b>Supabase Database & Auth</b><small>PostgreSQL + RLS + Private Storage</small></span>
                    <span className={`provider-state ${deploymentInfo.supabase?.configured ? 'configured' : ''}`}><span />{deploymentInfo.supabase?.configured ? 'Configured' : 'Local fallback'}</span>
                  </div>
                  <div className="provider-row">
                    <span><b>MP4 Film Renderer</b><small>{deploymentInfo.platform === 'vercel' ? 'Unavailable on Vercel; use browser WebM or Interactive HTML ZIP' : 'FFmpeg bundled locally'}</small></span>
                    <span className={`provider-state ${deploymentInfo.platform !== 'vercel' ? 'configured' : ''}`}>
                      <span />{deploymentInfo.platform !== 'vercel' ? 'Available' : 'Unavailable'}
                    </span>
                  </div>
                </section>
              </div>

              <section className="panel setup-card">
                <h2>Connect your providers privately</h2>
                <p>Copy <code>.env.example</code> to <code>.env</code> locally (or configure Environment Variables in Vercel), then restart StudyStein. No API keys are ever shipped to the client bundle.</p>
                <pre>{`GEMINI_API_KEY=...\nGEMINI_MODEL=gemini-helium\nGROQ_API_KEY=...\nOPENROUTER_API_KEY=...\nMISTRAL_API_KEY=...\nNVIDIA_API_KEY=...\nHF_TOKEN=...\nCOHERE_API_KEY=...\nYOUTUBE_API_KEY=...\nELEVENLABS_API_KEY=...\nDEEPGRAM_API_KEY=...\nRESEND_API_KEY=...\nSENTRY_DSN=...\nSUPABASE_URL=...\nSUPABASE_ANON_KEY=...\nSUPABASE_SERVICE_ROLE_KEY=...\nTEACHER_SIGNUP_CODE=...`}</pre>
                <button className="secondary-btn" onClick={() => void refreshData()}><RefreshCw size={15} /> Refresh connection status</button>
              </section>

              {statusLoading && <p className="muted">Checking server capabilities…</p>}
            </section>
          )}

          <footer className="page-footer"><span>StudyStein · Productivity Paradise</span><span>Make Knowledge Come Alive.</span></footer>
        </div>
      </main>

      {(authModalOpen || (authStatus.authEnabled && !authStatus.authenticated)) && (
        <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="StudyStein Account">
          <div className="panel auth-modal">
            <div className="studio-meta-head">
              <b>{authMode === 'signin' ? 'Sign in to StudyStein' : 'Create StudyStein Account'}</b>
              {!(authStatus.authEnabled && !authStatus.authenticated) && (
                <button type="button" className="icon-btn" aria-label="Close" onClick={() => setAuthModalOpen(false)}><X size={16} /></button>
              )}
            </div>
            {authError && (
              <div className="alert error-alert" role="alert">
                <AlertCircle size={16} />
                <span>{authError}</span>
              </div>
            )}
            {authNotice && (
              <div className="alert success-alert" role="status">
                <Check size={16} />
                <span>{authNotice}</span>
              </div>
            )}
            <form onSubmit={e => void handleAuthSubmit(e)} className="studio-stack">
              <div>
                <label className="field-label" htmlFor="auth-email">EMAIL</label>
                <input id="auth-email" type="email" required autoComplete="email" className="studio-input" value={authEmail} onChange={e => setAuthEmail(e.target.value)} />
              </div>
              <div>
                <label className="field-label" htmlFor="auth-pass">PASSWORD</label>
                <input
                  id="auth-pass"
                  type="password"
                  required
                  minLength={authMode === 'signup' ? 8 : 1}
                  autoComplete={authMode === 'signin' ? 'current-password' : 'new-password'}
                  className="studio-input"
                  value={authPassword}
                  onChange={e => setAuthPassword(e.target.value)}
                />
              </div>
              {authMode === 'signup' && (
                <div>
                  <label className="field-label" htmlFor="auth-role">I AM A</label>
                  <select id="auth-role" className="studio-select" value={authSignupRole} onChange={e => setAuthSignupRole(e.target.value as 'student' | 'teacher')}>
                    <option value="student">Student</option>
                    <option value="teacher">Teacher</option>
                  </select>
                </div>
              )}
              {authMode === 'signup' && authSignupRole === 'teacher' && (
                <div>
                  <label className="field-label" htmlFor="teacher-code">TEACHER SIGN-UP CODE</label>
                  <input id="teacher-code" type="password" required className="studio-input" value={teacherCode} onChange={e => setTeacherCode(e.target.value)} />
                </div>
              )}
              {showResendConfirmation && (
                <p className="auth-inline-tip">
                  Supabase's default email sender only sends ~2 confirmation emails per hour. If the link does not arrive, configure custom SMTP (such as Resend) with a verified sender domain in Supabase Dashboard → Authentication → Emails → SMTP Settings.
                </p>
              )}
              <div className="auth-modal-actions">
                <div className="studio-btn-group">
                  <button type="submit" className="primary-btn" disabled={authBusy}>
                    {authBusy ? <LoaderCircle size={14} className="spin" /> : authMode === 'signin' ? 'Sign in' : 'Sign up'}
                  </button>
                  <button
                    type="button"
                    className="secondary-btn"
                    onClick={() => {
                      setAuthError('');
                      setAuthNotice('');
                      setAuthMode(m => (m === 'signin' ? 'signup' : 'signin'));
                    }}
                  >
                    {authMode === 'signin' ? 'Need an account?' : 'Have an account?'}
                  </button>
                </div>
                {showResendConfirmation && (
                  <button type="button" className="secondary-btn" disabled={resendBusy} onClick={() => void handleResendConfirmation()}>
                    {resendBusy ? <><LoaderCircle size={14} className="spin" /> Sending…</> : 'Resend verification email'}
                  </button>
                )}
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
