import 'dotenv/config';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';

export const isVercel = Boolean(process.env.VERCEL);
export const rootDir = process.cwd();
const baseStorageRoot = isVercel ? path.join(os.tmpdir(), 'studystein') : rootDir;

export const resolveLocal = (value: string | undefined, fallback: string) =>
  isVercel ? path.resolve(baseStorageRoot, fallback) : path.resolve(rootDir, value || fallback);

export const databasePath = resolveLocal(process.env.DATABASE_PATH, './data/studystein.sqlite');
export const uploadDir = resolveLocal(process.env.UPLOAD_DIR, './storage/uploads');
export const exportDir = resolveLocal(process.env.EXPORT_DIR, './storage/exports');
export const tmpDir = path.resolve(baseStorageRoot, './storage/tmp');

for (const dir of [path.dirname(databasePath), uploadDir, exportDir, tmpDir]) {
  fs.mkdirSync(dir, { recursive: true });
}

// In-memory store preserving SQLite table semantics locally; Supabase handles durable persistence in production when configured.
export interface ProjectRow {
  id: string;
  owner_id?: string;
  workspace_type?: 'student' | 'teacher';
  title: string;
  subject: string;
  grade: string;
  curriculum: string;
  prompt: string;
  lesson_json: string | null;
  smart_notes_json?: string | null;
  status: string;
  created_at: string;
  updated_at: string;
}

export interface MaterialRow {
  id: string;
  owner_id?: string;
  project_id: string;
  original_name: string;
  stored_name: string;
  storage_path?: string;
  mime_type: string;
  byte_size: number;
  extracted_text: string;
  extraction_method: string;
  page_count: number;
  created_at: string;
}

export interface ExportRow {
  id: string;
  owner_id?: string;
  project_id: string;
  format: string;
  file_name: string;
  file_path: string;
  storage_path?: string;
  status: string;
  byte_size: number;
  error: string;
  created_at: string;
  completed_at: string | null;
}

export interface QuizAttemptRow {
  id: string;
  userId?: string;
  topic: string;
  studyMode: 'first_time' | 'revision';
  derivedDifficulty: string;
  score: number;
  total: number;
  weakConcepts: string[];
  createdAt: string;
}

export interface StudentQuizSessionRow {
  id: string;
  userId?: string;
  topic: string;
  studyMode: 'first_time' | 'revision';
  derivedDifficulty: string;
  quizJson: string;
  createdAt: string;
}

export interface BlurtingSessionRow {
  id: string;
  userId?: string;
  topic: string;
  coverageScore: number;
  summary: string;
  createdAt: string;
}

const projectsStore = new Map<string, ProjectRow>();
const materialsStore = new Map<string, MaterialRow>();
const exportsStore = new Map<string, ExportRow>();
export const quizAttemptsStore: QuizAttemptRow[] = [];
const studentQuizSessionsStore = new Map<string, StudentQuizSessionRow>();
export const blurtingSessionsStore: BlurtingSessionRow[] = [];

const localStatePath = path.join(path.dirname(databasePath), 'studystein-local-state.json');

interface LocalState {
  projects: ProjectRow[];
  materials: MaterialRow[];
  exports: ExportRow[];
  quizAttempts: QuizAttemptRow[];
  quizSessions: StudentQuizSessionRow[];
  blurtingSessions: BlurtingSessionRow[];
}

export function persistLocalState() {
  if (isVercel) return;
  const state: LocalState = {
    projects: Array.from(projectsStore.values()),
    materials: Array.from(materialsStore.values()),
    exports: Array.from(exportsStore.values()),
    quizAttempts: [...quizAttemptsStore],
    quizSessions: Array.from(studentQuizSessionsStore.values()),
    blurtingSessions: [...blurtingSessionsStore],
  };
  try {
    fs.mkdirSync(path.dirname(localStatePath), { recursive: true });
    fs.writeFileSync(localStatePath, JSON.stringify(state), 'utf8');
  } catch {
    // The local filesystem may be read-only in constrained deployments.
  }
}

function restoreLocalState() {
  if (isVercel) return;
  try {
    if (!fs.existsSync(localStatePath)) return;
    const state = JSON.parse(fs.readFileSync(localStatePath, 'utf8')) as Partial<LocalState>;
    for (const project of state.projects || []) projectsStore.set(project.id, project);
    for (const material of state.materials || []) materialsStore.set(material.id, material);
    for (const item of state.exports || []) exportsStore.set(item.id, item);
    quizAttemptsStore.splice(0, quizAttemptsStore.length, ...(state.quizAttempts || []));
    for (const session of state.quizSessions || []) studentQuizSessionsStore.set(session.id, session);
    blurtingSessionsStore.splice(0, blurtingSessionsStore.length, ...(state.blurtingSessions || []));
  } catch {
    // A damaged local state file must not prevent the application from starting.
  }
}

restoreLocalState();

export function createStudentQuizSession(row: StudentQuizSessionRow) {
  studentQuizSessionsStore.set(row.id, row);
  persistLocalState();
}

export function getStudentQuizSession(id: string, userId?: string) {
  const row = studentQuizSessionsStore.get(id);
  return row && row.userId === userId ? row : undefined;
}

export function consumeStudentQuizSession(id: string) {
  studentQuizSessionsStore.delete(id);
  persistLocalState();
}

function pickFields<T extends object>(row: T, selectClause: string): Record<string, unknown> {
  const fields = selectClause.split(',').map(s => s.trim());
  const out: Record<string, unknown> = {};
  for (const field of fields) {
    out[field] = (row as Record<string, unknown>)[field];
  }
  return out;
}

export const db = {
  pragma: (_cmd: string) => undefined,
  exec: (_sql: string) => undefined,
  close: () => undefined,
  transaction: <T extends (...args: never[]) => unknown>(fn: T) => fn,
  prepare: (sql: string) => {
    const normalized = sql.replace(/\s+/g, ' ').trim();
    return {
      get: (...params: unknown[]): unknown => {
        if (normalized.startsWith('SELECT') && normalized.includes('FROM projects WHERE id=?')) {
          const row = projectsStore.get(String(params[0]));
          if (!row) return undefined;
          const selectPart = normalized.slice('SELECT '.length, normalized.indexOf(' FROM '));
          return pickFields(row, selectPart);
        }
        if (normalized.startsWith('SELECT') && normalized.includes('FROM materials WHERE id=?')) {
          const row = materialsStore.get(String(params[0]));
          if (!row) return undefined;
          const selectPart = normalized.slice('SELECT '.length, normalized.indexOf(' FROM '));
          return pickFields(row, selectPart);
        }
        if (normalized.startsWith('SELECT') && normalized.includes('FROM exports WHERE id=?')) {
          const row = exportsStore.get(String(params[0]));
          if (!row) return undefined;
          const selectPart = normalized.slice('SELECT '.length, normalized.indexOf(' FROM '));
          return pickFields(row, selectPart);
        }
        return undefined;
      },
      all: (...params: unknown[]): unknown[] => {
        if (normalized.startsWith('SELECT') && normalized.includes('FROM projects')) {
          const selectPart = normalized.slice('SELECT '.length, normalized.indexOf(' FROM '));
          return Array.from(projectsStore.values())
            .sort((a, b) => b.updated_at.localeCompare(a.updated_at))
            .slice(0, 100)
            .map(row => pickFields(row, selectPart));
        }
        if (normalized.startsWith('SELECT') && normalized.includes('FROM materials')) {
          const selectPart = normalized.slice('SELECT '.length, normalized.indexOf(' FROM '));
          if (normalized.includes('WHERE project_id=?')) {
            const projectId = String(params[0]);
            return Array.from(materialsStore.values())
              .filter(r => r.project_id === projectId)
              .sort((a, b) => a.created_at.localeCompare(b.created_at))
              .map(row => pickFields(row, selectPart));
          }
          if (normalized.includes('WHERE id IN')) {
            const ids = new Set(params.map(String));
            return Array.from(materialsStore.values())
              .filter(r => ids.has(r.id))
              .map(row => pickFields(row, selectPart));
          }
        }
        if (normalized.startsWith('SELECT') && normalized.includes('FROM exports')) {
          const selectPart = normalized.slice('SELECT '.length, normalized.indexOf(' FROM '));
          let list = Array.from(exportsStore.values());
          if (normalized.includes('WHERE project_id=?')) {
            const projectId = String(params[0]);
            list = list.filter(r => r.project_id === projectId);
          }
          list.sort((a, b) => b.created_at.localeCompare(a.created_at));
          if (normalized.includes('LIMIT 100')) list = list.slice(0, 100);
          return list.map(row => pickFields(row, selectPart));
        }
        return [];
      },
      run: (...params: unknown[]): { changes: number } => {
        if (normalized.startsWith('INSERT INTO projects (id,title,created_at,updated_at)')) {
          const [id, title, created_at, updated_at] = params as [string, string, string, string];
          projectsStore.set(id, {
            id,
            title,
            subject: '',
            grade: '',
            curriculum: '',
            prompt: '',
            lesson_json: null,
            smart_notes_json: null,
            status: 'draft',
            created_at,
            updated_at,
          });
          persistLocalState();
          return { changes: 1 };
        }
        if (normalized.startsWith('UPDATE projects SET title=?,subject=?,grade=?,curriculum=?,prompt=?,lesson_json=?,status=?,updated_at=? WHERE id=?')) {
          const [title, subject, grade, curriculum, prompt, lesson_json, status, updated_at, id] = params as [string, string, string, string, string, string | null, string, string, string];
          const existing = projectsStore.get(id);
          if (!existing) return { changes: 0 };
          projectsStore.set(id, { ...existing, title, subject, grade, curriculum, prompt, lesson_json, status, updated_at });
          persistLocalState();
          return { changes: 1 };
        }
        if (normalized.startsWith('UPDATE projects SET title=?,lesson_json=?,updated_at=? WHERE id=?')) {
          const [title, lesson_json, updated_at, id] = params as [string, string, string, string];
          const existing = projectsStore.get(id);
          if (!existing) return { changes: 0 };
          projectsStore.set(id, { ...existing, title, lesson_json, updated_at });
          persistLocalState();
          return { changes: 1 };
        }
        if (normalized.startsWith('DELETE FROM projects WHERE id=?')) {
          const id = String(params[0]);
          const existed = projectsStore.delete(id);
          if (existed) {
            for (const [mid, m] of materialsStore) if (m.project_id === id) materialsStore.delete(mid);
            for (const [eid, e] of exportsStore) if (e.project_id === id) exportsStore.delete(eid);
          }
          persistLocalState();
          return { changes: existed ? 1 : 0 };
        }
        if (normalized.startsWith('INSERT INTO materials')) {
          const [id, project_id, original_name, stored_name, mime_type, byte_size, extracted_text, extraction_method, page_count, created_at] = params as [string, string, string, string, string, number, string, string, number, string];
          materialsStore.set(id, { id, project_id, original_name, stored_name, mime_type, byte_size, extracted_text, extraction_method, page_count, created_at });
          persistLocalState();
          return { changes: 1 };
        }
        if (normalized.startsWith('DELETE FROM materials WHERE id=?')) {
          const changes = materialsStore.delete(String(params[0])) ? 1 : 0;
          persistLocalState();
          return { changes };
        }
        if (normalized.startsWith('INSERT INTO exports')) {
          const [id, project_id, format, file_name, file_path, status, created_at] = params as [string, string, string, string, string, string, string];
          exportsStore.set(id, { id, project_id, format, file_name, file_path, status, byte_size: 0, error: '', created_at, completed_at: null });
          persistLocalState();
          return { changes: 1 };
        }
        if (normalized.startsWith('UPDATE exports SET status=?,byte_size=?,completed_at=? WHERE id=?')) {
          const [status, byte_size, completed_at, id] = params as [string, number, string, string];
          const existing = exportsStore.get(id);
          if (!existing) return { changes: 0 };
          exportsStore.set(id, { ...existing, status, byte_size, completed_at });
          persistLocalState();
          return { changes: 1 };
        }
        if (normalized.startsWith('UPDATE exports SET status=?,error=?,completed_at=? WHERE id=?')) {
          const [status, error, completed_at, id] = params as [string, string, string, string];
          const existing = exportsStore.get(id);
          if (!existing) return { changes: 0 };
          exportsStore.set(id, { ...existing, status, error, completed_at });
          persistLocalState();
          return { changes: 1 };
        }
        return { changes: 0 };
      },
    };
  },
};

export const nowIso = () => new Date().toISOString();
export function createDraftProject(topic = 'Untitled lesson', ownerId?: string, workspaceType: 'student' | 'teacher' = 'teacher') {
  const id = randomUUID();
  const now = nowIso();
  db.prepare('INSERT INTO projects (id,title,created_at,updated_at) VALUES (?,?,?,?)').run(id, topic.slice(0, 160) || 'Untitled lesson', now, now);
  const row = projectsStore.get(id);
  if (row) {
    row.owner_id = ownerId;
    row.workspace_type = workspaceType;
  }
  persistLocalState();
  return id;
}

export function getProjectRow(id: string): ProjectRow | undefined {
  return projectsStore.get(id);
}

export function getExportRow(id: string): ExportRow | undefined {
  return exportsStore.get(id);
}

export function getMaterialRow(id: string): MaterialRow | undefined {
  return materialsStore.get(id);
}

export function setProjectOwner(projectId: string, ownerId: string, workspaceType: 'student' | 'teacher') {
  const row = projectsStore.get(projectId);
  if (row) {
    row.owner_id = ownerId;
    row.workspace_type = workspaceType;
    persistLocalState();
  }
}

export function setMaterialOwner(materialId: string, ownerId: string, storagePath?: string) {
  const row = materialsStore.get(materialId);
  if (row) {
    row.owner_id = ownerId;
    if (storagePath) row.storage_path = storagePath;
    persistLocalState();
  }
}

export function setExportStoragePath(exportId: string, ownerId: string | undefined, storagePath: string) {
  const row = exportsStore.get(exportId);
  if (row) {
    if (ownerId) row.owner_id = ownerId;
    row.storage_path = storagePath;
    persistLocalState();
  }
}

export function listProjectsForUser(ownerId?: string): ProjectRow[] {
  const all = Array.from(projectsStore.values()).sort((a, b) => b.updated_at.localeCompare(a.updated_at));
  if (!ownerId) return all.filter(p => !p.owner_id).slice(0, 100);
  return all.filter(p => p.owner_id === ownerId).slice(0, 100);
}

export function listExportsForUser(ownerId?: string): ExportRow[] {
  const all = Array.from(exportsStore.values()).sort((a, b) => b.created_at.localeCompare(a.created_at));
  if (!ownerId) return all.filter(e => !e.owner_id).slice(0, 100);
  return all.filter(e => e.owner_id === ownerId).slice(0, 100);
}
