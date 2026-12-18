import type { ExportItem, Format } from './types';

export async function api<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, init);
  const data = await response.json().catch(() => ({
    error: 'The server returned an unreadable response.',
  }));
  if (!response.ok) {
    throw new Error(data.error || `Request failed (${response.status})`);
  }
  return data as T;
}

export const FORMAT_LABELS: Record<Format, string> = {
  pptx: 'Editable PowerPoint',
  'animated-pptx': 'Animated PowerPoint',
  pdf: 'Lesson PDF',
  docx: 'Teacher handout (DOCX)',
  mp4: 'Short film (MP4)',
  'interactive-zip': 'Interactive film (ZIP)',
};

export function formatBytes(n = 0): string {
  if (n < 1024) return `${n} B`;
  if (n < 1048576) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1048576).toFixed(1)} MB`;
}

/**
 * Normalizes export records returned by POST /api/generate or POST /api/projects/:id/exports
 * (which use camelCase and omit project_id) with SQLite rows from GET /api/exports.
 */
export function normalizeExportItem(item: ExportItem, fallbackProjectId?: string): ExportItem {
  return {
    ...item,
    project_id: item.project_id ?? fallbackProjectId,
    file_name: item.file_name ?? item.fileName,
    byte_size: item.byte_size ?? item.bytes,
    created_at: item.created_at ?? new Date().toISOString(),
  };
}
