import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronUp,
  Edit3,
  FileSpreadsheet,
  FileUp,
  Filter,
  Layers,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
  Wand2,
  X,
} from 'lucide-react';
import {
  getCognitiveLevelLabel,
  getMatrixTypeLabel,
  getRequirementForUnitLevel,
} from '../data/toan9HkiMatrix';
import {
  CognitiveLevel,
  ExamData,
  ExamMatrix,
  McqOption,
  MatrixUnit,
  QuestionBankItem,
  SectionType,
  TrueFalseSubItem,
} from '../types/exam';
import {
  cleanClassFilterName,
  extractGradeNumber,
  formatGradeDisplay,
  GRADE_OPTIONS,
  normalizeClassFilterKey,
  normalizeGradeValue,
} from '../utils/gradeClassification';
import { GeometryDiagram } from './GeometryDiagram';
import { MathAnswerEditor } from './MathAnswerEditor';
import { MathText } from './MathText';
import { MathTypeModal } from './MathTypeModal';

interface QuestionBankViewProps {
  getTeacherToken: () => Promise<string>;
  exams: ExamData[];
  availableClasses?: string[];
  onExamPublished: (exam: ExamData) => void;
}

type BankSubTab = 'matrix' | 'bank' | 'assemble';

const QUESTION_TYPES: SectionType[] = ['mcq', 'true_false', 'short_answer', 'essay'];
const COGNITIVE_LEVELS: CognitiveLevel[] = ['NB', 'TH', 'VD'];

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const res = typeof reader.result === 'string' ? reader.result : '';
      resolve(res.includes(',') ? res.split(',').pop() || '' : res);
    };
    reader.onerror = () => reject(new Error('Không thể đọc tệp đã chọn.'));
    reader.readAsDataURL(file);
  });
}

function matchesLevel(item: QuestionBankItem, level: CognitiveLevel): boolean {
  if (item.cognitiveLevel === level) return true;
  if (item.questionType === 'true_false' && item.subItemLevels) {
    return Object.values(item.subItemLevels).includes(level);
  }
  return false;
}

function countBankForMatrixCell(
  items: QuestionBankItem[],
  unitId: string,
  qType: SectionType,
  level: CognitiveLevel
): number {
  if (qType === 'true_false') {
    let subCount = 0;
    for (const q of items) {
      if (q.unitId !== unitId || q.questionType !== 'true_false') continue;
      if (q.subItemLevels && Object.keys(q.subItemLevels).length > 0) {
        for (const lv of Object.values(q.subItemLevels)) {
          if (lv === level) subCount += 1;
        }
      } else if (q.cognitiveLevel === level) {
        subCount += q.subItems?.length || 4;
      }
    }
    return subCount;
  }

  return items.filter(
    (q) =>
      q.unitId === unitId &&
      q.questionType === qType &&
      q.cognitiveLevel === level
  ).length;
}

function getDefaultPoints(qType: SectionType): number {
  switch (qType) {
    case 'mcq':
      return 0.25;
    case 'true_false':
      return 1.0;
    case 'short_answer':
      return 0.5;
    case 'essay':
      return 0.5;
  }
}

function createEmptyMatrixUnit(order: number): MatrixUnit {
  return {
    id: `u${order}-${Date.now().toString(36)}`,
    order,
    topicName: '',
    unitName: '',
    scorePercent: 25,
    requirements: { NB: '', TH: '', VD: '' },
    slots: {
      mcq: { NB: 2, TH: 1, VD: 0 },
      true_false: { NB: 0, TH: 0, VD: 0 },
      short_answer: { NB: 0, TH: 1, VD: 0 },
      essay: { NB: 0, TH: 0, VD: 1 },
    },
  };
}

export const QuestionBankView: React.FC<QuestionBankViewProps> = ({
  getTeacherToken,
  exams,
  availableClasses = [],
  onExamPublished,
}) => {
  const [subTab, setSubTab] = useState<BankSubTab>('matrix');
  const [matrices, setMatrices] = useState<ExamMatrix[]>([]);
  const [selectedMatrixId, setSelectedMatrixId] = useState<string>('');
  const [allQuestions, setAllQuestions] = useState<QuestionBankItem[]>([]);
  const [serverClasses, setServerClasses] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  // Grade (Khối 6,7,8,9) & Class (Lớp) filters
  const [gradeFilter, setGradeFilter] = useState<'all' | '6' | '7' | '8' | '9'>('all');
  const [classFilter, setClassFilter] = useState<string>('all');

  // Filters for Bank list
  const [topicFilter, setTopicFilter] = useState<string>('all');
  const [unitFilter, setUnitFilter] = useState<string>('all');
  const [typeFilter, setTypeFilter] = useState<'all' | SectionType>('all');
  const [levelFilter, setLevelFilter] = useState<'all' | CognitiveLevel>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [expandedGuides, setExpandedGuides] = useState<Record<string, boolean>>({});
  const [expandedUnitsInMatrix, setExpandedUnitsInMatrix] = useState<Record<string, boolean>>({});

  // Import & Matrix PDF actions
  const [importExamId, setImportExamId] = useState<string>(exams[0]?.id || '');
  const [isImportingExam, setIsImportingExam] = useState(false);
  const [isParsingMatrix, setIsParsingMatrix] = useState(false);

  // Matrix & Spec Editor Modal state
  const [matrixModalOpen, setMatrixModalOpen] = useState(false);
  const [editingMatrixId, setEditingMatrixId] = useState<string | null>(null);
  const [matrixFormName, setMatrixFormName] = useState('');
  const [matrixFormSubject, setMatrixFormSubject] = useState('TOÁN HỌC');
  const [matrixFormGrade, setMatrixFormGrade] = useState('LỚP 9');
  const [matrixFormClassName, setMatrixFormClassName] = useState('');
  const [matrixFormSemester, setMatrixFormSemester] = useState('Học kì I');
  const [matrixFormUnits, setMatrixFormUnits] = useState<MatrixUnit[]>([]);
  const [isSavingMatrix, setIsSavingMatrix] = useState(false);
  const [confirmDeleteMatrixId, setConfirmDeleteMatrixId] = useState<string | null>(null);
  const [isDeletingMatrix, setIsDeletingMatrix] = useState(false);

  // Add / Edit Question Modal state
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [formGrade, setFormGrade] = useState<string>('LỚP 9');
  const [formClassName, setFormClassName] = useState<string>('');
  const [formUnitId, setFormUnitId] = useState<string>('');
  const [formType, setFormType] = useState<SectionType>('mcq');
  const [formLevel, setFormLevel] = useState<CognitiveLevel>('NB');
  const [formPoints, setFormPoints] = useState<string>('0.25');
  const [formSpecCode, setFormSpecCode] = useState<string>('');
  const [formOutcome, setFormOutcome] = useState<string>('');
  const [formPrompt, setFormPrompt] = useState<string>('');
  const [formOptions, setFormOptions] = useState<McqOption[]>([
    { label: 'A', text: '' },
    { label: 'B', text: '' },
    { label: 'C', text: '' },
    { label: 'D', text: '' },
  ]);
  const [formCorrectOption, setFormCorrectOption] = useState<'A' | 'B' | 'C' | 'D'>('A');
  const [formSubItems, setFormSubItems] = useState<TrueFalseSubItem[]>([
    { key: 'a', text: '', correctAnswer: true },
    { key: 'b', text: '', correctAnswer: true },
    { key: 'c', text: '', correctAnswer: false },
    { key: 'd', text: '', correctAnswer: false },
  ]);
  const [formSubLevels, setFormSubLevels] = useState<
    Record<'a' | 'b' | 'c' | 'd', CognitiveLevel>
  >({
    a: 'NB',
    b: 'NB',
    c: 'TH',
    d: 'TH',
  });
  const [formShortAnswer, setFormShortAnswer] = useState<string>('');
  const [formSolutionGuide, setFormSolutionGuide] = useState<string>('');
  const [formAiNote, setFormAiNote] = useState<string>('');
  const [isGeneratingQuestion, setIsGeneratingQuestion] = useState(false);
  const [isSavingQuestion, setIsSavingQuestion] = useState(false);

  // MathType modal binding
  const [mathModalState, setMathModalState] = useState<{
    isOpen: boolean;
    label: string;
    insertFn: ((snippet: string) => void) | null;
  }>({ isOpen: false, label: '', insertFn: null });

  // Assemble Exam state
  const [examTitle, setExamTitle] = useState<string>('Đề kiểm tra Cuối Học kì I - Toán 9 (Theo Ma trận)');
  const [examCode, setExamCode] = useState<string>('ĐỀ SỐ 2');
  const [examSchool, setExamSchool] = useState<string>('');
  const [examSchoolYear, setExamSchoolYear] = useState<string>('NĂM HỌC 2026 - 2027');
  const [examGrade, setExamGrade] = useState<string>('LỚP 9');
  const [examClassName, setExamClassName] = useState<string>('');
  const [examDuration, setExamDuration] = useState<string>('90');
  const [slotOverrides, setSlotOverrides] = useState<Record<string, string>>({});
  const [isAssembling, setIsAssembling] = useState(false);

  const loadBankData = useCallback(
    async (preferredMatrixId?: string) => {
      setLoading(true);
      setErrorMsg(null);
      try {
        const token = await getTeacherToken();
        const res = await fetch('/api/admin/question-bank', {
          headers: { Authorization: `Bearer ${token}` },
        });
        const data = (await res.json()) as {
          matrices?: ExamMatrix[];
          questions?: QuestionBankItem[];
          availableClasses?: string[];
          error?: string;
        };
        if (!res.ok) {
          throw new Error(data.error || 'Không thể tải dữ liệu kho câu hỏi.');
        }
        const loadedMatrices = data.matrices || [];
        setMatrices(loadedMatrices);
        setAllQuestions(data.questions || []);
        setServerClasses(data.availableClasses || []);
        setSelectedMatrixId((prev) => {
          if (preferredMatrixId && loadedMatrices.some((m) => m.id === preferredMatrixId)) {
            return preferredMatrixId;
          }
          if (prev && loadedMatrices.some((m) => m.id === prev)) {
            return prev;
          }
          return loadedMatrices[0]?.id || '';
        });
      } catch (err) {
        setErrorMsg(
          err instanceof Error ? err.message : 'Lỗi kết nối khi tải kho câu hỏi.'
        );
      } finally {
        setLoading(false);
      }
    },
    [getTeacherToken]
  );

  useEffect(() => {
    void loadBankData();
  }, [loadBankData]);

  useEffect(() => {
    if (!importExamId && exams.length > 0) {
      setImportExamId(exams[0].id);
    }
  }, [exams, importExamId]);

  const knownClasses = useMemo(() => {
    const map = new Map<string, string>();
    const add = (raw?: string) => {
      const cleaned = cleanClassFilterName(raw);
      const key = normalizeClassFilterKey(cleaned);
      if (key && !map.has(key)) map.set(key, cleaned);
    };
    availableClasses.forEach(add);
    serverClasses.forEach(add);
    matrices.forEach((m) => add(m.className));
    allQuestions.forEach((q) => add(q.className));
    exams.forEach((e) => add(e.className));
    return Array.from(map.values()).sort((a, b) =>
      a.localeCompare(b, 'vi', { numeric: true, sensitivity: 'base' })
    );
  }, [availableClasses, serverClasses, matrices, allQuestions, exams]);

  const filteredMatrices = useMemo(() => {
    return matrices.filter((m) => {
      if (gradeFilter !== 'all' && extractGradeNumber(m.grade) !== gradeFilter) {
        return false;
      }
      if (classFilter === '__GENERAL__') {
        return !m.className;
      }
      if (classFilter !== 'all') {
        // Keep matrices tagged for this class or general matrices of this grade
        return !m.className || normalizeClassFilterKey(m.className) === classFilter;
      }
      return true;
    });
  }, [matrices, gradeFilter, classFilter]);

  const activeMatrix = useMemo(
    () =>
      filteredMatrices.find((m) => m.id === selectedMatrixId) ||
      filteredMatrices[0] ||
      matrices.find((m) => m.id === selectedMatrixId) ||
      matrices[0] ||
      null,
    [filteredMatrices, matrices, selectedMatrixId]
  );

  // Sync Assemble defaults when switching matrix
  useEffect(() => {
    if (!activeMatrix) return;
    setExamGrade(normalizeGradeValue(activeMatrix.grade, 'LỚP 9'));
    if (classFilter !== 'all' && classFilter !== '__GENERAL__') {
      const matched = knownClasses.find((c) => normalizeClassFilterKey(c) === classFilter);
      setExamClassName(matched || activeMatrix.className || '');
    } else {
      setExamClassName(activeMatrix.className || '');
    }
    const gradeLabel = formatGradeDisplay(activeMatrix.grade);
    setExamTitle((prev) => {
      if (!prev || prev.startsWith('Đề kiểm tra Cuối Học kì I - Toán') || prev.startsWith('Đề kiểm tra theo ')) {
        return `Đề kiểm tra ${activeMatrix.semester} - ${gradeLabel} (${activeMatrix.subject})`;
      }
      return prev;
    });
  }, [activeMatrix, classFilter, knownClasses]);

  // Questions scoped to the active matrix + optional Khối / Lớp filter
  const questions = useMemo(() => {
    return allQuestions.filter((q) => {
      if (activeMatrix && q.matrixId !== activeMatrix.id) return false;
      if (gradeFilter !== 'all') {
        const qGradeNum = extractGradeNumber(q.grade || activeMatrix?.grade);
        if (qGradeNum && qGradeNum !== gradeFilter) return false;
      }
      if (classFilter === '__GENERAL__') {
        if (q.className) return false;
      } else if (classFilter !== 'all') {
        if (normalizeClassFilterKey(q.className) !== classFilter) return false;
      }
      return true;
    });
  }, [allQuestions, activeMatrix, gradeFilter, classFilter]);

  const distinctTopics = useMemo(() => {
    if (!activeMatrix) return [];
    const seen = new Set<string>();
    const list: string[] = [];
    for (const u of activeMatrix.units) {
      if (!seen.has(u.topicName)) {
        seen.add(u.topicName);
        list.push(u.topicName);
      }
    }
    return list;
  }, [activeMatrix]);

  const visibleUnitsForTopic = useMemo(() => {
    if (!activeMatrix) return [];
    if (topicFilter === 'all') return activeMatrix.units;
    return activeMatrix.units.filter((u) => u.topicName === topicFilter);
  }, [activeMatrix, topicFilter]);

  const filteredQuestions = useMemo(() => {
    const qLower = searchQuery.trim().toLowerCase();
    return questions.filter((q) => {
      if (topicFilter !== 'all' && q.topicName !== topicFilter) return false;
      if (unitFilter !== 'all' && q.unitId !== unitFilter) return false;
      if (typeFilter !== 'all' && q.questionType !== typeFilter) return false;
      if (levelFilter !== 'all' && !matchesLevel(q, levelFilter)) return false;
      if (qLower) {
        const hay = `${q.prompt} ${q.learningOutcome} ${q.unitName} ${q.topicName} ${q.specCode || ''}`.toLowerCase();
        if (!hay.includes(qLower)) return false;
      }
      return true;
    });
  }, [questions, topicFilter, unitFilter, typeFilter, levelFilter, searchQuery]);

  const typeLevelSummary = useMemo(() => {
    const table: Record<SectionType, Record<CognitiveLevel, number>> = {
      mcq: { NB: 0, TH: 0, VD: 0 },
      true_false: { NB: 0, TH: 0, VD: 0 },
      short_answer: { NB: 0, TH: 0, VD: 0 },
      essay: { NB: 0, TH: 0, VD: 0 },
    };
    for (const q of questions) {
      if (q.questionType === 'true_false') {
        for (const lv of COGNITIVE_LEVELS) {
          if (matchesLevel(q, lv)) table.true_false[lv] += 1;
        }
      } else {
        table[q.questionType][q.cognitiveLevel] += 1;
      }
    }
    return table;
  }, [questions]);

  const matrixTotals = useMemo(() => {
    if (!activeMatrix) {
      return { needNB: 0, needTH: 0, needVD: 0, percent: 0 };
    }
    let needNB = 0;
    let needTH = 0;
    let needVD = 0;
    let percent = 0;
    for (const u of activeMatrix.units) {
      percent += u.scorePercent || 0;
      for (const t of QUESTION_TYPES) {
        needNB += u.slots[t].NB || 0;
        needTH += u.slots[t].TH || 0;
        needVD += u.slots[t].VD || 0;
      }
    }
    return { needNB, needTH, needVD, percent };
  }, [activeMatrix]);

  const jumpToFilteredBank = (
    unitId: string,
    qType: SectionType,
    level: CognitiveLevel
  ) => {
    const unit = activeMatrix?.units.find((u) => u.id === unitId);
    setTopicFilter(unit ? unit.topicName : 'all');
    setUnitFilter(unitId);
    setTypeFilter(qType);
    setLevelFilter(level);
    setSubTab('bank');
  };

  const handleSelectGradeFilter = (nextGrade: 'all' | '6' | '7' | '8' | '9') => {
    setGradeFilter(nextGrade);
    setTopicFilter('all');
    setUnitFilter('all');
    setSlotOverrides({});
    setConfirmDeleteMatrixId(null);
    if (nextGrade !== 'all') {
      const match = matrices.find((m) => {
        if (extractGradeNumber(m.grade) !== nextGrade) return false;
        if (classFilter === '__GENERAL__') return !m.className;
        if (classFilter !== 'all') {
          return !m.className || normalizeClassFilterKey(m.className) === classFilter;
        }
        return true;
      });
      if (match) setSelectedMatrixId(match.id);
    }
  };

  const openCreateMatrixModal = () => {
    const defaultGrade =
      gradeFilter !== 'all'
        ? `LỚP ${gradeFilter}`
        : activeMatrix?.grade || 'LỚP 9';
    const defaultClass =
      classFilter !== 'all' && classFilter !== '__GENERAL__'
        ? knownClasses.find((c) => normalizeClassFilterKey(c) === classFilter) || ''
        : '';
    setEditingMatrixId(null);
    setMatrixFormName(`Ma trận & Đặc tả ${formatGradeDisplay(defaultGrade)} mới`);
    setMatrixFormSubject(activeMatrix?.subject || 'TOÁN HỌC');
    setMatrixFormGrade(defaultGrade);
    setMatrixFormClassName(defaultClass);
    setMatrixFormSemester(activeMatrix?.semester || 'Học kì I');
    setMatrixFormUnits([createEmptyMatrixUnit(1)]);
    setMatrixModalOpen(true);
    setErrorMsg(null);
  };

  const openEditMatrixModal = (matrix: ExamMatrix) => {
    setEditingMatrixId(matrix.id);
    setMatrixFormName(matrix.name);
    setMatrixFormSubject(matrix.subject);
    setMatrixFormGrade(normalizeGradeValue(matrix.grade, 'LỚP 9'));
    setMatrixFormClassName(matrix.className || '');
    setMatrixFormSemester(matrix.semester);
    setMatrixFormUnits(
      matrix.units.map((u) => ({
        ...u,
        requirements: { ...u.requirements },
        slots: {
          mcq: { ...u.slots.mcq },
          true_false: { ...u.slots.true_false },
          short_answer: { ...u.slots.short_answer },
          essay: { ...u.slots.essay },
        },
      }))
    );
    setMatrixModalOpen(true);
    setErrorMsg(null);
  };

  const handleSaveMatrix = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!matrixFormName.trim()) {
      setErrorMsg('Vui lòng nhập tên ma trận.');
      return;
    }
    const validUnits = matrixFormUnits
      .map((u, idx) => ({
        ...u,
        order: idx + 1,
        topicName: u.topicName.trim() || `Chủ đề ${idx + 1}`,
        unitName: u.unitName.trim() || `Đơn vị kiến thức ${idx + 1}`,
      }))
      .filter((u) => u.unitName.length > 0);
    if (validUnits.length === 0) {
      setErrorMsg('Ma trận cần ít nhất 1 đơn vị kiến thức.');
      return;
    }

    setIsSavingMatrix(true);
    setErrorMsg(null);
    try {
      const token = await getTeacherToken();
      const url = editingMatrixId
        ? `/api/admin/matrices/${encodeURIComponent(editingMatrixId)}`
        : '/api/admin/matrices';
      const method = editingMatrixId ? 'PUT' : 'POST';
      const res = await fetch(url, {
        method,
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          id: editingMatrixId || undefined,
          name: matrixFormName.trim(),
          subject: matrixFormSubject.trim() || 'TOÁN HỌC',
          grade: matrixFormGrade,
          className: cleanClassFilterName(matrixFormClassName),
          semester: matrixFormSemester.trim() || 'Học kì I',
          units: validUnits,
        }),
      });
      const data = (await res.json()) as { matrix?: ExamMatrix; error?: string };
      if (!res.ok || !data.matrix) {
        throw new Error(data.error || 'Không thể lưu ma trận & bảng đặc tả.');
      }
      setMatrixModalOpen(false);
      await loadBankData(data.matrix.id);
      setSelectedMatrixId(data.matrix.id);
      const savedNum = extractGradeNumber(data.matrix.grade);
      if (gradeFilter !== 'all' && savedNum && savedNum !== gradeFilter) {
        setGradeFilter(savedNum);
      }
      setStatusMsg(
        editingMatrixId
          ? `Đã cập nhật "${data.matrix.name}" (${formatGradeDisplay(data.matrix.grade)}${
              data.matrix.className ? ` · Lớp ${data.matrix.className}` : ''
            }).`
          : `Đã tạo mới ma trận "${data.matrix.name}" (${formatGradeDisplay(data.matrix.grade)}).`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Lỗi khi lưu ma trận.');
    } finally {
      setIsSavingMatrix(false);
    }
  };

  const handleDeleteCustomMatrix = async (matrixId: string) => {
    setIsDeletingMatrix(true);
    setErrorMsg(null);
    try {
      const token = await getTeacherToken();
      const res = await fetch(`/api/admin/matrices/${encodeURIComponent(matrixId)}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = (await res.json().catch(() => ({}))) as {
        deleted?: boolean;
        error?: string;
      };
      if (!res.ok) {
        throw new Error(data.error || 'Không thể xoá ma trận.');
      }
      setConfirmDeleteMatrixId(null);
      await loadBankData();
      setStatusMsg('Đã xoá ma trận tuỳ chỉnh khỏi hệ thống.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Lỗi khi xoá ma trận.');
    } finally {
      setIsDeletingMatrix(false);
    }
  };

  const openNewQuestionModal = (preset?: {
    unitId?: string;
    questionType?: SectionType;
    cognitiveLevel?: CognitiveLevel;
  }) => {
    const unit =
      activeMatrix?.units.find((u) => u.id === (preset?.unitId || unitFilter)) ||
      activeMatrix?.units[0];
    const qType =
      preset?.questionType || (typeFilter !== 'all' ? typeFilter : 'mcq');
    const level =
      preset?.cognitiveLevel || (levelFilter !== 'all' ? levelFilter : 'NB');

    const defaultGrade = activeMatrix?.grade
      ? normalizeGradeValue(activeMatrix.grade, 'LỚP 9')
      : gradeFilter !== 'all'
      ? `LỚP ${gradeFilter}`
      : 'LỚP 9';
    const defaultClass =
      classFilter !== 'all' && classFilter !== '__GENERAL__'
        ? knownClasses.find((c) => normalizeClassFilterKey(c) === classFilter) || ''
        : activeMatrix?.className || '';

    setEditingId(null);
    setFormGrade(defaultGrade);
    setFormClassName(defaultClass);
    setFormUnitId(unit?.id || activeMatrix?.units[0]?.id || 'u1-pt-he-pt');
    setFormType(qType);
    setFormLevel(level);
    setFormPoints(String(getDefaultPoints(qType)));
    setFormSpecCode('');
    setFormOutcome(getRequirementForUnitLevel(unit, level));
    setFormPrompt('');
    setFormOptions([
      { label: 'A', text: '' },
      { label: 'B', text: '' },
      { label: 'C', text: '' },
      { label: 'D', text: '' },
    ]);
    setFormCorrectOption('A');
    setFormSubItems([
      { key: 'a', text: '', correctAnswer: true },
      { key: 'b', text: '', correctAnswer: true },
      { key: 'c', text: '', correctAnswer: false },
      { key: 'd', text: '', correctAnswer: false },
    ]);
    setFormSubLevels({ a: 'NB', b: 'NB', c: 'TH', d: 'TH' });
    setFormShortAnswer('');
    setFormSolutionGuide('');
    setFormAiNote('');
    setEditorOpen(true);
  };

  const openEditQuestionModal = (item: QuestionBankItem) => {
    setEditingId(item.id);
    setFormGrade(
      normalizeGradeValue(item.grade || activeMatrix?.grade || 'LỚP 9', 'LỚP 9')
    );
    setFormClassName(item.className || '');
    setFormUnitId(item.unitId);
    setFormType(item.questionType);
    setFormLevel(item.cognitiveLevel);
    setFormPoints(String(item.points));
    setFormSpecCode(item.specCode || '');
    setFormOutcome(item.learningOutcome);
    setFormPrompt(item.prompt);
    setFormOptions(
      item.options && item.options.length === 4
        ? item.options
        : [
            { label: 'A', text: '' },
            { label: 'B', text: '' },
            { label: 'C', text: '' },
            { label: 'D', text: '' },
          ]
    );
    setFormCorrectOption(item.correctOption || 'A');
    setFormSubItems(
      item.subItems && item.subItems.length === 4
        ? item.subItems
        : [
            { key: 'a', text: '', correctAnswer: true },
            { key: 'b', text: '', correctAnswer: true },
            { key: 'c', text: '', correctAnswer: false },
            { key: 'd', text: '', correctAnswer: false },
          ]
    );
    setFormSubLevels({
      a: item.subItemLevels?.a || 'NB',
      b: item.subItemLevels?.b || 'NB',
      c: item.subItemLevels?.c || 'TH',
      d: item.subItemLevels?.d || 'TH',
    });
    setFormShortAnswer(item.correctAnswer || '');
    setFormSolutionGuide(item.solutionGuide || '');
    setFormAiNote('');
    setEditorOpen(true);
  };

  const handleUnitOrLevelChange = (nextUnitId: string, nextLevel: CognitiveLevel) => {
    setFormUnitId(nextUnitId);
    setFormLevel(nextLevel);
    const unit = activeMatrix?.units.find((u) => u.id === nextUnitId);
    if (unit) {
      setFormOutcome(getRequirementForUnitLevel(unit, nextLevel));
    }
  };

  const handleGenerateMatchingQuestion = async () => {
    if (!activeMatrix) return;
    setIsGeneratingQuestion(true);
    setErrorMsg(null);
    try {
      const token = await getTeacherToken();
      const res = await fetch('/api/admin/question-bank/generate-matching', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          matrixId: activeMatrix.id,
          unitId: formUnitId,
          questionType: formType,
          cognitiveLevel: formLevel,
          grade: formGrade,
          className: cleanClassFilterName(formClassName),
          customNote: formAiNote.trim(),
        }),
      });
      const data = (await res.json()) as {
        draftQuestion?: Partial<QuestionBankItem>;
        error?: string;
      };
      if (!res.ok || !data.draftQuestion) {
        throw new Error(data.error || 'Không thể sinh câu hỏi mẫu bằng AI.');
      }
      const d = data.draftQuestion;
      if (d.prompt) setFormPrompt(d.prompt);
      if (d.points) setFormPoints(String(d.points));
      if (d.specCode) setFormSpecCode(d.specCode);
      if (d.learningOutcome) setFormOutcome(d.learningOutcome);
      if (d.options && d.options.length === 4) setFormOptions(d.options);
      if (d.correctOption) setFormCorrectOption(d.correctOption);
      if (d.subItems && d.subItems.length === 4) setFormSubItems(d.subItems);
      if (d.subItemLevels) {
        setFormSubLevels({
          a: d.subItemLevels.a || 'NB',
          b: d.subItemLevels.b || 'NB',
          c: d.subItemLevels.c || 'TH',
          d: d.subItemLevels.d || 'TH',
        });
      }
      if (typeof d.correctAnswer === 'string') setFormShortAnswer(d.correctAnswer);
      if (typeof d.solutionGuide === 'string') setFormSolutionGuide(d.solutionGuide);
      setStatusMsg('AI đã biên soạn câu hỏi khớp Yêu cầu cần đạt — bạn có thể chỉnh sửa trước khi lưu.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Lỗi khi gọi AI biên soạn.');
    } finally {
      setIsGeneratingQuestion(false);
    }
  };

  const handleSaveQuestion = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeMatrix || !formPrompt.trim()) {
      setErrorMsg('Vui lòng nhập nội dung câu hỏi.');
      return;
    }

    setIsSavingQuestion(true);
    setErrorMsg(null);
    try {
      const token = await getTeacherToken();
      const unit = activeMatrix.units.find((u) => u.id === formUnitId);
      const payload: Partial<QuestionBankItem> = {
        id: editingId || undefined,
        matrixId: activeMatrix.id,
        grade: normalizeGradeValue(formGrade || activeMatrix.grade, activeMatrix.grade),
        className: cleanClassFilterName(formClassName),
        topicName: unit?.topicName || '',
        unitId: formUnitId,
        unitName: unit?.unitName || '',
        questionType: formType,
        cognitiveLevel: formLevel,
        subItemLevels: formType === 'true_false' ? formSubLevels : undefined,
        learningOutcome: formOutcome.trim(),
        specCode: formSpecCode.trim() || undefined,
        points: Number(formPoints) || getDefaultPoints(formType),
        prompt: formPrompt.trim(),
        options: formType === 'mcq' ? formOptions : undefined,
        correctOption: formType === 'mcq' ? formCorrectOption : undefined,
        subItems: formType === 'true_false' ? formSubItems : undefined,
        correctAnswer: formType === 'short_answer' ? formShortAnswer.trim() : undefined,
        solutionGuide: formSolutionGuide.trim() || undefined,
      };

      const res = await fetch('/api/admin/question-bank/questions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(payload),
      });
      const data = (await res.json()) as {
        question?: QuestionBankItem;
        error?: string;
      };
      if (!res.ok || !data.question) {
        throw new Error(data.error || 'Không thể lưu câu hỏi.');
      }

      const savedQ = data.question;
      setAllQuestions((prev) => {
        const exists = prev.some((q) => q.id === savedQ.id);
        return exists
          ? prev.map((q) => (q.id === savedQ.id ? savedQ : q))
          : [savedQ, ...prev];
      });
      setEditorOpen(false);
      setStatusMsg(
        editingId
          ? 'Đã cập nhật câu hỏi trong kho.'
          : 'Đã lưu câu hỏi mới vào kho theo đúng Bảng đặc tả.'
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Lỗi khi lưu câu hỏi.');
    } finally {
      setIsSavingQuestion(false);
    }
  };

  const handleDeleteQuestion = async (qId: string) => {
    setErrorMsg(null);
    try {
      const token = await getTeacherToken();
      const res = await fetch(
        `/api/admin/question-bank/questions/${encodeURIComponent(qId)}`,
        {
          method: 'DELETE',
          headers: { Authorization: `Bearer ${token}` },
        }
      );
      if (!res.ok) throw new Error('Không thể xoá câu hỏi khỏi kho.');
      setAllQuestions((prev) => prev.filter((q) => q.id !== qId));
      setStatusMsg('Đã xoá câu hỏi khỏi kho.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Lỗi khi xoá câu hỏi.');
    }
  };

  const handleImportFromExam = async () => {
    const selectedExam = exams.find((e) => e.id === importExamId);
    if (!selectedExam || !activeMatrix) return;

    setIsImportingExam(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const token = await getTeacherToken();
      const targetClass =
        classFilter !== 'all' && classFilter !== '__GENERAL__'
          ? knownClasses.find((c) => normalizeClassFilterKey(c) === classFilter) || ''
          : selectedExam.className || activeMatrix.className || '';
      const res = await fetch('/api/admin/question-bank/import-exam', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          matrixId: activeMatrix.id,
          examId: selectedExam.id,
          exam: selectedExam,
          grade: activeMatrix.grade,
          className: targetClass,
        }),
      });
      const data = (await res.json()) as {
        importedQuestions?: QuestionBankItem[];
        error?: string;
      };
      if (!res.ok || !data.importedQuestions) {
        throw new Error(data.error || 'Không thể phân loại câu hỏi từ đề thi.');
      }

      await loadBankData(activeMatrix.id);
      setStatusMsg(
        `Đã phân loại và nạp ${data.importedQuestions.length} câu hỏi từ "${selectedExam.title}" vào kho (${formatGradeDisplay(activeMatrix.grade)}${
          targetClass ? ` · Lớp ${targetClass}` : ''
        }).`
      );
      setSubTab('bank');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Lỗi khi nạp đề vào kho.');
    } finally {
      setIsImportingExam(false);
    }
  };

  const handleUploadMatrixFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setIsParsingMatrix(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const token = await getTeacherToken();
      const isText =
        file.type.startsWith('text/') ||
        file.name.toLowerCase().endsWith('.txt') ||
        file.name.toLowerCase().endsWith('.tex');
      const targetGrade = gradeFilter !== 'all' ? `LỚP ${gradeFilter}` : undefined;
      const targetClass =
        classFilter !== 'all' && classFilter !== '__GENERAL__'
          ? knownClasses.find((c) => normalizeClassFilterKey(c) === classFilter) || ''
          : undefined;
      const payload = isText
        ? {
            fileName: file.name,
            rawText: await file.text(),
            grade: targetGrade,
            className: targetClass,
          }
        : {
            fileName: file.name,
            mimeType: file.type || 'application/pdf',
            base64Data: await fileToBase64(file),
            grade: targetGrade,
            className: targetClass,
          };

      const res = await fetch('/api/admin/matrices/parse-pdf', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(payload),
      });
      const data = (await res.json()) as { matrix?: ExamMatrix; error?: string };
      if (!res.ok || !data.matrix) {
        throw new Error(data.error || 'Không thể trích xuất ma trận từ tệp.');
      }

      setSelectedMatrixId(data.matrix.id);
      const parsedGradeNum = extractGradeNumber(data.matrix.grade);
      if (parsedGradeNum && gradeFilter !== 'all') {
        setGradeFilter(parsedGradeNum);
      }
      await loadBankData(data.matrix.id);
      setStatusMsg(
        `Đã phân tích và lưu ma trận "${data.matrix.name}" (${formatGradeDisplay(
          data.matrix.grade
        )} · ${data.matrix.units.length} đơn vị kiến thức).`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Lỗi khi tải ma trận.');
    } finally {
      setIsParsingMatrix(false);
    }
  };

  // Compute planned slot picks for Assemble Exam preview
  interface PlannedSlot {
    slotKey: string;
    unit: MatrixUnit;
    questionType: SectionType;
    cognitiveLevel: CognitiveLevel;
    candidates: QuestionBankItem[];
    chosen: QuestionBankItem | null;
  }

  const plannedSlots: PlannedSlot[] = useMemo(() => {
    if (!activeMatrix) return [];
    const result: PlannedSlot[] = [];
    const autoUsed = new Set<string>();

    for (const unit of activeMatrix.units) {
      for (const qType of QUESTION_TYPES) {
        const counts = unit.slots[qType];
        if (qType === 'true_false') {
          const totalNeed = counts.NB + counts.TH + counts.VD;
          const qCount = totalNeed > 0 ? Math.max(1, Math.round(totalNeed / 4)) : 0;
          if (qCount === 0) continue;
          const candidates = questions.filter(
            (q) => q.unitId === unit.id && q.questionType === 'true_false'
          );
          for (let i = 0; i < qCount; i += 1) {
            const slotKey = `${unit.id}__tf__${i}`;
            const overrideId = slotOverrides[slotKey];
            const overridePick = overrideId
              ? candidates.find((c) => c.id === overrideId) || null
              : null;
            const autoPick =
              overridePick ||
              candidates.find((c) => !autoUsed.has(c.id)) ||
              null;
            if (autoPick) autoUsed.add(autoPick.id);
            result.push({
              slotKey,
              unit,
              questionType: 'true_false',
              cognitiveLevel: 'TH',
              candidates,
              chosen: autoPick,
            });
          }
          continue;
        }

        for (const level of COGNITIVE_LEVELS) {
          const need = counts[level] || 0;
          if (need <= 0) continue;
          const candidates = questions.filter(
            (q) =>
              q.unitId === unit.id &&
              q.questionType === qType &&
              q.cognitiveLevel === level
          );
          for (let i = 0; i < need; i += 1) {
            const slotKey = `${unit.id}__${qType}__${level}__${i}`;
            const overrideId = slotOverrides[slotKey];
            const overridePick = overrideId
              ? candidates.find((c) => c.id === overrideId) || null
              : null;
            const autoPick =
              overridePick ||
              candidates.find((c) => !autoUsed.has(c.id)) ||
              null;
            if (autoPick) autoUsed.add(autoPick.id);
            result.push({
              slotKey,
              unit,
              questionType: qType,
              cognitiveLevel: level,
              candidates,
              chosen: autoPick,
            });
          }
        }
      }
    }

    return result;
  }, [activeMatrix, questions, slotOverrides]);

  const handleCycleSlotQuestion = (slot: PlannedSlot) => {
    if (slot.candidates.length <= 1) return;
    const currentIdx = slot.chosen
      ? slot.candidates.findIndex((c) => c.id === slot.chosen!.id)
      : -1;
    const next = slot.candidates[(currentIdx + 1) % slot.candidates.length];
    if (next) {
      setSlotOverrides((prev) => ({ ...prev, [slot.slotKey]: next.id }));
    }
  };

  const handleAssembleAndPublish = async () => {
    if (!activeMatrix) return;
    const chosenIds = plannedSlots
      .map((s) => s.chosen?.id)
      .filter((id): id is string => Boolean(id));

    if (chosenIds.length === 0) {
      setErrorMsg('Chưa có câu hỏi nào được chọn từ ma trận để xuất đề.');
      return;
    }

    setIsAssembling(true);
    setErrorMsg(null);
    try {
      const token = await getTeacherToken();
      const res = await fetch('/api/admin/question-bank/assemble-exam', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          matrixId: activeMatrix.id,
          title: examTitle.trim(),
          examCode: examCode.trim(),
          school: examSchool.trim(),
          schoolYear: examSchoolYear.trim(),
          grade: examGrade,
          className: cleanClassFilterName(examClassName),
          durationMinutes: Number(examDuration) || 90,
          selectedQuestionIds: chosenIds,
        }),
      });
      const data = (await res.json()) as { exam?: ExamData; error?: string };
      if (!res.ok || !data.exam) {
        throw new Error(data.error || 'Không thể xuất đề thi từ ma trận.');
      }
      setStatusMsg(
        `Đã xuất đề "${data.exam.title}" (${formatGradeDisplay(data.exam.grade)}${
          data.exam.className ? ` · Lớp ${data.exam.className}` : ''
        }) vào Kho đề kiểm tra.`
      );
      onExamPublished(data.exam);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Lỗi khi xuất đề thi.');
    } finally {
      setIsAssembling(false);
    }
  };

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-8 space-y-6">
      <datalist id="qb-known-classes">
        {knownClasses.map((c) => (
          <option key={c} value={c} />
        ))}
      </datalist>

      {/* Header Section */}
      <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1.5">
            <div className="text-xs text-slate-500">
              Ngân hàng câu hỏi chuẩn GDPT 2018 · Phân loại theo Khối 6, 7, 8, 9 &amp; theo Lớp
            </div>
            <h1 className="font-display text-2xl font-bold text-slate-900">
              Kho câu hỏi &amp; Ma trận Bảng đặc tả
            </h1>
            {activeMatrix && (
              <div className="text-xs text-slate-600 flex flex-wrap items-center gap-x-2.5 gap-y-1">
                <span>{activeMatrix.subject}</span>
                <span aria-hidden="true">·</span>
                <span className="font-semibold text-sky-800">
                  {formatGradeDisplay(activeMatrix.grade)}
                </span>
                <span aria-hidden="true">·</span>
                <span>
                  {activeMatrix.className
                    ? `Lớp ${activeMatrix.className}`
                    : 'Dùng chung cả khối'}
                </span>
                <span aria-hidden="true">·</span>
                <span>{activeMatrix.semester}</span>
                <span aria-hidden="true">·</span>
                <span>
                  <strong className="text-slate-900 font-mono-tabular">
                    {questions.length}
                  </strong>{' '}
                  câu hỏi khớp bộ lọc
                </span>
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {activeMatrix && (
              <button
                type="button"
                onClick={() => openEditMatrixModal(activeMatrix)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-sky-800 bg-sky-50 border border-sky-200 hover:bg-sky-100 rounded-lg cursor-pointer transition-colors whitespace-nowrap"
              >
                <Edit3 className="w-3.5 h-3.5" />
                Cập nhật Ma trận &amp; Đặc tả
              </button>
            )}

            <button
              type="button"
              onClick={openCreateMatrixModal}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg cursor-pointer transition-colors whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              Tạo ma trận mới
            </button>

            <label className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg cursor-pointer transition-colors whitespace-nowrap">
              <FileUp className="w-3.5 h-3.5" />
              {isParsingMatrix ? 'Đang đọc Ma trận...' : 'Tải Ma trận PDF'}
              <input
                type="file"
                accept=".pdf,image/*,.txt,.tex"
                disabled={isParsingMatrix}
                onChange={handleUploadMatrixFile}
                className="hidden"
              />
            </label>

            <button
              type="button"
              onClick={() => openNewQuestionModal()}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-sky-700 hover:bg-sky-800 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
            >
              <Plus className="w-4 h-4" />
              Thêm câu hỏi vào kho
            </button>
          </div>
        </div>

        {/* Grade (Khối 6-9) & Class (Lớp) + Matrix Picker Bar */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 pt-3 border-t border-slate-100 items-center">
          <div className="lg:col-span-5 flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] font-semibold text-slate-500 mr-1">
              Khối:
            </span>
            {(['all', '6', '7', '8', '9'] as const).map((g) => (
              <button
                key={g}
                type="button"
                onClick={() => handleSelectGradeFilter(g)}
                className={`px-3 py-1.5 text-xs font-semibold rounded-lg border transition-colors cursor-pointer ${
                  gradeFilter === g
                    ? 'bg-slate-900 text-white border-slate-900'
                    : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                }`}
              >
                {g === 'all' ? 'Tất cả' : `Khối ${g}`}
              </button>
            ))}
          </div>

          <div className="lg:col-span-3">
            <select
              value={classFilter}
              onChange={(e) => {
                setClassFilter(e.target.value);
                setSlotOverrides({});
              }}
              aria-label="Lọc theo lớp"
              className="w-full px-3 py-2 text-xs font-medium bg-white border border-slate-300 rounded-lg text-slate-800"
            >
              <option value="all">Lớp: Tất cả lớp</option>
              <option value="__GENERAL__">Chỉ mục dùng chung cả khối</option>
              {knownClasses.map((cls) => (
                <option key={cls} value={normalizeClassFilterKey(cls)}>
                  Lớp {cls}
                </option>
              ))}
            </select>
          </div>

          <div className="lg:col-span-4 flex items-center gap-2">
            {filteredMatrices.length > 0 ? (
              <select
                value={activeMatrix?.id || ''}
                onChange={(e) => {
                  const nextId = e.target.value;
                  setSelectedMatrixId(nextId);
                  setTopicFilter('all');
                  setUnitFilter('all');
                  setSlotOverrides({});
                  setConfirmDeleteMatrixId(null);
                }}
                aria-label="Chọn ma trận đề thi"
                className="flex-1 min-w-0 px-3 py-2 text-xs font-medium bg-white border border-slate-300 rounded-lg text-slate-800 focus:outline-none focus:ring-2 focus:ring-sky-600"
              >
                {filteredMatrices.map((m) => (
                  <option key={m.id} value={m.id}>
                    [{formatGradeDisplay(m.grade)}
                    {m.className ? ` · ${m.className}` : ''}] {m.name}
                  </option>
                ))}
              </select>
            ) : (
              <div className="text-xs text-slate-500 flex-1">
                Chưa có ma trận riêng khớp bộ lọc Khối/Lớp này.
              </div>
            )}

            {activeMatrix && !activeMatrix.isDefault && (
              confirmDeleteMatrixId === activeMatrix.id ? (
                <span className="inline-flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    disabled={isDeletingMatrix}
                    onClick={() => handleDeleteCustomMatrix(activeMatrix.id)}
                    className="px-2.5 py-1.5 text-[11px] font-semibold text-white bg-red-600 hover:bg-red-700 rounded-lg cursor-pointer"
                  >
                    Xoá
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteMatrixId(null)}
                    className="px-2 py-1.5 text-[11px] text-slate-600 border border-slate-200 rounded-lg cursor-pointer"
                  >
                    Huỷ
                  </button>
                </span>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmDeleteMatrixId(activeMatrix.id)}
                  title="Xoá ma trận tuỳ chỉnh này"
                  className="p-2 text-red-700 border border-red-200 hover:bg-red-50 rounded-lg cursor-pointer shrink-0"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              )
            )}
          </div>
        </div>

        {/* Interactive Segmented Sub-navigation */}
        <div className="flex flex-wrap items-center justify-between gap-4 pt-3 border-t border-slate-100">
          <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
            <button
              type="button"
              onClick={() => setSubTab('matrix')}
              className={`inline-flex items-center gap-2 px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                subTab === 'matrix'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              Ma trận &amp; Bảng đặc tả
            </button>
            <button
              type="button"
              onClick={() => setSubTab('bank')}
              className={`inline-flex items-center gap-2 px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                subTab === 'bank'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Layers className="w-3.5 h-3.5" />
              Kho câu hỏi ({questions.length})
            </button>
            <button
              type="button"
              onClick={() => setSubTab('assemble')}
              className={`inline-flex items-center gap-2 px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                subTab === 'assemble'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Wand2 className="w-3.5 h-3.5" />
              Xuất đề từ Ma trận
            </button>
          </div>

          {/* Import Existing Exam with AI Classifier */}
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={importExamId}
              onChange={(e) => setImportExamId(e.target.value)}
              aria-label="Chọn đề thi để phân loại vào kho"
              className="max-w-xs px-3 py-1.5 text-xs bg-white border border-slate-200 rounded-lg text-slate-700"
            >
              {exams.map((ex) => (
                <option key={ex.id} value={ex.id}>
                  Nạp đề [{formatGradeDisplay(ex.grade)}
                  {ex.className ? ` · ${ex.className}` : ''}]: {ex.title}
                </option>
              ))}
            </select>
            <button
              type="button"
              disabled={!importExamId || isImportingExam}
              onClick={handleImportFromExam}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-sky-800 bg-sky-50 border border-sky-200 hover:bg-sky-100 rounded-lg transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap"
            >
              <Sparkles className="w-3.5 h-3.5" />
              {isImportingExam ? 'AI đang phân loại...' : 'Phân loại đề vào kho'}
            </button>
          </div>
        </div>
      </section>

      {errorMsg && (
        <div className="p-4 rounded-xl bg-red-50 border border-red-200 text-sm text-red-700 flex items-center justify-between gap-3">
          <span>{errorMsg}</span>
          <button
            type="button"
            onClick={() => setErrorMsg(null)}
            className="text-red-500 hover:text-red-700 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {statusMsg && (
        <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 text-sm text-emerald-800 flex items-center justify-between gap-3">
          <span>{statusMsg}</span>
          <button
            type="button"
            onClick={() => setStatusMsg(null)}
            className="text-emerald-600 hover:text-emerald-800 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {loading ? (
        <div className="bg-white border border-slate-200 rounded-xl p-10 text-center text-sm text-slate-500">
          Đang tải ma trận và kho câu hỏi...
        </div>
      ) : subTab === 'matrix' && activeMatrix ? (
        /* TAB 1: MATRIX & SPECIFICATION TABLE */
        <section className="space-y-4">
          <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-wrap items-center justify-between gap-4">
            <div className="space-y-1">
              <h2 className="font-display text-base font-bold text-slate-900">
                Bảng Ma trận & Đặc tả: Bấm vào từng ô (Dạng toán × Mức độ) để lọc câu hỏi tương ứng
              </h2>
              <p className="text-xs text-slate-600">
                Cơ cấu chuẩn: Nhận biết{' '}
                <strong className="font-mono-tabular text-slate-900">
                  {matrixTotals.needNB}
                </strong>{' '}
                lệnh · Thông hiểu{' '}
                <strong className="font-mono-tabular text-slate-900">
                  {matrixTotals.needTH}
                </strong>{' '}
                lệnh · Vận dụng{' '}
                <strong className="font-mono-tabular text-slate-900">
                  {matrixTotals.needVD}
                </strong>{' '}
                lệnh · Tổng tỉ lệ{' '}
                <strong className="font-mono-tabular text-slate-900">
                  {matrixTotals.percent}%
                </strong>
                . Mỗi ô hiển thị{' '}
                <span className="font-mono-tabular font-semibold text-slate-900">
                  Sẵn có / Cần
                </span>
                .
              </p>
            </div>
            <button
              type="button"
              onClick={() => setSubTab('assemble')}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-sky-700 hover:bg-sky-800 rounded-lg cursor-pointer transition-colors"
            >
              <Wand2 className="w-3.5 h-3.5" />
              Sinh đề thi từ Ma trận này
            </button>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl overflow-x-auto">
            <table className="w-full text-xs border-collapse min-w-[980px]">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-700">
                  <th rowSpan={2} className="p-3 text-left font-semibold border-r border-slate-200 w-72">
                    Chủ đề / Đơn vị kiến thức & Yêu cầu cần đạt
                  </th>
                  <th colSpan={3} className="p-2 text-center font-semibold border-r border-slate-200">
                    Nhiều lựa chọn (MCQ)
                  </th>
                  <th colSpan={3} className="p-2 text-center font-semibold border-r border-slate-200">
                    Đúng – Sai (lệnh a–d)
                  </th>
                  <th colSpan={3} className="p-2 text-center font-semibold border-r border-slate-200">
                    Trả lời ngắn
                  </th>
                  <th colSpan={3} className="p-2 text-center font-semibold border-r border-slate-200">
                    Tự luận
                  </th>
                  <th rowSpan={2} className="p-2 text-center font-semibold w-16">
                    Tỉ lệ
                  </th>
                </tr>
                <tr className="bg-slate-50/70 border-b border-slate-200 text-[11px] text-slate-600">
                  {QUESTION_TYPES.map((t) =>
                    COGNITIVE_LEVELS.map((lv) => (
                      <th
                        key={`${t}-${lv}`}
                        className="py-1.5 px-1.5 text-center font-semibold border-r border-slate-200 w-12"
                      >
                        {lv}
                      </th>
                    ))
                  )}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {activeMatrix.units.map((unit, idx) => {
                  const isExpanded = Boolean(expandedUnitsInMatrix[unit.id]);
                  return (
                    <tr key={unit.id} className="hover:bg-slate-50/50 align-top">
                      <td className="p-3 border-r border-slate-200 space-y-1.5">
                        <div className="text-[11px] font-medium text-sky-700">
                          Chủ đề {unit.order}: {unit.topicName}
                        </div>
                        <div className="font-semibold text-slate-900 leading-snug">
                          {idx + 1}. {unit.unitName}
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedUnitsInMatrix((prev) => ({
                              ...prev,
                              [unit.id]: !prev[unit.id],
                            }))
                          }
                          className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-500 hover:text-sky-700 cursor-pointer"
                        >
                          {isExpanded ? (
                            <>
                              <ChevronUp className="w-3 h-3" />
                              Ẩn Yêu cầu cần đạt
                            </>
                          ) : (
                            <>
                              <ChevronDown className="w-3 h-3" />
                              Xem Yêu cầu cần đạt (Đặc tả)
                            </>
                          )}
                        </button>
                        {isExpanded && (
                          <div className="mt-1.5 pt-2 border-t border-slate-100 space-y-1.5 text-[11px] text-slate-700 leading-relaxed">
                            {unit.requirements.NB && (
                              <div>
                                <strong className="text-slate-900">NB:</strong>{' '}
                                <MathText text={unit.requirements.NB} />
                              </div>
                            )}
                            {unit.requirements.TH && (
                              <div>
                                <strong className="text-slate-900">TH:</strong>{' '}
                                <MathText text={unit.requirements.TH} />
                              </div>
                            )}
                            {unit.requirements.VD && (
                              <div>
                                <strong className="text-slate-900">VD:</strong>{' '}
                                <MathText text={unit.requirements.VD} />
                              </div>
                            )}
                          </div>
                        )}
                      </td>

                      {QUESTION_TYPES.map((qType) =>
                        COGNITIVE_LEVELS.map((level) => {
                          const need = unit.slots[qType][level] || 0;
                          const have = countBankForMatrixCell(
                            questions,
                            unit.id,
                            qType,
                            level
                          );
                          const hasSpec = need > 0;
                          const fulfilled = have >= need && need > 0;
                          return (
                            <td
                              key={`${unit.id}-${qType}-${level}`}
                              className="p-1 text-center border-r border-slate-200 align-middle"
                            >
                              <button
                                type="button"
                                onClick={() => jumpToFilteredBank(unit.id, qType, level)}
                                title={`Lọc ${getMatrixTypeLabel(qType)} · ${getCognitiveLevelLabel(level)} (${unit.unitName})`}
                                className={`w-full py-2 px-1 rounded text-[11px] font-mono-tabular transition-colors cursor-pointer ${
                                  fulfilled
                                    ? 'bg-emerald-50 text-emerald-800 hover:bg-emerald-100 font-semibold'
                                    : hasSpec
                                    ? 'bg-amber-50 text-amber-800 hover:bg-amber-100 font-semibold'
                                    : have > 0
                                    ? 'bg-sky-50/70 text-sky-800 hover:bg-sky-100 font-medium'
                                    : 'text-slate-300 hover:bg-slate-100 hover:text-slate-600'
                                }`}
                              >
                                {hasSpec ? `${have}/${need}` : have > 0 ? `+${have}` : '—'}
                              </button>
                            </td>
                          );
                        })
                      )}

                      <td className="p-3 text-center font-mono-tabular font-semibold text-slate-800 align-middle">
                        {unit.scorePercent}%
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      ) : subTab === 'bank' ? (
        /* TAB 2: FILTERABLE CLASSIFIED QUESTION BANK */
        <section className="space-y-5">
          {/* Interactive Type × Cognitive Level Cross-Filter Grid */}
          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                <Filter className="w-4 h-4 text-sky-700" />
                Phân loại theo Dạng toán × Mức độ (Nhận biết · Thông hiểu · Vận dụng)
              </div>
              <button
                type="button"
                onClick={() => {
                  setTopicFilter('all');
                  setUnitFilter('all');
                  setTypeFilter('all');
                  setLevelFilter('all');
                  setSearchQuery('');
                }}
                className="text-xs font-medium text-sky-700 hover:text-sky-900 cursor-pointer"
              >
                Đặt lại bộ lọc
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              {QUESTION_TYPES.map((qType) => (
                <div
                  key={qType}
                  className={`border rounded-lg p-3 space-y-2 transition-colors ${
                    typeFilter === qType
                      ? 'border-sky-600 bg-sky-50/40'
                      : 'border-slate-200 bg-slate-50/40'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => {
                      setTypeFilter(typeFilter === qType ? 'all' : qType);
                    }}
                    className="w-full text-left text-xs font-bold text-slate-900 hover:text-sky-700 cursor-pointer flex items-center justify-between"
                  >
                    <span>{getMatrixTypeLabel(qType)}</span>
                    <span className="font-mono-tabular text-slate-500">
                      {questions.filter((q) => q.questionType === qType).length} câu
                    </span>
                  </button>
                  <div className="grid grid-cols-3 gap-1">
                    {COGNITIVE_LEVELS.map((lv) => {
                      const active = typeFilter === qType && levelFilter === lv;
                      return (
                        <button
                          key={lv}
                          type="button"
                          onClick={() => {
                            if (active) {
                              setTypeFilter('all');
                              setLevelFilter('all');
                            } else {
                              setTypeFilter(qType);
                              setLevelFilter(lv);
                            }
                          }}
                          className={`py-1 px-1.5 text-[11px] font-medium rounded border transition-colors cursor-pointer ${
                            active
                              ? 'bg-sky-700 text-white border-sky-700'
                              : 'bg-white text-slate-700 border-slate-200 hover:border-sky-400'
                          }`}
                        >
                          {lv}: {typeLevelSummary[qType][lv]}
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>

            {/* Topic, Unit, Search Row */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-1">
              <div>
                <label className="block text-[11px] font-medium text-slate-600 mb-1">
                  Lọc theo Chủ đề
                </label>
                <select
                  value={topicFilter}
                  onChange={(e) => {
                    setTopicFilter(e.target.value);
                    setUnitFilter('all');
                  }}
                  className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg text-slate-800"
                >
                  <option value="all">Tất cả chủ đề ({distinctTopics.length})</option>
                  {distinctTopics.map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[11px] font-medium text-slate-600 mb-1">
                  Lọc theo Đơn vị kiến thức (Bảng đặc tả)
                </label>
                <select
                  value={unitFilter}
                  onChange={(e) => setUnitFilter(e.target.value)}
                  className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg text-slate-800"
                >
                  <option value="all">Tất cả đơn vị kiến thức</option>
                  {visibleUnitsForTopic.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.unitName}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[11px] font-medium text-slate-600 mb-1">
                  Tìm trong đề bài / Yêu cầu cần đạt
                </label>
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Nhập từ khoá (vd: tiếp tuyến, C13, căn bậc hai...)"
                    className="w-full pl-8 pr-3 py-2 text-xs bg-white border border-slate-300 rounded-lg text-slate-800"
                  />
                </div>
              </div>
            </div>
          </div>

          {/* Active Spec Banner when unit + level selected */}
          {unitFilter !== 'all' && activeMatrix && (
            <div className="bg-sky-50/70 border border-sky-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-4">
              <div className="space-y-1 max-w-3xl">
                <div className="text-xs font-bold text-sky-900">
                  Yêu cầu cần đạt (Bảng đặc tả) —{' '}
                  {activeMatrix.units.find((u) => u.id === unitFilter)?.unitName}
                </div>
                <div className="text-xs text-slate-700 leading-relaxed">
                  {levelFilter !== 'all'
                    ? `${getCognitiveLevelLabel(levelFilter)}: ${getRequirementForUnitLevel(
                        activeMatrix.units.find((u) => u.id === unitFilter),
                        levelFilter
                      )}`
                    : 'Đang hiển thị cả 3 mức độ NB, TH, VD của đơn vị kiến thức này.'}
                </div>
              </div>
              <button
                type="button"
                onClick={() =>
                  openNewQuestionModal({
                    unitId: unitFilter,
                    questionType: typeFilter !== 'all' ? typeFilter : 'mcq',
                    cognitiveLevel: levelFilter !== 'all' ? levelFilter : 'NB',
                  })
                }
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-sky-700 hover:bg-sky-800 rounded-lg cursor-pointer whitespace-nowrap"
              >
                <Sparkles className="w-3.5 h-3.5" />
                Thêm / AI tạo câu khớp ô này
              </button>
            </div>
          )}

          {/* Question List */}
          <div className="space-y-4">
            <div className="flex items-center justify-between text-xs text-slate-600">
              <span>
                Đang hiển thị{' '}
                <strong className="text-slate-900 font-mono-tabular">
                  {filteredQuestions.length}
                </strong>{' '}
                câu hỏi khớp bộ lọc
              </span>
            </div>

            {filteredQuestions.length === 0 ? (
              <div className="bg-white border border-slate-200 rounded-xl p-10 text-center space-y-3">
                <p className="text-sm text-slate-600">
                  Chưa có câu hỏi nào khớp với bộ lọc hiện tại.
                </p>
                <button
                  type="button"
                  onClick={() => openNewQuestionModal()}
                  className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-sky-700 hover:bg-sky-800 rounded-lg cursor-pointer"
                >
                  <Sparkles className="w-4 h-4" />
                  Tạo câu hỏi mới (hoặc nhờ AI sinh theo đặc tả)
                </button>
              </div>
            ) : (
              filteredQuestions.map((q) => {
                const guideOpen = Boolean(expandedGuides[q.id]);
                return (
                  <article
                    key={q.id}
                    className="bg-white border border-slate-200 rounded-xl p-5 space-y-3.5"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="space-y-1">
                        {/* Static unboxed metadata line */}
                        <div className="text-xs text-slate-500 flex flex-wrap items-center gap-x-2 gap-y-1">
                          <span className="font-semibold text-slate-900">
                            {formatGradeDisplay(q.grade || activeMatrix?.grade)}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span>
                            {q.className ? `Lớp ${q.className}` : 'Chung khối'}
                          </span>
                          <span aria-hidden="true">·</span>
                          {q.specCode && (
                            <>
                              <span className="font-mono-tabular font-semibold text-slate-800">
                                {q.specCode}
                              </span>
                              <span aria-hidden="true">·</span>
                            </>
                          )}
                          <span className="font-semibold text-sky-800">
                            {getMatrixTypeLabel(q.questionType)}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span className="font-semibold text-slate-800">
                            Mức {q.cognitiveLevel} ({getCognitiveLevelLabel(q.cognitiveLevel)})
                          </span>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono-tabular">{q.points} điểm</span>
                          <span aria-hidden="true">·</span>
                          <span>{q.topicName}</span>
                        </div>

                        <div className="text-xs text-slate-600">
                          Đơn vị: <span className="font-medium text-slate-800">{q.unitName}</span>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => openEditQuestionModal(q)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 border border-slate-200 hover:bg-slate-50 rounded-lg cursor-pointer"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                          Sửa
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteQuestion(q.id)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-red-700 hover:bg-red-50 rounded-lg cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          Xoá
                        </button>
                      </div>
                    </div>

                    {/* Learning outcome alignment from Specification */}
                    <div className="border-l-2 border-sky-600 pl-3 py-0.5 text-xs text-slate-700 leading-relaxed">
                      <span className="font-semibold text-slate-900">Yêu cầu cần đạt: </span>
                      <MathText text={q.learningOutcome} />
                    </div>

                    {/* Question Prompt */}
                    <div className="text-sm text-slate-900 leading-relaxed">
                      <MathText text={q.prompt} />
                      {q.diagramType && q.diagramType !== 'none' && (
                        <GeometryDiagram type={q.diagramType} />
                      )}
                    </div>

                    {/* Type-specific content */}
                    {q.questionType === 'mcq' && q.options && (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
                        {q.options.map((opt) => {
                          const isCorrect = q.correctOption === opt.label;
                          return (
                            <div
                              key={opt.label}
                              className={`px-3 py-2 rounded-lg border text-xs flex items-start gap-2 ${
                                isCorrect
                                  ? 'border-emerald-300 bg-emerald-50/70 text-emerald-950 font-medium'
                                  : 'border-slate-200 bg-slate-50/40 text-slate-700'
                              }`}
                            >
                              <span className="font-bold shrink-0">{opt.label}.</span>
                              <span className="flex-1">
                                <MathText text={opt.text} />
                              </span>
                              {isCorrect && (
                                <Check className="w-3.5 h-3.5 text-emerald-700 shrink-0 mt-0.5" />
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}

                    {q.questionType === 'true_false' && q.subItems && (
                      <div className="space-y-1.5 pt-1">
                        {q.subItems.map((sub) => {
                          const subLv = q.subItemLevels?.[sub.key] || q.cognitiveLevel;
                          return (
                            <div
                              key={sub.key}
                              className="px-3 py-2 rounded-lg border border-slate-200 bg-slate-50/50 text-xs flex flex-wrap items-start justify-between gap-2"
                            >
                              <div className="flex items-start gap-2 flex-1 min-w-[240px]">
                                <span className="font-bold text-slate-800">{sub.key})</span>
                                <span className="text-slate-800">
                                  <MathText text={sub.text} />
                                </span>
                              </div>
                              <div className="text-[11px] font-mono-tabular text-slate-600 shrink-0">
                                Mức {subLv} · Đáp án:{' '}
                                <strong
                                  className={
                                    sub.correctAnswer ? 'text-emerald-700' : 'text-red-700'
                                  }
                                >
                                  {sub.correctAnswer ? 'Đúng' : 'Sai'}
                                </strong>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}

                    {q.questionType === 'short_answer' && q.correctAnswer && (
                      <div className="text-xs text-emerald-800 font-medium">
                        Đáp án chuẩn:{' '}
                        <span className="font-mono-tabular font-bold">
                          <MathText text={q.correctAnswer} />
                        </span>
                      </div>
                    )}

                    {q.solutionGuide && (
                      <div className="pt-1">
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedGuides((prev) => ({
                              ...prev,
                              [q.id]: !prev[q.id],
                            }))
                          }
                          className="inline-flex items-center gap-1.5 text-xs font-medium text-sky-700 hover:text-sky-900 cursor-pointer"
                        >
                          {guideOpen ? (
                            <>
                              <ChevronUp className="w-3.5 h-3.5" />
                              Ẩn hướng dẫn giải & biểu điểm
                            </>
                          ) : (
                            <>
                              <ChevronDown className="w-3.5 h-3.5" />
                              Xem hướng dẫn giải & biểu điểm
                            </>
                          )}
                        </button>
                        {guideOpen && (
                          <div className="mt-2 p-3.5 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-800 leading-relaxed">
                            <MathText text={q.solutionGuide} />
                          </div>
                        )}
                      </div>
                    )}
                  </article>
                );
              })
            )}
          </div>
        </section>
      ) : (
        /* TAB 3: ASSEMBLE EXAM FROM MATRIX */
        <section className="space-y-5">
          <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
            <h2 className="font-display text-lg font-bold text-slate-900">
              Cấu hình đề kiểm tra xuất từ Ma trận
            </h2>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div className="md:col-span-2">
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Tên kỳ kiểm tra
                </label>
                <input
                  type="text"
                  value={examTitle}
                  onChange={(e) => setExamTitle(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Mã đề
                </label>
                <input
                  type="text"
                  value={examCode}
                  onChange={(e) => setExamCode(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Khối lớp (6, 7, 8, 9)
                </label>
                <select
                  value={examGrade}
                  onChange={(e) => setExamGrade(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
                >
                  {GRADE_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Phân loại theo lớp (tuỳ chọn)
                </label>
                <input
                  type="text"
                  list="qb-known-classes"
                  value={examClassName}
                  onChange={(e) => setExamClassName(e.target.value)}
                  placeholder="Để trống = Dùng chung cả khối (VD: 9A, 8B)"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Thời gian làm bài (phút)
                </label>
                <input
                  type="number"
                  min={15}
                  max={180}
                  value={examDuration}
                  onChange={(e) => setExamDuration(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-tabular"
                />
              </div>
              <div className="md:col-span-2">
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Trường học (tuỳ chọn)
                </label>
                <input
                  type="text"
                  value={examSchool}
                  onChange={(e) => setExamSchool(e.target.value)}
                  placeholder="VD: Trường THCS ..."
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Năm học
                </label>
                <input
                  type="text"
                  value={examSchoolYear}
                  onChange={(e) => setExamSchoolYear(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
            </div>

            <div className="pt-2 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100">
              <div className="text-xs text-slate-600">
                Đã ghép{' '}
                <strong className="font-mono-tabular text-slate-900">
                  {plannedSlots.filter((s) => Boolean(s.chosen)).length}/{plannedSlots.length}
                </strong>{' '}
                vị trí câu hỏi theo đúng Ma trận.
              </div>
              <button
                type="button"
                disabled={isAssembling || plannedSlots.every((s) => !s.chosen)}
                onClick={handleAssembleAndPublish}
                className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-sky-700 hover:bg-sky-800 rounded-lg cursor-pointer disabled:opacity-50"
              >
                <Wand2 className="w-4 h-4" />
                {isAssembling ? 'Đang tạo đề...' : 'Lưu & Mở phòng thi ngay'}
              </button>
            </div>
          </div>

          {/* Slot-by-slot preview */}
          <div className="space-y-3">
            {plannedSlots.map((slot, idx) => (
              <div
                key={slot.slotKey}
                className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-start justify-between gap-4"
              >
                <div className="space-y-1.5 flex-1 min-w-[260px]">
                  <div className="text-xs text-slate-500 flex flex-wrap items-center gap-x-2">
                    <span className="font-mono-tabular font-bold text-slate-900">
                      Câu {idx + 1}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="font-semibold text-sky-800">
                      {getMatrixTypeLabel(slot.questionType)}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>
                      {slot.questionType === 'true_false'
                        ? '4 ý NB/TH'
                        : `Mức ${slot.cognitiveLevel} (${getCognitiveLevelLabel(slot.cognitiveLevel)})`}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>{slot.unit.unitName}</span>
                  </div>

                  {slot.chosen ? (
                    <div className="text-sm text-slate-900">
                      <MathText text={slot.chosen.prompt} />
                    </div>
                  ) : (
                    <div className="text-xs text-amber-700 font-medium">
                      Chưa có câu hỏi trong kho cho vị trí này — bấm nút bên phải để thêm hoặc dùng AI tạo câu khớp đặc tả.
                    </div>
                  )}
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  {slot.candidates.length > 1 && (
                    <button
                      type="button"
                      onClick={() => handleCycleSlotQuestion(slot)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 border border-slate-200 hover:bg-slate-50 rounded-lg cursor-pointer"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      Đổi câu khác ({slot.candidates.length})
                    </button>
                  )}
                  {!slot.chosen && (
                    <button
                      type="button"
                      onClick={() =>
                        openNewQuestionModal({
                          unitId: slot.unit.id,
                          questionType: slot.questionType,
                          cognitiveLevel: slot.cognitiveLevel,
                        })
                      }
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-sky-800 bg-sky-50 border border-sky-200 hover:bg-sky-100 rounded-lg cursor-pointer"
                    >
                      <Sparkles className="w-3.5 h-3.5" />
                      Tạo câu khớp ô này
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Add / Edit Question Modal */}
      {editorOpen && activeMatrix && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-xl border border-slate-200 w-full max-w-3xl max-h-[92vh] overflow-y-auto p-6 space-y-5">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h2 className="font-display text-lg font-bold text-slate-900">
                {editingId ? 'Chỉnh sửa câu hỏi trong kho' : 'Thêm câu hỏi vào kho theo Bảng đặc tả'}
              </h2>
              <button
                type="button"
                onClick={() => setEditorOpen(false)}
                className="p-1.5 text-slate-500 hover:text-slate-800 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveQuestion} className="space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Khối lớp (6, 7, 8, 9)
                  </label>
                  <select
                    value={formGrade}
                    onChange={(e) => setFormGrade(e.target.value)}
                    className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg"
                  >
                    {GRADE_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Phân loại theo lớp (tuỳ chọn)
                  </label>
                  <input
                    type="text"
                    list="qb-known-classes"
                    value={formClassName}
                    onChange={(e) => setFormClassName(e.target.value)}
                    placeholder="Để trống = Dùng chung cả khối (VD: 9A, 8B)"
                    className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg"
                  />
                </div>

                <div className="md:col-span-2">
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Chủ đề &amp; Đơn vị kiến thức
                  </label>
                  <select
                    value={formUnitId}
                    onChange={(e) => handleUnitOrLevelChange(e.target.value, formLevel)}
                    className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg"
                  >
                    {activeMatrix.units.map((u) => (
                      <option key={u.id} value={u.id}>
                        [Chủ đề {u.order}] {u.topicName} — {u.unitName}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Dạng toán
                  </label>
                  <select
                    value={formType}
                    onChange={(e) => {
                      const nextT = e.target.value as SectionType;
                      setFormType(nextT);
                      if (!editingId) setFormPoints(String(getDefaultPoints(nextT)));
                    }}
                    className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg"
                  >
                    {QUESTION_TYPES.map((t) => (
                      <option key={t} value={t}>
                        {getMatrixTypeLabel(t)}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Mức độ nhận thức
                    </label>
                    <select
                      value={formLevel}
                      onChange={(e) =>
                        handleUnitOrLevelChange(formUnitId, e.target.value as CognitiveLevel)
                      }
                      className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg"
                    >
                      <option value="NB">Nhận biết (NB)</option>
                      <option value="TH">Thông hiểu (TH)</option>
                      <option value="VD">Vận dụng (VD)</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Điểm số
                    </label>
                    <input
                      type="number"
                      step="0.05"
                      min="0.1"
                      max="10"
                      value={formPoints}
                      onChange={(e) => setFormPoints(e.target.value)}
                      className="w-full px-3 py-2 text-xs font-mono-tabular border border-slate-300 rounded-lg"
                    />
                  </div>
                </div>
              </div>

              {/* Yêu cầu cần đạt + AI Generate bar */}
              <div className="p-3.5 rounded-lg bg-sky-50/70 border border-sky-200 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="text-xs font-bold text-sky-900">
                    Yêu cầu cần đạt (khớp Bảng đặc tả)
                  </label>
                  <span className="text-[11px] text-slate-500">
                    Mã đặc tả (tuỳ chọn):
                    <input
                      type="text"
                      value={formSpecCode}
                      onChange={(e) => setFormSpecCode(e.target.value)}
                      placeholder="VD: C15"
                      className="ml-1.5 w-20 px-2 py-0.5 text-xs bg-white border border-slate-300 rounded font-mono-tabular"
                    />
                  </span>
                </div>
                <textarea
                  rows={2}
                  value={formOutcome}
                  onChange={(e) => setFormOutcome(e.target.value)}
                  className="w-full px-3 py-2 text-xs bg-white border border-sky-200 rounded-lg text-slate-800"
                />
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <input
                    type="text"
                    value={formAiNote}
                    onChange={(e) => setFormAiNote(e.target.value)}
                    placeholder="Gợi ý thêm cho AI nếu cần (vd: bài toán thực tế đo chiều cao...)"
                    className="flex-1 min-w-[200px] px-3 py-1.5 text-xs bg-white border border-slate-300 rounded-lg"
                  />
                  <button
                    type="button"
                    disabled={isGeneratingQuestion}
                    onClick={handleGenerateMatchingQuestion}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-sky-700 hover:bg-sky-800 rounded-lg cursor-pointer disabled:opacity-50 whitespace-nowrap"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    {isGeneratingQuestion
                      ? 'AI đang biên soạn...'
                      : 'AI tạo câu hỏi khớp Yêu cầu cần đạt'}
                  </button>
                </div>
              </div>

              <MathAnswerEditor
                id="qb-prompt"
                label="Nội dung câu hỏi (hỗ trợ LaTeX $...$ và MathType)"
                value={formPrompt}
                rows={4}
                onChange={setFormPrompt}
                onOpenMathType={(insertFn) =>
                  setMathModalState({
                    isOpen: true,
                    label: 'Nội dung câu hỏi',
                    insertFn,
                  })
                }
              />

              {formType === 'mcq' && (
                <div className="space-y-2.5 pt-1">
                  <label className="block text-xs font-semibold text-slate-700">
                    4 Phương án lựa chọn & Đáp án đúng
                  </label>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {formOptions.map((opt, idx) => (
                      <div key={opt.label} className="flex items-center gap-2">
                        <input
                          type="radio"
                          name="qb-mcq-correct"
                          checked={formCorrectOption === opt.label}
                          onChange={() => setFormCorrectOption(opt.label)}
                          title={`Chọn ${opt.label} làm đáp án đúng`}
                          className="accent-sky-700 cursor-pointer"
                        />
                        <span className="text-xs font-bold text-slate-700 w-4">
                          {opt.label}.
                        </span>
                        <input
                          type="text"
                          value={opt.text}
                          onChange={(e) =>
                            setFormOptions((prev) =>
                              prev.map((o, i) =>
                                i === idx ? { ...o, text: e.target.value } : o
                              )
                            )
                          }
                          placeholder={`Nội dung phương án ${opt.label} (LaTeX $...$)`}
                          className="flex-1 px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg"
                        />
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {formType === 'true_false' && (
                <div className="space-y-2.5 pt-1">
                  <label className="block text-xs font-semibold text-slate-700">
                    4 Ý Đúng – Sai (phân mức độ NB / TH / VD riêng cho từng ý)
                  </label>
                  {formSubItems.map((sub, idx) => (
                    <div
                      key={sub.key}
                      className="p-2.5 rounded-lg border border-slate-200 bg-slate-50/50 flex flex-wrap items-center gap-2"
                    >
                      <span className="text-xs font-bold text-slate-800 w-5">
                        {sub.key})
                      </span>
                      <input
                        type="text"
                        value={sub.text}
                        onChange={(e) =>
                          setFormSubItems((prev) =>
                            prev.map((s, i) =>
                              i === idx ? { ...s, text: e.target.value } : s
                            )
                          )
                        }
                        placeholder={`Nội dung ý ${sub.key})`}
                        className="flex-1 min-w-[200px] px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-lg"
                      />
                      <select
                        value={formSubLevels[sub.key]}
                        onChange={(e) =>
                          setFormSubLevels((prev) => ({
                            ...prev,
                            [sub.key]: e.target.value as CognitiveLevel,
                          }))
                        }
                        className="px-2 py-1.5 text-xs bg-white border border-slate-300 rounded-lg"
                      >
                        <option value="NB">NB</option>
                        <option value="TH">TH</option>
                        <option value="VD">VD</option>
                      </select>
                      <select
                        value={sub.correctAnswer ? 'true' : 'false'}
                        onChange={(e) =>
                          setFormSubItems((prev) =>
                            prev.map((s, i) =>
                              i === idx
                                ? { ...s, correctAnswer: e.target.value === 'true' }
                                : s
                            )
                          )
                        }
                        className="px-2 py-1.5 text-xs bg-white border border-slate-300 rounded-lg"
                      >
                        <option value="true">Đúng</option>
                        <option value="false">Sai</option>
                      </select>
                    </div>
                  ))}
                </div>
              )}

              {formType === 'short_answer' && (
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Đáp án trả lời ngắn (chỉ ghi kết quả)
                  </label>
                  <input
                    type="text"
                    value={formShortAnswer}
                    onChange={(e) => setFormShortAnswer(e.target.value)}
                    placeholder="VD: 8 hoặc 12,5"
                    className="w-full px-3 py-2 text-xs font-mono-tabular border border-slate-300 rounded-lg"
                  />
                </div>
              )}

              <MathAnswerEditor
                id="qb-solution"
                label="Hướng dẫn giải & biểu điểm (tuỳ chọn; tự luận nên ghi rõ điểm từng ý dạng (0,25 đ))"
                value={formSolutionGuide}
                rows={3}
                onChange={setFormSolutionGuide}
                onOpenMathType={(insertFn) =>
                  setMathModalState({
                    isOpen: true,
                    label: 'Hướng dẫn giải',
                    insertFn,
                  })
                }
              />

              <div className="pt-3 border-t border-slate-100 flex items-center justify-end gap-3">
                <button
                  type="button"
                  onClick={() => setEditorOpen(false)}
                  className="px-4 py-2 text-xs font-medium text-slate-700 border border-slate-200 hover:bg-slate-50 rounded-lg cursor-pointer"
                >
                  Huỷ
                </button>
                <button
                  type="submit"
                  disabled={isSavingQuestion}
                  className="px-5 py-2 text-xs font-semibold text-white bg-sky-700 hover:bg-sky-800 rounded-lg cursor-pointer disabled:opacity-50"
                >
                  {isSavingQuestion ? 'Đang lưu...' : 'Lưu vào kho câu hỏi'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Matrix & Specification Editor Modal */}
      {matrixModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-xl border border-slate-200 w-full max-w-5xl max-h-[92vh] overflow-y-auto p-6 space-y-5">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h2 className="font-display text-lg font-bold text-slate-900">
                  {editingMatrixId
                    ? 'Cập nhật Ma trận & Bảng đặc tả'
                    : 'Tạo Ma trận & Bảng đặc tả mới'}
                </h2>
                <p className="text-xs text-slate-500">
                  Chỉnh sửa thông tin khối lớp, đơn vị kiến thức, yêu cầu cần đạt và phân bổ số câu theo từng mức độ.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setMatrixModalOpen(false)}
                className="p-1.5 text-slate-500 hover:text-slate-800 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveMatrix} className="space-y-5">
              <div className="grid grid-cols-1 md:grid-cols-12 gap-3.5">
                <div className="md:col-span-6">
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Tên Ma trận &amp; Đặc tả *
                  </label>
                  <input
                    type="text"
                    required
                    value={matrixFormName}
                    onChange={(e) => setMatrixFormName(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div className="md:col-span-3">
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Môn học
                  </label>
                  <input
                    type="text"
                    value={matrixFormSubject}
                    onChange={(e) => setMatrixFormSubject(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div className="md:col-span-3">
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Học kì / Kỳ thi
                  </label>
                  <input
                    type="text"
                    value={matrixFormSemester}
                    onChange={(e) => setMatrixFormSemester(e.target.value)}
                    placeholder="VD: Học kì I"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div className="md:col-span-4">
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Khối lớp * (6, 7, 8, 9)
                  </label>
                  <select
                    value={matrixFormGrade}
                    onChange={(e) => setMatrixFormGrade(e.target.value)}
                    className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
                  >
                    {GRADE_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="md:col-span-8">
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Phân loại theo lớp (tuỳ chọn)
                  </label>
                  <input
                    type="text"
                    list="qb-known-classes"
                    value={matrixFormClassName}
                    onChange={(e) => setMatrixFormClassName(e.target.value)}
                    placeholder="Để trống nếu dùng chung cả khối (VD: 6A, 7B, 8A, 9A)"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
              </div>

              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-bold text-slate-900">
                    Các đơn vị kiến thức &amp; Bảng đặc tả ({matrixFormUnits.length})
                  </h3>
                  <button
                    type="button"
                    onClick={() =>
                      setMatrixFormUnits((prev) => [
                        ...prev,
                        createEmptyMatrixUnit(prev.length + 1),
                      ])
                    }
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-sky-700 bg-sky-50 border border-sky-200 hover:bg-sky-100 rounded-lg cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Thêm đơn vị kiến thức
                  </button>
                </div>

                {matrixFormUnits.map((unit, uIdx) => (
                  <div
                    key={unit.id}
                    className="border border-slate-200 rounded-xl p-4 bg-slate-50/50 space-y-3"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-bold text-slate-800">
                        Đơn vị #{uIdx + 1}
                      </span>
                      {matrixFormUnits.length > 1 && (
                        <button
                          type="button"
                          onClick={() =>
                            setMatrixFormUnits((prev) =>
                              prev.filter((_, idx) => idx !== uIdx)
                            )
                          }
                          className="inline-flex items-center gap-1 text-xs font-medium text-red-700 hover:text-red-900 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          Xoá đơn vị
                        </button>
                      )}
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
                      <div className="md:col-span-4">
                        <label className="block text-[11px] font-medium text-slate-600 mb-1">
                          Chủ đề
                        </label>
                        <input
                          type="text"
                          value={unit.topicName}
                          onChange={(e) =>
                            setMatrixFormUnits((prev) =>
                              prev.map((item, idx) =>
                                idx === uIdx ? { ...item, topicName: e.target.value } : item
                              )
                            )
                          }
                          placeholder="VD: Đa thức & Hằng đẳng thức"
                          className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-lg"
                        />
                      </div>
                      <div className="md:col-span-6">
                        <label className="block text-[11px] font-medium text-slate-600 mb-1">
                          Đơn vị kiến thức
                        </label>
                        <input
                          type="text"
                          value={unit.unitName}
                          onChange={(e) =>
                            setMatrixFormUnits((prev) =>
                              prev.map((item, idx) =>
                                idx === uIdx ? { ...item, unitName: e.target.value } : item
                              )
                            )
                          }
                          placeholder="VD: Bảy hằng đẳng thức đáng nhớ"
                          className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-lg"
                        />
                      </div>
                      <div className="md:col-span-2">
                        <label className="block text-[11px] font-medium text-slate-600 mb-1">
                          Tỉ lệ (%)
                        </label>
                        <input
                          type="number"
                          min={0}
                          max={100}
                          step="0.5"
                          value={unit.scorePercent}
                          onChange={(e) =>
                            setMatrixFormUnits((prev) =>
                              prev.map((item, idx) =>
                                idx === uIdx
                                  ? { ...item, scorePercent: Number(e.target.value) || 0 }
                                  : item
                              )
                            )
                          }
                          className="w-full px-2.5 py-1.5 text-xs font-mono-tabular bg-white border border-slate-300 rounded-lg"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
                      {COGNITIVE_LEVELS.map((lv) => (
                        <div key={lv}>
                          <label className="block text-[11px] font-medium text-slate-600 mb-1">
                            Đặc tả {lv} ({getCognitiveLevelLabel(lv)})
                          </label>
                          <textarea
                            rows={2}
                            value={unit.requirements[lv] || ''}
                            onChange={(e) =>
                              setMatrixFormUnits((prev) =>
                                prev.map((item, idx) =>
                                  idx === uIdx
                                    ? {
                                        ...item,
                                        requirements: {
                                          ...item.requirements,
                                          [lv]: e.target.value,
                                        },
                                      }
                                    : item
                                )
                              )
                            }
                            placeholder={`Yêu cầu cần đạt mức ${lv}...`}
                            className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-lg"
                          />
                        </div>
                      ))}
                    </div>

                    <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 pt-1">
                      {QUESTION_TYPES.map((qType) => (
                        <div
                          key={qType}
                          className="bg-white border border-slate-200 rounded-lg p-2.5 space-y-1.5"
                        >
                          <div className="text-[11px] font-semibold text-slate-800">
                            {getMatrixTypeLabel(qType)}
                          </div>
                          <div className="grid grid-cols-3 gap-1.5">
                            {COGNITIVE_LEVELS.map((lv) => (
                              <label key={lv} className="block text-[10px] text-slate-500">
                                {lv}
                                <input
                                  type="number"
                                  min={0}
                                  max={40}
                                  value={unit.slots[qType][lv]}
                                  onChange={(e) => {
                                    const val = Math.max(0, Math.round(Number(e.target.value) || 0));
                                    setMatrixFormUnits((prev) =>
                                      prev.map((item, idx) =>
                                        idx === uIdx
                                          ? {
                                              ...item,
                                              slots: {
                                                ...item.slots,
                                                [qType]: {
                                                  ...item.slots[qType],
                                                  [lv]: val,
                                                },
                                              },
                                            }
                                          : item
                                      )
                                    );
                                  }}
                                  className="mt-0.5 w-full px-1.5 py-1 text-xs font-mono-tabular border border-slate-300 rounded"
                                />
                              </label>
                            ))}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>

              <div className="pt-3 border-t border-slate-100 flex items-center justify-end gap-3">
                <button
                  type="button"
                  onClick={() => setMatrixModalOpen(false)}
                  className="px-4 py-2 text-xs font-medium text-slate-700 border border-slate-200 hover:bg-slate-50 rounded-lg cursor-pointer"
                >
                  Huỷ
                </button>
                <button
                  type="submit"
                  disabled={isSavingMatrix}
                  className="px-5 py-2 text-xs font-semibold text-white bg-sky-700 hover:bg-sky-800 rounded-lg cursor-pointer disabled:opacity-50"
                >
                  {isSavingMatrix
                    ? 'Đang lưu...'
                    : editingMatrixId
                    ? 'Lưu cập nhật Ma trận'
                    : 'Lưu Ma trận mới'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <MathTypeModal
        isOpen={mathModalState.isOpen}
        questionLabel={mathModalState.label}
        onClose={() => setMathModalState({ isOpen: false, label: '', insertFn: null })}
        onInsert={(wrappedLatex) => {
          mathModalState.insertFn?.(wrappedLatex);
        }}
      />
    </div>
  );
};
