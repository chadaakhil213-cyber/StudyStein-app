import 'dotenv/config';
import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import multer from 'multer';
import rateLimit from 'express-rate-limit';
import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import { requireAnyUser, requireTeacher, teacherCodeMatches } from './authz.js';
import {
  createDraftProject,
  createStudentQuizSession,
  consumeStudentQuizSession,
  db,
  exportDir,
  getExportRow,
  getMaterialRow,
  getProjectRow,
  getStudentQuizSession,
  isVercel,
  listExportsForUser,
  listProjectsForUser,
  nowIso,
  blurtingSessionsStore,
  quizAttemptsStore,
  setExportStoragePath,
  setMaterialOwner,
  uploadDir,
} from './db.js';
import {
  answerQuestion,
  evaluateBlurting,
  generateAnimationPlan,
  generateExplorerScene,
  generateDiagramVisual,
  generateLesson,
  generateProblemVisualization,
  generateSimulationSpec,
  generateSmartNotes,
  generateStudentQuiz,
  generateTeacherAssessment,
  getProviderHealth,
  interpretOrchestrationIntent,
  ProviderExhaustedError,
  providerStatus,
  runWithRequestBudget,
} from './ai.js';
import { extractHeadings, extractMaterial } from './extract.js';
import {
  makeAssessmentDocx,
  makeAssessmentPdf,
  makeNotesDocx,
  makeNotesPdf,
  writeExport,
} from './exports.js';
import {
  getVoiceCapabilities,
  searchOpenAlex,
  searchYoutubeVideos,
  sendEmailWithResend,
  synthesizeWithElevenLabs,
  transcribeAudio,
} from './providers.js';
import { captureServerError } from './sentry.js';
import {
  createSupabaseAnonClient,
  createSupabaseDownloadUrl,
  downloadFromSupabaseStorage,
  getSupabaseAdmin,
  getSupabaseAnon,
  resolveAuthContext,
  supabaseStatus,
  uploadToSupabaseStorage,
  supabaseCreateProject,
  supabaseDeleteProject,
  supabaseUpdateProject,
  supabaseGetProject,
  supabaseListProjects,
  supabaseCreateMaterial,
  supabaseListMaterials,
  supabaseGetMaterials,
  supabaseDeleteMaterial,
  supabaseListExports,
  supabaseCreateExport,
  supabaseUpdateExport,
  supabaseGetExport,
  supabaseUpdateMaterialStorage,
  formatProfileDbError,
  diagnoseSupabaseProfiles,
} from './supabase.js';
import {
  LearningMemorySchema,
  OrchestrationRequestSchema,
  appendTutorTurn,
  createLearningMemory,
  orchestrationCapabilities,
  updateLearningMemory,
} from './orchestration.js';
import {
  LessonSchema,
  outputFormats,
  SmartNotesSchema,
  StudentQuizSchema,
  TeacherAssessmentSchema,
  type OutputFormat,
} from './types.js';

export const app = express();
app.set('trust proxy', 1);

const appOrigin = process.env.APP_ORIGIN;
app.disable('x-powered-by');
app.use(
  helmet({
    frameguard: false,
    crossOriginResourcePolicy: { policy: 'same-site' },
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'", "'unsafe-inline'"],
        imgSrc: ["'self'", 'data:', 'blob:', 'https://i.ytimg.com'],
        mediaSrc: ["'self'", 'blob:', 'data:'],
        connectSrc: ["'self'"],
        fontSrc: ["'self'", 'data:'],
        objectSrc: ["'none'"],
        frameAncestors: ["'self'", 'https:', 'http:'],
      },
    },
  }),
);
const allowedOrigins = appOrigin
  ? [appOrigin.trim().replace(/\/+$/, ''), 'http://localhost:3000', 'http://127.0.0.1:3000']
  : null;

app.use(
  cors({
    origin: (origin, callback) => {
      if (!origin || !allowedOrigins) return callback(null, true);
      if (allowedOrigins.includes(origin.replace(/\/+$/, ''))) return callback(null, true);
      return callback(null, false);
    },
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'X-Requested-With'],
    credentials: true,
    maxAge: 600,
  }),
);
app.use(express.json({ limit: '1mb' }));

function scrubResponseMessage(input: unknown): string {
  const raw = typeof input === 'string' && input.trim() ? input.trim() : 'Request failed.';
  return raw
    .replace(/(AIza[0-9A-Za-z_-]{20,}|sk-[0-9A-Za-z_-]{20,}|gsk_[0-9A-Za-z_-]{20,}|hf_[0-9A-Za-z_-]{20,}|nvapi-[0-9A-Za-z_-]{20,}|re_[0-9A-Za-z_-]{20,}|sb_secret_[0-9A-Za-z_-]+|eyJ[0-9A-Za-z_.-]{20,})/g, '[REDACTED]')
    .replace(/(Bearer\s+)[A-Za-z0-9._~+/=-]{12,}/gi, '$1[REDACTED]')
    .slice(0, 600);
}

function defaultErrorCodeForStatus(status: number): string {
  if (status === 400) return 'BAD_REQUEST';
  if (status === 401) return 'UNAUTHORIZED';
  if (status === 403) return 'FORBIDDEN';
  if (status === 404) return 'NOT_FOUND';
  if (status === 409) return 'CONFLICT';
  if (status === 413) return 'PAYLOAD_TOO_LARGE';
  if (status === 422) return 'UNPROCESSABLE_ENTITY';
  if (status === 429) return 'RATE_LIMITED';
  if (status === 503) return 'SERVICE_UNAVAILABLE';
  if (status === 504) return 'TIMEOUT';
  if (status >= 500) return 'INTERNAL_ERROR';
  return 'REQUEST_FAILED';
}

// Guarantee every /api JSON response uses the consistent envelope:
// Success: { success: true, data: ..., error: null }
// Failure: { success: false, data: null, error: { message, code } }
app.use('/api', (_req, res, next) => {
  const originalJson = res.json.bind(res);
  res.json = ((body: unknown) => {
    if (!res.headersSent) {
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
    }
    const isEnvelope =
      typeof body === 'object' &&
      body !== null &&
      typeof (body as { success?: unknown }).success === 'boolean' &&
      'data' in body &&
      'error' in body;
    if (isEnvelope) {
      return originalJson(body);
    }
    if (res.statusCode >= 400) {
      const obj = (typeof body === 'object' && body !== null ? body : {}) as {
        error?: unknown;
        message?: unknown;
        code?: unknown;
      };
      const rawError = obj.error;
      const message =
        rawError && typeof rawError === 'object' && 'message' in rawError
          ? scrubResponseMessage((rawError as { message?: unknown }).message)
          : scrubResponseMessage(rawError ?? obj.message ?? `Request failed (${res.statusCode})`);
      const codeRaw =
        rawError && typeof rawError === 'object' && 'code' in rawError
          ? (rawError as { code?: unknown }).code
          : obj.code;
      const code =
        typeof codeRaw === 'string' && codeRaw.trim()
          ? codeRaw.trim().toUpperCase().replace(/[^A-Z0-9_]/g, '_')
          : defaultErrorCodeForStatus(res.statusCode);
      return originalJson({
        success: false,
        data: null,
        error: { message, code },
      });
    }
    return originalJson({
      success: true,
      data: body ?? null,
      error: null,
    });
  }) as typeof res.json;
  next();
});

app.use('/api', rateLimit({ windowMs: 60_000, limit: 120, standardHeaders: 'draft-7', legacyHeaders: false }));

const generateLimiter = rateLimit({
  windowMs: 15 * 60_000,
  limit: 24,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'Generation limit reached. Wait a few minutes and try again.' },
});

const authLimiter = rateLimit({
  windowMs: 15 * 60_000,
  limit: 30,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'Too many authentication attempts. Wait a few minutes and try again.' },
});

const allowedExts = new Set(['.pdf', '.docx', '.pptx', '.jpg', '.jpeg', '.png']);
const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, uploadDir),
  filename: (_req, file, cb) => cb(null, `${randomUUID()}${path.extname(file.originalname).toLowerCase()}`),
});
const upload = multer({
  storage,
  limits: { fileSize: (Number(process.env.MAX_UPLOAD_MB) || 20) * 1024 * 1024, files: 10 },
  fileFilter: (_req, file, cb) => {
    if (!allowedExts.has(path.extname(file.originalname).toLowerCase())) {
      return cb(new Error('Unsupported file type. Upload PDF, DOCX, PPTX, JPG, or PNG.'));
    }
    cb(null, true);
  },
});

const audioUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 15 * 1024 * 1024, files: 1 },
});

const createSchema = z.object({
  projectId: z.string().uuid().optional(),
  workspaceType: z.enum(['student', 'teacher']).default('teacher'),
  topic: z.string().max(160).optional(),
  subject: z.string().max(100).optional(),
  grade: z.string().max(40).optional(),
  curriculum: z.string().max(100).optional(),
  prompt: z.string().trim().min(3).max(2400),
  materialIds: z.array(z.string().uuid()).max(10).default([]),
  pastedText: z.string().max(30000).optional(),
  outputs: z.array(z.enum(outputFormats)).min(1).max(6),
});

const cache = new Map<string, { expires: number; value: unknown }>();
const localLearningSessions = new Map<string, { memory: ReturnType<typeof LearningMemorySchema.parse>; expiresAt: number }>();
let lastLearningSessionCleanup = 0;
const formatMime: Record<string, string> = {
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'animated-pptx': 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  pdf: 'application/pdf',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  mp4: 'video/mp4',
  'interactive-zip': 'application/zip',
};

function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : 'Request failed';
}

function isProviderConfigurationError(error: unknown) {
  const message = errorMessage(error).toLowerCase();
  return message.includes('no ai provider is configured') || message.includes('is not configured');
}

function statusForAiError(error: unknown): number {
  if (error instanceof ProviderExhaustedError) return error.httpStatus;
  if (isProviderConfigurationError(error)) return 503;
  if (error && typeof error === 'object' && 'status' in error && typeof (error as { status: unknown }).status === 'number') {
    const s = (error as { status: number }).status;
    if (s >= 400 && s <= 599) return s;
  }
  return 502;
}

function codeForAiError(error: unknown): string {
  const status = statusForAiError(error);
  if (isProviderConfigurationError(error)) return 'PROVIDER_NOT_CONFIGURED';
  if (error instanceof ProviderExhaustedError && error.failures.length > 0) {
    if (error.failures.every(f => f.category === 'budget_exhausted')) return 'REQUEST_BUDGET_EXHAUSTED';
    if (error.failures.every(f => f.category === 'invalid_response')) return 'INVALID_PROVIDER_RESPONSE';
  }
  if (status === 429) return 'RATE_LIMITED';
  if (status === 504) return 'PROVIDER_TIMEOUT';
  if (status === 503) return 'PROVIDER_UNAVAILABLE';
  if (status === 400) return 'BAD_REQUEST';
  return 'AI_PROVIDER_ERROR';
}

async function getRequestAuth(req: express.Request) {
  if (req.auth) return req.auth;
  return resolveAuthContext(req);
}

const REFRESH_COOKIE_NAME = 'studystein_rt';

function parseCookieHeader(header: string | undefined): Record<string, string> {
  if (!header) return {};
  const out: Record<string, string> = {};
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    try {
      out[key] = decodeURIComponent(val);
    } catch {
      out[key] = val;
    }
  }
  return out;
}

function requestIsHttps(req: express.Request): boolean {
  const proto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim().toLowerCase();
  return req.secure || proto === 'https' || process.env.NODE_ENV === 'production' || isVercel;
}

function setRefreshCookie(req: express.Request, res: express.Response, token: string) {
  if (!requestIsHttps(req)) return;
  res.cookie(REFRESH_COOKIE_NAME, token, {
    httpOnly: true,
    secure: true,
    sameSite: 'none',
    partitioned: true,
    path: '/api/auth',
    maxAge: 30 * 24 * 60 * 60 * 1000,
  });
}

function clearRefreshCookie(req: express.Request, res: express.Response) {
  const base = {
    httpOnly: true,
    path: '/api/auth',
  };
  res.clearCookie(REFRESH_COOKIE_NAME, { ...base, secure: true, sameSite: 'none', partitioned: true });
  if (!requestIsHttps(req)) {
    res.clearCookie(REFRESH_COOKIE_NAME, { ...base, sameSite: 'lax' });
  }
}

function verifyCookieMutationOrigin(req: express.Request): boolean {
  if (req.headers['x-requested-with'] === 'StudyStein') return true;
  const origin = req.headers.origin;
  if (!origin) return false;
  const expectedHost = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim();
  if (!expectedHost) return false;
  try {
    return new URL(origin).host === expectedHost;
  } catch {
    return false;
  }
}

function rowProject(id: string) {
  return db.prepare('SELECT id,title,subject,grade,curriculum,prompt,lesson_json,status,created_at,updated_at FROM projects WHERE id=?').get(id) as Record<string, unknown> | undefined;
}

function rowsExports(id?: string, ownerId?: string) {
  if (id) {
    return db.prepare('SELECT id,project_id,format,file_name,status,byte_size,error,created_at,completed_at FROM exports WHERE project_id=? ORDER BY created_at DESC').all(id) as Record<string, unknown>[];
  }
  return listExportsForUser(ownerId).map(item => ({
    id: item.id,
    project_id: item.project_id,
    format: item.format,
    file_name: item.file_name,
    status: item.status,
    byte_size: item.byte_size,
    error: item.error,
    created_at: item.created_at,
    completed_at: item.completed_at,
  }));
}

async function assertProjectOwnership(projectId: string, ownerId?: string): Promise<boolean> {
  if (ownerId) {
    return Boolean(await supabaseGetProject(projectId, ownerId));
  }
  const row = getProjectRow(projectId);
  if (!row) return false;
  if (!row.owner_id && !ownerId) return true;
  return row.owner_id === ownerId;
}

async function createExports(projectId: string, lesson: ReturnType<typeof LessonSchema.parse>, formats: OutputFormat[], ownerId?: string) {
  const rows = [];
  for (const format of formats) {
    try {
      const file = await writeExport(format, lesson, projectId);
      let storagePath = '';
      if (ownerId) {
        await supabaseCreateExport({
          id: file.id,
          projectId,
          ownerId,
          format,
          fileName: file.fileName,
          filePath: file.path,
          storagePath: '',
        });
      }
      const sb = supabaseStatus();
      if (sb.storageEnabled) {
        try {
          const bytes = await fs.promises.readFile(file.path);
          storagePath = await uploadToSupabaseStorage(
            'studystein-exports',
            `${ownerId || 'local'}/${file.id}-${file.fileName}`,
            bytes,
            formatMime[format] || 'application/octet-stream',
          ) || '';
          if (storagePath) setExportStoragePath(file.id, ownerId, storagePath);
        } catch {
          // Local/tmp download remains available if remote bucket isn't provisioned yet.
        }
      }
      if (ownerId) {
        await supabaseUpdateExport(file.id, ownerId, {
          status: 'complete',
          byteSize: file.bytes,
          storagePath: storagePath || undefined,
        });
      }
      rows.push({
        id: file.id,
        fileName: file.fileName,
        format,
        status: 'complete',
        bytes: file.bytes,
        downloadUrl: `/api/exports/${file.id}/download`,
      });
    } catch (error) {
      rows.push({ format, status: 'failed', error: errorMessage(error).slice(0, 220) });
    }
  }
  return rows;
}

async function loadLearningMemory(sessionId: string, userId?: string) {
  const admin = userId ? getSupabaseAdmin() : null;
  if (userId && admin) {
    if (Date.now() - lastLearningSessionCleanup > 60 * 60_000) {
      const { error: cleanupError } = await admin.from('learning_sessions').delete().lte('expires_at', new Date().toISOString());
      if (cleanupError) throw new Error('Could not apply learning-session retention limits.');
      lastLearningSessionCleanup = Date.now();
    }
    const { data, error } = await admin.from('learning_sessions')
      .select('memory_json,expires_at')
      .eq('user_id', userId)
      .eq('session_id', sessionId)
      .maybeSingle();
    if (error) throw new Error('Could not load this learning session from secure storage.');
    if (!data || new Date(data.expires_at).getTime() <= Date.now()) {
      if (data) {
        await admin.from('learning_sessions').delete().eq('user_id', userId).eq('session_id', sessionId);
      }
      return createLearningMemory();
    }
    return LearningMemorySchema.parse(data.memory_json);
  }
  if (userId && (isVercel || process.env.NODE_ENV === 'production')) {
    throw new Error('Persistent learning sessions require Supabase server credentials.');
  }
  const now = Date.now();
  for (const [key, value] of localLearningSessions) {
    if (value.expiresAt <= now) localLearningSessions.delete(key);
  }
  const entry = localLearningSessions.get(`${userId || 'anonymous'}:${sessionId}`);
  return entry ? LearningMemorySchema.parse(entry.memory) : createLearningMemory();
}

async function saveLearningMemory(sessionId: string, userId: string | undefined, memory: ReturnType<typeof LearningMemorySchema.parse>) {
  const expiresAt = new Date(Date.now() + 30 * 24 * 60 * 60_000).toISOString();
  const admin = userId ? getSupabaseAdmin() : null;
  if (userId && admin) {
    const { error } = await admin.from('learning_sessions').upsert({
      user_id: userId,
      session_id: sessionId,
      memory_json: memory,
      updated_at: new Date().toISOString(),
      expires_at: expiresAt,
    }, { onConflict: 'user_id,session_id' });
    if (error) throw new Error('The learning session was not saved to secure storage.');
    return;
  }
  if (userId && (isVercel || process.env.NODE_ENV === 'production')) {
    throw new Error('Persistent learning sessions require Supabase server credentials.');
  }
  localLearningSessions.set(`${userId || 'anonymous'}:${sessionId}`, { memory, expiresAt: Date.parse(expiresAt) });
}

function availableOrchestrationCapabilities() {
  const providers = providerStatus();
  return {
    text_generation: { ...orchestrationCapabilities.text_generation, providers: orchestrationCapabilities.text_generation.providers.filter(name => providers[name as keyof typeof providers]) },
    reasoning: { ...orchestrationCapabilities.reasoning, providers: orchestrationCapabilities.reasoning.providers.filter(name => providers[name as keyof typeof providers]) },
    image_understanding: orchestrationCapabilities.image_understanding,
    speech_to_text: {
      ...orchestrationCapabilities.speech_to_text,
      providers: [
        ...(providers.deepgram ? ['deepgram'] : []),
        ...(providers.groq ? ['groq-whisper'] : []),
        'browser',
      ],
    },
    text_to_speech: {
      ...orchestrationCapabilities.text_to_speech,
      providers: [...(providers.elevenlabs ? ['elevenlabs'] : []), 'browser'],
    },
    video_rendering: { ...orchestrationCapabilities.video_rendering, providers: isVercel ? [] : ['local-ffmpeg'] },
    presentation_generation: orchestrationCapabilities.presentation_generation,
    simulation_generation: {
      ...orchestrationCapabilities.simulation_generation,
      providers: Array.from(new Set(['gemini', ...providers.order]))
        .filter(name => providers[name as keyof typeof providers] === true),
    },
    three_d_scene_generation: {
      ...orchestrationCapabilities.three_d_scene_generation,
      providers: Array.from(new Set(['gemini', ...providers.order]))
        .filter(name => providers[name as keyof typeof providers] === true),
    },
  };
}

// Health & status
app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    service: 'StudyStein API',
    runtime: isVercel ? 'vercel-serverless' : 'local-node',
    time: nowIso(),
  });
});

app.get('/api/status', (_req, res) => {
  const sb = supabaseStatus();
  res.json({
    providers: providerStatus(),
    providerHealth: getProviderHealth(),
    limits: { uploadMb: Number(process.env.MAX_UPLOAD_MB) || 20 },
    local: {
      database: true,
      ocr: true,
      mp4: !isVercel,
      localOnly: !sb.configured && !isVercel,
    },
    deployment: {
      platform: isVercel ? 'vercel' : 'local',
      supabase: sb,
    },
  });
});

app.get('/api/orchestrate/capabilities', (_req, res) => {
  res.json({ capabilities: availableOrchestrationCapabilities() });
});

app.post('/api/simulation/spec', generateLimiter, async (req, res) => {
  const body = z.object({
    request: z.string().trim().min(3).max(1000),
    topic: z.string().trim().min(2).max(180),
    subject: z.string().trim().min(2).max(100).default('Physics'),
    grade: z.string().trim().max(40).default('9'),
    context: z.string().max(12000).default(''),
  }).safeParse(req.body);
  if (!body.success) return res.status(400).json({ error: 'Describe a physics system and include the study topic.' });
  try {
    const result = await generateSimulationSpec(body.data);
    res.json(result);
  } catch (error) {
    void captureServerError(error, { route: '/api/simulation/spec' });
    const message = errorMessage(error);
    res.status(statusForAiError(error)).json({ error: message });
  }
});

app.post('/api/explorer/spec', generateLimiter, async (req, res) => {
  const body = z.object({
    request: z.string().trim().min(3).max(1000),
    topic: z.string().trim().min(2).max(180),
    grade: z.string().trim().max(40).default('9'),
    context: z.string().max(10000).default(''),
  }).safeParse(req.body);
  if (!body.success) return res.status(400).json({ error: 'Describe the object or system you want to explore.' });
  try {
    const result = await generateExplorerScene(body.data);
    res.json(result);
  } catch (error) {
    void captureServerError(error, { route: '/api/explorer/spec' });
    const message = errorMessage(error);
    res.status(statusForAiError(error)).json({ error: message });
  }
});

app.post('/api/orchestrate', generateLimiter, async (req, res) => {
  const parsed = OrchestrationRequestSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'Provide a session, a short request, and valid learning context.' });
  }
  const auth = await getRequestAuth(req);
  const input = parsed.data;
  try {
    await runWithRequestBudget(async () => {
    const memory = await loadLearningMemory(input.sessionId, auth?.userId);
    const interpreted = await interpretOrchestrationIntent({
      message: input.message,
      topic: input.topic || memory.topic,
      subject: input.subject || memory.subject,
      grade: input.grade || memory.grade,
      currentModule: input.currentModule || memory.currentModule,
      sourceText: input.sourceText || '',
      memorySummary: memory.summary,
      recentTurns: memory.recentTurns,
      recentOutputs: memory.generatedOutputs,
    });
    const intent = interpreted.intent;
    const topic = intent.topic || memory.topic || input.topic || '';
    const subject = intent.subject || memory.subject || input.subject || 'General';
    const grade = intent.grade || memory.grade || input.grade || '9';
    const context = [
      input.sourceText || '',
      memory.summary,
      memory.recentTurns.map(turn => `${turn.role}: ${turn.text}`).join('\n'),
    ].filter(Boolean).join('\n\n').slice(0, 36000);

    let responseMessage = '';
    let action: string | null = null;
    let output: unknown;
    let outputReference: { id: string; kind: string; title: string; projectId?: string } | undefined;
    let provider = interpreted.provider;
    let unavailable = false;

    const clarification = intent.requiresClarification
      ? intent.clarificationQuestion || 'Could you clarify what you want to make or learn?'
      : '';
    const needsTopic = !['start_voice_session', 'find_research', 'find_videos'].includes(intent.intent);
    if (clarification || (needsTopic && !topic)) {
      responseMessage = clarification || 'What topic should I use?';
      intent.requiresClarification = true;
    } else {
      switch (intent.intent) {
        case 'explain_concept':
        case 'ask_doubt':
        case 'modify_previous_output': {
          if (intent.intent === 'modify_previous_output') {
            responseMessage = 'I understand you want to change an earlier result. Tell me what to change (for example, shorter, simpler, or more detailed), and I’ll use the same topic.';
            intent.requiresClarification = true;
            break;
          }
          const answer = await answerQuestion({
            question: input.message,
            topic: topic || 'Current study topic',
            grade,
            sourceText: context,
          });
          provider = answer.provider;
          output = { text: answer.text };
          responseMessage = answer.text;
          action = 'answer';
          break;
        }
        case 'generate_notes':
        case 'generate_series_notes':
        case 'generate_mindmap': {
          const result = await generateSmartNotes({
            topic,
            subject,
            grade,
            studyMode: 'first_time',
            sourceText: context,
          });
          provider = result.provider;
          output = { notes: result.notes };
          responseMessage = `Study notes and a connected mind map for ${topic} are ready.`;
          action = 'notes';
          outputReference = { id: randomUUID(), kind: 'notes', title: result.notes.title };
          break;
        }
        case 'generate_quiz': {
          const result = await generateStudentQuiz({
            topic,
            grade,
            studyMode: 'first_time',
            sourceText: context,
          });
          const quizId = randomUUID();
          const admin = auth?.userId ? getSupabaseAdmin() : null;
          if (auth?.userId && !admin && (isVercel || process.env.NODE_ENV === 'production')) {
            throw new Error('Persistent quiz sessions require Supabase server credentials.');
          }
          if (admin && auth?.userId) {
            const { error } = await admin.from('student_quiz_sessions').insert({
              id: quizId,
              user_id: auth.userId,
              topic,
              study_mode: result.quiz.studyMode,
              derived_difficulty: result.quiz.derivedDifficulty,
              quiz_json: result.quiz,
            });
            if (error) throw new Error('The quiz was generated but could not be saved for secure grading.');
          } else {
            createStudentQuizSession({
              id: quizId,
              userId: auth?.userId,
              topic,
              studyMode: result.quiz.studyMode,
              derivedDifficulty: result.quiz.derivedDifficulty,
              quizJson: JSON.stringify(result.quiz),
              createdAt: nowIso(),
            });
          }
          provider = result.provider;
          output = {
            quizId,
            quiz: {
              ...result.quiz,
              questions: result.quiz.questions.map(({ answerIndex: _answerIndex, answerText: _answerText, explanation: _explanation, ...question }) => question),
            },
          };
          responseMessage = `A topic-based knowledge quiz for ${topic} is ready.`;
          action = 'quiz';
          outputReference = { id: quizId, kind: 'quiz', title: result.quiz.title };
          break;
        }
        case 'generate_animation': {
          const result = await generateAnimationPlan({ topic, subject, grade, sourceText: context });
          provider = result.provider;
          output = { plan: result.plan };
          responseMessage = `An AI-generated animation plan for ${topic} is ready. This is a scene plan, not a rendered video.`;
          action = 'animations';
          outputReference = { id: randomUUID(), kind: 'animation-plan', title: result.plan.title };
          break;
        }
        case 'generate_diagram': {
          const result = await generateDiagramVisual({ topic, diagramType: intent.parameters.detail || 'Concept diagram', grade });
          provider = result.provider;
          output = { title: result.title, svg: result.svg };
          responseMessage = `A labelled educational diagram for ${topic} is ready.`;
          action = 'diagram';
          outputReference = { id: randomUUID(), kind: 'diagram', title: result.title };
          break;
        }
        case 'visualize_problem': {
          const problemText = input.message.length >= 10 ? input.message : memory.recentQuestions.at(-1) || '';
          if (problemText.length < 10) {
            responseMessage = 'Please send the complete question or problem statement so I can preserve its values, signs, and units.';
            intent.requiresClarification = true;
            break;
          }
          const result = await generateProblemVisualization({ problemText, subject, grade, context });
          provider = result.provider;
          output = { visualization: result.visualization };
          responseMessage = 'The problem has been mapped into givens, relationships, and progressive hints. No final answer is revealed.';
          action = 'problem';
          outputReference = { id: randomUUID(), kind: 'problem-visualization', title: topic };
          break;
        }
        case 'generate_presentation':
        case 'export_presentation': {
          const lessonResult = await generateLesson({
            topic,
            subject,
            grade,
            prompt: `Create an editable educational PowerPoint for ${topic}. Keep the slides clear and age-appropriate.${intent.parameters.slideCount ? ` Create exactly ${intent.parameters.slideCount} slides.` : ''} Student request: ${input.message}`,
            sourceText: context,
            slideCount: intent.parameters.slideCount,
          });
          const projectId = createDraftProject(lessonResult.lesson.title, auth?.userId, 'student');
          if (auth?.userId) {
            await supabaseCreateProject({
              id: projectId,
              ownerId: auth.userId,
              workspaceType: 'student',
              title: lessonResult.lesson.title,
              subject,
              grade,
              prompt: input.message,
            });
          }
          db.prepare('UPDATE projects SET title=?,subject=?,grade=?,prompt=?,lesson_json=?,status=?,updated_at=? WHERE id=?').run(
            lessonResult.lesson.title,
            subject,
            grade,
            input.message,
            JSON.stringify(lessonResult.lesson),
            'ready',
            nowIso(),
            projectId,
          );
          if (auth?.userId) {
            await supabaseUpdateProject(projectId, auth.userId, {
              title: lessonResult.lesson.title,
              subject,
              grade,
              prompt: input.message,
              lesson_json: lessonResult.lesson,
              status: 'ready',
            });
          }
          const files = await createExports(projectId, lessonResult.lesson, ['pptx'], auth?.userId);
          const pptx = files.find(file => file.format === 'pptx' && file.status === 'complete');
          if (!pptx?.id) throw new Error(files.find(file => file.format === 'pptx')?.error || 'PowerPoint export did not complete.');
          provider = lessonResult.provider;
          output = {
            projectId,
            title: lessonResult.lesson.title,
            slideCount: lessonResult.lesson.slides.length,
            exports: files,
          };
          responseMessage = `Editable PowerPoint generated for ${topic} with ${lessonResult.lesson.slides.length} slides.`;
          action = 'presentation';
          outputReference = { id: pptx.id, kind: 'presentation', title: lessonResult.lesson.title, projectId };
          break;
        }
        case 'generate_short_film': {
          if (isVercel) {
            unavailable = true;
            responseMessage = 'Video rendering is unavailable in this Vercel serverless deployment. The local FFmpeg exporter creates scene-based MP4s, but narrated film production is not implemented yet.';
            break;
          }
          if (intent.parameters.durationMinutes) {
            unavailable = true;
            responseMessage = `The current local exporter creates a roughly 15-second silent scene clip, not the requested ${intent.parameters.durationMinutes}-minute narrated film. I will not substitute a shorter silent clip for that request.`;
            break;
          }
          const lessonResult = await generateLesson({
            topic,
            subject,
            grade,
            prompt: `Create a short, educational scene-based film plan about ${topic}. Keep each scene factual and age-appropriate. Student request: ${input.message}`,
            sourceText: context,
          });
          const projectId = createDraftProject(lessonResult.lesson.title, auth?.userId, 'student');
          if (auth?.userId) {
            await supabaseCreateProject({
              id: projectId,
              ownerId: auth.userId,
              workspaceType: 'student',
              title: lessonResult.lesson.title,
              subject,
              grade,
              prompt: input.message,
            });
          }
          db.prepare('UPDATE projects SET title=?,subject=?,grade=?,prompt=?,lesson_json=?,status=?,updated_at=? WHERE id=?').run(
            lessonResult.lesson.title,
            subject,
            grade,
            input.message,
            JSON.stringify(lessonResult.lesson),
            'ready',
            nowIso(),
            projectId,
          );
          if (auth?.userId) {
            await supabaseUpdateProject(projectId, auth.userId, {
              title: lessonResult.lesson.title,
              subject,
              grade,
              prompt: input.message,
              lesson_json: lessonResult.lesson,
              status: 'ready',
            });
          }
          const files = await createExports(projectId, lessonResult.lesson, ['mp4'], auth?.userId);
          const mp4 = files.find(file => file.format === 'mp4' && file.status === 'complete');
          if (!mp4?.id) throw new Error(files.find(file => file.format === 'mp4')?.error || 'MP4 export did not complete.');
          provider = lessonResult.provider;
          output = { projectId, title: lessonResult.lesson.title, narrated: false, exports: files };
          responseMessage = `A scene-based MP4 for ${topic} is ready. It has captions and transitions but no narration audio.`;
          action = 'film';
          outputReference = { id: mp4.id, kind: 'scene-film', title: lessonResult.lesson.title, projectId };
          break;
        }
        case 'start_voice_session': {
          const voice = await getVoiceCapabilities();
          output = { voice };
          responseMessage = 'Voice tutoring is ready. Choose “Ask by Microphone” to grant microphone access; recording starts only after that explicit action. This is turn-based recording/transcription, not a live streaming call.';
          action = 'call';
          break;
        }
        case 'find_research': {
          const result = await searchOpenAlex(topic || input.message);
          output = result;
          responseMessage = `Found ${result.papers.length} research results from OpenAlex.`;
          action = 'discovery';
          break;
        }
        case 'find_videos': {
          const result = await searchYoutubeVideos(topic || input.message);
          output = result;
          responseMessage = `Found ${result.videos.length} YouTube results.`;
          action = 'discovery';
          break;
        }
        case 'evaluate_blurting':
          responseMessage = 'Blurting evaluation needs your recall text. Write what you remember in the Blurting panel, and I can assess it against your study material.';
          action = 'blurting';
          break;
        case 'export_document':
          responseMessage = 'Choose PDF or DOCX in Smart Notes to export the current structured notes. I have kept the same topic and session context.';
          action = 'notes';
          break;
        case 'generate_simulation':
        {
          const result = await generateSimulationSpec({
            request: input.message,
            topic,
            subject,
            grade,
            context,
          });
          provider = result.provider;
          if (result.result.status === 'clarification') {
            responseMessage = result.result.question;
            intent.requiresClarification = true;
          } else {
            output = { simulation: result.result.simulation };
            responseMessage = `A validated ${result.result.simulation.model} simulation for ${topic} is ready. Its equations are solved by StudyStein's fixed, allow-listed renderer.`;
            action = 'physics';
            outputReference = { id: randomUUID(), kind: 'simulation', title: result.result.simulation.title };
          }
          break;
        }
        case 'generate_3d_experience':
        {
          const result = await generateExplorerScene({ request: input.message, topic, grade, context });
          provider = result.provider;
          if (result.result.status === 'clarification') {
            responseMessage = result.result.question;
            intent.requiresClarification = true;
          } else {
            output = { scene: result.result.scene };
            responseMessage = `A schematic, selectable 3D breakdown of ${topic} is ready. It is illustrative, not verified product-specific engineering data.`;
            action = 'anatomy';
            outputReference = { id: randomUUID(), kind: '3d-scene', title: result.result.scene.title };
          }
          break;
        }
      }
    }

    let updatedMemory = updateLearningMemory(memory, input, intent, outputReference);
    updatedMemory = appendTutorTurn(updatedMemory, responseMessage);
    await saveLearningMemory(input.sessionId, auth?.userId, updatedMemory);
    res.json({
      sessionId: input.sessionId,
      intent,
      action,
      status: unavailable ? 'unavailable' : intent.requiresClarification ? 'clarification' : 'complete',
      message: responseMessage,
      intentProvider: interpreted.provider,
      provider: provider === interpreted.provider ? undefined : provider,
      output,
      generatedOutputs: updatedMemory.generatedOutputs,
      recentTurns: updatedMemory.recentTurns,
      capabilities: availableOrchestrationCapabilities(),
    });
    }, { label: 'orchestrate' });
  } catch (error) {
    void captureServerError(error, { route: '/api/orchestrate' });
    const message = errorMessage(error);
    res.status(statusForAiError(error)).json({ error: message, code: codeForAiError(error) });
  }
});

// Authentication (Supabase Auth when configured; honest local-mode status otherwise)
app.get('/api/auth/status', async (req, res) => {
  const sb = supabaseStatus();
  try {
    const user = await resolveAuthContext(req);
    res.json({
      authEnabled: sb.authEnabled,
      authenticated: Boolean(user),
      user,
    });
  } catch (error) {
    void captureServerError(error, { route: '/api/auth/status' });
    res.json({
      authEnabled: sb.authEnabled,
      authenticated: false,
      user: null,
    });
  }
});

app.get('/api/auth/diagnostics', authLimiter, async (_req, res) => {
  try {
    const result = await diagnoseSupabaseProfiles();
    res.json(result);
  } catch (error) {
    void captureServerError(error, { route: '/api/auth/diagnostics' });
    res.status(500).json({ serviceKeyConfigured: Boolean(process.env.SUPABASE_SERVICE_ROLE_KEY), serviceKeyLooksLikeAnonKey: false, status: 'error', hint: 'Diagnostics check failed.' });
  }
});

function resolveEmailRedirectUrl(req: express.Request): string | undefined {
  const configured = (process.env.APP_ORIGIN || '').trim();
  if (configured) {
    try {
      const parsed = new URL(configured);
      if (parsed.protocol === 'https:' || parsed.protocol === 'http:') return parsed.origin;
    } catch {
      // Ignore malformed APP_ORIGIN
    }
  }
  const origin = req.headers.origin;
  const host = req.get('host');
  if (origin && host) {
    try {
      const parsed = new URL(origin);
      if ((parsed.protocol === 'https:' || parsed.protocol === 'http:') && parsed.host === host) {
        return parsed.origin;
      }
    } catch {
      // Ignore malformed Origin
    }
  }
  return undefined;
}

function mapSupabaseAuthError(rawMessage: string, fallbackStatus = 400): {
  status: number;
  code: string;
  error: string;
} {
  const message = rawMessage.trim();
  if (/email not confirmed|not confirmed/i.test(message)) {
    return {
      status: 403,
      code: 'email_not_confirmed',
      error: 'This email address has not been confirmed yet. Check your inbox (and spam), click "Resend verification email" below, or disable "Confirm email" in Supabase Auth settings for free-tier testing.',
    };
  }
  if (/rate limit|over_email_send_rate_limit|too many requests|email rate/i.test(message)) {
    return {
      status: 429,
      code: 'rate_limited',
      error: 'Supabase email rate limit reached (the free tier sends ~2 confirmation emails per hour). Wait a while, connect custom SMTP (like Resend), or turn off "Confirm email" in Supabase Dashboard > Authentication > Email.',
    };
  }
  if (/already registered|already exists|duplicate/i.test(message)) {
    return {
      status: 409,
      code: 'duplicate_email',
      error: 'An account with this email already exists. Please sign in instead.',
    };
  }
  if (/invalid login credentials/i.test(message)) {
    return {
      status: 401,
      code: 'invalid_credentials',
      error: 'Email or password is incorrect. Double-check your details or switch to "Need an account?" to sign up.',
    };
  }
  if (/signups? not allowed|signup.*disabled/i.test(message)) {
    return {
      status: 403,
      code: 'signups_disabled',
      error: 'New sign-ups are currently disabled in Supabase Authentication settings.',
    };
  }
  return {
    status: fallbackStatus,
    code: 'auth_error',
    error: message || 'Authentication failed.',
  };
}

app.post('/api/auth/signup', authLimiter, async (req, res) => {
  const body = z.object({
    email: z.string().trim().toLowerCase().email(),
    password: z.string().min(8).max(128),
    displayName: z.string().trim().min(1).max(80).optional(),
    role: z.enum(['student', 'teacher']).default('student'),
    teacherCode: z.string().max(256).optional(),
  }).safeParse(req.body);
  if (!body.success) return res.status(400).json({ error: 'Provide a valid email and password (min 8 chars).' });

  if (body.data.role === 'teacher') {
    const expectedCode = process.env.TEACHER_SIGNUP_CODE;
    if (!expectedCode) return res.status(403).json({ error: 'Teacher sign-up is not enabled. Contact the StudyStein owner.' });
    if (!teacherCodeMatches(body.data.teacherCode, expectedCode)) {
      return res.status(403).json({ error: 'The teacher sign-up code is incorrect.' });
    }
  }

  const anon = createSupabaseAnonClient() || getSupabaseAnon();
  if (!anon) return res.status(503).json({ error: 'Supabase Auth is not configured on this server.', code: 'AUTH_NOT_CONFIGURED' });
  const admin = getSupabaseAdmin();
  if (!admin) return res.status(503).json({ error: 'Supabase server credentials are required to create an account profile.', code: 'MISSING_SERVICE_KEY' });

  const emailRedirectTo = resolveEmailRedirectUrl(req);
  try {
    const signUpOptions: { emailRedirectTo?: string; data?: { display_name: string } } = {};
    if (emailRedirectTo) signUpOptions.emailRedirectTo = emailRedirectTo;
    if (body.data.displayName) signUpOptions.data = { display_name: body.data.displayName };
    const { data, error } = await anon.auth.signUp({
      email: body.data.email,
      password: body.data.password,
      ...(Object.keys(signUpOptions).length ? { options: signUpOptions } : {}),
    });
    if (error) {
      const mapped = mapSupabaseAuthError(error.message, 400);
      return res.status(mapped.status).json({ error: mapped.error, code: mapped.code });
    }

    // Supabase returns a user with empty identities when email confirmation is on and the email already exists.
    if (data.user && Array.isArray((data.user as { identities?: unknown[] }).identities) && (data.user as { identities?: unknown[] }).identities!.length === 0) {
      return res.status(409).json({
        error: 'An account with this email already exists. Please sign in instead (or resend verification if you never confirmed it).',
        code: 'duplicate_email',
      });
    }

    if (admin && data.user) {
      let { error: profileError } = await admin.from('profiles').upsert({
        id: data.user.id,
        email: body.data.email,
        display_name: body.data.displayName || '',
        role: body.data.role,
      }, { onConflict: 'id', ignoreDuplicates: true });

      // Compatibility fallback if an older Supabase profiles table doesn't yet have display_name
      if (profileError && (profileError.code === '42703' || profileError.code === 'PGRST204') && /display_name/i.test(String(profileError.message || ''))) {
        const retry = await admin.from('profiles').upsert({
          id: data.user.id,
          email: body.data.email,
          role: body.data.role,
        }, { onConflict: 'id', ignoreDuplicates: true });
        profileError = retry.error;
      }

      if (profileError) {
        console.error('[StudyStein Auth] profile upsert failed during signup:', {
          code: profileError.code,
          message: profileError.message,
        });
        const formatted = formatProfileDbError(profileError, 'signup');
        return res.status(formatted.status).json({ error: formatted.error, code: formatted.code });
      }

      // If the auth.users trigger (migration 006) pre-inserted role='student', promote ONLY after
      // server-side teacherCodeMatches validation succeeded above (never downgrading an admin).
      if (body.data.role === 'teacher') {
        const { error: promoteError } = await admin
          .from('profiles')
          .update({ role: 'teacher' })
          .eq('id', data.user.id)
          .eq('role', 'student');
        if (promoteError) {
          console.error('[StudyStein Auth] teacher role promotion failed during signup:', {
            code: promoteError.code,
            message: promoteError.message,
          });
          const formatted = formatProfileDbError(promoteError, 'signup');
          return res.status(formatted.status).json({ error: formatted.error, code: formatted.code });
        }
      }
    }

    let savedRole: 'student' | 'teacher' | 'admin' = 'student';
    if (data.user) {
      const { data: profile, error: profileReadError } = await admin
        .from('profiles')
        .select('role')
        .eq('id', data.user.id)
        .maybeSingle();
      if (profileReadError || !profile || !['student', 'teacher', 'admin'].includes(profile.role)) {
        if (profileReadError) {
          console.error('[StudyStein Auth] profile read failed during signup:', {
            code: profileReadError.code,
            message: profileReadError.message,
          });
          const formatted = formatProfileDbError(profileReadError, 'signup');
          return res.status(formatted.status).json({ error: formatted.error, code: formatted.code });
        }
        return res.status(502).json({ error: 'Account created, but its role could not be verified. Contact the StudyStein owner.' });
      }
      savedRole = profile.role;
    }
    if (data.session?.refresh_token) {
      setRefreshCookie(req, res, data.session.refresh_token);
    }
    res.status(201).json({
      user: data.user ? { userId: data.user.id, email: (data.user.email || body.data.email).toLowerCase(), role: savedRole } : null,
      accessToken: data.session?.access_token || null,
      needsEmailVerification: !data.session,
    });
  } catch (error) {
    void captureServerError(error, { route: '/api/auth/signup' });
    res.status(502).json({ error: 'Sign-up could not be completed right now. Please try again.' });
  }
});

app.post('/api/auth/resend-confirmation', authLimiter, async (req, res) => {
  const body = z.object({
    email: z.string().trim().toLowerCase().email(),
  }).safeParse(req.body);
  if (!body.success) return res.status(400).json({ error: 'Enter a valid email address.' });

  const anon = createSupabaseAnonClient() || getSupabaseAnon();
  if (!anon) return res.status(503).json({ error: 'Supabase Auth is not configured on this server.', code: 'AUTH_NOT_CONFIGURED' });

  const emailRedirectTo = resolveEmailRedirectUrl(req);
  try {
    const { error } = await anon.auth.resend({
      type: 'signup',
      email: body.data.email,
      ...(emailRedirectTo ? { options: { emailRedirectTo } } : {}),
    });
    if (error) {
      const mapped = mapSupabaseAuthError(error.message, 400);
      if (mapped.code === 'rate_limited') {
        return res.status(429).json({ error: mapped.error, code: mapped.code });
      }
    }
  } catch (error) {
    void captureServerError(error, { route: '/api/auth/resend-confirmation' });
  }
  res.json({
    ok: true,
    message: 'If an unconfirmed account exists for this email, a new verification link has been sent. If it does not arrive on Supabase free tier, configure custom SMTP (such as Resend) in Supabase Auth.',
  });
});

app.post('/api/auth/session', authLimiter, async (req, res) => {
  if (!verifyCookieMutationOrigin(req)) {
    return res.status(403).json({ error: 'Session verification rejected due to origin mismatch.' });
  }
  const body = z.object({
    accessToken: z.string().trim().min(10).max(4096),
    refreshToken: z.string().trim().min(10).max(4096).optional(),
  }).safeParse(req.body);
  if (!body.success) return res.status(400).json({ error: 'Invalid confirmation token.' });

  const client = getSupabaseAdmin() || getSupabaseAnon();
  if (!client) return res.status(503).json({ error: 'Supabase Auth is not configured on this server.' });

  try {
    const { data, error } = await client.auth.getUser(body.data.accessToken);
    if (error || !data.user) {
      return res.status(401).json({ error: 'Verification link is invalid or expired. Please request a new link or sign in.' });
    }

    let role: 'student' | 'teacher' | 'admin' = 'student';
    const admin = getSupabaseAdmin();
    if (admin) {
      const { data: profile, error: profileError } = await admin.from('profiles').select('role').eq('id', data.user.id).maybeSingle();
      if (profileError) {
        const formatted = formatProfileDbError(profileError, 'session');
        return res.status(formatted.status).json({ error: formatted.error, code: formatted.code });
      }
      if (!profile) {
        let { error: upsertError } = await admin.from('profiles').upsert({
          id: data.user.id,
          email: (data.user.email || '').toLowerCase(),
          display_name: '',
          role: 'student',
        }, { onConflict: 'id', ignoreDuplicates: true });
        if (upsertError && (upsertError.code === '42703' || upsertError.code === 'PGRST204') && /display_name/i.test(String(upsertError.message || ''))) {
          const retry = await admin.from('profiles').upsert({
            id: data.user.id,
            email: (data.user.email || '').toLowerCase(),
            role: 'student',
          }, { onConflict: 'id', ignoreDuplicates: true });
          upsertError = retry.error;
        }
        if (upsertError) {
          const formatted = formatProfileDbError(upsertError, 'session');
          return res.status(formatted.status).json({ error: formatted.error, code: formatted.code });
        }
        const { data: reread, error: rereadError } = await admin.from('profiles').select('role').eq('id', data.user.id).maybeSingle();
        if (rereadError) {
          const formatted = formatProfileDbError(rereadError, 'session');
          return res.status(formatted.status).json({ error: formatted.error, code: formatted.code });
        }
        if (reread?.role === 'teacher' || reread?.role === 'admin') role = reread.role;
      } else if (profile.role === 'teacher' || profile.role === 'admin') {
        role = profile.role;
      }
    }

    if (body.data.refreshToken) {
      setRefreshCookie(req, res, body.data.refreshToken);
    }
    res.json({
      accessToken: body.data.accessToken,
      user: { userId: data.user.id, email: (data.user.email || '').toLowerCase(), role },
    });
  } catch (error) {
    void captureServerError(error, { route: '/api/auth/session' });
    res.status(502).json({ error: 'Could not verify this session right now. Please try signing in again.' });
  }
});

app.post('/api/auth/signin', authLimiter, async (req, res) => {
  const body = z.object({
    email: z.string().trim().toLowerCase().email(),
    password: z.string().min(1).max(128),
  }).safeParse(req.body);
  if (!body.success) return res.status(400).json({ error: 'Provide email and password.' });

  const anon = createSupabaseAnonClient() || getSupabaseAnon();
  if (!anon) return res.status(503).json({ error: 'Supabase Auth is not configured on this server.', code: 'AUTH_NOT_CONFIGURED' });

  try {
    const { data, error } = await anon.auth.signInWithPassword({
      email: body.data.email,
      password: body.data.password,
    });
    if (error || !data.session || !data.user) {
      const mapped = mapSupabaseAuthError(error?.message || 'Invalid credentials.', 401);
      return res.status(mapped.status).json({ error: mapped.error, code: mapped.code });
    }

    let role: 'student' | 'teacher' | 'admin' = 'student';
    const admin = getSupabaseAdmin();
    if (admin) {
      const { data: profile, error: profileError } = await admin.from('profiles').select('role').eq('id', data.user.id).maybeSingle();
      if (profileError) {
        console.error('[StudyStein Auth] profile read failed during signin:', {
          code: profileError.code,
          message: profileError.message,
        });
        const formatted = formatProfileDbError(profileError, 'signin');
        return res.status(formatted.status).json({ error: formatted.error, code: formatted.code });
      }
      if (!profile) {
        let { error: upsertError } = await admin.from('profiles').upsert({
          id: data.user.id,
          email: (data.user.email || body.data.email).toLowerCase(),
          display_name: '',
          role: 'student',
        }, { onConflict: 'id', ignoreDuplicates: true });
        if (upsertError && (upsertError.code === '42703' || upsertError.code === 'PGRST204') && /display_name/i.test(String(upsertError.message || ''))) {
          const retry = await admin.from('profiles').upsert({
            id: data.user.id,
            email: (data.user.email || body.data.email).toLowerCase(),
            role: 'student',
          }, { onConflict: 'id', ignoreDuplicates: true });
          upsertError = retry.error;
        }
        if (upsertError) {
          console.error('[StudyStein Auth] profile upsert failed during signin:', {
            code: upsertError.code,
            message: upsertError.message,
          });
          const formatted = formatProfileDbError(upsertError, 'signin');
          return res.status(formatted.status).json({ error: formatted.error, code: formatted.code });
        }
        const { data: reread, error: rereadError } = await admin.from('profiles').select('role').eq('id', data.user.id).maybeSingle();
        if (rereadError) {
          const formatted = formatProfileDbError(rereadError, 'signin');
          return res.status(formatted.status).json({ error: formatted.error, code: formatted.code });
        }
        if (reread?.role === 'teacher' || reread?.role === 'admin') role = reread.role;
      } else if (profile.role === 'teacher' || profile.role === 'admin') {
        role = profile.role;
      }
    }

    if (data.session.refresh_token) {
      setRefreshCookie(req, res, data.session.refresh_token);
    }

    res.json({
      accessToken: data.session.access_token,
      user: { userId: data.user.id, email: (data.user.email || '').toLowerCase(), role },
    });
  } catch (error) {
    void captureServerError(error, { route: '/api/auth/signin' });
    res.status(502).json({ error: 'Sign-in could not be completed right now. Please try again.' });
  }
});

app.post('/api/auth/refresh', authLimiter, async (req, res) => {
  if (!verifyCookieMutationOrigin(req)) {
    return res.status(403).json({ error: 'Session refresh rejected due to origin mismatch.' });
  }
  const cookies = parseCookieHeader(req.headers.cookie);
  const refreshToken = cookies[REFRESH_COOKIE_NAME];
  if (!refreshToken) return res.status(401).json({ error: 'No active session.' });
  const anon = createSupabaseAnonClient() || getSupabaseAnon();
  if (!anon) return res.status(503).json({ error: 'Supabase Auth is not configured on this server.', code: 'AUTH_NOT_CONFIGURED' });
  try {
    const { data, error } = await anon.auth.refreshSession({ refresh_token: refreshToken });
    if (error || !data.session || !data.user) {
      clearRefreshCookie(req, res);
      return res.status(401).json({ error: 'Session expired. Please sign in again.', code: 'SESSION_EXPIRED' });
    }
    let role: 'student' | 'teacher' | 'admin' = 'student';
    const admin = getSupabaseAdmin();
    if (admin) {
      const { data: profile, error: profileError } = await admin.from('profiles').select('role').eq('id', data.user.id).maybeSingle();
      if (profileError) {
        const formatted = formatProfileDbError(profileError, 'session');
        return res.status(formatted.status).json({ error: formatted.error, code: formatted.code });
      }
      if (profile?.role === 'teacher' || profile?.role === 'admin') role = profile.role;
    }
    if (data.session.refresh_token) {
      setRefreshCookie(req, res, data.session.refresh_token);
    }
    res.json({
      accessToken: data.session.access_token,
      user: { userId: data.user.id, email: (data.user.email || '').toLowerCase(), role },
    });
  } catch (error) {
    void captureServerError(error, { route: '/api/auth/refresh' });
    res.status(502).json({ error: 'Session refresh failed. Please sign in again.', code: 'REFRESH_FAILED' });
  }
});

app.post('/api/auth/signout', async (req, res) => {
  if (!verifyCookieMutationOrigin(req)) {
    return res.status(403).json({ error: 'Sign-out rejected due to origin mismatch.', code: 'ORIGIN_MISMATCH' });
  }
  const authHeader = req.headers.authorization;
  const accessToken = authHeader?.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  const admin = getSupabaseAdmin();
  if (accessToken && admin?.auth?.admin?.signOut) {
    await admin.auth.admin.signOut(accessToken, 'local').catch(() => {});
  }
  clearRefreshCookie(req, res);
  res.json({ ok: true });
});

app.use('/api/materials', requireAnyUser);
app.use('/api/student', requireAnyUser);
app.use('/api/animation', requireAnyUser);
app.use('/api/diagrams', requireAnyUser);
app.use('/api/tutor', requireAnyUser);
app.use('/api/voice', requireAnyUser);
app.use('/api/youtube', requireAnyUser);
app.use('/api/openalex', requireAnyUser);
app.use('/api/orchestrate', requireAnyUser);
app.use('/api/simulation', requireAnyUser);
app.use('/api/explorer', requireAnyUser);
app.use('/api/projects', requireAnyUser);
app.use('/api/exports', requireAnyUser);
app.use('/api/generate', requireTeacher);
app.use('/api/teacher', requireTeacher);
app.use('/api/share', requireTeacher);

// Material upload & heading extraction
app.post('/api/materials/upload', upload.array('files', 10), async (req, res) => {
  const auth = await getRequestAuth(req);
  const files = (req.files || []) as Express.Multer.File[];
  if (!files.length) return res.status(400).json({ error: 'Choose at least one supported file.' });

  let projectId = typeof req.body.projectId === 'string' && z.string().uuid().safeParse(req.body.projectId).success ? req.body.projectId : undefined;
  if (projectId && !(await assertProjectOwnership(projectId, auth?.userId))) {
    for (const file of files) fs.rmSync(file.path, { force: true });
    return res.status(404).json({ error: 'Project not found.' });
  }

  const extractedRows: Array<{ id: string; file: Express.Multer.File; extracted: Awaited<ReturnType<typeof extractMaterial>> }> = [];
  let createdDraft = '';
  try {
    for (const file of files) {
      const ext = path.extname(file.originalname).toLowerCase();
      const bytes = fs.readFileSync(file.path);
      const signatureOk =
        ext === '.pdf'
          ? bytes.subarray(0, 5).toString() === '%PDF-'
          : ext === '.png'
            ? bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
            : ext === '.jpg' || ext === '.jpeg'
              ? bytes[0] === 0xff && bytes[1] === 0xd8
              : ['.docx', '.pptx'].includes(ext)
                ? bytes.subarray(0, 2).toString() === 'PK'
                : false;
      if (!signatureOk) throw new Error(`${file.originalname}: the file content does not match its extension.`);
      const extracted = await extractMaterial(bytes, file.mimetype, file.originalname);
      extractedRows.push({ id: randomUUID(), file, extracted });
    }

    const workspaceType = req.body.workspaceType === 'student' ? 'student' : 'teacher';
    if (!projectId) {
      projectId = createDraftProject(typeof req.body.topic === 'string' ? req.body.topic : 'Untitled lesson', auth?.userId, workspaceType);
      createdDraft = projectId;
      if (auth?.userId) {
        await supabaseCreateProject({
          id: projectId,
          ownerId: auth.userId,
          workspaceType,
          title: typeof req.body.topic === 'string' ? req.body.topic : 'Untitled lesson',
        });
      }
    }
    const boundProject = projectId;
    db.transaction(() => {
      for (const row of extractedRows) {
        db.prepare('INSERT INTO materials (id,project_id,original_name,stored_name,mime_type,byte_size,extracted_text,extraction_method,page_count,created_at) VALUES (?,?,?,?,?,?,?,?,?,?)').run(
          row.id,
          boundProject,
          row.file.originalname.slice(0, 255),
          path.basename(row.file.filename),
          row.file.mimetype,
          row.file.size,
          row.extracted.text.slice(0, 250000),
          row.extracted.method,
          row.extracted.pageCount,
          nowIso(),
        );
        if (auth?.userId) setMaterialOwner(row.id, auth.userId);
      }
    })();
    if (auth?.userId) {
      for (const row of extractedRows) {
        await supabaseCreateMaterial({
          id: row.id,
          projectId: boundProject,
          ownerId: auth.userId,
          originalName: row.file.originalname.slice(0, 255),
          storedName: path.basename(row.file.filename),
          storagePath: '',
          mimeType: row.file.mimetype,
          byteSize: row.file.size,
          extractedText: row.extracted.text.slice(0, 250000),
          extractionMethod: row.extracted.method,
          pageCount: row.extracted.pageCount,
        });
      }
    }

    if (supabaseStatus().storageEnabled) {
      for (const row of extractedRows) {
        try {
          const bytes = fs.readFileSync(row.file.path);
          const storagePath = await uploadToSupabaseStorage('studystein-uploads', `${auth?.userId || 'local'}/${row.id}-${path.basename(row.file.filename)}`, bytes, row.file.mimetype);
          if (storagePath && auth?.userId) setMaterialOwner(row.id, auth.userId, storagePath);
          if (storagePath && auth?.userId) {
            await supabaseUpdateMaterialStorage(row.id, auth.userId, storagePath);
          }
        } catch {
          // Local/tmp fallback remains functional.
        }
      }
    }
  } catch (error) {
    for (const file of files) fs.rmSync(file.path, { force: true });
    if (createdDraft) {
      db.prepare('DELETE FROM projects WHERE id=?').run(createdDraft);
      if (auth?.userId) {
        await supabaseDeleteProject(createdDraft, auth.userId).catch(() => {});
      }
    }
    return res.status(422).json({ error: errorMessage(error) });
  }

  res.status(201).json({
    projectId,
    materials: extractedRows.map(row => ({
      id: row.id,
      name: row.file.originalname,
      bytes: row.file.size,
      text: row.extracted.text.slice(0, 12000),
      characters: row.extracted.text.length,
      pages: row.extracted.pageCount,
      method: row.extracted.method,
      headings: row.extracted.headings,
    })),
  });
});

app.delete('/api/materials/:id', async (req, res) => {
  const auth = await getRequestAuth(req);
  if (auth?.userId) {
    try {
      const deleted = await supabaseDeleteMaterial(req.params.id, auth.userId);
      if (!deleted) return res.status(404).json({ error: 'Material not found.' });
      res.json({ ok: true });
      return;
    } catch (error) {
      return res.status(502).json({ error: errorMessage(error) });
    }
  }
  const materialRow = getMaterialRow(req.params.id);
  const material = db.prepare('SELECT id,stored_name FROM materials WHERE id=?').get(req.params.id) as { id: string; stored_name: string } | undefined;
  if (!material || !materialRow) return res.status(404).json({ error: 'Material not found.' });
  if (materialRow.owner_id && materialRow.owner_id !== auth?.userId) {
    return res.status(403).json({ error: 'You do not have permission to delete this material.' });
  }
  const storedPath = path.resolve(uploadDir, path.basename(material.stored_name));
  if (!storedPath.startsWith(path.resolve(uploadDir) + path.sep)) return res.status(403).json({ error: 'Material path is not permitted.' });
  db.prepare('DELETE FROM materials WHERE id=?').run(material.id);
  fs.rmSync(storedPath, { force: true });
  res.json({ ok: true });
});

// Teacher/Shared lesson generation + exports
app.post('/api/generate', generateLimiter, async (req, res) => {
  const auth = await getRequestAuth(req);
  const parsed = createSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Check the lesson details and choose at least one output.', details: parsed.error.flatten() });
  const input = parsed.data;
  if (!input.topic?.trim() && !input.materialIds.length && !input.pastedText?.trim()) {
    return res.status(400).json({ error: 'Enter a topic, upload material, or paste source text.' });
  }
  if (input.projectId && !(await assertProjectOwnership(input.projectId, auth?.userId))) {
    return res.status(404).json({ error: 'Project not found.' });
  }

  const materialRows = input.materialIds.length
    ? (auth?.userId
      ? await supabaseGetMaterials(input.materialIds, auth.userId)
      : db.prepare(`SELECT id,project_id,original_name,extracted_text,page_count FROM materials WHERE id IN (${input.materialIds.map(() => '?').join(',')})`).all(...input.materialIds) as Array<{ id: string; project_id: string; original_name: string; extracted_text: string; page_count: number }>)
    : [];
  if (materialRows.length !== input.materialIds.length) return res.status(400).json({ error: 'One or more selected materials are unavailable.' });
  if (input.projectId && materialRows.some(item => item.project_id !== input.projectId)) return res.status(403).json({ error: 'A material belongs to a different project.' });

  const sourceText = [input.pastedText ? `[Teacher-provided text]\n${input.pastedText}` : '', ...materialRows.map(item => `[Source: ${item.original_name}]\n${item.extracted_text}`)].filter(Boolean).join('\n\n').slice(0, 42000);
  try {
    const generated = await generateLesson({
      topic: input.topic,
      subject: input.subject,
      grade: input.grade,
      curriculum: input.curriculum,
      prompt: input.prompt,
      sourceText,
    });
    const id = input.projectId || createDraftProject(generated.lesson.title, auth?.userId, input.workspaceType);
    if (auth?.userId) {
      if (!input.projectId) {
        await supabaseCreateProject({
          id,
          ownerId: auth.userId,
          workspaceType: input.workspaceType,
          title: generated.lesson.title,
          subject: input.subject,
          grade: input.grade,
          curriculum: input.curriculum,
          prompt: input.prompt,
        });
      }
    }
    const now = nowIso();
    db.prepare('UPDATE projects SET title=?,subject=?,grade=?,curriculum=?,prompt=?,lesson_json=?,status=?,updated_at=? WHERE id=?').run(
      generated.lesson.title,
      input.subject || '',
      input.grade || '',
      input.curriculum || '',
      input.prompt,
      JSON.stringify(generated.lesson),
      'ready',
      now,
      id,
    );
    if (auth?.userId) {
      await supabaseUpdateProject(id, auth.userId, {
        title: generated.lesson.title,
        subject: input.subject || '',
        grade: input.grade || '',
        curriculum: input.curriculum || '',
        prompt: input.prompt,
        lesson_json: generated.lesson,
        status: 'ready',
      });
    }
    const files = await createExports(id, generated.lesson, input.outputs, auth?.userId);
    const materialSummary = auth?.userId
      ? materialRows.map(item => ({
          id: item.id,
          original_name: item.original_name,
          extraction_method: (item as { extraction_method?: string }).extraction_method || 'supabase',
          page_count: item.page_count,
        }))
      : input.materialIds.length
        ? db.prepare(`SELECT id,original_name,extraction_method,page_count FROM materials WHERE id IN (${input.materialIds.map(() => '?').join(',')})`).all(...input.materialIds)
        : [];
    res.status(201).json({
      project: { id, title: generated.lesson.title, grade: input.grade || '', subject: input.subject || '', status: 'ready', updatedAt: now },
      lesson: generated.lesson,
      provider: generated.provider,
      materials: materialSummary,
      exports: files,
    });
  } catch (error) {
    void captureServerError(error, { route: '/api/generate' });
    const message = errorMessage(error);
    res.status(statusForAiError(error)).json({ error: message });
  }
});

app.get('/api/projects', async (req, res) => {
  const auth = await getRequestAuth(req);
  if (auth?.userId) {
    try {
      const projects = await supabaseListProjects(auth.userId);
      res.json({ projects });
      return;
    } catch (error) {
      return res.status(502).json({ error: errorMessage(error) });
    }
  }
  const projects = listProjectsForUser(auth?.userId).map(p => ({
    id: p.id,
    title: p.title,
    subject: p.subject,
    grade: p.grade,
    curriculum: p.curriculum,
    workspace_type: p.workspace_type || 'teacher',
    status: p.status,
    created_at: p.created_at,
    updated_at: p.updated_at,
  }));
  res.json({ projects });
});

app.get('/api/projects/:id', async (req, res) => {
  const auth = await getRequestAuth(req);
  if (auth?.userId) {
    try {
      const project = await supabaseGetProject(req.params.id, auth.userId);
      if (!project) return res.status(404).json({ error: 'Project not found.' });
      const materials = await supabaseListMaterials(req.params.id, auth.userId);
      const exports = await supabaseListExports(auth.userId, req.params.id);
      res.json({
        project: {
          id: project.id,
          title: project.title,
          subject: project.subject,
          grade: project.grade,
          curriculum: project.curriculum,
          prompt: project.prompt,
          lesson: project.lesson_json,
          status: project.status,
          created_at: project.created_at,
          updated_at: project.updated_at,
        },
        materials: materials.map(m => ({ ...m, headings: extractHeadings(String(m.extracted_text || '')) })),
        exports,
      });
      return;
    } catch (error) {
      return res.status(502).json({ error: errorMessage(error) });
    }
  }
  const project = rowProject(req.params.id);
  if (!project || !(await assertProjectOwnership(req.params.id, auth?.userId))) {
    return res.status(404).json({ error: 'Project not found.' });
  }
  const materialList = (db.prepare('SELECT id,original_name,mime_type,byte_size,extracted_text,extraction_method,page_count,created_at FROM materials WHERE project_id=? ORDER BY created_at').all(req.params.id) as Array<Record<string, unknown>>).map(m => ({
    ...m,
    headings: extractHeadings(String(m.extracted_text || '')),
  }));
  res.json({
    project: {
      ...project,
      lesson: project.lesson_json ? JSON.parse(String(project.lesson_json)) : null,
      lesson_json: undefined,
    },
    materials: materialList,
    exports: rowsExports(req.params.id),
  });
});

app.put('/api/projects/:id/lesson', requireTeacher, async (req, res) => {
  const auth = await getRequestAuth(req);
  const projectId = Array.isArray(req.params.id) ? req.params.id[0] || '' : req.params.id;
  try {
    if (auth?.userId) {
      const project = await supabaseGetProject(projectId, auth.userId);
      if (!project) return res.status(404).json({ error: 'Project not found.' });
    } else {
      const project = rowProject(projectId);
      if (!project || !(await assertProjectOwnership(projectId, auth?.userId))) {
        return res.status(404).json({ error: 'Project not found.' });
      }
    }
    const parsed = LessonSchema.safeParse(req.body.lesson);
    if (!parsed.success) return res.status(400).json({ error: 'Lesson structure is invalid.', details: parsed.error.flatten() });
    db.prepare('UPDATE projects SET title=?,lesson_json=?,updated_at=? WHERE id=?').run(parsed.data.title, JSON.stringify(parsed.data), nowIso(), projectId);
    if (auth?.userId) {
      await supabaseUpdateProject(projectId, auth.userId, { title: parsed.data.title, lesson_json: parsed.data });
    }
    res.json({ ok: true, lesson: parsed.data });
  } catch (error) {
    return res.status(502).json({ error: errorMessage(error) });
  }
});

app.post('/api/projects/:id/exports', requireTeacher, async (req, res) => {
  const auth = await getRequestAuth(req);
  const projectId = Array.isArray(req.params.id) ? req.params.id[0] || '' : req.params.id;
  let lessonJsonRaw: unknown = null;
  try {
    if (auth?.userId) {
      const project = await supabaseGetProject(projectId, auth.userId);
      if (!project) return res.status(404).json({ error: 'Project not found.' });
      lessonJsonRaw = project.lesson_json;
    } else {
      const project = rowProject(projectId);
      if (!project || !(await assertProjectOwnership(projectId, auth?.userId))) {
        return res.status(404).json({ error: 'Project not found.' });
      }
      lessonJsonRaw = project.lesson_json;
    }
  } catch (error) {
    return res.status(502).json({ error: errorMessage(error) });
  }
  if (!lessonJsonRaw) return res.status(409).json({ error: 'Generate lesson content before exporting.' });
  const formats = z.array(z.enum(outputFormats)).min(1).max(6).safeParse(req.body.formats);
  if (!formats.success) return res.status(400).json({ error: 'Select one or more supported export formats.' });
  try {
    const parsedLesson = LessonSchema.parse(typeof lessonJsonRaw === 'string' ? JSON.parse(lessonJsonRaw) : lessonJsonRaw);
    const files = await createExports(projectId, parsedLesson, formats.data, auth?.userId);
    res.json({ exports: files });
  } catch (error) {
    res.status(422).json({ error: errorMessage(error) });
  }
});

app.get('/api/exports', async (req, res) => {
  const auth = await getRequestAuth(req);
  if (auth?.userId) {
    try {
      res.json({ exports: await supabaseListExports(auth.userId) });
      return;
    } catch (error) {
      return res.status(502).json({ error: errorMessage(error) });
    }
  }
  res.json({ exports: rowsExports(undefined, auth?.userId) });
});

app.get('/api/exports/:id/download', async (req, res) => {
  const auth = await getRequestAuth(req);
  if (auth?.userId) {
    try {
      const durable = await supabaseGetExport(req.params.id, auth.userId);
      if (!durable || durable.status !== 'complete') return res.status(404).json({ error: 'Completed export not found.' });
      const safeFileName = String(durable.file_name || `export.${durable.format}`).replace(/[\r\n"]/g, '_');
      if (durable.storage_path) {
        const [bucket, ...rest] = String(durable.storage_path).split('/');
        const bytes = await downloadFromSupabaseStorage(bucket, rest.join('/'));
        if (bytes) {
          res.setHeader('Cache-Control', 'no-store');
          res.setHeader('X-Content-Type-Options', 'nosniff');
          res.setHeader('Content-Disposition', `attachment; filename="${safeFileName}"`);
          res.type(formatMime[String(durable.format)] || 'application/octet-stream');
          return res.send(bytes);
        }
      }
      const resolved = path.resolve(String(durable.file_path));
      if (!resolved.startsWith(path.resolve(exportDir) + path.sep)) return res.status(403).json({ error: 'Export path is not permitted.' });
      await fs.promises.access(resolved, fs.constants.R_OK);
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.type(formatMime[String(durable.format)] || 'application/octet-stream');
      return res.download(resolved, safeFileName);
    } catch (error) {
      return res.status(error instanceof Error && 'code' in error ? 404 : 502).json({ error: 'Completed export is no longer available.' });
    }
  }
  const exportRow = getExportRow(req.params.id);
  const item = db.prepare('SELECT file_name,file_path,status,format FROM exports WHERE id=?').get(req.params.id) as { file_name: string; file_path: string; status: string; format: string } | undefined;
  if (!item || item.status !== 'complete') return res.status(404).json({ error: 'Completed export not found.' });
  if (exportRow?.owner_id && exportRow.owner_id !== auth?.userId) {
    return res.status(403).json({ error: 'You do not have permission to download this export.' });
  }

  const resolved = path.resolve(item.file_path);
  if (!resolved.startsWith(path.resolve(exportDir) + path.sep)) return res.status(403).json({ error: 'Export path is not permitted.' });
  try {
    await fs.promises.access(resolved, fs.constants.R_OK);
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.type(formatMime[item.format] || 'application/octet-stream');
    return res.download(resolved, item.file_name);
  } catch {
    if (exportRow?.storage_path) {
      const [bucket, ...rest] = exportRow.storage_path.split('/');
      const bytes = await downloadFromSupabaseStorage(bucket, rest.join('/'));
      if (bytes) {
        res.setHeader('Cache-Control', 'no-store');
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.setHeader('Content-Disposition', `attachment; filename="${item.file_name.replace(/[\r\n"]/g, '_')}"`);
        res.type(formatMime[item.format] || 'application/octet-stream');
        return res.send(bytes);
      }
      const signedUrl = await createSupabaseDownloadUrl(bucket, rest.join('/'));
      if (signedUrl) return res.redirect(signedUrl);
    }
    return res.status(404).json({ error: 'Export file is no longer available.' });
  }
});

// Student Smart Notes + Series Notes + Mind Map
app.post('/api/student/notes', generateLimiter, async (req, res) => {
  const auth = await getRequestAuth(req);
  const body = z.object({
    topic: z.string().max(160).optional(),
    subject: z.string().max(100).optional(),
    grade: z.string().max(40).optional(),
    studyMode: z.enum(['first_time', 'revision']).default('first_time'),
    selectedHeadings: z.array(z.string().max(120)).max(16).optional(),
    materialIds: z.array(z.string().uuid()).max(10).default([]),
    pastedText: z.string().max(30000).optional(),
  }).safeParse(req.body);
  if (!body.success) return res.status(400).json({ error: 'Provide a topic or study material.' });
  const input = body.data;
  if (!input.topic?.trim() && !input.materialIds.length && !input.pastedText?.trim()) {
    return res.status(400).json({ error: 'Enter a topic, upload textbook material, or paste notes.' });
  }

  let materialRows: Array<{ id: string; original_name: string; extracted_text: string }> = [];
  if (input.materialIds.length) {
    if (auth?.userId) {
      materialRows = await supabaseGetMaterials(input.materialIds, auth.userId);
      if (materialRows.length !== input.materialIds.length) {
        return res.status(404).json({ error: 'One or more selected materials are unavailable.' });
      }
    } else {
      for (const id of input.materialIds) {
        const material = getMaterialRow(id);
        if (!material || material.owner_id !== auth?.userId) {
          return res.status(404).json({ error: 'One or more selected materials are unavailable.' });
        }
      }
      materialRows = db.prepare(`SELECT id,original_name,extracted_text FROM materials WHERE id IN (${input.materialIds.map(() => '?').join(',')})`).all(...input.materialIds) as Array<{ id: string; original_name: string; extracted_text: string }>;
    }
  }
  const sourceText = [input.pastedText || '', ...materialRows.map(m => `[Source: ${m.original_name}]\n${m.extracted_text}`)].filter(Boolean).join('\n\n');

  try {
    const result = await generateSmartNotes({
      topic: input.topic,
      subject: input.subject,
      grade: input.grade,
      studyMode: input.studyMode,
      selectedHeadings: input.selectedHeadings,
      sourceText,
    });
    res.json(result);
  } catch (error) {
    void captureServerError(error, { route: '/api/student/notes' });
    const msg = errorMessage(error);
    res.status(statusForAiError(error)).json({ error: msg });
  }
});

app.post('/api/student/notes/export', async (req, res) => {
  const body = z.object({
    format: z.enum(['pdf', 'docx']),
    notes: SmartNotesSchema,
  }).safeParse(req.body);
  if (!body.success) return res.status(400).json({ error: 'Invalid notes payload for export.' });
  try {
    const buffer = body.data.format === 'pdf' ? await makeNotesPdf(body.data.notes) : await makeNotesDocx(body.data.notes);
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Content-Disposition', `attachment; filename="studystein-notes.${body.data.format}"`);
    res.type(formatMime[body.data.format]).send(buffer);
  } catch (error) {
    res.status(422).json({ error: errorMessage(error) });
  }
});

// Student Blurting (Active Recall Evaluation)
app.post('/api/student/problem-visualization', generateLimiter, async (req, res) => {
  const body = z.object({
    problemText: z.string().trim().min(10).max(5000),
    subject: z.string().trim().min(1).max(100).default('General'),
    grade: z.string().trim().min(1).max(40).default('9'),
    context: z.string().max(16000).default(''),
  }).safeParse(req.body);
  if (!body.success) {
    return res.status(400).json({ error: 'Enter the complete problem statement so StudyStein can identify givens and ambiguity.' });
  }
  try {
    const result = await generateProblemVisualization(body.data);
    res.json(result);
  } catch (error) {
    void captureServerError(error, { route: '/api/student/problem-visualization' });
    res.status(statusForAiError(error)).json({ error: errorMessage(error) });
  }
});

// Student Blurting (Active Recall Evaluation)
app.post('/api/student/blurting', generateLimiter, async (req, res) => {
  const auth = await getRequestAuth(req);
  const admin = auth?.userId ? getSupabaseAdmin() : null;
  const body = z.object({
    topic: z.string().trim().min(2).max(180),
    recallText: z.string().trim().min(10).max(15000),
    referenceText: z.string().max(30000).default(''),
  }).safeParse(req.body);
  if (!body.success) return res.status(400).json({ error: 'Write at least a few sentences from memory to evaluate your recall.' });
  if (auth?.userId && !admin && (isVercel || process.env.NODE_ENV === 'production')) {
    return res.status(503).json({ error: 'Persistent learning records require Supabase server credentials.' });
  }
  try {
    const result = await evaluateBlurting(body.data);
    if (admin && auth?.userId) {
      const { error } = await admin.from('blurting_sessions').insert({
        user_id: auth.userId,
        topic: body.data.topic,
        recall_text: body.data.recallText,
        evaluation_json: result.evaluation,
      });
      if (error) return res.status(502).json({ error: 'The evaluation was generated but could not be saved to your progress record.' });
    } else {
      blurtingSessionsStore.push({
        id: randomUUID(),
        userId: auth?.userId,
        topic: body.data.topic,
        coverageScore: result.evaluation.coverageScore,
        summary: result.evaluation.conceptualSummary,
        createdAt: nowIso(),
      });
      if (blurtingSessionsStore.length > 500) blurtingSessionsStore.splice(0, blurtingSessionsStore.length - 500);
    }
    res.json(result);
  } catch (error) {
    void captureServerError(error, { route: '/api/student/blurting' });
    res.status(statusForAiError(error)).json({ error: errorMessage(error) });
  }
});

// Student Quiz — CRITICAL RULE: No user-selectable difficulty allowed!
app.post('/api/student/quiz', generateLimiter, async (req, res) => {
  const auth = await getRequestAuth(req);
  if ('difficulty' in (req.body || {}) || 'intensity' in (req.body || {})) {
    return res.status(400).json({ error: 'Student quiz difficulty is selected automatically by StudyStein.' });
  }
  const body = z.object({
    topic: z.string().trim().min(2).max(180),
    grade: z.string().max(40).optional(),
    studyMode: z.enum(['first_time', 'revision']).default('first_time'),
    sourceText: z.string().max(30000).default(''),
  }).safeParse(req.body);
  if (!body.success) return res.status(400).json({ error: 'Provide a topic before generating a student quiz.' });

  let recent = quizAttemptsStore.filter(a => a.userId === auth?.userId).slice(-3).reverse();
  const admin = auth?.userId ? getSupabaseAdmin() : null;
  if (admin && auth?.userId) {
    const { data, error } = await admin
      .from('quiz_attempts')
      .select('score,total')
      .eq('user_id', auth.userId)
      .order('created_at', { ascending: false })
      .limit(3);
    if (error) return res.status(502).json({ error: 'Could not load recent quiz results for difficulty adaptation.' });
    recent = (data || []).map((row, index) => ({
      id: `saved-${index}`,
      userId: auth.userId,
      topic: '',
      studyMode: 'first_time' as const,
      derivedDifficulty: '',
      score: row.score,
      total: row.total,
      weakConcepts: [],
      createdAt: '',
    }));
  }
  const pastAccuracyPercent = recent.length
    ? Math.round((recent.reduce((sum, a) => sum + a.score / Math.max(a.total, 1), 0) / recent.length) * 100)
    : undefined;

  try {
    const result = await generateStudentQuiz({
      ...body.data,
      pastAccuracyPercent,
    });
    const quizId = randomUUID();
    if (auth?.userId && !admin && (isVercel || process.env.NODE_ENV === 'production')) {
      return res.status(503).json({ error: 'Persistent quiz sessions require Supabase server credentials.' });
    }
    if (admin && auth?.userId) {
      const { error } = await admin.from('student_quiz_sessions').insert({
        id: quizId,
        user_id: auth.userId,
        topic: body.data.topic,
        study_mode: result.quiz.studyMode,
        derived_difficulty: result.quiz.derivedDifficulty,
        quiz_json: result.quiz,
      });
      if (error) return res.status(502).json({ error: 'The quiz was generated but could not be saved for secure grading.' });
    } else {
      createStudentQuizSession({
        id: quizId,
        userId: auth?.userId,
        topic: body.data.topic,
        studyMode: result.quiz.studyMode,
        derivedDifficulty: result.quiz.derivedDifficulty,
        quizJson: JSON.stringify(result.quiz),
        createdAt: nowIso(),
      });
    }
    res.json({
      quizId,
      quiz: {
        ...result.quiz,
        questions: result.quiz.questions.map(({ answerIndex: _answerIndex, answerText: _answerText, explanation: _explanation, ...question }) => question),
      },
      provider: result.provider,
    });
  } catch (error) {
    void captureServerError(error, { route: '/api/student/quiz' });
    res.status(statusForAiError(error)).json({ error: errorMessage(error) });
  }
});

app.post('/api/student/quiz/grade', async (req, res) => {
  const auth = await getRequestAuth(req);
  const body = z.object({
    quizId: z.string().uuid(),
    answers: z.record(z.string(), z.number().int().min(0).max(3)),
  }).safeParse(req.body);
  if (!body.success) return res.status(400).json({ error: 'Invalid quiz submission.' });

  const admin = auth?.userId ? getSupabaseAdmin() : null;
  if (auth?.userId && !admin && (isVercel || process.env.NODE_ENV === 'production')) {
    return res.status(503).json({ error: 'Persistent quiz grading requires Supabase server credentials.' });
  }

  if (admin && auth?.userId) {
    const { data: savedAttempt, error } = await admin.from('quiz_attempts')
      .select('grade_result')
      .eq('quiz_session_id', body.data.quizId)
      .eq('user_id', auth.userId)
      .maybeSingle();
    if (error) return res.status(502).json({ error: 'Could not check whether this quiz was already graded.' });
    if (savedAttempt?.grade_result) {
      const { error: cleanupError } = await admin.from('student_quiz_sessions').delete()
        .eq('id', body.data.quizId)
        .eq('user_id', auth.userId);
      if (cleanupError) {
        void captureServerError(cleanupError, { route: '/api/student/quiz/grade' });
      }
      return res.json(savedAttempt.grade_result);
    }
  }

  let quiz: ReturnType<typeof StudentQuizSchema.parse> | undefined;
  let ownerId: string | undefined;
  if (admin && auth?.userId) {
    const { data, error } = await admin
      .from('student_quiz_sessions')
      .select('quiz_json,user_id')
      .eq('id', body.data.quizId)
      .eq('user_id', auth.userId)
      .maybeSingle();
    if (error) return res.status(502).json({ error: 'Could not load the quiz for grading.' });
    if (!data) return res.status(404).json({ error: 'Quiz session not found or already submitted.' });
    const parsedQuiz = StudentQuizSchema.safeParse(data.quiz_json);
    if (!parsedQuiz.success) return res.status(500).json({ error: 'The saved quiz is invalid and cannot be graded.' });
    quiz = parsedQuiz.data;
    ownerId = data.user_id;
  } else {
    const session = getStudentQuizSession(body.data.quizId, auth?.userId);
    if (!session) return res.status(404).json({ error: 'Quiz session not found or already submitted.' });
    const parsedQuiz = StudentQuizSchema.safeParse(JSON.parse(session.quizJson));
    if (!parsedQuiz.success) return res.status(500).json({ error: 'The saved quiz is invalid and cannot be graded.' });
    quiz = parsedQuiz.data;
    ownerId = session.userId;
  }

  const questions = quiz.questions;
  const questionIds = new Set(questions.map(question => question.id));
  if (Object.keys(body.data.answers).length !== questions.length ||
    questions.some(question => !Object.hasOwn(body.data.answers, question.id)) ||
    Object.keys(body.data.answers).some(id => !questionIds.has(id)) ||
    questions.some(question => body.data.answers[question.id] >= (question.choices?.length || 0))) {
    return res.status(400).json({ error: 'Answer every quiz question before submitting.' });
  }

  let score = 0;
  const weakSet = new Set<string>();
  const breakdown = questions.map(q => {
    const chosenIndex = body.data.answers[q.id];
    const correct = chosenIndex === q.answerIndex;
    if (correct) score += 1;
    else weakSet.add(q.concept);
    return {
      id: q.id,
      question: q.question,
      chosenIndex,
      correctIndex: q.answerIndex,
      correct,
      correctAnswer: q.answerText,
      explanation: q.explanation,
      concept: q.concept,
    };
  });

  const weakConcepts = Array.from(weakSet);
  const attempt = {
    id: randomUUID(),
    userId: ownerId,
    topic: quiz.title,
    studyMode: quiz.studyMode,
    derivedDifficulty: quiz.derivedDifficulty,
    score,
    total: questions.length,
    weakConcepts,
    createdAt: nowIso(),
  };
  const recommendations = weakConcepts.length
    ? weakConcepts.map(c => `Revisit "${c}" in Smart Notes or practice explaining it in Blurting before retaking.`)
    : ['Strong mastery across all tested concepts. Try Blurting from memory to lock in long-term retention.'];
  const gradeResult = {
    score,
    total: questions.length,
    percentage: Math.round((score / Math.max(questions.length, 1)) * 100),
    weakConcepts,
    recommendations,
    breakdown,
  };
  if (admin && auth?.userId) {
    const { error } = await admin.from('quiz_attempts').insert({
      user_id: auth.userId,
      quiz_session_id: body.data.quizId,
      topic: attempt.topic,
      study_mode: attempt.studyMode,
      derived_difficulty: attempt.derivedDifficulty,
      score,
      total: questions.length,
      weak_concepts: weakConcepts,
      grade_result: gradeResult,
    });
    if (error) {
      const { data: savedAttempt } = await admin.from('quiz_attempts')
        .select('grade_result')
        .eq('quiz_session_id', body.data.quizId)
        .eq('user_id', auth.userId)
        .maybeSingle();
      if (savedAttempt?.grade_result) return res.json(savedAttempt.grade_result);
      return res.status(502).json({ error: 'Your answers were graded but could not be saved to your progress record.' });
    }
    const { error: deleteError } = await admin.from('student_quiz_sessions').delete().eq('id', body.data.quizId).eq('user_id', auth.userId);
    if (deleteError) return res.status(502).json({ error: 'Your score was saved, but the quiz session could not be closed. Contact support before retrying.' });
  } else {
    consumeStudentQuizSession(body.data.quizId);
    quizAttemptsStore.push(attempt);
    if (quizAttemptsStore.length > 500) quizAttemptsStore.splice(0, quizAttemptsStore.length - 500);
  }
  res.json(gradeResult);
});

app.get('/api/student/progress', async (req, res) => {
  const auth = await getRequestAuth(req);
  const ownerId = auth?.userId;
  const admin = ownerId ? getSupabaseAdmin() : null;
  if (ownerId && !admin && (isVercel || process.env.NODE_ENV === 'production')) {
    return res.status(503).json({ error: 'Persistent learning records require Supabase server credentials.' });
  }

  let quizzes = quizAttemptsStore
    .filter(attempt => attempt.userId === ownerId)
    .slice(-50)
    .reverse()
    .map(attempt => ({
      topic: attempt.topic,
      score: attempt.score,
      total: attempt.total,
      weakConcepts: attempt.weakConcepts,
      createdAt: attempt.createdAt,
      evidenceType: 'quiz' as const,
    }));
  let blurting = blurtingSessionsStore
    .filter(session => session.userId === ownerId)
    .slice(-50)
    .reverse()
    .map(session => ({
      topic: session.topic,
      coverageScore: session.coverageScore,
      summary: session.summary,
      createdAt: session.createdAt,
      evidenceType: 'blurting' as const,
    }));

  if (admin && ownerId) {
    const [quizResult, blurtingResult] = await Promise.all([
      admin.from('quiz_attempts')
        .select('topic,score,total,weak_concepts,created_at')
        .eq('user_id', ownerId)
        .order('created_at', { ascending: false })
        .limit(50),
      admin.from('blurting_sessions')
        .select('topic,evaluation_json,created_at')
        .eq('user_id', ownerId)
        .order('created_at', { ascending: false })
        .limit(50),
    ]);
    if (quizResult.error || blurtingResult.error) {
      return res.status(502).json({ error: 'Could not load your saved learning evidence.' });
    }
    quizzes = (quizResult.data || []).map(row => ({
      topic: row.topic,
      score: row.score,
      total: row.total,
      weakConcepts: Array.isArray(row.weak_concepts) ? row.weak_concepts as string[] : [],
      createdAt: row.created_at,
      evidenceType: 'quiz' as const,
    }));
    blurting = (blurtingResult.data || []).map(row => {
      const evaluation = row.evaluation_json as { coverageScore?: number; conceptualSummary?: string } | null;
      return {
        topic: row.topic,
        coverageScore: Number(evaluation?.coverageScore || 0),
        summary: String(evaluation?.conceptualSummary || ''),
        createdAt: row.created_at,
        evidenceType: 'blurting' as const,
      };
    });
  }
  res.json({ quizzes, blurting });
});

// Teacher Quiz Creator (explicit difficulty + question count default 10)
app.post('/api/teacher/quiz', generateLimiter, async (req, res) => {
  const body = z.object({
    topic: z.string().trim().min(2).max(180),
    subject: z.string().max(100).optional(),
    grade: z.string().max(40).optional(),
    difficulty: z.enum(['easy', 'moderate', 'difficult', 'mixed']).default('mixed'),
    questionCount: z.number().int().min(1).max(30).default(10),
    questionTypes: z.array(z.enum(['mcq', 'assertion_reason', 'conceptual', 'application', 'short_answer'])).min(1).default(['mcq', 'assertion_reason', 'conceptual', 'application']),
    sourceText: z.string().max(30000).default(''),
  }).safeParse(req.body);
  if (!body.success) return res.status(400).json({ error: 'Check assessment configuration.' });
  try {
    const result = await generateTeacherAssessment(body.data);
    res.json(result);
  } catch (error) {
    void captureServerError(error, { route: '/api/teacher/quiz' });
    res.status(statusForAiError(error)).json({ error: errorMessage(error) });
  }
});

app.post('/api/teacher/quiz/export', async (req, res) => {
  const body = z.object({
    format: z.enum(['pdf', 'docx']),
    assessment: TeacherAssessmentSchema,
  }).safeParse(req.body);
  if (!body.success) return res.status(400).json({ error: 'Invalid assessment payload.' });
  try {
    const buffer = body.data.format === 'pdf' ? await makeAssessmentPdf(body.data.assessment) : await makeAssessmentDocx(body.data.assessment);
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Content-Disposition', `attachment; filename="studystein-assessment.${body.data.format}"`);
    res.type(formatMime[body.data.format]).send(buffer);
  } catch (error) {
    res.status(422).json({ error: errorMessage(error) });
  }
});

// Animation & Diagram Studios
app.post('/api/animation/plan', generateLimiter, async (req, res) => {
  const body = z.object({
    topic: z.string().trim().min(2).max(180),
    subject: z.string().trim().min(2).max(80).default('Physics'),
    grade: z.string().max(40).optional(),
    sourceText: z.string().max(20000).optional(),
  }).safeParse(req.body);
  if (!body.success) return res.status(400).json({ error: 'Enter a topic and subject to generate an animation plan.' });
  try {
    const result = await generateAnimationPlan(body.data);
    res.json(result);
  } catch (error) {
    void captureServerError(error, { route: '/api/animation/plan' });
    res.status(statusForAiError(error)).json({ error: errorMessage(error) });
  }
});

app.post('/api/diagrams/generate', generateLimiter, async (req, res) => {
  const body = z.object({
    topic: z.string().trim().min(2).max(180),
    diagramType: z.string().trim().min(2).max(80).default('Concept diagram'),
    grade: z.string().max(40).optional(),
  }).safeParse(req.body);
  if (!body.success) return res.status(400).json({ error: 'Enter a topic for the diagram.' });
  try {
    const result = await generateDiagramVisual(body.data);
    res.json(result);
  } catch (error) {
    void captureServerError(error, { route: '/api/diagrams/generate' });
    res.status(statusForAiError(error)).json({ error: errorMessage(error) });
  }
});

// Doubt Session & AI Tutor
app.post('/api/tutor', async (req, res) => {
  const auth = await getRequestAuth(req);
  const body = z.object({
    projectId: z.string().uuid().optional(),
    topic: z.string().max(160).optional(),
    grade: z.string().max(40).optional(),
    contextText: z.string().max(30000).optional(),
    question: z.string().trim().min(3).max(1000),
  }).safeParse(req.body);
  if (!body.success) return res.status(400).json({ error: 'Enter a question about the lesson.' });

  let topic = body.data.topic || 'Current lesson';
  let grade = body.data.grade || '';
  let sourceText = body.data.contextText || '';
  let groundedOn: string[] = [];

  if (body.data.projectId) {
    let project: Record<string, unknown> | null | undefined;
    let sources: Array<{ original_name: string; extracted_text: string }> = [];
    if (auth?.userId) {
      project = await supabaseGetProject(body.data.projectId, auth.userId);
      if (!project) return res.status(404).json({ error: 'Project not found.' });
      sources = (await supabaseListMaterials(body.data.projectId, auth.userId)).map(m => ({
        original_name: String(m.original_name),
        extracted_text: String(m.extracted_text),
      }));
    } else {
      project = rowProject(body.data.projectId);
      if (!project || !(await assertProjectOwnership(body.data.projectId, auth?.userId))) {
        return res.status(404).json({ error: 'Project not found.' });
      }
      sources = db.prepare('SELECT original_name,extracted_text FROM materials WHERE project_id=?').all(body.data.projectId) as Array<{ original_name: string; extracted_text: string }>;
    }
    const lesson = project.lesson_json ? (typeof project.lesson_json === 'string'
      ? JSON.parse(project.lesson_json) as { overview?: string; keyConcepts?: Array<{ term: string; explanation: string }> }
      : project.lesson_json as { overview?: string; keyConcepts?: Array<{ term: string; explanation: string }> }) : {};
    topic = String(project.title);
    grade = String(project.grade || '');
    groundedOn = sources.map(x => x.original_name);
    sourceText = [lesson.overview || '', ...(lesson.keyConcepts || []).map(x => `${x.term}: ${x.explanation}`), ...sources.map(x => `[Source: ${x.original_name}] ${x.extracted_text}`), sourceText].filter(Boolean).join('\n\n');
  }

  try {
    const answer = await answerQuestion({ question: body.data.question, topic, grade, sourceText });
    res.json({
      ...answer,
      groundedOn,
      mode: groundedOn.length ? 'lesson and uploaded material' : 'generated lesson; general context may be used',
    });
  } catch (error) {
    void captureServerError(error, { route: '/api/tutor' });
    const message = errorMessage(error);
    res.status(statusForAiError(error)).json({ error: message });
  }
});

// Voice Services (ElevenLabs, Deepgram, Groq Whisper, Browser fallback capabilities)
app.get('/api/voice/capabilities', async (_req, res) => {
  const caps = await getVoiceCapabilities();
  res.json(caps);
});

app.post('/api/voice/speak', async (req, res) => {
  const body = z.object({
    text: z.string().trim().min(1).max(3500),
    voiceId: z.string().max(120).optional(),
    speed: z.number().min(0.7).max(1.25).optional(),
    stability: z.number().min(0).max(1).optional(),
    similarityBoost: z.number().min(0).max(1).optional(),
    style: z.number().min(0).max(1).optional(),
  }).safeParse(req.body);
  if (!body.success) return res.status(400).json({ error: 'Provide narration text to synthesize.' });
  try {
    const result = await synthesizeWithElevenLabs(body.data);
    res.setHeader('Cache-Control', 'no-store');
    res.type(result.contentType).send(result.audio);
  } catch (error) {
    res.status(isProviderConfigurationError(error) ? 503 : 502).json({ error: errorMessage(error) });
  }
});

app.post('/api/voice/transcribe', audioUpload.single('audio'), async (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'Attach an audio recording to transcribe.' });
  try {
    const result = await transcribeAudio(req.file.buffer, req.file.mimetype, req.file.originalname);
    res.json(result);
  } catch (error) {
    res.status(isProviderConfigurationError(error) ? 503 : 502).json({ error: errorMessage(error) });
  }
});

// Discovery: YouTube Data API v3 + OpenAlex
app.get('/api/youtube', async (req, res) => {
  const query = String(req.query.q || '').trim().slice(0, 180);
  if (query.length < 2) return res.status(400).json({ error: 'Enter a topic to search for educational videos.' });
  const cacheKey = `yt:${query.toLowerCase()}`;
  const cached = cache.get(cacheKey);
  if (cached && cached.expires > Date.now()) return res.json(cached.value);
  try {
    const result = await searchYoutubeVideos(query);
    cache.set(cacheKey, { value: result, expires: Date.now() + 5 * 60_000 });
    res.json(result);
  } catch (error) {
    const msg = errorMessage(error);
    res.status(isProviderConfigurationError(error) ? 503 : 502).json({ error: msg });
  }
});

app.get('/api/openalex', async (req, res) => {
  const query = String(req.query.q || '').trim().slice(0, 180);
  if (query.length < 2) return res.status(400).json({ error: 'Enter a topic to search OpenAlex academic works.' });
  const cacheKey = `oa:${query.toLowerCase()}`;
  const cached = cache.get(cacheKey);
  if (cached && cached.expires > Date.now()) return res.json(cached.value);
  try {
    const result = await searchOpenAlex(query);
    cache.set(cacheKey, { value: result, expires: Date.now() + 10 * 60_000 });
    res.json(result);
  } catch (error) {
    res.status(502).json({ error: errorMessage(error) });
  }
});

// Transactional email sharing (Resend)
app.post('/api/share/email', async (req, res) => {
  const body = z.object({
    to: z.string().email(),
    subject: z.string().trim().min(2).max(160),
    contentText: z.string().trim().min(10).max(20000),
  }).safeParse(req.body);
  if (!body.success) return res.status(400).json({ error: 'Provide a valid recipient email, subject, and content.' });
  const esc = (s: string) => s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
  const html = `<div style="font-family:Arial,sans-serif;max-width:680px;margin:auto;padding:24px;color:#1e293b"><h2 style="color:#172554;margin-top:0">${esc(body.data.subject)}</h2><pre style="white-space:pre-wrap;font-family:inherit;line-height:1.6">${esc(body.data.contentText)}</pre><hr style="border:none;border-top:1px solid #e2e8f0;margin:20px 0"/><p style="font-size:12px;color:#64748b">Shared via StudyStein — Make Knowledge Come Alive.</p></div>`;
  try {
    const sent = await sendEmailWithResend({ to: body.data.to, subject: body.data.subject, html });
    res.json({ ok: true, id: sent.id });
  } catch (error) {
    res.status(isProviderConfigurationError(error) ? 503 : 502).json({ error: errorMessage(error) });
  }
});

// Never let unknown /api/* routes fall through to SPA index.html (which causes unreadable JSON errors).
app.use('/api', (req, res) => {
  res.status(404).json({ error: `API endpoint not found: ${req.method} ${req.originalUrl.split('?')[0]}`, code: 'NOT_FOUND' });
});

// Serve built client when running standalone Node server (non-Vercel)
if (!isVercel) {
  const thisFile = fileURLToPath(import.meta.url);
  const thisDir = path.dirname(thisFile);
  const builtClientDir = path.resolve(process.cwd(), 'dist/client');
  const clientDist = fs.existsSync(path.join(builtClientDir, 'index.html')) ? builtClientDir : path.resolve(thisDir, '../client');
  if (fs.existsSync(clientDist)) {
    app.use(express.static(clientDist, { index: 'index.html', setHeaders: (res, file) => { if (file.endsWith('index.html')) res.setHeader('Cache-Control', 'no-cache'); } }));
    app.get('*', (req, res, next) => { if (req.path.startsWith('/api/')) return next(); res.sendFile(path.join(clientDist, 'index.html')); });
  }
}

app.use((error: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  void captureServerError(error, { route: 'express-error-middleware' });
  const errObj = error as { statusCode?: unknown; status?: unknown; code?: unknown; type?: unknown } | null;
  const rawMessage = errorMessage(error);
  const lower = rawMessage.toLowerCase();
  let status = 500;
  if (typeof errObj?.statusCode === 'number' && errObj.statusCode >= 400 && errObj.statusCode <= 599) {
    status = errObj.statusCode;
  } else if (typeof errObj?.status === 'number' && errObj.status >= 400 && errObj.status <= 599) {
    status = errObj.status;
  } else if (lower.includes('file too large')) {
    status = 413;
  } else if (errObj?.type === 'entity.parse.failed' || error instanceof SyntaxError) {
    status = 400;
  } else if (lower.includes('unsupported file type')) {
    status = 400;
  }
  const code =
    typeof errObj?.code === 'string' && errObj.code.trim()
      ? errObj.code
      : status === 400 && error instanceof SyntaxError
        ? 'INVALID_JSON'
        : defaultErrorCodeForStatus(status);
  const safeMessage =
    status === 400 && (errObj?.type === 'entity.parse.failed' || error instanceof SyntaxError)
      ? 'Invalid JSON in request body.'
      : status >= 500 && !code.startsWith('PROFILE_') && !code.startsWith('MISSING_') && !code.startsWith('INVALID_SERVICE') && !code.startsWith('MISCONFIGURED_')
        ? scrubResponseMessage(codeForAiError(error) === 'PROVIDER_TIMEOUT' ? rawMessage : 'An unexpected server error occurred. Please try again.')
        : scrubResponseMessage(rawMessage);
  if (res.headersSent) return;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.status(status).json({
    success: false,
    data: null,
    error: { message: safeMessage, code },
  });
});
