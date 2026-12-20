import { z } from 'zod';

export const OrchestrationIntentSchema = z.object({
  intent: z.enum([
    'explain_concept',
    'generate_notes',
    'generate_series_notes',
    'generate_mindmap',
    'generate_animation',
    'generate_short_film',
    'generate_presentation',
    'export_presentation',
    'generate_simulation',
    'generate_3d_experience',
    'visualize_problem',
    'generate_diagram',
    'start_voice_session',
    'ask_doubt',
    'generate_quiz',
    'evaluate_blurting',
    'find_research',
    'find_videos',
    'modify_previous_output',
    'export_document',
  ]),
  topic: z.string().max(180).nullable(),
  subject: z.string().max(100).nullable(),
  grade: z.string().max(40).nullable(),
  provider: z.string().max(40).nullable().default(null),
  contextSource: z.enum(['latest_message', 'active_learning_session', 'uploaded_material', 'previous_output', 'unclear']),
  outputType: z.enum(['text', 'notes', 'mindmap', 'animation', 'video', 'presentation', 'simulation', '3d', 'diagram', 'voice', 'quiz', 'research', 'document', 'none']),
  parameters: z.object({
    durationMinutes: z.number().int().min(1).max(10).optional(),
    slideCount: z.number().int().min(3).max(24).optional(),
    target: z.string().max(180).optional(),
    detail: z.string().max(180).optional(),
    format: z.enum(['pdf', 'docx', 'pptx']).optional(),
  }),
  requiredCapabilities: z.array(z.enum([
    'text_generation',
    'reasoning',
    'image_understanding',
    'speech_to_text',
    'text_to_speech',
    'video_rendering',
    'presentation_generation',
    'simulation_generation',
    'three_d_scene_generation',
  ])).max(4),
  confidence: z.number().min(0).max(1),
  requiresClarification: z.boolean(),
  clarificationQuestion: z.string().max(240).nullable(),
});

export type OrchestrationIntent = z.infer<typeof OrchestrationIntentSchema>;

const SessionTurnSchema = z.object({
  role: z.enum(['student', 'studystein']),
  text: z.string().max(700),
});

const GeneratedOutputSchema = z.object({
  id: z.string().max(120),
  kind: z.string().max(40),
  title: z.string().max(180),
  projectId: z.string().uuid().optional(),
  createdAt: z.string().datetime(),
});

export const LearningMemorySchema = z.object({
  topic: z.string().max(180).default(''),
  subject: z.string().max(100).default(''),
  grade: z.string().max(40).default(''),
  currentModule: z.string().max(40).default(''),
  currentTask: z.string().max(60).default(''),
  summary: z.string().max(1200).default(''),
  importantConcepts: z.array(z.string().max(120)).max(12).default([]),
  recentQuestions: z.array(z.string().max(700)).max(8).default([]),
  recentTurns: z.array(SessionTurnSchema).max(8).default([]),
  userCorrections: z.array(z.string().max(500)).max(6).default([]),
  generatedOutputs: z.array(GeneratedOutputSchema).max(12).default([]),
  updatedAt: z.string().datetime().optional(),
});

export type LearningMemory = z.infer<typeof LearningMemorySchema>;

export const OrchestrationRequestSchema = z.object({
  sessionId: z.string().uuid(),
  message: z.string().trim().min(2).max(1200),
  topic: z.string().trim().max(180).optional(),
  subject: z.string().trim().max(100).optional(),
  grade: z.string().trim().max(40).optional(),
  currentModule: z.string().trim().max(40).optional(),
  sourceText: z.string().max(30000).optional(),
});

export function createLearningMemory(): LearningMemory {
  return LearningMemorySchema.parse({});
}

export function redactPersonalData(text: string): string {
  return text
    .replace(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi, '[email removed]')
    .replace(/\b(?:\+?\d[\d\s().-]{7,}\d)\b/g, '[phone number removed]')
    .replace(/\bmy name is\s+[A-Z][a-z]+(?:\s+[A-Z][a-z]+){0,2}\b/gi, 'my name is [student name]')
    .replace(/\bmy address is\s+[^.!?\n]+/gi, 'my address is [address removed]')
}

function protectPersonalData(text: string): string {
  return redactPersonalData(text)
    .slice(0, 700);
}

export function updateLearningMemory(
  current: LearningMemory,
  input: z.infer<typeof OrchestrationRequestSchema>,
  intent: OrchestrationIntent,
  output?: { id: string; kind: string; title: string; projectId?: string },
  now = new Date(),
): LearningMemory {
  const message = protectPersonalData(input.message);
  const recentTurns = [...current.recentTurns, { role: 'student' as const, text: message }].slice(-8);
  const recentQuestions = /[?]|why|how|what|explain|show|tell me/i.test(message)
    ? [...current.recentQuestions, message].slice(-8)
    : current.recentQuestions;
  const isCorrection = /^(actually|correction|i meant|that's wrong|that is wrong|no,)/i.test(message);
  const userCorrections = isCorrection
    ? [...current.userCorrections, message].slice(-6)
    : current.userCorrections;
  const topic = intent.topic || input.topic || current.topic;
  const subject = intent.subject || input.subject || current.subject;
  const grade = intent.grade || input.grade || current.grade;
  const generatedOutputs = output
    ? [...current.generatedOutputs, { ...output, createdAt: now.toISOString() }].slice(-12)
    : current.generatedOutputs;
  const importantConcepts = Array.from(new Set([
    ...current.importantConcepts,
    ...(topic ? [topic] : []),
  ])).slice(-12);
  const summary = [
    topic ? `Topic: ${topic}.` : '',
    subject ? `Subject: ${subject}.` : '',
    grade ? `Grade: ${grade}.` : '',
    generatedOutputs.length ? `Recent outputs: ${generatedOutputs.slice(-4).map(item => item.title).join('; ')}.` : '',
    userCorrections.length ? `Latest correction: ${userCorrections.at(-1)}.` : '',
  ].filter(Boolean).join(' ').slice(0, 1200);
  return LearningMemorySchema.parse({
    ...current,
    topic,
    subject,
    grade,
    currentModule: input.currentModule || current.currentModule,
    currentTask: intent.intent,
    summary,
    importantConcepts,
    recentQuestions,
    recentTurns,
    userCorrections,
    generatedOutputs,
    updatedAt: now.toISOString(),
  });
}

export function appendTutorTurn(memory: LearningMemory, text: string, now = new Date()): LearningMemory {
  const safeText = protectPersonalData(text).slice(0, 700);
  return LearningMemorySchema.parse({
    ...memory,
    recentTurns: [...memory.recentTurns, { role: 'studystein', text: safeText }].slice(-8),
    updatedAt: now.toISOString(),
  });
}

export const orchestrationCapabilities = {
  text_generation: { providers: ['groq', 'gemini', 'openrouter', 'mistral', 'nvidia', 'huggingface', 'cohere'], implemented: true },
  reasoning: { providers: ['gemini', 'groq', 'openrouter', 'mistral', 'nvidia', 'huggingface', 'cohere'], implemented: true },
  image_understanding: { providers: [], implemented: false },
  speech_to_text: { providers: ['deepgram', 'groq-whisper', 'browser'], implemented: true },
  text_to_speech: { providers: ['elevenlabs', 'browser'], implemented: true },
  video_rendering: { providers: ['local-ffmpeg'], implemented: true, narrated: false, vercel: false },
  presentation_generation: { providers: ['pptxgenjs'], implemented: true, editable: true },
  simulation_generation: { providers: ['gemini'], implemented: true, renderer: 'allowlisted deterministic equations' },
  three_d_scene_generation: { providers: ['gemini'], implemented: true, renderer: 'allow-listed Three.js primitives' },
} as const;
