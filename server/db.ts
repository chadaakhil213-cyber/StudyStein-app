import 'dotenv/config';
import Database from 'better-sqlite3';
import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';

export const rootDir = process.cwd();
export const resolveLocal = (value: string | undefined, fallback: string) => path.resolve(rootDir, value || fallback);
export const databasePath = resolveLocal(process.env.DATABASE_PATH, './data/studystein.sqlite');
export const uploadDir = resolveLocal(process.env.UPLOAD_DIR, './storage/uploads');
export const exportDir = resolveLocal(process.env.EXPORT_DIR, './storage/exports');
export const tmpDir = path.resolve(rootDir, './storage/tmp');
for (const dir of [path.dirname(databasePath), uploadDir, exportDir, tmpDir]) fs.mkdirSync(dir, { recursive: true });

export const db = new Database(databasePath);
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');
db.exec(`
  CREATE TABLE IF NOT EXISTS projects (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL DEFAULT 'Untitled lesson',
    subject TEXT NOT NULL DEFAULT '',
    grade TEXT NOT NULL DEFAULT '',
    curriculum TEXT NOT NULL DEFAULT '',
    prompt TEXT NOT NULL DEFAULT '',
    lesson_json TEXT,
    status TEXT NOT NULL DEFAULT 'draft',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS materials (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    original_name TEXT NOT NULL,
    stored_name TEXT NOT NULL,
    mime_type TEXT NOT NULL,
    byte_size INTEGER NOT NULL,
    extracted_text TEXT NOT NULL,
    extraction_method TEXT NOT NULL,
    page_count INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS exports (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    format TEXT NOT NULL,
    file_name TEXT NOT NULL,
    file_path TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL,
    byte_size INTEGER NOT NULL DEFAULT 0,
    error TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    completed_at TEXT
  );
  CREATE INDEX IF NOT EXISTS idx_materials_project ON materials(project_id);
  CREATE INDEX IF NOT EXISTS idx_exports_project ON exports(project_id, created_at DESC);
`);

export const nowIso = () => new Date().toISOString();
export function createDraftProject(topic = 'Untitled lesson') {
  const id = randomUUID(); const now = nowIso();
  db.prepare('INSERT INTO projects (id,title,created_at,updated_at) VALUES (?,?,?,?)').run(id, topic.slice(0, 160) || 'Untitled lesson', now, now);
  return id;
}
