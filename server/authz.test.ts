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
  supabaseListProjects: vi.fn(),
  signUp: vi.fn(),
  signInWithPassword: vi.fn(),
  resend: vi.fn(),
  getUser: vi.fn(),
  adminSignOut: vi.fn(async () => ({ error: null })),
  createSupabaseAnonClient: vi.fn(),
  upsert: vi.fn(),
  from: vi.fn(),
}));

vi.mock('./supabase.js', () => ({
  supabaseStatus: mocks.supabaseStatus,
  resolveAuthContext: mocks.resolveAuthContext,
  supabaseListProjects: mocks.supabaseListProjects,
  createSupabaseAnonClient: () => mocks.createSupabaseAnonClient(),
  getSupabaseAnon: () => ({ auth: { signUp: mocks.signUp, signInWithPassword: mocks.signInWithPassword, resend: mocks.resend, getUser: mocks.getUser } }),
  getSupabaseAdmin: () => ({ auth: { getUser: mocks.getUser, admin: { signOut: mocks.adminSignOut } }, from: mocks.from }),
  createSupabaseDownloadUrl: vi.fn(),
  downloadFromSupabaseStorage: vi.fn(async () => null),
  supabaseDeleteProject: vi.fn(async () => true),
  uploadToSupabaseStorage: vi.fn(),
  formatProfileDbError: (err: { code?: string; message?: string } | null | undefined) => ({
    status: 502,
    code: err?.code || 'profile_error',
    error: err?.message || 'Profile error',
  }),
  diagnoseSupabaseProfiles: vi.fn(async () => ({
    serviceKeyConfigured: true,
    serviceKeyLooksLikeAnonKey: false,
    status: 'ok',
  })),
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
        update: (values: { role?: string }) => {
          const filters: Array<[string, unknown]> = [];
          const builder: {
            eq: (col: string, val: unknown) => typeof builder;
            then: (resolve: (result: { error: null }) => unknown) => Promise<unknown>;
          } = {
            eq: (col, val) => {
              filters.push([col, val]);
              return builder;
            },
            then: async resolve => {
              const idFilter = filters.find(([col]) => col === 'id')?.[1];
              const roleFilter = filters.find(([col]) => col === 'role')?.[1];
              if (typeof idFilter === 'string' && values.role && mocks.profiles.has(idFilter)) {
                if (!roleFilter || mocks.profiles.get(idFilter) === roleFilter) {
                  mocks.profiles.set(idFilter, values.role);
                }
              }
              return resolve({ error: null });
            },
          };
          return builder;
        },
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
        user: { id: 'new-user-id', email: 'new@example.test' },
        session: { access_token: 'created-token' },
      },
      error: null,
    });
    mocks.signInWithPassword.mockReset();
    mocks.resend.mockReset();
    mocks.getUser.mockReset();
    mocks.adminSignOut.mockClear();
    mocks.createSupabaseAnonClient.mockReset();
    mocks.createSupabaseAnonClient.mockImplementation(() => ({
      auth: {
        signUp: mocks.signUp,
        signInWithPassword: mocks.signInWithPassword,
        resend: mocks.resend,
        getUser: mocks.getUser,
      },
    }));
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
    const envelope = await response.json() as {
      success: boolean;
      data: Record<string, unknown> | null;
      error: { message: string; code: string } | null;
    };
    return { response, envelope, body: (envelope.data ?? {}) as Record<string, unknown> };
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

  it('returns 409 when signing up with an already-registered email (explicit error or empty identities)', async () => {
    mocks.signUp.mockResolvedValueOnce({
      data: { user: null, session: null },
      error: { message: 'User already registered' },
    });
    const explicitDup = await send('/api/auth/signup', {
      method: 'POST',
      body: { email: 'StudentA@Example.Test', password: 'valid-password', role: 'student' },
    });
    expect(explicitDup.response.status).toBe(409);

    mocks.signUp.mockResolvedValueOnce({
      data: { user: { id: 'existing-id', email: 'studenta@example.test', identities: [] }, session: null },
      error: null,
    });
    const hiddenDup = await send('/api/auth/signup', {
      method: 'POST',
      body: { email: 'studenta@example.test', password: 'valid-password', role: 'student' },
    });
    expect(hiddenDup.response.status).toBe(409);
  });

  it('backfills a missing student profile row on sign-in without downgrading an existing teacher', async () => {
    mocks.signInWithPassword.mockResolvedValueOnce({
      data: {
        user: { id: 'student-b-id', email: 'studentb@example.test' },
        session: { access_token: 'student-b-token' },
      },
      error: null,
    });
    const studentSignIn = await send('/api/auth/signin', {
      method: 'POST',
      body: { email: '  StudentB@Example.test ', password: 'valid-password' },
    });
    expect(studentSignIn.response.status).toBe(200);
    expect((studentSignIn.body.user as { role: string }).role).toBe('student');
    expect(mocks.profiles.get('student-b-id')).toBe('student');
    expect(mocks.upsertCalls[0].options.ignoreDuplicates).toBe(true);

    mocks.profiles.set('existing-teacher-id', 'teacher');
    mocks.signInWithPassword.mockResolvedValueOnce({
      data: {
        user: { id: 'existing-teacher-id', email: 'teacher@example.test' },
        session: { access_token: 'teacher-token-2' },
      },
      error: null,
    });
    const teacherSignIn = await send('/api/auth/signin', {
      method: 'POST',
      body: { email: 'teacher@example.test', password: 'valid-password' },
    });
    expect(teacherSignIn.response.status).toBe(200);
    expect((teacherSignIn.body.user as { role: string }).role).toBe('teacher');
    expect(mocks.profiles.get('existing-teacher-id')).toBe('teacher');
  });

  it('rejects cross-origin refresh cookie requests without matching Origin or custom header', async () => {
    const blocked = await send('/api/auth/refresh', {
      method: 'POST',
      headers: { origin: 'https://evil.example' },
    });
    expect(blocked.response.status).toBe(403);
  });

  it('scopes project reads per authenticated student userId', async () => {
    const queriedOwners: string[] = [];
    mocks.resolveAuthContext.mockImplementation(async (req: { headers: { authorization?: string } }) => {
      const token = req.headers.authorization?.replace(/^Bearer /, '');
      if (token === 'student-a') return { userId: 'student-a-id', email: 'a@example.test', role: 'student' };
      if (token === 'student-b') return { userId: 'student-b-id', email: 'b@example.test', role: 'student' };
      return null;
    });
    mocks.supabaseListProjects.mockImplementation(async (userId: string) => {
      queriedOwners.push(userId);
      return [{ id: `proj-${userId}`, owner_id: userId, title: `Notes for ${userId}` }];
    });

    const aRes = await send('/api/projects', { token: 'student-a' });
    const bRes = await send('/api/projects', { token: 'student-b' });
    expect(aRes.response.status).toBe(200);
    expect(bRes.response.status).toBe(200);
    expect(queriedOwners).toEqual(['student-a-id', 'student-b-id']);
    expect((aRes.body.projects as Array<{ id: string }>)[0].id).toBe('proj-student-a-id');
    expect((bRes.body.projects as Array<{ id: string }>)[0].id).toBe('proj-student-b-id');
  });

  it('maps unconfirmed email sign-in to 403 with actionable guidance', async () => {
    mocks.signInWithPassword.mockResolvedValueOnce({
      data: { user: null, session: null },
      error: { message: 'Email not confirmed' },
    });
    const res = await send('/api/auth/signin', {
      method: 'POST',
      body: { email: 'newstudent@example.test', password: 'valid-password' },
    });
    expect(res.response.status).toBe(403);
    expect(res.envelope.success).toBe(false);
    expect(res.envelope.error?.code).toBe('EMAIL_NOT_CONFIRMED');
    expect(String(res.envelope.error?.message)).toContain('Resend verification email');
  });

  it('maps Supabase free-tier email rate limit errors to 429 during signup and resend', async () => {
    mocks.signUp.mockResolvedValueOnce({
      data: { user: null, session: null },
      error: { message: 'email rate limit exceeded' },
    });
    const signupRes = await send('/api/auth/signup', {
      method: 'POST',
      body: { email: 'student@example.test', password: 'valid-password', role: 'student' },
    });
    expect(signupRes.response.status).toBe(429);
    expect(signupRes.envelope.success).toBe(false);
    expect(signupRes.envelope.error?.code).toBe('RATE_LIMITED');

    mocks.resend.mockResolvedValueOnce({ error: { message: 'over_email_send_rate_limit' } });
    const resendRateRes = await send('/api/auth/resend-confirmation', {
      method: 'POST',
      body: { email: 'student@example.test' },
    });
    expect(resendRateRes.response.status).toBe(429);

    mocks.resend.mockResolvedValueOnce({ error: null });
    const resendOkRes = await send('/api/auth/resend-confirmation', {
      method: 'POST',
      body: { email: 'student@example.test' },
    });
    expect(resendOkRes.response.status).toBe(200);
    expect(resendOkRes.envelope.success).toBe(true);
    expect(resendOkRes.body.ok).toBe(true);
  });

  it('verifies confirmation link tokens on /api/auth/session and enforces origin check', async () => {
    const crossOrigin = await send('/api/auth/session', {
      method: 'POST',
      headers: { origin: 'https://evil.example' },
      body: { accessToken: 'valid-enough-access-token' },
    });
    expect(crossOrigin.response.status).toBe(403);

    mocks.getUser.mockResolvedValueOnce({ data: { user: null }, error: { message: 'invalid jwt' } });
    const badToken = await send('/api/auth/session', {
      method: 'POST',
      headers: { 'x-requested-with': 'StudyStein' },
      body: { accessToken: 'expired-or-bad-token-1234' },
    });
    expect(badToken.response.status).toBe(401);

    mocks.getUser.mockResolvedValueOnce({
      data: { user: { id: 'verified-id', email: 'verified@example.test' } },
      error: null,
    });
    const goodToken = await send('/api/auth/session', {
      method: 'POST',
      headers: { 'x-requested-with': 'StudyStein' },
      body: { accessToken: 'valid-confirmed-token-1234' },
    });
    expect(goodToken.response.status).toBe(200);
    expect((goodToken.body.user as { email: string; role: string }).email).toBe('verified@example.test');
    expect((goodToken.body.user as { role: string }).role).toBe('student');
  });

  it('promotes a trigger-inserted student profile to teacher when a valid teacher code is supplied', async () => {
    process.env.TEACHER_SIGNUP_CODE = 'a-long-random-teacher-code';
    mocks.profiles.set('trigger-teacher-id', 'student');
    mocks.signUp.mockResolvedValueOnce({
      data: {
        user: { id: 'trigger-teacher-id', email: 't@example.test' },
        session: { access_token: 'teacher-created-token' },
      },
      error: null,
    });
    const { response, body } = await send('/api/auth/signup', {
      method: 'POST',
      body: {
        email: 't@example.test',
        password: 'valid-password',
        role: 'teacher',
        teacherCode: 'a-long-random-teacher-code',
      },
    });
    expect(response.status).toBe(201);
    expect((body.user as { role: string }).role).toBe('teacher');
    expect(mocks.profiles.get('trigger-teacher-id')).toBe('teacher');
  });

  it('never downgrades an existing admin profile during teacher signup', async () => {
    process.env.TEACHER_SIGNUP_CODE = 'a-long-random-teacher-code';
    mocks.profiles.set('existing-admin-id', 'admin');
    mocks.signUp.mockResolvedValueOnce({
      data: {
        user: { id: 'existing-admin-id', email: 'admin@example.test' },
        session: { access_token: 'admin-token' },
      },
      error: null,
    });
    const { response, body } = await send('/api/auth/signup', {
      method: 'POST',
      body: {
        email: 'admin@example.test',
        password: 'valid-password',
        role: 'teacher',
        teacherCode: 'a-long-random-teacher-code',
      },
    });
    expect(response.status).toBe(201);
    expect((body.user as { role: string }).role).toBe('admin');
    expect(mocks.profiles.get('existing-admin-id')).toBe('admin');
  });

  it('isolates per-request auth clients and revokes session tokens on sign-out during account switching', async () => {
    mocks.resolveAuthContext.mockImplementation(async (req: { headers: { authorization?: string } }) => {
      const token = req.headers.authorization?.replace(/^Bearer /, '');
      if (token === 'token-student-1') return { userId: 'student-1', email: 's1@example.test', role: 'student' };
      if (token === 'token-student-2') return { userId: 'student-2', email: 's2@example.test', role: 'student' };
      return null;
    });
    mocks.supabaseListProjects.mockImplementation(async (userId: string) => [
      { id: `p-${userId}`, owner_id: userId, title: `Owned by ${userId}` },
    ]);

    mocks.signInWithPassword.mockResolvedValueOnce({
      data: { user: { id: 'student-1', email: 's1@example.test' }, session: { access_token: 'token-student-1' } },
      error: null,
    });
    const login1 = await send('/api/auth/signin', {
      method: 'POST',
      body: { email: 's1@example.test', password: 'password-1' },
    });
    expect(login1.response.status).toBe(200);
    expect(login1.envelope.success).toBe(true);
    expect((await send('/api/projects', { token: 'token-student-1' })).body.projects).toEqual([
      { id: 'p-student-1', owner_id: 'student-1', title: 'Owned by student-1' },
    ]);

    const signOutRes = await send('/api/auth/signout', {
      method: 'POST',
      token: 'token-student-1',
      headers: { 'x-requested-with': 'StudyStein' },
    });
    expect(signOutRes.response.status).toBe(200);
    expect(signOutRes.envelope.success).toBe(true);
    expect(mocks.adminSignOut).toHaveBeenCalledWith('token-student-1', 'local');

    mocks.signInWithPassword.mockResolvedValueOnce({
      data: { user: { id: 'student-2', email: 's2@example.test' }, session: { access_token: 'token-student-2' } },
      error: null,
    });
    const login2 = await send('/api/auth/signin', {
      method: 'POST',
      body: { email: 's2@example.test', password: 'password-2' },
    });
    expect(login2.response.status).toBe(200);
    expect(mocks.createSupabaseAnonClient).toHaveBeenCalledTimes(2);
    expect((await send('/api/projects', { token: 'token-student-2' })).body.projects).toEqual([
      { id: 'p-student-2', owner_id: 'student-2', title: 'Owned by student-2' },
    ]);
  });

  it('returns the JSON error envelope for unknown /api routes and malformed JSON bodies', async () => {
    const missing = await fetch(`${baseUrl}/api/does-not-exist`);
    expect(missing.status).toBe(404);
    expect(missing.headers.get('content-type')).toContain('application/json');
    expect(await missing.json()).toMatchObject({
      success: false,
      data: null,
      error: { code: 'NOT_FOUND' },
    });

    const malformed = await fetch(`${baseUrl}/api/auth/signin`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{invalid-json',
    });
    expect(malformed.status).toBe(400);
    expect(malformed.headers.get('content-type')).toContain('application/json');
    expect(await malformed.json()).toEqual({
      success: false,
      data: null,
      error: { message: 'Invalid JSON in request body.', code: 'INVALID_JSON' },
    });
  });
});
