import React, { useState } from 'react';
import { User } from 'firebase/auth';
import {
  CheckCircle2,
  FileText,
  FileUp,
  Loader2,
  Play,
  RefreshCw,
  Save,
  Sparkles,
} from 'lucide-react';
import { saveExamToFirestore } from '../services/examService';
import { ExamData, ExamSection } from '../types/exam';
import {
  cleanClassFilterName,
  GRADE_OPTIONS,
  normalizeGradeValue,
} from '../utils/gradeClassification';
import { MathText } from './MathText';

interface ExamUploaderViewProps {
  user: User;
  availableClasses?: string[];
  onExamSaved: (saved: ExamData) => void;
  onTakeExamImmediately: (exam: ExamData) => void;
}

interface ParsedDraft {
  title: string;
  school: string;
  examCode: string;
  schoolYear: string;
  subject: string;
  grade: string;
  className: string;
  durationMinutes: number;
  sourceFileName: string;
  sections: ExamSection[];
}

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const commaIdx = result.indexOf(',');
      resolve(commaIdx !== -1 ? result.slice(commaIdx + 1) : result);
    };
    reader.onerror = () => reject(new Error('Không thể đọc tệp từ máy tính.'));
    reader.readAsDataURL(file);
  });
}

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

export const ExamUploaderView: React.FC<ExamUploaderViewProps> = ({
  user,
  availableClasses = [],
  onExamSaved,
  onTakeExamImmediately,
}) => {
  const [rawText, setRawText] = useState('');
  const [selectedFileName, setSelectedFileName] = useState('');
  const [isParsing, setIsParsing] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [parsedDraft, setParsedDraft] = useState<ParsedDraft | null>(null);
  const [isPublished, setIsPublished] = useState(true);
  const [allowAiGeometryDraw, setAllowAiGeometryDraw] = useState(false);
  const [lastParsePayload, setLastParsePayload] = useState<{
    fileName: string;
    mimeType?: string;
    base64Data?: string;
    rawText?: string;
    useSamplePdf?: boolean;
  } | null>(null);

  const runParseRequest = async (payload: {
    fileName: string;
    mimeType?: string;
    base64Data?: string;
    rawText?: string;
    useSamplePdf?: boolean;
  }) => {
    setLastParsePayload(payload);
    setIsParsing(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const idToken = await user.getIdToken();
      let res: Response | null = null;
      let data: { exam?: ParsedDraft; error?: string } = {};

      for (let attempt = 0; attempt < 2; attempt++) {
        res = await fetch('/api/parse-exam', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${idToken}`,
          },
          body: JSON.stringify(payload),
        });
        data = (await res.json().catch(() => ({}))) as {
          exam?: ParsedDraft;
          error?: string;
        };
        if (res.ok && data.exam) break;
        if ((res.status === 503 || res.status === 502) && attempt === 0) {
          await new Promise((r) => setTimeout(r, 1000));
          continue;
        }
        break;
      }

      if (!res || !res.ok || !data.exam) {
        throw new Error(data.error || 'Không thể phân tích tệp đề thi.');
      }

      const ex = data.exam;
      setParsedDraft({
        title: ex.title || 'Đề kiểm tra mới',
        school: ex.school || '',
        examCode: ex.examCode || 'ĐỀ SỐ 1',
        schoolYear: ex.schoolYear || '',
        subject: ex.subject || 'TOÁN HỌC',
        grade: normalizeGradeValue(ex.grade || 'LỚP 9', 'LỚP 9'),
        className: cleanClassFilterName(ex.className || ''),
        durationMinutes: Number(ex.durationMinutes) || 90,
        sourceFileName: payload.fileName,
        sections: Array.isArray(ex.sections) ? ex.sections : [],
      });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Lỗi phân tích đề thi.');
    } finally {
      setIsParsing(false);
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setSelectedFileName(file.name);

    const ext = file.name.toLowerCase().split('.').pop() || '';
    if (ext === 'txt' || ext === 'tex' || ext === 'md') {
      const text = await file.text();
      setRawText(text);
      await runParseRequest({ fileName: file.name, rawText: text });
      return;
    }

    const mimeType =
      ext === 'pdf'
        ? 'application/pdf'
        : ext === 'png'
        ? 'image/png'
        : ext === 'webp'
        ? 'image/webp'
        : ext === 'jpg' || ext === 'jpeg'
        ? 'image/jpeg'
        : file.type || 'application/pdf';
    const base64Data = await fileToBase64(file);
    await runParseRequest({
      fileName: file.name,
      mimeType,
      base64Data,
    });
  };

  const handleParseSamplePdf = async () => {
    setSelectedFileName('mauToan9_2fbc65c9.pdf');
    await runParseRequest({
      fileName: 'mauToan9_2fbc65c9.pdf',
      mimeType: 'application/pdf',
      useSamplePdf: true,
    });
  };

  const handleParseRawText = async () => {
    if (!rawText.trim()) {
      setErrorMsg('Vui lòng dán nội dung đề thi hoặc chọn tệp để tải lên.');
      return;
    }
    await runParseRequest({
      fileName: selectedFileName || 'de-thi-nhap-tay.tex',
      rawText,
    });
  };

  const handleSaveToBank = async () => {
    if (!parsedDraft || parsedDraft.sections.length === 0) return;
    setIsSaving(true);
    setErrorMsg(null);
    try {
      const idToken = await user.getIdToken();
      const normalizedClass = cleanClassFilterName(parsedDraft.className);
      const normalizedDraft = {
        ...parsedDraft,
        grade: normalizeGradeValue(parsedDraft.grade, 'LỚP 9'),
        className: normalizedClass || undefined,
        isPublished,
      };
      let draftToSave: ExamData | Omit<ExamData, 'id' | 'authorId' | 'createdAt' | 'updatedAt'> =
        normalizedDraft;
      try {
        draftToSave = await saveExamToFirestore(normalizedDraft, user);
      } catch {
        // Fallback to server SQLite persistence if Firestore rules aren't deployed yet
      }

      const res = await fetch('/api/admin/exams', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          ...draftToSave,
          grade: normalizedDraft.grade,
          className: normalizedClass,
          allowAiGeometryDraw,
        }),
      });
      const data = (await res.json()) as { exam?: ExamData; error?: string };
      if (!res.ok || !data.exam) {
        throw new Error(data.error || 'Không thể lưu đề thi vào máy chủ.');
      }
      setSuccessMsg(`Đã lưu đề thi "${data.exam.title}" vào kho đề thi thành công.`);
      onExamSaved(data.exam);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Lỗi khi lưu đề thi.');
    } finally {
      setIsSaving(false);
    }
  };

  const totalQuestions =
    parsedDraft?.sections.reduce((sum, s) => sum + (s.questions?.length || 0), 0) || 0;

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-8 space-y-8">
      <div className="space-y-2">
        <h1 className="font-display text-2xl font-bold text-slate-900">
          Nạp & Chuẩn hoá Đề Thi Từ Tệp PDF / LaTeX
        </h1>
        <p className="text-sm text-slate-600 max-w-3xl leading-relaxed">
          Tải lên tệp đề thi (PDF, ảnh chụp đề thi, tệp mã nguồn LaTeX `.tex` hoặc văn bản `.txt`) có cấu trúc tương tự tệp mẫu. Hệ thống sẽ tự động tách các phần Trắc nghiệm, Đúng – Sai, Trả lời ngắn, Tự luận và bảng Đáp án để học sinh đăng nhập vào thi ngay.
        </p>
      </div>

      {/* Upload & Paste Panel */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6 space-y-5">
          <div className="space-y-1">
            <h2 className="font-display text-base font-bold text-slate-900">
              1. Chọn tệp đề thi từ máy tính
            </h2>
            <p className="text-xs text-slate-500">
              Hỗ trợ định dạng: PDF (`.pdf`), LaTeX (`.tex`), Văn bản (`.txt`), Hình ảnh (`.png`, `.jpg`)
            </p>
          </div>

          <label className="block border-2 border-dashed border-slate-300 hover:border-sky-600 rounded-xl p-6 text-center cursor-pointer transition-colors bg-slate-50/50">
            <FileUp className="w-8 h-8 text-sky-700 mx-auto mb-2" />
            <div className="text-sm font-semibold text-slate-900">
              {selectedFileName || 'Nhấn để chọn tệp đề thi'}
            </div>
            <div className="text-xs text-slate-500 mt-1">
              Tối đa 20MB · Tự động nhận diện công thức $...$
            </div>
            <input
              type="file"
              accept=".pdf,.txt,.tex,.md,.png,.jpg,.jpeg"
              onChange={handleFileChange}
              className="sr-only"
              disabled={isParsing}
            />
          </label>

          <div className="pt-2 border-t border-slate-100 space-y-3">
            <div className="text-xs font-medium text-slate-500">
              Hoặc kiểm thử trình đọc PDF trên chính tệp mẫu bạn đã gửi:
            </div>
            <button
              type="button"
              onClick={handleParseSamplePdf}
              disabled={isParsing}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium text-sky-700 border border-sky-200 bg-sky-50/60 hover:bg-sky-50 disabled:opacity-60 rounded-lg transition-colors cursor-pointer"
            >
              {isParsing ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <FileText className="w-4 h-4" />
              )}
              Đọc thử tệp PDF mẫu (mauToan9_2fbc65c9.pdf)
            </button>
          </div>
        </div>

        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <div className="space-y-1">
            <h2 className="font-display text-base font-bold text-slate-900">
              2. Hoặc dán trực tiếp nội dung đề thi có mã LaTeX
            </h2>
            <p className="text-xs text-slate-500">
              Dán toàn văn đề thi gồm các câu hỏi và phần Đáp án ở cuối bài.
            </p>
          </div>

          <textarea
            rows={7}
            value={rawText}
            onChange={(e) => setRawText(e.target.value)}
            placeholder="Ví dụ:&#10;PHẦN I. Trắc nghiệm&#10;Câu 1. Phương trình nào là phương trình bậc nhất hai ẩn $x$ và $y$?&#10;A. $0x + 0y = 5$.   B. $2x - 3y = 1$..."
            className="w-full px-3.5 py-2.5 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-600 focus:border-sky-600 font-mono"
          />

          <div className="flex items-center justify-end">
            <button
              type="button"
              onClick={handleParseRawText}
              disabled={isParsing || !rawText.trim()}
              className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-sky-700 hover:bg-sky-800 disabled:opacity-50 rounded-lg transition-colors cursor-pointer"
            >
              {isParsing ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Đang phân tích cấu trúc đề...
                </>
              ) : (
                <>
                  <Sparkles className="w-4 h-4" />
                  Phân tích nội dung đề thi
                </>
              )}
            </button>
          </div>
        </div>
      </div>

      {errorMsg && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-5 py-4 text-sm text-red-800 flex flex-wrap items-center justify-between gap-3">
          <span>{errorMsg}</span>
          {lastParsePayload && (
            <button
              type="button"
              disabled={isParsing}
              onClick={() => runParseRequest(lastParsePayload)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-red-800 bg-white border border-red-300 hover:bg-red-100 disabled:opacity-60 rounded-lg cursor-pointer whitespace-nowrap"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Thử phân tích lại
            </button>
          )}
        </div>
      )}

      {successMsg && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-5 py-4 text-sm text-emerald-900 flex items-center gap-2.5">
          <CheckCircle2 className="w-5 h-5 text-emerald-700 shrink-0" />
          <span>{successMsg}</span>
        </div>
      )}

      {/* Parsed Exam Editor & Live KaTeX Preview */}
      {parsedDraft && (
        <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-slate-200">
            <div>
              <h2 className="font-display text-lg font-bold text-slate-900">
                Xem trước đề thi đã chuẩn hoá ({totalQuestions} câu hỏi)
              </h2>
              <p className="text-xs text-slate-500">
                Kiểm tra thông tin chung và công thức toán học trước khi lưu vào hệ thống.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <label className="inline-flex items-center gap-2 text-sm text-slate-700 cursor-pointer mr-2">
                <input
                  type="checkbox"
                  checked={isPublished}
                  onChange={(e) => setIsPublished(e.target.checked)}
                  className="rounded border-slate-300 text-sky-700 focus:ring-sky-600"
                />
                Mở cho học sinh thi ngay
              </label>

              <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={allowAiGeometryDraw}
                  onChange={(e) => setAllowAiGeometryDraw(e.target.checked)}
                  className="rounded border-slate-300 text-sky-700 focus:ring-sky-600"
                />
                <span>Cho phép HS dùng AI vẽ hình</span>
              </label>

              <button
                type="button"
                onClick={handleSaveToBank}
                disabled={isSaving}
                className="inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold text-white bg-sky-700 hover:bg-sky-800 disabled:opacity-60 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
              >
                <Save className="w-4 h-4" />
                {isSaving ? 'Đang lưu...' : 'Lưu vào Kho Đề Thi'}
              </button>

              <button
                type="button"
                onClick={() =>
                  onTakeExamImmediately({
                    id: 'mau-toan-9-de-1',
                    authorId: user.uid,
                    ...parsedDraft,
                    isPublished,
                    allowAiGeometryDraw,
                  })
                }
                className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-sky-700 border border-sky-200 hover:bg-sky-50 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
              >
                <Play className="w-4 h-4" />
                Thi thử ngay
              </button>
            </div>
          </div>

          {/* Editable Metadata */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">
                Tên kỳ thi
              </label>
              <input
                type="text"
                value={parsedDraft.title}
                onChange={(e) =>
                  setParsedDraft({ ...parsedDraft, title: e.target.value })
                }
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">
                Môn học
              </label>
              <input
                type="text"
                value={parsedDraft.subject}
                onChange={(e) =>
                  setParsedDraft({ ...parsedDraft, subject: e.target.value })
                }
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">
                Khối lớp (6, 7, 8, 9)
              </label>
              <select
                value={normalizeGradeValue(parsedDraft.grade, 'LỚP 9')}
                onChange={(e) =>
                  setParsedDraft({ ...parsedDraft, grade: e.target.value })
                }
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
              <label className="block text-xs font-medium text-slate-600 mb-1">
                Phân loại theo lớp (tuỳ chọn)
              </label>
              <input
                type="text"
                list="uploader-known-classes"
                value={parsedDraft.className}
                onChange={(e) =>
                  setParsedDraft({ ...parsedDraft, className: e.target.value })
                }
                placeholder="Để trống = Dùng chung cả khối (VD: 6A, 8B, 9A)"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
              <datalist id="uploader-known-classes">
                {availableClasses.map((cls) => (
                  <option key={cls} value={cls} />
                ))}
              </datalist>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">
                Trường / Mã đề
              </label>
              <input
                type="text"
                value={parsedDraft.school || parsedDraft.examCode}
                onChange={(e) =>
                  setParsedDraft({ ...parsedDraft, school: e.target.value })
                }
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">
                Thời gian (phút)
              </label>
              <input
                type="number"
                min={5}
                max={300}
                value={parsedDraft.durationMinutes}
                onChange={(e) =>
                  setParsedDraft({
                    ...parsedDraft,
                    durationMinutes: Number(e.target.value) || 90,
                  })
                }
                className="w-full px-3 py-2 text-sm font-mono-tabular border border-slate-300 rounded-lg"
              />
            </div>
          </div>

          {/* Preview Questions */}
          <div className="space-y-6 max-h-[540px] overflow-y-auto pr-2">
            {parsedDraft.sections.map((sec) => (
              <div key={sec.id} className="space-y-3">
                <div className="font-display font-bold text-slate-900 border-b border-slate-100 pb-1.5">
                  {sec.title} ({sec.totalPoints} điểm)
                </div>
                <div className="space-y-3">
                  {sec.questions.map((q) => (
                    <div
                      key={q.id}
                      className="border border-slate-200 rounded-lg p-4 text-sm space-y-2 bg-slate-50/40"
                    >
                      <div className="flex items-center justify-between text-xs text-slate-500">
                        <span className="font-semibold text-slate-900">
                          Câu {q.number}
                        </span>
                        <span>
                          {q.correctOption
                            ? `Đáp án: ${q.correctOption}`
                            : q.correctAnswer
                            ? `Đáp án: ${q.correctAnswer}`
                            : `${q.points} đ`}
                        </span>
                      </div>
                      <div className="text-slate-800">
                        <MathText text={q.prompt} />
                      </div>
                      {q.options && q.options.length > 0 && (
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-xs text-slate-700 pt-1">
                          {q.options.map((o) => (
                            <div key={o.label}>
                              <strong>{o.label}.</strong> <MathText text={o.text} />
                            </div>
                          ))}
                        </div>
                      )}
                      {q.subItems && q.subItems.length > 0 && (
                        <div className="space-y-1 text-xs text-slate-700 pt-1">
                          {q.subItems.map((s) => (
                            <div key={s.key}>
                              <strong>{s.key})</strong> <MathText text={s.text} /> —{' '}
                              <span className="font-semibold text-sky-700">
                                {s.correctAnswer ? 'Đúng' : 'Sai'}
                              </span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
