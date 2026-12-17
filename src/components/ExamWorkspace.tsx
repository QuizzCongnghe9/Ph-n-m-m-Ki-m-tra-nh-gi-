import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Calculator,
  Check,
  Clock,
  Compass,
  FileCheck2,
  Flag,
  ImagePlus,
  Loader2,
  Send,
  Shapes,
  Sparkles,
  Upload,
  X,
} from 'lucide-react';
import {
  EssayAttachment,
  EssayAttachmentsMap,
  ExamData,
  StudentAnswersMap,
  StudentProfile,
} from '../types/exam';
import { GspDocument } from '../utils/gspEngine';
import { countAnsweredQuestions } from '../utils/scoring';
import { EssayAttachmentGallery } from './EssayAttachmentGallery';
import { GeometryDiagram } from './GeometryDiagram';
import { HandwritingMathModal } from './HandwritingMathModal';
import { HandwrittenGeometryModal } from './HandwrittenGeometryModal';
import { MathAnswerEditor } from './MathAnswerEditor';
import { MathText } from './MathText';
import { MathTypeModal } from './MathTypeModal';
import { ScientificCalculator } from './ScientificCalculator';
import { SketchpadModal } from './SketchpadModal';
import { ZoomControl } from './ZoomControl';

interface ExamWorkspaceProps {
  exam: ExamData;
  profile: StudentProfile;
  getAuthToken: () => Promise<string>;
  onSubmitExam: (
    answers: StudentAnswersMap,
    durationSeconds: number,
    essayAttachments: EssayAttachmentsMap
  ) => Promise<void>;
  onExitExam: () => void;
  isSubmitting: boolean;
}

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const commaIdx = result.indexOf(',');
      resolve(commaIdx !== -1 ? result.slice(commaIdx + 1) : result);
    };
    reader.onerror = () => reject(new Error('Không thể đọc tệp từ thiết bị.'));
    reader.readAsDataURL(file);
  });
}

function formatTimer(secondsLeft: number): string {
  const mins = Math.floor(secondsLeft / 60);
  const secs = secondsLeft % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export const ExamWorkspace: React.FC<ExamWorkspaceProps> = ({
  exam,
  profile,
  getAuthToken,
  onSubmitExam,
  onExitExam,
  isSubmitting,
}) => {
  const totalDurationSeconds = exam.durationMinutes * 60;
  const [secondsLeft, setSecondsLeft] = useState(totalDurationSeconds);
  const [answers, setAnswers] = useState<StudentAnswersMap>({});
  const [attachmentsByQuestion, setAttachmentsByQuestion] = useState<EssayAttachmentsMap>({});
  const [uploadingQId, setUploadingQId] = useState<string | null>(null);
  const [uploadErrorByQ, setUploadErrorByQ] = useState<Record<string, string>>({});
  const [flaggedIds, setFlaggedIds] = useState<Record<string, boolean>>({});
  const [activeSectionId, setActiveSectionId] = useState<string>(
    exam.sections[0]?.id || 'phan-1'
  );
  const [showConfirmModal, setShowConfirmModal] = useState(false);
  const [autoSubmitted, setAutoSubmitted] = useState(false);
  const [showCalculator, setShowCalculator] = useState(false);
  const [sketchpadState, setSketchpadState] = useState<{
    isOpen: boolean;
    questionId: string | null;
    autoAiNonce: number;
  }>({ isOpen: false, questionId: null, autoAiNonce: 0 });
  const [mathTypeTarget, setMathTypeTarget] = useState<{
    label: string;
    onInsert: (wrappedLatex: string) => void;
  } | null>(null);
  const [handwritingTarget, setHandwritingTarget] = useState<{
    label: string;
    onInsert: (wrappedLatex: string) => void;
  } | null>(null);
  const [handwritingGeoTarget, setHandwritingGeoTarget] = useState<{
    questionId: string;
    label: string;
    prompt: string;
    initialUploadFile?: { file: File; nonce: number };
  } | null>(null);

  const allQuestions = useMemo(
    () => exam.sections.flatMap((sec) => sec.questions.map((q) => ({ ...q, sectionId: sec.id }))),
    [exam]
  );

  const essayTargets = useMemo(
    () =>
      allQuestions
        .filter((q) => q.type === 'essay' || q.type === 'short_answer')
        .map((q) => ({
          id: q.id,
          number: q.number,
          typeLabel: q.type === 'short_answer' ? 'Trả lời ngắn' : 'Tự luận',
        })),
    [allQuestions]
  );

  const questionPrompts = useMemo(() => {
    const map: Record<string, string> = {};
    for (const q of allQuestions) {
      map[q.id] = q.prompt;
    }
    return map;
  }, [allQuestions]);

  const progress = useMemo(
    () => countAnsweredQuestions(exam, answers, attachmentsByQuestion),
    [exam, answers, attachmentsByQuestion]
  );

  useEffect(() => {
    const timer = window.setInterval(() => {
      setSecondsLeft((prev) => {
        if (prev <= 1) {
          window.clearInterval(timer);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (secondsLeft === 0 && !autoSubmitted && !isSubmitting) {
      setAutoSubmitted(true);
      onSubmitExam(answers, totalDurationSeconds, attachmentsByQuestion);
    }
  }, [
    secondsLeft,
    autoSubmitted,
    isSubmitting,
    answers,
    attachmentsByQuestion,
    totalDurationSeconds,
    onSubmitExam,
  ]);

  const setAnswer = (key: string, value: string) => {
    setAnswers((prev) => ({ ...prev, [key]: value }));
  };

  const toggleFlag = (qId: string) => {
    setFlaggedIds((prev) => ({ ...prev, [qId]: !prev[qId] }));
  };

  const isQuestionAnswered = (qId: string, type: string, subKeys?: string[]) => {
    if (type === 'true_false' && subKeys) {
      return subKeys.some((k) => {
        const val = answers[`${qId}_${k}`];
        return val === 'true' || val === 'false';
      });
    }
    if (
      (type === 'essay' || type === 'short_answer') &&
      (attachmentsByQuestion[qId]?.length || 0) > 0
    ) {
      return true;
    }
    const val = answers[qId];
    return Boolean(val && val.trim().length > 0);
  };

  const normalizeBrowserImageToPngIfNeeded = async (
    file: File
  ): Promise<{ fileName: string; base64Data: string }> => {
    const ext = file.name.toLowerCase().split('.').pop() || '';
    if (['png', 'jpg', 'jpeg', 'webp'].includes(ext)) {
      return {
        fileName: file.name,
        base64Data: await fileToBase64(file),
      };
    }

    const objectUrl = URL.createObjectURL(file);
    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const image = new Image();
        image.onload = () => resolve(image);
        image.onerror = () => reject(new Error(`Không thể đọc định dạng ảnh "${file.name}".`));
        image.src = objectUrl;
      });
      const canvas = document.createElement('canvas');
      canvas.width = img.naturalWidth || img.width;
      canvas.height = img.naturalHeight || img.height;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        throw new Error(`Không thể xử lý ảnh "${file.name}".`);
      }
      ctx.drawImage(img, 0, 0);
      const dataUrl = canvas.toDataURL('image/png');
      const commaIdx = dataUrl.indexOf(',');
      const baseName = file.name.replace(/\.[^.]+$/, '') || 'hinh-anh';
      return {
        fileName: `${baseName}.png`,
        base64Data: commaIdx !== -1 ? dataUrl.slice(commaIdx + 1) : dataUrl,
      };
    } finally {
      URL.revokeObjectURL(objectUrl);
    }
  };

  const handleUploadEssayFiles = async (
    questionId: string,
    files: FileList | File[] | null,
    options?: { imageOnly?: boolean }
  ) => {
    if (!files || files.length === 0) return;
    const imageOnly = Boolean(options?.imageOnly);

    const existingCount = attachmentsByQuestion[questionId]?.length || 0;
    const fileArray = Array.isArray(files) ? files : Array.from(files);
    if (existingCount + fileArray.length > 5) {
      setUploadErrorByQ((prev) => ({
        ...prev,
        [questionId]: imageOnly
          ? 'Mỗi câu chỉ được đính kèm tối đa 5 hình ảnh.'
          : 'Mỗi câu tự luận chỉ được đính kèm tối đa 5 tệp.',
      }));
      return;
    }

    setUploadErrorByQ((prev) => {
      const next = { ...prev };
      delete next[questionId];
      return next;
    });
    setUploadingQId(questionId);

    try {
      const token = await getAuthToken();
      const uploadedList: EssayAttachment[] = [];

      for (const file of fileArray) {
        const ext = file.name.toLowerCase().split('.').pop() || '';
        const isImageExt = ['png', 'jpg', 'jpeg', 'webp'].includes(ext);
        const isAllowedImageMime = file.type.startsWith('image/');

        if (imageOnly) {
          if (!isImageExt && !isAllowedImageMime) {
            throw new Error(
              `Tệp "${file.name}" không phải hình ảnh. Vui lòng chọn ảnh (.png, .jpg, .jpeg, .webp).`
            );
          }
        } else if (!['png', 'jpg', 'jpeg', 'webp', 'pdf', 'docx', 'doc'].includes(ext)) {
          throw new Error(
            `Tệp "${file.name}" không đúng định dạng. Chỉ hỗ trợ Ảnh (PNG/JPG/WEBP), PDF và Word (.docx/.doc).`
          );
        }

        if (file.size > 10 * 1024 * 1024) {
          throw new Error(`Tệp "${file.name}" vượt quá dung lượng tối đa 10MB.`);
        }

        const prepared = imageOnly
          ? await normalizeBrowserImageToPngIfNeeded(file)
          : { fileName: file.name, base64Data: await fileToBase64(file) };

        const res = await fetch('/api/essay-attachments/upload', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            examId: exam.id,
            questionId,
            fileName: prepared.fileName,
            base64Data: prepared.base64Data,
          }),
        });
        const data = (await res.json().catch(() => ({}))) as {
          attachment?: EssayAttachment;
          error?: string;
        };
        if (!res.ok || !data.attachment) {
          throw new Error(data.error || `Không thể tải lên tệp "${file.name}".`);
        }
        uploadedList.push(data.attachment);
      }

      setAttachmentsByQuestion((prev) => ({
        ...prev,
        [questionId]: [...(prev[questionId] || []), ...uploadedList],
      }));
    } catch (err) {
      setUploadErrorByQ((prev) => ({
        ...prev,
        [questionId]: err instanceof Error ? err.message : 'Lỗi khi tải tệp bài làm lên.',
      }));
    } finally {
      setUploadingQId(null);
    }
  };

  const handleRemoveEssayAttachment = async (questionId: string, attachmentId: string) => {
    setAttachmentsByQuestion((prev) => {
      const nextList = (prev[questionId] || []).filter((a) => a.id !== attachmentId);
      const nextMap = { ...prev };
      if (nextList.length > 0) nextMap[questionId] = nextList;
      else delete nextMap[questionId];
      return nextMap;
    });

    try {
      const token = await getAuthToken();
      await fetch(`/api/essay-attachments/${encodeURIComponent(attachmentId)}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      });
    } catch {
      // Non-fatal cleanup error
    }
  };

  const jumpToQuestion = (qId: string, sectionId: string) => {
    setActiveSectionId(sectionId);
    window.setTimeout(() => {
      const el = document.getElementById(`question-card-${qId}`);
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    }, 40);
  };

  const handleConfirmSubmit = async () => {
    setShowConfirmModal(false);
    const elapsed = Math.max(1, totalDurationSeconds - secondsLeft);
    await onSubmitExam(answers, elapsed, attachmentsByQuestion);
  };

  const activeSection =
    exam.sections.find((s) => s.id === activeSectionId) || exam.sections[0];
  const isTimeCritical = secondsLeft <= 300;

  return (
    <div className="min-h-screen bg-[#F8FAFC] flex flex-col">
      {/* Sticky Exam Top Bar */}
      <header className="sticky top-0 z-30 bg-white border-b border-slate-200">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-3 flex flex-wrap items-center justify-between gap-4">
          <div className="min-w-0">
            <div className="text-xs text-slate-500 truncate">
              {exam.school ? `${exam.school} · ` : ''}
              {exam.examCode} · {exam.subject} {exam.grade}
            </div>
            <h1 className="font-display text-base sm:text-lg font-bold text-slate-900 truncate">
              {exam.title}
            </h1>
          </div>

          <div className="flex items-center gap-3 sm:gap-5 shrink-0">
            <div className="hidden md:block text-right text-xs text-slate-600">
              <div className="font-semibold text-slate-900">{profile.displayName}</div>
              <div>
                {profile.studentCode ? `SBD: ${profile.studentCode}` : 'Thí sinh'}
                {profile.className ? ` · Lớp ${profile.className}` : ''}
              </div>
            </div>

            <ZoomControl />

            <button
              type="button"
              onClick={() =>
                setSketchpadState((prev) => ({
                  isOpen: !prev.isOpen,
                  questionId: prev.questionId || essayTargets[0]?.id || null,
                  autoAiNonce: prev.autoAiNonce,
                }))
              }
              className={`inline-flex items-center gap-2 px-3 py-1.5 text-xs sm:text-sm font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                sketchpadState.isOpen
                  ? 'border-sky-600 bg-sky-50 text-sky-800'
                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
              }`}
              title="Mở phần mềm vẽ hình Geometer's Sketchpad"
            >
              <Compass className="w-4 h-4 shrink-0" />
              <span className="hidden sm:inline">Vẽ hình Sketchpad</span>
              <span className="sm:hidden">Vẽ hình</span>
            </button>

            <button
              type="button"
              onClick={() => setShowCalculator((v) => !v)}
              className={`inline-flex items-center gap-2 px-3 py-1.5 text-xs sm:text-sm font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                showCalculator
                  ? 'border-sky-600 bg-sky-50 text-sky-800'
                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              <Calculator className="w-4 h-4 shrink-0" />
              <span className="hidden sm:inline">Máy tính cầm tay</span>
              <span className="sm:hidden">Máy tính</span>
            </button>

            <div
              className={`flex items-center gap-2 px-3 py-1.5 rounded-lg border font-mono-tabular text-sm font-semibold ${
                isTimeCritical
                  ? 'border-red-300 bg-red-50 text-red-700'
                  : 'border-slate-200 bg-slate-50 text-slate-900'
              }`}
              aria-label="Thời gian còn lại"
            >
              <Clock className="w-4 h-4 shrink-0" />
              <span>{formatTimer(secondsLeft)}</span>
            </div>

            <button
              type="button"
              onClick={() => setShowConfirmModal(true)}
              disabled={isSubmitting}
              className="inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold text-white bg-sky-700 hover:bg-sky-800 disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
            >
              <Send className="w-4 h-4" />
              {isSubmitting ? 'Đang nộp...' : 'Nộp bài'}
            </button>
          </div>
        </div>
      </header>

      {/* Main Two-Zone Exam Stage */}
      <div className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-6 grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left/Main Zone (70%): Section Tabs & Questions */}
        <div className="lg:col-span-8 space-y-6">
          {/* Interactive Section Switcher */}
          <div className="bg-white border border-slate-200 rounded-xl p-1.5 flex flex-wrap gap-1">
            {exam.sections.map((sec, idx) => {
              const isActive = sec.id === activeSection?.id;
              return (
                <button
                  key={sec.id}
                  type="button"
                  onClick={() => setActiveSectionId(sec.id)}
                  className={`flex-1 min-w-[130px] px-3 py-2 text-xs sm:text-sm font-medium rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
                    isActive
                      ? 'bg-sky-700 text-white'
                      : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
                  }`}
                >
                  Phần {idx + 1} ({sec.questions.length} câu)
                </button>
              );
            })}
          </div>

          {/* Active Section Header */}
          {activeSection && (
            <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-2">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h2 className="font-display text-lg font-bold text-slate-900">
                  {activeSection.title}
                </h2>
                <span className="text-xs font-medium text-sky-700 font-mono-tabular">
                  {activeSection.totalPoints.toFixed(1).replace('.', ',')} điểm
                </span>
              </div>
              <p className="text-sm text-slate-600 leading-relaxed">
                {activeSection.subtitle}
              </p>
            </div>
          )}

          {/* Question List */}
          <div className="space-y-4">
            {activeSection?.questions.map((q) => {
              const isFlagged = Boolean(flaggedIds[q.id]);
              return (
                <div
                  key={q.id}
                  id={`question-card-${q.id}`}
                  className="bg-white border border-slate-200 rounded-xl p-6 space-y-4"
                >
                  <div className="flex items-start justify-between gap-4">
                    <div className="text-sm font-semibold text-slate-900 flex items-center gap-2">
                      <span>Câu {q.number}</span>
                      <span className="text-slate-300" aria-hidden="true">·</span>
                      <span className="text-xs font-normal text-slate-500 font-mono-tabular">
                        {q.points.toFixed(2).replace('.', ',')} điểm
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => toggleFlag(q.id)}
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md border transition-colors cursor-pointer whitespace-nowrap ${
                        isFlagged
                          ? 'border-amber-300 bg-amber-50 text-amber-800'
                          : 'border-slate-200 text-slate-500 hover:text-slate-800 hover:bg-slate-50'
                      }`}
                    >
                      <Flag className="w-3.5 h-3.5" />
                      {isFlagged ? 'Đã đánh dấu' : 'Xem lại'}
                    </button>
                  </div>

                  {/* Question Prompt */}
                  <div className="text-[15px] leading-relaxed text-slate-800">
                    <MathText text={q.prompt} />
                  </div>

                  {q.diagramType && q.diagramType !== 'none' && (
                    <GeometryDiagram type={q.diagramType} />
                  )}

                  {/* Phần I: MCQ Options */}
                  {q.type === 'mcq' && q.options && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                      {q.options.map((opt) => {
                        const selected = answers[q.id] === opt.label;
                        return (
                          <button
                            key={opt.label}
                            type="button"
                            onClick={() => setAnswer(q.id, opt.label)}
                            className={`text-left px-4 py-3 rounded-lg border transition-colors flex items-start gap-3 cursor-pointer ${
                              selected
                                ? 'border-sky-600 bg-sky-50/70 text-slate-900'
                                : 'border-slate-200 bg-white hover:bg-slate-50 text-slate-700'
                            }`}
                          >
                            <span
                              className={`w-6 h-6 rounded-md text-xs font-semibold flex items-center justify-center shrink-0 mt-0.5 ${
                                selected
                                  ? 'bg-sky-700 text-white'
                                  : 'bg-slate-100 text-slate-700'
                              }`}
                            >
                              {opt.label}
                            </span>
                            <span className="text-sm leading-relaxed">
                              <MathText text={opt.text} />
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  )}

                  {/* Phần II: True / False sub-items */}
                  {q.type === 'true_false' && q.subItems && (
                    <div className="border border-slate-200 rounded-lg divide-y divide-slate-200 overflow-hidden">
                      {q.subItems.map((item) => {
                        const subKey = `${q.id}_${item.key}`;
                        const val = answers[subKey];
                        return (
                          <div
                            key={item.key}
                            className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white"
                          >
                            <div className="text-sm text-slate-800 leading-relaxed flex-1">
                              <span className="font-semibold text-slate-900 mr-1.5">
                                {item.key})
                              </span>
                              <MathText text={item.text} />
                            </div>
                            <div className="flex items-center gap-2 shrink-0">
                              <button
                                type="button"
                                onClick={() => setAnswer(subKey, 'true')}
                                className={`px-3.5 py-1.5 text-xs font-semibold rounded-md border transition-colors cursor-pointer whitespace-nowrap ${
                                  val === 'true'
                                    ? 'border-emerald-600 bg-emerald-600 text-white'
                                    : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                                }`}
                              >
                                Đúng
                              </button>
                              <button
                                type="button"
                                onClick={() => setAnswer(subKey, 'false')}
                                className={`px-3.5 py-1.5 text-xs font-semibold rounded-md border transition-colors cursor-pointer whitespace-nowrap ${
                                  val === 'false'
                                    ? 'border-red-600 bg-red-600 text-white'
                                    : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                                }`}
                              >
                                Sai
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {/* Phần III & Phần IV (và mọi ô nhập đáp án tự luận/trả lời ngắn): Tự động gắn thanh công cụ MathType */}
                  {q.type !== 'mcq' && q.type !== 'true_false' && (
                    <div className="space-y-4">
                      <MathAnswerEditor
                        id={q.type === 'short_answer' ? `input-${q.id}` : `essay-${q.id}`}
                        label={
                          q.type === 'short_answer'
                            ? 'Đáp án của thí sinh (nhập số hoặc dùng MathType chèn phân số, căn thức...)'
                            : 'Bài làm tự luận (nhập lời giải trực tiếp hoặc đính kèm ảnh chụp / tệp PDF / Word bên dưới)'
                        }
                        value={answers[q.id] || ''}
                        hoverHint={q.type === 'short_answer' ? 'Chỉ ghi kết quả' : undefined}
                        compact={q.type === 'short_answer'}
                        rows={q.type === 'short_answer' ? 2 : 4}
                        showCursorControls={q.type === 'essay'}
                        placeholder={
                          q.type === 'short_answer'
                            ? 'Nhập đáp án (ví dụ: 8 hoặc 10,4) hoặc bấm nút Soạn công thức (MathType) ở trên...'
                            : 'Nhập lời giải tại đây, dùng Viết tay công thức hoặc Soạn công thức (MathType) ở trên...'
                        }
                        onChange={(nextVal) => setAnswer(q.id, nextVal)}
                        onOpenMathType={(insertAtCursor) =>
                          setMathTypeTarget({
                            label: `Câu ${q.number} (${
                              q.type === 'short_answer' ? 'Trả lời ngắn' : 'Tự luận'
                            })`,
                            onInsert: insertAtCursor,
                          })
                        }
                        onOpenHandwritingMath={
                          q.type === 'essay'
                            ? (insertAtCursor) =>
                                setHandwritingTarget({
                                  label: `Câu ${q.number} (Tự luận)`,
                                  onInsert: insertAtCursor,
                                })
                            : undefined
                        }
                      />

                      {q.type === 'short_answer' && (
                        <div className="rounded-lg border border-dashed border-slate-300 bg-slate-50/70 p-3.5 space-y-3">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="space-y-0.5">
                              <div className="text-xs font-semibold text-slate-800 flex items-center gap-1.5">
                                <ImagePlus className="w-4 h-4 text-sky-700" />
                                <span>Vẽ tay hình học / Tải hình ảnh bài làm lên (tuỳ chọn)</span>
                              </div>
                              <p className="text-[11px] text-slate-500">
                                Hỗ trợ vẽ tay để tự động dựng hình hình học chuẩn hoặc tải ảnh (.png, .jpg, .jpeg, .webp — tối đa 5 ảnh/câu).
                              </p>
                            </div>

                            <div className="flex flex-wrap items-center gap-2">
                              <button
                                type="button"
                                disabled={uploadingQId === q.id}
                                onClick={() =>
                                  setHandwritingGeoTarget({
                                    questionId: q.id,
                                    label: `Câu ${q.number} (Trả lời ngắn)`,
                                    prompt: q.prompt || '',
                                  })
                                }
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md border border-amber-400 bg-amber-50 text-amber-900 hover:bg-amber-100 disabled:opacity-60 transition-colors whitespace-nowrap cursor-pointer"
                                title="Vẽ tay phác thảo hình học để tự động dựng lại hình chuẩn xác và đính kèm"
                              >
                                <Shapes className="w-3.5 h-3.5 text-amber-700" />
                                Vẽ tay hình học
                              </button>

                              <label
                                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md border transition-colors whitespace-nowrap ${
                                  uploadingQId === q.id
                                    ? 'border-slate-200 bg-slate-100 text-slate-400 cursor-wait'
                                    : 'border-emerald-600 bg-emerald-50 text-emerald-800 hover:bg-emerald-100 cursor-pointer'
                                }`}
                                title="Tải ảnh chụp hình vẽ tay từ giấy để tự động dựng thành hình hình học chuẩn"
                              >
                                <Sparkles className="w-3.5 h-3.5 text-emerald-700" />
                                Upload ảnh → Dựng hình
                                <input
                                  type="file"
                                  accept="image/*,.png,.jpg,.jpeg,.webp"
                                  disabled={uploadingQId === q.id}
                                  onChange={(e) => {
                                    const file = e.target.files?.[0];
                                    if (file) {
                                      setHandwritingGeoTarget({
                                        questionId: q.id,
                                        label: `Câu ${q.number} (Trả lời ngắn)`,
                                        prompt: q.prompt || '',
                                        initialUploadFile: { file, nonce: Date.now() },
                                      });
                                    }
                                    e.target.value = '';
                                  }}
                                  className="sr-only"
                                />
                              </label>

                              <label
                                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md border transition-colors whitespace-nowrap ${
                                  uploadingQId === q.id
                                    ? 'border-slate-200 bg-slate-100 text-slate-400 cursor-wait'
                                    : 'border-sky-600 bg-white text-sky-700 hover:bg-sky-50 cursor-pointer'
                                }`}
                              >
                                {uploadingQId === q.id ? (
                                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                ) : (
                                  <Upload className="w-3.5 h-3.5" />
                                )}
                                {uploadingQId === q.id ? 'Đang tải ảnh...' : 'Upload hình ảnh'}
                                <input
                                  type="file"
                                  multiple
                                  accept="image/*,.png,.jpg,.jpeg,.webp"
                                  disabled={uploadingQId === q.id}
                                  onChange={(e) => {
                                    const picked = e.target.files;
                                    void handleUploadEssayFiles(q.id, picked, { imageOnly: true });
                                    e.target.value = '';
                                  }}
                                  className="sr-only"
                                />
                              </label>
                            </div>
                          </div>

                          {uploadErrorByQ[q.id] && (
                            <div className="flex items-start gap-2 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
                              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                              <span>{uploadErrorByQ[q.id]}</span>
                            </div>
                          )}

                          {(attachmentsByQuestion[q.id]?.length || 0) > 0 && (
                            <EssayAttachmentGallery
                              attachments={attachmentsByQuestion[q.id]}
                              getAuthToken={getAuthToken}
                              onRemove={(attId) => void handleRemoveEssayAttachment(q.id, attId)}
                              compact
                            />
                          )}
                        </div>
                      )}

                      {q.type === 'essay' && (
                        <div className="rounded-lg border border-dashed border-slate-300 bg-slate-50/70 p-3.5 space-y-3">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="space-y-0.5">
                              <div className="text-xs font-semibold text-slate-800 flex items-center gap-1.5">
                                <ImagePlus className="w-4 h-4 text-sky-700" />
                                <span>Nộp bài làm dạng Ảnh chụp / Tệp PDF / Word (tuỳ chọn)</span>
                              </div>
                              <p className="text-[11px] text-slate-500">
                                Hỗ trợ `.png`, `.jpg`, `.webp`, `.pdf`, `.docx`, `.doc` (tối đa 5 tệp/câu, mỗi tệp 10MB).
                              </p>
                            </div>

                            <div className="flex flex-wrap items-center gap-2">
                              {exam.allowAiGeometryDraw && (
                                <button
                                  type="button"
                                  disabled={uploadingQId === q.id}
                                  onClick={() =>
                                    setSketchpadState((prev) => ({
                                      isOpen: true,
                                      questionId: q.id,
                                      autoAiNonce: prev.autoAiNonce + 1,
                                    }))
                                  }
                                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md border border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100 disabled:opacity-60 transition-colors whitespace-nowrap cursor-pointer"
                                  title="AI đọc nội dung câu hỏi để vẽ hình trên Geometer's Sketchpad rồi chèn vào bài làm"
                                >
                                  <Sparkles className="w-3.5 h-3.5 text-amber-600" />
                                  AI vẽ hình theo đề
                                </button>
                              )}

                              <button
                                type="button"
                                disabled={uploadingQId === q.id}
                                onClick={() =>
                                  setHandwritingGeoTarget({
                                    questionId: q.id,
                                    label: `Câu ${q.number} (Tự luận)`,
                                    prompt: q.prompt || '',
                                  })
                                }
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md border border-amber-400 bg-amber-50 text-amber-900 hover:bg-amber-100 disabled:opacity-60 transition-colors whitespace-nowrap cursor-pointer"
                                title="Vẽ tay phác thảo hình học để tự động dựng lại hình chuẩn xác và đính kèm"
                              >
                                <Shapes className="w-3.5 h-3.5 text-amber-700" />
                                Vẽ tay hình học
                              </button>

                              <label
                                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md border transition-colors whitespace-nowrap ${
                                  uploadingQId === q.id
                                    ? 'border-slate-200 bg-slate-100 text-slate-400 cursor-wait'
                                    : 'border-emerald-600 bg-emerald-50 text-emerald-800 hover:bg-emerald-100 cursor-pointer'
                                }`}
                                title="Tải ảnh chụp hình vẽ tay từ giấy để tự động dựng thành hình hình học chuẩn"
                              >
                                <Sparkles className="w-3.5 h-3.5 text-emerald-700" />
                                Upload ảnh → Dựng hình
                                <input
                                  type="file"
                                  accept="image/*,.png,.jpg,.jpeg,.webp"
                                  disabled={uploadingQId === q.id}
                                  onChange={(e) => {
                                    const file = e.target.files?.[0];
                                    if (file) {
                                      setHandwritingGeoTarget({
                                        questionId: q.id,
                                        label: `Câu ${q.number} (Tự luận)`,
                                        prompt: q.prompt || '',
                                        initialUploadFile: { file, nonce: Date.now() },
                                      });
                                    }
                                    e.target.value = '';
                                  }}
                                  className="sr-only"
                                />
                              </label>

                              <button
                                type="button"
                                disabled={uploadingQId === q.id}
                                onClick={() =>
                                  setSketchpadState((prev) => ({
                                    isOpen: true,
                                    questionId: q.id,
                                    autoAiNonce: prev.autoAiNonce,
                                  }))
                                }
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md border border-sky-700 bg-sky-700 text-white hover:bg-sky-800 disabled:opacity-60 transition-colors whitespace-nowrap cursor-pointer"
                              >
                                <Compass className="w-3.5 h-3.5" />
                                Vẽ hình Geometer’s Sketchpad
                              </button>

                              <label
                                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md border transition-colors whitespace-nowrap ${
                                  uploadingQId === q.id
                                    ? 'border-slate-200 bg-slate-100 text-slate-400 cursor-wait'
                                    : 'border-sky-600 bg-white text-sky-700 hover:bg-sky-50 cursor-pointer'
                                }`}
                              >
                                {uploadingQId === q.id ? (
                                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                ) : (
                                  <Upload className="w-3.5 h-3.5" />
                                )}
                                {uploadingQId === q.id ? 'Đang tải lên...' : 'Chọn ảnh / PDF / Word'}
                                <input
                                  type="file"
                                  multiple
                                  accept=".png,.jpg,.jpeg,.webp,.pdf,.docx,.doc,image/*"
                                  disabled={uploadingQId === q.id}
                                  onChange={(e) => {
                                    const picked = e.target.files;
                                    void handleUploadEssayFiles(q.id, picked);
                                    e.target.value = '';
                                  }}
                                  className="sr-only"
                                />
                              </label>
                            </div>
                          </div>

                          {uploadErrorByQ[q.id] && (
                            <div className="flex items-start gap-2 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
                              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                              <span>{uploadErrorByQ[q.id]}</span>
                            </div>
                          )}

                          {(attachmentsByQuestion[q.id]?.length || 0) > 0 && (
                            <EssayAttachmentGallery
                              attachments={attachmentsByQuestion[q.id]}
                              getAuthToken={getAuthToken}
                              onRemove={(attId) => void handleRemoveEssayAttachment(q.id, attId)}
                              compact
                            />
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        {/* Right Sticky Control & Navigation Deck (30%) */}
        <aside className="lg:col-span-4 lg:sticky lg:top-20 space-y-4">
          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-5">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-sm font-bold text-slate-900">
                Bảng theo dõi câu hỏi
              </h3>
              <span className="text-xs font-mono-tabular text-slate-600">
                {progress.answered}/{progress.total} đã làm
              </span>
            </div>

            <div className="w-full bg-slate-100 h-2 rounded-full overflow-hidden">
              <div
                className="bg-sky-700 h-full transition-all duration-200"
                style={{
                  width: `${progress.total ? Math.round((progress.answered / progress.total) * 100) : 0}%`,
                }}
              />
            </div>

            <div className="grid grid-cols-6 gap-2">
              {allQuestions.map((q) => {
                const answered = isQuestionAnswered(
                  q.id,
                  q.type,
                  q.subItems?.map((s) => s.key)
                );
                const flagged = Boolean(flaggedIds[q.id]);
                return (
                  <button
                    key={q.id}
                    type="button"
                    onClick={() => jumpToQuestion(q.id, q.sectionId)}
                    className={`h-9 rounded-lg text-xs font-mono-tabular font-semibold border transition-colors relative cursor-pointer ${
                      answered
                        ? 'bg-sky-700 border-sky-700 text-white'
                        : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    {q.number}
                    {flagged && (
                      <span
                        className="absolute -top-1 -right-1 w-2.5 h-2.5 rounded-full bg-amber-500 border border-white"
                        title="Đã đánh dấu xem lại"
                      />
                    )}
                  </button>
                );
              })}
            </div>

            <div className="pt-3 border-t border-slate-100 flex flex-wrap gap-x-4 gap-y-2 text-xs text-slate-500">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-3 h-3 rounded bg-sky-700 inline-block" />
                Đã trả lời
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-3 h-3 rounded border border-slate-300 bg-white inline-block" />
                Chưa làm
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-full bg-amber-500 inline-block" />
                Đánh dấu
              </span>
            </div>

            <div className="pt-2 flex flex-col gap-2">
              <button
                type="button"
                onClick={() =>
                  setSketchpadState((prev) => ({
                    isOpen: true,
                    questionId: essayTargets[0]?.id || null,
                    autoAiNonce: prev.autoAiNonce,
                  }))
                }
                className={`w-full inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-semibold rounded-lg border transition-colors cursor-pointer whitespace-nowrap ${
                  sketchpadState.isOpen
                    ? 'border-sky-600 bg-sky-50 text-sky-800'
                    : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                }`}
              >
                <Compass className="w-4 h-4" />
                Vẽ hình Geometer’s Sketchpad
              </button>
              {exam.allowAiGeometryDraw && essayTargets.length > 0 && (
                <button
                  type="button"
                  onClick={() =>
                    setSketchpadState((prev) => ({
                      isOpen: true,
                      questionId: essayTargets[0]?.id || null,
                      autoAiNonce: prev.autoAiNonce + 1,
                    }))
                  }
                  className="w-full inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-semibold rounded-lg border border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100 transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Sparkles className="w-4 h-4 text-amber-600" />
                  AI vẽ hình theo đề
                </button>
              )}
              <button
                type="button"
                onClick={() => setShowCalculator((v) => !v)}
                className={`w-full inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-semibold rounded-lg border transition-colors cursor-pointer whitespace-nowrap ${
                  showCalculator
                    ? 'border-sky-600 bg-sky-50 text-sky-800'
                    : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                }`}
              >
                <Calculator className="w-4 h-4" />
                {showCalculator ? 'Ẩn máy tính cầm tay' : 'Máy tính cầm tay'}
              </button>
              <button
                type="button"
                onClick={() => setShowConfirmModal(true)}
                disabled={isSubmitting}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-sky-700 hover:bg-sky-800 disabled:opacity-60 rounded-lg transition-colors cursor-pointer"
              >
                <FileCheck2 className="w-4 h-4" />
                Nộp bài và xem điểm
              </button>
              <button
                type="button"
                onClick={onExitExam}
                className="w-full px-4 py-2 text-xs font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-50 rounded-lg transition-colors cursor-pointer"
              >
                Rời phòng thi (không lưu bài)
              </button>
            </div>
          </div>
        </aside>
      </div>

      {/* Floating Draggable Scientific Calculator */}
      <ScientificCalculator
        isOpen={showCalculator}
        onClose={() => setShowCalculator(false)}
      />

      {/* Geometer's Sketchpad Interactive Dynamic Geometry Workspace */}
      <SketchpadModal
        isOpen={sketchpadState.isOpen}
        examId={exam.id}
        initialQuestionId={sketchpadState.questionId}
        essayTargets={essayTargets}
        allowAiGeometryDraw={Boolean(exam.allowAiGeometryDraw)}
        autoAiDrawNonce={sketchpadState.autoAiNonce}
        getAuthToken={getAuthToken}
        questionPrompts={questionPrompts}
        onClose={() => setSketchpadState((prev) => ({ ...prev, isOpen: false }))}
        onAttachImageFile={(qId, file) => handleUploadEssayFiles(qId, [file])}
      />

      {/* MathType Online Equation Editor Modal */}
      <MathTypeModal
        isOpen={Boolean(mathTypeTarget)}
        questionLabel={mathTypeTarget?.label}
        onClose={() => setMathTypeTarget(null)}
        onInsert={(wrappedLatex) => {
          if (mathTypeTarget) {
            mathTypeTarget.onInsert(wrappedLatex);
          }
        }}
      />

      {/* Handwritten Math Recognition Modal (Essay Sections) */}
      <HandwritingMathModal
        isOpen={Boolean(handwritingTarget)}
        questionLabel={handwritingTarget?.label}
        getAuthToken={getAuthToken}
        onClose={() => setHandwritingTarget(null)}
        onInsert={(wrappedLatex) => {
          if (handwritingTarget) {
            handwritingTarget.onInsert(wrappedLatex);
          }
        }}
      />

      {/* Handwritten Geometry Sketch Recognition Modal (Essay & Short Answer) */}
      <HandwrittenGeometryModal
        isOpen={Boolean(handwritingGeoTarget)}
        questionId={handwritingGeoTarget?.questionId ?? null}
        questionLabel={handwritingGeoTarget?.label}
        questionPrompt={handwritingGeoTarget?.prompt}
        initialUploadFile={handwritingGeoTarget?.initialUploadFile ?? null}
        getAuthToken={getAuthToken}
        onClose={() => setHandwritingGeoTarget(null)}
        onAttachImageFile={(qId, file) => handleUploadEssayFiles(qId, [file], { imageOnly: true })}
        onOpenInSketchpad={(qId, doc: GspDocument) => {
          try {
            window.localStorage.setItem(
              `eduexam_gsp_v1_${exam.id}_${qId}`,
              JSON.stringify(doc)
            );
          } catch {
            // Ignore localStorage quota issues
          }
          setSketchpadState((prev) => ({
            isOpen: true,
            questionId: qId,
            autoAiNonce: prev.autoAiNonce,
          }));
        }}
      />

      {/* Confirm Submit Modal */}
      {showConfirmModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl max-w-md w-full p-6 space-y-5">
            <div className="flex items-start justify-between gap-4">
              <div className="flex items-center gap-2.5 text-slate-900">
                <AlertCircle className="w-5 h-5 text-sky-700 shrink-0" />
                <h3 className="font-display text-lg font-bold">Xác nhận nộp bài thi</h3>
              </div>
              <button
                type="button"
                onClick={() => setShowConfirmModal(false)}
                className="text-slate-400 hover:text-slate-700 p-1"
                aria-label="Đóng"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-2 text-sm text-slate-600">
              <p>
                Bạn đã hoàn thành{' '}
                <span className="font-semibold text-slate-900 font-mono-tabular">
                  {progress.answered}/{progress.total}
                </span>{' '}
                câu hỏi và còn{' '}
                <span className="font-semibold text-slate-900 font-mono-tabular">
                  {formatTimer(secondsLeft)}
                </span>
                .
              </p>
              {progress.answered < progress.total && (
                <p className="text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2 text-xs">
                  Lưu ý: Vẫn còn {progress.total - progress.answered} câu chưa có câu trả lời.
                </p>
              )}
            </div>

            <div className="flex items-center justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={() => setShowConfirmModal(false)}
                className="px-4 py-2 text-sm font-medium text-slate-700 border border-slate-200 hover:bg-slate-50 rounded-lg transition-colors cursor-pointer"
              >
                Làm bài tiếp
              </button>
              <button
                type="button"
                onClick={handleConfirmSubmit}
                disabled={isSubmitting}
                className="inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold text-white bg-sky-700 hover:bg-sky-800 rounded-lg transition-colors cursor-pointer"
              >
                <Check className="w-4 h-4" />
                Chắc chắn nộp bài
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
