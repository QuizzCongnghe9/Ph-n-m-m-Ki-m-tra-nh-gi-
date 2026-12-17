import React, { useState } from 'react';
import {
  ArrowLeft,
  BookOpenCheck,
  CheckCircle2,
  Clock,
  Loader2,
  MinusCircle,
  PenLine,
  Trash2,
  XCircle,
} from 'lucide-react';
import { ExamData, ExamSubmission } from '../types/exam';
import { isShortAnswerMatch, scoreTrueFalseQuestion } from '../utils/scoring';
import {
  resolveEssayItemDescription,
  stripRubricPointsFromSolution,
} from '../utils/essayRubric';
import { GeometryDiagram } from './GeometryDiagram';
import { EssayAttachmentGallery } from './EssayAttachmentGallery';
import { MathText } from './MathText';

interface SubmissionResultViewProps {
  exam: ExamData;
  submission: ExamSubmission;
  isTeacher?: boolean;
  getAuthToken?: () => Promise<string>;
  onBack: () => void;
  onRetake?: () => void;
  onCancelSubmission?: () => Promise<void>;
}

function formatDuration(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${m} phút ${s} giây`;
}

export const SubmissionResultView: React.FC<SubmissionResultViewProps> = ({
  exam,
  submission,
  isTeacher = false,
  getAuthToken,
  onBack,
  onRetake,
  onCancelSubmission,
}) => {
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [isCancelling, setIsCancelling] = useState(false);
  const [cancelError, setCancelError] = useState<string | null>(null);

  const canCancel = Boolean(onCancelSubmission) && (isTeacher || submission.status !== 'graded');

  const handleConfirmCancel = async () => {
    if (!onCancelSubmission) return;
    setIsCancelling(true);
    setCancelError(null);
    try {
      await onCancelSubmission();
    } catch (err) {
      setCancelError(
        err instanceof Error ? err.message : 'Không thể huỷ bài nộp. Vui lòng thử lại.'
      );
      setIsCancelling(false);
    }
  };

  const answers = submission.answers || {};
  const totalWithEssay =
    typeof submission.essayScore === 'number'
      ? Number((submission.autoTotalScore + submission.essayScore).toFixed(2))
      : null;

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 py-8 space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-2 text-sm font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" />
          Quay lại danh sách đề thi
        </button>

        <div className="flex flex-wrap items-center gap-2.5">
          {canCancel && (
            confirmCancel ? (
              <div className="inline-flex items-center gap-2">
                <button
                  type="button"
                  disabled={isCancelling}
                  onClick={handleConfirmCancel}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-sm font-semibold text-white bg-red-600 hover:bg-red-700 disabled:opacity-60 rounded-lg cursor-pointer whitespace-nowrap"
                >
                  {isCancelling && <Loader2 className="w-4 h-4 animate-spin" />}
                  Xác nhận huỷ bài nộp
                </button>
                <button
                  type="button"
                  disabled={isCancelling}
                  onClick={() => setConfirmCancel(false)}
                  className="px-3.5 py-2 text-sm font-medium text-slate-700 border border-slate-200 hover:bg-slate-50 rounded-lg cursor-pointer whitespace-nowrap"
                >
                  Giữ lại
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmCancel(true)}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium text-red-700 border border-red-200 hover:bg-red-50 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
              >
                <Trash2 className="w-4 h-4" />
                {isTeacher ? 'Huỷ bài nộp của HS' : 'Huỷ bài nộp gửi GV'}
              </button>
            )
          )}

          {onRetake && (
            <button
              type="button"
              onClick={onRetake}
              className="px-4 py-2 text-sm font-medium text-sky-700 border border-sky-200 hover:bg-sky-50 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
            >
              Làm lại đề thi này
            </button>
          )}
        </div>
      </div>

      {cancelError && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {cancelError}
        </div>
      )}

      {/* Score Summary Card */}
      <div className="bg-white border border-slate-200 rounded-xl p-6 sm:p-8 space-y-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <div className="text-xs text-slate-500">
              {exam.school ? `${exam.school} · ` : ''}
              {exam.examCode} · {exam.subject} {exam.grade}
            </div>
            <h1 className="font-display text-2xl font-bold text-slate-900">
              Kết quả bài thi: {exam.title}
            </h1>
            <div className="text-sm text-slate-600 flex flex-wrap items-center gap-x-3 gap-y-1">
              <span>Thí sinh: <strong className="text-slate-900">{submission.studentName}</strong></span>
              {submission.studentCode && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>SBD: {submission.studentCode}</span>
                </>
              )}
              {submission.className && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>Lớp: {submission.className}</span>
                </>
              )}
              <span aria-hidden="true">·</span>
              <span className="inline-flex items-center gap-1">
                <Clock className="w-3.5 h-3.5 text-slate-400" />
                {formatDuration(submission.durationSeconds)}
              </span>
            </div>
          </div>

          <div className="text-right">
            <div className="text-xs font-medium text-slate-500">
              {totalWithEssay !== null ? 'Tổng điểm (đã chấm tự luận)' : 'Điểm trắc nghiệm tự động'}
            </div>
            <div className="font-mono-tabular text-3xl font-bold text-sky-700">
              {totalWithEssay !== null
                ? `${totalWithEssay.toFixed(2).replace('.', ',')} / ${(submission.maxAutoScore + submission.essayMaxScore).toFixed(1).replace('.', ',')}`
                : `${submission.autoTotalScore.toFixed(2).replace('.', ',')} / ${submission.maxAutoScore.toFixed(1).replace('.', ',')}`}
            </div>
          </div>
        </div>

        {/* Section Breakdown Grid */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 pt-4 border-t border-slate-100">
          <div>
            <div className="text-xs text-slate-500">Phần I · Nhiều lựa chọn</div>
            <div className="font-mono-tabular text-lg font-semibold text-slate-900 mt-0.5">
              {submission.mcqScore.toFixed(2).replace('.', ',')} đ
            </div>
          </div>
          <div>
            <div className="text-xs text-slate-500">Phần II · Đúng – Sai</div>
            <div className="font-mono-tabular text-lg font-semibold text-slate-900 mt-0.5">
              {submission.tfScore.toFixed(2).replace('.', ',')} đ
            </div>
          </div>
          <div>
            <div className="text-xs text-slate-500">Phần III · Trả lời ngắn</div>
            <div className="font-mono-tabular text-lg font-semibold text-slate-900 mt-0.5">
              {submission.shortScore.toFixed(2).replace('.', ',')} đ
            </div>
          </div>
          <div>
            <div className="text-xs text-slate-500">Phần IV · Tự luận</div>
            <div className="font-mono-tabular text-lg font-semibold text-slate-900 mt-0.5">
              {typeof submission.essayScore === 'number'
                ? `${submission.essayScore.toFixed(2).replace('.', ',')} / ${submission.essayMaxScore.toFixed(1).replace('.', ',')} đ`
                : `Chờ chấm (tối đa ${submission.essayMaxScore.toFixed(1).replace('.', ',')} đ)`}
            </div>
          </div>
        </div>

        {submission.teacherFeedback && (
          <div className="rounded-lg border border-red-200 bg-red-50/70 p-4 text-sm text-red-900 space-y-1">
            <div className="inline-flex items-center gap-1.5 font-semibold text-red-700">
              <PenLine className="w-4 h-4" />
              <span>Nhận xét mực đỏ của giáo viên:</span>
            </div>
            <p className="leading-relaxed text-red-800 font-medium">
              <MathText text={submission.teacherFeedback} />
            </p>
          </div>
        )}
      </div>

      {/* Detailed Question-by-Question Review & Solutions */}
      <div className="space-y-6">
        <div className="flex items-center gap-2 text-slate-900">
          <BookOpenCheck className="w-5 h-5 text-sky-700" />
          <h2 className="font-display text-xl font-bold">
            Đáp án chi tiết và hướng dẫn giải
          </h2>
        </div>

        {exam.sections.map((section) => (
          <div key={section.id} className="space-y-4">
            <div className="border-b border-slate-200 pb-2">
              <h3 className="font-display text-base font-bold text-slate-900">
                {section.title}
              </h3>
            </div>

            {section.questions.map((q) => {
              const studentVal = answers[q.id];
              let statusBadge: React.ReactNode = null;

              if (q.type === 'mcq') {
                const isCorrect = Boolean(studentVal && q.correctOption && studentVal === q.correctOption);
                const isBlank = !studentVal;
                statusBadge = isBlank ? (
                  <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500">
                    <MinusCircle className="w-4 h-4" />
                    Chưa trả lời
                  </span>
                ) : isCorrect ? (
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700">
                    <CheckCircle2 className="w-4 h-4" />
                    Đúng (+{q.points.toFixed(2).replace('.', ',')} đ)
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-red-700">
                    <XCircle className="w-4 h-4" />
                    Sai (0,00 đ)
                  </span>
                );
              } else if (q.type === 'true_false') {
                const tfRes = scoreTrueFalseQuestion(q, answers);
                statusBadge = (
                  <span
                    className={`inline-flex items-center gap-1.5 text-xs font-semibold ${
                      tfRes.score > 0 ? 'text-emerald-700' : 'text-red-700'
                    }`}
                  >
                    {tfRes.score > 0 ? (
                      <CheckCircle2 className="w-4 h-4" />
                    ) : (
                      <XCircle className="w-4 h-4" />
                    )}
                    Đúng {tfRes.correctCount}/{q.subItems?.length || 4} ý (+{tfRes.score.toFixed(2).replace('.', ',')} đ)
                  </span>
                );
              } else if (q.type === 'short_answer') {
                const isCorrect = isShortAnswerMatch(studentVal, q.correctAnswer);
                const isBlank = !studentVal || !studentVal.trim();
                const hasShortAttachment =
                  (submission.essayAttachments?.[q.id]?.length || 0) > 0;
                statusBadge = isBlank ? (
                  <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500">
                    <MinusCircle className="w-4 h-4" />
                    {hasShortAttachment
                      ? 'Đã đính kèm ảnh (chưa nhập đáp số)'
                      : 'Chưa trả lời'}
                  </span>
                ) : isCorrect ? (
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700">
                    <CheckCircle2 className="w-4 h-4" />
                    Đúng (+{q.points.toFixed(2).replace('.', ',')} đ)
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-red-700">
                    <XCircle className="w-4 h-4" />
                    Sai (0,00 đ)
                  </span>
                );
              } else {
                const essayGrade = submission.essayDetails?.[q.id];
                statusBadge = essayGrade ? (
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-sky-800 font-mono-tabular">
                    <CheckCircle2 className="w-4 h-4 text-sky-700" />
                    Đạt {essayGrade.score.toFixed(2).replace('.', ',')} /{' '}
                    {q.points.toFixed(2).replace('.', ',')} đ
                  </span>
                ) : (
                  <span className="text-xs font-medium text-slate-600 font-mono-tabular">
                    Tối đa {q.points.toFixed(2).replace('.', ',')} điểm
                  </span>
                );
              }

              return (
                <div
                  key={q.id}
                  className="bg-white border border-slate-200 rounded-xl p-6 space-y-4"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-sm font-bold text-slate-900">Câu {q.number}</span>
                    {statusBadge}
                  </div>

                  <div className="text-[15px] text-slate-800 leading-relaxed">
                    <MathText text={q.prompt} />
                  </div>

                  {q.diagramType && q.diagramType !== 'none' && (
                    <GeometryDiagram type={q.diagramType} />
                  )}

                  {/* MCQ comparison */}
                  {q.type === 'mcq' && q.options && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-sm">
                      {q.options.map((opt) => {
                        const isChosen = studentVal === opt.label;
                        const isOfficial = q.correctOption === opt.label;
                        let style = 'border-slate-200 bg-white text-slate-700';
                        if (isOfficial) {
                          style = 'border-emerald-500 bg-emerald-50/70 text-emerald-950';
                        } else if (isChosen && !isOfficial) {
                          style = 'border-red-400 bg-red-50/70 text-red-950';
                        }
                        return (
                          <div
                            key={opt.label}
                            className={`px-3.5 py-2.5 rounded-lg border flex items-start justify-between gap-2 ${style}`}
                          >
                            <div className="flex items-start gap-2.5">
                              <span className="font-semibold shrink-0">{opt.label}.</span>
                              <MathText text={opt.text} />
                            </div>
                            {isOfficial && (
                              <span className="text-[11px] font-semibold text-emerald-700 whitespace-nowrap">
                                Đáp án đúng
                              </span>
                            )}
                            {isChosen && !isOfficial && (
                              <span className="text-[11px] font-semibold text-red-700 whitespace-nowrap">
                                Bạn chọn
                              </span>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {/* True/False comparison */}
                  {q.type === 'true_false' && q.subItems && (
                    <div className="border border-slate-200 rounded-lg divide-y divide-slate-200 text-sm">
                      {q.subItems.map((item) => {
                        const chosen = answers[`${q.id}_${item.key}`];
                        const chosenBool =
                          chosen === 'true' ? true : chosen === 'false' ? false : null;
                        const isMatch = chosenBool === item.correctAnswer;
                        return (
                          <div
                            key={item.key}
                            className="p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                          >
                            <div>
                              <span className="font-semibold mr-1.5">{item.key})</span>
                              <MathText text={item.text} />
                            </div>
                            <div className="flex items-center gap-3 text-xs shrink-0">
                              <span className="text-slate-600">
                                Bạn chọn:{' '}
                                <strong className={isMatch ? 'text-emerald-700' : 'text-red-700'}>
                                  {chosenBool === null
                                    ? 'Chưa chọn'
                                    : chosenBool
                                    ? 'Đúng'
                                    : 'Sai'}
                                </strong>
                              </span>
                              <span className="text-slate-300">|</span>
                              <span className="text-emerald-700 font-semibold">
                                Đáp án: {item.correctAnswer ? 'Đúng' : 'Sai'}
                              </span>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {/* Short answer comparison */}
                  {q.type === 'short_answer' && (
                    <div className="space-y-3">
                      <div className="flex flex-wrap items-center gap-6 text-sm bg-slate-50 border border-slate-200 rounded-lg px-4 py-3">
                        <div>
                          <span className="text-slate-500">Bạn trả lời: </span>
                          <span className="font-mono-tabular font-semibold text-slate-900">
                            {studentVal ? <MathText text={studentVal} /> : '—'}
                          </span>
                        </div>
                        <div>
                          <span className="text-slate-500">Đáp án chuẩn: </span>
                          <span className="font-mono-tabular font-semibold text-emerald-700">
                            {q.correctAnswer ? <MathText text={q.correctAnswer} /> : '—'}
                          </span>
                        </div>
                      </div>

                      {(submission.essayAttachments?.[q.id]?.length || 0) > 0 && (
                        <div className="bg-slate-50 border border-slate-200 rounded-lg p-3.5 space-y-2">
                          <div className="text-xs font-medium text-slate-600">
                            Hình ảnh bài làm đã tải lên:
                          </div>
                          <EssayAttachmentGallery
                            attachments={submission.essayAttachments![q.id]}
                            getAuthToken={getAuthToken}
                            compact
                          />
                        </div>
                      )}
                    </div>
                  )}

                  {/* Essay student work + Teacher itemized grading & red-ink comments */}
                  {q.type === 'essay' && (
                    <div className="space-y-3">
                      <div className="bg-slate-50 border border-slate-200 rounded-lg p-4 text-sm space-y-2.5">
                        <div className="text-xs font-medium text-slate-500">
                          Bài làm đã nộp của bạn:
                        </div>
                        <div className="text-slate-800 leading-relaxed">
                          {studentVal?.trim() ? (
                            <MathText text={studentVal} />
                          ) : (submission.essayAttachments?.[q.id]?.length || 0) > 0 ? (
                            <span className="text-xs text-slate-600">
                              Thí sinh đã đính kèm tệp bài làm bên dưới:
                            </span>
                          ) : (
                            'Thí sinh chưa nhập lời giải cho câu này.'
                          )}
                        </div>

                        {(submission.essayAttachments?.[q.id]?.length || 0) > 0 && (
                          <EssayAttachmentGallery
                            attachments={submission.essayAttachments![q.id]}
                            getAuthToken={getAuthToken}
                            compact
                          />
                        )}
                      </div>

                      {submission.essayDetails?.[q.id] && (
                        <div className="border border-red-200 bg-red-50/40 rounded-lg p-4 space-y-3">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-red-700">
                              <PenLine className="w-3.5 h-3.5" />
                              <span>Chi tiết chấm từng ý &amp; Góp ý mực đỏ của giáo viên</span>
                            </div>
                            <span className="text-xs font-mono-tabular font-bold text-red-700">
                              Tổng câu {q.number}:{' '}
                              {submission.essayDetails[q.id].score
                                .toFixed(2)
                                .replace('.', ',')}{' '}
                              / {q.points.toFixed(2).replace('.', ',')} đ
                            </span>
                          </div>

                          <div className="divide-y divide-red-100 border border-red-200/80 rounded-lg bg-white overflow-hidden">
                            {submission.essayDetails[q.id].items.map((item, idx) => {
                              const itemDesc = resolveEssayItemDescription(item, idx, q);
                              return (
                                <div key={item.itemId} className="p-3 space-y-1.5 text-xs">
                                  <div className="flex flex-wrap items-center justify-between gap-2">
                                    <div className="font-semibold text-slate-900">
                                      {item.label}
                                      {itemDesc ? (
                                        <span className="font-normal text-slate-600 ml-1.5">
                                          — <MathText text={itemDesc} />
                                        </span>
                                      ) : null}
                                    </div>
                                    <span className="font-mono-tabular font-semibold text-sky-700 shrink-0">
                                      {item.score.toFixed(2).replace('.', ',')} /{' '}
                                      {item.maxPoints.toFixed(2).replace('.', ',')} đ
                                    </span>
                                  </div>

                                {item.redInkComment && (
                                  <div className="inline-flex items-start gap-1.5 text-red-700 font-medium leading-relaxed">
                                    <PenLine className="w-3 h-3 shrink-0 mt-0.5" />
                                    <span>
                                      <MathText text={item.redInkComment} />
                                    </span>
                                  </div>
                                )}
                                </div>
                              );
                            })}
                          </div>

                          {submission.essayDetails[q.id].redInkComment && (
                            <div className="text-xs font-medium text-red-800 bg-red-50 border border-red-200 rounded-md px-3 py-2 flex items-start gap-1.5">
                              <PenLine className="w-3.5 h-3.5 text-red-700 shrink-0 mt-0.5" />
                              <div>
                                <span className="font-semibold">Lời phê Câu {q.number}: </span>
                                <MathText text={submission.essayDetails[q.id].redInkComment} />
                              </div>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  )}

                  {/* Solution guide */}
                  {q.solutionGuide && (
                    <div className="pt-3 border-t border-slate-100 text-sm text-slate-700 leading-relaxed">
                      <span className="font-semibold text-slate-900">Hướng dẫn giải: </span>
                      <MathText
                        text={
                          isTeacher
                            ? q.solutionGuide
                            : stripRubricPointsFromSolution(q.solutionGuide)
                        }
                      />
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        ))}
      </div>
    </div>
  );
};
