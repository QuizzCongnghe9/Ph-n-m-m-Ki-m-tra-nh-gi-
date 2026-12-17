import type {
  EssayAttachmentsMap,
  ExamData,
  ExamQuestion,
  StudentAnswersMap,
} from '../types/exam.ts';

export function normalizeShortAnswer(raw: string | undefined): string {
  if (!raw) return '';
  let s = raw
    .trim()
    .replace(/^\$+|\$+$/g, '')
    .replace(/\\text\{([^}]*)\}/g, '$1')
    .replace(/\\mathrm\{([^}]*)\}/g, '$1')
    .replace(/\s+/g, '')
    .replace(/,/g, '.')
    .toLowerCase();

  const fracMatch = s.match(/^(-)?\\d?frac\{(-?\d+(?:\.\d+)?)\}\{(-?\d+(?:\.\d+)?)\}$/);
  if (fracMatch) {
    const sign = fracMatch[1] ? -1 : 1;
    const num = Number(fracMatch[2]);
    const den = Number(fracMatch[3]);
    if (!Number.isNaN(num) && !Number.isNaN(den) && den !== 0) {
      s = String((sign * num) / den);
    }
  } else {
    const slashMatch = s.match(/^(-?\d+(?:\.\d+)?)\/(-?\d+(?:\.\d+)?)$/);
    if (slashMatch) {
      const num = Number(slashMatch[1]);
      const den = Number(slashMatch[2]);
      if (!Number.isNaN(num) && !Number.isNaN(den) && den !== 0) {
        s = String(num / den);
      }
    }
  }
  return s;
}

export function isShortAnswerMatch(studentVal: string | undefined, correctVal: string | undefined): boolean {
  const s = normalizeShortAnswer(studentVal);
  const c = normalizeShortAnswer(correctVal);
  if (!s || !c) return false;
  if (s === c) return true;
  const sNum = Number(s);
  const cNum = Number(c);
  if (!Number.isNaN(sNum) && !Number.isNaN(cNum)) {
    return Math.abs(sNum - cNum) < 1e-6;
  }
  return false;
}

export function scoreTrueFalseQuestion(
  question: ExamQuestion,
  answers: StudentAnswersMap
): { score: number; correctCount: number; maxPoints: number } {
  const subItems = question.subItems || [];
  let correctCount = 0;
  for (const item of subItems) {
    const key = `${question.id}_${item.key}`;
    const chosen = answers[key];
    if (chosen === 'true' && item.correctAnswer === true) {
      correctCount += 1;
    } else if (chosen === 'false' && item.correctAnswer === false) {
      correctCount += 1;
    }
  }

  const maxPoints = question.points || 1.0;
  // Official MOET 4-item Đúng-Sai scale: 1 -> 0.1, 2 -> 0.25, 3 -> 0.5, 4 -> 1.0
  let ratio = 0;
  if (correctCount === 1) ratio = 0.1;
  else if (correctCount === 2) ratio = 0.25;
  else if (correctCount === 3) ratio = 0.5;
  else if (correctCount >= 4) ratio = 1.0;

  return {
    score: Number((maxPoints * ratio).toFixed(2)),
    correctCount,
    maxPoints,
  };
}

export interface GradingSummary {
  mcqScore: number;
  mcqMax: number;
  tfScore: number;
  tfMax: number;
  shortScore: number;
  shortMax: number;
  autoTotalScore: number;
  maxAutoScore: number;
  essayMaxScore: number;
}

export function gradeExamAttempt(exam: ExamData, answers: StudentAnswersMap): GradingSummary {
  let mcqScore = 0;
  let mcqMax = 0;
  let tfScore = 0;
  let tfMax = 0;
  let shortScore = 0;
  let shortMax = 0;
  let essayMaxScore = 0;

  for (const section of exam.sections) {
    for (const q of section.questions) {
      if (q.type === 'mcq') {
        const pts = q.points || 0.25;
        mcqMax += pts;
        if (answers[q.id] && q.correctOption && answers[q.id] === q.correctOption) {
          mcqScore += pts;
        }
      } else if (q.type === 'true_false') {
        const res = scoreTrueFalseQuestion(q, answers);
        tfMax += res.maxPoints;
        tfScore += res.score;
      } else if (q.type === 'short_answer') {
        const pts = q.points || 0.5;
        shortMax += pts;
        if (isShortAnswerMatch(answers[q.id], q.correctAnswer)) {
          shortScore += pts;
        }
      } else if (q.type === 'essay') {
        essayMaxScore += q.points || 0;
      }
    }
  }

  const round2 = (n: number) => Number(n.toFixed(2));
  const autoTotal = round2(mcqScore + tfScore + shortScore);
  const maxAuto = round2(mcqMax + tfMax + shortMax);

  return {
    mcqScore: round2(mcqScore),
    mcqMax: round2(mcqMax),
    tfScore: round2(tfScore),
    tfMax: round2(tfMax),
    shortScore: round2(shortScore),
    shortMax: round2(shortMax),
    autoTotalScore: autoTotal,
    maxAutoScore: maxAuto,
    essayMaxScore: round2(essayMaxScore),
  };
}

export function countAnsweredQuestions(
  exam: ExamData,
  answers: StudentAnswersMap,
  essayAttachments?: EssayAttachmentsMap
): {
  answered: number;
  total: number;
} {
  let answered = 0;
  let total = 0;

  for (const section of exam.sections) {
    for (const q of section.questions) {
      total += 1;
      if (q.type === 'true_false') {
        const subItems = q.subItems || [];
        const anyPicked = subItems.some((item) => {
          const val = answers[`${q.id}_${item.key}`];
          return val === 'true' || val === 'false';
        });
        if (anyPicked) answered += 1;
      } else {
        const val = answers[q.id];
        const hasAttachment =
          (q.type === 'essay' || q.type === 'short_answer') &&
          (essayAttachments?.[q.id]?.length || 0) > 0;
        if ((val && val.trim().length > 0) || hasAttachment) answered += 1;
      }
    }
  }

  return { answered, total };
}
