import { z } from 'zod';

export const LessonSchema = z.object({
  title: z.string().min(1).max(160),
  overview: z.string().min(1).max(2400),
  keyConcepts: z.array(z.object({ term: z.string().min(1), explanation: z.string().min(1), source: z.string().optional() })).min(1).max(16),
  slides: z.array(z.object({ title: z.string().min(1).max(140), bullets: z.array(z.string().min(1)).min(1).max(7), visual: z.string().optional(), speakerNotes: z.string().optional() })).min(3).max(24),
  scenes: z.array(z.object({ title: z.string().min(1).max(140), narration: z.string().min(1).max(1200), visual: z.string().min(1).max(500) })).min(2).max(12),
  quiz: z.array(z.object({ question: z.string(), choices: z.array(z.string()).min(2).max(5), answerIndex: z.number().int().min(0).max(4), explanation: z.string() })).min(1).max(15),
  sources: z.array(z.object({ label: z.string(), page: z.number().int().positive().optional() })).default([]),
});
export type Lesson = z.infer<typeof LessonSchema>;

export const outputFormats = ['pptx', 'animated-pptx', 'pdf', 'docx', 'mp4', 'interactive-zip'] as const;
export type OutputFormat = typeof outputFormats[number];

export interface CreateInput {
  topic?: string;
  subject?: string;
  grade?: string;
  curriculum?: string;
  prompt: string;
  materialIds: string[];
  pastedText?: string;
  outputs: OutputFormat[];
}

export const MindMapNodeSchema: z.ZodType<{
  id: string;
  label: string;
  summary: string;
  children?: Array<{ id: string; label: string; summary: string; children?: unknown[] }>;
}> = z.lazy(() =>
  z.object({
    id: z.string().min(1),
    label: z.string().min(1).max(120),
    summary: z.string().min(1).max(400),
    children: z.array(MindMapNodeSchema).max(8).optional(),
  }),
);

export const SmartNotesSchema = z.object({
  title: z.string().min(1).max(180),
  studyMode: z.enum(['first_time', 'revision']),
  conciseSummary: z.string().min(1).max(2500),
  detailedNotes: z.string().min(1).max(8000),
  definitions: z.array(z.object({ term: z.string().min(1), definition: z.string().min(1) })).min(1).max(16),
  examples: z.array(z.object({ title: z.string().min(1), explanation: z.string().min(1) })).min(1).max(10),
  comparisonTable: z.object({
    headers: z.array(z.string()).min(2).max(5),
    rows: z.array(z.array(z.string())).min(1).max(10),
  }).optional(),
  seriesParts: z.array(z.object({
    partNumber: z.number().int().positive(),
    heading: z.string().min(1),
    summary: z.string().min(1),
    connectionToNext: z.string().min(1),
    keyPoints: z.array(z.string().min(1)).min(1).max(6),
  })).min(2).max(8),
  mindMap: MindMapNodeSchema,
  sources: z.array(z.object({ label: z.string(), page: z.number().int().positive().optional() })).default([]),
});
export type SmartNotes = z.infer<typeof SmartNotesSchema>;

export const AssessmentQuestionSchema = z.object({
  id: z.string().min(1),
  type: z.enum(['mcq', 'assertion_reason', 'conceptual', 'application', 'short_answer']),
  difficulty: z.enum(['easy', 'moderate', 'difficult']),
  question: z.string().min(1),
  choices: z.array(z.string()).optional(),
  answerIndex: z.number().int().min(0).max(4).optional(),
  answerText: z.string().min(1),
  explanation: z.string().min(1),
  concept: z.string().min(1),
  marks: z.number().int().min(1).max(10).default(1),
});
export type AssessmentQuestion = z.infer<typeof AssessmentQuestionSchema>;

export const StudentQuizSchema = z.object({
  title: z.string().min(1),
  studyMode: z.enum(['first_time', 'revision']),
  derivedDifficulty: z.enum(['foundational', 'balanced', 'challenging']),
  rationale: z.string().min(1),
  questions: z.array(AssessmentQuestionSchema).min(3).max(12),
}).superRefine((quiz, ctx) => {
  const ids = new Set<string>();
  quiz.questions.forEach((question, index) => {
    if (ids.has(question.id)) {
      ctx.addIssue({ code: 'custom', path: ['questions', index, 'id'], message: 'Question IDs must be unique.' });
    }
    ids.add(question.id);
    if (
      question.choices?.length !== 4 ||
      !Number.isInteger(question.answerIndex) ||
      question.answerIndex === undefined ||
      question.answerIndex < 0 ||
      question.answerIndex >= 4
    ) {
      ctx.addIssue({ code: 'custom', path: ['questions', index], message: 'Student quiz questions require four choices and one valid answer index.' });
    }
  });
});
export type StudentQuiz = z.infer<typeof StudentQuizSchema>;

export const TeacherAssessmentSchema = z.object({
  title: z.string().min(1),
  difficulty: z.enum(['easy', 'moderate', 'difficult', 'mixed']),
  totalMarks: z.number().int().positive(),
  questions: z.array(AssessmentQuestionSchema).min(1).max(30),
});
export type TeacherAssessment = z.infer<typeof TeacherAssessmentSchema>;

export const BlurtingEvaluationSchema = z.object({
  coverageScore: z.number().min(0).max(100),
  conceptualSummary: z.string().min(1),
  rememberedIdeas: z.array(z.string()).default([]),
  missingIdeas: z.array(z.string()).default([]),
  misunderstandings: z.array(z.object({
    claim: z.string(),
    correction: z.string(),
  })).default([]),
  conceptConnections: z.string().min(1),
  sectionsToRevisit: z.array(z.string()).default([]),
  feedback: z.string().min(1),
});
export type BlurtingEvaluation = z.infer<typeof BlurtingEvaluationSchema>;

export const AnimationPlanSchema = z.object({
  title: z.string().min(1),
  subject: z.string().min(1),
  visualDomain: z.enum(['physics', 'chemistry', 'biology', 'math', 'astronomy', 'history', 'geography', 'technology', 'general']),
  summary: z.string().min(1),
  limitationsNote: z.string().min(1),
  scenes: z.array(z.object({
    id: z.string().min(1),
    title: z.string().min(1),
    durationSec: z.number().min(3).max(25).default(6),
    narration: z.string().min(1),
    subtitle: z.string().min(1),
    visualCaption: z.string().min(1),
    elements: z.array(z.string().trim().min(1).max(180)).min(1).max(8),
    mathExpression: z.string().optional(),
    timelineYear: z.string().optional(),
  })).min(2).max(8),
});
export type AnimationPlan = z.infer<typeof AnimationPlanSchema>;
