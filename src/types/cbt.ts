export type SubjectCode = 'TT' | 'ES' | 'WCS' | 'ED';

export const SUBJECT_META: Record<
  SubjectCode,
  {
    code: SubjectCode;
    nameEn: string;
    nameGu: string;
    shortName: string;
  }
> = {
  TT: {
    code: 'TT',
    nameEn: 'Trade Theory',
    nameGu: 'ટ્રેડ થીયરી',
    shortName: 'Trade Theory',
  },
  ES: {
    code: 'ES',
    nameEn: 'Employability Skills',
    nameGu: 'એમ્પ્લોયેબિલિટી સ્કિલ્સ',
    shortName: 'Employability',
  },
  WCS: {
    code: 'WCS',
    nameEn: 'Workshop Calculation & Science',
    nameGu: 'વર્કશોપ કેલ્ક્યુલેશન અને સાયન્સ',
    shortName: 'WCS',
  },
  ED: {
    code: 'ED',
    nameEn: 'Engineering Drawing',
    nameGu: 'એન્જિનિયરિંગ ડ્રોઈંગ',
    shortName: 'Eng. Drawing',
  },
};

export const SUBJECT_CODES: SubjectCode[] = ['TT', 'ES', 'WCS', 'ED'];

export type LanguageMode = 'both' | 'gu' | 'en';
export type ExamMode = 'exam' | 'practice';
export type QuestionOrder = 'random' | 'sequential';
export type TimerMode = 'auto' | 'custom' | 'unlimited';
export type ThemeMode = 'light' | 'dark';

export interface QuestionOption {
  textEn: string;
  textGu: string;
  imageKey?: string;
}

export interface Question {
  uid: string; // `${subject}::${qid}`
  subject: SubjectCode;
  qid: string; // Original Question ID preserved verbatim
  questionEn: string;
  questionGu: string;
  options: [QuestionOption, QuestionOption, QuestionOption, QuestionOption];
  correctOptionIndex: 0 | 1 | 2 | 3;
  questionImageKey?: string;
  paperId?: string;
  paperTitle?: string;
  sourceFile?: string;
  importedAt: number;
}

export interface FigureAsset {
  key: string; // Normalized key / filename
  subject?: SubjectCode;
  filename: string;
  mimeType: string;
  dataUrl: string;
  updatedAt: number;
}

export interface PreviousPaperMeta {
  id: string;
  title: string;
  year?: string;
  shift?: string;
  subjects: SubjectCode[];
  questionCount: number;
  importedAt: number;
}

export interface MockPatternConfig {
  counts: Record<SubjectCode, number>;
  durationMinutes: number;
  marksPerCorrect: number;
  negativeMarking: number;
}

export const DEFAULT_MOCK_PATTERN: MockPatternConfig = {
  counts: {
    TT: 38,
    WCS: 6,
    ED: 6,
    ES: 25,
  },
  durationMinutes: 120,
  marksPerCorrect: 2,
  negativeMarking: 0,
};

export interface ExamConfig {
  title: string;
  type: 'subject' | 'mock' | 'custom' | 'paper' | 'wrong';
  subjects: SubjectCode[];
  questionCount: number;
  order: QuestionOrder;
  shuffleOptions: boolean;
  timerMode: TimerMode;
  durationSeconds: number; // 0 if unlimited
  languageMode: LanguageMode;
  examMode: ExamMode;
  marksPerCorrect: number;
  paperId?: string;
  removeWrongOnCorrect?: boolean;
}

export interface ExamQuestionItem {
  uid: string;
  subject: SubjectCode;
  qid: string;
  optionOrder: [number, number, number, number]; // maps displayed index 0..3 -> original option index 0..3
  selectedOriginalIndex: 0 | 1 | 2 | 3 | null;
  visited: boolean;
  markedForReview: boolean;
}

export interface ExamSession {
  id: string;
  config: ExamConfig;
  items: ExamQuestionItem[];
  currentIndex: number;
  remainingSeconds: number; // counts down if durationSeconds > 0
  elapsedSeconds: number;
  startedAt: number;
  lastSavedAt: number;
  status: 'in_progress' | 'submitted';
}

export interface SubjectPerformance {
  subject: SubjectCode;
  total: number;
  attempted: number;
  correct: number;
  wrong: number;
  unattempted: number;
  obtainedMarks: number;
  totalMarks: number;
  percentage: number;
}

export interface ExamResult {
  id: string;
  title: string;
  type: ExamConfig['type'];
  examMode: ExamMode;
  languageMode: LanguageMode;
  completedAt: number;
  timeTakenSeconds: number;
  totalQuestions: number;
  attempted: number;
  unattempted: number;
  correct: number;
  wrong: number;
  marksPerCorrect: number;
  obtainedMarks: number;
  totalMarks: number;
  percentage: number;
  subjectPerformance: SubjectPerformance[];
  items: ExamQuestionItem[];
}

export interface WrongQuestionRecord {
  uid: string;
  subject: SubjectCode;
  qid: string;
  wrongCount: number;
  lastWrongAt: number;
}

export interface ImportSummary {
  fileName: string;
  imported: number;
  updated: number;
  duplicate: number;
  missing: number;
  rejected: number;
  figuresImported: number;
  figuresLinked: number;
  errors: string[];
  timestamp: number;
}

export interface QuestionBankManifest {
  version: string;
  updatedAt: string;
  notes: string;
  expectedSourceFiles: string[];
}

export interface AppSettings {
  theme: ThemeMode;
  defaultLanguage: LanguageMode;
  gujaratiFontSize: 'normal' | 'large' | 'xlarge';
  mockPattern: MockPatternConfig;
  bankVersion: string;
}

export const DEFAULT_SETTINGS: AppSettings = {
  theme: 'light',
  defaultLanguage: 'both',
  gujaratiFontSize: 'large',
  mockPattern: DEFAULT_MOCK_PATTERN,
  bankVersion: '1.0.0-empty',
};

export type AppScreen =
  | { name: 'home' }
  | { name: 'subject'; subject: SubjectCode }
  | { name: 'mock' }
  | { name: 'custom' }
  | { name: 'papers' }
  | { name: 'wrong' }
  | { name: 'history' }
  | { name: 'settings' }
  | { name: 'exam'; sessionId: string }
  | { name: 'result'; resultId: string }
  | { name: 'review'; resultId: string; filter: 'all' | 'wrong' | 'correct' | 'unattempted' };
