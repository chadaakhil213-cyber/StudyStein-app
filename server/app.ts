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
  persistLocalState,
  quizAttemptsStore,
  setExportStoragePath,
  setMaterialOwner,
  uploadDir,
} from './db.js';
import {
  answerQuestion,
  evaluateBlurting,
  generateAnimationPlan,
  generateDiagramVisual,
  generateLesson,
  generateProblemVisualization,
  generateScene3DSpec,
  generateSimulationSpec,
  generateSmartNotes,
  generateStudentQuiz,
  generateTeacherAssessment,
  providerStatus,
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
  createSupabaseDownloadUrl,
  deleteSupabaseUpload,
  getSupabaseAdmin,
  getSupabaseAnon,
  resolveAuthContext,
  supabaseStatus,
  uploadToSupabaseStorage,
} from './supabase.js';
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
app.use(
  cors({
    origin: appOrigin ? [appOrigin, 'http://localhost:3000', 'http://127.0.0.1:3000'] : true,
    methods: ['GET', 'POST', 'PUT', 'DELETE'],
    credentials: false,
    maxAge: 600,
  }),
);
app.use(express.json({ limit: '1mb' }));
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
  fileFilter: (_req, file, cb) => {
    const mimeType = file.mimetype.split(';', 1)[0].toLowerCase();
    if (!['audio/webm', 'audio/ogg', 'audio/wav', 'audio/x-wav', 'audio/mpeg', 'audio/mp4', 'audio/aac'].includes(mimeType)) {
      return cb(new Error('Unsupported audio type.'));
    }
    cb(null, true);
  },
});

function audioSignatureMatches(bytes: Buffer, mimeType: string): boolean {
  const mime = mimeType.split(';', 1)[0].toLowerCase();
  if (mime === 'audio/webm') return bytes.subarray(0, 4).equals(Buffer.from([0x1a, 0x45, 0xdf, 0xa3]));
  if (mime === 'audio/ogg') return bytes.subarray(0, 4).toString() === 'OggS';
  if (mime === 'audio/wav' || mime === 'audio/x-wav') {
    return bytes.subarray(0, 4).toString() === 'RIFF' && bytes.subarray(8, 12).toString() === 'WAVE';
  }
  if (mime === 'audio/mpeg') {
    return bytes.subarray(0, 3).toString() === 'ID3' || (bytes[0] === 0xff && (bytes[1] & 0xe0) === 0xe0);
  }
  if (mime === 'audio/mp4') return bytes.subarray(4, 8).toString() === 'ftyp';
  if (mime === 'audio/aac') return bytes[0] === 0xff && (bytes[1] & 0xf6) === 0xf0;
  return false;
}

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
  return (
    message.includes('not configured') ||
    message.includes('no ai provider is configured') ||
    message.includes('no provider is configured') ||
    message.includes('requires')
  );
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

function assertProjectOwnership(projectId: string, ownerId?: string): boolean {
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
      const sb = supabaseStatus();
      if (sb.storageEnabled) {
        try {
          const bytes = await fs.promises.readFile(file.path);
          const storagePath = await uploadToSupabaseStorage(
            'studystein-exports',
            `${ownerId || 'local'}/${file.id}-${file.fileName}`,
            bytes,
            formatMime[format] || 'application/octet-stream',
          );
          if (storagePath) setExportStoragePath(file.id, ownerId, storagePath);
        } catch {
          // Local/tmp download remains available if remote bucket isn't provisioned yet.
        }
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

// Authentication (Supabase Auth when configured; honest local-mode status otherwise)
app.get('/api/auth/status', async (req, res) => {
  const sb = supabaseStatus();
  const user = await resolveAuthContext(req);
  res.json({
    authEnabled: sb.authEnabled,
    authenticated: Boolean(user),
    user,
  });
});

app.post('/api/auth/signup', authLimiter, async (req, res) => {
  const body = z.object({
    email: z.string().email(),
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

  const anon = getSupabaseAnon();
  if (!anon) return res.status(503).json({ error: 'Supabase Auth is not configured on this server.' });
  const admin = getSupabaseAdmin();
  if (!admin) return res.status(503).json({ error: 'Supabase server credentials are required to create an account profile.' });

  const { data, error } = await anon.auth.signUp({
    email: body.data.email,
    password: body.data.password,
  });
  if (error) return res.status(400).json({ error: error.message });

  if (admin && data.user) {
    const { error: profileError } = await admin.from('profiles').upsert({
      id: data.user.id,
      email: body.data.email,
      display_name: body.data.displayName || '',
      role: body.data.role,
    }, { onConflict: 'id', ignoreDuplicates: true });
    if (profileError) return res.status(502).json({ error: 'Account created, but its profile could not be saved. Contact the StudyStein owner.' });
  }

  let savedRole: 'student' | 'teacher' | 'admin' = 'student';
  if (data.user) {
    const { data: profile, error: profileReadError } = await admin
      .from('profiles')
      .select('role')
      .eq('id', data.user.id)
      .maybeSingle();
    if (profileReadError || !profile || !['student', 'teacher', 'admin'].includes(profile.role)) {
      return res.status(502).json({ error: 'Account created, but its role could not be verified. Contact the StudyStein owner.' });
    }
    savedRole = profile.role;
  }
  res.status(201).json({
    user: data.user ? { userId: data.user.id, email: data.user.email, role: savedRole } : null,
    accessToken: data.session?.access_token || null,
    needsEmailVerification: !data.session,
  });
});

app.post('/api/auth/signin', authLimiter, async (req, res) => {
  const body = z.object({
    email: z.string().email(),
    password: z.string().min(1).max(128),
  }).safeParse(req.body);
  if (!body.success) return res.status(400).json({ error: 'Provide email and password.' });

  const anon = getSupabaseAnon();
  if (!anon) return res.status(503).json({ error: 'Supabase Auth is not configured on this server.' });

  const { data, error } = await anon.auth.signInWithPassword({
    email: body.data.email,
    password: body.data.password,
  });
  if (error || !data.session || !data.user) {
    return res.status(401).json({ error: error?.message || 'Invalid credentials.' });
  }

  let role: 'student' | 'teacher' | 'admin' = 'student';
  const admin = getSupabaseAdmin();
  if (admin) {
    const { data: profile } = await admin.from('profiles').select('role').eq('id', data.user.id).maybeSingle();
    if (profile?.role === 'teacher' || profile?.role === 'admin') role = profile.role;
  }

  res.json({
    accessToken: data.session.access_token,
    user: { userId: data.user.id, email: data.user.email || '', role },
  });
});

app.use('/api/materials', requireAnyUser);
app.use('/api/student', requireAnyUser);
app.use('/api/animation', requireAnyUser);
app.use('/api/diagrams', requireAnyUser);
app.use('/api/tutor', requireAnyUser);
app.use('/api/voice', requireAnyUser);
app.use('/api/youtube', requireAnyUser);
app.use('/api/openalex', requireAnyUser);
app.use('/api/projects', requireAnyUser);
app.use('/api/exports', requireAnyUser);
app.use('/api/generate', requireTeacher);
app.use('/api/teacher', requireTeacher);
app.use('/api/share', requireTeacher);

// Material upload & heading extraction
app.post('/api/materials/upload', requireAnyUser, upload.array('files', 10), async (req, res) => {
  const auth = await resolveAuthContext(req);
  const files = (req.files || []) as Express.Multer.File[];
  if (!files.length) return res.status(400).json({ error: 'Choose at least one supported file.' });

  let projectId = typeof req.body.projectId === 'string' && z.string().uuid().safeParse(req.body.projectId).success ? req.body.projectId : undefined;
  if (projectId && !assertProjectOwnership(projectId, auth?.userId)) {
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

    if (supabaseStatus().storageEnabled) {
      for (const row of extractedRows) {
        try {
          const bytes = fs.readFileSync(row.file.path);
          const storagePath = await uploadToSupabaseStorage('studystein-uploads', `${auth?.userId || 'local'}/${row.id}-${path.basename(row.file.filename)}`, bytes, row.file.mimetype);
          if (storagePath && auth?.userId) setMaterialOwner(row.id, auth.userId, storagePath);
        } catch {
          // Local/tmp fallback remains functional.
        }
      }
    }
  } catch (error) {
    for (const file of files) fs.rmSync(file.path, { force: true });
    if (createdDraft) db.prepare('DELETE FROM projects WHERE id=?').run(createdDraft);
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

app.post('/api/problem/ocr', requireAnyUser, generateLimiter, upload.single('image'), async (req, res) => {
  const file = req.file;
  if (!file) return res.status(400).json({ error: 'Choose a PNG or JPEG image containing the problem.' });
  try {
    const ext = path.extname(file.originalname).toLowerCase();
    const bytes = fs.readFileSync(file.path);
    const isPng = ext === '.png' && file.mimetype === 'image/png' && bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
    const isJpeg = ['.jpg', '.jpeg'].includes(ext) && file.mimetype === 'image/jpeg' && bytes[0] === 0xff && bytes[1] === 0xd8;
    if (!isPng && !isJpeg) {
      return res.status(400).json({ error: 'The image content does not match a supported PNG or JPEG file.' });
    }
    const extracted = await extractMaterial(bytes, file.mimetype, file.originalname);
    res.json({ text: extracted.text.slice(0, 5000), method: extracted.method });
  } catch (error) {
    res.status(422).json({ error: errorMessage(error) });
  } finally {
    fs.rmSync(file.path, { force: true });
  }
});

app.delete('/api/materials/:id', requireAnyUser, async (req, res) => {
  const auth = await resolveAuthContext(req);
  const materialId = Array.isArray(req.params.id) ? req.params.id[0] || '' : req.params.id;
  const materialRow = getMaterialRow(materialId);
  const material = db.prepare('SELECT id,stored_name FROM materials WHERE id=?').get(materialId) as { id: string; stored_name: string } | undefined;
  if (!material || !materialRow) return res.status(404).json({ error: 'Material not found.' });
  if (materialRow.owner_id !== auth?.userId) {
    return res.status(403).json({ error: 'You do not have permission to delete this material.' });
  }
  const storedPath = path.resolve(uploadDir, path.basename(material.stored_name));
  if (!storedPath.startsWith(path.resolve(uploadDir) + path.sep)) return res.status(403).json({ error: 'Material path is not permitted.' });
  if (materialRow.storage_path) {
    try {
      await deleteSupabaseUpload(materialRow.storage_path);
    } catch (error) {
      void captureServerError(error, { route: '/api/materials/:id' });
      return res.status(502).json({ error: 'The uploaded file could not be deleted from secure storage. Try again later.' });
    }
  }
  db.prepare('DELETE FROM materials WHERE id=?').run(material.id);
  fs.rmSync(storedPath, { force: true });
  res.json({ ok: true });
});

// Teacher/Shared lesson generation + exports
app.post('/api/generate', requireTeacher, generateLimiter, async (req, res) => {
  const auth = await resolveAuthContext(req);
  const parsed = createSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Check the lesson details and choose at least one output.', details: parsed.error.flatten() });
  const input = parsed.data;
  if (!input.topic?.trim() && !input.materialIds.length && !input.pastedText?.trim()) {
    return res.status(400).json({ error: 'Enter a topic, upload material, or paste source text.' });
  }
  if (input.projectId && !assertProjectOwnership(input.projectId, auth?.userId)) {
    return res.status(404).json({ error: 'Project not found.' });
  }

  const materialRows = input.materialIds.length
    ? (db.prepare(`SELECT id,project_id,owner_id,extracted_text,page_count FROM materials WHERE id IN (${input.materialIds.map(() => '?').join(',')})`).all(...input.materialIds) as Array<{ id: string; project_id: string; owner_id?: string; extracted_text: string; page_count: number }>)
    : [];
  if (materialRows.length !== input.materialIds.length) return res.status(400).json({ error: 'One or more selected materials are unavailable.' });
  if (materialRows.some(item => item.owner_id !== auth?.userId)) return res.status(404).json({ error: 'One or more selected materials are unavailable.' });
  if (input.projectId && materialRows.some(item => item.project_id !== input.projectId)) return res.status(403).json({ error: 'A material belongs to a different project.' });

  const sourceText = [
    input.pastedText ? `[Teacher-provided text]\n${input.pastedText}` : '',
    ...materialRows.map((item, index) => `[Source ${index + 1}]\n${item.extracted_text}`),
  ].filter(Boolean).join('\n\n').slice(0, 42000);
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
    const files = await createExports(id, generated.lesson, input.outputs, auth?.userId);
    const materialSummary = input.materialIds.length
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
    res.status(isProviderConfigurationError(error) ? 503 : 502).json({ error: message });
  }
});

app.get('/api/projects', requireAnyUser, async (req, res) => {
  const auth = await resolveAuthContext(req);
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

app.get('/api/projects/:id', requireAnyUser, async (req, res) => {
  const auth = await resolveAuthContext(req);
  const projectId = Array.isArray(req.params.id) ? req.params.id[0] || '' : req.params.id;
  const project = rowProject(projectId);
  if (!project || !assertProjectOwnership(projectId, auth?.userId)) {
    return res.status(404).json({ error: 'Project not found.' });
  }
  const materialList = (db.prepare('SELECT id,original_name,mime_type,byte_size,extracted_text,extraction_method,page_count,created_at FROM materials WHERE project_id=? ORDER BY created_at').all(projectId) as Array<Record<string, unknown>>).map(m => ({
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
    exports: rowsExports(projectId),
  });
});

app.put('/api/projects/:id/lesson', requireTeacher, async (req, res) => {
  const auth = await resolveAuthContext(req);
  const projectId = Array.isArray(req.params.id) ? req.params.id[0] || '' : req.params.id;
  const project = rowProject(projectId);
  if (!project || !assertProjectOwnership(projectId, auth?.userId)) {
    return res.status(404).json({ error: 'Project not found.' });
  }
  const parsed = LessonSchema.safeParse(req.body.lesson);
  if (!parsed.success) return res.status(400).json({ error: 'Lesson structure is invalid.', details: parsed.error.flatten() });
  db.prepare('UPDATE projects SET title=?,lesson_json=?,updated_at=? WHERE id=?').run(parsed.data.title, JSON.stringify(parsed.data), nowIso(), projectId);
  res.json({ ok: true, lesson: parsed.data });
});

app.post('/api/projects/:id/exports', requireTeacher, async (req, res) => {
  const auth = await resolveAuthContext(req);
  const projectId = Array.isArray(req.params.id) ? req.params.id[0] || '' : req.params.id;
  const project = rowProject(projectId);
  if (!project || !assertProjectOwnership(projectId, auth?.userId)) {
    return res.status(404).json({ error: 'Project not found.' });
  }
  if (!project.lesson_json) return res.status(409).json({ error: 'Generate lesson content before exporting.' });
  const formats = z.array(z.enum(outputFormats)).min(1).max(6).safeParse(req.body.formats);
  if (!formats.success) return res.status(400).json({ error: 'Select one or more supported export formats.' });
  try {
    const files = await createExports(projectId, LessonSchema.parse(JSON.parse(String(project.lesson_json))), formats.data, auth?.userId);
    res.json({ exports: files });
  } catch (error) {
    res.status(422).json({ error: errorMessage(error) });
  }
});

app.get('/api/exports', requireAnyUser, async (req, res) => {
  const auth = await resolveAuthContext(req);
  res.json({ exports: rowsExports(undefined, auth?.userId) });
});

app.get('/api/exports/:id/download', requireAnyUser, async (req, res) => {
  const auth = await resolveAuthContext(req);
  const exportId = Array.isArray(req.params.id) ? req.params.id[0] || '' : req.params.id;
  const exportRow = getExportRow(exportId);
  const item = db.prepare('SELECT file_name,file_path,status,format FROM exports WHERE id=?').get(exportId) as { file_name: string; file_path: string; status: string; format: string } | undefined;
  if (!item || item.status !== 'complete') return res.status(404).json({ error: 'Completed export not found.' });
  if (!exportRow || exportRow.owner_id !== auth?.userId) {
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
      const signedUrl = await createSupabaseDownloadUrl(bucket, rest.join('/'));
      if (signedUrl) return res.redirect(signedUrl);
    }
    return res.status(404).json({ error: 'Export file is no longer available.' });
  }
});

// Student Smart Notes + Series Notes + Mind Map
app.post('/api/student/notes', requireAnyUser, generateLimiter, async (req, res) => {
  const auth = await resolveAuthContext(req);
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

  for (const id of input.materialIds) {
    const material = getMaterialRow(id);
    if (!material || material.owner_id !== auth?.userId) {
      return res.status(404).json({ error: 'One or more selected materials are unavailable.' });
    }
  }

  const materialRows = input.materialIds.length
    ? (db.prepare(`SELECT id,extracted_text FROM materials WHERE id IN (${input.materialIds.map(() => '?').join(',')})`).all(...input.materialIds) as Array<{ id: string; extracted_text: string }>)
    : [];
  const sourceText = [input.pastedText || '', ...materialRows.map((material, index) => `[Source ${index + 1}]\n${material.extracted_text}`)].filter(Boolean).join('\n\n');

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
    res.status(isProviderConfigurationError(error) ? 503 : 502).json({ error: msg });
  }
});

app.post('/api/student/notes/export', requireAnyUser, async (req, res) => {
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
app.post('/api/student/problem-visualization', requireAnyUser, generateLimiter, async (req, res) => {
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
    res.status(isProviderConfigurationError(error) ? 503 : 502).json({ error: errorMessage(error) });
  }
});

// Student Blurting (Active Recall Evaluation)
app.post('/api/student/blurting', requireAnyUser, generateLimiter, async (req, res) => {
  const auth = await resolveAuthContext(req);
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
    }
    blurtingSessionsStore.push({
      id: randomUUID(),
      userId: auth?.userId,
      topic: body.data.topic,
      coverageScore: result.evaluation.coverageScore,
      summary: result.evaluation.conceptualSummary,
      createdAt: nowIso(),
    });
    persistLocalState();
    res.json(result);
  } catch (error) {
    void captureServerError(error, { route: '/api/student/blurting' });
    res.status(isProviderConfigurationError(error) ? 503 : 502).json({ error: errorMessage(error) });
  }
});

// Student Quiz — CRITICAL RULE: No user-selectable difficulty allowed!
app.post('/api/student/quiz', requireAnyUser, generateLimiter, async (req, res) => {
  const auth = await resolveAuthContext(req);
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
    res.status(isProviderConfigurationError(error) ? 503 : 502).json({ error: errorMessage(error) });
  }
});

app.post('/api/student/quiz/grade', requireAnyUser, async (req, res) => {
  const auth = await resolveAuthContext(req);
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
  }
  quizAttemptsStore.push(attempt);
  persistLocalState();
  res.json(gradeResult);
});

app.get('/api/student/progress', requireAnyUser, async (req, res) => {
  const auth = await resolveAuthContext(req);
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
app.post('/api/teacher/quiz', requireTeacher, generateLimiter, async (req, res) => {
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
    res.status(isProviderConfigurationError(error) ? 503 : 502).json({ error: errorMessage(error) });
  }
});

app.post('/api/teacher/quiz/export', requireTeacher, async (req, res) => {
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
app.post('/api/visualizations/3d/spec', requireAnyUser, generateLimiter, async (req, res) => {
  const body = z.object({
    topic: z.string().trim().min(2).max(180),
    subject: z.string().trim().min(2).max(80),
    grade: z.string().trim().min(1).max(40),
    sourceText: z.string().max(18000).default(''),
  }).safeParse(req.body);
  if (!body.success) return res.status(400).json({ error: 'Provide a topic, subject, grade, and optional study context.' });
  try {
    const result = await generateScene3DSpec(body.data);
    res.json(result);
  } catch (error) {
    void captureServerError(error, { route: '/api/visualizations/3d/spec' });
    res.status(isProviderConfigurationError(error) ? 503 : 502).json({ error: errorMessage(error) });
  }
});

app.post('/api/simulations/spec', requireAnyUser, generateLimiter, async (req, res) => {
  const body = z.object({
    topic: z.string().trim().min(2).max(180),
    subject: z.string().trim().min(2).max(80),
    grade: z.string().trim().min(1).max(40),
    sourceText: z.string().max(16000).default(''),
  }).safeParse(req.body);
  if (!body.success) return res.status(400).json({ error: 'Provide a topic, subject, grade, and optional study context.' });
  try {
    const result = await generateSimulationSpec(body.data);
    res.json(result);
  } catch (error) {
    void captureServerError(error, { route: '/api/simulations/spec' });
    res.status(isProviderConfigurationError(error) ? 503 : 502).json({ error: errorMessage(error) });
  }
});

app.post('/api/animation/plan', requireAnyUser, generateLimiter, async (req, res) => {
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
    res.status(isProviderConfigurationError(error) ? 503 : 502).json({ error: errorMessage(error) });
  }
});

app.post('/api/diagrams/generate', requireAnyUser, generateLimiter, async (req, res) => {
  const body = z.object({
    topic: z.string().trim().min(2).max(180),
    diagramType: z.string().trim().min(2).max(80).default('Process Cycle'),
    grade: z.string().max(40).optional(),
  }).safeParse(req.body);
  if (!body.success) return res.status(400).json({ error: 'Enter a topic for the diagram.' });
  try {
    const result = await generateDiagramVisual(body.data);
    res.json(result);
  } catch (error) {
    void captureServerError(error, { route: '/api/diagrams/generate' });
    res.status(isProviderConfigurationError(error) ? 503 : 502).json({ error: errorMessage(error) });
  }
});

// Doubt Session & AI Tutor
app.post('/api/tutor', requireAnyUser, generateLimiter, async (req, res) => {
  const auth = await resolveAuthContext(req);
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
    const project = rowProject(body.data.projectId);
    if (!project || !assertProjectOwnership(body.data.projectId, auth?.userId)) {
      return res.status(404).json({ error: 'Project not found.' });
    }
    const sources = db.prepare('SELECT original_name,extracted_text FROM materials WHERE project_id=?').all(body.data.projectId) as Array<{ original_name: string; extracted_text: string }>;
    const lesson = project.lesson_json ? (JSON.parse(String(project.lesson_json)) as { overview?: string; keyConcepts?: Array<{ term: string; explanation: string }> }) : {};
    topic = String(project.title);
    grade = String(project.grade || '');
    groundedOn = sources.map(x => x.original_name);
    sourceText = [
      lesson.overview || '',
      ...(lesson.keyConcepts || []).map(x => `${x.term}: ${x.explanation}`),
      ...sources.map((source, index) => `[Source ${index + 1}] ${source.extracted_text}`),
      sourceText,
    ].filter(Boolean).join('\n\n');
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
    res.status(isProviderConfigurationError(error) ? 503 : 502).json({ error: message });
  }
});

// Voice Services (ElevenLabs, Deepgram, Groq Whisper, Browser fallback capabilities)
app.get('/api/voice/capabilities', requireAnyUser, async (_req, res) => {
  const caps = await getVoiceCapabilities();
  res.json(caps);
});

app.post('/api/voice/speak', requireAnyUser, generateLimiter, async (req, res) => {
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

app.post('/api/voice/transcribe', requireAnyUser, generateLimiter, audioUpload.single('audio'), async (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'Attach an audio recording to transcribe.' });
  if (!audioSignatureMatches(req.file.buffer, req.file.mimetype)) {
    return res.status(400).json({ error: 'The uploaded audio content does not match its media type.' });
  }
  try {
    const result = await transcribeAudio(req.file.buffer, req.file.mimetype);
    res.json(result);
  } catch (error) {
    res.status(isProviderConfigurationError(error) ? 503 : 502).json({ error: errorMessage(error) });
  }
});

// Discovery: YouTube Data API v3 + OpenAlex
app.get('/api/youtube', requireAnyUser, async (req, res) => {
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

app.get('/api/openalex', requireAnyUser, async (req, res) => {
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
app.post('/api/share/email', requireTeacher, async (req, res) => {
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
  const message = errorMessage(error);
  const status = message.toLowerCase().includes('file too large') ? 413 : 400;
  res.status(status).json({ error: message.slice(0, 500) });
});
