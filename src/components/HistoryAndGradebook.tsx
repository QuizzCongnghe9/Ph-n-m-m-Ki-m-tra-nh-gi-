import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowUpDown,
  CheckCircle2,
  ClipboardList,
  Download,
  Eye,
  Filter,
  GraduationCap,
  Layers,
  List,
  Loader2,
  PenLine,
  Plus,
  RotateCcw,
  Save,
  Search,
  Sparkles,
  Trash2,
} from 'lucide-react';
import writeXlsxFile from 'write-excel-file/browser';
import { updateSubmissionEssayGrade } from '../services/examService';
import {
  EssayGradingMap,
  EssayItemGrade,
  EssayQuestionGrade,
  EssayReviewStatus,
  ExamData,
  ExamQuestion,
  ExamSubmission,
} from '../types/exam';
import {
  buildInitialEssayGradingMap,
  extractEssayRubricItems,
  recalculateEssayTotals,
} from '../utils/essayRubric';
import {
  cleanClassFilterName,
  normalizeClassFilterKey,
} from '../utils/gradeClassification';
import { resolveExamForSubmission } from '../utils/examVariant';
import { EssayAttachmentGallery } from './EssayAttachmentGallery';
import { MathText } from './MathText';
import type { TeacherStudentAccount } from './TeacherStudentsView';

interface HistoryAndGradebookProps {
  submissions: ExamSubmission[];
  exams: ExamData[];
  students?: TeacherStudentAccount[];
  isAdminMode: boolean;
  getTeacherToken?: () => Promise<string>;
  onInspectSubmission: (submission: ExamSubmission) => void;
  onSubmissionUpdated: (updated: ExamSubmission) => void;
  onDeleteSubmission?: (submissionId: string) => Promise<void>;
  onGradeSubmission?: (
    submissionId: string,
    essayScore: number,
    teacherFeedback: string,
    essayDetails?: EssayGradingMap
  ) => Promise<void>;
}

type GradebookSortOption =
  | 'class_asc'
  | 'newest'
  | 'name_asc'
  | 'score_desc'
  | 'score_asc';

const RED_INK_QUICK_STAMPS = [
  'Đúng ý này',
  'Thiếu ĐKXĐ',
  'Sai dấu khi biến đổi',
  'Quên đối chiếu ĐK',
  'Thiếu bước lập luận',
  'Thiếu đơn vị kết quả',
];

function formatDate(ts: unknown): string {
  if (!ts) return 'Vừa nộp';
  if (ts instanceof Date) {
    return ts.toLocaleString('vi-VN');
  }
  if (typeof ts === 'string') {
    const d = new Date(ts);
    return Number.isNaN(d.getTime()) ? ts : d.toLocaleString('vi-VN');
  }
  const sec = (ts as { seconds?: number })?.seconds;
  if (typeof sec === 'number') {
    return new Date(sec * 1000).toLocaleString('vi-VN');
  }
  return 'Đã lưu';
}

function getTimestampMs(ts: unknown): number {
  if (!ts) return 0;
  if (ts instanceof Date) return ts.getTime();
  if (typeof ts === 'string') {
    const ms = Date.parse(ts);
    return Number.isNaN(ms) ? 0 : ms;
  }
  const sec = (ts as { seconds?: number })?.seconds;
  return typeof sec === 'number' ? sec * 1000 : 0;
}

function compareVietnameseName(aName: string, bName: string): number {
  const splitParts = (full: string) => {
    const tokens = full.trim().split(/\s+/).filter(Boolean);
    const given = tokens.length > 0 ? tokens[tokens.length - 1] : '';
    const rest = tokens.slice(0, -1).join(' ');
    return { given, rest, full: full.trim() };
  };
  const a = splitParts(aName);
  const b = splitParts(bName);
  const byGiven = a.given.localeCompare(b.given, 'vi', { sensitivity: 'base' });
  if (byGiven !== 0) return byGiven;
  const byRest = a.rest.localeCompare(b.rest, 'vi', { sensitivity: 'base' });
  if (byRest !== 0) return byRest;
  return a.full.localeCompare(b.full, 'vi', { sensitivity: 'base' });
}

function getSubmissionTotalScore(sub: ExamSubmission): number {
  const essay = typeof sub.essayScore === 'number' ? sub.essayScore : 0;
  return Number((sub.autoTotalScore + essay).toFixed(2));
}

function getStatusLabel(status?: EssayReviewStatus): { text: string; cls: string } {
  switch (status) {
    case 'correct':
      return { text: 'Đạt tối đa', cls: 'text-emerald-700' };
    case 'partial':
      return { text: 'Đạt một phần', cls: 'text-amber-700' };
    case 'incorrect':
      return { text: 'Chưa đúng', cls: 'text-red-700' };
    case 'blank':
      return { text: 'Bỏ trống', cls: 'text-slate-500' };
    default:
      return { text: 'Chưa rà soát', cls: 'text-slate-500' };
  }
}

export const HistoryAndGradebook: React.FC<HistoryAndGradebookProps> = ({
  submissions,
  exams,
  students = [],
  isAdminMode,
  getTeacherToken,
  onInspectSubmission,
  onSubmissionUpdated,
  onDeleteSubmission,
  onGradeSubmission,
}) => {
  const [gradingId, setGradingId] = useState<string | null>(null);
  const [essayDetailsDraft, setEssayDetailsDraft] = useState<EssayGradingMap>({});
  const [essayScoreInput, setEssayScoreInput] = useState<string>('');
  const [feedbackInput, setFeedbackInput] = useState<string>('');
  const [savingId, setSavingId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [aiBusyKey, setAiBusyKey] = useState<string | null>(null);
  const [gradeError, setGradeError] = useState<string | null>(null);
  const [showSolutionMap, setShowSolutionMap] = useState<Record<string, boolean>>({});

  // Teacher Gradebook class-filtering, sorting & grouping controls
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedClassFilter, setSelectedClassFilter] = useState<string>('ALL');
  const [selectedExamFilter, setSelectedExamFilter] = useState<string>('ALL');
  const [selectedStatusFilter, setSelectedStatusFilter] = useState<
    'ALL' | 'submitted' | 'graded'
  >('ALL');
  const [sortBy, setSortBy] = useState<GradebookSortOption>('class_asc');
  const [groupByClass, setGroupByClass] = useState<boolean>(true);
  const [exportingExcel, setExportingExcel] = useState(false);

  const studentClassByCode = useMemo(() => {
    const map = new Map<string, string>();
    for (const st of students) {
      if (st.studentCode && st.className) {
        map.set(st.studentCode.trim().toUpperCase(), st.className);
      }
    }
    return map;
  }, [students]);

  const resolveSubmissionClass = (sub: ExamSubmission): { key: string; label: string } => {
    const fromSub = cleanClassFilterName(sub.className);
    const fromRoster = sub.studentCode
      ? cleanClassFilterName(studentClassByCode.get(sub.studentCode.trim().toUpperCase()))
      : '';
    const label = fromSub || fromRoster || '';
    const key = normalizeClassFilterKey(label) || '__UNASSIGNED__';
    return {
      key,
      label: key === '__UNASSIGNED__' ? 'Chưa phân lớp' : label,
    };
  };

  const classFilterOptions = useMemo(() => {
    const map = new Map<
      string,
      { key: string; label: string; count: number; gradedCount: number; pendingCount: number }
    >();
    for (const sub of submissions) {
      const { key, label } = resolveSubmissionClass(sub);
      const existing = map.get(key);
      const isGraded = sub.status === 'graded';
      if (existing) {
        existing.count += 1;
        if (isGraded) existing.gradedCount += 1;
        else existing.pendingCount += 1;
      } else {
        map.set(key, {
          key,
          label,
          count: 1,
          gradedCount: isGraded ? 1 : 0,
          pendingCount: isGraded ? 0 : 1,
        });
      }
    }
    return Array.from(map.values()).sort((a, b) => {
      if (a.key === '__UNASSIGNED__') return 1;
      if (b.key === '__UNASSIGNED__') return -1;
      return a.label.localeCompare(b.label, 'vi', { numeric: true, sensitivity: 'base' });
    });
  }, [submissions, studentClassByCode]);

  const examFilterOptions = useMemo(() => {
    const map = new Map<string, string>();
    for (const sub of submissions) {
      if (!map.has(sub.examId)) {
        map.set(sub.examId, sub.examTitle);
      }
    }
    return Array.from(map.entries()).map(([id, title]) => ({ id, title }));
  }, [submissions]);

  const effectiveClassFilter = useMemo(() => {
    if (selectedClassFilter === 'ALL') return 'ALL';
    return classFilterOptions.some((opt) => opt.key === selectedClassFilter)
      ? selectedClassFilter
      : 'ALL';
  }, [selectedClassFilter, classFilterOptions]);

  const filteredSubmissions = useMemo(() => {
    if (!isAdminMode) return submissions;
    const q = searchQuery.trim().toLowerCase();

    const filtered = submissions.filter((sub) => {
      const cls = resolveSubmissionClass(sub);
      if (effectiveClassFilter !== 'ALL' && cls.key !== effectiveClassFilter) {
        return false;
      }
      if (selectedExamFilter !== 'ALL' && sub.examId !== selectedExamFilter) {
        return false;
      }
      if (selectedStatusFilter !== 'ALL' && sub.status !== selectedStatusFilter) {
        return false;
      }
      if (!q) return true;
      return (
        sub.studentName.toLowerCase().includes(q) ||
        (sub.studentCode || '').toLowerCase().includes(q) ||
        cls.label.toLowerCase().includes(q) ||
        sub.examTitle.toLowerCase().includes(q)
      );
    });

    return [...filtered].sort((a, b) => {
      const clsA = resolveSubmissionClass(a);
      const clsB = resolveSubmissionClass(b);
      switch (sortBy) {
        case 'class_asc': {
          if (clsA.key !== clsB.key) {
            if (clsA.key === '__UNASSIGNED__') return 1;
            if (clsB.key === '__UNASSIGNED__') return -1;
            const c = clsA.label.localeCompare(clsB.label, 'vi', {
              numeric: true,
              sensitivity: 'base',
            });
            if (c !== 0) return c;
          }
          const nameCmp = compareVietnameseName(a.studentName, b.studentName);
          if (nameCmp !== 0) return nameCmp;
          return getTimestampMs(b.submittedAt) - getTimestampMs(a.submittedAt);
        }
        case 'name_asc': {
          const nameCmp = compareVietnameseName(a.studentName, b.studentName);
          if (nameCmp !== 0) return nameCmp;
          return getTimestampMs(b.submittedAt) - getTimestampMs(a.submittedAt);
        }
        case 'score_desc':
          return getSubmissionTotalScore(b) - getSubmissionTotalScore(a);
        case 'score_asc':
          return getSubmissionTotalScore(a) - getSubmissionTotalScore(b);
        case 'newest':
        default:
          return getTimestampMs(b.submittedAt) - getTimestampMs(a.submittedAt);
      }
    });
  }, [
    isAdminMode,
    submissions,
    effectiveClassFilter,
    selectedExamFilter,
    selectedStatusFilter,
    searchQuery,
    sortBy,
    studentClassByCode,
  ]);

  const groupedByClassSections = useMemo(() => {
    const map = new Map<
      string,
      {
        key: string;
        label: string;
        items: ExamSubmission[];
        gradedCount: number;
        pendingCount: number;
        averageTotal: number;
      }
    >();

    for (const sub of filteredSubmissions) {
      const cls = resolveSubmissionClass(sub);
      const existing = map.get(cls.key);
      if (existing) {
        existing.items.push(sub);
        if (sub.status === 'graded') existing.gradedCount += 1;
        else existing.pendingCount += 1;
      } else {
        map.set(cls.key, {
          key: cls.key,
          label: cls.label,
          items: [sub],
          gradedCount: sub.status === 'graded' ? 1 : 0,
          pendingCount: sub.status === 'graded' ? 0 : 1,
          averageTotal: 0,
        });
      }
    }

    return Array.from(map.values())
      .map((grp) => {
        const sum = grp.items.reduce((acc, s) => acc + getSubmissionTotalScore(s), 0);
        return {
          ...grp,
          averageTotal: grp.items.length > 0 ? Number((sum / grp.items.length).toFixed(2)) : 0,
        };
      })
      .sort((a, b) => {
        if (a.key === '__UNASSIGNED__') return 1;
        if (b.key === '__UNASSIGNED__') return -1;
        return a.label.localeCompare(b.label, 'vi', { numeric: true, sensitivity: 'base' });
      });
  }, [filteredSubmissions, studentClassByCode]);

  const handleExportGradebookExcel = async (
    rowsToExport: ExamSubmission[],
    fileNameSuffix = ''
  ) => {
    if (rowsToExport.length === 0) return;
    setActionError(null);
    setExportingExcel(true);
    try {
      const header = [
        { value: 'STT', fontWeight: 'bold' as const, backgroundColor: '#E0F2FE', color: '#0C4A6E' },
        { value: 'SBD / Mã HS', fontWeight: 'bold' as const, backgroundColor: '#E0F2FE', color: '#0C4A6E' },
        { value: 'Họ và tên', fontWeight: 'bold' as const, backgroundColor: '#E0F2FE', color: '#0C4A6E' },
        { value: 'Lớp', fontWeight: 'bold' as const, backgroundColor: '#E0F2FE', color: '#0C4A6E' },
        { value: 'Đề thi', fontWeight: 'bold' as const, backgroundColor: '#E0F2FE', color: '#0C4A6E' },
        { value: 'Điểm TN', fontWeight: 'bold' as const, backgroundColor: '#E0F2FE', color: '#0C4A6E' },
        { value: 'Điểm TL', fontWeight: 'bold' as const, backgroundColor: '#E0F2FE', color: '#0C4A6E' },
        { value: 'Tổng điểm', fontWeight: 'bold' as const, backgroundColor: '#E0F2FE', color: '#0C4A6E' },
        { value: 'Trạng thái', fontWeight: 'bold' as const, backgroundColor: '#E0F2FE', color: '#0C4A6E' },
        { value: 'Thời gian nộp', fontWeight: 'bold' as const, backgroundColor: '#E0F2FE', color: '#0C4A6E' },
        { value: 'Nhận xét GV', fontWeight: 'bold' as const, backgroundColor: '#E0F2FE', color: '#0C4A6E' },
      ];

      const body = rowsToExport.map((sub, idx) => {
        const cls = resolveSubmissionClass(sub);
        const total = getSubmissionTotalScore(sub);
        return [
          { value: idx + 1, type: Number },
          { value: sub.studentCode || '', type: String },
          { value: sub.studentName, type: String },
          { value: cls.label, type: String },
          { value: sub.examTitle, type: String },
          { value: Number(sub.autoTotalScore.toFixed(2)), type: Number },
          {
            value: typeof sub.essayScore === 'number' ? Number(sub.essayScore.toFixed(2)) : 0,
            type: Number,
          },
          { value: total, type: Number },
          {
            value: sub.status === 'graded' ? 'Đã chấm xong' : 'Chờ chấm tự luận',
            type: String,
          },
          { value: formatDate(sub.submittedAt), type: String },
          { value: sub.teacherFeedback || '', type: String },
        ];
      });

      const buffer = await writeXlsxFile([header, ...body], {
        sheet: 'Bảng điểm học sinh',
        columns: [
          { width: 6 },
          { width: 14 },
          { width: 24 },
          { width: 12 },
          { width: 32 },
          { width: 10 },
          { width: 10 },
          { width: 11 },
          { width: 18 },
          { width: 20 },
          { width: 32 },
        ],
      }).toArrayBuffer();

      const blob = new Blob([buffer], {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `bang-diem${fileNameSuffix}.xlsx`;
      link.rel = 'noopener';
      link.style.display = 'none';
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      window.setTimeout(() => URL.revokeObjectURL(url), 2000);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Không thể xuất bảng điểm Excel.');
    } finally {
      setExportingExcel(false);
    }
  };

  const handleConfirmDelete = async (subId: string) => {
    if (!onDeleteSubmission) return;
    setActionError(null);
    setDeletingId(subId);
    try {
      await onDeleteSubmission(subId);
      if (gradingId === subId) setGradingId(null);
      setConfirmDeleteId(null);
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : 'Không thể huỷ bài nộp. Vui lòng thử lại.'
      );
    } finally {
      setDeletingId(null);
    }
  };

  const findExam = (examId: string) => exams.find((e) => e.id === examId);
  const findExamForSubmission = (sub: ExamSubmission) => {
    const base = findExam(sub.examId);
    return base ? resolveExamForSubmission(base, sub) : undefined;
  };

  const openGrading = (sub: ExamSubmission) => {
    setGradeError(null);
    setGradingId(sub.id);
    const exam = findExamForSubmission(sub);
    const essayQuestions =
      exam?.sections
        .filter((s) => s.type === 'essay')
        .flatMap((s) => s.questions) || [];

    const initialMap = buildInitialEssayGradingMap(essayQuestions, sub.essayDetails);
    const { normalizedMap, totalEssayScore } = recalculateEssayTotals(
      initialMap,
      sub.essayMaxScore
    );

    setEssayDetailsDraft(normalizedMap);
    if (typeof sub.essayScore === 'number' && !sub.essayDetails) {
      setEssayScoreInput(String(sub.essayScore));
    } else {
      setEssayScoreInput(String(totalEssayScore));
    }
    setFeedbackInput(sub.teacherFeedback || '');
  };

  const activeTotalFromDraft = useMemo(() => {
    const vals = Object.values(essayDetailsDraft);
    if (vals.length === 0) return 0;
    return Number(vals.reduce((acc, q) => acc + (Number(q.score) || 0), 0).toFixed(2));
  }, [essayDetailsDraft]);

  const updateDraftAndTotal = (nextMap: EssayGradingMap, essayMaxScore: number) => {
    const { normalizedMap, totalEssayScore } = recalculateEssayTotals(
      nextMap,
      essayMaxScore
    );
    setEssayDetailsDraft(normalizedMap);
    setEssayScoreInput(String(totalEssayScore));
  };

  const handleItemChange = (
    sub: ExamSubmission,
    questionId: string,
    itemId: string,
    patch: Partial<EssayItemGrade>
  ) => {
    const currentQ = essayDetailsDraft[questionId];
    if (!currentQ) return;
    const nextItems = currentQ.items.map((it) =>
      it.itemId === itemId ? { ...it, ...patch } : it
    );
    updateDraftAndTotal(
      {
        ...essayDetailsDraft,
        [questionId]: {
          ...currentQ,
          items: nextItems,
        },
      },
      sub.essayMaxScore
    );
  };

  const handleAppendStamp = (
    sub: ExamSubmission,
    questionId: string,
    itemId: string,
    stamp: string
  ) => {
    const currentItem = essayDetailsDraft[questionId]?.items.find(
      (i) => i.itemId === itemId
    );
    if (!currentItem) return;
    const existing = currentItem.redInkComment.trim();
    const nextComment = existing ? `${existing}; ${stamp}` : stamp;
    handleItemChange(sub, questionId, itemId, { redInkComment: nextComment });
  };

  const handleQuestionCommentChange = (questionId: string, comment: string) => {
    const currentQ = essayDetailsDraft[questionId];
    if (!currentQ) return;
    setEssayDetailsDraft((prev) => ({
      ...prev,
      [questionId]: {
        ...currentQ,
        redInkComment: comment,
      },
    }));
  };

  const handleAddSubItem = (sub: ExamSubmission, eq: ExamQuestion) => {
    const currentQ: EssayQuestionGrade = essayDetailsDraft[eq.id] || {
      questionId: eq.id,
      questionNumber: eq.number,
      maxPoints: eq.points,
      score: 0,
      redInkComment: '',
      items: [],
    };
    const nextIdx = currentQ.items.length + 1;
    const newItem: EssayItemGrade = {
      itemId: `y${Date.now().toString(36)}_${nextIdx}`,
      label: `Ý ${nextIdx}`,
      description: 'Ý chấm bổ sung của giáo viên',
      maxPoints: 0.25,
      score: 0,
      redInkComment: '',
    };
    updateDraftAndTotal(
      {
        ...essayDetailsDraft,
        [eq.id]: {
          ...currentQ,
          items: [...currentQ.items, newItem],
        },
      },
      sub.essayMaxScore
    );
  };

  const handleRemoveSubItem = (
    sub: ExamSubmission,
    questionId: string,
    itemId: string
  ) => {
    const currentQ = essayDetailsDraft[questionId];
    if (!currentQ || currentQ.items.length <= 1) return;
    updateDraftAndTotal(
      {
        ...essayDetailsDraft,
        [questionId]: {
          ...currentQ,
          items: currentQ.items.filter((it) => it.itemId !== itemId),
        },
      },
      sub.essayMaxScore
    );
  };

  const handleResetQuestionRubric = (sub: ExamSubmission, eq: ExamQuestion) => {
    const freshItems = extractEssayRubricItems(eq);
    updateDraftAndTotal(
      {
        ...essayDetailsDraft,
        [eq.id]: {
          questionId: eq.id,
          questionNumber: eq.number,
          maxPoints: eq.points,
          score: 0,
          redInkComment: '',
          items: freshItems,
        },
      },
      sub.essayMaxScore
    );
  };

  const handleAiReview = async (
    sub: ExamSubmission,
    targetQuestionId?: string,
    targetItemId?: string
  ) => {
    if (!isAdminMode || !getTeacherToken) return;
    const busyToken = targetItemId
      ? `${sub.id}:${targetQuestionId}:${targetItemId}`
      : targetQuestionId
      ? `${sub.id}:${targetQuestionId}`
      : `${sub.id}:all`;

    setAiBusyKey(busyToken);
    setGradeError(null);

    try {
      const idToken = await getTeacherToken();
      const rubricByQuestion: Record<string, EssayItemGrade[]> = {};
      for (const [qId, qGrade] of Object.entries(essayDetailsDraft)) {
        rubricByQuestion[qId] = qGrade.items;
      }

      const res = await fetch(
        `/api/admin/submissions/${encodeURIComponent(sub.id)}/ai-grade-essay`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${idToken}`,
          },
          body: JSON.stringify({
            questionId: targetQuestionId,
            itemId: targetItemId,
            examId: sub.examId,
            rubricByQuestion,
            studentAnswersOverride: sub.answers,
          }),
        }
      );

      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
        evaluations?: Array<{
          questionId: string;
          questionComment: string;
          items: Array<{
            itemId: string;
            score: number;
            status: EssayReviewStatus;
            redInkComment: string;
          }>;
        }>;
      };

      if (!res.ok || !Array.isArray(data.evaluations)) {
        throw new Error(data.error || 'Không thể rà soát và chấm tự động bằng AI.');
      }

      const nextMap: EssayGradingMap = { ...essayDetailsDraft };
      for (const ev of data.evaluations) {
        const existingQ = nextMap[ev.questionId];
        if (!existingQ) continue;

        const evalItemMap = new Map(ev.items.map((i) => [i.itemId, i]));
        const updatedItems = existingQ.items.map((it) => {
          const aiItem = evalItemMap.get(it.itemId);
          if (!aiItem) return it;
          return {
            ...it,
            score: aiItem.score,
            status: aiItem.status,
            redInkComment: aiItem.redInkComment,
            aiReviewed: true,
          };
        });

        nextMap[ev.questionId] = {
          ...existingQ,
          redInkComment: targetItemId
            ? existingQ.redInkComment
            : ev.questionComment || existingQ.redInkComment,
          items: updatedItems,
        };
      }

      updateDraftAndTotal(nextMap, sub.essayMaxScore);
    } catch (err) {
      setGradeError(
        err instanceof Error ? err.message : 'Lỗi khi rà soát tự động bằng AI.'
      );
    } finally {
      setAiBusyKey(null);
    }
  };

  const handleSaveGrade = async (sub: ExamSubmission) => {
    const hasDetails = Object.keys(essayDetailsDraft).length > 0;
    const parsedInput = Number(essayScoreInput.replace(',', '.'));
    const score = hasDetails ? activeTotalFromDraft : parsedInput;

    if (Number.isNaN(score) || score < 0 || score > sub.essayMaxScore) {
      setGradeError(`Điểm tự luận phải nằm trong khoảng 0 đến ${sub.essayMaxScore}.`);
      return;
    }

    setGradeError(null);
    setSavingId(sub.id);
    try {
      const finalDetails = hasDetails ? essayDetailsDraft : undefined;
      if (onGradeSubmission) {
        await onGradeSubmission(sub.id, score, feedbackInput, finalDetails);
      } else {
        await updateSubmissionEssayGrade(sub.id, score, feedbackInput);
      }
      onSubmissionUpdated({
        ...sub,
        essayScore: Number(score.toFixed(2)),
        essayDetails: finalDetails,
        teacherFeedback: feedbackInput.trim() || undefined,
        status: 'graded',
      });
      setGradingId(null);
    } catch (err) {
      setGradeError(
        err instanceof Error ? err.message : 'Không thể lưu kết quả chấm bài.'
      );
    } finally {
      setSavingId(null);
    }
  };

  const renderGradebookTable = (items: ExamSubmission[]) => {
    const colCount = isAdminMode ? 10 : 7;

    return (
      <div className="overflow-x-auto">
        <table className="w-full text-left border-collapse text-sm">
          <thead>
            <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
              {isAdminMode && <th className="py-3.5 px-3 w-12 text-center">STT</th>}
              <th className="py-3.5 px-4">Thí sinh</th>
              {isAdminMode && <th className="py-3.5 px-4">Lớp</th>}
              <th className="py-3.5 px-4">Đề thi</th>
              <th className="py-3.5 px-4">Trắc nghiệm</th>
              <th className="py-3.5 px-4">Tự luận</th>
              {isAdminMode && <th className="py-3.5 px-4">Tổng điểm</th>}
              <th className="py-3.5 px-4">Trạng thái</th>
              <th className="py-3.5 px-4">Thời gian nộp</th>
              <th className="py-3.5 px-4 text-right">Thao tác</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200">
            {items.map((sub, idx) => {
              const exam = findExamForSubmission(sub);
              const essayQuestions =
                exam?.sections
                  .filter((s) => s.type === 'essay')
                  .flatMap((s) => s.questions) || [];
              const shortAnswerWithAttachments =
                exam?.sections
                  .filter((s) => s.type === 'short_answer')
                  .flatMap((s) => s.questions)
                  .filter((q) => (sub.essayAttachments?.[q.id]?.length || 0) > 0) || [];
              const isBusyAll = aiBusyKey === `${sub.id}:all`;
              const cls = resolveSubmissionClass(sub);
              const totalScore = getSubmissionTotalScore(sub);
              const maxTotal = Number((sub.maxAutoScore + sub.essayMaxScore).toFixed(2));

              return (
                <React.Fragment key={sub.id}>
                  <tr className="hover:bg-slate-50/60">
                    {isAdminMode && (
                      <td className="py-3.5 px-3 text-center text-xs text-slate-500 font-mono-tabular">
                        {idx + 1}
                      </td>
                    )}
                    <td className="py-3.5 px-4">
                      <div className="font-semibold text-slate-900">
                        {sub.studentName}
                      </div>
                      <div className="text-xs text-slate-500">
                        {sub.studentCode ? `SBD: ${sub.studentCode}` : 'Thí sinh'}
                        {!isAdminMode && cls.key !== '__UNASSIGNED__' ? ` · Lớp ${cls.label}` : ''}
                      </div>
                    </td>
                    {isAdminMode && (
                      <td className="py-3.5 px-4 whitespace-nowrap">
                        <span
                          className={`inline-block px-2 py-0.5 text-xs font-semibold rounded border ${
                            cls.key === '__UNASSIGNED__'
                              ? 'bg-slate-50 text-slate-500 border-slate-200'
                              : 'bg-sky-50 text-sky-800 border-sky-200'
                          }`}
                        >
                          {cls.key === '__UNASSIGNED__' ? 'Chưa phân lớp' : cls.label}
                        </span>
                      </td>
                    )}
                    <td className="py-3.5 px-4 text-slate-800 max-w-xs truncate">
                      {sub.examTitle}
                    </td>
                    <td className="py-3.5 px-4 font-mono-tabular font-semibold text-sky-700 whitespace-nowrap">
                      {sub.autoTotalScore.toFixed(2).replace('.', ',')} /{' '}
                      {sub.maxAutoScore.toFixed(1).replace('.', ',')}
                    </td>
                    <td className="py-3.5 px-4 font-mono-tabular text-slate-800 whitespace-nowrap">
                      {typeof sub.essayScore === 'number'
                        ? `${sub.essayScore.toFixed(2).replace('.', ',')} / ${sub.essayMaxScore.toFixed(1).replace('.', ',')}`
                        : 'Chưa chấm'}
                    </td>
                    {isAdminMode && (
                      <td className="py-3.5 px-4 font-mono-tabular font-bold text-slate-900 whitespace-nowrap">
                        {totalScore.toFixed(2).replace('.', ',')} /{' '}
                        {maxTotal.toFixed(1).replace('.', ',')}
                      </td>
                    )}
                    <td className="py-3.5 px-4 whitespace-nowrap">
                      {sub.status === 'graded' ? (
                        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          Đã chấm xong
                        </span>
                      ) : (
                        <span className="text-xs font-medium text-amber-700">
                          Chờ chấm tự luận
                        </span>
                      )}
                    </td>
                    <td className="py-3.5 px-4 text-xs text-slate-500 whitespace-nowrap">
                      {formatDate(sub.submittedAt)}
                    </td>
                    <td className="py-3.5 px-4 text-right whitespace-nowrap space-x-2">
                      <button
                        type="button"
                        onClick={() => onInspectSubmission(sub)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-sky-700 border border-sky-200 hover:bg-sky-50 rounded-lg transition-colors cursor-pointer"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        Xem chi tiết
                      </button>
                      {isAdminMode && (
                        <button
                          type="button"
                          onClick={() =>
                            gradingId === sub.id ? setGradingId(null) : openGrading(sub)
                          }
                          className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border rounded-lg transition-colors cursor-pointer ${
                            gradingId === sub.id
                              ? 'border-sky-700 bg-sky-700 text-white'
                              : 'border-slate-200 text-slate-700 hover:bg-slate-100'
                          }`}
                        >
                          <GraduationCap className="w-3.5 h-3.5" />
                          Chấm từng ý
                        </button>
                      )}
                      {onDeleteSubmission && (isAdminMode || sub.status !== 'graded') && (
                        confirmDeleteId === sub.id ? (
                          <span className="inline-flex items-center gap-1.5 ml-1">
                            <button
                              type="button"
                              disabled={deletingId === sub.id}
                              onClick={() => handleConfirmDelete(sub.id)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-white bg-red-600 hover:bg-red-700 disabled:opacity-60 rounded-lg cursor-pointer"
                            >
                              {deletingId === sub.id && (
                                <Loader2 className="w-3 h-3 animate-spin" />
                              )}
                              Xác nhận huỷ
                            </button>
                            <button
                              type="button"
                              disabled={deletingId === sub.id}
                              onClick={() => setConfirmDeleteId(null)}
                              className="px-2.5 py-1.5 text-xs font-medium text-slate-600 border border-slate-200 hover:bg-slate-100 rounded-lg cursor-pointer"
                            >
                              Không
                            </button>
                          </span>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(sub.id)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-red-700 border border-red-200 hover:bg-red-50 rounded-lg transition-colors cursor-pointer"
                            title={
                              isAdminMode
                                ? 'Huỷ và xoá bài nộp này khỏi bảng điểm'
                                : 'Huỷ bài nộp đã gửi cho giáo viên'
                            }
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            Huỷ bài nộp
                          </button>
                        )
                      )}
                    </td>
                  </tr>

                  {/* Teacher-Only Per-Question & Per-Item Grading Drawer */}
                  {isAdminMode && gradingId === sub.id && (
                    <tr className="bg-slate-50/90">
                      <td colSpan={colCount} className="p-5 sm:p-6 space-y-5">
                        {/* Panel Header */}
                        <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-200">
                          <div>
                            <h3 className="font-display text-base font-bold text-slate-900">
                              Chấm tự luận theo từng ý &amp; Nhận xét mực đỏ — {sub.studentName}
                              {cls.key !== '__UNASSIGNED__' ? ` (Lớp ${cls.label})` : ''}
                            </h3>
                            <p className="text-xs text-slate-500 mt-0.5">
                              Chức năng chỉ dành cho giáo viên: chấm điểm từng ý, ghi lỗi mực đỏ và dùng AI rà soát đối chiếu đáp án chuẩn.
                            </p>
                          </div>

                          <div className="flex flex-wrap items-center gap-3">
                            <div className="text-xs font-mono-tabular font-semibold text-slate-800 bg-white border border-slate-200 px-3 py-1.5 rounded-lg">
                              Tổng Phần IV:{' '}
                              <span className="text-sky-700 text-sm">
                                {(essayQuestions.length > 0
                                  ? activeTotalFromDraft
                                  : Number(essayScoreInput.replace(',', '.')) || 0
                                )
                                  .toFixed(2)
                                  .replace('.', ',')}{' '}
                                / {sub.essayMaxScore.toFixed(2).replace('.', ',')} đ
                              </span>
                            </div>

                            {essayQuestions.length > 0 && getTeacherToken && (
                              <button
                                type="button"
                                disabled={Boolean(aiBusyKey)}
                                onClick={() => handleAiReview(sub)}
                                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-sky-700 hover:bg-sky-800 disabled:opacity-50 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                              >
                                {isBusyAll ? (
                                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                ) : (
                                  <Sparkles className="w-3.5 h-3.5" />
                                )}
                                {isBusyAll
                                  ? 'AI đang rà soát toàn bộ...'
                                  : 'Rà soát & Chấm AI toàn bộ'}
                              </button>
                            )}
                          </div>
                        </div>

                        {gradeError && (
                          <div className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-700">
                            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                            <span>{gradeError}</span>
                          </div>
                        )}

                        {/* Short-Answer Uploaded Images (if any) */}
                        {shortAnswerWithAttachments.length > 0 && (
                          <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-3">
                            <div className="text-xs font-bold text-slate-800">
                              Hình ảnh học sinh tải lên ở Phần III · Trả lời ngắn ({shortAnswerWithAttachments.length} câu)
                            </div>
                            <div className="space-y-3">
                              {shortAnswerWithAttachments.map((sq) => (
                                <div
                                  key={sq.id}
                                  className="rounded-lg border border-slate-200 bg-slate-50/70 p-3 space-y-2"
                                >
                                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                                    <span className="font-semibold text-slate-900">
                                      Câu {sq.number}:{' '}
                                      <span className="font-normal text-slate-600">
                                        Đáp số HS:{' '}
                                        <strong className="font-mono-tabular text-slate-900">
                                          {sub.answers[sq.id]?.trim() ? (
                                            <MathText text={sub.answers[sq.id]} />
                                          ) : (
                                            'Chưa nhập'
                                          )}
                                        </strong>
                                        {sq.correctAnswer ? (
                                          <>
                                            {' '}
                                            · Đáp án chuẩn:{' '}
                                            <strong className="font-mono-tabular text-emerald-700">
                                              <MathText text={sq.correctAnswer} />
                                            </strong>
                                          </>
                                        ) : null}
                                      </span>
                                    </span>
                                  </div>
                                  <EssayAttachmentGallery
                                    attachments={sub.essayAttachments![sq.id]}
                                    getAuthToken={getTeacherToken}
                                    compact
                                  />
                                </div>
                              ))}
                            </div>
                          </div>
                        )}

                        {/* Essay Questions List */}
                        <div className="space-y-5">
                          {essayQuestions.map((eq) => {
                            const qGrade = essayDetailsDraft[eq.id];
                            const itemsList = qGrade?.items || [];
                            const isBusyQ = aiBusyKey === `${sub.id}:${eq.id}`;
                            const showSol = Boolean(showSolutionMap[eq.id]);
                            const studentAns = sub.answers[eq.id] || '';

                            return (
                              <div
                                key={eq.id}
                                className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-4"
                              >
                                {/* Question Header */}
                                <div className="flex flex-wrap items-center justify-between gap-3">
                                  <div className="space-y-0.5">
                                    <div className="flex flex-wrap items-center gap-2">
                                      <span className="font-display text-sm font-bold text-slate-900">
                                        Câu {eq.number}
                                      </span>
                                      <span className="text-xs font-mono-tabular font-semibold text-sky-700">
                                        Đạt: {(qGrade?.score ?? 0).toFixed(2).replace('.', ',')} /{' '}
                                        {eq.points.toFixed(2).replace('.', ',')} đ
                                      </span>
                                    </div>
                                    <div className="text-xs text-slate-600 leading-relaxed">
                                      <MathText text={eq.prompt} />
                                    </div>
                                  </div>

                                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                                    {eq.solutionGuide && (
                                      <button
                                        type="button"
                                        onClick={() =>
                                          setShowSolutionMap((prev) => ({
                                            ...prev,
                                            [eq.id]: !prev[eq.id],
                                          }))
                                        }
                                        className="px-2.5 py-1.5 text-xs font-medium text-slate-600 border border-slate-200 hover:bg-slate-50 rounded-md cursor-pointer whitespace-nowrap"
                                      >
                                        {showSol ? 'Ẩn đáp án chuẩn' : 'Xem đáp án chuẩn'}
                                      </button>
                                    )}
                                    <button
                                      type="button"
                                      onClick={() => handleResetQuestionRubric(sub, eq)}
                                      title="Khôi phục danh sách ý theo biểu điểm gốc"
                                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-600 border border-slate-200 hover:bg-slate-50 rounded-md cursor-pointer whitespace-nowrap"
                                    >
                                      <RotateCcw className="w-3 h-3" />
                                      Khôi phục ý
                                    </button>
                                    {getTeacherToken && (
                                      <button
                                        type="button"
                                        disabled={Boolean(aiBusyKey)}
                                        onClick={() => handleAiReview(sub, eq.id)}
                                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-sky-800 bg-sky-50 border border-sky-200 hover:bg-sky-100 disabled:opacity-50 rounded-md transition-colors cursor-pointer whitespace-nowrap"
                                      >
                                        {isBusyQ ? (
                                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                        ) : (
                                          <Sparkles className="w-3.5 h-3.5" />
                                        )}
                                        {isBusyQ ? 'Đang chấm câu...' : 'Rà soát & Chấm AI câu này'}
                                      </button>
                                    )}
                                  </div>
                                </div>

                                {/* Student Work vs Official Solution */}
                                <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                                  <div className="bg-slate-50 border border-slate-200 rounded-lg p-3.5 space-y-2.5">
                                    <div className="flex flex-wrap items-center justify-between gap-2">
                                      <div className="text-[11px] font-semibold text-slate-500">
                                        Bài làm của học sinh:
                                      </div>
                                      {(sub.essayAttachments?.[eq.id]?.length || 0) > 0 && (
                                        <span className="text-[11px] font-medium text-sky-700">
                                          {sub.essayAttachments![eq.id].length} tệp đính kèm (AI có thể đọc trực tiếp)
                                        </span>
                                      )}
                                    </div>
                                    <div className="text-xs sm:text-sm text-slate-800 leading-relaxed">
                                      {studentAns.trim() ? (
                                        <MathText text={studentAns} />
                                      ) : (sub.essayAttachments?.[eq.id]?.length || 0) > 0 ? (
                                        <span className="text-slate-600 text-xs">
                                          Học sinh nộp bài qua tệp hình ảnh / tài liệu đính kèm bên dưới:
                                        </span>
                                      ) : (
                                        <span className="text-slate-400 italic">
                                          Thí sinh bỏ trống câu này.
                                        </span>
                                      )}
                                    </div>

                                    {(sub.essayAttachments?.[eq.id]?.length || 0) > 0 && (
                                      <EssayAttachmentGallery
                                        attachments={sub.essayAttachments![eq.id]}
                                        getAuthToken={getTeacherToken}
                                        compact
                                      />
                                    )}
                                  </div>

                                  {showSol && eq.solutionGuide && (
                                    <div className="bg-emerald-50/50 border border-emerald-200 rounded-lg p-3.5 space-y-1">
                                      <div className="text-[11px] font-semibold text-emerald-800">
                                        Đáp án &amp; Biểu điểm chuẩn:
                                      </div>
                                      <div className="text-xs sm:text-sm text-slate-800 leading-relaxed">
                                        <MathText text={eq.solutionGuide} />
                                      </div>
                                    </div>
                                  )}
                                </div>

                                {/* Per-Item Grading Rows */}
                                <div className="space-y-2.5">
                                  <div className="flex items-center justify-between">
                                    <span className="text-xs font-semibold text-slate-700">
                                      Bảng chấm chi tiết từng ý ({itemsList.length} ý):
                                    </span>
                                    <button
                                      type="button"
                                      onClick={() => handleAddSubItem(sub, eq)}
                                      className="inline-flex items-center gap-1 text-xs font-medium text-sky-700 hover:text-sky-800 cursor-pointer"
                                    >
                                      <Plus className="w-3.5 h-3.5" />
                                      Thêm ý chấm
                                    </button>
                                  </div>

                                  <div className="divide-y divide-slate-200 border border-slate-200 rounded-lg overflow-hidden">
                                    {itemsList.map((item) => {
                                      const isBusyItem =
                                        aiBusyKey === `${sub.id}:${eq.id}:${item.itemId}`;
                                      const st = getStatusLabel(item.status);

                                      return (
                                        <div
                                          key={item.itemId}
                                          className="p-3.5 bg-white space-y-2.5"
                                        >
                                          <div className="flex flex-wrap items-start justify-between gap-3">
                                            <div className="space-y-1 flex-1 min-w-[220px]">
                                              <div className="flex flex-wrap items-center gap-2">
                                                <input
                                                  type="text"
                                                  value={item.label}
                                                  onChange={(e) =>
                                                    handleItemChange(
                                                      sub,
                                                      eq.id,
                                                      item.itemId,
                                                      { label: e.target.value }
                                                    )
                                                  }
                                                  className="w-28 px-2 py-0.5 text-xs font-semibold text-slate-900 border border-slate-200 rounded bg-slate-50"
                                                  aria-label="Tên ý"
                                                />
                                                <span className={`text-[11px] font-semibold ${st.cls}`}>
                                                  {st.text}
                                                </span>
                                                {item.aiReviewed && (
                                                  <span className="text-[11px] font-medium text-sky-700">
                                                    · AI đã rà soát
                                                  </span>
                                                )}
                                              </div>
                                              {item.description && (
                                                <div className="text-xs text-slate-600 leading-relaxed">
                                                  <MathText text={item.description} />
                                                </div>
                                              )}
                                            </div>

                                            <div className="flex flex-wrap items-center gap-2 shrink-0">
                                              <label className="inline-flex items-center gap-1 text-xs text-slate-600">
                                                <span>Điểm:</span>
                                                <input
                                                  type="number"
                                                  step="0.05"
                                                  min={0}
                                                  max={item.maxPoints}
                                                  value={item.score}
                                                  onChange={(e) =>
                                                    handleItemChange(
                                                      sub,
                                                      eq.id,
                                                      item.itemId,
                                                      {
                                                        score:
                                                          Number(e.target.value) || 0,
                                                      }
                                                    )
                                                  }
                                                  className="w-16 px-2 py-1 text-xs font-mono-tabular font-semibold text-slate-900 border border-slate-300 rounded bg-white"
                                                />
                                              </label>

                                              <label className="inline-flex items-center gap-1 text-xs text-slate-500">
                                                <span>/ Tối đa</span>
                                                <input
                                                  type="number"
                                                  step="0.05"
                                                  min={0.05}
                                                  max={eq.points}
                                                  value={item.maxPoints}
                                                  onChange={(e) =>
                                                    handleItemChange(
                                                      sub,
                                                      eq.id,
                                                      item.itemId,
                                                      {
                                                        maxPoints:
                                                          Number(e.target.value) ||
                                                          0.25,
                                                      }
                                                    )
                                                  }
                                                  className="w-16 px-2 py-1 text-xs font-mono-tabular text-slate-700 border border-slate-200 rounded bg-slate-50"
                                                />
                                                <span>đ</span>
                                              </label>

                                              {getTeacherToken && (
                                                <button
                                                  type="button"
                                                  disabled={Boolean(aiBusyKey)}
                                                  onClick={() =>
                                                    handleAiReview(
                                                      sub,
                                                      eq.id,
                                                      item.itemId
                                                    )
                                                  }
                                                  className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-sky-700 border border-sky-200 bg-sky-50/70 hover:bg-sky-100 disabled:opacity-50 rounded cursor-pointer whitespace-nowrap"
                                                >
                                                  {isBusyItem ? (
                                                    <Loader2 className="w-3 h-3 animate-spin" />
                                                  ) : (
                                                    <Sparkles className="w-3 h-3" />
                                                  )}
                                                  {isBusyItem
                                                    ? 'Đang rà soát...'
                                                    : 'Rà soát & Chấm AI ý này'}
                                                </button>
                                              )}

                                              {itemsList.length > 1 && (
                                                <button
                                                  type="button"
                                                  onClick={() =>
                                                    handleRemoveSubItem(
                                                      sub,
                                                      eq.id,
                                                      item.itemId
                                                    )
                                                  }
                                                  title="Xoá ý này"
                                                  className="p-1 text-slate-400 hover:text-red-600 cursor-pointer"
                                                >
                                                  <Trash2 className="w-3.5 h-3.5" />
                                                </button>
                                              )}
                                            </div>
                                          </div>

                                          {/* Red-Ink Comment for this sub-item */}
                                          <div className="space-y-1.5">
                                            <div className="flex items-center gap-1.5 text-[11px] font-semibold text-red-700">
                                              <PenLine className="w-3 h-3" />
                                              <span>Góp ý mực đỏ cho {item.label}:</span>
                                            </div>
                                            <input
                                              type="text"
                                              value={item.redInkComment}
                                              onChange={(e) =>
                                                handleItemChange(
                                                  sub,
                                                  eq.id,
                                                  item.itemId,
                                                  { redInkComment: e.target.value }
                                                )
                                              }
                                              placeholder="Nhập nhận xét mực đỏ cho ý này (có thể chèn công thức $...$)..."
                                              className="w-full px-3 py-1.5 text-xs font-medium text-red-800 placeholder:text-red-300 bg-red-50/50 border border-red-200 rounded-md focus:outline-none focus:ring-2 focus:ring-red-500"
                                            />

                                            <div className="flex flex-wrap items-center gap-1.5">
                                              {RED_INK_QUICK_STAMPS.map((stamp) => (
                                                <button
                                                  key={stamp}
                                                  type="button"
                                                  onClick={() =>
                                                    handleAppendStamp(
                                                      sub,
                                                      eq.id,
                                                      item.itemId,
                                                      stamp
                                                    )
                                                  }
                                                  className="px-2 py-0.5 text-[11px] text-red-700 bg-white border border-red-200 hover:bg-red-50 rounded cursor-pointer"
                                                >
                                                  + {stamp}
                                                </button>
                                              ))}
                                            </div>

                                            {item.redInkComment.includes('$') && (
                                              <div className="text-xs text-red-700 bg-red-50/70 border border-red-100 rounded px-2.5 py-1.5">
                                                <MathText text={item.redInkComment} />
                                              </div>
                                            )}
                                          </div>
                                        </div>
                                      );
                                    })}
                                  </div>
                                </div>

                                {/* Question-level Red-Ink Feedback */}
                                <div className="pt-1 space-y-1.5">
                                  <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-red-700">
                                    <PenLine className="w-3.5 h-3.5" />
                                    Lời phê mực đỏ tổng quát cho Câu {eq.number}:
                                  </label>
                                  <input
                                    type="text"
                                    value={qGrade?.redInkComment || ''}
                                    onChange={(e) =>
                                      handleQuestionCommentChange(eq.id, e.target.value)
                                    }
                                    placeholder={`Nhận xét tổng quát Câu ${eq.number} (hiện bằng mực đỏ trên bài học sinh)...`}
                                    className="w-full px-3 py-2 text-xs font-medium text-red-800 placeholder:text-red-300 bg-red-50/40 border border-red-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-red-500"
                                  />
                                  {qGrade?.redInkComment?.includes('$') && (
                                    <div className="text-xs text-red-700 bg-red-50/60 border border-red-100 rounded px-3 py-1.5">
                                      <MathText text={qGrade.redInkComment} />
                                    </div>
                                  )}
                                </div>
                              </div>
                            );
                          })}
                        </div>

                        {/* Bottom Overall Feedback & Save Bar */}
                        <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-end gap-4">
                          <div className="w-40">
                            <label className="block text-xs font-medium text-slate-600 mb-1">
                              Điểm Phần IV (0 – {sub.essayMaxScore})
                            </label>
                            <input
                              type="text"
                              value={
                                essayQuestions.length > 0
                                  ? activeTotalFromDraft.toFixed(2)
                                  : essayScoreInput
                              }
                              readOnly={essayQuestions.length > 0}
                              onChange={(e) => setEssayScoreInput(e.target.value)}
                              className="w-full px-3 py-2 text-sm font-mono-tabular font-semibold bg-slate-50 border border-slate-300 rounded-lg text-slate-900"
                            />
                          </div>

                          <div className="flex-1 min-w-[260px]">
                            <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-red-700 mb-1">
                              <PenLine className="w-3.5 h-3.5" />
                              Nhận xét chung toàn bài (hiển thị mực đỏ cho học sinh)
                            </label>
                            <input
                              type="text"
                              value={feedbackInput}
                              onChange={(e) => setFeedbackInput(e.target.value)}
                              placeholder="Ghi lời phê chung cho phần tự luận của học sinh..."
                              className="w-full px-3 py-2 text-sm font-medium text-red-800 placeholder:text-red-300 bg-red-50/40 border border-red-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-red-500"
                            />
                          </div>

                          <button
                            type="button"
                            onClick={() => handleSaveGrade(sub)}
                            disabled={savingId === sub.id}
                            className="inline-flex items-center gap-1.5 px-5 py-2.5 text-sm font-semibold text-white bg-sky-700 hover:bg-sky-800 disabled:opacity-60 rounded-lg cursor-pointer whitespace-nowrap"
                          >
                            <Save className="w-4 h-4" />
                            {savingId === sub.id ? 'Đang lưu...' : 'Lưu điểm & Lời phê'}
                          </button>
                        </div>
                      </td>
                    </tr>
                  )}
                </React.Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
    );
  };

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-8 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1">
          <h1 className="font-display text-2xl font-bold text-slate-900">
            {isAdminMode
              ? 'Bảng Điểm & Chấm Bài Tự Luận (Giáo Viên)'
              : 'Lịch Sử Bài Thi Của Bạn'}
          </h1>
          <p className="text-sm text-slate-600">
            {isAdminMode
              ? 'Theo dõi bài nộp phân theo từng lớp học, chấm chi tiết từng ý tự luận, ghi nhận xét mực đỏ và xuất bảng điểm Excel.'
              : 'Xem lại điểm số các lần thi, góp ý mực đỏ của giáo viên và đối chiếu đáp án.'}
          </p>
        </div>

        {isAdminMode && submissions.length > 0 && (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setGroupByClass((v) => !v)}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold border rounded-lg transition-colors cursor-pointer ${
                groupByClass
                  ? 'bg-sky-50 text-sky-800 border-sky-200 hover:bg-sky-100'
                  : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
              }`}
            >
              {groupByClass ? <Layers className="w-3.5 h-3.5" /> : <List className="w-3.5 h-3.5" />}
              {groupByClass ? 'Đang nhóm theo lớp' : 'Đang xem gộp tất cả'}
            </button>

            <button
              type="button"
              disabled={exportingExcel || filteredSubmissions.length === 0}
              onClick={() => {
                const selectedOpt = classFilterOptions.find(
                  (o) => o.key === effectiveClassFilter
                );
                const suffix =
                  effectiveClassFilter !== 'ALL' && selectedOpt
                    ? `-${selectedOpt.label.toLowerCase().replace(/[^a-z0-9]+/gi, '-')}`
                    : '';
                handleExportGradebookExcel(filteredSubmissions, suffix);
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200 hover:bg-emerald-100 disabled:opacity-50 rounded-lg transition-colors cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              {exportingExcel
                ? 'Đang xuất...'
                : `Xuất bảng điểm Excel (${filteredSubmissions.length})`}
            </button>
          </div>
        )}
      </div>

      {actionError && (
        <div className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{actionError}</span>
        </div>
      )}

      {submissions.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-12 text-center space-y-2">
          <ClipboardList className="w-8 h-8 text-slate-400 mx-auto" />
          <div className="text-base font-semibold text-slate-900">
            Chưa có bài thi nào được nộp
          </div>
          <p className="text-sm text-slate-500">
            Hãy chọn một đề thi trong Phòng thi để bắt đầu làm bài.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {isAdminMode && (
            <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
              <div className="flex flex-wrap items-center gap-2.5">
                <div className="relative flex-1 min-w-[200px]">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Tìm tên học sinh, SBD, lớp, đề thi..."
                    className="w-full pl-8 pr-3 py-1.5 text-xs border border-slate-300 rounded-lg"
                  />
                </div>

                <div className="relative inline-flex items-center">
                  <Filter className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 pointer-events-none" />
                  <select
                    aria-label="Lọc theo lớp"
                    value={effectiveClassFilter}
                    onChange={(e) => setSelectedClassFilter(e.target.value)}
                    className="pl-8 pr-7 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg cursor-pointer"
                  >
                    <option value="ALL">Tất cả các lớp ({submissions.length})</option>
                    {classFilterOptions.map((opt) => (
                      <option key={opt.key} value={opt.key}>
                        {opt.key === '__UNASSIGNED__' ? opt.label : `Lớp ${opt.label}`} ({opt.count})
                      </option>
                    ))}
                  </select>
                </div>

                {examFilterOptions.length > 1 && (
                  <select
                    aria-label="Lọc theo đề thi"
                    value={selectedExamFilter}
                    onChange={(e) => setSelectedExamFilter(e.target.value)}
                    className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg max-w-[220px] truncate cursor-pointer"
                  >
                    <option value="ALL">Tất cả đề thi</option>
                    {examFilterOptions.map((ex) => (
                      <option key={ex.id} value={ex.id}>
                        {ex.title}
                      </option>
                    ))}
                  </select>
                )}

                <select
                  aria-label="Lọc theo trạng thái chấm"
                  value={selectedStatusFilter}
                  onChange={(e) =>
                    setSelectedStatusFilter(e.target.value as 'ALL' | 'submitted' | 'graded')
                  }
                  className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg cursor-pointer"
                >
                  <option value="ALL">Tất cả trạng thái</option>
                  <option value="submitted">Chờ chấm tự luận</option>
                  <option value="graded">Đã chấm xong</option>
                </select>

                <div className="relative inline-flex items-center">
                  <ArrowUpDown className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 pointer-events-none" />
                  <select
                    aria-label="Sắp xếp bảng điểm"
                    value={sortBy}
                    onChange={(e) => setSortBy(e.target.value as GradebookSortOption)}
                    className="pl-8 pr-7 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg cursor-pointer"
                  >
                    <option value="class_asc">Lớp (A → Z), rồi Tên</option>
                    <option value="newest">Mới nộp gần đây</option>
                    <option value="name_asc">Tên học sinh (A → Z)</option>
                    <option value="score_desc">Tổng điểm (Cao → Thấp)</option>
                    <option value="score_asc">Tổng điểm (Thấp → Cao)</option>
                  </select>
                </div>
              </div>

              {classFilterOptions.length >= 1 && (
                <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-slate-100">
                  <button
                    type="button"
                    onClick={() => setSelectedClassFilter('ALL')}
                    className={`px-2.5 py-1 text-xs font-medium rounded-lg border transition-colors cursor-pointer ${
                      effectiveClassFilter === 'ALL'
                        ? 'bg-sky-700 text-white border-sky-700'
                        : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    Tất cả các lớp ({submissions.length})
                  </button>
                  {classFilterOptions.map((opt) => (
                    <button
                      key={opt.key}
                      type="button"
                      onClick={() => setSelectedClassFilter(opt.key)}
                      className={`px-2.5 py-1 text-xs font-medium rounded-lg border transition-colors cursor-pointer ${
                        effectiveClassFilter === opt.key
                          ? 'bg-sky-700 text-white border-sky-700'
                          : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      {opt.key === '__UNASSIGNED__' ? opt.label : `Lớp ${opt.label}`} ({opt.count})
                      {opt.pendingCount > 0 && (
                        <span
                          className={`ml-1.5 text-[11px] font-semibold ${
                            effectiveClassFilter === opt.key
                              ? 'text-amber-200'
                              : 'text-amber-700'
                          }`}
                        >
                          · {opt.pendingCount} chờ chấm
                        </span>
                      )}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          {isAdminMode && filteredSubmissions.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-xl p-10 text-center text-sm text-slate-500 space-y-2">
              <div>Không tìm thấy bài nộp nào phù hợp với bộ lọc hiện tại.</div>
              <button
                type="button"
                onClick={() => {
                  setSearchQuery('');
                  setSelectedClassFilter('ALL');
                  setSelectedExamFilter('ALL');
                  setSelectedStatusFilter('ALL');
                }}
                className="text-xs font-semibold text-sky-700 hover:underline cursor-pointer"
              >
                Đặt lại bộ lọc
              </button>
            </div>
          ) : isAdminMode && groupByClass ? (
            <div className="space-y-5">
              {groupedByClassSections.map((group) => (
                <section
                  key={group.key}
                  className="bg-white border border-slate-200 rounded-xl overflow-hidden"
                >
                  <div className="px-5 py-3.5 bg-slate-50/90 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
                    <div className="flex flex-wrap items-center gap-3">
                      <h2 className="font-display text-base font-bold text-slate-900">
                        {group.key === '__UNASSIGNED__' ? group.label : `Lớp ${group.label}`}
                      </h2>
                      <span className="text-xs font-semibold text-sky-800 bg-sky-50 border border-sky-200 px-2.5 py-0.5 rounded">
                        {group.items.length} bài nộp
                      </span>
                      <span className="text-xs text-emerald-700 font-medium">
                        Đã chấm: {group.gradedCount}
                      </span>
                      {group.pendingCount > 0 && (
                        <span className="text-xs text-amber-700 font-medium">
                          Chờ chấm: {group.pendingCount}
                        </span>
                      )}
                      <span className="text-xs text-slate-600 font-mono-tabular">
                        TB hiện tại: {group.averageTotal.toFixed(2).replace('.', ',')} đ
                      </span>
                    </div>

                    <div className="flex items-center gap-2">
                      {effectiveClassFilter === 'ALL' && groupedByClassSections.length > 1 && (
                        <button
                          type="button"
                          onClick={() => setSelectedClassFilter(group.key)}
                          className="px-2.5 py-1 text-xs font-medium text-sky-700 border border-sky-200 hover:bg-sky-50 rounded-lg cursor-pointer"
                        >
                          Lọc riêng lớp này
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={exportingExcel}
                        onClick={() =>
                          handleExportGradebookExcel(
                            group.items,
                            `-${group.label.toLowerCase().replace(/[^a-z0-9]+/gi, '-')}`
                          )
                        }
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-emerald-800 bg-white border border-emerald-200 hover:bg-emerald-50 rounded-lg cursor-pointer"
                      >
                        <Download className="w-3.5 h-3.5" />
                        Xuất Excel lớp
                      </button>
                    </div>
                  </div>
                  {renderGradebookTable(group.items)}
                </section>
              ))}
            </div>
          ) : (
            <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              {renderGradebookTable(isAdminMode ? filteredSubmissions : submissions)}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
