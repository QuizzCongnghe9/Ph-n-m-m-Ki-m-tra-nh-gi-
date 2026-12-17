import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import type { NextFunction, Request, Response } from 'express';
import { getApp, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import mammoth from 'mammoth';
import {
  assignExamToClassRooms,
  createOrUpdateExamRoom,
  createStudentSubmissionRecord,
  deleteClassExamAssignment,
  deleteEssayAttachmentRecord,
  deleteExamMatrix,
  deleteExamRoom,
  deleteQuestionBankItem,
  deleteStoreExam,
  deleteStoreSubmission,
  deleteStudentAccount,
  deleteTeacherGoogleAccount,
  getAllSubmissionAttachmentsMap,
  getAttachmentsBySubmissionId,
  getEssayAttachmentRecord,
  getExamMatrixById,
  getGradingOverridesMap,
  getPersistedSessionSecret,
  getStoreExamById,
  getStoreSubmissionById,
  getStudentAccountByCode,
  getVietnamTodayDateStr,
  gradeStoreSubmission,
  isAuthorizedTeacherEmail,
  isExamAllowedForStudent,
  linkAttachmentsToSubmission,
  listActiveStudentRoomAssignments,
  listAllStoreSubmissions,
  listClassExamAssignments,
  listDistinctAvailableClasses,
  listExamMatrices,
  listExamRooms,
  listQuestionBankItems,
  listStoreExams,
  listStudentAccounts,
  listSubmissionsByStudentCode,
  listTeacherGoogleAccounts,
  normalizeTeacherEmail,
  type PublicStudentAccount,
  resolveSafeUploadPath,
  revokeClassExamAssignment,
  sanitizeEssayDetails,
  saveEssayAttachmentRecord,
  saveExamMatrix,
  saveExamToStore,
  stripExamAnswerKeys,
  updateStoreExamAiGeometryPermission,
  updateStoreExamClassification,
  updateStudentAccountControl,
  updateTeacherGoogleAccountStatus,
  upsertOverrideSubmissionGrade,
  upsertQuestionBankItem,
  upsertStudentAccount,
  upsertStudentAccountsBatch,
  upsertTeacherGoogleAccount,
  verifyStudentCredentials,
} from './src/server/store.ts';
import {
  ensureAttachmentRestoredFromCloud,
  ensureCloudFresh,
  exportWorkspaceSnapshot,
  flushCloudMutations,
  getCloudSyncStatus,
  initCloudStore,
  mergeWorkspaceSnapshot,
} from './src/server/cloudStore.ts';
import {
  calibrateGspDimensions,
  computeAngleDegrees,
  evaluateSketch,
  GSP_CANVAS_HEIGHT,
  GSP_CANVAS_WIDTH,
  type GspAngleMark,
  type GspCircle,
  type GspDimensionConstraint,
  type GspDocument,
  type GspLinear,
  type GspObject,
  type GspPoint,
  type GspPolygon,
  type GspSegmentMark,
  type GspTextLabel,
} from './src/utils/gspEngine.ts';
import {
  cleanClassFilterName,
  normalizeClassFilterKey,
  normalizeGradeValue,
} from './src/utils/gradeClassification.ts';
import type {
  CognitiveLevel,
  EssayAttachmentKind,
  EssayItemGrade,
  ExamData,
  ExamMatrix,
  ExamQuestion,
  ExamSection,
  MatrixUnit,
  QuestionBankItem,
  SectionType,
  StudentAnswersMap,
} from './src/types/exam.ts';
import {
  getRequirementForUnitLevel,
  TOAN9_HKI_MATRIX_ID,
} from './src/data/toan9HkiMatrix.ts';
import {
  extractEssayRubricItems,
  stripRubricPointsFromSolution,
} from './src/utils/essayRubric.ts';
import {
  generateStudentExamVariant,
  resolveExamForSubmission,
} from './src/utils/examVariant.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const firebaseConfigPath = path.resolve(__dirname, 'firebase-applet-config.json');
const firebaseConfig = JSON.parse(fs.readFileSync(firebaseConfigPath, 'utf8')) as {
  projectId: string;
};

const adminApp = getApps().length
  ? getApp()
  : initializeApp({ projectId: firebaseConfig.projectId });
const adminAuth = getAuth(adminApp);

const ADMIN_EMAIL = process.env.ADMIN_EMAIL || 'trannghia081980@gmail.com';

const app = express();
const PORT = Number(process.env.PORT) || 3000;

app.use(express.json({ limit: '25mb' }));

interface TeacherRequest extends Request {
  teacher?: { uid: string; email: string };
}

interface StudentRequest extends Request {
  student?: PublicStudentAccount;
}

function signStudentToken(studentCode: string): string {
  const payloadObj = {
    sub: studentCode,
    role: 'student',
    exp: Date.now() + 1000 * 60 * 60 * 12,
  };
  const payloadB64 = Buffer.from(JSON.stringify(payloadObj)).toString('base64url');
  const sig = crypto
    .createHmac('sha256', getPersistedSessionSecret())
    .update(payloadB64)
    .digest('base64url');
  return `${payloadB64}.${sig}`;
}

function verifyStudentToken(token: string): string | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [payloadB64, sig] = parts;
  const expectedSig = crypto
    .createHmac('sha256', getPersistedSessionSecret())
    .update(payloadB64)
    .digest('base64url');

  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }

  try {
    const parsed = JSON.parse(
      Buffer.from(payloadB64, 'base64url').toString('utf8')
    ) as { sub?: string; role?: string; exp?: number };
    if (
      parsed.role !== 'student' ||
      typeof parsed.sub !== 'string' ||
      typeof parsed.exp !== 'number' ||
      parsed.exp <= Date.now()
    ) {
      return null;
    }
    return parsed.sub;
  } catch {
    return null;
  }
}

async function requireTeacherAdmin(
  req: TeacherRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  const authHeader = req.headers.authorization || '';
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  if (!token) {
    res.status(401).json({ error: 'Vui lòng đăng nhập tài khoản Giáo viên.' });
    return;
  }
  try {
    const decoded = await adminAuth.verifyIdToken(token);
    await ensureCloudFresh(['teachers']);
    if (!decoded.email_verified || !isAuthorizedTeacherEmail(decoded.email, ADMIN_EMAIL)) {
      await ensureCloudFresh(['teachers'], true);
    }
    if (!decoded.email_verified || !isAuthorizedTeacherEmail(decoded.email, ADMIN_EMAIL)) {
      res.status(403).json({
        error: 'Tài khoản Google này chưa được cấp quyền Giáo viên. Vui lòng liên hệ Giáo viên quản trị chính để thêm Gmail của bạn.',
      });
      return;
    }
    req.teacher = { uid: decoded.uid, email: decoded.email || '' };
    next();
  } catch {
    res.status(401).json({ error: 'Phiên đăng nhập Giáo viên không hợp lệ hoặc đã hết hạn.' });
  }
}

async function requireStudentSession(
  req: StudentRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  const authHeader = req.headers.authorization || '';
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  if (!token) {
    res.status(401).json({ error: 'Vui lòng đăng nhập bằng Mã học sinh và Mật khẩu.' });
    return;
  }
  await ensureCloudFresh(['students', 'settings']);
  const studentCode = verifyStudentToken(token);
  if (!studentCode) {
    res.status(401).json({ error: 'Phiên thi của học sinh đã hết hạn. Vui lòng đăng nhập lại.' });
    return;
  }
  let student = getStudentAccountByCode(studentCode);
  if (!student) {
    await ensureCloudFresh(['students'], true);
    student = getStudentAccountByCode(studentCode);
  }
  if (!student) {
    res.status(401).json({ error: 'Tài khoản học sinh đã bị khoá hoặc không tồn tại.' });
    return;
  }
  req.student = student;
  next();
}

async function authenticateParticipant(
  req: Request
): Promise<{ ownerUid: string; role: 'student' | 'teacher' } | null> {
  const authHeader = req.headers.authorization || '';
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  if (!token) return null;

  await ensureCloudFresh(['students', 'teachers', 'settings']);
  const studentCode = verifyStudentToken(token);
  if (studentCode) {
    const student = getStudentAccountByCode(studentCode);
    if (student) {
      return { ownerUid: student.studentCode, role: 'student' };
    }
  }

  try {
    const decoded = await adminAuth.verifyIdToken(token);
    if (decoded.email_verified && isAuthorizedTeacherEmail(decoded.email, ADMIN_EMAIL)) {
      return { ownerUid: decoded.uid, role: 'teacher' };
    }
  } catch {
    // Not a valid Firebase admin token
  }

  return null;
}

const MAX_ESSAY_FILE_BYTES = 10 * 1024 * 1024; // 10 MB

function validateAndDetectEssayUpload(
  fileName: string,
  buffer: Buffer
): { kind: EssayAttachmentKind; mimeType: string; extension: string } | null {
  if (buffer.length === 0 || buffer.length > MAX_ESSAY_FILE_BYTES) {
    return null;
  }

  const ext = fileName.toLowerCase().split('.').pop() || '';
  const isPng =
    buffer.length >= 8 &&
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a;
  const isJpeg =
    buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  const isWebp =
    buffer.length >= 12 &&
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP';
  const isPdf = buffer.length >= 5 && buffer.subarray(0, 5).toString('ascii') === '%PDF-';
  const isZip =
    buffer.length >= 4 &&
    buffer[0] === 0x50 &&
    buffer[1] === 0x4b &&
    buffer[2] === 0x03 &&
    buffer[3] === 0x04;
  const isOleDoc =
    buffer.length >= 4 &&
    buffer[0] === 0xd0 &&
    buffer[1] === 0xcf &&
    buffer[2] === 0x11 &&
    buffer[3] === 0xe0;

  if (isPng) return { kind: 'image', mimeType: 'image/png', extension: 'png' };
  if (isJpeg) return { kind: 'image', mimeType: 'image/jpeg', extension: 'jpg' };
  if (isWebp) return { kind: 'image', mimeType: 'image/webp', extension: 'webp' };
  if (isPdf) return { kind: 'pdf', mimeType: 'application/pdf', extension: 'pdf' };
  if (isZip && ext === 'docx') {
    return {
      kind: 'word',
      mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      extension: 'docx',
    };
  }
  if (isOleDoc && ext === 'doc') {
    return { kind: 'word', mimeType: 'application/msword', extension: 'doc' };
  }

  return null;
}

function extractLegacyDocReadableText(buffer: Buffer): string {
  // Best-effort readable Unicode/ASCII run extraction for legacy binary .doc files
  const utf16Runs = buffer
    .toString('utf16le')
    .match(/[\p{L}\p{N}\s.,:;+\-*/=()^√°%'"?!]{12,}/gu);
  if (utf16Runs && utf16Runs.length > 0) {
    return utf16Runs.join('\n').replace(/\s+/g, ' ').trim().slice(0, 12000);
  }
  const asciiRuns = buffer.toString('latin1').match(/[A-Za-z0-9\s.,:;+\-*/=()^%'"?!]{16,}/g);
  return asciiRuns ? asciiRuns.join('\n').replace(/\s+/g, ' ').trim().slice(0, 12000) : '';
}

async function extractWordFileForStorage(
  extension: string,
  buffer: Buffer
): Promise<string> {
  if (extension === 'docx') {
    try {
      const res = await mammoth.extractRawText({ buffer });
      return (res.value || '').trim().slice(0, 20000);
    } catch {
      return '';
    }
  }
  return extractLegacyDocReadableText(buffer);
}

async function extractDocxEmbeddedImages(
  buffer: Buffer
): Promise<Array<{ mimeType: string; base64: string }>> {
  const images: Array<{ mimeType: string; base64: string }> = [];
  const allowedMimes = new Set(['image/png', 'image/jpeg', 'image/webp']);
  try {
    await mammoth.convertToHtml(
      { buffer },
      {
        convertImage: mammoth.images.imgElement(async (image) => {
          if (images.length < 4 && allowedMimes.has(image.contentType)) {
            const b64 = await image.readAsBase64String();
            if (b64 && b64.length <= 6 * 1024 * 1024) {
              images.push({ mimeType: image.contentType, base64: b64 });
            }
          }
          return { src: '' };
        }),
      }
    );
  } catch {
    // Non-fatal: embedded images optional
  }
  return images;
}

function getGeminiClient() {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY chưa được cấu hình trên máy chủ.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

const PRIMARY_GEMINI_MODEL = 'gemini-4-hydrogen';
const FALLBACK_GEMINI_MODEL = 'gemini-3.5-flash-lite';
const PRIMARY_COOLDOWN_MS = 45_000;
let primaryModelCooldownUntil = 0;
let fallbackModelRateLimitedUntil = 0;

function sleepMs(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function withTimeout<T>(promise: Promise<T>, timeoutMs: number, label: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeoutPromise = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      const err = new Error(`TIMEOUT:${label}`);
      (err as { code?: number }).code = 504;
      reject(err);
    }, timeoutMs);
  });
  return Promise.race([promise, timeoutPromise]).finally(() => {
    if (timer) clearTimeout(timer);
  });
}

function extractGeminiErrorInfo(err: unknown): {
  statusCode: number;
  statusText: string;
  message: string;
  retryAfterSeconds: number | null;
} {
  const anyErr = err as {
    status?: number;
    code?: number;
    message?: string;
    httpMeta?: { response?: { status?: number } };
    data$?: { httpMeta?: { response?: { status?: number } }; error?: { code?: number; message?: string; status?: string } };
  } | null;
  let statusCode = Number(
    anyErr?.status ||
      anyErr?.code ||
      anyErr?.httpMeta?.response?.status ||
      anyErr?.data$?.httpMeta?.response?.status ||
      anyErr?.data$?.error?.code ||
      0
  );
  let statusText = String(anyErr?.data$?.error?.status || '');
  let message =
    (typeof anyErr?.data$?.error?.message === 'string' && anyErr.data$.error.message) ||
    (err instanceof Error ? err.message : String(err || ''));

  // Parse JSON payload embedded in SDK error messages like '{"error":{"code":503,...}}'
  const jsonStart = message.indexOf('{');
  if (jsonStart !== -1) {
    try {
      const parsed = JSON.parse(message.slice(jsonStart)) as {
        error?: { code?: number; message?: string; status?: string };
      };
      if (parsed?.error) {
        if (!statusCode && typeof parsed.error.code === 'number') {
          statusCode = parsed.error.code;
        }
        if (typeof parsed.error.status === 'string') {
          statusText = parsed.error.status;
        }
        if (typeof parsed.error.message === 'string' && parsed.error.message.trim()) {
          message = parsed.error.message.trim();
        }
      }
    } catch {
      // Keep raw message if embedded JSON is partial
    }
  }

  let retryAfterSeconds: number | null = null;
  const retryMatch = message.match(/retry\s+(?:after|in)\s+(\d+)\s*s/i);
  if (retryMatch) {
    const secs = Number(retryMatch[1]);
    if (Number.isFinite(secs) && secs > 0) {
      retryAfterSeconds = Math.min(120, Math.max(5, secs));
    }
  }

  return { statusCode, statusText, message, retryAfterSeconds };
}

function isTransientGeminiError(err: unknown): {
  transient: boolean;
  isHighDemandOrQuota: boolean;
  isRateLimit429: boolean;
  retryAfterSeconds: number | null;
} {
  const { statusCode, statusText, message, retryAfterSeconds } = extractGeminiErrorInfo(err);
  const upper = `${statusText} ${message}`.toUpperCase();

  // Never retry invalid key or permission errors
  if (
    statusCode === 400 ||
    statusCode === 401 ||
    statusCode === 403 ||
    upper.includes('API_KEY_INVALID') ||
    upper.includes('PERMISSION_DENIED') ||
    upper.includes('INVALID_ARGUMENT')
  ) {
    return {
      transient: false,
      isHighDemandOrQuota: false,
      isRateLimit429: false,
      retryAfterSeconds: null,
    };
  }

  const isRateLimit429 =
    statusCode === 429 ||
    upper.includes('RESOURCE_EXHAUSTED') ||
    upper.includes('RATE LIMIT') ||
    upper.includes('TOO_MANY_REQUESTS');

  const isHighDemandOrQuota =
    isRateLimit429 ||
    statusCode === 503 ||
    upper.includes('UNAVAILABLE') ||
    upper.includes('HIGH DEMAND') ||
    upper.includes('OVERLOADED');

  const transient =
    isHighDemandOrQuota ||
    statusCode === 500 ||
    statusCode === 502 ||
    statusCode === 504 ||
    upper.includes('TIMEOUT:') ||
    upper.includes('DEADLINE_EXCEEDED') ||
    upper.includes('INTERNAL') ||
    upper.includes('ECONNRESET') ||
    upper.includes('ETIMEDOUT') ||
    upper.includes('FETCH FAILED') ||
    upper.includes('SOCKET HANG UP');

  return { transient, isHighDemandOrQuota, isRateLimit429, retryAfterSeconds };
}

async function runWithGeminiRetryAndFallback<T>(
  label: string,
  executor: (model: string, isFallback: boolean) => Promise<T>,
  options?: { allowFallbackRetries?: boolean; primaryTimeoutMs?: number }
): Promise<T> {
  const now = Date.now();
  const skipPrimary = now < primaryModelCooldownUntil;
  const skipFallback = now < fallbackModelRateLimitedUntil;
  const allowFallbackRetries = options?.allowFallbackRetries !== false;
  const primaryTimeoutMs = options?.primaryTimeoutMs ?? 18_000;

  const plan: Array<{ model: string; isFallback: boolean; timeoutMs: number }> = [];
  if (!skipPrimary) {
    plan.push({ model: PRIMARY_GEMINI_MODEL, isFallback: false, timeoutMs: primaryTimeoutMs });
  }
  if (!skipFallback || plan.length === 0) {
    plan.push({ model: FALLBACK_GEMINI_MODEL, isFallback: true, timeoutMs: 45_000 });
    if (allowFallbackRetries) {
      plan.push({ model: FALLBACK_GEMINI_MODEL, isFallback: true, timeoutMs: 60_000 });
      plan.push({ model: FALLBACK_GEMINI_MODEL, isFallback: true, timeoutMs: 75_000 });
    }
  }

  let lastError: unknown;
  for (let i = 0; i < plan.length; i++) {
    const step = plan[i];
    try {
      return await withTimeout(
        executor(step.model, step.isFallback),
        step.timeoutMs,
        `${label}:${step.model}`
      );
    } catch (err) {
      lastError = err;
      const { transient, isHighDemandOrQuota, isRateLimit429, retryAfterSeconds } =
        isTransientGeminiError(err);

      if (!step.isFallback && (isHighDemandOrQuota || extractGeminiErrorInfo(err).statusCode === 504)) {
        primaryModelCooldownUntil = Date.now() + PRIMARY_COOLDOWN_MS;
      }
      if (step.isFallback && isRateLimit429) {
        const coolMs = Math.min(60_000, (retryAfterSeconds ?? 20) * 1000);
        fallbackModelRateLimitedUntil = Date.now() + coolMs;
        // Never hammer the same 15-RPM fallback model on 429
        throw err;
      }

      if (!transient || i === plan.length - 1) {
        throw err;
      }
      const backoffMs = step.isFallback
        ? 450 * (i + 1) + Math.floor(Math.random() * 350)
        : 250 + Math.floor(Math.random() * 200);
      await sleepMs(backoffMs);
    }
  }
  throw lastError;
}

function formatGeminiHttpError(
  err: unknown,
  prefix: string
): { httpStatus: number; message: string; retryAfterSeconds?: number } {
  const { statusCode, statusText, message, retryAfterSeconds } = extractGeminiErrorInfo(err);
  const upper = `${statusText} ${message}`.toUpperCase();

  if (
    statusCode === 503 ||
    upper.includes('UNAVAILABLE') ||
    upper.includes('HIGH DEMAND') ||
    upper.includes('OVERLOADED')
  ) {
    return {
      httpStatus: 503,
      message: `${prefix}: Hệ thống AI đang quá tải tạm thời (503). Vui lòng chờ vài giây rồi bấm thử lại.`,
    };
  }
  if (
    statusCode === 429 ||
    upper.includes('RESOURCE_EXHAUSTED') ||
    upper.includes('RATE LIMIT') ||
    upper.includes('TOO_MANY_REQUESTS')
  ) {
    const waitSec = retryAfterSeconds ?? 25;
    return {
      httpStatus: 429,
      retryAfterSeconds: waitSec,
      message: `${prefix}: Hệ thống AI đang chạm giới hạn lượt xử lý tạm thời (429). Vui lòng chờ khoảng ${waitSec} giây rồi thử lại.`,
    };
  }
  if (
    statusCode === 401 ||
    statusCode === 403 ||
    upper.includes('API_KEY_INVALID') ||
    upper.includes('PERMISSION_DENIED')
  ) {
    return {
      httpStatus: 502,
      message: `${prefix}: Khoá API AI trên máy chủ chưa hợp lệ hoặc thiếu quyền truy cập. Vui lòng kiểm tra cấu hình trong Settings > Secrets.`,
    };
  }
  if (statusCode === 504 || upper.includes('TIMEOUT:') || upper.includes('DEADLINE_EXCEEDED')) {
    return {
      httpStatus: 504,
      message: `${prefix}: Quá thời gian chờ phản hồi từ hệ thống AI. Vui lòng thử lại.`,
    };
  }

  const cleanMsg = message.replace(/\s+/g, ' ').trim().slice(0, 260);
  return {
    httpStatus: 500,
    message: cleanMsg ? `${prefix}: ${cleanMsg}` : prefix,
  };
}

const EXAM_PARSE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    title: { type: Type.STRING, description: 'Tiêu đề kỳ kiểm tra (vd: KIỂM TRA CUỐI HỌC KÌ I)' },
    school: { type: Type.STRING, description: 'Tên trường học nếu có' },
    examCode: { type: Type.STRING, description: 'Mã đề hoặc số đề (vd: ĐỀ SỐ 1)' },
    schoolYear: { type: Type.STRING, description: 'Năm học (vd: NĂM HỌC 2026 - 2027)' },
    subject: { type: Type.STRING, description: 'Môn học (vd: TOÁN HỌC)' },
    grade: { type: Type.STRING, description: 'Khối lớp (vd: LỚP 9)' },
    durationMinutes: { type: Type.INTEGER, description: 'Thời gian làm bài tính bằng phút (mặc định 90)' },
    sections: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          id: { type: Type.STRING },
          title: { type: Type.STRING },
          subtitle: { type: Type.STRING },
          type: { type: Type.STRING, description: 'Một trong: mcq, true_false, short_answer, essay' },
          totalPoints: { type: Type.NUMBER },
          questions: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                id: { type: Type.STRING },
                number: { type: Type.INTEGER },
                type: { type: Type.STRING, description: 'Một trong: mcq, true_false, short_answer, essay' },
                points: { type: Type.NUMBER },
                prompt: { type: Type.STRING, description: 'Nội dung câu hỏi, giữ nguyên công thức LaTeX dạng $...$' },
                options: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      label: { type: Type.STRING, description: 'A, B, C hoặc D' },
                      text: { type: Type.STRING },
                    },
                    required: ['label', 'text'],
                  },
                },
                correctOption: { type: Type.STRING, description: 'A, B, C hoặc D nếu là mcq' },
                subItems: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      key: { type: Type.STRING, description: 'a, b, c hoặc d' },
                      text: { type: Type.STRING },
                      correctAnswer: { type: Type.BOOLEAN },
                    },
                    required: ['key', 'text', 'correctAnswer'],
                  },
                },
                correctAnswer: { type: Type.STRING, description: 'Đáp án đúng nếu là short_answer' },
                solutionGuide: { type: Type.STRING, description: 'Hướng dẫn giải chi tiết và biểu điểm nếu có' },
              },
              required: ['id', 'number', 'type', 'points', 'prompt'],
            },
          },
        },
        required: ['id', 'title', 'subtitle', 'type', 'totalPoints', 'questions'],
      },
    },
  },
  required: ['title', 'subject', 'durationMinutes', 'sections'],
};

const PARSE_SYSTEM_INSTRUCTION = `Bạn là chuyên gia số hóa đề thi chuẩn Chương trình GDPT 2018 của Việt Nam (đặc biệt môn Toán, Lý, Hóa, Sinh, Tin học có công thức LaTeX).
Nhiệm vụ của bạn là đọc toàn bộ nội dung tệp đề thi được cung cấp (PDF, LaTeX, TXT, hoặc hình ảnh đề thi) và trích xuất thành JSON có cấu trúc chính xác:
{
  "title": "KIỂM TRA CUỐI HỌC KÌ I",
  "school": "",
  "examCode": "ĐỀ SỐ 1",
  "schoolYear": "NĂM HỌC 2026 - 2027",
  "subject": "TOÁN HỌC",
  "grade": "LỚP 6 | LỚP 7 | LỚP 8 | LỚP 9",
  "durationMinutes": 90,
  "sections": [
    {
      "id": "phan-1",
      "title": "PHẦN I. Trắc nghiệm nhiều phương án lựa chọn",
      "subtitle": "...",
      "type": "mcq | true_false | short_answer | essay",
      "totalPoints": 3.0,
      "questions": [
        {
          "id": "q1",
          "number": 1,
          "type": "mcq | true_false | short_answer | essay",
          "points": 0.25,
          "prompt": "...",
          "options": [{ "label": "A", "text": "..." }],
          "correctOption": "A",
          "subItems": [{ "key": "a", "text": "...", "correctAnswer": true }],
          "correctAnswer": "...",
          "solutionGuide": "..."
        }
      ]
    }
  ]
}

Quy tắc bắt buộc:
1. Bỏ qua các hộp hướng dẫn chuyển công thức đầu trang (ví dụ "HƯỚNG DẪN CHUYỂN CÔNG THỨC (xoá đoạn này trước khi in)...").
2. Giữ nguyên toàn bộ công thức toán học ở dạng LaTeX chuẩn đặt trong cặp dấu $...$ (ví dụ $\\frac{x+2}{x-2}$, $\\sqrt[3]{-125}$, $\\begin{cases} x+y=4 \\\\ 2x-y=5 \\end{cases}$). Không làm mất ký tự \\ trong LaTeX.
3. Phân loại chính xác từng phần và từng câu hỏi:
   - "mcq": Trắc nghiệm nhiều phương án lựa chọn (A, B, C, D). Nếu cuối đề có bảng ĐÁP ÁN hoặc đáp án đánh dấu, điền đúng vào "correctOption" ('A'|'B'|'C'|'D').
   - "true_false": Trắc nghiệm Đúng - Sai (mỗi câu có 4 ý a, b, c, d). Điền "subItems" và đọc bảng đáp án Đ/S ở cuối đề để gán true (Đ/Đúng) hoặc false (S/Sai) cho "correctAnswer" (boolean).
   - "short_answer": Trắc nghiệm trả lời ngắn. Đọc đáp án số (hoặc dòng "A. 8" màu đỏ ngay dưới câu hỏi hoặc bảng đáp án cuối đề) và điền vào "correctAnswer".
   - "essay": Tự luận. Trích xuất toàn bộ đề bài (kể cả các ý a), b) nếu có) vào "prompt", và lấy hướng dẫn giải chi tiết + thang điểm ở phần cuối đề đưa vào "solutionGuide".
4. Đảm bảo id của section là "phan-1", "phan-2",... và id của câu hỏi là "q1", "q2",... theo số thứ tự câu.
5. Nếu không tìm thấy thông tin trường học hoặc năm học, điền chuỗi rỗng "" chứ không bịa đặt.`;

function stripJsonCodeFences(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.startsWith('```')) {
    return trimmed
      .replace(/^```(?:json)?\s*/i, '')
      .replace(/\s*```$/, '')
      .trim();
  }
  return trimmed;
}

function normalizeParsedExamPayload(raw: unknown): Record<string, unknown> {
  const obj = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const rawSections = Array.isArray(obj.sections) ? obj.sections : [];
  let runningQNum = 1;

  const normalizeSectionType = (val: unknown): SectionType => {
    const s = String(val || '').toLowerCase();
    if (s === 'true_false' || s.includes('true') || s.includes('đúng')) return 'true_false';
    if (s === 'short_answer' || s.includes('short') || s.includes('ngắn')) return 'short_answer';
    if (s === 'essay' || s.includes('tự luận')) return 'essay';
    return 'mcq';
  };

  const sections: ExamSection[] = rawSections.map((secAny, sIdx) => {
    const sec = (secAny && typeof secAny === 'object' ? secAny : {}) as Record<string, unknown>;
    const secType = normalizeSectionType(sec.type);
    const rawQs = Array.isArray(sec.questions) ? sec.questions : [];
    const questions: ExamQuestion[] = rawQs.map((qAny) => {
      const q = (qAny && typeof qAny === 'object' ? qAny : {}) as Record<string, unknown>;
      const qNum = Number(q.number) || runningQNum;
      runningQNum = Math.max(runningQNum + 1, qNum + 1);
      const qType = q.type ? normalizeSectionType(q.type) : secType;
      const defaultPts = qType === 'mcq' ? 0.25 : qType === 'true_false' ? 1.0 : 0.5;
      const pts = Number(q.points);
      const options = Array.isArray(q.options)
        ? q.options
            .filter((o): o is Record<string, unknown> => Boolean(o && typeof o === 'object'))
            .map((o, oIdx) => ({
              label: (String(o.label || ['A', 'B', 'C', 'D'][oIdx] || 'A')
                .trim()
                .toUpperCase()
                .slice(0, 1) || 'A') as 'A' | 'B' | 'C' | 'D',
              text: String(o.text ?? ''),
            }))
        : undefined;
      const subItems = Array.isArray(q.subItems)
        ? q.subItems
            .filter((s): s is Record<string, unknown> => Boolean(s && typeof s === 'object'))
            .map((s, subIdx) => ({
              key: (String(s.key || ['a', 'b', 'c', 'd'][subIdx] || 'a')
                .trim()
                .toLowerCase()
                .slice(0, 1) || 'a') as 'a' | 'b' | 'c' | 'd',
              text: String(s.text ?? ''),
              correctAnswer:
                typeof s.correctAnswer === 'boolean'
                  ? s.correctAnswer
                  : /^(true|đ|đúng|1)$/i.test(String(s.correctAnswer ?? '').trim()),
            }))
        : undefined;

      return {
        id: typeof q.id === 'string' && q.id.trim() ? q.id.trim() : `q${qNum}`,
        number: qNum,
        type: qType,
        points: Number.isFinite(pts) && pts > 0 ? pts : defaultPts,
        prompt: String(q.prompt ?? ''),
        ...(options && options.length > 0 ? { options } : {}),
        ...(typeof q.correctOption === 'string' && q.correctOption.trim()
          ? {
              correctOption: q.correctOption.trim().toUpperCase().slice(0, 1) as
                | 'A'
                | 'B'
                | 'C'
                | 'D',
            }
          : {}),
        ...(subItems && subItems.length > 0 ? { subItems } : {}),
        ...(q.correctAnswer !== undefined && q.correctAnswer !== null && String(q.correctAnswer).trim()
          ? { correctAnswer: String(q.correctAnswer).trim() }
          : {}),
        ...(typeof q.solutionGuide === 'string' && q.solutionGuide.trim()
          ? { solutionGuide: q.solutionGuide }
          : {}),
      };
    });

    const computedTotal = Number(
      questions.reduce((acc, item) => acc + (Number(item.points) || 0), 0).toFixed(2)
    );
    const totalPts = Number(sec.totalPoints);
    return {
      id: typeof sec.id === 'string' && sec.id.trim() ? sec.id.trim() : `phan-${sIdx + 1}`,
      title: String(sec.title || `PHẦN ${sIdx + 1}`),
      subtitle: String(sec.subtitle || ''),
      type: secType,
      totalPoints: Number.isFinite(totalPts) && totalPts > 0 ? totalPts : computedTotal,
      questions,
    };
  });

  return {
    title: String(obj.title || 'Đề kiểm tra mới').trim(),
    school: String(obj.school || '').trim(),
    examCode: String(obj.examCode || 'ĐỀ SỐ 1').trim(),
    schoolYear: String(obj.schoolYear || '').trim(),
    subject: String(obj.subject || 'TOÁN HỌC').trim(),
    grade: normalizeGradeValue(String(obj.grade || 'LỚP 9'), 'LỚP 9'),
    durationMinutes: Number(obj.durationMinutes) || 90,
    sections,
  };
}

app.get('/api/health', (_req, res) => {
  const cloud = getCloudSyncStatus();
  res.json({ ok: true, cloudSync: cloud.status, projectId: cloud.projectId });
});

app.get('/api/teacher/me', requireTeacherAdmin, (req: TeacherRequest, res) => {
  const email = normalizeTeacherEmail(req.teacher?.email || '');
  res.json({
    teacher: {
      uid: req.teacher!.uid,
      email,
      isPrimaryAdmin: email === normalizeTeacherEmail(ADMIN_EMAIL),
    },
  });
});

app.get('/api/admin/teachers', requireTeacherAdmin, async (_req, res) => {
  await ensureCloudFresh(['teachers']);
  res.json({ teachers: listTeacherGoogleAccounts(ADMIN_EMAIL) });
});

app.post('/api/admin/teachers', requireTeacherAdmin, async (req: TeacherRequest, res) => {
  try {
    const { email, displayName } = req.body as { email?: string; displayName?: string };
    if (typeof email !== 'string' || !email.trim()) {
      res.status(400).json({ error: 'Vui lòng nhập địa chỉ Gmail của giáo viên.' });
      return;
    }
    if (normalizeTeacherEmail(email) === normalizeTeacherEmail(ADMIN_EMAIL)) {
      res.status(400).json({ error: 'Gmail này đã là Giáo viên quản trị chính.' });
      return;
    }
    const teacher = upsertTeacherGoogleAccount({
      email,
      displayName,
      addedByUid: req.teacher!.uid,
    });
    await flushCloudMutations();
    res.json({ teacher });
  } catch (err) {
    res.status(400).json({
      error: err instanceof Error ? err.message : 'Không thể thêm Gmail giáo viên.',
    });
  }
});

app.patch('/api/admin/teachers/:email', requireTeacherAdmin, async (req, res) => {
  const emailParam = Array.isArray(req.params.email) ? req.params.email[0] : req.params.email;
  const decodedEmail = decodeURIComponent(emailParam || '');
  if (normalizeTeacherEmail(decodedEmail) === normalizeTeacherEmail(ADMIN_EMAIL)) {
    res.status(400).json({ error: 'Không thể khoá tài khoản Giáo viên quản trị chính.' });
    return;
  }
  const { active } = req.body as { active?: boolean };
  const updated = updateTeacherGoogleAccountStatus(decodedEmail, Boolean(active));
  if (!updated) {
    res.status(404).json({ error: 'Không tìm thấy tài khoản giáo viên.' });
    return;
  }
  await flushCloudMutations();
  res.json({ teacher: updated });
});

app.delete('/api/admin/teachers/:email', requireTeacherAdmin, async (req, res) => {
  const emailParam = Array.isArray(req.params.email) ? req.params.email[0] : req.params.email;
  const decodedEmail = decodeURIComponent(emailParam || '');
  if (normalizeTeacherEmail(decodedEmail) === normalizeTeacherEmail(ADMIN_EMAIL)) {
    res.status(400).json({ error: 'Không thể xoá tài khoản Giáo viên quản trị chính.' });
    return;
  }
  const deleted = deleteTeacherGoogleAccount(decodedEmail);
  await flushCloudMutations();
  res.json({ deleted });
});

// --- Teacher-Only Exam Parsing & Management ---
app.post('/api/parse-exam', requireTeacherAdmin, async (req: TeacherRequest, res) => {
  try {
    const { fileName, mimeType, base64Data, rawText, useSamplePdf } = req.body as {
      fileName?: string;
      mimeType?: string;
      base64Data?: string;
      rawText?: string;
      useSamplePdf?: boolean;
    };

    let effectiveMime = mimeType;
    let effectiveBase64 = base64Data
      ? base64Data.includes(',')
        ? base64Data.split(',').pop() || ''
        : base64Data
      : '';
    let effectiveFileName = fileName || 'de-thi.pdf';

    if (useSamplePdf && !effectiveBase64 && !rawText) {
      const samplePath = path.resolve(__dirname, 'public/assets/aistudio/mauToan9_2fbc65c9.pdf');
      if (!fs.existsSync(samplePath)) {
        res.status(404).json({ error: 'Không tìm thấy tệp PDF mẫu trong hệ thống.' });
        return;
      }
      effectiveBase64 = fs.readFileSync(samplePath).toString('base64');
      effectiveMime = 'application/pdf';
      effectiveFileName = 'mauToan9_2fbc65c9.pdf';
    }

    if (!effectiveBase64 && !rawText) {
      res.status(400).json({ error: 'Vui lòng cung cấp tệp đề thi hoặc nội dung văn bản để phân tích.' });
      return;
    }

    const ai = getGeminiClient();
    const parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> = [];

    if (effectiveBase64 && effectiveMime) {
      parts.push({
        inlineData: {
          mimeType: effectiveMime,
          data: effectiveBase64,
        },
      });
    }

    const promptText = rawText
      ? `Hãy phân tích nội dung đề thi sau đây (tệp: ${effectiveFileName}) thành JSON:\n\n${rawText}`
      : `Hãy đọc toàn bộ các trang của tệp đề thi "${effectiveFileName}" và trích xuất đầy đủ các phần, câu hỏi, đáp án và hướng dẫn chấm thành JSON.`;

    parts.push({ text: promptText });

    const response = await runWithGeminiRetryAndFallback('parse-exam', (model, isFallback) =>
      ai.models.generateContent({
        model,
        contents: { parts },
        config: {
          systemInstruction: PARSE_SYSTEM_INSTRUCTION,
          responseMimeType: 'application/json',
          ...(isFallback
            ? {}
            : {
                responseSchema: EXAM_PARSE_SCHEMA,
                thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
              }),
        },
      })
    );

    const jsonText = stripJsonCodeFences(response.text ?? '');
    if (!jsonText) {
      res.status(502).json({ error: 'Không nhận được dữ liệu phân tích từ hệ thống.' });
      return;
    }

    const parsed = JSON.parse(jsonText);
    res.json({ exam: normalizeParsedExamPayload(parsed) });
  } catch (err) {
    console.error('Error in /api/parse-exam:', err);
    const formatted = formatGeminiHttpError(err, 'Không thể phân tích tệp đề thi');
    res.status(formatted.httpStatus).json({ error: formatted.message });
  }
});

app.get('/api/admin/exams', requireTeacherAdmin, async (_req, res) => {
  await ensureCloudFresh(['exams', 'settings']);
  res.json({ exams: listStoreExams(false) });
});

app.post('/api/admin/exams', requireTeacherAdmin, async (req: TeacherRequest, res) => {
  try {
    const body = req.body as Partial<ExamData>;
    if (!body || typeof body.title !== 'string' || !Array.isArray(body.sections)) {
      res.status(400).json({ error: 'Dữ liệu đề thi không hợp lệ.' });
      return;
    }
    const id =
      typeof body.id === 'string' && body.id.trim()
        ? body.id.trim()
        : `exam-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
    const saved = saveExamToStore({
      id,
      authorId: req.teacher!.uid,
      title: body.title,
      school: body.school || '',
      examCode: body.examCode || 'ĐỀ TẢI LÊN',
      schoolYear: body.schoolYear || '',
      subject: body.subject || 'TOÁN HỌC',
      grade: normalizeGradeValue(body.grade || 'LỚP 9', 'LỚP 9'),
      className: typeof body.className === 'string' ? cleanClassFilterName(body.className) : '',
      durationMinutes: Number(body.durationMinutes) || 90,
      isPublished: body.isPublished !== false,
      allowAiGeometryDraw:
        typeof body.allowAiGeometryDraw === 'boolean' ? body.allowAiGeometryDraw : undefined,
      sourceFileName: body.sourceFileName || '',
      sections: body.sections,
    });
    await flushCloudMutations();
    res.json({ exam: saved });
  } catch (err) {
    res.status(400).json({
      error: err instanceof Error ? err.message : 'Không thể lưu đề thi.',
    });
  }
});

app.patch('/api/admin/exams/:id/classification', requireTeacherAdmin, async (req, res) => {
  const idParam = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  if (!idParam) {
    res.status(400).json({ error: 'Thiếu mã đề thi.' });
    return;
  }
  const body = req.body as {
    title?: string;
    examCode?: string;
    subject?: string;
    grade?: string;
    className?: string;
    durationMinutes?: number;
    allowAiGeometryDraw?: boolean;
  };
  const updated = updateStoreExamClassification(idParam, {
    title: typeof body?.title === 'string' ? body.title : undefined,
    examCode: typeof body?.examCode === 'string' ? body.examCode : undefined,
    subject: typeof body?.subject === 'string' ? body.subject : undefined,
    grade: typeof body?.grade === 'string' ? body.grade : undefined,
    className: typeof body?.className === 'string' ? body.className : undefined,
    durationMinutes:
      typeof body?.durationMinutes === 'number' ? body.durationMinutes : undefined,
    allowAiGeometryDraw:
      typeof body?.allowAiGeometryDraw === 'boolean' ? body.allowAiGeometryDraw : undefined,
  });
  if (!updated) {
    res.status(404).json({
      error: 'Không tìm thấy đề thi trong kho lưu trữ hoặc không thể chỉnh sửa đề mẫu hệ thống.',
    });
    return;
  }
  await flushCloudMutations();
  res.json({ exam: updated });
});

app.patch('/api/admin/exams/:id/ai-geometry', requireTeacherAdmin, async (req, res) => {
  const idParam = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  if (!idParam) {
    res.status(400).json({ error: 'Thiếu mã đề thi.' });
    return;
  }
  const body = req.body as { allowAiGeometryDraw?: boolean };
  if (typeof body?.allowAiGeometryDraw !== 'boolean') {
    res.status(400).json({ error: 'Thiếu trạng thái cho phép AI vẽ hình.' });
    return;
  }
  const updated = updateStoreExamAiGeometryPermission(idParam, body.allowAiGeometryDraw);
  if (!updated) {
    res.status(404).json({ error: 'Không tìm thấy đề thi trong kho lưu trữ.' });
    return;
  }
  await flushCloudMutations();
  res.json({ exam: updated });
});

app.delete('/api/admin/exams/:id', requireTeacherAdmin, async (req, res) => {
  const idParam = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  const deleted = deleteStoreExam(idParam || '');
  await flushCloudMutations();
  res.json({ deleted });
});

// --- Teacher-Only Class Exam Rooms & Time-Bounded Assignments ---
app.get('/api/admin/rooms', requireTeacherAdmin, async (_req, res) => {
  await ensureCloudFresh(['rooms', 'assignments']);
  res.json({
    rooms: listExamRooms(),
    assignments: listClassExamAssignments(),
    todayVN: getVietnamTodayDateStr(),
  });
});

app.post('/api/admin/rooms', requireTeacherAdmin, async (req: TeacherRequest, res) => {
  try {
    const { className, roomName, description } = req.body as {
      className?: string;
      roomName?: string;
      description?: string;
    };
    const room = createOrUpdateExamRoom({
      className: typeof className === 'string' ? className : '',
      roomName: typeof roomName === 'string' ? roomName : undefined,
      description: typeof description === 'string' ? description : undefined,
      createdByUid: req.teacher!.uid,
    });
    await flushCloudMutations();
    res.json({ room });
  } catch (err) {
    res.status(400).json({
      error: err instanceof Error ? err.message : 'Không thể tạo phòng thi theo lớp.',
    });
  }
});

app.delete('/api/admin/rooms/:id', requireTeacherAdmin, async (req, res) => {
  const idParam = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  const deleted = deleteExamRoom(idParam || '');
  await flushCloudMutations();
  res.json({ deleted });
});

app.post('/api/admin/assignments', requireTeacherAdmin, async (req: TeacherRequest, res) => {
  try {
    const { examId, classNames, startDate, endDate, note } = req.body as {
      examId?: string;
      classNames?: string[];
      startDate?: string;
      endDate?: string;
      note?: string;
    };

    if (typeof examId !== 'string' || !examId.trim()) {
      res.status(400).json({ error: 'Vui lòng chọn đề thi cần giao cho lớp.' });
      return;
    }

    await ensureCloudFresh(['exams', 'rooms', 'assignments']);
    const result = assignExamToClassRooms({
      examId: examId.trim(),
      classNames: Array.isArray(classNames) ? classNames : [],
      startDate: typeof startDate === 'string' ? startDate : '',
      endDate: typeof endDate === 'string' ? endDate : '',
      note: typeof note === 'string' ? note : undefined,
      assignedByUid: req.teacher!.uid,
      assignedByEmail: req.teacher!.email,
    });
    await flushCloudMutations();

    res.json({
      rooms: result.rooms,
      assignments: result.assignments,
      allRooms: listExamRooms(),
      allAssignments: listClassExamAssignments(),
      todayVN: getVietnamTodayDateStr(),
    });
  } catch (err) {
    res.status(400).json({
      error: err instanceof Error ? err.message : 'Không thể giao đề thi cho phòng lớp.',
    });
  }
});

app.post('/api/admin/assignments/:id/revoke', requireTeacherAdmin, async (req, res) => {
  const idParam = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  if (!idParam) {
    res.status(400).json({ error: 'Thiếu mã lượt giao đề.' });
    return;
  }
  const updated = revokeClassExamAssignment(idParam);
  if (!updated) {
    res.status(404).json({ error: 'Không tìm thấy đề đã giao trong phòng thi.' });
    return;
  }
  await flushCloudMutations();
  res.json({ assignment: updated });
});

app.delete('/api/admin/assignments/:id', requireTeacherAdmin, async (req, res) => {
  const idParam = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  if (!idParam) {
    res.status(400).json({ error: 'Thiếu mã lượt giao đề.' });
    return;
  }
  const deleted = deleteClassExamAssignment(idParam);
  await flushCloudMutations();
  res.json({ deleted });
});

// --- Teacher-Only Matrix & Question Bank Management ---
const MATRIX_PARSE_JSON_SCHEMA = {
  type: 'object',
  properties: {
    name: { type: 'string' },
    subject: { type: 'string' },
    grade: { type: 'string' },
    semester: { type: 'string' },
    units: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          order: { type: 'integer' },
          topicName: { type: 'string' },
          unitName: { type: 'string' },
          scorePercent: { type: 'number' },
          requirements: {
            type: 'object',
            properties: {
              NB: { type: 'string' },
              TH: { type: 'string' },
              VD: { type: 'string' },
            },
          },
          slots: {
            type: 'object',
            properties: {
              mcq: {
                type: 'object',
                properties: {
                  NB: { type: 'integer' },
                  TH: { type: 'integer' },
                  VD: { type: 'integer' },
                },
                required: ['NB', 'TH', 'VD'],
              },
              true_false: {
                type: 'object',
                properties: {
                  NB: { type: 'integer' },
                  TH: { type: 'integer' },
                  VD: { type: 'integer' },
                },
                required: ['NB', 'TH', 'VD'],
              },
              short_answer: {
                type: 'object',
                properties: {
                  NB: { type: 'integer' },
                  TH: { type: 'integer' },
                  VD: { type: 'integer' },
                },
                required: ['NB', 'TH', 'VD'],
              },
              essay: {
                type: 'object',
                properties: {
                  NB: { type: 'integer' },
                  TH: { type: 'integer' },
                  VD: { type: 'integer' },
                },
                required: ['NB', 'TH', 'VD'],
              },
            },
            required: ['mcq', 'true_false', 'short_answer', 'essay'],
          },
        },
        required: ['id', 'order', 'topicName', 'unitName', 'scorePercent', 'requirements', 'slots'],
      },
    },
  },
  required: ['name', 'subject', 'grade', 'semester', 'units'],
};

const EXAM_CLASSIFY_JSON_SCHEMA = {
  type: 'object',
  properties: {
    classifications: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          questionId: { type: 'string' },
          unitId: { type: 'string' },
          cognitiveLevel: { type: 'string', description: 'NB, TH, or VD' },
          subItemLevels: {
            type: 'object',
            properties: {
              a: { type: 'string' },
              b: { type: 'string' },
              c: { type: 'string' },
              d: { type: 'string' },
            },
          },
          learningOutcome: { type: 'string' },
          specCode: { type: 'string' },
        },
        required: ['questionId', 'unitId', 'cognitiveLevel', 'learningOutcome'],
      },
    },
  },
  required: ['classifications'],
};

const GENERATED_QUESTION_JSON_SCHEMA = {
  type: 'object',
  properties: {
    points: { type: 'number' },
    prompt: { type: 'string' },
    options: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          label: { type: 'string' },
          text: { type: 'string' },
        },
        required: ['label', 'text'],
      },
    },
    correctOption: { type: 'string' },
    subItems: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          key: { type: 'string' },
          text: { type: 'string' },
          correctAnswer: { type: 'boolean' },
        },
        required: ['key', 'text', 'correctAnswer'],
      },
    },
    subItemLevels: {
      type: 'object',
      properties: {
        a: { type: 'string' },
        b: { type: 'string' },
        c: { type: 'string' },
        d: { type: 'string' },
      },
    },
    correctAnswer: { type: 'string' },
    solutionGuide: { type: 'string' },
    specCode: { type: 'string' },
  },
  required: ['points', 'prompt', 'solutionGuide'],
};

app.get('/api/admin/question-bank', requireTeacherAdmin, async (req, res) => {
  await ensureCloudFresh(['matrices', 'bank', 'rooms', 'students', 'exams']);
  const matrixIdQuery =
    typeof req.query.matrixId === 'string' ? req.query.matrixId.trim() : undefined;
  const gradeQuery =
    typeof req.query.grade === 'string' ? req.query.grade.trim() : undefined;
  const classQuery =
    typeof req.query.className === 'string' ? req.query.className.trim() : undefined;
  const matrices = listExamMatrices({
    grade: gradeQuery || undefined,
    className: classQuery || undefined,
  });
  const questions = listQuestionBankItems({
    matrixId: matrixIdQuery || undefined,
    grade: gradeQuery || undefined,
    className: classQuery || undefined,
  });
  const availableClasses = listDistinctAvailableClasses();
  res.json({ matrices, questions, availableClasses });
});

app.post('/api/admin/matrices', requireTeacherAdmin, async (req: TeacherRequest, res) => {
  try {
    const body = req.body as Partial<ExamMatrix>;
    if (!body || typeof body.name !== 'string' || !Array.isArray(body.units)) {
      res.status(400).json({ error: 'Dữ liệu ma trận không hợp lệ.' });
      return;
    }
    const matrix = saveExamMatrix({
      id: body.id,
      name: body.name,
      subject: body.subject || 'TOÁN HỌC',
      grade: normalizeGradeValue(body.grade || 'LỚP 9', 'LỚP 9'),
      className: typeof body.className === 'string' ? cleanClassFilterName(body.className) : '',
      semester: body.semester || 'Học kì I',
      sourceFileName: body.sourceFileName,
      units: body.units,
      createdByUid: req.teacher!.uid,
    });
    await flushCloudMutations();
    res.json({ matrix });
  } catch (err) {
    res.status(400).json({
      error: err instanceof Error ? err.message : 'Không thể lưu ma trận đề kiểm tra.',
    });
  }
});

app.put('/api/admin/matrices/:id', requireTeacherAdmin, async (req: TeacherRequest, res) => {
  try {
    await ensureCloudFresh(['matrices']);
    const idParam = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
    const existing = idParam ? getExamMatrixById(idParam) : null;
    if (!existing) {
      res.status(404).json({ error: 'Không tìm thấy ma trận cần cập nhật.' });
      return;
    }
    const body = req.body as Partial<ExamMatrix>;
    const matrix = saveExamMatrix({
      id: existing.id,
      name: typeof body.name === 'string' && body.name.trim() ? body.name : existing.name,
      subject:
        typeof body.subject === 'string' && body.subject.trim()
          ? body.subject
          : existing.subject,
      grade:
        typeof body.grade === 'string' && body.grade.trim()
          ? normalizeGradeValue(body.grade, existing.grade)
          : existing.grade,
      className:
        body.className !== undefined
          ? cleanClassFilterName(String(body.className || ''))
          : existing.className || '',
      semester:
        typeof body.semester === 'string' && body.semester.trim()
          ? body.semester
          : existing.semester,
      sourceFileName:
        typeof body.sourceFileName === 'string'
          ? body.sourceFileName
          : existing.sourceFileName,
      units: Array.isArray(body.units) ? body.units : existing.units,
      createdByUid: req.teacher!.uid,
    });
    await flushCloudMutations();
    res.json({ matrix });
  } catch (err) {
    res.status(400).json({
      error: err instanceof Error ? err.message : 'Không thể cập nhật ma trận đề kiểm tra.',
    });
  }
});

app.delete('/api/admin/matrices/:id', requireTeacherAdmin, async (req, res) => {
  const idParam = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  if (!idParam) {
    res.status(400).json({ error: 'Thiếu mã ma trận cần xoá.' });
    return;
  }
  const result = deleteExamMatrix(idParam);
  if (!result.deleted) {
    if (result.reason === 'default_matrix') {
      res.status(400).json({
        error: 'Không thể xoá ma trận chuẩn khối 6-9 mặc định của hệ thống (bạn có thể chỉnh sửa trực tiếp ma trận này).',
      });
      return;
    }
    res.status(404).json({ error: 'Không tìm thấy ma trận để xoá.' });
    return;
  }
  await flushCloudMutations();
  res.json({ deleted: true });
});

app.post('/api/admin/matrices/parse-pdf', requireTeacherAdmin, async (req: TeacherRequest, res) => {
  try {
    const { fileName, mimeType, base64Data, rawText, grade, className } = req.body as {
      fileName?: string;
      mimeType?: string;
      base64Data?: string;
      rawText?: string;
      grade?: string;
      className?: string;
    };

    if (!base64Data && !rawText) {
      res.status(400).json({ error: 'Vui lòng tải tệp Ma trận & Bảng đặc tả (PDF/Ảnh/Text).' });
      return;
    }

    const inputParts: Array<
      | { type: 'text'; text: string }
      | { type: 'image'; mime_type: string; data: string }
      | { type: 'document'; mime_type: string; data: string }
    > = [];

    if (base64Data && mimeType) {
      const cleanB64 = base64Data.includes(',') ? base64Data.split(',').pop() || '' : base64Data;
      if (mimeType.startsWith('image/')) {
        inputParts.push({ type: 'image', mime_type: mimeType, data: cleanB64 });
      } else {
        inputParts.push({ type: 'document', mime_type: mimeType, data: cleanB64 });
      }
    }

    inputParts.push({
      type: 'text',
      text: rawText
        ? `Phân tích nội dung Ma trận & Bảng đặc tả sau (${fileName || 'ma-tran.txt'}):\n\n${rawText.slice(0, 40000)}`
        : `Hãy đọc toàn bộ tệp Ma trận & Bảng đặc tả "${fileName || 'ma-tran.pdf'}" và trích xuất đầy đủ các chủ đề, đơn vị kiến thức, số câu theo 4 dạng (mcq, true_false, short_answer, essay) ở 3 mức độ NB/TH/VD cùng Yêu cầu cần đạt tương ứng.`,
    });

    const ai = getGeminiClient();
    const interaction = await runWithGeminiRetryAndFallback('parse-matrix', (model, isFallback) =>
      ai.interactions.create({
        model,
        input: inputParts,
        system_instruction: `Bạn là chuyên gia khảo thí Chương trình GDPT 2018 của Việt Nam.
Nhiệm vụ: Đọc tệp Ma trận & Bảng đặc tả đề kiểm tra và trích xuất thành JSON chuẩn.
Quy tắc:
- "grade": chuẩn hoá về một trong các khối THCS nếu phù hợp: "LỚP 6", "LỚP 7", "LỚP 8", "LỚP 9".
- "units": mỗi đơn vị kiến thức một phần tử, có id slug không dấu (vd "u1-chu-de-1"), order tăng dần, topicName, unitName, scorePercent (tổng tỉ lệ % xấp xỉ 100).
- "requirements": trích xuất đầy đủ Yêu cầu cần đạt từ Bảng đặc tả theo 3 mức NB (Nhận biết), TH (Thông hiểu), VD (Vận dụng). Nếu tài liệu ghi gộp Vận dụng & Vận dụng cao, đưa vào VD.
- "slots": ghi đúng số lượng câu/ý ở từng ô (mcq, true_false, short_answer, essay) cho NB, TH, VD. Với Đúng-Sai (true_false), nếu ma trận đếm theo số lệnh hỏi a, b, c, d (vd 2 NB + 2 TH), giữ đúng số lệnh đó.`,
        ...(isFallback ? {} : { generation_config: { thinking_level: 'medium' } }),
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: MATRIX_PARSE_JSON_SCHEMA,
        },
        store: false,
      })
    );

    const rawOut = (interaction.output_text ?? '').trim();
    if (!rawOut) {
      res.status(502).json({ error: 'AI chưa trích xuất được dữ liệu từ tệp ma trận.' });
      return;
    }

    const parsed = JSON.parse(rawOut) as {
      name: string;
      subject: string;
      grade: string;
      semester: string;
      units: MatrixUnit[];
    };

    const matrix = saveExamMatrix({
      name: parsed.name || fileName || 'Ma trận mới nhập',
      subject: parsed.subject || 'TOÁN HỌC',
      grade: normalizeGradeValue(grade || parsed.grade || 'LỚP 9', 'LỚP 9'),
      className: typeof className === 'string' ? cleanClassFilterName(className) : '',
      semester: parsed.semester || 'Học kì I',
      sourceFileName: fileName,
      units: Array.isArray(parsed.units) ? parsed.units : [],
      createdByUid: req.teacher!.uid,
    });
    await flushCloudMutations();

    res.json({ matrix });
  } catch (err) {
    console.error('Error in /api/admin/matrices/parse-pdf:', err);
    const formatted = formatGeminiHttpError(err, 'Không thể phân tích tệp ma trận');
    res.status(formatted.httpStatus).json({ error: formatted.message });
  }
});

app.post('/api/admin/question-bank/questions', requireTeacherAdmin, async (req: TeacherRequest, res) => {
  try {
    const body = req.body as Partial<QuestionBankItem>;
    if (!body || typeof body.prompt !== 'string' || !body.prompt.trim()) {
      res.status(400).json({ error: 'Vui lòng nhập nội dung câu hỏi.' });
      return;
    }

    const matrixId = body.matrixId || TOAN9_HKI_MATRIX_ID;
    const matrix = getExamMatrixById(matrixId);
    const unit = matrix?.units.find((u) => u.id === body.unitId) || matrix?.units[0];
    const level: CognitiveLevel =
      body.cognitiveLevel === 'TH' || body.cognitiveLevel === 'VD'
        ? body.cognitiveLevel
        : 'NB';

    const saved = upsertQuestionBankItem({
      ...body,
      matrixId: matrix?.id || matrixId,
      grade: normalizeGradeValue(body.grade || matrix?.grade || 'LỚP 9', matrix?.grade || 'LỚP 9'),
      className:
        body.className !== undefined
          ? cleanClassFilterName(body.className)
          : matrix?.className || '',
      unitId: unit?.id || body.unitId || 'u1-pt-he-pt',
      unitName: body.unitName || unit?.unitName || 'Đơn vị kiến thức',
      topicName: body.topicName || unit?.topicName || 'Chủ đề',
      learningOutcome:
        (body.learningOutcome && body.learningOutcome.trim()) ||
        getRequirementForUnitLevel(unit, level),
      createdByUid: req.teacher!.uid,
    });
    await flushCloudMutations();

    res.json({ question: saved });
  } catch (err) {
    res.status(400).json({
      error: err instanceof Error ? err.message : 'Không thể lưu câu hỏi vào kho.',
    });
  }
});

app.delete('/api/admin/question-bank/questions/:id', requireTeacherAdmin, async (req, res) => {
  const idParam = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  const deleted = deleteQuestionBankItem(idParam || '');
  await flushCloudMutations();
  res.json({ deleted });
});

app.post(
  '/api/admin/question-bank/import-exam',
  requireTeacherAdmin,
  async (req: TeacherRequest, res) => {
    try {
      const { matrixId, examId, exam: inlineExam, grade, className } = req.body as {
        matrixId?: string;
        examId?: string;
        exam?: ExamData;
        grade?: string;
        className?: string;
      };

      const exam =
        inlineExam && Array.isArray(inlineExam.sections)
          ? inlineExam
          : examId
          ? getStoreExamById(examId)
          : null;

      if (!exam) {
        res.status(404).json({ error: 'Không tìm thấy đề thi để phân loại vào kho.' });
        return;
      }

      const matrix =
        getExamMatrixById(matrixId || TOAN9_HKI_MATRIX_ID) || listExamMatrices()[0];
      if (!matrix || matrix.units.length === 0) {
        res.status(400).json({ error: 'Ma trận chuẩn không tồn tại.' });
        return;
      }

      const targetGrade = normalizeGradeValue(
        grade || exam.grade || matrix.grade || 'LỚP 9',
        matrix.grade || 'LỚP 9'
      );
      const targetClass = cleanClassFilterName(
        className !== undefined ? className : exam.className || matrix.className || ''
      );

      const flatQuestions = exam.sections.flatMap((sec) =>
        (sec.questions || []).map((q) => ({
          ...q,
          type: q.type || sec.type,
        }))
      );

      if (flatQuestions.length === 0) {
        res.status(400).json({ error: 'Đề thi không có câu hỏi nào để phân loại.' });
        return;
      }

      const matrixSummary = matrix.units.map((u) => ({
        unitId: u.id,
        topicName: u.topicName,
        unitName: u.unitName,
        requirements: u.requirements,
      }));

      const questionsSummary = flatQuestions.map((q) => ({
        questionId: q.id,
        number: q.number,
        questionType: q.type,
        prompt: q.prompt,
        subItems: q.subItems?.map((s) => ({ key: s.key, text: s.text })),
      }));

      const ai = getGeminiClient();
      const interaction = await runWithGeminiRetryAndFallback('import-exam', (model, isFallback) =>
        ai.interactions.create({
          model,
          input: JSON.stringify({ matrixUnits: matrixSummary, questions: questionsSummary }),
          system_instruction: `Bạn là chuyên gia phân loại câu hỏi theo Ma trận và Bảng đặc tả GDPT 2018.
Với mỗi câu hỏi trong "questions", hãy gán:
- "unitId": khớp chính xác một unitId trong "matrixUnits".
- "cognitiveLevel": "NB" (Nhận biết), "TH" (Thông hiểu), hoặc "VD" (Vận dụng).
- "subItemLevels": nếu questionType là "true_false", phân loại mức độ từng ý a, b, c, d ("NB"|"TH"|"VD").
- "learningOutcome": trích/viết gọn Yêu cầu cần đạt tương ứng trong Bảng đặc tả của unitId và cognitiveLevel đó.
- "specCode": mã câu ngắn gọn (vd "C1", "C13 (13a-b NB, 13c-d TH)").`,
          ...(isFallback ? {} : { generation_config: { thinking_level: 'medium' } }),
          response_format: {
            type: 'text',
            mime_type: 'application/json',
            schema: EXAM_CLASSIFY_JSON_SCHEMA,
          },
          store: false,
        })
      );

      const rawOut = (interaction.output_text ?? '').trim();
      const parsed = rawOut
        ? (JSON.parse(rawOut) as {
            classifications?: Array<{
              questionId: string;
              unitId: string;
              cognitiveLevel: CognitiveLevel;
              subItemLevels?: Partial<Record<'a' | 'b' | 'c' | 'd', CognitiveLevel>>;
              learningOutcome: string;
              specCode?: string;
            }>;
          })
        : { classifications: [] };

      const classMap = new Map(
        (parsed.classifications || []).map((c) => [c.questionId, c])
      );

      const importedQuestions: QuestionBankItem[] = [];
      for (const q of flatQuestions) {
        const cls = classMap.get(q.id);
        const unit =
          matrix.units.find((u) => u.id === cls?.unitId) || matrix.units[0];
        const level: CognitiveLevel =
          cls?.cognitiveLevel === 'TH' || cls?.cognitiveLevel === 'VD'
            ? cls.cognitiveLevel
            : 'NB';

        const saved = upsertQuestionBankItem({
          id: `qb-imp-${exam.id}-${q.id}`,
          matrixId: matrix.id,
          grade: targetGrade,
          className: targetClass,
          topicName: unit.topicName,
          unitId: unit.id,
          unitName: unit.unitName,
          questionType: q.type,
          cognitiveLevel: level,
          subItemLevels: cls?.subItemLevels,
          learningOutcome:
            (cls?.learningOutcome && cls.learningOutcome.trim()) ||
            getRequirementForUnitLevel(unit, level),
          specCode: cls?.specCode || `C${q.number}`,
          points: q.points,
          prompt: q.prompt,
          options: q.options,
          correctOption: q.correctOption,
          subItems: q.subItems,
          correctAnswer: q.correctAnswer,
          solutionGuide: q.solutionGuide,
          diagramType: q.diagramType,
          sourceExamTitle: exam.title,
          createdByUid: req.teacher!.uid,
        });
        importedQuestions.push(saved);
      }

      await flushCloudMutations();
      res.json({ importedQuestions });
    } catch (err) {
      console.error('Error in /api/admin/question-bank/import-exam:', err);
      const formatted = formatGeminiHttpError(err, 'Không thể phân loại câu hỏi từ đề thi');
      res.status(formatted.httpStatus).json({ error: formatted.message });
    }
  }
);

app.post(
  '/api/admin/question-bank/generate-matching',
  requireTeacherAdmin,
  async (req: TeacherRequest, res) => {
    try {
      const { matrixId, unitId, questionType, cognitiveLevel, customNote, grade, className } = req.body as {
        matrixId?: string;
        unitId?: string;
        questionType?: SectionType;
        cognitiveLevel?: CognitiveLevel;
        customNote?: string;
        grade?: string;
        className?: string;
      };

      const matrix =
        getExamMatrixById(matrixId || TOAN9_HKI_MATRIX_ID) || listExamMatrices()[0];
      const unit =
        matrix?.units.find((u) => u.id === unitId) || matrix?.units[0];

      if (!matrix || !unit) {
        res.status(404).json({ error: 'Không tìm thấy đơn vị kiến thức trong ma trận.' });
        return;
      }

      const targetGrade = normalizeGradeValue(grade || matrix.grade || 'LỚP 9', matrix.grade);
      const targetClass = cleanClassFilterName(
        className !== undefined ? className : matrix.className || ''
      );

      const qType: SectionType =
        questionType === 'true_false' ||
        questionType === 'short_answer' ||
        questionType === 'essay'
          ? questionType
          : 'mcq';

      const level: CognitiveLevel =
        cognitiveLevel === 'TH' || cognitiveLevel === 'VD' ? cognitiveLevel : 'NB';
      const requirement = getRequirementForUnitLevel(unit, level);

      const ai = getGeminiClient();
      const interaction = await runWithGeminiRetryAndFallback(
        'generate-matching',
        (model, isFallback) =>
          ai.interactions.create({
            model,
            input: JSON.stringify({
              subject: matrix.subject,
              grade: targetGrade,
              className: targetClass,
              topicName: unit.topicName,
              unitName: unit.unitName,
              questionType: qType,
              cognitiveLevel: level,
              learningOutcome: requirement,
              customNote: customNote || '',
            }),
            system_instruction: `Bạn là giáo viên Toán giỏi biên soạn ngân hàng câu hỏi chuẩn Chương trình GDPT 2018.
Hãy tạo 1 câu hỏi mới hoàn toàn khớp với:
- Khối lớp: ${targetGrade}${targetClass ? ` (Lớp ${targetClass})` : ''}.
- Chủ đề & Đơn vị kiến thức được chỉ định.
- Mức độ nhận thức: NB (Nhận biết), TH (Thông hiểu), hoặc VD (Vận dụng).
- Yêu cầu cần đạt của Bảng đặc tả: "${requirement}".
- Dạng câu hỏi:
  + Nếu "mcq": points = 0.25, phải có đủ 4 options (A, B, C, D) và "correctOption" chính xác.
  + Nếu "true_false": points = 1.0, phải có đủ 4 subItems (a, b, c, d) với boolean "correctAnswer" rõ ràng, và điền "subItemLevels" cho a,b,c,d (ví dụ a,b ở mức NB; c,d ở mức TH/VD).
  + Nếu "short_answer": points = 0.5, điền "correctAnswer" là đáp án số ngắn gọn (vd "12" hoặc "-3,5").
  + Nếu "essay": points = 0.5 hoặc 0.75 hoặc 1.0, trình bày "solutionGuide" theo từng bước rõ ràng kèm biểu điểm ở cuối mỗi bước dạng (0,25 đ).
- Luôn dùng LaTeX chuẩn đặt trong cặp $...$ cho mọi công thức toán học.`,
            ...(isFallback ? {} : { generation_config: { thinking_level: 'medium' } }),
            response_format: {
              type: 'text',
              mime_type: 'application/json',
              schema: GENERATED_QUESTION_JSON_SCHEMA,
            },
            store: false,
          })
      );

      const rawOut = (interaction.output_text ?? '').trim();
      if (!rawOut) {
        res.status(502).json({ error: 'AI chưa tạo được câu hỏi phù hợp.' });
        return;
      }

      const generated = JSON.parse(rawOut) as Partial<QuestionBankItem>;
      res.json({
        draftQuestion: {
          matrixId: matrix.id,
          grade: targetGrade,
          className: targetClass || undefined,
          topicName: unit.topicName,
          unitId: unit.id,
          unitName: unit.unitName,
          questionType: qType,
          cognitiveLevel: level,
          learningOutcome: requirement,
          specCode: generated.specCode || `${level}-Mới`,
          points:
            Number(generated.points) ||
            (qType === 'mcq' ? 0.25 : qType === 'true_false' ? 1.0 : 0.5),
          prompt: generated.prompt || '',
          options: qType === 'mcq' ? generated.options : undefined,
          correctOption: qType === 'mcq' ? generated.correctOption || 'A' : undefined,
          subItems: qType === 'true_false' ? generated.subItems : undefined,
          subItemLevels:
            qType === 'true_false'
              ? generated.subItemLevels || { a: 'NB', b: 'NB', c: 'TH', d: 'TH' }
              : undefined,
          correctAnswer: qType === 'short_answer' ? generated.correctAnswer : undefined,
          solutionGuide: generated.solutionGuide || '',
          sourceExamTitle: 'AI biên soạn theo Bảng đặc tả',
        },
      });
    } catch (err) {
      console.error('Error in /api/admin/question-bank/generate-matching:', err);
      const formatted = formatGeminiHttpError(err, 'Không thể sinh câu hỏi tự động');
      res.status(formatted.httpStatus).json({ error: formatted.message });
    }
  }
);

app.post(
  '/api/admin/question-bank/assemble-exam',
  requireTeacherAdmin,
  (req: TeacherRequest, res) => {
    try {
      const {
        matrixId,
        title,
        examCode,
        schoolYear,
        school,
        grade,
        className,
        durationMinutes,
        selectedQuestionIds,
      } = req.body as {
        matrixId?: string;
        title?: string;
        examCode?: string;
        schoolYear?: string;
        school?: string;
        grade?: string;
        className?: string;
        durationMinutes?: number;
        selectedQuestionIds?: string[];
      };

      const matrix =
        getExamMatrixById(matrixId || TOAN9_HKI_MATRIX_ID) || listExamMatrices()[0];
      if (!matrix) {
        res.status(404).json({ error: 'Không tìm thấy ma trận.' });
        return;
      }

      const targetGrade = normalizeGradeValue(grade || matrix.grade || 'LỚP 9', matrix.grade);
      const targetClass = cleanClassFilterName(
        className !== undefined ? className : matrix.className || ''
      );

      let bankItems = listQuestionBankItems(matrix.id);
      if (targetClass) {
        const targetClassKey = normalizeClassFilterKey(targetClass);
        const classSpecificOrGeneral = bankItems.filter(
          (q) => !q.className || normalizeClassFilterKey(q.className) === targetClassKey
        );
        if (classSpecificOrGeneral.length > 0) {
          // Prioritize questions explicitly tagged for the class over whole-grade questions
          bankItems = [...classSpecificOrGeneral].sort((a, b) => {
            const aMatch = normalizeClassFilterKey(a.className) === targetClassKey ? 0 : 1;
            const bMatch = normalizeClassFilterKey(b.className) === targetClassKey ? 0 : 1;
            return aMatch - bMatch;
          });
        }
      }
      const bankById = new Map(bankItems.map((q) => [q.id, q]));

      const pickedItems: QuestionBankItem[] = [];
      const missingSlots: Array<{
        unitName: string;
        questionType: SectionType;
        cognitiveLevel: CognitiveLevel;
        needed: number;
        available: number;
      }> = [];

      if (Array.isArray(selectedQuestionIds) && selectedQuestionIds.length > 0) {
        const allForMatrix = listQuestionBankItems(matrix.id);
        const allById = new Map(allForMatrix.map((q) => [q.id, q]));
        for (const qId of selectedQuestionIds) {
          const item = bankById.get(qId) || allById.get(qId);
          if (item) pickedItems.push(item);
        }
      } else {
        const usedIds = new Set<string>();
        for (const unit of matrix.units) {
          const types: SectionType[] = ['mcq', 'true_false', 'short_answer', 'essay'];
          for (const qType of types) {
            const slotCounts = unit.slots[qType];
            if (qType === 'true_false') {
              const totalSubNeed = slotCounts.NB + slotCounts.TH + slotCounts.VD;
              const qNeeded = totalSubNeed > 0 ? Math.max(1, Math.round(totalSubNeed / 4)) : 0;
              if (qNeeded === 0) continue;
              const candidates = bankItems.filter(
                (q) =>
                  !usedIds.has(q.id) &&
                  q.unitId === unit.id &&
                  q.questionType === 'true_false'
              );
              for (const c of candidates.slice(0, qNeeded)) {
                usedIds.add(c.id);
                pickedItems.push(c);
              }
              if (candidates.length < qNeeded) {
                missingSlots.push({
                  unitName: unit.unitName,
                  questionType: 'true_false',
                  cognitiveLevel: 'TH',
                  needed: qNeeded,
                  available: candidates.length,
                });
              }
              continue;
            }

            for (const level of ['NB', 'TH', 'VD'] as const) {
              const need = slotCounts[level] || 0;
              if (need <= 0) continue;
              const candidates = bankItems.filter(
                (q) =>
                  !usedIds.has(q.id) &&
                  q.unitId === unit.id &&
                  q.questionType === qType &&
                  q.cognitiveLevel === level
              );
              for (const c of candidates.slice(0, need)) {
                usedIds.add(c.id);
                pickedItems.push(c);
              }
              if (candidates.length < need) {
                missingSlots.push({
                  unitName: unit.unitName,
                  questionType: qType,
                  cognitiveLevel: level,
                  needed: need,
                  available: candidates.length,
                });
              }
            }
          }
        }
      }

      if (pickedItems.length === 0) {
        res.status(400).json({ error: 'Kho chưa có câu hỏi phù hợp để xuất đề.' });
        return;
      }

      const sectionMeta: Array<{
        id: string;
        type: SectionType;
        title: string;
        subtitle: string;
      }> = [
        {
          id: 'phan-1',
          type: 'mcq',
          title: 'PHẦN I. Câu trắc nghiệm nhiều phương án lựa chọn.',
          subtitle: 'Thí sinh trả lời từ câu 1 đến hết phần I. Mỗi câu chỉ chọn một phương án.',
        },
        {
          id: 'phan-2',
          type: 'true_false',
          title: 'PHẦN II. Câu trắc nghiệm đúng sai.',
          subtitle: 'Trong mỗi ý a), b), c), d) ở mỗi câu, thí sinh chọn Đúng hoặc Sai.',
        },
        {
          id: 'phan-3',
          type: 'short_answer',
          title: 'PHẦN III. Câu trắc nghiệm trả lời ngắn.',
          subtitle: 'Thí sinh ghi kết quả cuối cùng vào ô trả lời.',
        },
        {
          id: 'phan-4',
          type: 'essay',
          title: 'PHẦN IV. Tự luận.',
          subtitle: 'Thí sinh trình bày lời giải chi tiết hoặc tải tệp bài làm.',
        },
      ];

      let runningNumber = 1;
      const sections: ExamSection[] = [];
      for (const meta of sectionMeta) {
        const items = pickedItems.filter((q) => q.questionType === meta.type);
        if (items.length === 0) continue;
        const questions: ExamQuestion[] = items.map((item) => {
          const num = runningNumber;
          runningNumber += 1;
          return {
            id: `q${num}`,
            number: num,
            type: item.questionType,
            points: item.points,
            prompt: item.prompt,
            options: item.options,
            correctOption: item.correctOption,
            subItems: item.subItems,
            correctAnswer: item.correctAnswer,
            solutionGuide: item.solutionGuide,
            diagramType: item.diagramType,
          };
        });
        const totalPoints = Number(
          questions.reduce((acc, q) => acc + (Number(q.points) || 0), 0).toFixed(2)
        );
        sections.push({
          id: meta.id,
          type: meta.type,
          title: meta.title,
          subtitle: meta.subtitle,
          totalPoints,
          questions,
        });
      }

      const savedExam = saveExamToStore({
        id: `exam-matrix-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
        authorId: req.teacher!.uid,
        title:
          (title && title.trim()) ||
          `Đề kiểm tra theo ${matrix.name}`.slice(0, 180),
        school: (school && school.trim()) || '',
        examCode: (examCode && examCode.trim()) || 'ĐỀ MA TRẬN',
        schoolYear: (schoolYear && schoolYear.trim()) || 'NĂM HỌC 2026 - 2027',
        subject: matrix.subject || 'TOÁN HỌC',
        grade: targetGrade,
        className: targetClass,
        durationMinutes: Math.max(15, Math.min(180, Number(durationMinutes) || 90)),
        isPublished: true,
        sourceFileName: matrix.name,
        sections,
      });

      res.json({ exam: savedExam, missingSlots });
    } catch (err) {
      console.error('Error in /api/admin/question-bank/assemble-exam:', err);
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Không thể xuất đề thi từ ma trận.',
      });
    }
  }
);

// --- Student Import Templates (Attachment Download) ---
app.get('/api/templates/students.xlsx', (_req, res) => {
  const filePath = path.resolve(__dirname, 'public/templates/mau-danh-sach-hoc-sinh.xlsx');
  if (!fs.existsSync(filePath)) {
    res.status(404).json({ error: 'Không tìm thấy tệp mẫu Excel.' });
    return;
  }
  res.setHeader(
    'Content-Type',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  );
  res.setHeader(
    'Content-Disposition',
    'attachment; filename="mau-danh-sach-hoc-sinh.xlsx"'
  );
  res.sendFile(filePath);
});

app.get('/api/templates/students.csv', (_req, res) => {
  const filePath = path.resolve(__dirname, 'public/templates/mau-danh-sach-hoc-sinh.csv');
  if (!fs.existsSync(filePath)) {
    res.status(404).json({ error: 'Không tìm thấy tệp mẫu CSV.' });
    return;
  }
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader(
    'Content-Disposition',
    'attachment; filename="mau-danh-sach-hoc-sinh.csv"'
  );
  res.sendFile(filePath);
});

// --- Teacher-Only Student Account Management ---
app.get('/api/admin/students', requireTeacherAdmin, async (_req, res) => {
  await ensureCloudFresh(['students']);
  res.json({ students: listStudentAccounts() });
});

app.post('/api/admin/students', requireTeacherAdmin, async (req: TeacherRequest, res) => {
  try {
    const { studentCode, displayName, className, schoolName, password } = req.body as {
      studentCode?: string;
      displayName?: string;
      className?: string;
      schoolName?: string;
      password?: string;
    };

    if (typeof studentCode !== 'string' || typeof displayName !== 'string' || typeof password !== 'string') {
      res.status(400).json({ error: 'Vui lòng nhập đầy đủ Mã học sinh, Họ tên và Mật khẩu.' });
      return;
    }

    const account = upsertStudentAccount({
      studentCode,
      displayName,
      className,
      schoolName,
      password,
      createdByUid: req.teacher!.uid,
    });
    await flushCloudMutations();
    res.json({ student: account });
  } catch (err) {
    res.status(400).json({
      error: err instanceof Error ? err.message : 'Không thể tạo tài khoản học sinh.',
    });
  }
});

app.post('/api/admin/students/batch', requireTeacherAdmin, async (req: TeacherRequest, res) => {
  try {
    const { items } = req.body as {
      items?: Array<{
        studentCode: string;
        displayName: string;
        className?: string;
        schoolName?: string;
        password: string;
      }>;
    };
    if (!Array.isArray(items) || items.length === 0 || items.length > 500) {
      res.status(400).json({ error: 'Danh sách học sinh phải từ 1 đến 500 tài khoản mỗi lần nhập.' });
      return;
    }
    const normalizedItems = items.map((item) => ({
      studentCode: typeof item?.studentCode === 'string' || typeof item?.studentCode === 'number' ? String(item.studentCode) : '',
      displayName: typeof item?.displayName === 'string' ? item.displayName : '',
      className: typeof item?.className === 'string' || typeof item?.className === 'number' ? String(item.className) : '',
      schoolName: typeof item?.schoolName === 'string' ? item.schoolName : '',
      password: typeof item?.password === 'string' || typeof item?.password === 'number' ? String(item.password) : '',
      createdByUid: req.teacher!.uid,
    }));
    const created = upsertStudentAccountsBatch(normalizedItems);
    await flushCloudMutations();
    res.json({ students: created });
  } catch (err) {
    res.status(400).json({
      error: err instanceof Error ? err.message : 'Lỗi khi nhập danh sách học sinh.',
    });
  }
});

app.patch('/api/admin/students/:code', requireTeacherAdmin, async (req, res) => {
  try {
    await ensureCloudFresh(['students']);
    const codeParam = Array.isArray(req.params.code) ? req.params.code[0] : req.params.code;
    const body = (req.body || {}) as {
      active?: unknown;
      newPassword?: unknown;
      studentCode?: unknown;
      displayName?: unknown;
      className?: unknown;
      schoolName?: unknown;
    };
    const updates: {
      active?: boolean;
      newPassword?: string;
      studentCode?: string;
      displayName?: string;
      className?: string;
      schoolName?: string;
    } = {};

    if (typeof body.active === 'boolean') updates.active = body.active;
    if (typeof body.newPassword === 'string') updates.newPassword = body.newPassword;
    if (typeof body.studentCode === 'string') updates.studentCode = body.studentCode;
    if (typeof body.displayName === 'string') updates.displayName = body.displayName;
    if (typeof body.className === 'string') updates.className = body.className;
    if (typeof body.schoolName === 'string') updates.schoolName = body.schoolName;

    const updated = updateStudentAccountControl(codeParam || '', updates);
    if (!updated) {
      res.status(404).json({ error: 'Không tìm thấy mã học sinh.' });
      return;
    }
    await flushCloudMutations();
    res.json({ student: updated });
  } catch (err) {
    res.status(400).json({
      error: err instanceof Error ? err.message : 'Không thể cập nhật tài khoản học sinh.',
    });
  }
});

app.delete('/api/admin/students/:code', requireTeacherAdmin, async (req, res) => {
  const codeParam = Array.isArray(req.params.code) ? req.params.code[0] : req.params.code;
  const deleted = deleteStudentAccount(codeParam || '');
  await flushCloudMutations();
  res.json({ deleted });
});

app.get('/api/admin/submissions', requireTeacherAdmin, async (_req, res) => {
  await ensureCloudFresh(['submissions', 'overrides', 'attachments']);
  res.json({
    submissions: listAllStoreSubmissions(),
    overrides: getGradingOverridesMap(),
    attachmentsBySubmission: getAllSubmissionAttachmentsMap(),
  });
});

app.post('/api/admin/submissions/:id/link-attachments', requireTeacherAdmin, async (req: TeacherRequest, res) => {
  const idParam = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  const { examId, attachmentIdsByQuestion } = req.body as {
    examId?: string;
    attachmentIdsByQuestion?: Record<string, string[]>;
  };

  if (!idParam || typeof examId !== 'string' || !examId) {
    res.status(400).json({ error: 'Thiếu thông tin bài nộp hoặc mã đề.' });
    return;
  }

  const linked = linkAttachmentsToSubmission(
    idParam,
    examId,
    req.teacher!.uid,
    attachmentIdsByQuestion || {}
  );
  await flushCloudMutations();
  res.json({ essayAttachments: linked });
});

app.post('/api/admin/submissions/:id/grade', requireTeacherAdmin, async (req, res) => {
  await ensureCloudFresh(['submissions', 'overrides']);
  const idParam = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  const { essayScore, teacherFeedback, essayDetails, isExternalFirestore } = req.body as {
    essayScore?: number;
    teacherFeedback?: string;
    essayDetails?: unknown;
    isExternalFirestore?: boolean;
  };
  if (typeof essayScore !== 'number' || Number.isNaN(essayScore)) {
    res.status(400).json({ error: 'Điểm tự luận không hợp lệ.' });
    return;
  }

  const cleanDetails = essayDetails ? sanitizeEssayDetails(essayDetails) : undefined;
  const feedbackStr = typeof teacherFeedback === 'string' ? teacherFeedback : '';
  const updated = gradeStoreSubmission(
    idParam || '',
    essayScore,
    feedbackStr,
    cleanDetails
  );

  if (!updated) {
    if (isExternalFirestore && idParam) {
      const override = upsertOverrideSubmissionGrade(
        idParam,
        essayScore,
        feedbackStr,
        cleanDetails || {}
      );
      await flushCloudMutations();
      res.json({ override, storage: 'firestore' });
      return;
    }
    res.status(404).json({ error: 'Không tìm thấy bài nộp.' });
    return;
  }
  await flushCloudMutations();
  res.json({ submission: updated, storage: 'sqlite' });
});

app.delete('/api/admin/submissions/:id', requireTeacherAdmin, async (req, res) => {
  const idParam = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  if (!idParam) {
    res.status(400).json({ error: 'Thiếu mã bài nộp cần huỷ.' });
    return;
  }
  const result = deleteStoreSubmission(idParam, { allowGraded: true });
  await flushCloudMutations();
  res.json({ deleted: true, hadStoreRow: result.hadStoreRow });
});

const AI_ESSAY_GRADE_SCHEMA = {
  type: 'object',
  properties: {
    evaluations: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          questionId: { type: 'string' },
          questionComment: {
            type: 'string',
            description: 'Nhận xét tổng quát bằng mực đỏ của giáo viên cho câu tự luận này',
          },
          items: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                itemId: { type: 'string' },
                score: {
                  type: 'number',
                  description: 'Điểm số chấm cho ý này (từ 0 đến maxPoints)',
                },
                status: {
                  type: 'string',
                  description: 'Một trong: correct, partial, incorrect, blank',
                },
                redInkComment: {
                  type: 'string',
                  description:
                    'Lời phê mực đỏ ngắn gọn, chỉ rõ bước đúng hoặc chỗ sai/thiếu của học sinh (dùng LaTeX $...$ nếu có công thức)',
                },
              },
              required: ['itemId', 'score', 'status', 'redInkComment'],
            },
          },
        },
        required: ['questionId', 'questionComment', 'items'],
      },
    },
  },
  required: ['evaluations'],
};

app.post(
  '/api/admin/submissions/:id/ai-grade-essay',
  requireTeacherAdmin,
  async (req: TeacherRequest, res) => {
    try {
      const idParam = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
      const {
        questionId,
        itemId,
        examId: bodyExamId,
        rubricByQuestion,
        studentAnswersOverride,
      } = req.body as {
        questionId?: string;
        itemId?: string;
        examId?: string;
        rubricByQuestion?: Record<string, EssayItemGrade[]>;
        studentAnswersOverride?: Record<string, string>;
      };

      const submission = idParam ? getStoreSubmissionById(idParam) : null;
      const targetExamId = submission?.examId || (typeof bodyExamId === 'string' ? bodyExamId : '');
      const exam = targetExamId ? getStoreExamById(targetExamId) : null;

      if (!exam) {
        res.status(404).json({ error: 'Không tìm thấy đề thi để đối chiếu đáp án.' });
        return;
      }

      const answersMap = submission?.answers || studentAnswersOverride || {};
      const essayQuestions: ExamQuestion[] = exam.sections
        .filter((s) => s.type === 'essay')
        .flatMap((s) => s.questions);

      const targetQuestions = questionId
        ? essayQuestions.filter((q) => q.id === questionId)
        : essayQuestions;

      if (targetQuestions.length === 0) {
        res.status(404).json({ error: 'Không tìm thấy câu tự luận cần rà soát.' });
        return;
      }

      const storedAttachments = idParam
        ? getAttachmentsBySubmissionId(idParam)
        : { byQuestion: {}, rowsByQuestion: {} };

      const multimodalBlocks: Array<
        | { type: 'text'; text: string }
        | { type: 'image'; mime_type: string; data: string }
        | { type: 'document'; mime_type: string; data: string }
      > = [];

      const gradingTargets = await Promise.all(
        targetQuestions.map(async (q) => {
          const providedItems = rubricByQuestion?.[q.id];
          const baseItems =
            Array.isArray(providedItems) && providedItems.length > 0
              ? providedItems
              : extractEssayRubricItems(q);

          const filteredItems = itemId
            ? baseItems.filter((it) => it.itemId === itemId)
            : baseItems;

          const effectiveItems = filteredItems.length > 0 ? filteredItems : baseItems;
          const attRows = storedAttachments.rowsByQuestion[q.id] || [];
          const wordNotes: string[] = [];

          for (let idx = 0; idx < attRows.length; idx += 1) {
            const att = attRows[idx];
            try {
              const filePath = resolveSafeUploadPath(att.storedFileName);
              if (!fs.existsSync(filePath)) continue;
              const fileBuf = fs.readFileSync(filePath);

              if (att.kind === 'image') {
                multimodalBlocks.push({
                  type: 'text',
                  text: `[Ảnh bài làm #${idx + 1} của học sinh cho Câu ${q.number} (${q.id}) - tệp "${att.fileName}"]:`,
                });
                multimodalBlocks.push({
                  type: 'image',
                  mime_type: att.mimeType,
                  data: fileBuf.toString('base64'),
                });
              } else if (att.kind === 'pdf') {
                multimodalBlocks.push({
                  type: 'text',
                  text: `[Tệp PDF bài làm #${idx + 1} của học sinh cho Câu ${q.number} (${q.id}) - tệp "${att.fileName}"]:`,
                });
                multimodalBlocks.push({
                  type: 'document',
                  mime_type: 'application/pdf',
                  data: fileBuf.toString('base64'),
                });
              } else if (att.kind === 'word') {
                const docText =
                  att.extractedText ||
                  (await extractWordFileForStorage(
                    att.fileName.toLowerCase().endsWith('.docx') ? 'docx' : 'doc',
                    fileBuf
                  ));
                wordNotes.push(
                  `[Tệp Word "${att.fileName}"]:\n${
                    docText || '(Tệp Word không trích xuất được văn bản thuần túy, kiểm tra ảnh đính kèm nếu có)'
                  }`
                );
                if (att.fileName.toLowerCase().endsWith('.docx')) {
                  const embeddedImages = await extractDocxEmbeddedImages(fileBuf);
                  embeddedImages.forEach((img, imgIdx) => {
                    multimodalBlocks.push({
                      type: 'text',
                      text: `[Hình ảnh #${imgIdx + 1} bên trong tệp Word "${att.fileName}" cho Câu ${q.number} (${q.id})]:`,
                    });
                    multimodalBlocks.push({
                      type: 'image',
                      mime_type: img.mimeType,
                      data: img.base64,
                    });
                  });
                }
              }
            } catch {
              // Skip unreadable file safely
            }
          }

          return {
            questionId: q.id,
            questionNumber: q.number,
            maxPoints: q.points,
            prompt: q.prompt,
            solutionGuide: q.solutionGuide || 'Chưa có hướng dẫn chấm chi tiết.',
            studentTypedAnswer: (answersMap[q.id] || '').slice(0, 4000),
            attachedFilesSummary: attRows.map((a) => `${a.fileName} (${a.kind})`),
            wordDocumentsText: wordNotes,
            items: effectiveItems.map((it) => ({
              itemId: it.itemId,
              label: it.label,
              description: it.description || '',
              maxPoints: it.maxPoints,
            })),
          };
        })
      );

      const ai = getGeminiClient();
      const systemInstruction = `Bạn là giáo viên Toán THCS/THPT giàu kinh nghiệm đang chấm bài tự luận cho học sinh theo Chương trình GDPT 2018 của Việt Nam.
Nhiệm vụ: Rà soát chi tiết bài làm của học sinh (gồm cả phần chữ nhập trên hệ thống LẪN hình ảnh chụp bài viết tay, tệp PDF và nội dung tệp Word đính kèm nếu có), đối chiếu với đề bài, đáp án chuẩn (solutionGuide) và từng ý trong biểu điểm (items), rồi đề xuất điểm số và viết lời phê "mực đỏ" cho từng ý.

Quy tắc bắt buộc:
1. Chỉ chấm các câu và các ý có trong danh sách đầu vào, giữ nguyên chính xác "questionId" và "itemId".
2. "score" phải nằm trong đoạn [0, maxPoints] của từng ý (làm tròn 2 chữ số thập phân, ví dụ 0, 0.1, 0.15, 0.25, 0.5).
3. Đọc kỹ TẤT CẢ tệp ảnh, PDF và nội dung Word đính kèm gắn nhãn theo từng questionId. Nếu học sinh nộp bài qua ảnh/PDF/Word mà ô gõ chữ trống thì TUYỆT ĐỐI KHÔNG chấm "blank" — hãy chấm trực tiếp từ bài làm trong ảnh/PDF/Word đó!
4. Chỉ đặt "status": "blank", "score": 0 khi CẢ bài làm gõ chữ lẫn các tệp đính kèm của câu/ý đó đều không có (hoặc ảnh/tệp trống không có lời giải cho ý đó).
5. Nếu học sinh làm đúng hoàn toàn (hoặc tương đương về mặt toán học dù cách giải khác): đặt "status": "correct", cho tối đa "maxPoints", ghi nhận ngắn gọn điểm tốt.
6. Nếu học sinh làm đúng hướng nhưng thiếu bước (ví dụ thiếu ĐKXĐ, quên đối chiếu nghiệm, sai dấu, thiếu đơn vị): đặt "status": "partial" hoặc "incorrect", trừ điểm hợp lý theo biểu điểm, và ghi rõ chỗ sai/thiếu (nếu đọc từ ảnh/PDF, chỉ rõ dòng/bước sai trong bài làm) bằng giọng văn sư phạm góp ý mực đỏ.
7. Khi viết công thức toán trong "redInkComment" hoặc "questionComment", luôn đặt trong cặp dấu $...$ (LaTeX chuẩn, không làm mất dấu \\).`;

      const inputPayload = [
        {
          type: 'text' as const,
          text: `Hãy rà soát và chấm từng ý tự luận cho dữ liệu sau (kèm các tệp ảnh/PDF đính kèm bên dưới nếu học sinh có tải lên):\n${JSON.stringify(
            gradingTargets,
            null,
            2
          )}`,
        },
        ...multimodalBlocks,
      ];

      const interaction = await runWithGeminiRetryAndFallback('ai-grade-essay', (model, isFallback) =>
        ai.interactions.create({
          model,
          input: inputPayload,
          system_instruction: systemInstruction,
          ...(isFallback
            ? {}
            : {
                generation_config: {
                  thinking_level: 'medium',
                },
              }),
          response_format: {
            type: 'text',
            mime_type: 'application/json',
            schema: AI_ESSAY_GRADE_SCHEMA,
          },
          store: false,
        })
      );

      const rawOutput = (interaction.output_text ?? '').trim();
      if (!rawOutput) {
        res.status(502).json({ error: 'Hệ thống AI chưa trả về kết quả rà soát.' });
        return;
      }

      const parsed = JSON.parse(rawOutput) as {
        evaluations?: Array<{
          questionId: string;
          questionComment: string;
          items: Array<{
            itemId: string;
            score: number;
            status: 'correct' | 'partial' | 'incorrect' | 'blank';
            redInkComment: string;
          }>;
        }>;
      };

      const maxLookup = new Map<string, Map<string, number>>();
      for (const t of gradingTargets) {
        const m = new Map<string, number>();
        for (const it of t.items) m.set(it.itemId, it.maxPoints);
        maxLookup.set(t.questionId, m);
      }

      const safeEvaluations = (parsed.evaluations || []).map((ev) => {
        const itemMaxMap = maxLookup.get(ev.questionId);
        return {
          questionId: ev.questionId,
          questionComment: (ev.questionComment || '').trim().slice(0, 1200),
          items: (ev.items || []).map((it) => {
            const maxPts = itemMaxMap?.get(it.itemId) ?? 20;
            const cleanScore = Number(
              Math.max(0, Math.min(maxPts, Number(it.score) || 0)).toFixed(2)
            );
            const allowedStatuses = new Set(['correct', 'partial', 'incorrect', 'blank']);
            const status = allowedStatuses.has(it.status) ? it.status : 'partial';
            return {
              itemId: it.itemId,
              score: cleanScore,
              status,
              redInkComment: (it.redInkComment || '').trim().slice(0, 1000),
            };
          }),
        };
      });

      res.json({ evaluations: safeEvaluations });
    } catch (err) {
      console.error('Error in /api/admin/submissions/:id/ai-grade-essay:', err);
      const formatted = formatGeminiHttpError(err, 'Không thể rà soát bằng AI');
      res.status(formatted.httpStatus).json({ error: formatted.message });
    }
  }
);

// --- Essay File Upload / Download / Delete Routes ---
app.post('/api/essay-attachments/upload', async (req, res) => {
  try {
    const participant = await authenticateParticipant(req);
    if (!participant) {
      res.status(401).json({ error: 'Vui lòng đăng nhập để tải tệp bài làm lên.' });
      return;
    }

    const { examId, questionId, fileName, base64Data } = req.body as {
      examId?: string;
      questionId?: string;
      fileName?: string;
      base64Data?: string;
    };

    if (
      typeof examId !== 'string' ||
      !examId.trim() ||
      typeof questionId !== 'string' ||
      !questionId.trim() ||
      typeof fileName !== 'string' ||
      !fileName.trim() ||
      typeof base64Data !== 'string' ||
      !base64Data
    ) {
      res.status(400).json({ error: 'Thiếu thông tin tệp hoặc câu hỏi tự luận.' });
      return;
    }

    const cleanB64 = base64Data.includes(',') ? base64Data.split(',').pop() || '' : base64Data;
    const buffer = Buffer.from(cleanB64, 'base64');
    const detected = validateAndDetectEssayUpload(fileName, buffer);
    if (!detected) {
      res.status(400).json({
        error:
          'Chỉ hỗ trợ ảnh (PNG, JPG, WEBP), PDF (.pdf) hoặc Word (.docx, .doc) với dung lượng tối đa 10MB.',
      });
      return;
    }

    const extractedText =
      detected.kind === 'word'
        ? await extractWordFileForStorage(detected.extension, buffer)
        : '';

    const attachment = saveEssayAttachmentRecord({
      ownerUid: participant.ownerUid,
      examId,
      questionId,
      fileName,
      mimeType: detected.mimeType,
      kind: detected.kind,
      extension: detected.extension,
      buffer,
      extractedText,
    });
    await flushCloudMutations();

    res.json({ attachment });
  } catch (err) {
    console.error('Error in /api/essay-attachments/upload:', err);
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Không thể tải tệp bài làm lên máy chủ.',
    });
  }
});

// --- AI Geometry Construction Generator (Teacher-Permission Gated) ---
interface RawAiGeometryPlan {
  summary?: string;
  freePoints?: Array<{
    id?: string;
    label?: string;
    x?: number;
    y?: number;
    color?: string;
    hidden?: boolean;
  }>;
  midpoints?: Array<{
    id?: string;
    label?: string;
    p1Id?: string;
    p2Id?: string;
    color?: string;
  }>;
  circles?: Array<{
    id?: string;
    centerId?: string;
    edgeId?: string;
    radiusPx?: number;
    color?: string;
    strokeStyle?: string;
    hidden?: boolean;
  }>;
  linears?: Array<{
    id?: string;
    mode?: string;
    p1Id?: string;
    p2Id?: string;
    pointId?: string;
    refLinearId?: string;
    vertexId?: string;
    p3Id?: string;
    lengthPx?: number;
    color?: string;
    strokeStyle?: string;
    label?: string;
    hidden?: boolean;
  }>;
  intersections?: Array<{
    id?: string;
    label?: string;
    objAId?: string;
    objBId?: string;
    rootIndex?: number;
    color?: string;
    hidden?: boolean;
  }>;
  onLinearPoints?: Array<{
    id?: string;
    label?: string;
    linearId?: string;
    param?: number;
    color?: string;
    hidden?: boolean;
  }>;
  polygons?: Array<{
    pointIds?: string[];
    fillColor?: string;
  }>;
  angleMarks?: Array<{
    p1Id?: string;
    vertexId?: string;
    p3Id?: string;
    isRightAngle?: boolean;
    showDegrees?: boolean;
    arcCount?: number;
    tickCount?: number;
    label?: string;
    color?: string;
  }>;
  segmentMarks?: Array<{
    p1Id?: string;
    p2Id?: string;
    tickCount?: number;
    color?: string;
  }>;
  textLabels?: Array<{
    text?: string;
    x?: number;
    y?: number;
    color?: string;
  }>;
  givenDimensions?: Array<{
    kind?: string;
    p1Id?: string;
    p2Id?: string;
    circleId?: string;
    lengthCm?: number;
    showLabel?: boolean;
  }>;
}

const AI_GEOMETRY_RESPONSE_SCHEMA = {
  type: 'object',
  properties: {
    summary: { type: 'string' },
    freePoints: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          label: { type: 'string' },
          x: { type: 'number' },
          y: { type: 'number' },
          color: { type: 'string' },
          hidden: { type: 'boolean' },
        },
        required: ['id', 'label', 'x', 'y'],
      },
    },
    midpoints: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          label: { type: 'string' },
          p1Id: { type: 'string' },
          p2Id: { type: 'string' },
          color: { type: 'string' },
        },
        required: ['id', 'label', 'p1Id', 'p2Id'],
      },
    },
    circles: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          centerId: { type: 'string' },
          edgeId: { type: 'string' },
          radiusPx: { type: 'number' },
          color: { type: 'string' },
          strokeStyle: { type: 'string' },
          hidden: { type: 'boolean' },
        },
        required: ['id', 'centerId'],
      },
    },
    linears: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          mode: {
            type: 'string',
            description:
              'Một trong: "segment" (cần p1Id, p2Id), "ray" (cần p1Id gốc, p2Id điểm định hướng), "line" (cần p1Id, p2Id), "perpendicular" (cần pointId, refLinearId), "parallel" (cần pointId, refLinearId), "perpendicularBisector" (cần p1Id, p2Id), "angleBisector" (BẮT BUỘC đủ cả 3 ID điểm: p1Id, vertexId, p3Id).',
          },
          p1Id: { type: 'string' },
          p2Id: { type: 'string' },
          pointId: { type: 'string' },
          refLinearId: { type: 'string' },
          vertexId: { type: 'string' },
          p3Id: { type: 'string' },
          lengthPx: {
            type: 'number',
            description:
              'Tùy chọn cho "ray" hoặc "angleBisector": độ dài nét vẽ của tia tính bằng pixel đúng theo hình vẽ (thường 140..320), không kéo dài ra mép khung.',
          },
          color: { type: 'string' },
          strokeStyle: { type: 'string' },
          label: { type: 'string' },
          hidden: { type: 'boolean' },
        },
        required: ['id', 'mode'],
      },
    },
    intersections: {
      type: 'array',
      description:
        'BẮT BUỘC khai báo mọi giao điểm (kể cả chân đường vuông góc A, B, H...) trước khi dùng ID điểm đó trong linears, angleMarks hoặc segmentMarks.',
      items: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          label: { type: 'string' },
          objAId: { type: 'string' },
          objBId: { type: 'string' },
          rootIndex: { type: 'number' },
          color: { type: 'string' },
          hidden: { type: 'boolean' },
        },
        required: ['id', 'label', 'objAId', 'objBId'],
      },
    },
    onLinearPoints: {
      type: 'array',
      description:
        'Các điểm nằm trực tiếp trên một đoạn thẳng, tia hoặc đường thẳng đã dựng (VD: điểm M nằm trên tia phân giác Oz).',
      items: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          label: { type: 'string' },
          linearId: { type: 'string' },
          param: {
            type: 'number',
            description:
              'Nếu linearId là segment: tỉ lệ 0.05..0.95 (vd 0.5). Nếu linearId là ray hoặc angleBisector: khoảng cách pixel >= 40 từ gốc (vd 260). Nếu là line/perpendicular/parallel: khoảng cách pixel có dấu (-400..400).',
          },
          color: { type: 'string' },
          hidden: { type: 'boolean' },
        },
        required: ['id', 'label', 'linearId', 'param'],
      },
    },
    polygons: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          pointIds: { type: 'array', items: { type: 'string' } },
          fillColor: { type: 'string' },
        },
        required: ['pointIds'],
      },
    },
    angleMarks: {
      type: 'array',
      description:
        'Ký hiệu góc trên hình: góc vuông (isRightAngle: true), hoặc góc bằng nhau / góc so le / góc đồng vị / cặp góc phân biệt bằng số cung (arcCount: 1|2|3), gạch trên cung (tickCount: 0|1|2) và nhãn tên góc (label: "1", "2", "α"...).',
      items: {
        type: 'object',
        properties: {
          p1Id: { type: 'string' },
          vertexId: { type: 'string' },
          p3Id: { type: 'string' },
          isRightAngle: { type: 'boolean' },
          showDegrees: { type: 'boolean' },
          arcCount: {
            type: 'integer',
            description: 'Số cung tròn đồng tâm (1, 2 hoặc 3) để phân biệt các cặp góc.',
          },
          tickCount: {
            type: 'integer',
            description: 'Số gạch ngang qua cung góc (0, 1 hoặc 2) đánh dấu các góc bằng nhau.',
          },
          label: {
            type: 'string',
            description: 'Nhãn ngắn của góc nếu có trên hình (VD: "1", "2", "3", "α").',
          },
          color: { type: 'string' },
        },
        required: ['p1Id', 'vertexId', 'p3Id', 'isRightAngle'],
      },
    },
    segmentMarks: {
      type: 'array',
      description:
        'Ký hiệu hai hoặc nhiều đoạn thẳng bằng nhau bằng vạch gạch (1 gạch, 2 gạch hoặc 3 gạch trên đoạn p1Id-p2Id). Chỉ thêm cho các đoạn thực sự có vạch gạch trên hình.',
      items: {
        type: 'object',
        properties: {
          p1Id: { type: 'string' },
          p2Id: { type: 'string' },
          tickCount: {
            type: 'integer',
            description: 'Số vạch gạch bằng nhau trên đoạn thẳng (1, 2 hoặc 3).',
          },
          color: { type: 'string' },
        },
        required: ['p1Id', 'p2Id', 'tickCount'],
      },
    },
    textLabels: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          text: { type: 'string' },
          x: { type: 'number' },
          y: { type: 'number' },
          color: { type: 'string' },
        },
        required: ['text', 'x', 'y'],
      },
    },
    givenDimensions: {
      type: 'array',
      description:
        'Danh sách các kích thước độ dài đoạn thẳng hoặc bán kính đường tròn đã cho trên hình vẽ tay hoặc đề bài (quy đổi ra đơn vị cm; VD: AB = 5 cm -> kind: "segment", p1Id: "p-A", p2Id: "p-B", lengthCm: 5; đường tròn (O; 3 cm) -> kind: "circle", circleId: "c-O", lengthCm: 3). Không đưa số đo góc (°) vào đây.',
      items: {
        type: 'object',
        properties: {
          kind: { type: 'string', enum: ['segment', 'circle'] },
          p1Id: { type: 'string' },
          p2Id: { type: 'string' },
          circleId: { type: 'string' },
          lengthCm: { type: 'number' },
          showLabel: { type: 'boolean' },
        },
        required: ['kind', 'lengthCm'],
      },
    },
  },
  required: [
    'summary',
    'freePoints',
    'linears',
    'intersections',
    'onLinearPoints',
    'angleMarks',
    'segmentMarks',
    'givenDimensions',
  ],
};

function sanitizeGeoColor(raw?: string): string {
  const allowed = new Set(['#0F172A', '#0284C7', '#DC2626', '#059669', '#D97706', '#64748B']);
  const candidate = String(raw || '').trim().toUpperCase();
  for (const c of allowed) {
    if (c.toUpperCase() === candidate) return c;
  }
  return '#0F172A';
}

function clampCoord(val: unknown, min: number, max: number, fallback: number): number {
  const num = Number(val);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(min, Math.min(max, Math.round(num * 10) / 10));
}

function compileAiGeometryPlanToGspDoc(plan: RawAiGeometryPlan): {
  doc: GspDocument;
  summary: string;
} {
  const objects: GspObject[] = [];
  const pointIds = new Set<string>();
  const linearIds = new Set<string>();
  const curveIds = new Set<string>();

  // 1. Free points
  for (const fp of Array.isArray(plan.freePoints) ? plan.freePoints.slice(0, 24) : []) {
    const id = String(fp?.id || '').trim();
    if (!id || pointIds.has(id)) continue;
    pointIds.add(id);
    const pt: GspPoint = {
      id,
      kind: 'point',
      pointMode: 'free',
      label: String(fp?.label || '').trim().slice(0, 8),
      x: clampCoord(fp?.x, 50, GSP_CANVAS_WIDTH - 50, GSP_CANVAS_WIDTH / 2),
      y: clampCoord(fp?.y, 45, GSP_CANVAS_HEIGHT - 45, GSP_CANVAS_HEIGHT / 2),
      color: sanitizeGeoColor(fp?.color),
      ...(fp?.hidden ? { hidden: true } : {}),
    };
    objects.push(pt);
  }

  // 2. Midpoints (referencing free points)
  for (const mp of Array.isArray(plan.midpoints) ? plan.midpoints.slice(0, 12) : []) {
    const id = String(mp?.id || '').trim();
    const p1Id = String(mp?.p1Id || '').trim();
    const p2Id = String(mp?.p2Id || '').trim();
    if (!id || pointIds.has(id) || !pointIds.has(p1Id) || !pointIds.has(p2Id)) continue;
    pointIds.add(id);
    objects.push({
      id,
      kind: 'point',
      pointMode: 'midpoint',
      label: String(mp?.label || 'M').trim().slice(0, 8),
      p1Id,
      p2Id,
      color: sanitizeGeoColor(mp?.color || '#0284C7'),
    });
  }

  // Track intersection and onLinear point IDs as valid point IDs so linears/marks can reference them
  const rawIntersections = Array.isArray(plan.intersections)
    ? plan.intersections.slice(0, 12)
    : [];
  const validIntersections: typeof rawIntersections = [];
  for (const inter of rawIntersections) {
    const id = String(inter?.id || '').trim();
    if (id && !pointIds.has(id)) {
      pointIds.add(id);
      validIntersections.push(inter);
    }
  }

  const rawOnLinears = Array.isArray(plan.onLinearPoints)
    ? plan.onLinearPoints.slice(0, 12)
    : [];
  const validOnLinears: typeof rawOnLinears = [];
  for (const olp of rawOnLinears) {
    const id = String(olp?.id || '').trim();
    if (id && !pointIds.has(id)) {
      pointIds.add(id);
      validOnLinears.push(olp);
    }
  }

  // 3. Circles
  for (const cir of Array.isArray(plan.circles) ? plan.circles.slice(0, 8) : []) {
    const id = String(cir?.id || '').trim();
    const centerId = String(cir?.centerId || '').trim();
    if (!id || curveIds.has(id) || !pointIds.has(centerId)) continue;
    const strokeStyle = cir?.strokeStyle === 'dashed' ? 'dashed' : 'solid';
    const edgeId = String(cir?.edgeId || '').trim();
    if (edgeId && pointIds.has(edgeId)) {
      curveIds.add(id);
      const c: GspCircle = {
        id,
        kind: 'circle',
        circleMode: 'centerEdge',
        centerId,
        edgeId,
        color: sanitizeGeoColor(cir?.color),
        strokeStyle,
        strokeWidth: 2,
        ...(cir?.hidden ? { hidden: true } : {}),
      };
      objects.push(c);
    } else {
      const rPx = clampCoord(cir?.radiusPx, 25, 220, 110);
      curveIds.add(id);
      const c: GspCircle = {
        id,
        kind: 'circle',
        circleMode: 'fixedRadius',
        centerId,
        radiusPx: rPx,
        color: sanitizeGeoColor(cir?.color),
        strokeStyle,
        strokeWidth: 2,
        ...(cir?.hidden ? { hidden: true } : {}),
      };
      objects.push(c);
    }
  }

  // 4. Linears (multi-pass so perpendicular/parallel can reference earlier linears)
  const rawLinears = Array.isArray(plan.linears) ? plan.linears.slice(0, 32) : [];

  // Helper: if angleBisector gets a linearId in p1Id/p3Id, extract its non-vertex endpoint
  const resolveBisectorArmPoint = (rawArmId: string, vertexId: string): string => {
    const clean = String(rawArmId || '').trim();
    if (pointIds.has(clean) && clean !== vertexId) return clean;
    const linObj = objects.find((o): o is GspLinear => o.kind === 'linear' && o.id === clean);
    if (
      linObj &&
      (linObj.linearMode === 'segment' || linObj.linearMode === 'ray' || linObj.linearMode === 'line')
    ) {
      if (linObj.p1Id === vertexId && linObj.p2Id !== vertexId) return linObj.p2Id;
      if (linObj.p2Id === vertexId && linObj.p1Id !== vertexId) return linObj.p1Id;
    }
    return '';
  };

  for (let pass = 0; pass < 3; pass++) {
    for (const lin of rawLinears) {
      const id = String(lin?.id || '').trim();
      if (!id || linearIds.has(id)) continue;
      const mode = String(lin?.mode || 'segment').trim();
      const color = sanitizeGeoColor(lin?.color);
      const strokeStyle = lin?.strokeStyle === 'dashed' ? 'dashed' : 'solid';
      const label = lin?.label ? String(lin.label).trim().slice(0, 8) : undefined;
      const hiddenFlag = lin?.hidden ? { hidden: true } : {};

      const rawLenPx = Number(lin?.lengthPx);
      const rayLengthFlag =
        (mode === 'ray' || mode === 'angleBisector') &&
        Number.isFinite(rawLenPx) &&
        rawLenPx >= 30
          ? { lengthPx: clampCoord(rawLenPx, 30, 760, 200) }
          : {};

      if (mode === 'segment' || mode === 'ray' || mode === 'line') {
        const p1Id = String(lin?.p1Id || '').trim();
        const p2Id = String(lin?.p2Id || '').trim();
        if (!pointIds.has(p1Id) || !pointIds.has(p2Id) || p1Id === p2Id) continue;
        linearIds.add(id);
        curveIds.add(id);
        const obj: GspLinear = {
          id,
          kind: 'linear',
          linearMode: mode,
          p1Id,
          p2Id,
          ...(mode === 'ray' ? rayLengthFlag : {}),
          color,
          strokeStyle,
          strokeWidth: 2,
          label,
          ...hiddenFlag,
        };
        objects.push(obj);
      } else if (mode === 'perpendicular' || mode === 'parallel') {
        const pointId = String(lin?.pointId || '').trim();
        const refLinearId = String(lin?.refLinearId || '').trim();
        if (!pointIds.has(pointId) || !linearIds.has(refLinearId)) continue;
        linearIds.add(id);
        curveIds.add(id);
        const obj: GspLinear = {
          id,
          kind: 'linear',
          linearMode: mode,
          pointId,
          refLinearId,
          color,
          strokeStyle,
          strokeWidth: 1.8,
          label,
          ...hiddenFlag,
        };
        objects.push(obj);
      } else if (mode === 'perpendicularBisector') {
        const p1Id = String(lin?.p1Id || '').trim();
        const p2Id = String(lin?.p2Id || '').trim();
        if (!pointIds.has(p1Id) || !pointIds.has(p2Id) || p1Id === p2Id) continue;
        linearIds.add(id);
        curveIds.add(id);
        objects.push({
          id,
          kind: 'linear',
          linearMode: 'perpendicularBisector',
          p1Id,
          p2Id,
          color,
          strokeStyle,
          strokeWidth: 1.8,
          label,
          ...hiddenFlag,
        });
      } else if (mode === 'angleBisector') {
        const vertexId = String(lin?.vertexId || '').trim();
        if (!pointIds.has(vertexId)) continue;
        let p1Id = resolveBisectorArmPoint(String(lin?.p1Id || ''), vertexId);
        let p3Id = resolveBisectorArmPoint(String(lin?.p3Id || ''), vertexId);
        // Defensive fallback: if one arm was omitted, infer from incident segments/rays at vertexId
        if (!p1Id || !p3Id || p1Id === p3Id) {
          const incidentEndpoints = objects
            .filter(
              (o): o is Extract<GspLinear, { linearMode: 'segment' | 'ray' | 'line' }> =>
                o.kind === 'linear' &&
                (o.linearMode === 'segment' || o.linearMode === 'ray' || o.linearMode === 'line') &&
                (o.p1Id === vertexId || o.p2Id === vertexId)
            )
            .map((o) => (o.p1Id === vertexId ? o.p2Id : o.p1Id))
            .filter((ep) => ep !== p1Id && ep !== p3Id);
          if (!p1Id && incidentEndpoints.length > 0) p1Id = incidentEndpoints.shift()!;
          if ((!p3Id || p3Id === p1Id) && incidentEndpoints.length > 0) {
            p3Id = incidentEndpoints.shift()!;
          }
        }
        if (!p1Id || !p3Id || p1Id === p3Id) continue;
        linearIds.add(id);
        curveIds.add(id);
        objects.push({
          id,
          kind: 'linear',
          linearMode: 'angleBisector',
          p1Id,
          vertexId,
          p3Id,
          ...rayLengthFlag,
          color,
          strokeStyle,
          strokeWidth: 1.8,
          label,
          ...hiddenFlag,
        });
      }
    }
  }

  // Auto-repair: if segments/marks reference an undeclared point ID matching a perpendicular linear (e.g. perp_A -> A), synthesize its intersection with refLinearId
  const synthesizedIds = new Set<string>();
  const maybeSynthesizePerpFoot = (rawPid: string) => {
    const pid = String(rawPid || '').trim();
    if (!pid || pointIds.has(pid) || synthesizedIds.has(pid)) return;
    const perpMatch = objects.find(
      (o): o is Extract<GspLinear, { linearMode: 'perpendicular' | 'parallel' }> =>
        o.kind === 'linear' &&
        o.linearMode === 'perpendicular' &&
        (o.id.endsWith(`_${pid}`) ||
          o.id.endsWith(`-${pid}`) ||
          o.id.toLowerCase() === `perp${pid.toLowerCase()}`)
    );
    if (perpMatch && curveIds.has(perpMatch.id) && curveIds.has(perpMatch.refLinearId)) {
      synthesizedIds.add(pid);
      pointIds.add(pid);
      objects.push({
        id: pid,
        kind: 'point',
        pointMode: 'intersection',
        label: pid.replace(/^p[-_]/i, '').slice(0, 8),
        objAId: perpMatch.id,
        objBId: perpMatch.refLinearId,
        rootIndex: 0,
        color: '#0284C7',
      });
    }
  };
  for (const lin of rawLinears) {
    if (lin?.p1Id) maybeSynthesizePerpFoot(String(lin.p1Id));
    if (lin?.p2Id) maybeSynthesizePerpFoot(String(lin.p2Id));
  }
  for (const ang of Array.isArray(plan.angleMarks) ? plan.angleMarks : []) {
    if (ang?.p1Id) maybeSynthesizePerpFoot(String(ang.p1Id));
    if (ang?.vertexId) maybeSynthesizePerpFoot(String(ang.vertexId));
    if (ang?.p3Id) maybeSynthesizePerpFoot(String(ang.p3Id));
  }
  for (const sm of Array.isArray(plan.segmentMarks) ? plan.segmentMarks : []) {
    if (sm?.p1Id) maybeSynthesizePerpFoot(String(sm.p1Id));
    if (sm?.p2Id) maybeSynthesizePerpFoot(String(sm.p2Id));
  }
  // Re-run segment/ray/line pass once if any perpendicular foot points were synthesized
  if (synthesizedIds.size > 0) {
    for (const lin of rawLinears) {
      const id = String(lin?.id || '').trim();
      if (!id || linearIds.has(id)) continue;
      const mode = String(lin?.mode || 'segment').trim();
      if (mode === 'segment' || mode === 'ray' || mode === 'line') {
        const p1Id = String(lin?.p1Id || '').trim();
        const p2Id = String(lin?.p2Id || '').trim();
        if (!pointIds.has(p1Id) || !pointIds.has(p2Id) || p1Id === p2Id) continue;
        linearIds.add(id);
        curveIds.add(id);
        const rawLenPx = Number(lin?.lengthPx);
        const rayLengthFlag =
          mode === 'ray' && Number.isFinite(rawLenPx) && rawLenPx >= 30
            ? { lengthPx: clampCoord(rawLenPx, 30, 760, 200) }
            : {};
        objects.push({
          id,
          kind: 'linear',
          linearMode: mode,
          p1Id,
          p2Id,
          ...rayLengthFlag,
          color: sanitizeGeoColor(lin?.color),
          strokeStyle: lin?.strokeStyle === 'dashed' ? 'dashed' : 'solid',
          strokeWidth: 2,
          label: lin?.label ? String(lin.label).trim().slice(0, 8) : undefined,
          ...(lin?.hidden ? { hidden: true } : {}),
        });
      }
    }
  }

  // 5. Commit valid intersections & onLinear points
  for (const olp of validOnLinears) {
    const id = String(olp?.id || '').trim();
    const linearId = String(olp?.linearId || '').trim();
    const targetLinear = objects.find(
      (o): o is GspLinear => o.kind === 'linear' && o.id === linearId
    );
    if (!targetLinear) continue;
    const rawParam = Number(olp?.param);
    let param = 0.5;
    if (targetLinear.linearMode === 'segment') {
      param = clampCoord(rawParam, 0.04, 0.96, 0.5);
    } else if (targetLinear.linearMode === 'ray' || targetLinear.linearMode === 'angleBisector') {
      const scaled = Number.isFinite(rawParam) && rawParam > 0 && rawParam <= 1.2 ? rawParam * 320 : rawParam;
      param = clampCoord(scaled, 24, 650, 220);
    } else {
      param = clampCoord(rawParam, -450, 450, 140);
    }
    objects.push({
      id,
      kind: 'point',
      pointMode: 'onLinear',
      label: String(olp?.label || '').trim().slice(0, 8),
      linearId,
      param,
      color: sanitizeGeoColor(olp?.color || '#0284C7'),
      ...(olp?.hidden ? { hidden: true } : {}),
    });
  }

  for (const inter of validIntersections) {
    const id = String(inter?.id || '').trim();
    const objAId = String(inter?.objAId || '').trim();
    const objBId = String(inter?.objBId || '').trim();
    if (!curveIds.has(objAId) || !curveIds.has(objBId)) continue;
    if (objAId === objBId) {
      const targetLinear = objects.find(
        (o): o is GspLinear => o.kind === 'linear' && o.id === objAId
      );
      if (!targetLinear) continue;
      const defaultParam =
        targetLinear.linearMode === 'segment'
          ? 0.5
          : targetLinear.linearMode === 'ray' || targetLinear.linearMode === 'angleBisector'
          ? 240
          : 140;
      objects.push({
        id,
        kind: 'point',
        pointMode: 'onLinear',
        label: String(inter?.label || '').trim().slice(0, 8),
        linearId: objAId,
        param: defaultParam,
        color: sanitizeGeoColor(inter?.color || '#0284C7'),
        ...(inter?.hidden ? { hidden: true } : {}),
      });
      continue;
    }
    objects.push({
      id,
      kind: 'point',
      pointMode: 'intersection',
      label: String(inter?.label || '').trim().slice(0, 8),
      objAId,
      objBId,
      rootIndex: inter?.rootIndex === 1 ? 1 : 0,
      color: sanitizeGeoColor(inter?.color || '#0284C7'),
      ...(inter?.hidden ? { hidden: true } : {}),
    });
  }

  // 6. Polygons (inserted before lines visually in render order, or placed at start)
  const polyObjs: GspPolygon[] = [];
  for (const poly of Array.isArray(plan.polygons) ? plan.polygons.slice(0, 6) : []) {
    const pids = (Array.isArray(poly?.pointIds) ? poly.pointIds : [])
      .map((x) => String(x).trim())
      .filter((x) => pointIds.has(x));
    if (pids.length >= 3) {
      polyObjs.push({
        id: `poly-${polyObjs.length + 1}`,
        kind: 'polygon',
        pointIds: pids,
        fillColor: 'rgba(2, 132, 199, 0.06)',
      });
    }
  }

  // 7. Angle marks & Right-angle marks
  for (const ang of Array.isArray(plan.angleMarks) ? plan.angleMarks.slice(0, 16) : []) {
    const p1Id = String(ang?.p1Id || '').trim();
    const vertexId = String(ang?.vertexId || '').trim();
    const p3Id = String(ang?.p3Id || '').trim();
    if (!pointIds.has(p1Id) || !pointIds.has(vertexId) || !pointIds.has(p3Id)) continue;
    if (p1Id === vertexId || p3Id === vertexId || p1Id === p3Id) continue;
    const isRight = Boolean(ang?.isRightAngle);
    const rawArc = Number(ang?.arcCount);
    const arcCount: 1 | 2 | 3 = rawArc === 2 ? 2 : rawArc === 3 ? 3 : 1;
    const rawTick = Number(ang?.tickCount);
    const tickCount: 0 | 1 | 2 = rawTick === 1 ? 1 : rawTick === 2 ? 2 : 0;
    const label =
      typeof ang?.label === 'string' && ang.label.trim()
        ? ang.label.trim().slice(0, 8)
        : undefined;
    const mark: GspAngleMark = {
      id: `ang-${objects.length + 1}`,
      kind: 'angleMark',
      p1Id,
      vertexId,
      p3Id,
      isRightAngle: isRight,
      showDegrees: Boolean(ang?.showDegrees && !isRight),
      ...(!isRight ? { arcCount, tickCount } : {}),
      ...(label ? { label } : {}),
      color: sanitizeGeoColor(ang?.color || '#0284C7'),
    };
    objects.push(mark);
  }

  // 7b. Equal-segment tick marks
  for (const sm of Array.isArray(plan.segmentMarks) ? plan.segmentMarks.slice(0, 16) : []) {
    const p1Id = String(sm?.p1Id || '').trim();
    const p2Id = String(sm?.p2Id || '').trim();
    if (!pointIds.has(p1Id) || !pointIds.has(p2Id) || p1Id === p2Id) continue;
    const rawTick = Number(sm?.tickCount);
    const tickCount: 1 | 2 | 3 = rawTick === 2 ? 2 : rawTick === 3 ? 3 : 1;
    const mark: GspSegmentMark = {
      id: `smark-${objects.length + 1}`,
      kind: 'segmentMark',
      p1Id,
      p2Id,
      tickCount,
      color: sanitizeGeoColor(sm?.color || '#0F172A'),
    };
    objects.push(mark);
  }

  // 8. Text Labels
  for (const tl of Array.isArray(plan.textLabels) ? plan.textLabels.slice(0, 12) : []) {
    const text = String(tl?.text || '').trim().slice(0, 40);
    if (!text) continue;
    const labelObj: GspTextLabel = {
      id: `txt-${objects.length + 1}`,
      kind: 'textLabel',
      x: clampCoord(tl?.x, 30, GSP_CANVAS_WIDTH - 60, 100),
      y: clampCoord(tl?.y, 30, GSP_CANVAS_HEIGHT - 30, 60),
      text,
      color: sanitizeGeoColor(tl?.color),
    };
    objects.push(labelObj);
  }

  const doc: GspDocument = {
    version: 1,
    width: GSP_CANVAS_WIDTH,
    height: GSP_CANVAS_HEIGHT,
    showGrid: true,
    snapToGrid: false,
    objects: [...polyObjs, ...objects],
  };

  // 9. Sanity guard: in 2D plane geometry, reject clearly impossible right-angle marks (e.g. |deg - 90| > 28)
  const isLikely3D = /\b(chóp|lăng trụ|hình hộp|lập phương|tứ diện|không gian|3d)\b/i.test(
    `${plan.summary || ''} ${(Array.isArray(plan.textLabels) ? plan.textLabels : [])
      .map((t) => String(t?.text || ''))
      .join(' ')}`
  );
  if (!isLikely3D) {
    const evaluated = evaluateSketch(doc);
    doc.objects = doc.objects.filter((obj) => {
      if (obj.kind !== 'angleMark' || !obj.isRightAngle) return true;
      const p1 = evaluated.points[obj.p1Id];
      const v = evaluated.points[obj.vertexId];
      const p3 = evaluated.points[obj.p3Id];
      if (!p1 || !v || !p3) return true;
      const deg = computeAngleDegrees(p1, v, p3);
      if (deg !== null && Math.abs(deg - 90) > 28) {
        return false;
      }
      return true;
    });
  }

  let finalDoc: GspDocument = doc;
  const rawDims = Array.isArray(plan.givenDimensions) ? plan.givenDimensions.slice(0, 16) : [];
  if (rawDims.length > 0) {
    const ptIdByLabel = new Map<string, string>();
    for (const o of finalDoc.objects) {
      if (o.kind === 'point' && o.label) {
        ptIdByLabel.set(o.label.trim(), o.id);
      }
    }
    const resolvePt = (raw?: string): string => {
      const k = String(raw || '').trim();
      if (!k) return '';
      if (pointIds.has(k)) return k;
      if (ptIdByLabel.has(k)) return ptIdByLabel.get(k)!;
      const stripped = k.replace(/^p[-_]/i, '');
      return stripped && ptIdByLabel.has(stripped) ? ptIdByLabel.get(stripped)! : '';
    };

    const constraints: GspDimensionConstraint[] = [];
    for (const dim of rawDims) {
      const lenCm = Number(dim?.lengthCm);
      if (!Number.isFinite(lenCm) || lenCm < 0.2 || lenCm > 35) continue;
      if (dim?.kind === 'circle') {
        const rawCir = String(dim?.circleId || '').trim();
        const cirObj = finalDoc.objects.find(
          (o): o is GspCircle =>
            o.kind === 'circle' &&
            (o.id === rawCir ||
              (rawCir !== '' && o.centerId === resolvePt(rawCir.replace(/^c[-_]/i, ''))))
        );
        if (cirObj) {
          constraints.push({ kind: 'circle', circleId: cirObj.id, targetCm: lenCm });
        }
      } else {
        const p1Id = resolvePt(dim?.p1Id);
        const p2Id = resolvePt(dim?.p2Id);
        if (p1Id && p2Id && p1Id !== p2Id) {
          constraints.push({
            kind: 'segment',
            p1Id,
            p2Id,
            targetCm: lenCm,
            showOnCanvas: Boolean(dim?.showLabel),
          });
        }
      }
    }

    if (constraints.length > 0) {
      // Remove redundant plain numeric/cm textLabels that would collide with calibrated lengthMeasure pills
      const shownCmValues = constraints
        .filter((c): c is Extract<GspDimensionConstraint, { kind: 'segment' }> => c.kind === 'segment' && Boolean(c.showOnCanvas))
        .map((c) => c.targetCm);
      if (shownCmValues.length > 0) {
        finalDoc = {
          ...finalDoc,
          objects: finalDoc.objects.filter((obj) => {
            if (obj.kind !== 'textLabel') return true;
            const m = obj.text.trim().match(/^(\d+(?:[.,]\d+)?)\s*(?:cm)?$/i);
            if (!m) return true;
            const val = Number(m[1].replace(',', '.'));
            return !shownCmValues.some((t) => Math.abs(t - val) < 0.05);
          }),
        };
      }

      finalDoc = calibrateGspDimensions(finalDoc, constraints, {
        mode: 'auto',
        addLengthMeasures: true,
      });
    }
  }

  return {
    doc: finalDoc,
    summary:
      String(plan.summary || '').trim() ||
      'Đã dựng hình học theo nội dung đề bài trên bảng Geometer’s Sketchpad.',
  };
}

function sanitizeIncomingGspDoc(rawDoc: unknown): GspDocument | null {
  if (!rawDoc || typeof rawDoc !== 'object') return null;
  const candidate = rawDoc as Partial<GspDocument>;
  if (!Array.isArray(candidate.objects) || candidate.objects.length === 0) return null;
  return {
    version: 1,
    width: GSP_CANVAS_WIDTH,
    height: GSP_CANVAS_HEIGHT,
    showGrid: typeof candidate.showGrid === 'boolean' ? candidate.showGrid : true,
    snapToGrid: Boolean(candidate.snapToGrid),
    objects: candidate.objects.slice(0, 180),
  };
}

function summarizeGspDocForAi(doc: GspDocument): string {
  const evaluated = evaluateSketch(doc);
  const labelById = new Map<string, string>();
  const pointLines: string[] = [];

  for (const obj of doc.objects) {
    if (obj.kind === 'point') {
      const pos = evaluated.points[obj.id];
      const lbl = obj.label || '';
      if (lbl) labelById.set(obj.id, lbl);
      if (pos) {
        pointLines.push(
          `- Point id="${obj.id}", label="${lbl}", pos=(${Math.round(pos.x)}, ${Math.round(pos.y)})${obj.hidden ? ' [hidden]' : ''}`
        );
      }
    }
  }

  const linearLines: string[] = [];
  for (const obj of doc.objects) {
    if (obj.kind !== 'linear') continue;
    const tag = obj.hidden ? ' [hidden]' : '';
    const lblTag = obj.label ? `, label="${obj.label}"` : '';
    if (obj.linearMode === 'segment' || obj.linearMode === 'ray' || obj.linearMode === 'line') {
      const l1 = labelById.get(obj.p1Id) || obj.p1Id;
      const l2 = labelById.get(obj.p2Id) || obj.p2Id;
      linearLines.push(
        `- Linear id="${obj.id}", mode="${obj.linearMode}", p1Id="${obj.p1Id}"(${l1}), p2Id="${obj.p2Id}"(${l2})${lblTag}${tag}`
      );
    } else if (obj.linearMode === 'perpendicular' || obj.linearMode === 'parallel') {
      const lp = labelById.get(obj.pointId) || obj.pointId;
      linearLines.push(
        `- Linear id="${obj.id}", mode="${obj.linearMode}", pointId="${obj.pointId}"(${lp}), refLinearId="${obj.refLinearId}"${lblTag}${tag}`
      );
    } else if (obj.linearMode === 'perpendicularBisector') {
      const l1 = labelById.get(obj.p1Id) || obj.p1Id;
      const l2 = labelById.get(obj.p2Id) || obj.p2Id;
      linearLines.push(
        `- Linear id="${obj.id}", mode="perpendicularBisector", p1Id="${obj.p1Id}"(${l1}), p2Id="${obj.p2Id}"(${l2})${lblTag}${tag}`
      );
    } else if (obj.linearMode === 'angleBisector') {
      const l1 = labelById.get(obj.p1Id) || obj.p1Id;
      const lv = labelById.get(obj.vertexId) || obj.vertexId;
      const l3 = labelById.get(obj.p3Id) || obj.p3Id;
      linearLines.push(
        `- Linear id="${obj.id}", mode="angleBisector", p1Id="${obj.p1Id}"(${l1}), vertexId="${obj.vertexId}"(${lv}), p3Id="${obj.p3Id}"(${l3})${lblTag}${tag}`
      );
    }
  }

  const circleLines: string[] = [];
  for (const obj of doc.objects) {
    if (obj.kind !== 'circle') continue;
    const cir = evaluated.circles[obj.id];
    const cl = labelById.get(obj.centerId) || obj.centerId;
    circleLines.push(
      `- Circle id="${obj.id}", centerId="${obj.centerId}"(${cl}), radius=${cir && cir.valid ? Math.round(cir.radius) : '?'}`
    );
  }

  const markLines: string[] = [];
  for (const obj of doc.objects) {
    if (obj.kind === 'angleMark') {
      const l1 = labelById.get(obj.p1Id) || obj.p1Id;
      const lv = labelById.get(obj.vertexId) || obj.vertexId;
      const l3 = labelById.get(obj.p3Id) || obj.p3Id;
      markLines.push(
        `- AngleMark vertex=${lv} (${l1}-${lv}-${l3}), right=${obj.isRightAngle}, arcs=${obj.arcCount ?? 1}, ticks=${obj.tickCount ?? 0}${obj.label ? `, label="${obj.label}"` : ''}`
      );
    } else if (obj.kind === 'segmentMark') {
      const l1 = labelById.get(obj.p1Id) || obj.p1Id;
      const l2 = labelById.get(obj.p2Id) || obj.p2Id;
      markLines.push(`- SegmentMark ${l1}-${l2}, ticks=${obj.tickCount}`);
    }
  }

  return [
    'CÁC ĐỐI TƯỢNG ĐANG CÓ TRÊN HÌNH HIỆN TẠI (canvas 860x520):',
    pointLines.length > 0 ? `Points:\n${pointLines.join('\n')}` : 'Points: (trống)',
    linearLines.length > 0 ? `Linears:\n${linearLines.join('\n')}` : 'Linears: (trống)',
    circleLines.length > 0 ? `Circles:\n${circleLines.join('\n')}` : 'Circles: (trống)',
    ...(markLines.length > 0 ? [`Marks:\n${markLines.join('\n')}`] : []),
  ].join('\n');
}

function makeUniqueGeoId(baseId: string, usedIds: Set<string>): string {
  const cleanBase = baseId.replace(/[^a-zA-Z0-9_-]/g, '') || 'obj';
  if (!usedIds.has(cleanBase)) {
    usedIds.add(cleanBase);
    return cleanBase;
  }
  let idx = 2;
  while (usedIds.has(`${cleanBase}-${idx}`)) idx++;
  const finalId = `${cleanBase}-${idx}`;
  usedIds.add(finalId);
  return finalId;
}

function mergeAiGeometryPlanIntoGspDoc(
  baseDoc: GspDocument | null | undefined,
  plan: RawAiGeometryPlan
): {
  doc: GspDocument;
  summary: string;
  addedCount: number;
} {
  if (!baseDoc || baseDoc.objects.length === 0) {
    const fresh = compileAiGeometryPlanToGspDoc(plan);
    return {
      doc: fresh.doc,
      summary: fresh.summary,
      addedCount: fresh.doc.objects.length,
    };
  }

  const stepTag = `s${Date.now().toString(36).slice(-4)}`;
  const evaluatedBase = evaluateSketch(baseDoc);
  const existingObjects = [...baseDoc.objects];
  const existingPolys: GspPolygon[] = [];
  const otherExisting: GspObject[] = [];
  for (const o of existingObjects) {
    if (o.kind === 'polygon') existingPolys.push(o);
    else otherExisting.push(o);
  }

  const usedIds = new Set<string>(existingObjects.map((o) => o.id));
  const existingPointIds = new Set<string>();
  const existingPointByLabel = new Map<string, string>();
  const existingPointCoords: Array<{ id: string; label: string; x: number; y: number }> = [];

  const existingLinearIds = new Set<string>();
  const existingLinearByLabel = new Map<string, string>();
  const existingLinearByEndpoints = new Map<string, string>();

  const existingCircleIds = new Set<string>();
  const existingCurveIds = new Set<string>();

  for (const o of existingObjects) {
    if (o.kind === 'point') {
      existingPointIds.add(o.id);
      if (o.label) existingPointByLabel.set(o.label.trim(), o.id);
      const pos = evaluatedBase.points[o.id];
      if (pos) existingPointCoords.push({ id: o.id, label: o.label || '', x: pos.x, y: pos.y });
    } else if (o.kind === 'linear') {
      existingLinearIds.add(o.id);
      existingCurveIds.add(o.id);
      if (o.label) existingLinearByLabel.set(o.label.trim(), o.id);
      if (o.linearMode === 'segment' || o.linearMode === 'ray' || o.linearMode === 'line') {
        const pairKey =
          o.linearMode === 'ray'
            ? `ray:${o.p1Id}->${o.p2Id}`
            : [o.p1Id, o.p2Id].sort().join('|');
        existingLinearByEndpoints.set(pairKey, o.id);
      }
    } else if (o.kind === 'circle') {
      existingCircleIds.add(o.id);
      existingCurveIds.add(o.id);
    }
  }

  const pointMap = new Map<string, string>();
  const linearMap = new Map<string, string>();
  const curveMap = new Map<string, string>();

  const resolvePointId = (raw?: string): string => {
    const key = String(raw || '').trim();
    if (!key) return '';
    if (pointMap.has(key)) return pointMap.get(key)!;
    if (existingPointIds.has(key)) return key;
    if (existingPointByLabel.has(key)) return existingPointByLabel.get(key)!;
    const stripped = key.replace(/^p[-_]/i, '');
    if (stripped && existingPointByLabel.has(stripped)) {
      return existingPointByLabel.get(stripped)!;
    }
    return '';
  };

  const resolveLinearId = (raw?: string): string => {
    const key = String(raw || '').trim();
    if (!key) return '';
    if (linearMap.has(key)) return linearMap.get(key)!;
    if (existingLinearIds.has(key)) return key;
    if (existingLinearByLabel.has(key)) return existingLinearByLabel.get(key)!;
    const pairMatch = key.replace(/^l[-_]/i, '');
    if (pairMatch.length === 2) {
      const p1 = resolvePointId(pairMatch[0]);
      const p2 = resolvePointId(pairMatch[1]);
      if (p1 && p2) {
        const pairKey = [p1, p2].sort().join('|');
        if (existingLinearByEndpoints.has(pairKey)) {
          return existingLinearByEndpoints.get(pairKey)!;
        }
      }
    }
    return '';
  };

  const resolveCurveId = (raw?: string): string => {
    const key = String(raw || '').trim();
    if (!key) return '';
    if (curveMap.has(key)) return curveMap.get(key)!;
    const lId = resolveLinearId(key);
    if (lId) return lId;
    if (existingCircleIds.has(key)) return key;
    const centerLabel = key.replace(/^c[-_]/i, '');
    const cPt = resolvePointId(centerLabel);
    if (cPt) {
      const matchCircle = existingObjects.find(
        (o): o is GspCircle => o.kind === 'circle' && o.centerId === cPt
      );
      if (matchCircle) return matchCircle.id;
    }
    return '';
  };

  const addedObjects: GspObject[] = [];
  const addedPolys: GspPolygon[] = [];

  // 1. Free points (reuse existing points matching ID, label, or exact coords)
  for (const fp of Array.isArray(plan.freePoints) ? plan.freePoints.slice(0, 24) : []) {
    const rawId = String(fp?.id || '').trim();
    if (!rawId) continue;
    const label = String(fp?.label || '').trim().slice(0, 8);

    const byExistingIdOrLabel = resolvePointId(rawId) || (label ? existingPointByLabel.get(label) || '' : '');
    if (byExistingIdOrLabel) {
      pointMap.set(rawId, byExistingIdOrLabel);
      continue;
    }

    const px = clampCoord(fp?.x, 50, GSP_CANVAS_WIDTH - 50, GSP_CANVAS_WIDTH / 2);
    const py = clampCoord(fp?.y, 45, GSP_CANVAS_HEIGHT - 45, GSP_CANVAS_HEIGHT / 2);
    const nearExisting = existingPointCoords.find(
      (ep) => Math.hypot(ep.x - px, ep.y - py) <= 6 && (!label || !ep.label || ep.label === label)
    );
    if (nearExisting) {
      pointMap.set(rawId, nearExisting.id);
      continue;
    }

    const newId = makeUniqueGeoId(`${stepTag}-${rawId}`, usedIds);
    pointMap.set(rawId, newId);
    if (label && !existingPointByLabel.has(label)) {
      existingPointByLabel.set(label, newId);
    }
    existingPointCoords.push({ id: newId, label, x: px, y: py });
    addedObjects.push({
      id: newId,
      kind: 'point',
      pointMode: 'free',
      label,
      x: px,
      y: py,
      color: sanitizeGeoColor(fp?.color),
      ...(fp?.hidden ? { hidden: true } : {}),
    });
  }

  // 2. Midpoints
  for (const mp of Array.isArray(plan.midpoints) ? plan.midpoints.slice(0, 12) : []) {
    const rawId = String(mp?.id || '').trim();
    const p1Id = resolvePointId(mp?.p1Id);
    const p2Id = resolvePointId(mp?.p2Id);
    if (!rawId || !p1Id || !p2Id) continue;

    const existingMid = existingObjects.find(
      (o): o is Extract<GspPoint, { pointMode: 'midpoint' }> =>
        o.kind === 'point' &&
        o.pointMode === 'midpoint' &&
        ((o.p1Id === p1Id && o.p2Id === p2Id) || (o.p1Id === p2Id && o.p2Id === p1Id))
    );
    if (existingMid) {
      pointMap.set(rawId, existingMid.id);
      continue;
    }

    const label = String(mp?.label || 'M').trim().slice(0, 8);
    const newId = makeUniqueGeoId(`${stepTag}-${rawId}`, usedIds);
    pointMap.set(rawId, newId);
    if (label && !existingPointByLabel.has(label)) {
      existingPointByLabel.set(label, newId);
    }
    addedObjects.push({
      id: newId,
      kind: 'point',
      pointMode: 'midpoint',
      label,
      p1Id,
      p2Id,
      color: sanitizeGeoColor(mp?.color || '#0284C7'),
    });
  }

  // Reserve intersection & onLinear point IDs so linears/circles/polygons/marks can reference them
  const rawIntersections = Array.isArray(plan.intersections)
    ? plan.intersections.slice(0, 12)
    : [];
  const plannedIntersections: Array<{
    rawId: string;
    newId: string;
    label: string;
    objAId: string;
    objBId: string;
    rootIndex: 0 | 1;
    color: string;
    hidden?: boolean;
  }> = [];
  for (const inter of rawIntersections) {
    const rawId = String(inter?.id || '').trim();
    if (!rawId) continue;
    const existingByLabel = inter?.label ? existingPointByLabel.get(String(inter.label).trim()) : '';
    if (resolvePointId(rawId) || existingByLabel) {
      pointMap.set(rawId, resolvePointId(rawId) || existingByLabel!);
      continue;
    }
    const newId = makeUniqueGeoId(`${stepTag}-${rawId}`, usedIds);
    const label = String(inter?.label || '').trim().slice(0, 8);
    pointMap.set(rawId, newId);
    if (label && !existingPointByLabel.has(label)) {
      existingPointByLabel.set(label, newId);
    }
    plannedIntersections.push({
      rawId,
      newId,
      label,
      objAId: String(inter?.objAId || '').trim(),
      objBId: String(inter?.objBId || '').trim(),
      rootIndex: inter?.rootIndex === 1 ? 1 : 0,
      color: sanitizeGeoColor(inter?.color || '#0284C7'),
      hidden: Boolean(inter?.hidden),
    });
  }

  const rawOnLinears = Array.isArray(plan.onLinearPoints)
    ? plan.onLinearPoints.slice(0, 12)
    : [];
  const plannedOnLinears: Array<{
    rawId: string;
    newId: string;
    label: string;
    linearId: string;
    param: number;
    color: string;
    hidden?: boolean;
  }> = [];
  for (const olp of rawOnLinears) {
    const rawId = String(olp?.id || '').trim();
    if (!rawId) continue;
    const existingByLabel = olp?.label ? existingPointByLabel.get(String(olp.label).trim()) : '';
    if (resolvePointId(rawId) || existingByLabel) {
      pointMap.set(rawId, resolvePointId(rawId) || existingByLabel!);
      continue;
    }
    const newId = makeUniqueGeoId(`${stepTag}-${rawId}`, usedIds);
    const label = String(olp?.label || '').trim().slice(0, 8);
    pointMap.set(rawId, newId);
    if (label && !existingPointByLabel.has(label)) {
      existingPointByLabel.set(label, newId);
    }
    plannedOnLinears.push({
      rawId,
      newId,
      label,
      linearId: String(olp?.linearId || '').trim(),
      param: Number(olp?.param),
      color: sanitizeGeoColor(olp?.color || '#0284C7'),
      hidden: Boolean(olp?.hidden),
    });
  }

  // 3. Circles
  for (const cir of Array.isArray(plan.circles) ? plan.circles.slice(0, 8) : []) {
    const rawId = String(cir?.id || '').trim();
    const centerId = resolvePointId(cir?.centerId);
    if (!rawId || !centerId) continue;
    const strokeStyle = cir?.strokeStyle === 'dashed' ? 'dashed' : 'solid';
    const edgeId = resolvePointId(cir?.edgeId);

    const dupCircle = existingObjects.find(
      (o): o is GspCircle =>
        o.kind === 'circle' &&
        o.centerId === centerId &&
        (o.circleMode === 'centerEdge' && edgeId
          ? o.edgeId === edgeId
          : o.circleMode === 'fixedRadius' && !edgeId
          ? Math.abs(o.radiusPx - clampCoord(cir?.radiusPx, 25, 220, 110)) <= 4
          : false)
    );
    if (dupCircle) {
      curveMap.set(rawId, dupCircle.id);
      continue;
    }

    const newId = makeUniqueGeoId(`${stepTag}-${rawId}`, usedIds);
    curveMap.set(rawId, newId);
    if (edgeId) {
      addedObjects.push({
        id: newId,
        kind: 'circle',
        circleMode: 'centerEdge',
        centerId,
        edgeId,
        color: sanitizeGeoColor(cir?.color),
        strokeStyle,
        strokeWidth: 2,
        ...(cir?.hidden ? { hidden: true } : {}),
      });
    } else {
      addedObjects.push({
        id: newId,
        kind: 'circle',
        circleMode: 'fixedRadius',
        centerId,
        radiusPx: clampCoord(cir?.radiusPx, 25, 220, 110),
        color: sanitizeGeoColor(cir?.color),
        strokeStyle,
        strokeWidth: 2,
        ...(cir?.hidden ? { hidden: true } : {}),
      });
    }
  }

  // 4. Linears (multi-pass)
  const rawLinears = Array.isArray(plan.linears) ? plan.linears.slice(0, 32) : [];
  const handledRawLinearIds = new Set<string>();
  const allCurrentLinears = (): GspLinear[] =>
    [...otherExisting, ...addedObjects].filter((o): o is GspLinear => o.kind === 'linear');

  for (let pass = 0; pass < 3; pass++) {
    for (const lin of rawLinears) {
      const rawId = String(lin?.id || '').trim();
      if (!rawId || handledRawLinearIds.has(rawId)) continue;
      const mode = String(lin?.mode || 'segment').trim();
      const color = sanitizeGeoColor(lin?.color);
      const strokeStyle = lin?.strokeStyle === 'dashed' ? 'dashed' : 'solid';
      const label = lin?.label ? String(lin.label).trim().slice(0, 8) : undefined;
      const hiddenFlag = lin?.hidden ? { hidden: true } : {};

      const rawLenPx = Number(lin?.lengthPx);
      const rayLengthFlag =
        (mode === 'ray' || mode === 'angleBisector') &&
        Number.isFinite(rawLenPx) &&
        rawLenPx >= 30
          ? { lengthPx: clampCoord(rawLenPx, 30, 760, 200) }
          : {};

      if (mode === 'segment' || mode === 'ray' || mode === 'line') {
        const p1Id = resolvePointId(lin?.p1Id);
        const p2Id = resolvePointId(lin?.p2Id);
        if (!p1Id || !p2Id || p1Id === p2Id) continue;

        const dup = allCurrentLinears().find(
          (o) =>
            o.linearMode === mode &&
            (mode === 'ray'
              ? o.p1Id === p1Id && o.p2Id === p2Id
              : (o.p1Id === p1Id && o.p2Id === p2Id) || (o.p1Id === p2Id && o.p2Id === p1Id))
        );
        handledRawLinearIds.add(rawId);
        if (dup) {
          linearMap.set(rawId, dup.id);
          curveMap.set(rawId, dup.id);
          continue;
        }
        const newId = makeUniqueGeoId(`${stepTag}-${rawId}`, usedIds);
        linearMap.set(rawId, newId);
        curveMap.set(rawId, newId);
        addedObjects.push({
          id: newId,
          kind: 'linear',
          linearMode: mode,
          p1Id,
          p2Id,
          ...(mode === 'ray' ? rayLengthFlag : {}),
          color,
          strokeStyle,
          strokeWidth: 2,
          label,
          ...hiddenFlag,
        });
      } else if (mode === 'perpendicular' || mode === 'parallel') {
        const pointId = resolvePointId(lin?.pointId);
        const refLinearId = resolveLinearId(lin?.refLinearId);
        if (!pointId || !refLinearId) continue;

        const dup = allCurrentLinears().find(
          (o) =>
            o.linearMode === mode && o.pointId === pointId && o.refLinearId === refLinearId
        );
        handledRawLinearIds.add(rawId);
        if (dup) {
          linearMap.set(rawId, dup.id);
          curveMap.set(rawId, dup.id);
          continue;
        }
        const newId = makeUniqueGeoId(`${stepTag}-${rawId}`, usedIds);
        linearMap.set(rawId, newId);
        curveMap.set(rawId, newId);
        addedObjects.push({
          id: newId,
          kind: 'linear',
          linearMode: mode,
          pointId,
          refLinearId,
          color,
          strokeStyle,
          strokeWidth: 1.8,
          label,
          ...hiddenFlag,
        });
      } else if (mode === 'perpendicularBisector') {
        const p1Id = resolvePointId(lin?.p1Id);
        const p2Id = resolvePointId(lin?.p2Id);
        if (!p1Id || !p2Id || p1Id === p2Id) continue;
        handledRawLinearIds.add(rawId);
        const dup = allCurrentLinears().find(
          (o) =>
            o.linearMode === 'perpendicularBisector' &&
            ((o.p1Id === p1Id && o.p2Id === p2Id) || (o.p1Id === p2Id && o.p2Id === p1Id))
        );
        if (dup) {
          linearMap.set(rawId, dup.id);
          curveMap.set(rawId, dup.id);
          continue;
        }
        const newId = makeUniqueGeoId(`${stepTag}-${rawId}`, usedIds);
        linearMap.set(rawId, newId);
        curveMap.set(rawId, newId);
        addedObjects.push({
          id: newId,
          kind: 'linear',
          linearMode: 'perpendicularBisector',
          p1Id,
          p2Id,
          color,
          strokeStyle,
          strokeWidth: 1.8,
          label,
          ...hiddenFlag,
        });
      } else if (mode === 'angleBisector') {
        const p1Id = resolvePointId(lin?.p1Id);
        const vertexId = resolvePointId(lin?.vertexId);
        const p3Id = resolvePointId(lin?.p3Id);
        if (!p1Id || !vertexId || !p3Id) continue;
        handledRawLinearIds.add(rawId);
        const newId = makeUniqueGeoId(`${stepTag}-${rawId}`, usedIds);
        linearMap.set(rawId, newId);
        curveMap.set(rawId, newId);
        addedObjects.push({
          id: newId,
          kind: 'linear',
          linearMode: 'angleBisector',
          p1Id,
          vertexId,
          p3Id,
          ...rayLengthFlag,
          color,
          strokeStyle,
          strokeWidth: 1.8,
          label,
          ...hiddenFlag,
        });
      }
    }
  }

  // 5. Commit valid onLinearPoints & intersections
  const committedLinears = allCurrentLinears();
  for (const olp of plannedOnLinears) {
    const linearId = resolveLinearId(olp.linearId);
    const targetLinear = committedLinears.find((o) => o.id === linearId);
    if (!targetLinear) continue;
    let param = 0.5;
    if (targetLinear.linearMode === 'segment') {
      param = clampCoord(olp.param, 0.04, 0.96, 0.5);
    } else if (targetLinear.linearMode === 'ray' || targetLinear.linearMode === 'angleBisector') {
      const scaled = Number.isFinite(olp.param) && olp.param > 0 && olp.param <= 1.2 ? olp.param * 320 : olp.param;
      param = clampCoord(scaled, 24, 650, 220);
    } else {
      param = clampCoord(olp.param, -450, 450, 140);
    }
    addedObjects.push({
      id: olp.newId,
      kind: 'point',
      pointMode: 'onLinear',
      label: olp.label,
      linearId: targetLinear.id,
      param,
      color: olp.color,
      ...(olp.hidden ? { hidden: true } : {}),
    });
  }

  for (const inter of plannedIntersections) {
    const objAId = resolveCurveId(inter.objAId);
    const objBId = resolveCurveId(inter.objBId);
    if (!objAId || !objBId) continue;
    if (objAId === objBId) {
      const targetLinear = committedLinears.find((o) => o.id === objAId);
      if (!targetLinear) continue;
      const defaultParam =
        targetLinear.linearMode === 'segment'
          ? 0.5
          : targetLinear.linearMode === 'ray' || targetLinear.linearMode === 'angleBisector'
          ? 240
          : 140;
      addedObjects.push({
        id: inter.newId,
        kind: 'point',
        pointMode: 'onLinear',
        label: inter.label,
        linearId: targetLinear.id,
        param: defaultParam,
        color: inter.color,
        ...(inter.hidden ? { hidden: true } : {}),
      });
      continue;
    }
    addedObjects.push({
      id: inter.newId,
      kind: 'point',
      pointMode: 'intersection',
      label: inter.label,
      objAId,
      objBId,
      rootIndex: inter.rootIndex,
      color: inter.color,
      ...(inter.hidden ? { hidden: true } : {}),
    });
  }

  // 6. Polygons
  for (const poly of Array.isArray(plan.polygons) ? plan.polygons.slice(0, 6) : []) {
    const pids = (Array.isArray(poly?.pointIds) ? poly.pointIds : [])
      .map((x) => resolvePointId(String(x)))
      .filter(Boolean);
    if (pids.length < 3) continue;
    const sig = [...pids].sort().join('|');
    const dupPoly = existingPolys.some((ep) => [...ep.pointIds].sort().join('|') === sig);
    if (dupPoly) continue;
    addedPolys.push({
      id: makeUniqueGeoId(`${stepTag}-poly`, usedIds),
      kind: 'polygon',
      pointIds: pids,
      fillColor: 'rgba(2, 132, 199, 0.06)',
    });
  }

  // 7. Angle marks
  for (const ang of Array.isArray(plan.angleMarks) ? plan.angleMarks.slice(0, 16) : []) {
    const p1Id = resolvePointId(ang?.p1Id);
    const vertexId = resolvePointId(ang?.vertexId);
    const p3Id = resolvePointId(ang?.p3Id);
    if (!p1Id || !vertexId || !p3Id) continue;
    if (p1Id === vertexId || p3Id === vertexId || p1Id === p3Id) continue;
    const dupAngle = otherExisting.some(
      (o) =>
        o.kind === 'angleMark' &&
        o.vertexId === vertexId &&
        ((o.p1Id === p1Id && o.p3Id === p3Id) || (o.p1Id === p3Id && o.p3Id === p1Id))
    );
    if (dupAngle) continue;
    const isRight = Boolean(ang?.isRightAngle);
    const rawArc = Number(ang?.arcCount);
    const arcCount: 1 | 2 | 3 = rawArc === 2 ? 2 : rawArc === 3 ? 3 : 1;
    const rawTick = Number(ang?.tickCount);
    const tickCount: 0 | 1 | 2 = rawTick === 1 ? 1 : rawTick === 2 ? 2 : 0;
    const label =
      typeof ang?.label === 'string' && ang.label.trim()
        ? ang.label.trim().slice(0, 8)
        : undefined;
    addedObjects.push({
      id: makeUniqueGeoId(`${stepTag}-ang`, usedIds),
      kind: 'angleMark',
      p1Id,
      vertexId,
      p3Id,
      isRightAngle: isRight,
      showDegrees: Boolean(ang?.showDegrees && !isRight),
      ...(!isRight ? { arcCount, tickCount } : {}),
      ...(label ? { label } : {}),
      color: sanitizeGeoColor(ang?.color || '#0284C7'),
    });
  }

  // 7b. Equal-segment tick marks
  for (const sm of Array.isArray(plan.segmentMarks) ? plan.segmentMarks.slice(0, 16) : []) {
    const p1Id = resolvePointId(sm?.p1Id);
    const p2Id = resolvePointId(sm?.p2Id);
    if (!p1Id || !p2Id || p1Id === p2Id) continue;
    const dupSegMark = [...otherExisting, ...addedObjects].some(
      (o) =>
        o.kind === 'segmentMark' &&
        ((o.p1Id === p1Id && o.p2Id === p2Id) || (o.p1Id === p2Id && o.p2Id === p1Id))
    );
    if (dupSegMark) continue;
    const rawTick = Number(sm?.tickCount);
    const tickCount: 1 | 2 | 3 = rawTick === 2 ? 2 : rawTick === 3 ? 3 : 1;
    addedObjects.push({
      id: makeUniqueGeoId(`${stepTag}-smark`, usedIds),
      kind: 'segmentMark',
      p1Id,
      p2Id,
      tickCount,
      color: sanitizeGeoColor(sm?.color || '#0F172A'),
    });
  }

  // 8. Text Labels
  for (const tl of Array.isArray(plan.textLabels) ? plan.textLabels.slice(0, 12) : []) {
    const text = String(tl?.text || '').trim().slice(0, 40);
    if (!text) continue;
    const tx = clampCoord(tl?.x, 30, GSP_CANVAS_WIDTH - 60, 100);
    const ty = clampCoord(tl?.y, 30, GSP_CANVAS_HEIGHT - 30, 60);
    const dupLabel = otherExisting.some(
      (o) => o.kind === 'textLabel' && o.text === text && Math.hypot(o.x - tx, o.y - ty) <= 18
    );
    if (dupLabel) continue;
    addedObjects.push({
      id: makeUniqueGeoId(`${stepTag}-txt`, usedIds),
      kind: 'textLabel',
      x: tx,
      y: ty,
      text,
      color: sanitizeGeoColor(tl?.color),
    });
  }

  const mergedDoc: GspDocument = {
    version: 1,
    width: GSP_CANVAS_WIDTH,
    height: GSP_CANVAS_HEIGHT,
    showGrid: baseDoc.showGrid,
    snapToGrid: baseDoc.snapToGrid,
    objects: [...existingPolys, ...addedPolys, ...otherExisting, ...addedObjects],
  };

  const addedIds = new Set(addedObjects.map((o) => o.id));
  const isLikely3D = /\b(chóp|lăng trụ|hình hộp|lập phương|tứ diện|không gian|3d)\b/i.test(
    `${plan.summary || ''} ${(Array.isArray(plan.textLabels) ? plan.textLabels : [])
      .map((t) => String(t?.text || ''))
      .join(' ')}`
  );
  if (!isLikely3D) {
    const evaluatedMerged = evaluateSketch(mergedDoc);
    mergedDoc.objects = mergedDoc.objects.filter((obj) => {
      if (!addedIds.has(obj.id)) return true;
      if (obj.kind !== 'angleMark' || !obj.isRightAngle) return true;
      const p1 = evaluatedMerged.points[obj.p1Id];
      const v = evaluatedMerged.points[obj.vertexId];
      const p3 = evaluatedMerged.points[obj.p3Id];
      if (!p1 || !v || !p3) return true;
      const deg = computeAngleDegrees(p1, v, p3);
      if (deg !== null && Math.abs(deg - 90) > 28) {
        return false;
      }
      return true;
    });
  }

  let calibratedMergedDoc = mergedDoc;
  const rawMergeDims = Array.isArray(plan.givenDimensions) ? plan.givenDimensions.slice(0, 16) : [];
  if (rawMergeDims.length > 0) {
    const mergeConstraints: GspDimensionConstraint[] = [];
    for (const dim of rawMergeDims) {
      const lenCm = Number(dim?.lengthCm);
      if (!Number.isFinite(lenCm) || lenCm < 0.2 || lenCm > 35) continue;
      if (dim?.kind === 'circle') {
        const cid = resolveCurveId(dim?.circleId);
        const cirObj = calibratedMergedDoc.objects.find(
          (o): o is GspCircle => o.kind === 'circle' && o.id === cid
        );
        if (cirObj) {
          mergeConstraints.push({ kind: 'circle', circleId: cirObj.id, targetCm: lenCm });
        }
      } else {
        const p1Id = resolvePointId(dim?.p1Id);
        const p2Id = resolvePointId(dim?.p2Id);
        if (p1Id && p2Id && p1Id !== p2Id) {
          mergeConstraints.push({
            kind: 'segment',
            p1Id,
            p2Id,
            targetCm: lenCm,
            showOnCanvas: Boolean(dim?.showLabel),
          });
        }
      }
    }
    if (mergeConstraints.length > 0) {
      calibratedMergedDoc = calibrateGspDimensions(calibratedMergedDoc, mergeConstraints, {
        mode: 'auto',
        addLengthMeasures: true,
      });
    }
  }

  return {
    doc: calibratedMergedDoc,
    summary: String(plan.summary || '').trim() || 'Đã vẽ tiếp các đối tượng hình học theo yêu cầu.',
    addedCount: calibratedMergedDoc.objects.length - existingPolys.length - otherExisting.length,
  };
}

const GEOMETRY_CONSTRUCTION_RULES = `Quy tắc dựng hình chuẩn (canvas ${GSP_CANVAS_WIDTH}x${GSP_CANVAS_HEIGHT}, vùng đẹp x: 140..720, y: 70..450, trục y hướng xuống, tỉ lệ chuẩn 1 cm = 40 px):
1. Đặt các điểm gốc (freePoints) ở vị trí tự nhiên, tỉ lệ đẹp, đúng giả thiết hình học và đúng kích thước đã cho theo tỉ lệ 1 cm = 40 px (VD: AB = 5 cm -> khoảng cách AB = 200 px; R = 3 cm -> radiusPx = 120):
   - Tam giác cân tại A: A ở phía trên giữa (vd x=430, y=95), B trái dưới (240, 405), C phải dưới (620, 405) sao cho AB = AC thật bằng tọa độ, và thêm segmentMarks (tickCount: 1) trên AB và AC nếu có đánh dấu bằng nhau.
   - Tam giác vuông tại A: A(220, 390), B(220, 120), C(610, 390) và thêm angleMarks (isRightAngle: true) tại đỉnh A.
   - Tia phân giác Oz của góc xOy, lấy M trên Oz, kẻ MA ⊥ Ox tại A và MB ⊥ Oy tại B:
     + Đặt O, x, y tại đúng đầu mút các tia như trên hình (thường dài khoảng 220..320 px, KHÔNG kéo sát mép canvas); dựng tia l-Ox, l-Oy và l-Oz (angleBisector của x, O, y, label: "z", có thể đặt lengthPx phù hợp độ dài hai cạnh Ox, Oy).
     + Đặt điểm M bằng onLinearPoints trên l-Oz (param: 180).
     + Dựng 2 đường phụ perpendicular qua M tới l-Ox và l-Oy (hidden: true), lấy giao điểm A (với l-Ox) và B (với l-Oy) bằng intersections, rồi vẽ segment A-M và B-M!
     + Ký hiệu vuông góc đặt ĐÚNG tại đỉnh A (p1Id: O, vertexId: A, p3Id: M) và đỉnh B (p1Id: O, vertexId: B, p3Id: M) — TUYỆT ĐỐI KHÔNG đặt góc vuông tại M!
   - Với mọi tia ("ray") và tia phân giác ("angleBisector"): hệ thống vẽ tia với độ dài HỮU HẠN khớp đúng điểm định hướng p2 (hoặc lengthPx), KHÔNG vẽ dài ra vô tận đến mép khung; vì vậy hãy đặt p2 (kể cả điểm ẩn p-x, p-y) hoặc lengthPx đúng bằng chiều dài tia quan sát thấy!
   - Đường tròn (O; R) và hai tiếp tuyến AB, AC từ A ngoài đường tròn: O(540, 260), A(150, 260), đặt tiếp điểm trên đường tròn sao cho OB ⊥ AB và OC ⊥ AC, thêm angleMarks (isRightAngle: true) tại B và C.
   - Hai đường thẳng a // b bị cát tuyến c cắt tại A và B (đánh dấu góc so le trong, góc đồng vị, đối đỉnh): đặt thêm điểm phụ (hidden: true nếu không có tên) nằm về cả hai phía của A trên a, cả hai phía của B trên b, phía trên A trên c và phía dưới B trên c để mọi góc cần đánh dấu quanh A và B đều có bộ 3 điểm (p1Id, vertexId, p3Id) chính xác!
2. ĐỌC & XUẤT KÍCH THƯỚC ĐỘ DÀI CHÍNH XÁC ("givenDimensions"):
   - Nếu hình vẽ tay hoặc đề bài có ghi kích thước độ dài đoạn thẳng hoặc bán kính (VD: 5 cm, 4,5 cm, 60 mm -> 6 cm, 1 dm -> 10 cm, R = 3 cm): BẮT BUỘC khai báo đầy đủ vào mảng "givenDimensions" (kind: "segment" với p1Id, p2Id, lengthCm; hoặc kind: "circle" với circleId, lengthCm) để hệ thống hiệu chỉnh tọa độ chuẩn xác ĐÚNG BẰNG kích thước đã cho!
   - Đặt showLabel: true nếu số đo độ dài đó được viết trực tiếp trên hình vẽ tay. Không đưa số đo góc (như 60°, 45°) vào "givenDimensions".
3. Tận dụng các phép dựng động: midpoints, onLinearPoints, perpendicular, parallel, perpendicularBisector, angleBisector, intersections để hình giữ đúng tính chất khi kéo điểm.
   - MẸO DỰNG ĐOẠN VUÔNG GÓC / ĐƯỜNG CAO AH: Dùng linear "perpendicular" với hidden: true để lấy đường phụ, dùng "intersections" tìm chân đường vuông góc H (giao với cạnh BC), rồi vẽ đoạn "segment" AH nối A và H, kèm angleMarks (isRightAngle: true, vertexId: H)!
4. Đánh dấu ĐÚNG VỊ TRÍ các ký hiệu hình học (chỉ đánh dấu những gì thực sự có ký hiệu/giả thiết yêu cầu, KHÔNG tự suy diễn thêm vào đoạn/góc không đánh dấu):
   - Góc vuông giữa 2 đối tượng: angleMarks với isRightAngle: true (vertexId PHẢI là đỉnh nằm tại góc vuông — chân đường vuông góc).
   - Hai góc bằng nhau / hai góc so le trong / hai góc đồng vị / cặp 2 góc cần phân biệt: dùng angleMarks với cùng arcCount (1, 2 hoặc 3 cung) và/hoặc tickCount (0, 1 hoặc 2 gạch ngang qua cung) cho các góc bằng nhau, kèm label ("1", "2", "α"...) nếu có tên/chỉ số góc.
   - Đoạn thẳng bằng nhau: dùng segmentMarks với tickCount (1, 2 hoặc 3 gạch) ĐÚNG trên từng đoạn được đánh dấu.
5. Màu "#0F172A" cho nét chính, "#0284C7" cho đường cao/trung tuyến/phân giác/tiếp tuyến/góc vuông/cặp góc thứ nhất, "#DC2626" cho cặp góc thứ hai nếu cần phân biệt rõ, strokeStyle: "dashed" cho nét khuất hoặc nối phụ.
6. Nhãn điểm ngắn gọn (A, B, C, H, M, O...). Viết trường "summary" 1 câu ngắn tiếng Việt mô tả bước vừa vẽ.`;

const stepGeometryCache = new Map<
  string,
  { plan: RawAiGeometryPlan; summary: string }
>();

app.post('/api/ai/step-draw-geometry', async (req, res) => {
  try {
    const participant = await authenticateParticipant(req);
    if (!participant) {
      res.status(401).json({ error: 'Vui lòng đăng nhập để sử dụng vẽ hình từng bước.' });
      return;
    }

    const { instruction, currentDoc } = req.body as {
      instruction?: unknown;
      currentDoc?: unknown;
    };

    const stepText = typeof instruction === 'string' ? instruction.trim().slice(0, 600) : '';
    if (!stepText) {
      res.status(400).json({ error: 'Vui lòng nhập nội dung yêu cầu cần vẽ hoặc vẽ tiếp.' });
      return;
    }

    const baseDoc = sanitizeIncomingGspDoc(currentDoc);
    const hasExisting = Boolean(baseDoc && baseDoc.objects.length > 0);
    const existingSceneText = baseDoc ? summarizeGspDocForAi(baseDoc) : '';

    const cacheKey = crypto
      .createHash('sha256')
      .update(`${stepText}||${existingSceneText}`)
      .digest('hex');

    const cached = stepGeometryCache.get(cacheKey);
    if (cached) {
      const merged = mergeAiGeometryPlanIntoGspDoc(baseDoc, cached.plan);
      res.json({
        doc: merged.doc,
        summary: merged.summary,
        addedCount: merged.addedCount,
      });
      return;
    }

    const nowMs = Date.now();
    if (nowMs < primaryModelCooldownUntil && nowMs < fallbackModelRateLimitedUntil) {
      const waitSec = Math.max(
        5,
        Math.ceil((Math.min(primaryModelCooldownUntil, fallbackModelRateLimitedUntil) - nowMs) / 1000)
      );
      const roundedWait = Math.min(60, Math.ceil(waitSec));
      res.status(429).json({
        error: `Hệ thống AI đang chạm giới hạn lượt xử lý tạm thời (429). Vui lòng chờ khoảng ${roundedWait} giây rồi bấm "Vẽ tiếp".`,
        retryAfterSeconds: roundedWait,
      });
      return;
    }

    const ai = getGeminiClient();
    const systemInstruction = hasExisting
      ? `Bạn là trợ lý dựng hình học phẳng Geometer's Sketchpad theo TỪNG BƯỚC (Incremental Geometry Construction) cho học sinh THCS/THPT Việt Nam.
QUAN TRỌNG — HÌNH HIỆN TẠI ĐÃ CÓ CÁC ĐỐI TƯỢNG SAU:
${existingSceneText}

Nhiệm vụ của bạn: Đọc yêu cầu "vẽ tiếp" mới của học sinh và CHỈ tạo thêm các đối tượng MỚI cần bổ sung để vẽ tiếp lên hình hiện tại!
Quy tắc BẮT BUỘC khi vẽ tiếp:
1. KHÔNG xóa, KHÔNG dịch chuyển và KHÔNG tạo trùng lại các điểm/đoạn/đường tròn đã có ở danh sách trên.
2. Khi nối hoặc dựng hình dựa trên điểm/đường/đường tròn ĐÃ CÓ, hãy dùng ĐÚNG id đã liệt kê ở trên (ví dụ p1Id: "${baseDoc!.objects.find((o) => o.kind === 'point')?.id || 'p-A'}" hoặc đúng id của đường thẳng/đoạn thẳng cần tham chiếu)!
3. Chỉ đưa các điểm MỚI vào freePoints/midpoints/onLinearPoints/intersections, các đường MỚI vào linears/circles, ký hiệu MỚI vào angleMarks/segmentMarks.
4. ${GEOMETRY_CONSTRUCTION_RULES}`
      : `Bạn là trợ lý dựng hình học phẳng Geometer's Sketchpad cho học sinh THCS/THPT Việt Nam.
Nhiệm vụ: Đọc yêu cầu vẽ hình của học sinh và xuất ra cấu trúc JSON mô tả hình học chuẩn xác để bắt đầu hình vẽ.
${GEOMETRY_CONSTRUCTION_RULES}`;

    const userPrompt = hasExisting
      ? `Yêu cầu vẽ tiếp lên hình hiện tại: "${stepText}"`
      : `Yêu cầu vẽ hình: "${stepText}"`;

    const interaction = await runWithGeminiRetryAndFallback(
      'step-draw-geometry',
      (model, isFallback) =>
        ai.interactions.create({
          model,
          system_instruction: systemInstruction,
          input: userPrompt,
          generation_config: {
            thinking_level: isFallback ? 'minimal' : 'low',
          },
          response_format: {
            type: 'text',
            mime_type: 'application/json',
            schema: AI_GEOMETRY_RESPONSE_SCHEMA,
          },
          store: false,
        }),
      { allowFallbackRetries: false }
    );

    const rawText = (interaction.output_text ?? '').trim() || '{}';
    const parsed = JSON.parse(rawText) as RawAiGeometryPlan;
    const merged = mergeAiGeometryPlanIntoGspDoc(baseDoc, parsed);

    if (merged.doc.objects.length === 0 || (hasExisting && merged.addedCount === 0)) {
      res.status(422).json({
        error:
          'Chưa xác định được đối tượng hình học mới từ yêu cầu vừa nhập. Hãy nêu rõ hơn (VD: "Kẻ đường cao AH" hoặc "Lấy M là trung điểm BC").',
      });
      return;
    }

    if (stepGeometryCache.size >= 80) {
      const oldestKey = stepGeometryCache.keys().next().value;
      if (oldestKey) stepGeometryCache.delete(oldestKey);
    }
    stepGeometryCache.set(cacheKey, { plan: parsed, summary: merged.summary });

    res.json({
      doc: merged.doc,
      summary: merged.summary,
      addedCount: merged.addedCount,
    });
  } catch (err) {
    console.error('Error in /api/ai/step-draw-geometry:', err);
    const formatted = formatGeminiHttpError(err, 'Không thể vẽ tiếp hình học');
    res.status(formatted.httpStatus).json({
      error: formatted.message,
      ...(formatted.retryAfterSeconds ? { retryAfterSeconds: formatted.retryAfterSeconds } : {}),
    });
  }
});

app.post('/api/ai/draw-geometry', async (req, res) => {
  try {
    const participant = await authenticateParticipant(req);
    if (!participant) {
      res.status(401).json({ error: 'Vui lòng đăng nhập để sử dụng chức năng AI vẽ hình.' });
      return;
    }

    const { examId, questionId, extraNote, currentDoc } = req.body as {
      examId?: string;
      questionId?: string;
      extraNote?: string;
      currentDoc?: unknown;
    };

    if (typeof examId !== 'string' || !examId.trim()) {
      res.status(400).json({ error: 'Thiếu mã đề thi.' });
      return;
    }

    await ensureCloudFresh(['exams', 'settings']);
    const exam = getStoreExamById(examId.trim());
    if (!exam) {
      res.status(404).json({ error: 'Không tìm thấy đề thi.' });
      return;
    }

    // Strict server-side teacher permission gate
    if (!exam.allowAiGeometryDraw) {
      res.status(403).json({
        error: 'Giáo viên chưa cho phép sử dụng chức năng vẽ hình bằng AI cho đề thi này.',
      });
      return;
    }

    if (participant.role === 'student') {
      const student = getStudentAccountByCode(participant.ownerUid);
      if (!student) {
        res.status(401).json({ error: 'Tài khoản học sinh không hợp lệ.' });
        return;
      }
      const accessCheck = isExamAllowedForStudent(exam.id, student.className);
      if (!accessCheck.allowed) {
        res.status(403).json({ error: 'Bạn không có quyền truy cập đề thi này.' });
        return;
      }
    }

    const allQuestions = exam.sections.flatMap((s) => s.questions);
    const targetQuestion =
      (typeof questionId === 'string' && questionId.trim()
        ? allQuestions.find((q) => q.id === questionId.trim())
        : undefined) ||
      allQuestions.find((q) => q.type === 'essay') ||
      allQuestions[0];

    const questionText = (targetQuestion?.prompt || '').trim();
    const noteText = typeof extraNote === 'string' ? extraNote.trim().slice(0, 500) : '';
    if (!questionText && !noteText) {
      res.status(400).json({ error: 'Không có nội dung đề bài để AI phân tích vẽ hình.' });
      return;
    }

    const baseDoc = noteText ? sanitizeIncomingGspDoc(currentDoc) : null;
    const hasExisting = Boolean(baseDoc && baseDoc.objects.length > 0 && noteText);
    const existingSceneText = hasExisting && baseDoc ? summarizeGspDocForAi(baseDoc) : '';

    const ai = getGeminiClient();
    const systemInstruction = hasExisting
      ? `Bạn là trợ lý dựng hình học phẳng Geometer's Sketchpad. Học sinh đã có hình sau và muốn vẽ tiếp theo yêu cầu bổ sung:
${existingSceneText}

Quy tắc: GIỮ NGUYÊN các điểm/đối tượng đã có (dùng đúng id hiện có để tham chiếu) và CHỈ trả về các đối tượng MỚI cần vẽ tiếp theo yêu cầu bổ sung!
${GEOMETRY_CONSTRUCTION_RULES}`
      : `Bạn là trợ lý dựng hình học phẳng Geometer's Sketchpad cho học sinh THCS Việt Nam (Toán 6, 7, 8, 9).
Nhiệm vụ: Đọc đề bài toán và xuất ra cấu trúc JSON mô tả hình vẽ hình học CHÍNH XÁC, cân đối.
${GEOMETRY_CONSTRUCTION_RULES}`;

    const userPrompt = hasExisting
      ? `Đề bài tham khảo: ${questionText}\nYêu cầu vẽ tiếp lên hình hiện tại: ${noteText}`
      : `Đề thi: ${exam.title} (${exam.grade || 'THCS'})
${targetQuestion ? `Câu ${targetQuestion.number}: ` : ''}${questionText}
${noteText ? `\nYêu cầu bổ sung của học sinh: ${noteText}` : ''}`;

    const interaction = await runWithGeminiRetryAndFallback(
      'ai-draw-geometry',
      (model, isFallback) =>
        ai.interactions.create({
          model,
          system_instruction: systemInstruction,
          input: userPrompt,
          generation_config: {
            thinking_level: isFallback ? 'minimal' : 'low',
          },
          response_format: {
            type: 'text',
            mime_type: 'application/json',
            schema: AI_GEOMETRY_RESPONSE_SCHEMA,
          },
          store: false,
        }),
      { allowFallbackRetries: false }
    );

    const rawText = interaction.output_text?.trim() || '{}';
    const parsed = JSON.parse(rawText) as RawAiGeometryPlan;
    const compiled = hasExisting
      ? mergeAiGeometryPlanIntoGspDoc(baseDoc, parsed)
      : compileAiGeometryPlanToGspDoc(parsed);

    if (compiled.doc.objects.length === 0) {
      res.status(422).json({
        error: 'AI chưa trích xuất được đối tượng hình học từ câu hỏi này. Hãy bổ sung mô tả hình cần vẽ hoặc dùng công cụ Geometer’s Sketchpad.',
      });
      return;
    }

    res.json({
      doc: compiled.doc,
      summary: compiled.summary,
      questionNumber: targetQuestion?.number,
    });
  } catch (err) {
    console.error('Error in /api/ai/draw-geometry:', err);
    const formatted = formatGeminiHttpError(err, 'Không thể vẽ hình bằng AI');
    res.status(formatted.httpStatus).json({ error: formatted.message });
  }
});

const handwritingRecognitionCache = new Map<
  string,
  { detectedKind: 'math' | 'text'; primaryLatex: string; candidates: string[] }
>();

const AI_HANDWRITTEN_MATH_SCHEMA = {
  type: 'object',
  properties: {
    detectedKind: {
      type: 'string',
      description:
        'Phân loại kết quả: "math" nếu là biểu thức/phương trình/hệ phương trình/tuyển điều kiện toán học thuần túy, hoặc "text" nếu là văn bản chữ viết tiếng Việt (hoặc câu văn kết hợp công thức).',
    },
    primaryLatex: {
      type: 'string',
      description:
        'Nếu detectedKind là "math": biểu thức LaTeX thuần túy (KHÔNG bọc $ hoặc $$). Nếu detectedKind là "text": văn bản tiếng Việt đánh máy chuẩn dấu (chỉ bọc $...$ quanh biểu thức toán xen kẽ nếu có). Nếu ảnh trống, trả về chuỗi rỗng.',
    },
    candidates: {
      type: 'array',
      description:
        'Danh sách 1 đến 4 phương án có khả năng đúng theo đúng định dạng của detectedKind (phương án đầu là primaryLatex, các phương án sau là biến thể nếu có nét dễ nhầm).',
      items: { type: 'string' },
    },
  },
  required: ['detectedKind', 'primaryLatex', 'candidates'],
};

function cleanRecognizedOutput(raw: string, kind: 'math' | 'text'): string {
  let s = String(raw || '').trim();
  if (!s) return '';
  if (kind === 'math') {
    if (s.startsWith('$$') && s.endsWith('$$') && s.length >= 4) {
      s = s.slice(2, -2).trim();
    } else if (s.startsWith('$') && s.endsWith('$') && s.length >= 2) {
      s = s.slice(1, -1).trim();
    } else if (s.startsWith('\\[') && s.endsWith('\\]') && s.length >= 4) {
      s = s.slice(2, -2).trim();
    } else if (s.startsWith('\\(') && s.endsWith('\\)') && s.length >= 4) {
      s = s.slice(2, -2).trim();
    }
    // Keep newlines inside \begin{...}...\end{...} or \left...\right. collapsed on the same line
    // so top-level "\n" strictly marks separate handwritten lines.
    s = s.replace(/\\begin\{([^}]+)\}[\s\S]*?\\end\{\1\}/g, (block) =>
      block.replace(/\s*\r?\n\s*/g, ' ')
    );
    s = s.replace(/\\left\[[\s\S]*?\\right\./g, (block) =>
      block.replace(/\s*\r?\n\s*/g, ' ')
    );
  }
  return s.trim();
}

app.post('/api/ai/recognize-handwritten-math', async (req, res) => {
  try {
    const participant = await authenticateParticipant(req);
    if (!participant) {
      res.status(401).json({
        error: 'Vui lòng đăng nhập để sử dụng nhận dạng viết tay.',
      });
      return;
    }

    const { imageBase64, selectionOnly, mode } = req.body as {
      imageBase64?: unknown;
      selectionOnly?: unknown;
      mode?: unknown;
    };

    const recognizeMode: 'auto' | 'math' | 'text' =
      mode === 'math' || mode === 'text' ? mode : 'auto';

    if (typeof imageBase64 !== 'string' || !imageBase64.trim()) {
      res.status(400).json({ error: 'Thiếu dữ liệu hình ảnh nét viết tay.' });
      return;
    }

    const strippedBase64 = imageBase64
      .trim()
      .replace(/^data:image\/[a-zA-Z0-9.+-]+;base64,/, '');

    if (!strippedBase64 || strippedBase64.length > 3_500_000) {
      res.status(400).json({ error: 'Ảnh nét viết tay không hợp lệ hoặc vượt quá kích thước cho phép.' });
      return;
    }

    const ai = getGeminiClient();
    const bracketRules = `Quy tắc NGOẶC TOÁN HỌC BẮT BUỘC (Toán Việt Nam):
- Dấu ngoặc vuông "[" lớn bao nhiều dòng HOẶC từ "hoặc" (hoặc "hay") dùng nối các điều kiện/nghiệm toán học (ví dụ: viết "hoặc" đứng trước/giữa các biểu thức như "x = 1 hoặc x = -2", "hoặc {x=1; x=2}", hoặc vẽ ngoặc "[" ôm các dòng):
  => Chuyển thành ngoặc vuông KaTeX trên 1 dòng LaTeX: \\left[\\begin{array}{l} dòng\\_1 \\\\ dòng\\_2 \\end{array}\\right.
- Dấu ngoặc nhọn "{" lớn bao nhiều dòng HOẶC từ "và" dùng nối các điều kiện/phương trình đồng thời (ví dụ: viết "và" giữa các điều kiện như "x > 0 và x \\neq 1", hoặc vẽ ngoặc "{" ôm các dòng):
  => Chuyển thành ngoặc nhọn KaTeX trên 1 dòng LaTeX: \\begin{cases} dòng\\_1 \\\\ dòng\\_2 \\end{cases}.`;

    const lineBreakRule = `Quy tắc XUỐNG DÒNG BẮT BUỘC:
- Quan sát bố cục theo hàng dọc của nét viết tay. Mỗi khi học sinh viết xuống một dòng mới bên dưới dòng trước (không nằm chung trong một phân số, số mũ hay một dấu ngoặc "[" / "{"), BẮT BUỘC phải tách bằng ký tự xuống dòng "\\n" trong chuỗi kết quả để giữ đúng số dòng như học sinh đã viết (KHÔNG gộp nhiều dòng thành một hàng ngang!).
- Ví dụ học sinh viết 3 dòng biến đổi:
  Dòng 1: 2x + 1 = 5
  Dòng 2: \\Leftrightarrow 2x = 4
  Dòng 3: \\Leftrightarrow x = 2
  => Kết quả phải có "\\n" giữa 3 dòng: "2x + 1 = 5\\n\\\\Leftrightarrow 2x = 4\\n\\\\Leftrightarrow x = 2".`;

    let systemInstruction = '';
    if (recognizeMode === 'math') {
      systemInstruction = `Bạn là bộ máy OCR nhận dạng chữ viết tay toán học (Handwritten Math Input Recognition) độ chính xác cao dành cho học sinh THCS/THPT Việt Nam.
Nhiệm vụ: Chuyển toàn bộ nét viết tay trong ảnh thành biểu thức LaTeX chuẩn tương thích KaTeX (detectedKind luôn là "math").

Quy tắc bắt buộc:
1. Chỉ trả về công thức LaTeX thuần túy trong primaryLatex và candidates — TUYỆT ĐỐI KHÔNG bọc dấu $, $$, \\[...\\] hay markdown.
2. ${bracketRules}
3. ${lineBreakRule}
4. Nhận dạng chuẩn xác các cấu trúc toán học:
   - Phân số: \\frac{tử}{mẫu}
   - Căn bậc hai / bậc n: \\sqrt{...}, \\sqrt[n]{...}
   - Số mũ / chỉ số dưới: x^2, a_1, x^{n+1}
   - So sánh & logic: \\le, \\ge, \\neq, \\approx, \\Leftrightarrow, \\Rightarrow, \\perp, \\parallel, \\widehat{ABC}, ^\\circ, \\in, \\subset, \\cup, \\cap
   - Lượng giác / log / tích phân / tổng: \\sin, \\cos, \\tan, \\log, \\lim, \\sum, \\int
5. Nếu học sinh đang viết dở (ví dụ mới viết "x =" hoặc "x = \\sqrt{x+1}"), vẫn trả về phần biểu thức đã viết rõ ràng, không tự bịa thêm phần chưa viết.
6. Cung cấp thêm 1-3 phương án thay thế hợp lý trong "candidates" nếu có nét dễ nhầm. Nếu ảnh trống, trả về detectedKind: "math", primaryLatex: "", candidates: [].`;
    } else if (recognizeMode === 'text') {
      systemInstruction = `Bạn là bộ máy OCR chuyển chữ viết tay tiếng Việt (kèm ký hiệu toán học nếu có) thành văn bản đánh máy sạch đẹp cho học sinh làm bài tự luận.
Nhiệm vụ: Đọc chính xác từng chữ viết tay tiếng Việt, dấu thanh, dấu câu và từng dòng trong ảnh rồi xuất ra văn bản đánh máy hoàn chỉnh (detectedKind luôn là "text").

Quy tắc bắt buộc:
1. Bảo toàn đầy đủ dấu tiếng Việt, chính tả, dấu câu.
2. ${lineBreakRule}
3. Nếu trong đoạn văn viết tay có xen kẽ công thức toán (ví dụ phân số, căn bậc hai, số mũ, ký hiệu góc, vuông góc, tương đương, suy ra), giữ nguyên lời văn tiếng Việt bình thường và chỉ bọc phần công thức toán trong cặp dấu $...$ trên từng dòng tương ứng (ví dụ dòng 1: "Ta có $\\Delta ABC$ vuông tại $A$", dòng 2: "Suy ra $BC^2 = AB^2 + AC^2$"). Nếu chỉ là chữ và số thông thường thì viết văn bản thuần túy không cần bọc $.
4. Nếu trong văn bản có vẽ ngoặc vuông "[" ôm nhiều dòng điều kiện hoặc ghi hệ điều kiện bằng ngoặc nhọn "{", chuyển phần ngoặc đó thành $\\left[\\begin{array}{l} ... \\\\ ... \\end{array}\\right.$ hoặc $\\begin{cases} ... \\\\ ... \\end{cases}$. Còn từ "và" hoặc "hoặc" trong câu văn tiếng Việt thông thường thì giữ nguyên chữ tiếng Việt "và", "hoặc".
5. Cung cấp thêm 1-2 phương án trong "candidates" nếu có từ/chữ viết tay khó đọc dễ nhầm. Nếu ảnh trống, trả về detectedKind: "text", primaryLatex: "", candidates: [].`;
    } else {
      systemInstruction = `Bạn là bộ máy OCR thông minh nhận dạng cả CÔNG THỨC TOÁN VIẾT TAY lẫn VĂN BẢN TIẾNG VIỆT VIẾT TAY thành văn bản đánh máy cho học sinh làm bài tự luận.

Quy tắc phân loại & xuất kết quả:
1. Phân loại "detectedKind":
   - Đặt "detectedKind": "math" nếu nội dung viết tay chủ yếu là công thức toán, phương trình, bất phương trình, hệ phương trình, hoặc các bước biến đổi toán học, hoặc các điều kiện nối bằng "[", "{", hoặc chữ "hoặc" / "và" dùng để lập ngoặc điều kiện toán.
   - Đặt "detectedKind": "text" nếu nội dung viết tay có câu văn, lời giải bằng tiếng Việt (hoặc văn bản xen kẽ công thức).
2. ${lineBreakRule}
3. Khi detectedKind là "math":
   - Trả về LaTeX thuần túy (KHÔNG bọc $ hay $$), tách mỗi dòng độc lập bằng "\\n".
   - ${bracketRules}
   - Chuẩn KaTeX cho \\frac, \\sqrt, số mũ, chỉ số dưới, \\le, \\ge, \\neq, \\Leftrightarrow, \\Rightarrow, \\perp, \\parallel, \\widehat{ABC}, ^\\circ.
4. Khi detectedKind là "text":
   - Chuyển thành văn bản tiếng Việt đánh máy chuẩn dấu, giữ đúng từng lần xuống dòng "\\n" như học sinh viết; nếu có công thức xen kẽ thì bọc gọn phần công thức trong $...$.
   - Nếu có vẽ dấu "[" ôm nhiều dòng chuyển thành $\\left[\\begin{array}{l} ... \\\\ ... \\end{array}\\right.$; dấu "{" ôm nhiều dòng chuyển thành $\\begin{cases} ... \\\\ ... \\end{cases}$.
5. Cung cấp 1-3 phương án trong "candidates" khi có nét dễ nhầm. Nếu ảnh trống, trả về detectedKind: "math", primaryLatex: "", candidates: [].`;
    }

    const promptText = selectionOnly
      ? 'Hãy nhận dạng chính xác phần nét viết tay được chọn trong ảnh sau:'
      : 'Hãy nhận dạng chính xác nội dung viết tay trong ảnh sau:';

    const cacheKey = crypto
      .createHash('sha256')
      .update(`${recognizeMode}:${Boolean(selectionOnly)}:${strippedBase64}`)
      .digest('hex');

    const cachedResult = handwritingRecognitionCache.get(cacheKey);
    if (cachedResult) {
      res.json(cachedResult);
      return;
    }

    const nowMs = Date.now();
    if (nowMs < primaryModelCooldownUntil && nowMs < fallbackModelRateLimitedUntil) {
      const waitSec = Math.max(
        5,
        Math.ceil(Math.min(primaryModelCooldownUntil, fallbackModelRateLimitedUntil) - nowMs) / 1000
      );
      const roundedWait = Math.min(60, Math.ceil(waitSec));
      res.status(429).json({
        error: `Hệ thống AI đang chạm giới hạn lượt xử lý tạm thời (429). Vui lòng chờ khoảng ${roundedWait} giây rồi bấm "Nhận dạng lại".`,
        retryAfterSeconds: roundedWait,
      });
      return;
    }

    const interaction = await runWithGeminiRetryAndFallback(
      'recognize-handwritten-math',
      (model, isFallback) =>
        ai.interactions.create({
          model,
          system_instruction: systemInstruction,
          input: [
            { type: 'text', text: promptText },
            { type: 'image', mime_type: 'image/png', data: strippedBase64 },
          ],
          generation_config: {
            thinking_level: isFallback ? 'minimal' : 'low',
          },
          response_format: {
            type: 'text',
            mime_type: 'application/json',
            schema: AI_HANDWRITTEN_MATH_SCHEMA,
          },
          store: false,
        }),
      { allowFallbackRetries: false }
    );

    const rawText = (interaction.output_text ?? '').trim() || '{}';
    let parsed: { detectedKind?: unknown; primaryLatex?: unknown; candidates?: unknown } = {};
    try {
      parsed = JSON.parse(rawText) as {
        detectedKind?: unknown;
        primaryLatex?: unknown;
        candidates?: unknown;
      };
    } catch {
      parsed = { detectedKind: 'math', primaryLatex: '', candidates: [] };
    }

    const resolvedKind: 'math' | 'text' =
      recognizeMode === 'text'
        ? 'text'
        : recognizeMode === 'math'
        ? 'math'
        : parsed.detectedKind === 'text'
        ? 'text'
        : 'math';

    const primaryLatex = cleanRecognizedOutput(
      typeof parsed.primaryLatex === 'string' ? parsed.primaryLatex : '',
      resolvedKind
    );
    const rawCandidates = Array.isArray(parsed.candidates) ? parsed.candidates : [];
    const dedupCandidates: string[] = [];
    if (primaryLatex) dedupCandidates.push(primaryLatex);
    for (const item of rawCandidates) {
      if (typeof item === 'string') {
        const cleaned = cleanRecognizedOutput(item, resolvedKind);
        if (cleaned && !dedupCandidates.includes(cleaned)) {
          dedupCandidates.push(cleaned);
        }
      }
      if (dedupCandidates.length >= 4) break;
    }

    const finalPayload = {
      detectedKind: resolvedKind,
      primaryLatex: dedupCandidates[0] || '',
      candidates: dedupCandidates,
    };
    if (handwritingRecognitionCache.size >= 100) {
      const oldestKey = handwritingRecognitionCache.keys().next().value;
      if (oldestKey) handwritingRecognitionCache.delete(oldestKey);
    }
    handwritingRecognitionCache.set(cacheKey, finalPayload);

    res.json(finalPayload);
  } catch (err) {
    console.error('Error in /api/ai/recognize-handwritten-math:', err);
    const formatted = formatGeminiHttpError(err, 'Không thể nhận dạng nội dung viết tay');
    res.status(formatted.httpStatus).json({
      error: formatted.message,
      ...(formatted.retryAfterSeconds ? { retryAfterSeconds: formatted.retryAfterSeconds } : {}),
    });
  }
});

const geometrySketchRecognitionCache = new Map<
  string,
  { doc: GspDocument; summary: string }
>();

app.post('/api/ai/recognize-handwritten-geometry', async (req, res) => {
  try {
    const participant = await authenticateParticipant(req);
    if (!participant) {
      res.status(401).json({
        error: 'Vui lòng đăng nhập để sử dụng nhận dạng hình vẽ tay.',
      });
      return;
    }

    const { imageBase64, mimeType, questionPrompt, sourceType } = req.body as {
      imageBase64?: unknown;
      mimeType?: unknown;
      questionPrompt?: unknown;
      sourceType?: unknown;
    };

    const allowedMimeTypes = new Set(['image/png', 'image/jpeg', 'image/webp']);
    const normalizedMime =
      typeof mimeType === 'string' && allowedMimeTypes.has(mimeType.trim().toLowerCase())
        ? mimeType.trim().toLowerCase()
        : 'image/png';
    const isUploadedPhoto = sourceType === 'upload';

    if (typeof imageBase64 !== 'string' || !imageBase64.trim()) {
      res.status(400).json({ error: 'Thiếu dữ liệu hình ảnh nét vẽ tay.' });
      return;
    }

    const strippedBase64 = imageBase64
      .trim()
      .replace(/^data:image\/[a-zA-Z0-9.+-]+;base64,/, '');

    if (!strippedBase64 || strippedBase64.length > 3_500_000) {
      res.status(400).json({ error: 'Ảnh hình vẽ tay không hợp lệ hoặc vượt quá kích thước cho phép.' });
      return;
    }

    const hintPrompt =
      typeof questionPrompt === 'string'
        ? questionPrompt.replace(/\$+/g, '').trim().slice(0, 500)
        : '';

    const cacheKey = crypto
      .createHash('sha256')
      .update(`${normalizedMime}:${isUploadedPhoto ? 'upload' : 'sketch'}:${hintPrompt}:${strippedBase64}`)
      .digest('hex');

    const cached = geometrySketchRecognitionCache.get(cacheKey);
    if (cached) {
      res.json(cached);
      return;
    }

    const nowMs = Date.now();
    if (nowMs < primaryModelCooldownUntil && nowMs < fallbackModelRateLimitedUntil) {
      const waitSec = Math.max(
        5,
        Math.ceil((Math.min(primaryModelCooldownUntil, fallbackModelRateLimitedUntil) - nowMs) / 1000)
      );
      const roundedWait = Math.min(60, Math.ceil(waitSec));
      res.status(429).json({
        error: `Hệ thống AI đang chạm giới hạn lượt xử lý tạm thời (429). Vui lòng chờ khoảng ${roundedWait} giây rồi bấm "Dựng hình lại".`,
        retryAfterSeconds: roundedWait,
      });
      return;
    }

    const ai = getGeminiClient();
    const systemInstruction = `Bạn là bộ máy nhận dạng HÌNH HÌNH HỌC VẼ TAY (Hand-drawn Geometry Sketch / Photo to Vector Geometry) dành cho học sinh THCS/THPT Việt Nam.
Nhiệm vụ: Quan sát thật kỹ bức ảnh phác thảo vẽ tay (có thể là nét vẽ trên màn hình hoặc ảnh chụp từ vở giấy/bảng) và dựng lại thành HÌNH HÌNH HỌC CHUẨN XÁC, SẠCH ĐẸP trên hệ tọa độ canvas ${GSP_CANVAS_WIDTH}x${GSP_CANVAS_HEIGHT} (vùng đẹp: x từ 110 đến 750, y từ 55 đến 465; trục y hướng xuống).

Quy tắc chuyển đổi BẮT BUỘC:
1. LỌC NHIỄU ẢNH CHỤP & TÔN TRỌNG TUYỆT ĐỐI HÌNH ĐÃ VẼ:
   - Nếu là ảnh chụp giấy vở/bảng: BỎ QUA hoàn toàn dòng kẻ ngang, ô ly vở, bóng tay, nếp gấp giấy hoặc viền bàn xung quanh — CHỈ dựng các nét hình hình học chính và chữ cái/ký hiệu kèm theo.
   - Nếu ảnh chụp hơi nghiêng nhẹ, tự cân thẳng các cạnh đáy/đường thẳng đứng sao cho hình cân đối nhưng vẫn giữ ĐÚNG bố cục, góc xoay tổng thể, tỷ lệ và các thành phần đã vẽ (tam giác, tứ giác, đường tròn, tia, góc, tiếp tuyến, đường cao, trung tuyến, phân giác, đường trung trực...).
   - Nắn thẳng các nét vẽ tay bị run thành đoạn thẳng / đường thẳng / tia thẳng tắp, và nắn các vòng tròn méo thành đường tròn chuẩn xác.
   - Nếu nét vẽ tay là nét đứt, đặt strokeStyle: "dashed". Nét liền đặt strokeStyle: "solid".
2. QUY TẮC SCHEMA BẮT BUỘC (KHÔNG ĐƯỢC LÀM SAI ĐỂ TRÁNH MẤT ĐỐI TƯỢNG):
   - Mọi tia ("ray") PHẢI có đủ cả p1Id (gốc) và p2Id (điểm định hướng nằm đúng tại đầu mút của tia như trong hình vẽ, KHÔNG kéo dài ra vô tận). Nếu cuối tia viết tên tia bằng chữ thường như x, y, t (không có chấm điểm), tạo điểm đó trong freePoints với hidden: true tại đúng vị trí cuối nét tia quan sát được trong ảnh (ví dụ id: "p-x", label: "", hidden: true) và gán label: "x" cho tia "ray" đó! Tương tự có thể đặt lengthPx cho "ray" hoặc "angleBisector" đúng độ dài tia nhìn thấy trong ảnh gốc.
   - Phép dựng phân giác ("angleBisector") PHẢI có ĐỦ CẢ 3 KHÓA ĐỀU LÀ ID ĐIỂM: p1Id, vertexId, p3Id (ví dụ p1Id: "p-x", vertexId: "p-O", p3Id: "p-y") — TUYỆT ĐỐI KHÔNG thiếu p1Id và KHÔNG điền ID đường thẳng vào p1Id/p3Id!
   - MỌI giao điểm (chân đường vuông góc A, B, H hoặc giao điểm I, K...) PHẢI được khai báo rõ trong mảng "intersections" trước khi dùng ID điểm đó trong linears, angleMarks hoặc segmentMarks!
   - Đọc tất cả tên điểm / nhãn đường / số đo mà học sinh viết tay bên cạnh và gán đúng vào "label".
3. NHẬN DIỆN CHÍNH XÁC VỊ TRÍ CÁC KÝ HIỆU TRÊN HÌNH — TUYỆT ĐỐI KHÔNG TỰ SUY DIỄN THÊM (RẤT QUAN TRỌNG):
   - KÝ HIỆU ĐOẠN THẲNG BẰNG NHAU ("segmentMarks") — CẤM ĐOÁN MÒ THEO ĐỊNH LÝ:
     + Quan sát kỹ bằng mắt từng đoạn thẳng trong ảnh: CHỈ thêm "segmentMarks" cho ĐÚNG cặp (p1Id, p2Id) mà thân đoạn đó THỰC SỰ CÓ VẠCH GẠCH BẰNG NHAU (1 gạch /, 2 gạch //, 3 gạch ///, dấu ×) được vẽ trực tiếp trong ảnh gốc!
     + TUYỆT ĐỐI KHÔNG tự suy diễn theo định lý để gán thêm ký hiệu bằng nhau lên các đoạn KHÔNG có nét gạch vẽ trên ảnh! (Ví dụ: nếu ảnh gốc chỉ gạch 1 vạch trên OA và OB, còn AM và MB KHÔNG có gạch nào thì CHỈ xuất segmentMarks cho OA và OB, CẤM thêm segmentMarks cho AM và MB!).
     + Nếu trung điểm M chia đoạn thành 2 phần có gạch trên từng nửa (AM và MB), đánh dấu đúng trên (A, M) và (M, B).
   - KÝ HIỆU VUÔNG GÓC GIỮA HAI ĐỐI TƯỢNG ("angleMarks" với isRightAngle: true) — KIỂM TRA ĐÚNG ĐỈNH CHẠM Ô VUÔNG:
     + Nhìn thật kỹ ô vuông góc vuông (┐, └, ┌, ┘) đang nằm áp sát VÀO ĐỈNH NÀO trong ảnh vẽ tay!
       * Nếu thấy AM ⊥ Ox tại A (ô vuông nằm ngay cạnh A, giữa tia AO và đoạn AM) thì vertexId BẮT BUỘC là A (p1Id: O, vertexId: A, p3Id: M), TUYỆT ĐỐI KHÔNG đặt vertexId: M!
       * Nếu thấy BM ⊥ Oy tại B (ô vuông nằm ngay cạnh B, giữa tia BO và đoạn BM) thì vertexId BẮT BUỘC là B (p1Id: O, vertexId: B, p3Id: M), TUYỆT ĐỐI KHÔNG đặt vertexId: M!
     + Khi có điểm M trên tia phân giác Oz (hoặc đường thẳng d) và kẻ AM ⊥ Ox, BM ⊥ Oy:
       * Tạo freePoints cho O, x (hidden: true tại đầu tia Ox trên ảnh), y (hidden: true tại đầu tia Oy trên ảnh); dựng ray l-Ox (p1Id: O, p2Id: x, label: "x"), ray l-Oy (p1Id: O, p2Id: y, label: "y"), và angleBisector l-Oz (p1Id: x, vertexId: O, p3Id: y, label: "z", kèm lengthPx khớp chiều dài tia phân giác trên ảnh).
       * Đặt M bằng "onLinearPoints" trên l-Oz (param: 180).
       * Dựng 2 đường phụ "perpendicular" qua M vuông góc l-Ox và l-Oy (hidden: true).
       * Khai báo A = intersection(perpA, l-Ox) và B = intersection(perpB, l-Oy) trong "intersections", rồi mới nối segment A-M và B-M!
   - KÝ HIỆU 2 GÓC, CÁC GÓC BẰNG NHAU, HAI GÓC SO LE, HAI GÓC ĐỒNG VỊ ("angleMarks"):
     + Quan sát kỹ mọi vòng cung góc thực sự có trong ảnh vẽ tay:
       * Các góc được ký hiệu giống nhau (cùng 1 cung, cùng 2 cung, hoặc cùng số gạch trên cung) -> xuất CÙNG arcCount (1|2|3) và CÙNG tickCount (0|1|2) và cùng color để thể hiện đúng là các góc bằng nhau!
       * Hai nhóm góc khác nhau (ví dụ cặp góc so le trong này 1 cung, cặp khác 2 cung hoặc 1 gạch vs 2 gạch) -> phân biệt rõ bằng arcCount/tickCount/color khác nhau.
       * Có ghi số hiệu góc (1, 2, 3, 4) hoặc chữ (α, β...) ngay cạnh cung -> gán vào "label". Có ghi số đo độ (60°, 45°...) -> bật showDegrees: true.
     + KHÔNG tự thêm cung góc vào những góc để trống không vẽ ký hiệu trong ảnh gốc.
     + ĐẶC BIỆT VỚI HAI ĐƯỜNG THẲNG CẮT CÁT TUYẾN (so le trong, so le ngoài, đồng vị, đối đỉnh): đặt đủ các điểm neo (có thể hidden: true nếu không có tên) ở cả hai phía trên mỗi đường thẳng và cát tuyến quanh giao điểm A, B rồi chọn đúng 2 nhánh tia của từng góc được khoanh cung.
4. DỰNG CHÍNH XÁC ĐƯỜNG TRÒN, SONG SONG & KÍCH THƯỚC ĐỘ DÀI (1 cm = 40 px):
   - Đường tròn tâm O: đặt tâm O và chọn tọa độ các điểm nằm trên đường tròn đúng bán kính R (hoặc circleMode centerEdge).
   - Hai đường thẳng song song: dùng linear mode "parallel".
   - ĐỘ DÀI KÍCH THƯỚC ĐÃ CHO: Quan sát kỹ mọi số đo độ dài cạnh hoặc bán kính viết trên hình vẽ (VD: "5 cm", "4,5 cm", "6cm", "R = 3 cm", "50 mm" -> 5 cm) hoặc nêu trong đề bài; đặt khoảng cách/bán kính đúng theo tỉ lệ 1 cm = 40 px VÀ điền đầy đủ vào mảng "givenDimensions" (với showLabel: true nếu số đo viết trực tiếp trên cạnh trong hình vẽ tay) để hệ thống hiệu chỉnh chuẩn xác từng đoạn thẳng đúng bằng kích thước đã cho!
5. Màu sắc rõ ràng: "#0F172A" cho nét chính, "#0284C7" cho đường phụ / đường cao / phân giác / tiếp tuyến / ký hiệu góc vuông / cặp góc 1, "#DC2626" cho cặp góc 2 hoặc ký hiệu đối xứng khác.
6. Trường "summary" viết 1 câu tiếng Việt ngắn gọn mô tả hình và ký hiệu vừa dựng. Nếu ảnh hoàn toàn trống không có hình, trả về freePoints: [], linears: [], intersections: [], angleMarks: [], segmentMarks: [], givenDimensions: [], summary: "".`;

    const userText = hintPrompt
      ? `Chuyển ${isUploadedPhoto ? 'ảnh chụp hình vẽ tay' : 'hình hình học vẽ tay'} thành hình hình học phẳng chuẩn xác.\nNgữ cảnh đề bài (chỉ dùng để đọc rõ chữ viết tay nếu mờ, luôn ưu tiên đúng hình học sinh vẽ): ${hintPrompt}`
      : `Chuyển ${isUploadedPhoto ? 'ảnh chụp hình vẽ tay' : 'hình hình học vẽ tay'} thành hình hình học phẳng chuẩn xác:`;

    const interaction = await runWithGeminiRetryAndFallback(
      'recognize-handwritten-geometry',
      (model, isFallback) =>
        ai.interactions.create({
          model,
          system_instruction: systemInstruction,
          input: [
            { type: 'text', text: userText },
            { type: 'image', mime_type: normalizedMime, data: strippedBase64 },
          ],
          generation_config: {
            thinking_level: isFallback ? 'low' : 'medium',
          },
          response_format: {
            type: 'text',
            mime_type: 'application/json',
            schema: AI_GEOMETRY_RESPONSE_SCHEMA,
          },
          store: false,
        }),
      { allowFallbackRetries: false, primaryTimeoutMs: 28_000 }
    );

    const rawText = (interaction.output_text ?? '').trim() || '{}';
    let parsed: RawAiGeometryPlan = {};
    try {
      parsed = JSON.parse(rawText) as RawAiGeometryPlan;
    } catch {
      parsed = {};
    }

    const compiled = compileAiGeometryPlanToGspDoc(parsed);
    const hasGeometricShape = compiled.doc.objects.some(
      (o) => o.kind === 'linear' || o.kind === 'circle' || o.kind === 'polygon'
    );
    if (compiled.doc.objects.length === 0 || !hasGeometricShape) {
      res.status(422).json({
        error: 'Chưa nhận diện được hình hình học rõ ràng từ ảnh/nét vẽ tay. Vui lòng bấm "Dựng lại từ ảnh" để thử lại.',
      });
      return;
    }

    const resultPayload = {
      doc: compiled.doc,
      summary: compiled.summary,
    };

    if (geometrySketchRecognitionCache.size >= 80) {
      const oldestKey = geometrySketchRecognitionCache.keys().next().value;
      if (oldestKey) geometrySketchRecognitionCache.delete(oldestKey);
    }
    geometrySketchRecognitionCache.set(cacheKey, resultPayload);

    res.json(resultPayload);
  } catch (err) {
    console.error('Error in /api/ai/recognize-handwritten-geometry:', err);
    const formatted = formatGeminiHttpError(err, 'Không thể nhận dạng hình hình học vẽ tay');
    res.status(formatted.httpStatus).json({
      error: formatted.message,
      ...(formatted.retryAfterSeconds ? { retryAfterSeconds: formatted.retryAfterSeconds } : {}),
    });
  }
});

const INTERACTIVE_MATH_RESPONSE_SCHEMA = {
  type: 'object',
  properties: {
    detectedMode: { type: 'string', enum: ['graph', 'solid3d'] },
    summary: { type: 'string' },
    graph: {
      type: 'object',
      properties: {
        equations: {
          type: 'array',
          items: { type: 'string' },
        },
        parameters: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              name: { type: 'string' },
              defaultValue: { type: 'number' },
              min: { type: 'number' },
              max: { type: 'number' },
              step: { type: 'number' },
            },
            required: ['name', 'defaultValue', 'min', 'max', 'step'],
          },
        },
      },
      required: ['equations', 'parameters'],
    },
    solid3d: {
      type: 'object',
      properties: {
        solidKind: {
          type: 'string',
          enum: ['cube', 'cuboid', 'pyramid4', 'pyramid3', 'prism3', 'cylinder', 'cone'],
        },
        width: { type: 'number' },
        height: { type: 'number' },
        depth: { type: 'number' },
        showSlicePlane: { type: 'boolean' },
        sliceSidesPreset: { type: 'integer' },
      },
      required: ['solidKind', 'width', 'height', 'depth', 'showSlicePlane'],
    },
  },
  required: ['detectedMode', 'summary'],
};

const interactiveMathCache = new Map<string, Record<string, unknown>>();

app.post('/api/ai/recognize-interactive-math', async (req, res) => {
  try {
    const participant = await authenticateParticipant(req);
    if (!participant) {
      res.status(401).json({
        error: 'Vui lòng đăng nhập để sử dụng nhận dạng đồ thị và hình 3D.',
      });
      return;
    }

    const { imageBase64, mimeType, textPrompt, mode, questionPrompt } = req.body as {
      imageBase64?: unknown;
      mimeType?: unknown;
      textPrompt?: unknown;
      mode?: unknown;
      questionPrompt?: unknown;
    };

    const requestedMode =
      mode === 'graph' || mode === 'solid3d' ? mode : 'auto';
    const cleanTextPrompt =
      typeof textPrompt === 'string' ? textPrompt.trim().slice(0, 600) : '';
    const cleanHint =
      typeof questionPrompt === 'string'
        ? questionPrompt.replace(/\$+/g, '').trim().slice(0, 400)
        : '';

    const hasImage = typeof imageBase64 === 'string' && imageBase64.trim().length > 0;
    if (!hasImage && !cleanTextPrompt) {
      res.status(400).json({ error: 'Vui lòng vẽ phác thảo, tải ảnh hoặc nhập nội dung cần dựng.' });
      return;
    }

    const allowedMimeTypes = new Set(['image/png', 'image/jpeg', 'image/webp']);
    const normalizedMime =
      typeof mimeType === 'string' && allowedMimeTypes.has(mimeType.trim().toLowerCase())
        ? mimeType.trim().toLowerCase()
        : 'image/png';
    const strippedBase64 = hasImage
      ? (imageBase64 as string).trim().replace(/^data:image\/[a-zA-Z0-9.+-]+;base64,/, '')
      : '';

    if (hasImage && (!strippedBase64 || strippedBase64.length > 3_500_000)) {
      res.status(400).json({ error: 'Ảnh vượt quá kích thước cho phép.' });
      return;
    }

    const cacheKey = crypto
      .createHash('sha256')
      .update(`${requestedMode}:${normalizedMime}:${cleanTextPrompt}:${cleanHint}:${strippedBase64}`)
      .digest('hex');

    const cached = interactiveMathCache.get(cacheKey);
    if (cached) {
      res.json(cached);
      return;
    }

    const nowMs = Date.now();
    if (nowMs < primaryModelCooldownUntil && nowMs < fallbackModelRateLimitedUntil) {
      const waitSec = Math.max(
        5,
        Math.ceil((Math.min(primaryModelCooldownUntil, fallbackModelRateLimitedUntil) - nowMs) / 1000)
      );
      const roundedWait = Math.min(60, Math.ceil(waitSec));
      res.status(429).json({
        error: `Hệ thống AI đang chạm giới hạn lượt xử lý tạm thời (429). Vui lòng chờ khoảng ${roundedWait} giây rồi thử lại.`,
        retryAfterSeconds: roundedWait,
      });
      return;
    }

    const ai = getGeminiClient();
    const systemInstruction = `Bạn là bộ máy chuyển đổi chữ viết tay / phác thảo / mô tả toán học thành ĐỒ THỊ HÀM SỐ TƯƠNG TÁC hoặc HÌNH KHÔNG GIAN 3D TƯƠNG TÁC cho học sinh Việt Nam.

Quy tắc xuất JSON:
1. Nếu chế độ là "graph" (hoặc ảnh/mô tả viết các phương trình hàm số y = ..., f(x) = ...):
   - Đặt detectedMode = "graph".
   - Đọc TẤT CẢ các phương trình hàm số viết trên ảnh hoặc văn bản vào mảng graph.equations dưới dạng biểu thức chuẩn ASCII dễ vẽ:
     + Ví dụ: "y = x^2 - 3", "y = A*sin(x) + B", "y = a*x^2 + b*x + c", "y = (2*x - 1)/(x + 1)", "y = abs(x - 1)".
     + Dùng ^ cho lũy thừa, * cho phép nhân rõ ràng (vd A*sin(x), 2*x), sin(x), cos(x), tan(x), sqrt(...), abs(...), ln(...), log(...), exp(...), pi.
   - Nếu trong hàm số có tham số chữ cái (như A, B, a, b, c, k, m, p), khai báo ĐẦY ĐỦ vào graph.parameters với defaultValue (mặc định hợp lý như 1 hoặc 0), min (-5 đến -10), max (5 đến 10), step (0.1 hoặc 0.5).

2. Nếu chế độ là "solid3d" (hoặc ảnh/mô tả là khối hình học không gian 3D):
   - Đặt detectedMode = "solid3d".
   - Chọn solidKind đúng nhất trong 7 loại:
     + "cube" (hình lập phương)
     + "cuboid" (hình hộp chữ nhật)
     + "pyramid4" (hình chóp tứ giác S.ABCD)
     + "pyramid3" (hình chóp tam giác / tứ diện S.ABC)
     + "prism3" (lăng trụ đứng tam giác ABC.A'B'C')
     + "cylinder" (hình trụ)
     + "cone" (hình nón)
   - Đặt kích thước tương đối hợp lý (width, height, depth trong khoảng 1.4 đến 3.2; với cube đặt cả 3 bằng 2.2).
   - Nếu trong ảnh có vẽ mặt phẳng cắt / thiết diện hoặc văn bản nhắc tới mặt cắt/thiết diện: đặt showSlicePlane = true. Nếu nhắc cụ thể số cạnh mặt cắt (tam giác = 3, tứ giác = 4, ngũ giác = 5, lục giác = 6) -> gán sliceSidesPreset tương ứng.

3. Trường "summary" viết 1 câu tiếng Việt ngắn gọn mô tả đồ thị hoặc khối 3D đã nhận diện.`;

    const promptLines = [
      requestedMode === 'graph'
        ? 'Chế độ yêu cầu: ĐỒ THỊ HÀM SỐ (detectedMode = "graph").'
        : requestedMode === 'solid3d'
        ? 'Chế độ yêu cầu: HÌNH KHÔNG GIAN 3D (detectedMode = "solid3d").'
        : 'Tự động nhận diện đây là ĐỒ THỊ HÀM SỐ hay HÌNH KHÔNG GIAN 3D.',
    ];
    if (cleanTextPrompt) {
      promptLines.push(`Yêu cầu / nội dung học sinh nhập: ${cleanTextPrompt}`);
    }
    if (cleanHint) {
      promptLines.push(`Ngữ cảnh câu hỏi: ${cleanHint}`);
    }

    const inputParts: Array<
      { type: 'text'; text: string } | { type: 'image'; mime_type: string; data: string }
    > = [{ type: 'text', text: promptLines.join('\n') }];
    if (hasImage) {
      inputParts.push({
        type: 'image',
        mime_type: normalizedMime,
        data: strippedBase64,
      });
    }

    const interaction = await runWithGeminiRetryAndFallback(
      'recognize-interactive-math',
      (model, isFallback) =>
        ai.interactions.create({
          model,
          system_instruction: systemInstruction,
          input: inputParts,
          generation_config: {
            thinking_level: isFallback ? 'low' : 'low',
          },
          response_format: {
            type: 'text',
            mime_type: 'application/json',
            schema: INTERACTIVE_MATH_RESPONSE_SCHEMA,
          },
          store: false,
        }),
      { allowFallbackRetries: false, primaryTimeoutMs: 24_000 }
    );

    const rawText = (interaction.output_text ?? '').trim() || '{}';
    let parsed: Record<string, unknown> = {};
    try {
      parsed = JSON.parse(rawText) as Record<string, unknown>;
    } catch {
      parsed = {};
    }

    const finalMode =
      requestedMode === 'graph' || requestedMode === 'solid3d'
        ? requestedMode
        : parsed.detectedMode === 'solid3d'
        ? 'solid3d'
        : 'graph';

    const payload: Record<string, unknown> = {
      detectedMode: finalMode,
      summary:
        typeof parsed.summary === 'string' && parsed.summary.trim()
          ? parsed.summary.trim()
          : finalMode === 'graph'
          ? 'Đã dựng đồ thị hàm số tương tác.'
          : 'Đã dựng mô hình hình học không gian 3D.',
    };

    if (finalMode === 'graph') {
      const g = (parsed.graph && typeof parsed.graph === 'object' ? parsed.graph : {}) as Record<
        string,
        unknown
      >;
      const rawEqs = Array.isArray(g.equations)
        ? g.equations.map((e) => String(e || '').trim()).filter(Boolean)
        : [];
      const equations = rawEqs.length > 0 ? rawEqs : cleanTextPrompt ? [cleanTextPrompt] : ['y = x^2 - 3'];
      const rawParams = Array.isArray(g.parameters) ? g.parameters : [];
      const parameters = rawParams
        .filter((p): p is Record<string, unknown> => Boolean(p && typeof p === 'object'))
        .map((p) => {
          const name = String(p.name || '').trim().slice(0, 4);
          const min = Number.isFinite(Number(p.min)) ? Number(p.min) : -5;
          const max = Number.isFinite(Number(p.max)) ? Number(p.max) : 5;
          const step = Number.isFinite(Number(p.step)) && Number(p.step) > 0 ? Number(p.step) : 0.1;
          const def = Number.isFinite(Number(p.defaultValue)) ? Number(p.defaultValue) : 1;
          return {
            name,
            defaultValue: Math.max(min, Math.min(max, def)),
            min,
            max: max > min ? max : min + 10,
            step,
          };
        })
        .filter((p) => Boolean(p.name));

      payload.graph = { equations, parameters };
    } else {
      const s = (parsed.solid3d && typeof parsed.solid3d === 'object'
        ? parsed.solid3d
        : {}) as Record<string, unknown>;
      const validKinds = new Set([
        'cube',
        'cuboid',
        'pyramid4',
        'pyramid3',
        'prism3',
        'cylinder',
        'cone',
      ]);
      const solidKind = validKinds.has(String(s.solidKind || ''))
        ? String(s.solidKind)
        : 'cube';
      const clampDim = (val: unknown, fb: number) =>
        Number.isFinite(Number(val)) ? Math.max(1.0, Math.min(3.5, Number(val))) : fb;
      const preset = Number(s.sliceSidesPreset);
      payload.solid3d = {
        solidKind,
        width: solidKind === 'cube' ? 2.2 : clampDim(s.width, 2.4),
        height: solidKind === 'cube' ? 2.2 : clampDim(s.height, 2.2),
        depth: solidKind === 'cube' ? 2.2 : clampDim(s.depth, 1.8),
        showSlicePlane: typeof s.showSlicePlane === 'boolean' ? s.showSlicePlane : true,
        ...(preset === 3 || preset === 4 || preset === 5 || preset === 6
          ? { sliceSidesPreset: preset }
          : {}),
      };
    }

    if (interactiveMathCache.size >= 80) {
      const oldestKey = interactiveMathCache.keys().next().value;
      if (oldestKey) interactiveMathCache.delete(oldestKey);
    }
    interactiveMathCache.set(cacheKey, payload);

    res.json(payload);
  } catch (err) {
    console.error('Error in /api/ai/recognize-interactive-math:', err);
    const formatted = formatGeminiHttpError(err, 'Không thể nhận dạng đồ thị hoặc hình 3D');
    res.status(formatted.httpStatus).json({
      error: formatted.message,
      ...(formatted.retryAfterSeconds ? { retryAfterSeconds: formatted.retryAfterSeconds } : {}),
    });
  }
});

app.delete('/api/essay-attachments/:id', async (req, res) => {
  const participant = await authenticateParticipant(req);
  if (!participant) {
    res.status(401).json({ error: 'Vui lòng đăng nhập để xoá tệp.' });
    return;
  }
  const idParam = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  const deleted = deleteEssayAttachmentRecord(idParam || '', participant.ownerUid);
  await flushCloudMutations();
  res.json({ deleted });
});

app.get('/api/essay-attachments/:id', async (req, res) => {
  const participant = await authenticateParticipant(req);
  if (!participant) {
    res.status(401).json({ error: 'Vui lòng đăng nhập để xem tệp bài làm.' });
    return;
  }

  await ensureCloudFresh(['attachments']);
  const idParam = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  const row = getEssayAttachmentRecord(idParam || '');
  if (!row) {
    res.status(404).json({ error: 'Không tìm thấy tệp bài làm.' });
    return;
  }

  if (participant.role !== 'teacher' && row.ownerUid !== participant.ownerUid) {
    res.status(403).json({ error: 'Bạn không có quyền truy cập tệp bài làm này.' });
    return;
  }

  try {
    const filePath = resolveSafeUploadPath(row.storedFileName);
    if (!fs.existsSync(filePath)) {
      await ensureAttachmentRestoredFromCloud(row.id);
    }
    if (!fs.existsSync(filePath)) {
      res.status(404).json({ error: 'Tệp không còn tồn tại trên máy chủ.' });
      return;
    }

    const dispositionType = row.kind === 'word' ? 'attachment' : 'inline';
    const asciiFallback = row.fileName.replace(/[^\x20-\x7E]/g, '_') || 'attachment';
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, max-age=3600');
    res.setHeader('Content-Type', row.mimeType);
    res.setHeader(
      'Content-Disposition',
      `${dispositionType}; filename="${asciiFallback}"; filename*=UTF-8''${encodeURIComponent(row.fileName)}`
    );
    res.sendFile(filePath);
  } catch {
    res.status(400).json({ error: 'Đường dẫn tệp không hợp lệ.' });
  }
});

app.get('/api/admin/workspace-snapshot', requireTeacherAdmin, async (_req: TeacherRequest, res) => {
  await ensureCloudFresh([
    'settings',
    'students',
    'teachers',
    'exams',
    'rooms',
    'assignments',
    'submissions',
    'overrides',
    'matrices',
    'bank',
  ]);
  const cloud = getCloudSyncStatus();
  const snapshot = exportWorkspaceSnapshot();
  res.json({ cloudSync: cloud.status, snapshot });
});

app.post('/api/admin/workspace-restore', requireTeacherAdmin, async (req: TeacherRequest, res) => {
  const { snapshot } = req.body as { snapshot?: Record<string, unknown> };
  if (!snapshot || typeof snapshot !== 'object') {
    res.status(400).json({ error: 'Thiếu dữ liệu đồng bộ.' });
    return;
  }
  const result = mergeWorkspaceSnapshot(snapshot);
  res.json({ ok: true, ...result });
});

// --- Student Auth & Exam Routes ---
app.post('/api/student/login', async (req, res) => {
  const { studentCode, password } = req.body as {
    studentCode?: string;
    password?: string;
  };

  if (typeof studentCode !== 'string' || typeof password !== 'string') {
    res.status(400).json({ error: 'Vui lòng nhập Mã học sinh và Mật khẩu.' });
    return;
  }

  await ensureCloudFresh(['students', 'settings']);
  let student = verifyStudentCredentials(studentCode, password);
  if (!student) {
    await ensureCloudFresh(['students', 'settings'], true);
    student = verifyStudentCredentials(studentCode, password);
  }
  if (!student) {
    res.status(401).json({
      error: 'Mã học sinh hoặc mật khẩu không đúng (hoặc tài khoản đang bị khoá).',
    });
    return;
  }

  const token = signStudentToken(student.studentCode);
  res.json({ token, student });
});

app.get('/api/student/me', requireStudentSession, (req: StudentRequest, res) => {
  res.json({ student: req.student });
});

app.get('/api/student/exams', requireStudentSession, async (req: StudentRequest, res) => {
  await ensureCloudFresh(['rooms', 'assignments', 'exams', 'settings']);
  const activeRoomData = listActiveStudentRoomAssignments(req.student!.className);
  const studentCode = req.student!.studentCode;
  res.json({
    room: activeRoomData.room,
    todayVN: activeRoomData.todayVN,
    assignments: activeRoomData.assignments,
    exams: activeRoomData.exams.map((ex) =>
      stripExamAnswerKeys(generateStudentExamVariant(ex, studentCode))
    ),
  });
});

function sanitizeExamForStudentResult(exam: ExamData): ExamData {
  return {
    ...exam,
    sections: exam.sections.map((sec) => ({
      ...sec,
      questions: sec.questions.map((q) => ({
        ...q,
        solutionGuide: q.solutionGuide
          ? stripRubricPointsFromSolution(q.solutionGuide)
          : undefined,
      })),
    })),
  };
}

app.post('/api/student/submit', requireStudentSession, async (req: StudentRequest, res) => {
  const { examId, answers, attachmentIdsByQuestion, durationSeconds } = req.body as {
    examId?: string;
    answers?: StudentAnswersMap;
    attachmentIdsByQuestion?: Record<string, string[]>;
    durationSeconds?: number;
  };

  if (typeof examId !== 'string' || !examId) {
    res.status(400).json({ error: 'Thiếu mã đề thi.' });
    return;
  }

  await ensureCloudFresh(['exams', 'assignments', 'rooms', 'attachments', 'settings']);
  const exam = getStoreExamById(examId);
  if (!exam || !exam.isPublished) {
    res.status(404).json({ error: 'Đề thi không tồn tại hoặc chưa được mở.' });
    return;
  }

  const accessCheck = isExamAllowedForStudent(exam.id, req.student!.className);
  if (!accessCheck.allowed) {
    const reasonMessages: Record<string, string> = {
      no_class: 'Tài khoản học sinh chưa được xếp lớp nên chưa thể nộp bài vào phòng thi.',
      not_assigned: 'Đề thi này không thuộc phòng thi của lớp bạn.',
      revoked: 'Giáo viên đã thu hồi đề thi này khỏi phòng thi của lớp bạn.',
      not_started: 'Đề thi này chưa đến ngày bắt đầu mở làm bài.',
      expired: 'Đề thi này đã hết thời hạn làm bài nên đã tự động đóng.',
    };
    res.status(403).json({
      error:
        reasonMessages[accessCheck.reason || 'not_assigned'] ||
        'Bạn không có quyền nộp bài cho đề thi này.',
    });
    return;
  }

  const variantExam = generateStudentExamVariant(exam, req.student!.studentCode);
  const submission = createStudentSubmissionRecord({
    exam: variantExam,
    answers: answers && typeof answers === 'object' ? answers : {},
    attachmentIdsByQuestion:
      attachmentIdsByQuestion && typeof attachmentIdsByQuestion === 'object'
        ? attachmentIdsByQuestion
        : undefined,
    durationSeconds: Number(durationSeconds) || 0,
    student: req.student!,
  });
  await flushCloudMutations();

  res.json({ submission, exam: sanitizeExamForStudentResult(variantExam) });
});

app.get('/api/student/submissions', requireStudentSession, async (req: StudentRequest, res) => {
  await ensureCloudFresh(['submissions', 'overrides', 'attachments', 'exams']);
  const submissions = listSubmissionsByStudentCode(req.student!.studentCode);
  const examsMap: Record<string, ExamData> = {};
  const examsBySubmissionId: Record<string, ExamData> = {};
  const baseCache = new Map<string, ExamData>();

  for (const sub of submissions) {
    let base = baseCache.get(sub.examId);
    if (!base) {
      const ex = getStoreExamById(sub.examId);
      if (ex) {
        base = ex;
        baseCache.set(sub.examId, ex);
        examsMap[sub.examId] = sanitizeExamForStudentResult(ex);
      }
    }
    if (base) {
      examsBySubmissionId[sub.id] = sanitizeExamForStudentResult(
        resolveExamForSubmission(base, sub)
      );
    }
  }
  res.json({ submissions, examsById: examsMap, examsBySubmissionId });
});

app.delete('/api/student/submissions/:id', requireStudentSession, async (req: StudentRequest, res) => {
  const idParam = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  if (!idParam) {
    res.status(400).json({ error: 'Thiếu mã bài nộp cần huỷ.' });
    return;
  }

  const result = deleteStoreSubmission(idParam, {
    studentCode: req.student!.studentCode,
    allowGraded: false,
  });

  if (!result.deleted) {
    if (result.reason === 'already_graded') {
      res.status(400).json({
        error: 'Bài thi này đã được giáo viên chấm điểm nên học sinh không thể tự huỷ.',
      });
      return;
    }
    if (result.reason === 'forbidden') {
      res.status(403).json({ error: 'Bạn không có quyền huỷ bài nộp của học sinh khác.' });
      return;
    }
    res.status(404).json({ error: 'Không tìm thấy bài nộp để huỷ.' });
    return;
  }

  await flushCloudMutations();
  res.json({ deleted: true });
});

async function startServer() {
  await initCloudStore();

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  const server = app.listen(PORT, '0.0.0.0', () => {
    console.log(`EduExam server running on http://0.0.0.0:${PORT}`);
  });
  server.requestTimeout = 180_000;
  server.headersTimeout = 185_000;
}

startServer();
