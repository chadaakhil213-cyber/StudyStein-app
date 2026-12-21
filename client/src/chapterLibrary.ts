import type { SmartNotes } from './types';

export type ChapterActivityType = 'notes' | 'mindmap' | 'blurting' | 'quiz';
export type ChapterMasteryStatus = 'mastered' | 'review' | 'in_progress' | 'new';

export interface ChapterRecord {
  id: string;
  topicKey: string;
  title: string;
  subject: string;
  grade: string;
  studyMode: 'first_time' | 'revision';
  notes: SmartNotes | null;
  sourcePreview: string;
  updatedAt: string;
  lastActivityType: ChapterActivityType;
}

export interface ProgressQuizItem {
  topic: string;
  score: number;
  total: number;
  weakConcepts: string[];
  createdAt: string;
  evidenceType: 'quiz';
}

export interface ProgressBlurtingItem {
  topic: string;
  coverageScore: number;
  summary: string;
  createdAt: string;
  evidenceType: 'blurting';
}

export interface WeakConceptItem {
  id: string;
  concept: string;
  topicKey: string;
  chapterTitle: string;
  missCount: number;
  lastSeenAt: string;
  source: 'quiz' | 'blurting';
  hasNotes: boolean;
  recommendedAction: 'notes' | 'blurting' | 'quiz';
  detail: string;
}

export interface ChapterMasterySummary {
  topicKey: string;
  title: string;
  subject: string;
  grade: string;
  studyMode: 'first_time' | 'revision';
  hasNotes: boolean;
  hasMindMap: boolean;
  quizCount: number;
  latestQuizPct: number | null;
  bestQuizPct: number | null;
  blurtingCount: number;
  latestBlurtingPct: number | null;
  masteryPct: number | null;
  status: ChapterMasteryStatus;
  weakConcepts: string[];
  lastActivityAt: string;
  record: ChapterRecord | null;
}

export interface StudyMasteryOverview {
  totalChapters: number;
  masteredChapters: number;
  reviewChapters: number;
  avgQuizPct: number | null;
  avgBlurtingPct: number | null;
  totalSessions: number;
  streakDays: number;
  chapters: ChapterMasterySummary[];
  weakConceptQueue: WeakConceptItem[];
}

const MAX_CHAPTERS = 25;

export function normalizeTopicKey(topic: string): string {
  return topic
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9\s]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim() || 'untitled chapter';
}

function storageKey(scopeKey: string): string {
  return `studystein:chapter-library:${scopeKey || 'local'}`;
}

export function loadChapterLibrary(scopeKey: string): ChapterRecord[] {
  try {
    const raw = window.localStorage.getItem(storageKey(scopeKey));
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item): item is ChapterRecord =>
        Boolean(
          item &&
          typeof item === 'object' &&
          typeof (item as ChapterRecord).id === 'string' &&
          typeof (item as ChapterRecord).topicKey === 'string' &&
          typeof (item as ChapterRecord).title === 'string' &&
          typeof (item as ChapterRecord).updatedAt === 'string',
        ),
      )
      .slice(0, MAX_CHAPTERS);
  } catch {
    return [];
  }
}

export function saveChapterLibrary(scopeKey: string, chapters: ChapterRecord[]): void {
  try {
    window.localStorage.setItem(storageKey(scopeKey), JSON.stringify(chapters.slice(0, MAX_CHAPTERS)));
  } catch {
    // Ignore storage quota errors so study tools remain usable.
  }
}

export function upsertChapter(
  chapters: ChapterRecord[],
  patch: {
    title: string;
    subject: string;
    grade: string;
    studyMode: 'first_time' | 'revision';
    notes?: SmartNotes | null;
    sourcePreview?: string;
    lastActivityType: ChapterActivityType;
  },
): { chapters: ChapterRecord[]; active: ChapterRecord } {
  const cleanTitle = patch.title.trim() || 'Untitled Chapter';
  const topicKey = normalizeTopicKey(cleanTitle);
  const now = new Date().toISOString();
  const existing = chapters.find(c => c.topicKey === topicKey);
  const updated: ChapterRecord = existing
    ? {
        ...existing,
        title: existing.title.length >= cleanTitle.length ? existing.title : cleanTitle,
        subject: patch.subject || existing.subject,
        grade: patch.grade || existing.grade,
        studyMode: patch.studyMode,
        notes: patch.notes !== undefined ? patch.notes : existing.notes,
        sourcePreview: patch.sourcePreview ? patch.sourcePreview.slice(0, 600) : existing.sourcePreview,
        updatedAt: now,
        lastActivityType: patch.lastActivityType,
      }
    : {
        id: typeof window !== 'undefined' && window.crypto?.randomUUID ? window.crypto.randomUUID() : `ch-${Date.now()}`,
        topicKey,
        title: cleanTitle,
        subject: patch.subject || 'Science',
        grade: patch.grade || '9',
        studyMode: patch.studyMode,
        notes: patch.notes ?? null,
        sourcePreview: (patch.sourcePreview || '').slice(0, 600),
        updatedAt: now,
        lastActivityType: patch.lastActivityType,
      };
  const next = [updated, ...chapters.filter(c => c.topicKey !== topicKey)].slice(0, MAX_CHAPTERS);
  return { chapters: next, active: updated };
}

function toDayKey(iso: string): string | null {
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return null;
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function computeStudyStreakDays(
  quizzes: ProgressQuizItem[],
  blurting: ProgressBlurtingItem[],
): number {
  const days = new Set<string>();
  for (const q of quizzes) {
    const k = toDayKey(q.createdAt);
    if (k) days.add(k);
  }
  for (const b of blurting) {
    const k = toDayKey(b.createdAt);
    if (k) days.add(k);
  }
  if (days.size === 0) return 0;

  const cursor = new Date();
  cursor.setHours(0, 0, 0, 0);
  const todayKey = toDayKey(cursor.toISOString());
  if (!todayKey || !days.has(todayKey)) {
    cursor.setDate(cursor.getDate() - 1);
    const yesterdayKey = toDayKey(cursor.toISOString());
    if (!yesterdayKey || !days.has(yesterdayKey)) return 0;
  }

  let streak = 0;
  while (true) {
    const key = toDayKey(cursor.toISOString());
    if (!key || !days.has(key)) break;
    streak += 1;
    cursor.setDate(cursor.getDate() - 1);
  }
  return streak;
}

export function buildMasterySummary(
  chapters: ChapterRecord[],
  quizzes: ProgressQuizItem[],
  blurting: ProgressBlurtingItem[],
): StudyMasteryOverview {
  const byKey = new Map<string, {
    record: ChapterRecord | null;
    title: string;
    quizzes: ProgressQuizItem[];
    blurting: ProgressBlurtingItem[];
  }>();

  for (const ch of chapters) {
    byKey.set(ch.topicKey, { record: ch, title: ch.title, quizzes: [], blurting: [] });
  }
  for (const q of quizzes) {
    const key = normalizeTopicKey(q.topic);
    const bucket = byKey.get(key) || { record: null, title: q.topic, quizzes: [], blurting: [] };
    bucket.quizzes.push(q);
    byKey.set(key, bucket);
  }
  for (const b of blurting) {
    const key = normalizeTopicKey(b.topic);
    const bucket = byKey.get(key) || { record: null, title: b.topic, quizzes: [], blurting: [] };
    bucket.blurting.push(b);
    byKey.set(key, bucket);
  }

  const weakMap = new Map<string, WeakConceptItem>();
  const chapterSummaries: ChapterMasterySummary[] = [];

  for (const [topicKey, bucket] of byKey.entries()) {
    const sortedQuizzes = [...bucket.quizzes].sort((a, b) => (Date.parse(b.createdAt) || 0) - (Date.parse(a.createdAt) || 0));
    const sortedBlurts = [...bucket.blurting].sort((a, b) => (Date.parse(b.createdAt) || 0) - (Date.parse(a.createdAt) || 0));

    const quizPcts = sortedQuizzes.map(q => (q.total > 0 ? Math.round((q.score / q.total) * 100) : 0));
    const latestQuizPct = quizPcts.length ? quizPcts[0] : null;
    const bestQuizPct = quizPcts.length ? Math.max(...quizPcts) : null;
    const latestBlurtingPct = sortedBlurts.length ? Math.round(sortedBlurts[0].coverageScore) : null;

    const latestEvidenceScores = [latestQuizPct, latestBlurtingPct].filter((v): v is number => v !== null);
    const masteryPct = latestEvidenceScores.length
      ? Math.round(latestEvidenceScores.reduce((sum, n) => sum + n, 0) / latestEvidenceScores.length)
      : null;

    const weakConceptSet = new Set<string>();
    const hasNotes = Boolean(bucket.record?.notes);
    for (const q of sortedQuizzes) {
      for (const rawConcept of q.weakConcepts || []) {
        const concept = rawConcept.trim();
        if (!concept) continue;
        weakConceptSet.add(concept);
        const wKey = `${topicKey}::${concept.toLowerCase()}`;
        const existing = weakMap.get(wKey);
        if (existing) {
          existing.missCount += 1;
          if ((Date.parse(q.createdAt) || 0) > (Date.parse(existing.lastSeenAt) || 0)) {
            existing.lastSeenAt = q.createdAt;
          }
        } else {
          weakMap.set(wKey, {
            id: wKey,
            concept,
            topicKey,
            chapterTitle: bucket.title,
            missCount: 1,
            lastSeenAt: q.createdAt,
            source: 'quiz',
            hasNotes,
            recommendedAction: hasNotes ? 'quiz' : 'notes',
            detail: `Missed in ${bucket.title} quiz`,
          });
        }
      }
    }

    if (latestBlurtingPct !== null && latestBlurtingPct < 75) {
      const latestBlurt = sortedBlurts[0];
      const wKey = `${topicKey}::blurting-recall`;
      if (!weakMap.has(wKey)) {
        weakMap.set(wKey, {
          id: wKey,
          concept: 'Active recall gaps',
          topicKey,
          chapterTitle: bucket.title,
          missCount: sortedBlurts.filter(b => b.coverageScore < 75).length,
          lastSeenAt: latestBlurt.createdAt,
          source: 'blurting',
          hasNotes,
          recommendedAction: hasNotes ? 'blurting' : 'notes',
          detail: `Latest recall coverage was ${latestBlurtingPct}%`,
        });
      }
    }

    const latestQuizDate = sortedQuizzes[0]?.createdAt || '';
    const latestBlurtDate = sortedBlurts[0]?.createdAt || '';
    const lastActivityAt = [bucket.record?.updatedAt || '', latestQuizDate, latestBlurtDate]
      .sort((a, b) => (Date.parse(b) || 0) - (Date.parse(a) || 0))[0] || new Date().toISOString();

    let status: ChapterMasteryStatus = 'new';
    if (masteryPct !== null) {
      if (masteryPct >= 80 && weakConceptSet.size === 0) status = 'mastered';
      else if (masteryPct < 70 || weakConceptSet.size > 0) status = 'review';
      else status = 'in_progress';
    } else if (hasNotes) {
      status = 'in_progress';
    }

    chapterSummaries.push({
      topicKey,
      title: bucket.title,
      subject: bucket.record?.subject || 'General',
      grade: bucket.record?.grade || '9',
      studyMode: bucket.record?.studyMode || 'revision',
      hasNotes,
      hasMindMap: Boolean(bucket.record?.notes?.mindMap),
      quizCount: sortedQuizzes.length,
      latestQuizPct,
      bestQuizPct,
      blurtingCount: sortedBlurts.length,
      latestBlurtingPct,
      masteryPct,
      status,
      weakConcepts: Array.from(weakConceptSet),
      lastActivityAt,
      record: bucket.record,
    });
  }

  chapterSummaries.sort((a, b) => (Date.parse(b.lastActivityAt) || 0) - (Date.parse(a.lastActivityAt) || 0));

  const weakConceptQueue = Array.from(weakMap.values())
    .sort((a, b) => b.missCount - a.missCount || (Date.parse(b.lastSeenAt) || 0) - (Date.parse(a.lastSeenAt) || 0))
    .slice(0, 12);

  const allQuizPcts = quizzes.map(q => (q.total > 0 ? Math.round((q.score / q.total) * 100) : 0));
  const avgQuizPct = allQuizPcts.length
    ? Math.round(allQuizPcts.reduce((sum, n) => sum + n, 0) / allQuizPcts.length)
    : null;
  const avgBlurtingPct = blurting.length
    ? Math.round(blurting.reduce((sum, b) => sum + b.coverageScore, 0) / blurting.length)
    : null;

  return {
    totalChapters: chapterSummaries.length,
    masteredChapters: chapterSummaries.filter(c => c.status === 'mastered').length,
    reviewChapters: chapterSummaries.filter(c => c.status === 'review').length,
    avgQuizPct,
    avgBlurtingPct,
    totalSessions: quizzes.length + blurting.length,
    streakDays: computeStudyStreakDays(quizzes, blurting),
    chapters: chapterSummaries,
    weakConceptQueue,
  };
}
