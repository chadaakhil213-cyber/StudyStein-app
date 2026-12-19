import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { teacherCodeMatches } from './authz.js';

const mocks = vi.hoisted(() => ({
  profiles: new Map<string, string>(),
  upsertCalls: [] as Array<{ profile: { id: string; role: string }; options: { onConflict: string; ignoreDuplicates: boolean } }>,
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
  getSupabaseAnon: () => ({ auth: { signUp: mocks.signUp, signInWithPassword: mocks.signInWithPassword } }),
  getSupabaseAdmin: () => ({ from: mocks.from }),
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
    mocks.from.mockImplementation(() => ({
      upsert: mocks.upsert,
      select: () => ({
        eq: (_column: string, id: string) => ({
          maybeSingle: async () => ({
            data: mocks.profiles.has(id) ? { role: mocks.profiles.get(id) } : null,
            error: null,
          }),
        }),
      }),
    }));
    mocks.signUp.mockResolvedValue({
      data: {
        user: { id: 'new-user-id', email: 'new@example.test' },
        session: { access_token: 'created-token' },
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
});
