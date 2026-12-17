import type {
  EssayGradingMap,
  EssayItemGrade,
  EssayQuestionGrade,
  ExamQuestion,
} from '../types/exam.ts';

function round2(val: number): number {
  return Number(val.toFixed(2));
}

export function stripRubricPointsFromSolution(guide: string): string {
  if (!guide) return '';
  return guide
    .replace(/[ \t]*[([[]\s*\d+(?:[.,]\d+)?\s*(?:đ|điểm)\s*[)\]]/gi, '')
    .replace(/[ \t]*[-–—]\s*\d+(?:[.,]\d+)?\s*(?:đ|điểm)\b/gi, '')
    .replace(/:\s*$/gm, '.')
    .replace(/[ \t]+\n/g, '\n')
    .trim();
}

export function hasUnclosedMathDelimiter(text: string): boolean {
  if (!text) return false;
  let i = 0;
  while (i < text.length) {
    if (text[i] === '\\' && i + 1 < text.length) {
      i += 2;
      continue;
    }
    if (text[i] === '$' && text[i + 1] === '$') {
      const endIdx = text.indexOf('$$', i + 2);
      if (endIdx === -1) return true;
      i = endIdx + 2;
      continue;
    }
    if (text[i] === '$') {
      let endIdx = i + 1;
      let found = false;
      while (endIdx < text.length) {
        if (text[endIdx] === '\\' && endIdx + 1 < text.length) {
          endIdx += 2;
          continue;
        }
        if (text[endIdx] === '$') {
          found = true;
          break;
        }
        endIdx += 1;
      }
      if (!found) return true;
      i = endIdx + 1;
      continue;
    }
    i += 1;
  }
  return false;
}

export function truncatePreservingMath(text: string, maxLen: number): string {
  const normalized = text.trim();
  if (normalized.length <= maxLen) return normalized;

  const hardLimit = maxLen + 600;
  let i = 0;
  let safeEnd = 0;
  let startedInsideMath = false;

  while (i < normalized.length) {
    if (normalized[i] === '\\' && i + 1 < normalized.length) {
      i += 2;
      if (i <= maxLen && normalized[i - 1] === ' ') safeEnd = i - 1;
      continue;
    }

    if (normalized[i] === '$' && normalized[i + 1] === '$') {
      const endIdx = normalized.indexOf('$$', i + 2);
      const blockEnd = endIdx !== -1 ? endIdx + 2 : normalized.length;
      if (endIdx !== -1 && blockEnd <= hardLimit) {
        safeEnd = blockEnd;
        if (blockEnd >= maxLen) break;
        i = blockEnd;
        continue;
      }
      if (i === 0) startedInsideMath = true;
      break;
    }

    if (normalized[i] === '$') {
      let endIdx = i + 1;
      let found = false;
      while (endIdx < normalized.length) {
        if (normalized[endIdx] === '\\' && endIdx + 1 < normalized.length) {
          endIdx += 2;
          continue;
        }
        if (normalized[endIdx] === '$') {
          found = true;
          break;
        }
        endIdx += 1;
      }
      const blockEnd = found ? endIdx + 1 : normalized.length;
      if (found && blockEnd <= hardLimit) {
        safeEnd = blockEnd;
        if (blockEnd >= maxLen) break;
        i = blockEnd;
        continue;
      }
      if (i === 0) startedInsideMath = true;
      break;
    }

    i += 1;
    if (i <= maxLen) {
      if (normalized[i - 1] === ' ' || normalized[i - 1] === ';' || normalized[i - 1] === '.') {
        safeEnd = i;
      }
    } else {
      break;
    }
  }

  if (safeEnd === 0) {
    if (startedInsideMath) return normalized;
    safeEnd = Math.min(maxLen, normalized.length);
  }

  const sliced = normalized.slice(0, safeEnd).trimEnd();
  return sliced.length < normalized.length ? `${sliced} ...` : sliced;
}

function summarizeStepLabel(rawChunk: string, index: number): { label: string; description: string } {
  const cleaned = rawChunk
    .replace(/\(\s*\d+(?:[.,]\d+)?\s*(?:đ|điểm)\s*\)/gi, '')
    .replace(/\s+/g, ' ')
    .trim();

  const partMatch = cleaned.match(/^([a-d])\)\s*(.*)$/i);
  if (partMatch) {
    const letter = partMatch[1].toLowerCase();
    const body = partMatch[2].trim();
    return {
      label: `Ý ${letter})`,
      description: truncatePreservingMath(body, 1200),
    };
  }

  return {
    label: `Ý ${index + 1}`,
    description: truncatePreservingMath(cleaned.replace(/^[+\-•]\s*/, ''), 1200),
  };
}

export function extractEssayRubricItems(question: ExamQuestion): EssayItemGrade[] {
  const maxQ = round2(Math.max(0.25, question.points || 0.5));
  const guide = (question.solutionGuide || '').trim();

  // Strategy 1: Parse explicit point markers from solutionGuide, e.g. "(0,25 đ)" or "(0.50 điểm)"
  if (guide) {
    const lines = guide
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean);

    const parsedItems: EssayItemGrade[] = [];
    let buffer: string[] = [];

    for (const line of lines) {
      buffer.push(line);
      const markerMatches = [...line.matchAll(/\(\s*(\d+(?:[.,]\d+)?)\s*(?:đ|điểm)\s*\)/gi)];
      if (markerMatches.length > 0) {
        const lastMarker = markerMatches[markerMatches.length - 1];
        const pts = Number(lastMarker[1].replace(',', '.'));
        if (!Number.isNaN(pts) && pts > 0) {
          const chunkText = buffer.join(' ');
          const { label, description } = summarizeStepLabel(chunkText, parsedItems.length);
          parsedItems.push({
            itemId: `y${parsedItems.length + 1}`,
            label,
            description,
            maxPoints: round2(pts),
            score: 0,
            redInkComment: '',
          });
          buffer = [];
        }
      }
    }

    if (parsedItems.length > 0) {
      const sum = round2(parsedItems.reduce((acc, it) => acc + it.maxPoints, 0));
      if (Math.abs(sum - maxQ) <= 0.05) {
        return parsedItems;
      }
      // Rebalance last item gently if rounding drifted slightly
      if (sum > 0 && Math.abs(sum - maxQ) <= 0.25 && parsedItems.length > 0) {
        const diff = round2(maxQ - sum);
        const last = parsedItems[parsedItems.length - 1];
        if (last.maxPoints + diff > 0) {
          last.maxPoints = round2(last.maxPoints + diff);
          return parsedItems;
        }
      }
    }
  }

  // Strategy 2: Detect labeled sub-questions a), b), c), d) inside prompt
  const promptLines = (question.prompt || '')
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => /^[a-d]\)\s+/i.test(l));

  if (promptLines.length >= 2) {
    const count = promptLines.length;
    const basePts = round2(Math.floor((maxQ / count) * 20) / 20 || maxQ / count);
    let remaining = maxQ;

    return promptLines.map((line, idx) => {
      const match = line.match(/^([a-d])\)\s*(.*)$/i);
      const pts = idx === count - 1 ? round2(Math.max(0.05, remaining)) : basePts;
      remaining = round2(remaining - pts);
      return {
        itemId: match ? match[1].toLowerCase() : `y${idx + 1}`,
        label: match ? `Ý ${match[1].toLowerCase()})` : `Ý ${idx + 1}`,
        description: truncatePreservingMath(match ? match[2].trim() : line, 800),
        maxPoints: pts,
        score: 0,
        redInkComment: '',
      };
    });
  }

  // Strategy 3: Single full-question item
  return [
    {
      itemId: 'y1',
      label: `Ý 1 (Câu ${question.number})`,
      description: truncatePreservingMath((question.prompt || '').replace(/\s+/g, ' ').trim(), 360),
      maxPoints: maxQ,
      score: 0,
      redInkComment: '',
    },
  ];
}

export function resolveEssayItemDescription(
  item: EssayItemGrade,
  itemIndex: number,
  question: ExamQuestion,
  freshItemsCache?: EssayItemGrade[]
): string {
  const desc = item.description || '';
  const freshItems = freshItemsCache ?? extractEssayRubricItems(question);
  const freshMatch =
    freshItems.find((f) => f.itemId === item.itemId) || freshItems[itemIndex];

  if (!freshMatch?.description) {
    return desc;
  }

  const wasLegacyTruncated =
    hasUnclosedMathDelimiter(desc) ||
    (desc.length >= 175 &&
      desc.length <= 185 &&
      freshMatch.description.startsWith(desc) &&
      freshMatch.description.length > desc.length);

  return wasLegacyTruncated ? freshMatch.description : desc;
}

export function buildInitialEssayGradingMap(
  essayQuestions: ExamQuestion[],
  existing?: EssayGradingMap
): EssayGradingMap {
  const result: EssayGradingMap = {};

  for (const q of essayQuestions) {
    const saved = existing?.[q.id];
    const freshItems = extractEssayRubricItems(q);
    const items =
      saved && Array.isArray(saved.items) && saved.items.length > 0
        ? saved.items.map((it, idx) => ({
            ...it,
            description: resolveEssayItemDescription(it, idx, q, freshItems),
            score: round2(Math.max(0, Math.min(it.maxPoints, Number(it.score) || 0))),
            redInkComment: it.redInkComment || '',
          }))
        : freshItems;

    const sumScore = round2(
      Math.min(
        q.points || 0,
        items.reduce((acc, it) => acc + (Number(it.score) || 0), 0)
      )
    );

    result[q.id] = {
      questionId: q.id,
      questionNumber: q.number,
      maxPoints: round2(q.points || 0),
      score: saved && typeof saved.score === 'number' ? round2(Math.min(q.points || 0, saved.score)) : sumScore,
      redInkComment: saved?.redInkComment || '',
      items,
    };
  }

  return result;
}

export function recalculateEssayTotals(
  map: EssayGradingMap,
  essayMaxScore: number
): { normalizedMap: EssayGradingMap; totalEssayScore: number } {
  const normalizedMap: EssayGradingMap = {};
  let total = 0;

  for (const [qId, qGrade] of Object.entries(map)) {
    const cleanItems: EssayItemGrade[] = qGrade.items.map((it) => {
      const maxPts = round2(Math.max(0, Number(it.maxPoints) || 0));
      const cleanScore = round2(Math.max(0, Math.min(maxPts, Number(it.score) || 0)));
      return {
        ...it,
        maxPoints: maxPts,
        score: cleanScore,
      };
    });

    const qSum = round2(
      Math.min(
        qGrade.maxPoints,
        cleanItems.reduce((acc, it) => acc + it.score, 0)
      )
    );

    const qObj: EssayQuestionGrade = {
      ...qGrade,
      score: qSum,
      items: cleanItems,
    };

    normalizedMap[qId] = qObj;
    total = round2(total + qSum);
  }

  return {
    normalizedMap,
    totalEssayScore: round2(Math.max(0, Math.min(essayMaxScore, total))),
  };
}
