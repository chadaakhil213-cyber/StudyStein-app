import { z } from 'zod';

export const LessonSchema = z.object({
  title: z.string().min(1).max(160),
  overview: z.string().min(1).max(2400),
  keyConcepts: z.array(z.object({ term: z.string().min(1), explanation: z.string().min(1), source: z.string().optional() })).min(1).max(16),
  slides: z.array(z.object({ title: z.string().min(1).max(140), bullets: z.array(z.string().min(1)).min(1).max(7), visual: z.string().optional(), speakerNotes: z.string().optional() })).min(3).max(24),
  scenes: z.array(z.object({ title: z.string().min(1).max(140), narration: z.string().min(1).max(1200), visual: z.string().min(1).max(500) })).min(2).max(12),
  quiz: z.array(z.object({ question: z.string(), choices: z.array(z.string()).min(2).max(5), answerIndex: z.number().int().min(0).max(4), explanation: z.string() })).min(1).max(8),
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
