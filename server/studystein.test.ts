import { afterEach, describe, expect, it } from 'vitest';
import JSZip from 'jszip';
import { app } from './app.js';
import { providerStatus } from './ai.js';
import { extractHeadings } from './extract.js';
import { makeAssessmentDocx, makeAssessmentPdf, makeNotesDocx, makeNotesPdf } from './exports.js';
import { SmartNotesSchema, TeacherAssessmentSchema } from './types.js';

const trackedEnv = [
  'GEMINI_API_KEY',
  'GROQ_API_KEY',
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
  for (const [k, v] of Object.entries(savedEnv)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
});

describe('StudyStein platform APIs, schemas, and security checks', () => {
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
      const health = (await healthRes.json()) as { ok: boolean };
      expect(health.ok).toBe(true);

      const quizRes = await fetch(`${base}/api/student/quiz`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ topic: 'Cell Biology', studyMode: 'first_time', difficulty: 'hard' }),
      });
      expect(quizRes.status).toBe(400);
      const errBody = (await quizRes.json()) as { error: string };
      expect(errBody.error).toContain('automatically');

      const capsRes = await fetch(`${base}/api/voice/capabilities`);
      expect(capsRes.status).toBe(200);
      const caps = (await capsRes.json()) as { tts: { provider: string } };
      expect(['elevenlabs', 'browser']).toContain(caps.tts.provider);
    } finally {
      await new Promise(resolve => server.close(() => resolve(undefined)));
    }
  });
});
