export type Format = 'pptx' | 'animated-pptx' | 'pdf' | 'docx' | 'mp4' | 'interactive-zip';

export interface KeyConcept {
  term: string;
  explanation: string;
  source?: string;
}

export interface LessonSlide {
  title: string;
  bullets: string[];
  visual?: string;
  speakerNotes?: string;
}

export interface LessonScene {
  title: string;
  narration: string;
  visual: string;
}

export interface QuizQuestion {
  question: string;
  choices: string[];
  answerIndex: number;
  explanation: string;
}

export interface LessonSource {
  label: string;
  page?: number;
}

export interface Lesson {
  title: string;
  overview: string;
  keyConcepts: KeyConcept[];
  slides: LessonSlide[];
  scenes: LessonScene[];
  quiz: QuizQuestion[];
  sources: LessonSource[];
}

export interface Material {
  id: string;
  name?: string;
  original_name?: string;
  bytes?: number;
  byte_size?: number;
  text?: string;
  extracted_text?: string;
  characters?: number;
  pages?: number;
  page_count?: number;
  method?: string;
  extraction_method?: string;
}

export interface ExportItem {
  id?: string;
  fileName?: string;
  file_name?: string;
  format: string;
  status: 'complete' | 'failed' | 'processing' | string;
  bytes?: number;
  byte_size?: number;
  error?: string;
  downloadUrl?: string;
  project_id?: string;
  created_at?: string;
  completed_at?: string;
}

export interface Project {
  id: string;
  title: string;
  grade?: string;
  subject?: string;
  curriculum?: string;
  prompt?: string;
  status?: string;
  updatedAt?: string;
  updated_at?: string;
  created_at?: string;
}

export interface VideoResult {
  id: string;
  title: string;
  channel: string;
  description: string;
  thumbnail?: string;
  url: string;
  publishedAt?: string;
}

export type AppView = 'create' | 'projects' | 'exports' | 'settings';
export type LessonTab = 'preview' | 'edit' | 'tutor';
