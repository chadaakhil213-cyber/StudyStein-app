export type WorkspaceRole = 'student' | 'teacher' | 'admin';
export type Format = 'pptx' | 'animated-pptx' | 'pdf' | 'docx' | 'mp4' | 'interactive-zip';

export interface Lesson {
  title: string;
  overview: string;
  keyConcepts: { term: string; explanation: string; source?: string }[];
  slides: { title: string; bullets: string[]; visual?: string; speakerNotes?: string }[];
  scenes: { title: string; narration: string; visual: string }[];
  quiz: { question: string; choices: string[]; answerIndex: number; explanation: string }[];
  sources: { label: string; page?: number }[];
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
  headings?: string[];
}

export interface ExportItem {
  id: string;
  fileName?: string;
  file_name?: string;
  format: string;
  status: string;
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
  workspace_type?: 'student' | 'teacher';
  status?: string;
  updatedAt?: string;
  updated_at?: string;
  created_at?: string;
}

export interface MindMapNode {
  id: string;
  label: string;
  summary: string;
  children?: MindMapNode[];
}

export interface SmartNotes {
  title: string;
  studyMode: 'first_time' | 'revision';
  conciseSummary: string;
  detailedNotes: string;
  definitions: { term: string; definition: string }[];
  examples: { title: string; explanation: string }[];
  comparisonTable?: { headers: string[]; rows: string[][] };
  seriesParts: {
    partNumber: number;
    heading: string;
    summary: string;
    connectionToNext: string;
    keyPoints: string[];
  }[];
  mindMap: MindMapNode;
  sources: { label: string; page?: number }[];
}

export interface AssessmentQuestion {
  id: string;
  type: 'mcq' | 'assertion_reason' | 'conceptual' | 'application' | 'short_answer';
  difficulty: 'easy' | 'moderate' | 'difficult';
  question: string;
  choices?: string[];
  answerIndex?: number;
  answerText: string;
  explanation: string;
  concept: string;
  marks: number;
}

export interface StudentQuiz {
  title: string;
  studyMode: 'first_time' | 'revision';
  derivedDifficulty: 'foundational' | 'balanced' | 'challenging';
  rationale: string;
  questions: AssessmentQuestion[];
}

interface SimulationSpecBase {
  title: string;
  topic: string;
  subject: string;
  grade: string;
  explanation: string;
  limitationsNote: string;
}

export type SimulationSpec =
  | (SimulationSpecBase & { model: 'pendulum'; parameters: { initialAngleDeg: number; lengthM: number; gravityMps2: number } })
  | (SimulationSpecBase & { model: 'projectile'; parameters: { initialSpeedMps: number; launchAngleDeg: number; gravityMps2: number } })
  | (SimulationSpecBase & { model: 'wave'; parameters: { amplitudeM: number; frequencyHz: number; wavelengthM: number } })
  | (SimulationSpecBase & { model: 'force'; parameters: { massKg: number; forceN: number; initialVelocityMps: number } })
  | (SimulationSpecBase & { model: 'circuit'; parameters: { voltageV: number; resistanceOhm: number } });

export interface ExplorerComponent {
  id: string;
  name: string;
  function: string;
  parentId?: string;
  geometry: 'box' | 'sphere' | 'cylinder' | 'cone' | 'torus';
  position: [number, number, number];
  dimensions: [number, number, number];
  explodeDirection: [number, number, number];
  color: 'navy' | 'blue' | 'indigo' | 'gold' | 'red' | 'green' | 'slate';
}

export interface ExplorerScene {
  title: string;
  topic: string;
  components: ExplorerComponent[];
  accuracyNote: string;
}

export interface TeacherAssessment {
  title: string;
  difficulty: 'easy' | 'moderate' | 'difficult' | 'mixed';
  totalMarks: number;
  questions: AssessmentQuestion[];
}

export interface BlurtingEvaluation {
  coverageScore: number;
  conceptualSummary: string;
  rememberedIdeas: string[];
  missingIdeas: string[];
  misunderstandings: { claim: string; correction: string }[];
  conceptConnections: string;
  sectionsToRevisit: string[];
  feedback: string;
}

export interface AnimationPlan {
  title: string;
  subject: string;
  visualDomain: 'physics' | 'chemistry' | 'biology' | 'math' | 'astronomy' | 'history' | 'geography' | 'technology' | 'general';
  summary: string;
  limitationsNote: string;
  scenes: {
    id: string;
    title: string;
    durationSec: number;
    narration: string;
    subtitle: string;
    visualCaption: string;
    elements: string[];
    mathExpression?: string;
    timelineYear?: string;
  }[];
}

export interface YoutubeVideo {
  id: string;
  title: string;
  channel: string;
  description: string;
  thumbnail?: string;
  url: string;
  duration?: string;
}

export interface OpenAlexPaper {
  id: string;
  title: string;
  year?: number;
  authors: string[];
  venue?: string;
  citedByCount: number;
  openAccessUrl?: string;
  doiUrl?: string;
  abstractSnippet?: string;
}

export interface VoiceCapabilities {
  tts: {
    provider: 'elevenlabs' | 'browser';
    supportsAudioDownload: boolean;
    supportsStyleControl: boolean;
    supportsStabilityControl: boolean;
    supportsSpeedControl: boolean;
    supportsPauseTags: boolean;
    voices: Array<{
      id: string;
      name: string;
      language?: string;
      accent?: string;
      category?: string;
      previewUrl?: string;
      provider: 'elevenlabs' | 'browser';
    }>;
  };
  stt: {
    deepgram: boolean;
    groqWhisper: boolean;
    browserSpeechRecognition: boolean;
  };
}
