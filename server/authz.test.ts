import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { teacherCodeMatches } from './authz.js';
import { StudentQuizSchema } from './types.js';

const mocks = vi.hoisted(() => ({
  profiles: new Map<string, string>(),
  upsertCalls: [] as Array<{ profile: { id: string; role: string }; options: { onConflict: string; ignoreDuplicates: boolean } }>,
  quizSessions: new Map<string, Record<string, unknown>>(),
  quizAttempts: new Map<string, Record<string, unknown>>(),
  failQuizSessionDelete: false,
  supabaseStatus: vi.fn(),
  resolveAuthContext: vi.fn(),
  signUp: vi.fn(),
  signInWithPassword: vi.fn(),
  upsert: vi.fn(),
  from: vi.fn(),
}));

vi.mock('./supabase.js', () => ({
  supabaseStatus: mocks.supabaseStatus,
  resolveAuthContext: mocks.resolveAuthContext,
  createAnonAuthClient: () => ({
    auth: {
      signUp: mocks.signUp,
      signInWithPassword: mocks.signInWithPassword,
      refreshSession: vi.fn(),
      setSession: vi.fn(),
      signOut: vi.fn(),
    },
  }),
  getUserRole: async (userId: string) => mocks.profiles.get(userId) || 'student',
  getSupabaseAdmin: () => ({ from: mocks.from, auth: { admin: { deleteUser: vi.fn() } } }),
  createSupabaseDownloadUrl: vi.fn(),
  uploadToSupabaseStorage: vi.fn(),
}));

import { app } from './app.js';

describe('authorization gates and teacher signup', () => {
  let server: ReturnType<typeof app.listen>;
  let baseUrl: string;
  const originalTeacherCode = process.env.TEACHER_SIGNUP_CODE;

  beforeAll(async () => {
    server = await new Promise<ReturnType<typeof app.listen>>(resolve => {
      const instance = app.listen(0, '127.0.0.1', () => resolve(instance));
    });
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('Test server did not start.');
    baseUrl = `http://127.0.0.1:${address.port}`;
  });

  afterAll(async () => {
    await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
    if (originalTeacherCode === undefined) delete process.env.TEACHER_SIGNUP_CODE;
    else process.env.TEACHER_SIGNUP_CODE = originalTeacherCode;
  });

  beforeEach(() => {
    mocks.profiles.clear();
    mocks.upsertCalls.length = 0;
    mocks.quizSessions.clear();
    mocks.quizAttempts.clear();
    mocks.failQuizSessionDelete = false;
    mocks.supabaseStatus.mockReturnValue({ authEnabled: true, configured: true, storageEnabled: true });
    mocks.resolveAuthContext.mockImplementation(async (req: { headers: { authorization?: string } }) => {
      const token = req.headers.authorization?.replace(/^Bearer /, '');
      if (token === 'student-token') return { userId: 'student-id', email: 'student@example.test', role: 'student' };
      if (token === 'teacher-token') return { userId: 'teacher-id', email: 'teacher@example.test', role: 'teacher' };
      return null;
    });
    mocks.upsert.mockImplementation(async (
      profile: { id: string; role: string },
      options: { onConflict: string; ignoreDuplicates: boolean },
    ) => {
      mocks.upsertCalls.push({ profile, options });
      if (!mocks.profiles.has(profile.id)) mocks.profiles.set(profile.id, profile.role);
      return { error: null };
    });
    mocks.from.mockImplementation((table: string) => {
      if (table === 'student_quiz_sessions' || table === 'quiz_attempts') {
        const rows = table === 'student_quiz_sessions' ? mocks.quizSessions : mocks.quizAttempts;
        const query = (operation: 'select' | 'delete') => {
          const filters: Array<[string, unknown]> = [];
          const builder: {
            eq: (column: string, value: unknown) => typeof builder;
            maybeSingle: () => Promise<{ data: Record<string, unknown> | null; error: null }>;
            then?: (resolve: (result: { error: { message: string } | null }) => unknown) => Promise<unknown>;
          } = {
            eq: (column, value) => {
              filters.push([column, value]);
              return builder;
            },
            maybeSingle: async () => {
              const row = Array.from(rows.values()).find(candidate => filters.every(([key, value]) => candidate[key] === value));
              return { data: row || null, error: null };
            },
          };
          if (operation === 'delete') {
            builder.then = async resolve => {
              if (table === 'student_quiz_sessions' && mocks.failQuizSessionDelete) {
                return resolve({ error: { message: 'simulated database failure' } });
              }
              for (const [id, row] of rows.entries()) {
                if (filters.every(([key, value]) => row[key] === value)) rows.delete(id);
              }
              return resolve({ error: null });
            };
          }
          return builder;
        };
        return {
          select: () => query('select'),
          delete: () => query('delete'),
          insert: async (row: Record<string, unknown>) => {
            const id = table === 'student_quiz_sessions' ? String(row.id) : String(row.quiz_session_id);
            rows.set(id, row);
            return { error: null };
          },
        };
      }
      return {
        upsert: mocks.upsert,
        select: () => ({
          eq: (_column: string, id: string) => ({
            maybeSingle: async () => ({
              data: mocks.profiles.has(id) ? { role: mocks.profiles.get(id) } : null,
              error: null,
            }),
          }),
        }),
      };
    });
    mocks.signUp.mockResolvedValue({
      data: {
        user: { id: 'new-user-id', email: 'new@example.test', identities: [{ id: 'identity-1' }] },
        session: { access_token: 'created-token', refresh_token: 'created-refresh' },
      },
      error: null,
    });
    mocks.signInWithPassword.mockReset();
    delete process.env.TEACHER_SIGNUP_CODE;
  });

  async function send(path: string, options: { method?: string; token?: string; body?: unknown; headers?: Record<string, string> } = {}) {
    const response = await fetch(`${baseUrl}${path}`, {
      method: options.method || 'GET',
      headers: {
        ...(options.token ? { authorization: `Bearer ${options.token}` } : {}),
        ...(options.body === undefined ? {} : { 'content-type': 'application/json' }),
        ...options.headers,
      },
      ...(options.body === undefined ? {} : { body: JSON.stringify(options.body) }),
    });
    return { response, body: await response.json() as Record<string, unknown> };
  }

  const signupTeacher = (teacherCode?: string) => send('/api/auth/signup', {
    method: 'POST',
    body: {
      email: 'new@example.test',
      password: 'valid-password',
      role: 'teacher',
      ...(teacherCode === undefined ? {} : { teacherCode }),
    },
  });

  it('recovers the stored quiz grade after session cleanup fails', async () => {
    const quiz = StudentQuizSchema.parse({
      title: 'Motion',
      studyMode: 'first_time',
      derivedDifficulty: 'balanced',
      rationale: 'Check the core ideas.',
      questions: ['q1', 'q2', 'q3'].map((id, index) => ({
        id,
        type: 'mcq',
        difficulty: 'easy',
        question: `Question ${index + 1}`,
        choices: ['A', 'B', 'C', 'D'],
        answerIndex: index,
        answerText: String.fromCharCode(65 + index),
        explanation: 'Server-held explanation.',
        concept: `Concept ${index + 1}`,
        marks: 1,
      })),
    });
    const quizId = 'c4e8d69c-64e3-48ca-986d-0a5752a3d192';
    mocks.quizSessions.set(quizId, { id: quizId, user_id: 'student-id', quiz_json: quiz });
    mocks.failQuizSessionDelete = true;
    const body = { quizId, answers: { q1: 0, q2: 0, q3: 0 } };

    const first = await send('/api/student/quiz/grade', { method: 'POST', token: 'student-token', body });
    expect(first.response.status).toBe(502);

    const retry = await send('/api/student/quiz/grade', { method: 'POST', token: 'student-token', body });
    expect(retry.response.status).toBe(200);
    expect(retry.body).toMatchObject({ score: 1, total: 3, percentage: 33 });
  });

  it('compares teacher codes safely and rejects empty codes', () => {
    expect(teacherCodeMatches('matching-code', 'matching-code')).toBe(true);
    expect(teacherCodeMatches('wrong-code', 'matching-code')).toBe(false);
    expect(teacherCodeMatches('', 'matching-code')).toBe(false);
    expect(teacherCodeMatches('matching-code', '')).toBe(false);
  });

  it('allows unconfigured auth locally but refuses it in production', async () => {
    const previousNodeEnv = process.env.NODE_ENV;
    mocks.supabaseStatus.mockReturnValue({ authEnabled: false, configured: false, storageEnabled: false });
    try {
      process.env.NODE_ENV = 'development';
      expect((await send('/api/projects')).response.status).toBe(200);
      process.env.NODE_ENV = 'production';
      expect((await send('/api/projects')).response.status).toBe(503);
    } finally {
      if (previousNodeEnv === undefined) delete process.env.NODE_ENV;
      else process.env.NODE_ENV = previousNodeEnv;
    }
  });

  it('refuses teacher sign-up when the request omits its code', async () => {
    process.env.TEACHER_SIGNUP_CODE = 'a-long-random-teacher-code';
    const { response } = await signupTeacher();
    expect(response.status).toBe(403);
    expect(mocks.signUp).not.toHaveBeenCalled();
  });

  it('refuses teacher sign-up when the code is incorrect', async () => {
    process.env.TEACHER_SIGNUP_CODE = 'a-long-random-teacher-code';
    const { response } = await signupTeacher('incorrect-code');
    expect(response.status).toBe(403);
    expect(mocks.signUp).not.toHaveBeenCalled();
  });

  it('refuses teacher sign-up when no server code is configured', async () => {
    const { response } = await signupTeacher('any-client-value');
    expect(response.status).toBe(403);
    expect(mocks.signUp).not.toHaveBeenCalled();
  });

  it('creates a teacher account only with the server code and reads its saved role', async () => {
    process.env.TEACHER_SIGNUP_CODE = 'a-long-random-teacher-code';
    const { response, body } = await send('/api/auth/signup', {
      method: 'POST',
      body: {
        email: 'new@example.test',
        password: 'valid-password',
        role: 'teacher',
        teacherCode: 'a-long-random-teacher-code',
      },
    });
    expect(response.status).toBe(201);
    expect((body.user as { role: string }).role).toBe('teacher');
    expect(mocks.upsertCalls[0]).toEqual({
      profile: { id: 'new-user-id', email: 'new@example.test', display_name: '', role: 'teacher' },
      options: { onConflict: 'id', ignoreDuplicates: true },
    });
    const cookie = response.headers.get('set-cookie') || '';
    expect(cookie).toContain('studystein_session=');
    expect(cookie).toContain('HttpOnly');
  });

  it('refresh requires an existing session cookie', async () => {
    const { response } = await send('/api/auth/refresh', { method: 'POST' });
    expect(response.status).toBe(401);
  });

  it('signs out by expiring the session cookie', async () => {
    const { response, body } = await send('/api/auth/signout', { method: 'POST' });
    expect(response.status).toBe(200);
    expect(body).toMatchObject({ signedOut: true });
    const cookie = response.headers.get('set-cookie') || '';
    expect(cookie).toContain('studystein_session=');
    expect(cookie).toContain('Max-Age=0');
  });

  it('creates a student account without a teacher code', async () => {
    const { response, body } = await send('/api/auth/signup', {
      method: 'POST',
      body: { email: 'new@example.test', password: 'valid-password', role: 'student' },
    });
    expect(response.status).toBe(201);
    expect((body.user as { role: string }).role).toBe('student');
  });

  it.each(['/api/projects', '/api/exports'])('requires sign-in for %s', async path => {
    const { response } = await send(path);
    expect(response.status).toBe(401);
  });

  it('requires sign-in for the student quiz route', async () => {
    const { response } = await send('/api/student/quiz', { method: 'POST', body: { topic: 'Motion' } });
    expect(response.status).toBe(401);
  });

  it('keeps health and status routes public', async () => {
    expect((await send('/api/health')).response.status).toBe(200);
    expect((await send('/api/status')).response.status).toBe(200);
  });

  it.each([
    ['/api/generate', 'POST'],
    ['/api/teacher/quiz', 'POST'],
    ['/api/share/email', 'POST'],
    ['/api/projects/x/exports', 'POST'],
  ])('forbids students from %s even with a client-supplied teacher role', async (path, method) => {
    const { response } = await send(path, {
      method,
      token: 'student-token',
      headers: { 'x-role': 'teacher' },
      body: { role: 'teacher', topic: 'Motion', formats: ['pdf'] },
    });
    expect(response.status).toBe(403);
  });

  it('does not allow a signup body to assign a privileged saved role', async () => {
    mocks.profiles.set('new-user-id', 'student');
    const { response, body } = await send('/api/auth/signup', {
      method: 'POST',
      body: { email: 'new@example.test', password: 'valid-password', role: 'student', teacherCode: 'ignored' },
    });
    expect(response.status).toBe(201);
    expect((body.user as { role: string }).role).toBe('student');
    expect(mocks.upsertCalls[0].options.ignoreDuplicates).toBe(true);
  });
});
