import { afterEach, describe, expect, it, vi } from 'vitest';
import JSZip from 'jszip';
import { app } from './app.js';
import { generateLesson, providerStatus } from './ai.js';
import { extractHeadings } from './extract.js';
import { makeAssessmentDocx, makeAssessmentPdf, makeNotesDocx, makeNotesPdf } from './exports.js';
import { createDraftProject, createStudentQuizSession, db, setMaterialOwner } from './db.js';
import { ProblemVisualizationSchema, SmartNotesSchema, StudentQuizSchema, TeacherAssessmentSchema } from './types.js';
import { randomUUID } from 'node:crypto';

const trackedEnv = [
  'GEMINI_API_KEY',
  'GROQ_API_KEY',
  'AI_PROVIDER_ORDER',
  'GROQ_MODEL',
  'OPENROUTER_MODEL',
  'OPENROUTER_API_KEY',
  'MISTRAL_API_KEY',
  'NVIDIA_API_KEY',
  'HF_TOKEN',
  'HUGGINGFACE_API_KEY',
  'COHERE_API_KEY',
  'YOUTUBE_API_KEY',
  'ELEVENLABS_API_KEY',
  'DEEPGRAM_API_KEY',
  'RESEND_API_KEY',
  'SENTRY_DSN',
];

const savedEnv = Object.fromEntries(trackedEnv.map(k => [k, process.env[k]]));

afterEach(() => {
  vi.restoreAllMocks();
  for (const [k, v] of Object.entries(savedEnv)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
});

describe('StudyStein platform APIs, schemas, and security checks', () => {
  it('uses the active session topic and recent turns to interpret a follow-up doubt', async () => {
    process.env.AI_PROVIDER_ORDER = 'gemini,groq';
    process.env.GEMINI_API_KEY = 'gemini-test-key';
    process.env.GROQ_API_KEY = 'groq-test-key';
    const intent = {
      intent: 'ask_doubt',
      topic: 'Human heart',
      subject: 'Biology',
      grade: '9',
      contextSource: 'active_learning_session',
      outputType: 'text',
      parameters: {},
      requiredCapabilities: ['text_generation'],
      confidence: 0.98,
      requiresClarification: false,
      clarificationQuestion: null,
    };
    const providerPrompts: string[] = [];
    const providerUrls: string[] = [];
    const providerReplies = [
      JSON.stringify(intent),
      'The valves keep blood moving in one direction through the heart.',
      JSON.stringify(intent),
      'Think of the valves as one-way doors: they open to let blood through, then close to stop it flowing backward.',
    ];
    const originalFetch = globalThis.fetch;
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input);
      if (url.startsWith('http://127.0.0.1:')) return originalFetch(input, init);
      providerUrls.push(url);
      const request = JSON.parse(String(init?.body)) as { messages: Array<{ content: string }> };
      providerPrompts.push(request.messages[1]?.content || '');
      return new Response(JSON.stringify({
        choices: [{ message: { content: providerReplies.shift() } }],
      }));
    });

    const server = await new Promise<ReturnType<typeof app.listen>>(resolve => {
      const instance = app.listen(0, '127.0.0.1', () => resolve(instance));
    });
    const sessionId = randomUUID();
    const baseUrl = `http://127.0.0.1:${(server.address() as { port: number }).port}/api/orchestrate`;
    try {
      const first = await originalFetch(baseUrl, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          sessionId,
          message: 'Explain the human heart valves. My name is Riya Shah, email riya@example.com.',
          topic: 'Human heart',
          subject: 'Biology',
          grade: '9',
          currentModule: 'call',
        }),
      });
      expect(first.status).toBe(200);
      expect((await first.json() as { success: boolean; data: { message: string } }).data.message).toContain('one direction');

      const second = await originalFetch(baseUrl, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          sessionId,
          message: 'Can you explain that again in simpler words?',
          subject: 'Biology',
          grade: '9',
          currentModule: 'call',
        }),
      });
      expect(second.status).toBe(200);
      expect((await second.json() as { success: boolean; data: { message: string } }).data.message).toContain('one-way doors');
      expect(providerPrompts[0]).toContain('Explain the human heart valves.');
      expect(providerPrompts[0]).not.toContain('riya@example.com');
      expect(providerPrompts[0]).not.toContain('Riya Shah');
      expect(providerPrompts[2]).toContain('Human heart');
      expect(providerPrompts[2]).toContain('student: Explain the human heart valves.');
      expect(providerPrompts[2]).toContain('Can you explain that again in simpler words?');
      expect(providerUrls[0]).toContain('api.groq.com');
    } finally {
      await new Promise(resolve => server.close(() => resolve(undefined)));
    }
  });

  it('validates problem diagram references and rejects underspecified API input', async () => {
    const visualization = {
      problemRestatement: 'Find the unknown distance using the stated speed and time.',
      given: [{ label: 'Speed', value: '4', unit: 'm/s', sourceQuote: 'speed is 4 m/s' }],
      unknowns: ['distance'],
      relationships: [{ name: 'Uniform motion', equation: 'distance = speed × time', explanation: 'Relates the given motion values.' }],
      diagram: {
        nodes: [
          { id: 'speed', label: 'Speed: 4 m/s', x: 30, y: 50 },
          { id: 'distance', label: 'Unknown distance', x: 70, y: 50 },
        ],
        edges: [{ from: 'speed', to: 'distance', label: 'and time' }],
      },
      assumptions: [],
      clarificationQuestions: ['What is the duration?'],
      hints: [
        'Identify the relationship between speed, time, and distance.',
        'Look for the duration needed to complete the relationship.',
      ],
    };
    expect(ProblemVisualizationSchema.safeParse(visualization).success).toBe(true);
    expect(ProblemVisualizationSchema.safeParse({
      ...visualization,
      diagram: { ...visualization.diagram, edges: [{ from: 'missing', to: 'distance', label: '' }] },
    }).success).toBe(false);

    const server = await new Promise<ReturnType<typeof app.listen>>(resolve => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });
    try {
      const response = await fetch(`http://127.0.0.1:${(server.address() as { port: number }).port}/api/student/problem-visualization`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ problemText: 'too short' }),
      });
      expect(response.status).toBe(400);
    } finally {
      await new Promise(resolve => server.close(() => resolve(undefined)));
    }
  });

  it('retries once with schema feedback when a provider returns invalid structured output', async () => {
    process.env.AI_PROVIDER_ORDER = 'groq';
    process.env.GROQ_API_KEY = 'test-key';
    const lesson = {
      title: 'Forces',
      overview: 'Forces change the motion of objects.',
      keyConcepts: [{ term: 'Force', explanation: 'A push or pull that can change motion.' }],
      slides: Array.from({ length: 3 }, (_, i) => ({ title: `Slide ${i + 1}`, bullets: ['A clear concept'] })),
      scenes: Array.from({ length: 2 }, (_, i) => ({ title: `Scene ${i + 1}`, narration: 'Explain the concept.', visual: 'Show a labeled force arrow.' })),
      quiz: [{ question: 'What can a force change?', choices: ['Motion', 'Color'], answerIndex: 0, explanation: 'A force changes motion.' }],
      sources: [],
    };
    const fetchMock = vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(new Response(JSON.stringify({ choices: [{ message: { content: '{"title":"incomplete"}' } }] })))
      .mockResolvedValueOnce(new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(lesson) } }] })));

    const result = await generateLesson({ topic: 'Forces', prompt: 'Explain forces', sourceText: '' });

    expect(result.lesson.title).toBe('Forces');
    expect(fetchMock).toHaveBeenCalledTimes(2);
    const retryBody = JSON.parse(String(fetchMock.mock.calls[1][1]?.body)) as { messages: Array<{ content: string }> };
    expect(retryBody.messages[1].content).toContain('did not pass validation');
    expect(retryBody.messages[1].content).toContain('keyConcepts');
  });

  it('refuses non-free OpenRouter models without sending a provider request', async () => {
    process.env.AI_PROVIDER_ORDER = 'openrouter';
    process.env.OPENROUTER_API_KEY = 'test-key';
    process.env.OPENROUTER_MODEL = 'provider/paid-model';
    const fetchMock = vi.spyOn(globalThis, 'fetch');

    await expect(generateLesson({ topic: 'Forces', prompt: 'Explain forces', sourceText: '' }))
      .rejects.toThrow('OpenRouter model must end in :free.');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('tracks readiness booleans for all supported providers without leaking key values', () => {
    process.env.MISTRAL_API_KEY = 'secret-mistral-token';
    process.env.COHERE_API_KEY = 'secret-cohere-token';
    process.env.ELEVENLABS_API_KEY = 'secret-elevenlabs-token';
    const status = providerStatus();
    expect(status.mistral).toBe(true);
    expect(status.cohere).toBe(true);
    expect(status.elevenlabs).toBe(true);
    expect(status.openalex).toBe(true);
    const serialized = JSON.stringify(status);
    expect(serialized).not.toContain('secret-mistral-token');
    expect(serialized).not.toContain('secret-cohere-token');
    expect(serialized).not.toContain('secret-elevenlabs-token');
  });

  it('extracts structural headings for Student Specific Section learning mode', () => {
    const sample = [
      '1. Introduction to Thermodynamics',
      'Energy conservation underpins thermal systems.',
      '# First Law of Thermodynamics',
      'Heat added equals work plus internal energy change.',
      'CARNOT CYCLE AND EFFICIENCY',
      'No engine beats reversible Carnot efficiency.',
    ].join('\n');
    const headings = extractHeadings(sample);
    expect(headings).toContain('1. Introduction to Thermodynamics');
    expect(headings).toContain('First Law of Thermodynamics');
    expect(headings).toContain('CARNOT CYCLE AND EFFICIENCY');
  });

  it('generates valid PDF and DOCX exports for Student Smart & Series Notes', async () => {
    const notes = SmartNotesSchema.parse({
      title: 'Photosynthesis Notes',
      studyMode: 'revision',
      conciseSummary: 'Plants convert light energy into chemical glucose and release oxygen.',
      detailedNotes: '# Light Reactions\nChlorophyll absorbs photons to produce ATP and NADPH.',
      definitions: [{ term: 'Stroma', definition: 'Fluid-filled chloroplast region hosting the Calvin cycle.' }],
      examples: [{ title: 'CO2 fixation', explanation: 'RuBisCO fixes CO2 into 3-PGA.' }],
      comparisonTable: { headers: ['Stage', 'Location'], rows: [['Light Reaction', 'Thylakoid'], ['Calvin Cycle', 'Stroma']] },
      seriesParts: [
        {
          partNumber: 1,
          heading: 'Light Absorption',
          summary: 'Photon capture energizes electrons in Photosystem II.',
          connectionToNext: 'Supplies ATP and NADPH for carbon fixation.',
          keyPoints: ['Photolysis of water', 'Oxygen byproduct'],
        },
        {
          partNumber: 2,
          heading: 'Calvin Cycle',
          summary: 'Fixes CO2 into G3P sugars inside the stroma.',
          connectionToNext: 'Regenerates RuBP to continue carbon assimilation.',
          keyPoints: ['Carbon fixation', 'Sugar synthesis'],
        },
      ],
      mindMap: {
        id: 'root',
        label: 'Photosynthesis',
        summary: 'Solar energy conversion',
        children: [{ id: 'n1', label: 'Light Stage', summary: 'Thylakoid ATP/NADPH' }],
      },
      sources: [],
    });

    const pdf = await makeNotesPdf(notes);
    expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
    const docxZip = await JSZip.loadAsync(await makeNotesDocx(notes));
    const docXml = await docxZip.file('word/document.xml')!.async('string');
    expect(docXml).toContain('Photosynthesis Notes');
    expect(docXml).toContain('Light Absorption');
  });

  it('generates valid PDF and DOCX exports for Teacher Assessments with answer keys', async () => {
    const assessment = TeacherAssessmentSchema.parse({
      title: 'Motion Chapter Test',
      difficulty: 'mixed',
      totalMarks: 3,
      questions: [
        {
          id: 'q1',
          type: 'mcq',
          difficulty: 'easy',
          question: 'What is the SI unit of acceleration?',
          choices: ['m/s', 'm/s^2', 'N', 'J'],
          answerIndex: 1,
          answerText: 'm/s^2',
          explanation: 'Acceleration is rate of change of velocity.',
          concept: 'Kinematics',
          marks: 1,
        },
        {
          id: 'q2',
          type: 'short_answer',
          difficulty: 'moderate',
          question: 'State Newton’s second law of motion.',
          answerText: 'F = ma',
          explanation: 'Net force equals mass times acceleration.',
          concept: 'Dynamics',
          marks: 2,
        },
      ],
    });

    const pdf = await makeAssessmentPdf(assessment);
    expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
    const docxZip = await JSZip.loadAsync(await makeAssessmentDocx(assessment));
    const docXml = await docxZip.file('word/document.xml')!.async('string');
    expect(docXml).toContain('Motion Chapter Test');
    expect(docXml).toContain('Answer Key');
  });

  it('rejects client-supplied difficulty or intensity in /api/student/quiz and serves /api/health', async () => {
    const server = await new Promise<ReturnType<typeof app.listen>>(resolve => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });
    try {
      const addr = server.address() as { port: number };
      const base = `http://127.0.0.1:${addr.port}`;

      const healthRes = await fetch(`${base}/api/health`);
      expect(healthRes.status).toBe(200);
      const health = (await healthRes.json()) as { success: boolean; data: { ok: boolean }; error: null };
      expect(health.success).toBe(true);
      expect(health.data.ok).toBe(true);

      const quizRes = await fetch(`${base}/api/student/quiz`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ topic: 'Cell Biology', studyMode: 'first_time', difficulty: 'hard' }),
      });
      expect(quizRes.status).toBe(400);
      const errBody = (await quizRes.json()) as { success: boolean; data: null; error: { message: string; code: string } };
      expect(errBody.success).toBe(false);
      expect(errBody.error.message).toContain('automatically');

      const capsRes = await fetch(`${base}/api/voice/capabilities`);
      expect(capsRes.status).toBe(200);
      const caps = (await capsRes.json()) as { success: boolean; data: { tts: { provider: string } } };
      expect(['elevenlabs', 'browser']).toContain(caps.data.tts.provider);
    } finally {
      await new Promise(resolve => server.close(() => resolve(undefined)));
    }
  });

  it('grades only the server-stored quiz answer key and consumes a quiz session once', async () => {
    const quiz = StudentQuizSchema.parse({
      title: 'Cell Biology',
      studyMode: 'first_time',
      derivedDifficulty: 'balanced',
      rationale: 'A balanced check.',
      questions: ['q1', 'q2', 'q3'].map((id, index) => ({
        id,
        type: 'mcq',
        difficulty: 'easy',
        question: `Question ${index + 1}`,
        choices: ['A', 'B', 'C', 'D'],
        answerIndex: index,
        answerText: String.fromCharCode(65 + index),
        explanation: 'Server-side answer explanation.',
        concept: `Concept ${index + 1}`,
        marks: 1,
      })),
    });
    const quizId = randomUUID();
    createStudentQuizSession({
      id: quizId,
      topic: quiz.title,
      studyMode: quiz.studyMode,
      derivedDifficulty: quiz.derivedDifficulty,
      quizJson: JSON.stringify(quiz),
      createdAt: new Date().toISOString(),
    });
    const server = await new Promise<ReturnType<typeof app.listen>>(resolve => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });
    try {
      const base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
      const incomplete = await fetch(`${base}/api/student/quiz/grade`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ quizId, answers: { q1: 0 } }),
      });
      expect(incomplete.status).toBe(400);

      const response = await fetch(`${base}/api/student/quiz/grade`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          quizId,
          answers: { q1: 0, q2: 0, q3: 0 },
          questions: quiz.questions.map(question => ({ ...question, answerIndex: 0 })),
        }),
      });
      expect(response.status).toBe(200);
      const result = (await response.json() as { success: boolean; data: { score: number; total: number; breakdown: Array<{ correctIndex: number }> } }).data;
      expect(result.score).toBe(1);
      expect(result.total).toBe(3);
      expect(result.breakdown.map(item => item.correctIndex)).toEqual([0, 1, 2]);

      const progress = await fetch(`${base}/api/student/progress`);
      expect(progress.status).toBe(200);
      expect(await progress.json()).toMatchObject({
        success: true,
        data: {
          quizzes: [{ topic: 'Cell Biology', score: 1, total: 3, evidenceType: 'quiz' }],
        },
        error: null,
      });

      const retry = await fetch(`${base}/api/student/quiz/grade`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ quizId, answers: { q1: 0, q2: 0, q3: 0 } }),
      });
      expect(retry.status).toBe(404);
    } finally {
      await new Promise(resolve => server.close(() => resolve(undefined)));
    }
  });

  it('does not use a material owned by a different user for Student Smart Notes', async () => {
    const projectId = createDraftProject('Private material', 'owner-a');
    const materialId = randomUUID();
    db.prepare('INSERT INTO materials (id,project_id,original_name,stored_name,mime_type,byte_size,extracted_text,extraction_method,page_count,created_at) VALUES (?,?,?,?,?,?,?,?,?,?)')
      .run(materialId, projectId, 'private.txt', 'private.txt', 'text/plain', 10, 'Private chapter content', 'test fixture', 1, new Date().toISOString());
    setMaterialOwner(materialId, 'owner-a');
    const server = await new Promise<ReturnType<typeof app.listen>>(resolve => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });
    try {
      const base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
      const response = await fetch(`${base}/api/student/notes`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ materialIds: [materialId] }),
      });
      expect(response.status).toBe(404);
      expect(await response.json()).toMatchObject({
        success: false,
        data: null,
        error: { message: 'One or more selected materials are unavailable.' },
      });
    } finally {
      db.prepare('DELETE FROM projects WHERE id=?').run(projectId);
      await new Promise(resolve => server.close(() => resolve(undefined)));
    }
  });
});
