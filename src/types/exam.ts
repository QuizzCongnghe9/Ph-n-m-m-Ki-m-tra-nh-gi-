export type SectionType = 'mcq' | 'true_false' | 'short_answer' | 'essay';

export type ExamDiagramType =
  | 'two_tangents_circle'
  | 'angle_bisector_70'
  | 'parallel_transversal_ab'
  | 'farm_pie_chart'
  | 'none';

export interface McqOption {
  label: 'A' | 'B' | 'C' | 'D';
  text: string;
}

export interface TrueFalseSubItem {
  key: 'a' | 'b' | 'c' | 'd';
  text: string;
  correctAnswer: boolean;
}

export interface ExamQuestion {
  id: string;
  number: number;
  type: SectionType;
  points: number;
  prompt: string;
  options?: McqOption[];
  correctOption?: 'A' | 'B' | 'C' | 'D';
  subItems?: TrueFalseSubItem[];
  correctAnswer?: string;
  solutionGuide?: string;
  diagramType?: ExamDiagramType;
}

export interface ExamSection {
  id: string;
  title: string;
  subtitle: string;
  type: SectionType;
  totalPoints: number;
  questions: ExamQuestion[];
}

export interface ExamData {
  id: string;
  authorId: string;
  title: string;
  school: string;
  examCode: string;
  variantCode?: string;
  baseExamCode?: string;
  schoolYear: string;
  subject: string;
  grade: string;
  className?: string;
  durationMinutes: number;
  isPublished: boolean;
  allowAiGeometryDraw?: boolean;
  sourceFileName?: string;
  sections: ExamSection[];
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface StudentProfile {
  uid: string;
  displayName: string;
  studentCode?: string;
  className?: string;
  schoolName?: string;
  role: 'student' | 'teacher';
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type StudentAnswersMap = Record<string, string>;

export type EssayReviewStatus = 'correct' | 'partial' | 'incorrect' | 'blank';

export interface EssayItemGrade {
  itemId: string;
  label: string;
  description?: string;
  maxPoints: number;
  score: number;
  redInkComment: string;
  aiReviewed?: boolean;
  status?: EssayReviewStatus;
}

export interface EssayQuestionGrade {
  questionId: string;
  questionNumber: number;
  maxPoints: number;
  score: number;
  redInkComment: string;
  items: EssayItemGrade[];
}

export type EssayGradingMap = Record<string, EssayQuestionGrade>;

export type EssayAttachmentKind = 'image' | 'pdf' | 'word';

export interface EssayAttachment {
  id: string;
  questionId: string;
  fileName: string;
  mimeType: string;
  kind: EssayAttachmentKind;
  sizeBytes: number;
  url: string;
  extractedText?: string;
  uploadedAt?: string;
}

export type EssayAttachmentsMap = Record<string, EssayAttachment[]>;

export interface ExamSubmission {
  id: string;
  studentUid: string;
  studentName: string;
  studentCode?: string;
  className?: string;
  examId: string;
  examTitle: string;
  variantCode?: string;
  answers: StudentAnswersMap;
  essayAttachments?: EssayAttachmentsMap;
  mcqScore: number;
  tfScore: number;
  shortScore: number;
  autoTotalScore: number;
  maxAutoScore: number;
  essayScore?: number;
  essayMaxScore: number;
  essayDetails?: EssayGradingMap;
  teacherFeedback?: string;
  durationSeconds: number;
  status: 'submitted' | 'graded';
  submittedAt?: unknown;
  updatedAt?: unknown;
}

export type CognitiveLevel = 'NB' | 'TH' | 'VD';

export interface LevelCounts {
  NB: number;
  TH: number;
  VD: number;
}

export interface MatrixSlotSpec {
  mcq: LevelCounts;
  true_false: LevelCounts;
  short_answer: LevelCounts;
  essay: LevelCounts;
}

export interface MatrixUnit {
  id: string;
  order: number;
  topicName: string;
  unitName: string;
  scorePercent: number;
  requirements: Partial<Record<CognitiveLevel, string>>;
  slots: MatrixSlotSpec;
  specReferences?: {
    mcq?: Partial<Record<CognitiveLevel, string[]>>;
    true_false?: Partial<Record<CognitiveLevel, string[]>>;
    short_answer?: Partial<Record<CognitiveLevel, string[]>>;
    essay?: Partial<Record<CognitiveLevel, string[]>>;
  };
}

export interface ExamMatrix {
  id: string;
  name: string;
  subject: string;
  grade: string;
  className?: string;
  semester: string;
  sourceFileName?: string;
  isDefault?: boolean;
  units: MatrixUnit[];
  createdAt?: string;
  updatedAt?: string;
}

export interface QuestionBankItem {
  id: string;
  matrixId: string;
  grade?: string;
  className?: string;
  topicName: string;
  unitId: string;
  unitName: string;
  questionType: SectionType;
  cognitiveLevel: CognitiveLevel;
  subItemLevels?: Partial<Record<'a' | 'b' | 'c' | 'd', CognitiveLevel>>;
  learningOutcome: string;
  specCode?: string;
  points: number;
  prompt: string;
  options?: McqOption[];
  correctOption?: 'A' | 'B' | 'C' | 'D';
  subItems?: TrueFalseSubItem[];
  correctAnswer?: string;
  solutionGuide?: string;
  diagramType?: ExamDiagramType;
  sourceExamTitle?: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface ExamRoom {
  id: string;
  classKey: string;
  className: string;
  roomName: string;
  description?: string;
  createdByUid: string;
  createdAt: string;
  updatedAt: string;
}

export type ClassAssignmentStatus = 'active' | 'revoked';

export interface ClassExamAssignment {
  id: string;
  roomId: string;
  classKey: string;
  className: string;
  examId: string;
  startDate: string;
  endDate: string;
  status: ClassAssignmentStatus;
  note?: string;
  assignedByUid: string;
  assignedByEmail?: string;
  createdAt: string;
  updatedAt: string;
  revokedAt?: string;
}

