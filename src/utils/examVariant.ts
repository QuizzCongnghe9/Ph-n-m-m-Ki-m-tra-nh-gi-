import type {
  ExamData,
  ExamQuestion,
  McqOption,
  TrueFalseSubItem,
} from '../types/exam.ts';

const MCQ_LABELS: readonly ('A' | 'B' | 'C' | 'D')[] = ['A', 'B', 'C', 'D'];
const TF_KEYS: readonly ('a' | 'b' | 'c' | 'd')[] = ['a', 'b', 'c', 'd'];

function hashSeedString(input: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < input.length; i += 1) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  // Murmur3-style avalanche finalizer so sequential student codes (HS7-1, HS7-2...) diverge strongly
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b) >>> 0;
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35) >>> 0;
  h ^= h >>> 16;
  return h >>> 0;
}

function createSeededRng(seedStr: string): () => number {
  let state = hashSeedString(seedStr) || 1;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffleWithRng<T>(items: readonly T[], rng: () => number): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = arr[i];
    arr[i] = arr[j];
    arr[j] = tmp;
  }
  return arr;
}

function isPositionalMetaOption(text: string): boolean {
  const clean = text.trim();
  return /^(cả\s+(hai|ba|bốn|[a-d](\s*(,|và|&)\s*[a-d])+)|tất\s+cả\s+(các\s+)?(phương\s+án|đáp\s+án|câu|ý)(\s+trên)?|không\s+có\s+(phương\s+án|đáp\s+án)\s+nào)/i.test(
    clean
  );
}

function stripLeadingQuestionNumber(prompt: string): string {
  return prompt.replace(/^Câu\s+\d+\s*[:.]\s*/i, '');
}

export function computeStudentExamVariantCode(examId: string, studentCode: string): string {
  const normalizedCode = studentCode.trim().toUpperCase();
  const h = hashSeedString(`VARIANT_CODE::${examId}::${normalizedCode}`);
  const codeNum = 101 + (h % 899);
  return String(codeNum);
}

function shuffleQuestionChoices(
  question: ExamQuestion,
  questionNumber: number,
  rng: () => number
): ExamQuestion {
  const cleanPrompt = stripLeadingQuestionNumber(question.prompt);

  if (
    question.type === 'mcq' &&
    Array.isArray(question.options) &&
    question.options.length > 0
  ) {
    const originalCorrect = question.correctOption;
    const pinnedTail: McqOption[] = [];
    const movable: McqOption[] = [];

    for (const opt of question.options) {
      if (question.options.length >= 3 && isPositionalMetaOption(opt.text)) {
        pinnedTail.push(opt);
      } else {
        movable.push(opt);
      }
    }

    const shuffled = [...shuffleWithRng(movable, rng), ...pinnedTail];
    let nextCorrect: 'A' | 'B' | 'C' | 'D' | undefined = originalCorrect;

    const relabeledOptions: McqOption[] = shuffled.map((opt, idx) => {
      const nextLabel = MCQ_LABELS[idx] || opt.label;
      if (originalCorrect && opt.label === originalCorrect) {
        nextCorrect = nextLabel;
      }
      return {
        label: nextLabel,
        text: opt.text,
      };
    });

    return {
      ...question,
      number: questionNumber,
      prompt: cleanPrompt,
      options: relabeledOptions,
      correctOption: nextCorrect,
    };
  }

  if (
    question.type === 'true_false' &&
    Array.isArray(question.subItems) &&
    question.subItems.length > 0
  ) {
    const shuffledSubs = shuffleWithRng(question.subItems, rng);
    const relabeledSubs: TrueFalseSubItem[] = shuffledSubs.map((item, idx) => ({
      key: TF_KEYS[idx] || item.key,
      text: item.text,
      correctAnswer: item.correctAnswer,
    }));

    return {
      ...question,
      number: questionNumber,
      prompt: cleanPrompt,
      subItems: relabeledSubs,
    };
  }

  return {
    ...question,
    number: questionNumber,
    prompt: cleanPrompt,
  };
}

export function generateStudentExamVariant(
  exam: ExamData,
  studentCode: string,
  explicitVariantCode?: string
): ExamData {
  const normalizedCode = studentCode.trim().toUpperCase();
  if (!normalizedCode || normalizedCode === 'GV-TEST') {
    return exam;
  }

  const variantCode =
    explicitVariantCode && explicitVariantCode.trim()
      ? explicitVariantCode.trim()
      : computeStudentExamVariantCode(exam.id, normalizedCode);

  const rng = createSeededRng(`SHUFFLE_V1::${exam.id}::${normalizedCode}::${variantCode}`);

  let nextNumber = 1;
  const sections = exam.sections.map((sec) => {
    const shuffledQuestions =
      sec.questions.length > 1 ? shuffleWithRng(sec.questions, rng) : [...sec.questions];
    const mappedQuestions = shuffledQuestions.map((q) => {
      const qNum = nextNumber;
      nextNumber += 1;
      return shuffleQuestionChoices(q, qNum, rng);
    });
    return {
      ...sec,
      questions: mappedQuestions,
    };
  });

  return {
    ...exam,
    variantCode,
    baseExamCode: exam.baseExamCode || exam.examCode || '',
    examCode: `Mã đề ${variantCode}`,
    sections,
  };
}

export function resolveExamForSubmission(
  baseExam: ExamData,
  submission: { studentCode?: string; variantCode?: string }
): ExamData {
  if (
    !submission.variantCode ||
    !submission.studentCode ||
    submission.studentCode === 'GV-TEST'
  ) {
    return baseExam;
  }
  return generateStudentExamVariant(baseExam, submission.studentCode, submission.variantCode);
}
