import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { SAMPLE_EXAM_ID, SAMPLE_MATH9_EXAM } from '../data/sampleExam.ts';
import { TOAN9_HKI_MATRIX_ID } from '../data/toan9HkiMatrix.ts';
import { DEFAULT_MATRICES_BY_GRADE } from '../data/toanMatricesByGrade.ts';
import { INITIAL_TOAN9_QUESTION_BANK } from '../data/toan9QuestionBankSeed.ts';
import {
  cleanClassFilterName,
  extractGradeNumber,
  normalizeClassFilterKey,
  normalizeGradeValue,
} from '../utils/gradeClassification.ts';
import type {
  ClassAssignmentStatus,
  ClassExamAssignment,
  CognitiveLevel,
  EssayAttachment,
  EssayAttachmentKind,
  EssayAttachmentsMap,
  EssayGradingMap,
  EssayItemGrade,
  EssayQuestionGrade,
  EssayReviewStatus,
  ExamData,
  ExamDiagramType,
  ExamMatrix,
  ExamRoom,
  ExamSection,
  ExamSubmission,
  MatrixUnit,
  McqOption,
  QuestionBankItem,
  SectionType,
  StudentAnswersMap,
  TrueFalseSubItem,
} from '../types/exam.ts';
import { gradeExamAttempt } from '../utils/scoring.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DATA_DIR = path.resolve(__dirname, '..', '..', 'data');
const UPLOADS_DIR = path.resolve(DATA_DIR, 'uploads');
fs.mkdirSync(DATA_DIR, { recursive: true });
fs.mkdirSync(UPLOADS_DIR, { recursive: true });

const DB_PATH = path.resolve(DATA_DIR, 'eduexam.db');
const db = new DatabaseSync(DB_PATH);

export type CloudDomain =
  | 'settings'
  | 'students'
  | 'teachers'
  | 'exams'
  | 'rooms'
  | 'assignments'
  | 'submissions'
  | 'overrides'
  | 'matrices'
  | 'bank'
  | 'attachments';

export interface CloudMutationEvent {
  domain: CloudDomain;
  op: 'upsert' | 'delete' | 'reconcile';
  pk?: string;
}

const pendingCloudMutations: CloudMutationEvent[] = [];

function markCloudMutation(
  domain: CloudDomain,
  op: 'upsert' | 'delete' | 'reconcile',
  pk?: string
): void {
  pendingCloudMutations.push({ domain, op, pk });
}

export function drainCloudMutations(): CloudMutationEvent[] {
  if (pendingCloudMutations.length === 0) return [];
  return pendingCloudMutations.splice(0, pendingCloudMutations.length);
}

export function getStoreDb(): DatabaseSync {
  return db;
}

export function getUploadsDir(): string {
  return UPLOADS_DIR;
}

export function getPersistedSessionSecret(): string {
  if (process.env.SESSION_SECRET && process.env.SESSION_SECRET.length >= 32) {
    return process.env.SESSION_SECRET;
  }
  const row = db
    .prepare(`SELECT value FROM app_settings WHERE key = 'session_secret'`)
    .get() as { value: string } | undefined;
  if (row?.value && row.value.length >= 32) {
    return row.value;
  }
  const generated = crypto.randomBytes(32).toString('hex');
  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO app_settings (key, value, updatedAt) VALUES ('session_secret', ?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updatedAt = excluded.updatedAt`
  ).run(generated, now);
  return generated;
}

export function setPersistedSessionSecret(secret: string): void {
  if (!secret || secret.length < 32) return;
  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO app_settings (key, value, updatedAt) VALUES ('session_secret', ?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updatedAt = excluded.updatedAt`
  ).run(secret, now);
}

db.exec(`
  PRAGMA journal_mode = WAL;

  CREATE TABLE IF NOT EXISTS student_accounts (
    studentCode TEXT PRIMARY KEY,
    displayName TEXT NOT NULL,
    className TEXT NOT NULL DEFAULT '',
    schoolName TEXT NOT NULL DEFAULT '',
    passwordHash TEXT NOT NULL,
    passwordSalt TEXT NOT NULL,
    active INTEGER NOT NULL DEFAULT 1,
    createdByUid TEXT NOT NULL,
    createdAt TEXT NOT NULL,
    updatedAt TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS published_exams (
    id TEXT PRIMARY KEY,
    authorId TEXT NOT NULL,
    title TEXT NOT NULL,
    school TEXT NOT NULL DEFAULT '',
    examCode TEXT NOT NULL DEFAULT '',
    schoolYear TEXT NOT NULL DEFAULT '',
    subject TEXT NOT NULL,
    grade TEXT NOT NULL DEFAULT '',
    durationMinutes INTEGER NOT NULL,
    isPublished INTEGER NOT NULL DEFAULT 1,
    sourceFileName TEXT NOT NULL DEFAULT '',
    sectionsJson TEXT NOT NULL,
    createdAt TEXT NOT NULL,
    updatedAt TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS student_submissions (
    id TEXT PRIMARY KEY,
    studentCode TEXT NOT NULL,
    studentName TEXT NOT NULL,
    className TEXT NOT NULL DEFAULT '',
    examId TEXT NOT NULL,
    examTitle TEXT NOT NULL,
    variantCode TEXT NOT NULL DEFAULT '',
    answersJson TEXT NOT NULL,
    mcqScore REAL NOT NULL,
    tfScore REAL NOT NULL,
    shortScore REAL NOT NULL,
    autoTotalScore REAL NOT NULL,
    maxAutoScore REAL NOT NULL,
    essayScore REAL,
    essayMaxScore REAL NOT NULL,
    essayDetailsJson TEXT NOT NULL DEFAULT '{}',
    essayAttachmentsJson TEXT NOT NULL DEFAULT '{}',
    teacherFeedback TEXT NOT NULL DEFAULT '',
    durationSeconds INTEGER NOT NULL,
    status TEXT NOT NULL,
    submittedAt TEXT NOT NULL,
    updatedAt TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS essay_grading_overrides (
    submissionId TEXT PRIMARY KEY,
    essayScore REAL NOT NULL,
    teacherFeedback TEXT NOT NULL DEFAULT '',
    essayDetailsJson TEXT NOT NULL DEFAULT '{}',
    updatedAt TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS essay_attachments (
    id TEXT PRIMARY KEY,
    ownerUid TEXT NOT NULL,
    examId TEXT NOT NULL,
    questionId TEXT NOT NULL,
    submissionId TEXT NOT NULL DEFAULT '',
    fileName TEXT NOT NULL,
    mimeType TEXT NOT NULL,
    kind TEXT NOT NULL,
    sizeBytes INTEGER NOT NULL,
    storedFileName TEXT NOT NULL,
    extractedText TEXT NOT NULL DEFAULT '',
    createdAt TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS exam_matrices (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    subject TEXT NOT NULL,
    grade TEXT NOT NULL,
    semester TEXT NOT NULL,
    sourceFileName TEXT NOT NULL DEFAULT '',
    isDefault INTEGER NOT NULL DEFAULT 0,
    unitsJson TEXT NOT NULL,
    createdByUid TEXT NOT NULL DEFAULT 'system',
    createdAt TEXT NOT NULL,
    updatedAt TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS question_bank (
    id TEXT PRIMARY KEY,
    matrixId TEXT NOT NULL,
    topicName TEXT NOT NULL,
    unitId TEXT NOT NULL,
    unitName TEXT NOT NULL,
    questionType TEXT NOT NULL,
    cognitiveLevel TEXT NOT NULL,
    subItemLevelsJson TEXT NOT NULL DEFAULT '{}',
    learningOutcome TEXT NOT NULL,
    specCode TEXT NOT NULL DEFAULT '',
    points REAL NOT NULL,
    prompt TEXT NOT NULL,
    optionsJson TEXT NOT NULL DEFAULT '[]',
    correctOption TEXT NOT NULL DEFAULT '',
    subItemsJson TEXT NOT NULL DEFAULT '[]',
    correctAnswer TEXT NOT NULL DEFAULT '',
    solutionGuide TEXT NOT NULL DEFAULT '',
    diagramType TEXT NOT NULL DEFAULT 'none',
    sourceExamTitle TEXT NOT NULL DEFAULT '',
    createdByUid TEXT NOT NULL DEFAULT 'system',
    createdAt TEXT NOT NULL,
    updatedAt TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS teacher_google_accounts (
    email TEXT PRIMARY KEY,
    displayName TEXT NOT NULL DEFAULT '',
    active INTEGER NOT NULL DEFAULT 1,
    addedByUid TEXT NOT NULL DEFAULT 'system',
    createdAt TEXT NOT NULL,
    updatedAt TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS exam_rooms (
    id TEXT PRIMARY KEY,
    classKey TEXT NOT NULL UNIQUE,
    className TEXT NOT NULL,
    roomName TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    createdByUid TEXT NOT NULL DEFAULT 'system',
    createdAt TEXT NOT NULL,
    updatedAt TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS class_exam_assignments (
    id TEXT PRIMARY KEY,
    roomId TEXT NOT NULL,
    classKey TEXT NOT NULL,
    className TEXT NOT NULL,
    examId TEXT NOT NULL,
    startDate TEXT NOT NULL,
    endDate TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'active',
    note TEXT NOT NULL DEFAULT '',
    assignedByUid TEXT NOT NULL DEFAULT 'system',
    assignedByEmail TEXT NOT NULL DEFAULT '',
    createdAt TEXT NOT NULL,
    updatedAt TEXT NOT NULL,
    revokedAt TEXT NOT NULL DEFAULT ''
  );

  CREATE TABLE IF NOT EXISTS app_settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL,
    updatedAt TEXT NOT NULL
  );
`);

// Ensure existing databases receive new columns cleanly
const submissionCols = db.prepare(`PRAGMA table_info(student_submissions)`).all() as Array<{
  name: string;
}>;
if (!submissionCols.some((c) => c.name === 'essayDetailsJson')) {
  db.exec(`ALTER TABLE student_submissions ADD COLUMN essayDetailsJson TEXT NOT NULL DEFAULT '{}'`);
}
if (!submissionCols.some((c) => c.name === 'essayAttachmentsJson')) {
  db.exec(`ALTER TABLE student_submissions ADD COLUMN essayAttachmentsJson TEXT NOT NULL DEFAULT '{}'`);
}
if (!submissionCols.some((c) => c.name === 'variantCode')) {
  db.exec(`ALTER TABLE student_submissions ADD COLUMN variantCode TEXT NOT NULL DEFAULT ''`);
}

const examCols = db.prepare(`PRAGMA table_info(published_exams)`).all() as Array<{ name: string }>;
if (!examCols.some((c) => c.name === 'className')) {
  db.exec(`ALTER TABLE published_exams ADD COLUMN className TEXT NOT NULL DEFAULT ''`);
}
if (!examCols.some((c) => c.name === 'allowAiGeometryDraw')) {
  db.exec(`ALTER TABLE published_exams ADD COLUMN allowAiGeometryDraw INTEGER NOT NULL DEFAULT 0`);
}

const matrixCols = db.prepare(`PRAGMA table_info(exam_matrices)`).all() as Array<{ name: string }>;
if (!matrixCols.some((c) => c.name === 'className')) {
  db.exec(`ALTER TABLE exam_matrices ADD COLUMN className TEXT NOT NULL DEFAULT ''`);
}

const qbCols = db.prepare(`PRAGMA table_info(question_bank)`).all() as Array<{ name: string }>;
if (!qbCols.some((c) => c.name === 'grade')) {
  db.exec(`ALTER TABLE question_bank ADD COLUMN grade TEXT NOT NULL DEFAULT ''`);
}
if (!qbCols.some((c) => c.name === 'className')) {
  db.exec(`ALTER TABLE question_bank ADD COLUMN className TEXT NOT NULL DEFAULT ''`);
}

function ensureDefaultMatrixAndBankSeeded(): void {
  const now = new Date().toISOString();

  const insertMatrixStmt = db.prepare(
    `INSERT OR IGNORE INTO exam_matrices (
      id, name, subject, grade, className, semester, sourceFileName, isDefault, unitsJson, createdByUid, createdAt, updatedAt
    ) VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, 'system', ?, ?)`
  );

  for (const m of DEFAULT_MATRICES_BY_GRADE) {
    insertMatrixStmt.run(
      m.id,
      m.name,
      m.subject,
      normalizeGradeValue(m.grade, 'LỚP 9'),
      cleanClassFilterName(m.className || ''),
      m.semester,
      m.sourceFileName || '',
      JSON.stringify(m.units),
      now,
      now
    );
  }

  const qbCount = db
    .prepare(`SELECT COUNT(*) AS cnt FROM question_bank`)
    .get() as { cnt: number };

  if ((qbCount?.cnt || 0) === 0) {
    const insertStmt = db.prepare(
      `INSERT INTO question_bank (
        id, matrixId, grade, className, topicName, unitId, unitName, questionType, cognitiveLevel,
        subItemLevelsJson, learningOutcome, specCode, points, prompt,
        optionsJson, correctOption, subItemsJson, correctAnswer, solutionGuide,
        diagramType, sourceExamTitle, createdByUid, createdAt, updatedAt
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'system', ?, ?)`
    );

    for (const q of INITIAL_TOAN9_QUESTION_BANK) {
      insertStmt.run(
        q.id,
        q.matrixId,
        normalizeGradeValue(q.grade || 'LỚP 9', 'LỚP 9'),
        cleanClassFilterName(q.className || ''),
        q.topicName,
        q.unitId,
        q.unitName,
        q.questionType,
        q.cognitiveLevel,
        JSON.stringify(q.subItemLevels || {}),
        q.learningOutcome,
        q.specCode || '',
        q.points,
        q.prompt,
        JSON.stringify(q.options || []),
        q.correctOption || '',
        JSON.stringify(q.subItems || []),
        q.correctAnswer || '',
        q.solutionGuide || '',
        q.diagramType || 'none',
        q.sourceExamTitle || '',
        now,
        now
      );
    }
  }

  // Backfill any existing question_bank items missing grade from their parent matrix
  db.exec(`
    UPDATE question_bank
    SET grade = COALESCE(
      NULLIF((SELECT m.grade FROM exam_matrices m WHERE m.id = question_bank.matrixId LIMIT 1), ''),
      'LỚP 9'
    )
    WHERE TRIM(COALESCE(grade, '')) = ''
  `);
}

ensureDefaultMatrixAndBankSeeded();

export interface PublicStudentAccount {
  studentCode: string;
  displayName: string;
  className: string;
  schoolName: string;
  active: boolean;
  createdAt: string;
  updatedAt: string;
}

export function normalizeStudentCode(raw: string): string {
  return raw.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '').slice(0, 40);
}

function hashPassword(password: string, saltHex: string): string {
  return crypto.scryptSync(password, saltHex, 64).toString('hex');
}

export function verifyStudentCredentials(
  rawCode: string,
  password: string
): PublicStudentAccount | null {
  const code = normalizeStudentCode(rawCode);
  if (!code || typeof password !== 'string' || password.length === 0) {
    return null;
  }

  const row = db
    .prepare(
      `SELECT studentCode, displayName, className, schoolName, passwordHash, passwordSalt, active, createdAt, updatedAt
       FROM student_accounts
       WHERE studentCode = ?`
    )
    .get(code) as
    | {
        studentCode: string;
        displayName: string;
        className: string;
        schoolName: string;
        passwordHash: string;
        passwordSalt: string;
        active: number;
        createdAt: string;
        updatedAt: string;
      }
    | undefined;

  if (!row || row.active !== 1) {
    return null;
  }

  const candidateHex = hashPassword(password, row.passwordSalt);
  const candidateBuf = Buffer.from(candidateHex, 'hex');
  const storedBuf = Buffer.from(row.passwordHash, 'hex');
  if (
    candidateBuf.length !== storedBuf.length ||
    !crypto.timingSafeEqual(candidateBuf, storedBuf)
  ) {
    return null;
  }

  return {
    studentCode: row.studentCode,
    displayName: row.displayName,
    className: row.className,
    schoolName: row.schoolName,
    active: row.active === 1,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export function getStudentAccountByCode(rawCode: string): PublicStudentAccount | null {
  const code = normalizeStudentCode(rawCode);
  if (!code) return null;
  const row = db
    .prepare(
      `SELECT studentCode, displayName, className, schoolName, active, createdAt, updatedAt
       FROM student_accounts WHERE studentCode = ?`
    )
    .get(code) as
    | {
        studentCode: string;
        displayName: string;
        className: string;
        schoolName: string;
        active: number;
        createdAt: string;
        updatedAt: string;
      }
    | undefined;

  if (!row || row.active !== 1) return null;
  return {
    studentCode: row.studentCode,
    displayName: row.displayName,
    className: row.className,
    schoolName: row.schoolName,
    active: true,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export function listStudentAccounts(): PublicStudentAccount[] {
  const rows = db
    .prepare(
      `SELECT studentCode, displayName, className, schoolName, active, createdAt, updatedAt
       FROM student_accounts
       ORDER BY createdAt DESC`
    )
    .all() as Array<{
    studentCode: string;
    displayName: string;
    className: string;
    schoolName: string;
    active: number;
    createdAt: string;
    updatedAt: string;
  }>;

  return rows.map((r) => ({
    studentCode: r.studentCode,
    displayName: r.displayName,
    className: r.className,
    schoolName: r.schoolName,
    active: r.active === 1,
    createdAt: r.createdAt,
    updatedAt: r.updatedAt,
  }));
}

export function upsertStudentAccount(input: {
  studentCode: string;
  displayName: string;
  className?: string;
  schoolName?: string;
  password: string;
  createdByUid: string;
}): PublicStudentAccount {
  const code = normalizeStudentCode(input.studentCode);
  if (!code || code.length < 2) {
    throw new Error('Mã học sinh phải có ít nhất 2 ký tự chữ hoặc số.');
  }
  const displayName = input.displayName.trim().slice(0, 120);
  if (!displayName) {
    throw new Error('Họ và tên học sinh không được để trống.');
  }
  if (!input.password || input.password.length < 4 || input.password.length > 100) {
    throw new Error('Mật khẩu cấp cho học sinh phải từ 4 đến 100 ký tự.');
  }

  const salt = crypto.randomBytes(16).toString('hex');
  const passwordHash = hashPassword(input.password, salt);
  const now = new Date().toISOString();
  const className = (input.className || '').trim().slice(0, 40);
  const schoolName = (input.schoolName || '').trim().slice(0, 120);

  db.prepare(
    `INSERT INTO student_accounts (
      studentCode, displayName, className, schoolName, passwordHash, passwordSalt, active, createdByUid, createdAt, updatedAt
    ) VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?, ?)
    ON CONFLICT(studentCode) DO UPDATE SET
      displayName = excluded.displayName,
      className = excluded.className,
      schoolName = excluded.schoolName,
      passwordHash = excluded.passwordHash,
      passwordSalt = excluded.passwordSalt,
      active = 1,
      updatedAt = excluded.updatedAt`
  ).run(
    code,
    displayName,
    className,
    schoolName,
    passwordHash,
    salt,
    input.createdByUid,
    now,
    now
  );

  markCloudMutation('students', 'upsert', code);

  return {
    studentCode: code,
    displayName,
    className,
    schoolName,
    active: true,
    createdAt: now,
    updatedAt: now,
  };
}

export function upsertStudentAccountsBatch(
  items: Array<{
    studentCode: string;
    displayName: string;
    className?: string;
    schoolName?: string;
    password: string;
    createdByUid: string;
  }>
): PublicStudentAccount[] {
  db.exec('BEGIN IMMEDIATE');
  try {
    const results: PublicStudentAccount[] = [];
    for (const item of items) {
      results.push(upsertStudentAccount(item));
    }
    db.exec('COMMIT');
    return results;
  } catch (err) {
    try {
      db.exec('ROLLBACK');
    } catch {
      // Ignore rollback errors
    }
    throw err;
  }
}

export function updateStudentAccountControl(
  rawCode: string,
  updates: {
    active?: boolean;
    newPassword?: string;
    studentCode?: string;
    displayName?: string;
    className?: string;
    schoolName?: string;
  }
): PublicStudentAccount | null {
  const currentCode = normalizeStudentCode(rawCode);
  if (!currentCode) return null;

  const existing = db
    .prepare(
      `SELECT studentCode, displayName, className, schoolName, active, createdAt, updatedAt
       FROM student_accounts WHERE studentCode = ?`
    )
    .get(currentCode) as
    | {
        studentCode: string;
        displayName: string;
        className: string;
        schoolName: string;
        active: number;
        createdAt: string;
        updatedAt: string;
      }
    | undefined;
  if (!existing) return null;

  let nextCode = currentCode;
  if (typeof updates.studentCode === 'string') {
    const normalizedNew = normalizeStudentCode(updates.studentCode);
    if (!normalizedNew || normalizedNew.length < 2) {
      throw new Error('Mã học sinh mới phải có ít nhất 2 ký tự chữ hoặc số.');
    }
    if (normalizedNew !== currentCode) {
      const conflict = db
        .prepare(`SELECT studentCode FROM student_accounts WHERE studentCode = ?`)
        .get(normalizedNew);
      if (conflict) {
        throw new Error(`Mã học sinh "${normalizedNew}" đã tồn tại. Vui lòng chọn mã khác.`);
      }
    }
    nextCode = normalizedNew;
  }

  let nextDisplayName = existing.displayName;
  if (typeof updates.displayName === 'string') {
    const trimmed = updates.displayName.trim().slice(0, 120);
    if (!trimmed) {
      throw new Error('Họ và tên học sinh không được để trống.');
    }
    nextDisplayName = trimmed;
  }

  const nextClassName =
    typeof updates.className === 'string'
      ? updates.className.trim().slice(0, 40)
      : existing.className;

  const nextSchoolName =
    typeof updates.schoolName === 'string'
      ? updates.schoolName.trim().slice(0, 120)
      : existing.schoolName;

  const nextActive =
    typeof updates.active === 'boolean' ? (updates.active ? 1 : 0) : existing.active;

  let nextPasswordHash: string | null = null;
  let nextPasswordSalt: string | null = null;
  if (typeof updates.newPassword === 'string' && updates.newPassword.length > 0) {
    if (updates.newPassword.length < 4 || updates.newPassword.length > 100) {
      throw new Error('Mật khẩu mới phải từ 4 đến 100 ký tự.');
    }
    nextPasswordSalt = crypto.randomBytes(16).toString('hex');
    nextPasswordHash = hashPassword(updates.newPassword, nextPasswordSalt);
  }

  const now = new Date().toISOString();

  db.exec('BEGIN IMMEDIATE');
  try {
    if (nextPasswordHash && nextPasswordSalt) {
      db.prepare(
        `UPDATE student_accounts
         SET studentCode = ?, displayName = ?, className = ?, schoolName = ?, active = ?,
             passwordHash = ?, passwordSalt = ?, updatedAt = ?
         WHERE studentCode = ?`
      ).run(
        nextCode,
        nextDisplayName,
        nextClassName,
        nextSchoolName,
        nextActive,
        nextPasswordHash,
        nextPasswordSalt,
        now,
        currentCode
      );
    } else {
      db.prepare(
        `UPDATE student_accounts
         SET studentCode = ?, displayName = ?, className = ?, schoolName = ?, active = ?, updatedAt = ?
         WHERE studentCode = ?`
      ).run(
        nextCode,
        nextDisplayName,
        nextClassName,
        nextSchoolName,
        nextActive,
        now,
        currentCode
      );
    }

    if (nextCode !== currentCode) {
      db.prepare(
        `UPDATE student_submissions
         SET studentCode = ?, studentName = ?, className = ?
         WHERE studentCode = ?`
      ).run(nextCode, nextDisplayName, nextClassName, currentCode);

      db.prepare(
        `UPDATE essay_attachments
         SET ownerUid = ?
         WHERE ownerUid = ?`
      ).run(nextCode, currentCode);
    } else if (
      nextDisplayName !== existing.displayName ||
      nextClassName !== existing.className
    ) {
      db.prepare(
        `UPDATE student_submissions
         SET studentName = ?, className = ?
         WHERE studentCode = ?`
      ).run(nextDisplayName, nextClassName, currentCode);
    }

    db.exec('COMMIT');
  } catch (err) {
    try {
      db.exec('ROLLBACK');
    } catch {
      // Ignore rollback errors
    }
    throw err;
  }

  if (nextCode !== currentCode) {
    markCloudMutation('students', 'delete', currentCode);
    markCloudMutation('students', 'upsert', nextCode);
    markCloudMutation('submissions', 'reconcile');
    markCloudMutation('attachments', 'reconcile');
  } else {
    markCloudMutation('students', 'upsert', nextCode);
    if (nextDisplayName !== existing.displayName || nextClassName !== existing.className) {
      markCloudMutation('submissions', 'reconcile');
    }
  }

  return {
    studentCode: nextCode,
    displayName: nextDisplayName,
    className: nextClassName,
    schoolName: nextSchoolName,
    active: nextActive === 1,
    createdAt: existing.createdAt,
    updatedAt: now,
  };
}

export function deleteStudentAccount(rawCode: string): boolean {
  const code = normalizeStudentCode(rawCode);
  if (!code) return false;
  const info = db
    .prepare(`DELETE FROM student_accounts WHERE studentCode = ?`)
    .run(code);
  if (info.changes > 0) {
    markCloudMutation('students', 'delete', code);
    return true;
  }
  return false;
}

function getSampleExamAllowAiGeometry(): boolean {
  const row = db
    .prepare(`SELECT value FROM app_settings WHERE key = 'sample_exam_allow_ai_geometry'`)
    .get() as { value: string } | undefined;
  return row?.value === '1';
}

function setSampleExamAllowAiGeometry(allow: boolean): void {
  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO app_settings (key, value, updatedAt) VALUES ('sample_exam_allow_ai_geometry', ?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updatedAt = excluded.updatedAt`
  ).run(allow ? '1' : '0', now);
  markCloudMutation('settings', 'upsert', 'sample_exam_allow_ai_geometry');
}

export function saveExamToStore(exam: ExamData): ExamData {
  const now = new Date().toISOString();
  const id = exam.id.replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 128);
  const cleanClass = cleanClassFilterName(exam.className || '');
  const cleanGrade = normalizeGradeValue(exam.grade, 'LỚP 9');
  const existing = getStoreExamById(id);
  const allowAiGeometryDraw =
    exam.allowAiGeometryDraw !== undefined
      ? Boolean(exam.allowAiGeometryDraw)
      : Boolean(existing?.allowAiGeometryDraw);
  const clean: ExamData = {
    ...exam,
    id,
    title: exam.title.trim().slice(0, 200),
    school: (exam.school || '').trim().slice(0, 160),
    examCode: (exam.examCode || '').trim().slice(0, 60),
    schoolYear: (exam.schoolYear || '').trim().slice(0, 60),
    subject: (exam.subject || 'TOÁN HỌC').trim().slice(0, 100),
    grade: cleanGrade,
    className: cleanClass || undefined,
    durationMinutes: Math.min(300, Math.max(5, Math.round(exam.durationMinutes || 90))),
    isPublished: Boolean(exam.isPublished),
    allowAiGeometryDraw,
    sourceFileName: (exam.sourceFileName || '').trim().slice(0, 200),
    sections: exam.sections.slice(0, 10),
    createdAt: now,
    updatedAt: now,
  };

  db.prepare(
    `INSERT INTO published_exams (
      id, authorId, title, school, examCode, schoolYear, subject, grade, className, durationMinutes, isPublished, allowAiGeometryDraw, sourceFileName, sectionsJson, createdAt, updatedAt
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      title = excluded.title,
      school = excluded.school,
      examCode = excluded.examCode,
      schoolYear = excluded.schoolYear,
      subject = excluded.subject,
      grade = excluded.grade,
      className = excluded.className,
      durationMinutes = excluded.durationMinutes,
      isPublished = excluded.isPublished,
      allowAiGeometryDraw = excluded.allowAiGeometryDraw,
      sourceFileName = excluded.sourceFileName,
      sectionsJson = excluded.sectionsJson,
      updatedAt = excluded.updatedAt`
  ).run(
    clean.id,
    clean.authorId,
    clean.title,
    clean.school,
    clean.examCode,
    clean.schoolYear,
    clean.subject,
    clean.grade,
    cleanClass,
    clean.durationMinutes,
    clean.isPublished ? 1 : 0,
    clean.allowAiGeometryDraw ? 1 : 0,
    clean.sourceFileName || '',
    JSON.stringify(clean.sections),
    now,
    now
  );

  markCloudMutation('exams', 'upsert', clean.id);

  return clean;
}

export function updateStoreExamClassification(
  examId: string,
  updates: {
    title?: string;
    examCode?: string;
    subject?: string;
    grade?: string;
    className?: string;
    durationMinutes?: number;
    allowAiGeometryDraw?: boolean;
  }
): ExamData | null {
  if (!examId) return null;
  if (examId === SAMPLE_EXAM_ID) {
    if (typeof updates.allowAiGeometryDraw === 'boolean') {
      return updateStoreExamAiGeometryPermission(examId, updates.allowAiGeometryDraw);
    }
    return null;
  }
  const existing = getStoreExamById(examId);
  if (!existing) return null;

  const now = new Date().toISOString();
  const nextTitle =
    typeof updates.title === 'string' && updates.title.trim()
      ? updates.title.trim().slice(0, 200)
      : existing.title;
  const nextExamCode =
    typeof updates.examCode === 'string'
      ? updates.examCode.trim().slice(0, 60)
      : existing.examCode;
  const nextSubject =
    typeof updates.subject === 'string' && updates.subject.trim()
      ? updates.subject.trim().slice(0, 100)
      : existing.subject;
  const nextGrade =
    typeof updates.grade === 'string'
      ? normalizeGradeValue(updates.grade, existing.grade || 'LỚP 9')
      : existing.grade;
  const nextClass =
    updates.className !== undefined
      ? cleanClassFilterName(updates.className)
      : cleanClassFilterName(existing.className || '');
  const nextDuration =
    typeof updates.durationMinutes === 'number' && !Number.isNaN(updates.durationMinutes)
      ? Math.min(300, Math.max(5, Math.round(updates.durationMinutes)))
      : existing.durationMinutes;
  const nextAllowAi =
    typeof updates.allowAiGeometryDraw === 'boolean'
      ? updates.allowAiGeometryDraw
      : Boolean(existing.allowAiGeometryDraw);

  db.prepare(
    `UPDATE published_exams
     SET title = ?, examCode = ?, subject = ?, grade = ?, className = ?, durationMinutes = ?, allowAiGeometryDraw = ?, updatedAt = ?
     WHERE id = ?`
  ).run(
    nextTitle,
    nextExamCode,
    nextSubject,
    nextGrade,
    nextClass,
    nextDuration,
    nextAllowAi ? 1 : 0,
    now,
    existing.id
  );

  markCloudMutation('exams', 'upsert', existing.id);

  return {
    ...existing,
    title: nextTitle,
    examCode: nextExamCode,
    subject: nextSubject,
    grade: nextGrade,
    className: nextClass || undefined,
    durationMinutes: nextDuration,
    allowAiGeometryDraw: nextAllowAi,
    updatedAt: now,
  };
}

export function updateStoreExamAiGeometryPermission(
  examId: string,
  allowAiGeometryDraw: boolean
): ExamData | null {
  if (!examId) return null;
  if (examId === SAMPLE_EXAM_ID) {
    setSampleExamAllowAiGeometry(allowAiGeometryDraw);
    return {
      ...SAMPLE_MATH9_EXAM,
      allowAiGeometryDraw,
    };
  }
  const existing = getStoreExamById(examId);
  if (!existing) return null;
  const now = new Date().toISOString();
  db.prepare(
    `UPDATE published_exams SET allowAiGeometryDraw = ?, updatedAt = ? WHERE id = ?`
  ).run(allowAiGeometryDraw ? 1 : 0, now, existing.id);
  markCloudMutation('exams', 'upsert', existing.id);
  return {
    ...existing,
    allowAiGeometryDraw,
    updatedAt: now,
  };
}

export function listStoreExams(publishedOnly: boolean): ExamData[] {
  const rows = (
    publishedOnly
      ? db
          .prepare(
            `SELECT * FROM published_exams WHERE isPublished = 1 ORDER BY createdAt DESC LIMIT 100`
          )
          .all()
      : db
          .prepare(`SELECT * FROM published_exams ORDER BY createdAt DESC LIMIT 100`)
          .all()
  ) as Array<{
    id: string;
    authorId: string;
    title: string;
    school: string;
    examCode: string;
    schoolYear: string;
    subject: string;
    grade: string;
    className?: string;
    durationMinutes: number;
    isPublished: number;
    allowAiGeometryDraw?: number;
    sourceFileName: string;
    sectionsJson: string;
    createdAt: string;
    updatedAt: string;
  }>;

  const sampleAllowAi = getSampleExamAllowAiGeometry();
  const list: ExamData[] = [
    {
      ...SAMPLE_MATH9_EXAM,
      allowAiGeometryDraw: sampleAllowAi,
    },
  ];
  const seen = new Set<string>([SAMPLE_EXAM_ID]);

  for (const r of rows) {
    if (seen.has(r.id)) continue;
    seen.add(r.id);
    const cleanClass = cleanClassFilterName(r.className || '');
    list.push({
      id: r.id,
      authorId: r.authorId,
      title: r.title,
      school: r.school,
      examCode: r.examCode,
      schoolYear: r.schoolYear,
      subject: r.subject,
      grade: normalizeGradeValue(r.grade, 'LỚP 9'),
      className: cleanClass || undefined,
      durationMinutes: r.durationMinutes,
      isPublished: r.isPublished === 1,
      allowAiGeometryDraw: r.allowAiGeometryDraw === 1,
      sourceFileName: r.sourceFileName,
      sections: JSON.parse(r.sectionsJson) as ExamSection[],
      createdAt: r.createdAt,
      updatedAt: r.updatedAt,
    });
  }

  return list;
}

export function getStoreExamById(examId: string): ExamData | null {
  if (examId === SAMPLE_EXAM_ID) {
    return {
      ...SAMPLE_MATH9_EXAM,
      allowAiGeometryDraw: getSampleExamAllowAiGeometry(),
    };
  }
  const row = db
    .prepare(`SELECT * FROM published_exams WHERE id = ?`)
    .get(examId) as
    | {
        id: string;
        authorId: string;
        title: string;
        school: string;
        examCode: string;
        schoolYear: string;
        subject: string;
        grade: string;
        className?: string;
        durationMinutes: number;
        isPublished: number;
        allowAiGeometryDraw?: number;
        sourceFileName: string;
        sectionsJson: string;
        createdAt: string;
        updatedAt: string;
      }
    | undefined;
  if (!row) return null;
  const cleanClass = cleanClassFilterName(row.className || '');
  return {
    id: row.id,
    authorId: row.authorId,
    title: row.title,
    school: row.school,
    examCode: row.examCode,
    schoolYear: row.schoolYear,
    subject: row.subject,
    grade: normalizeGradeValue(row.grade, 'LỚP 9'),
    className: cleanClass || undefined,
    durationMinutes: row.durationMinutes,
    isPublished: row.isPublished === 1,
    allowAiGeometryDraw: row.allowAiGeometryDraw === 1,
    sourceFileName: row.sourceFileName,
    sections: JSON.parse(row.sectionsJson) as ExamSection[],
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export function deleteStoreExam(examId: string): boolean {
  if (examId === SAMPLE_EXAM_ID) return false;
  db.prepare(`DELETE FROM class_exam_assignments WHERE examId = ?`).run(examId);
  const info = db.prepare(`DELETE FROM published_exams WHERE id = ?`).run(examId);
  if (info.changes > 0) {
    markCloudMutation('exams', 'delete', examId);
    markCloudMutation('assignments', 'reconcile');
    return true;
  }
  return false;
}

export function stripExamAnswerKeys(exam: ExamData): ExamData {
  return {
    ...exam,
    sections: exam.sections.map((sec) => ({
      ...sec,
      questions: sec.questions.map((q) => ({
        id: q.id,
        number: q.number,
        type: q.type,
        points: q.points,
        prompt: q.prompt,
        options: q.options,
        subItems: q.subItems?.map((item) => ({
          key: item.key,
          text: item.text,
          // Keep boolean shape cleanly hidden via false placeholder during active exam
          correctAnswer: false,
        })),
        diagramType: q.diagramType,
      })),
    })),
  };
}

export function createStudentSubmissionRecord(input: {
  exam: ExamData;
  answers: StudentAnswersMap;
  attachmentIdsByQuestion?: Record<string, string[]>;
  durationSeconds: number;
  student: PublicStudentAccount;
}): ExamSubmission {
  const cleanAnswers: StudentAnswersMap = {};
  let keyCount = 0;
  for (const [k, v] of Object.entries(input.answers || {})) {
    if (keyCount >= 120) break;
    if (typeof v === 'string' && v.trim().length > 0) {
      cleanAnswers[k.slice(0, 60)] = v.slice(0, 4000);
      keyCount += 1;
    }
  }

  const summary = gradeExamAttempt(input.exam, cleanAnswers);
  const id = `sub-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`;
  const now = new Date().toISOString();
  const durationSeconds = Math.max(0, Math.min(36000, Math.round(input.durationSeconds || 0)));
  const examTitle = `${input.exam.title} (${input.exam.examCode || input.exam.subject})`.slice(0, 200);

  const variantCode = typeof input.exam.variantCode === 'string' ? input.exam.variantCode.trim() : '';

  db.prepare(
    `INSERT INTO student_submissions (
      id, studentCode, studentName, className, examId, examTitle, variantCode, answersJson,
      mcqScore, tfScore, shortScore, autoTotalScore, maxAutoScore, essayMaxScore,
      essayAttachmentsJson, teacherFeedback, durationSeconds, status, submittedAt, updatedAt
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '{}', '', ?, 'submitted', ?, ?)`
  ).run(
    id,
    input.student.studentCode,
    input.student.displayName,
    input.student.className,
    input.exam.id,
    examTitle,
    variantCode,
    JSON.stringify(cleanAnswers),
    summary.mcqScore,
    summary.tfScore,
    summary.shortScore,
    summary.autoTotalScore,
    summary.maxAutoScore,
    summary.essayMaxScore,
    durationSeconds,
    now,
    now
  );

  const linkedAttachments = input.attachmentIdsByQuestion
    ? linkAttachmentsToSubmission(
        id,
        input.exam.id,
        input.student.studentCode,
        input.attachmentIdsByQuestion
      )
    : {};
  const hasAttachments = Object.keys(linkedAttachments).length > 0;
  markCloudMutation('submissions', 'upsert', id);

  return {
    id,
    studentUid: input.student.studentCode,
    studentName: input.student.displayName,
    studentCode: input.student.studentCode,
    className: input.student.className,
    examId: input.exam.id,
    examTitle,
    variantCode: variantCode || undefined,
    answers: cleanAnswers,
    essayAttachments: hasAttachments ? linkedAttachments : undefined,
    mcqScore: summary.mcqScore,
    tfScore: summary.tfScore,
    shortScore: summary.shortScore,
    autoTotalScore: summary.autoTotalScore,
    maxAutoScore: summary.maxAutoScore,
    essayMaxScore: summary.essayMaxScore,
    durationSeconds,
    status: 'submitted',
    submittedAt: now,
    updatedAt: now,
  };
}

function rowToSubmission(row: {
  id: string;
  studentCode: string;
  studentName: string;
  className: string;
  examId: string;
  examTitle: string;
  variantCode?: string;
  answersJson: string;
  mcqScore: number;
  tfScore: number;
  shortScore: number;
  autoTotalScore: number;
  maxAutoScore: number;
  essayScore: number | null;
  essayMaxScore: number;
  essayDetailsJson?: string;
  essayAttachmentsJson?: string;
  teacherFeedback: string;
  durationSeconds: number;
  status: string;
  submittedAt: string;
  updatedAt: string;
}): ExamSubmission {
  let parsedDetails: EssayGradingMap | undefined;
  if (row.essayDetailsJson && row.essayDetailsJson !== '{}') {
    try {
      const obj = JSON.parse(row.essayDetailsJson) as EssayGradingMap;
      if (obj && typeof obj === 'object' && Object.keys(obj).length > 0) {
        parsedDetails = obj;
      }
    } catch {
      parsedDetails = undefined;
    }
  }

  let parsedAttachments: EssayAttachmentsMap | undefined;
  if (row.essayAttachmentsJson && row.essayAttachmentsJson !== '{}') {
    try {
      const obj = JSON.parse(row.essayAttachmentsJson) as EssayAttachmentsMap;
      if (obj && typeof obj === 'object' && Object.keys(obj).length > 0) {
        parsedAttachments = obj;
      }
    } catch {
      parsedAttachments = undefined;
    }
  }

  return {
    id: row.id,
    studentUid: row.studentCode,
    studentName: row.studentName,
    studentCode: row.studentCode,
    className: row.className,
    examId: row.examId,
    examTitle: row.examTitle,
    variantCode: row.variantCode || undefined,
    answers: JSON.parse(row.answersJson) as StudentAnswersMap,
    essayAttachments: parsedAttachments,
    mcqScore: row.mcqScore,
    tfScore: row.tfScore,
    shortScore: row.shortScore,
    autoTotalScore: row.autoTotalScore,
    maxAutoScore: row.maxAutoScore,
    essayScore: typeof row.essayScore === 'number' ? row.essayScore : undefined,
    essayMaxScore: row.essayMaxScore,
    essayDetails: parsedDetails,
    teacherFeedback: row.teacherFeedback || undefined,
    durationSeconds: row.durationSeconds,
    status: row.status === 'graded' ? 'graded' : 'submitted',
    submittedAt: row.submittedAt,
    updatedAt: row.updatedAt,
  };
}

export function sanitizeEssayDetails(raw: unknown): EssayGradingMap {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const result: EssayGradingMap = {};
  const validStatuses = new Set<EssayReviewStatus>([
    'correct',
    'partial',
    'incorrect',
    'blank',
  ]);

  let qCount = 0;
  for (const [qIdRaw, val] of Object.entries(raw as Record<string, unknown>)) {
    if (qCount >= 30) break;
    if (!val || typeof val !== 'object') continue;
    const rec = val as Record<string, unknown>;
    const qId = qIdRaw.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 60);
    if (!qId) continue;

    const maxPoints = Number(Math.max(0, Math.min(20, Number(rec.maxPoints) || 0)).toFixed(2));
    const rawItems = Array.isArray(rec.items) ? rec.items.slice(0, 20) : [];
    const items: EssayItemGrade[] = [];

    for (let idx = 0; idx < rawItems.length; idx += 1) {
      const itemObj = rawItems[idx];
      if (!itemObj || typeof itemObj !== 'object') continue;
      const it = itemObj as Record<string, unknown>;
      const itemMax = Number(Math.max(0, Math.min(20, Number(it.maxPoints) || 0)).toFixed(2));
      const itemScore = Number(
        Math.max(0, Math.min(itemMax, Number(it.score) || 0)).toFixed(2)
      );
      const itemId =
        typeof it.itemId === 'string' && it.itemId.trim()
          ? it.itemId.trim().slice(0, 40)
          : `y${idx + 1}`;
      const label =
        typeof it.label === 'string' && it.label.trim()
          ? it.label.trim().slice(0, 80)
          : `Ý ${idx + 1}`;
      const description =
        typeof it.description === 'string'
          ? it.description.trim().slice(0, 300)
          : undefined;
      const redInkComment =
        typeof it.redInkComment === 'string'
          ? it.redInkComment.trim().slice(0, 1000)
          : '';
      const status =
        typeof it.status === 'string' && validStatuses.has(it.status as EssayReviewStatus)
          ? (it.status as EssayReviewStatus)
          : undefined;

      items.push({
        itemId,
        label,
        description,
        maxPoints: itemMax,
        score: itemScore,
        redInkComment,
        aiReviewed: Boolean(it.aiReviewed),
        status,
      });
    }

    const itemsSum = Number(
      items.reduce((acc, item) => acc + item.score, 0).toFixed(2)
    );
    const qScore =
      items.length > 0
        ? Number(Math.min(maxPoints || 20, itemsSum).toFixed(2))
        : Number(Math.max(0, Math.min(maxPoints || 20, Number(rec.score) || 0)).toFixed(2));

    const qGrade: EssayQuestionGrade = {
      questionId: qId,
      questionNumber: Math.max(1, Math.min(200, Math.round(Number(rec.questionNumber) || 1))),
      maxPoints,
      score: qScore,
      redInkComment:
        typeof rec.redInkComment === 'string'
          ? rec.redInkComment.trim().slice(0, 1200)
          : '',
      items,
    };

    result[qId] = qGrade;
    qCount += 1;
  }

  return result;
}

export function getStoreSubmissionById(submissionId: string): ExamSubmission | null {
  const row = db
    .prepare(`SELECT * FROM student_submissions WHERE id = ?`)
    .get(submissionId) as Parameters<typeof rowToSubmission>[0] | undefined;
  return row ? rowToSubmission(row) : null;
}

export function listSubmissionsByStudentCode(rawCode: string): ExamSubmission[] {
  const code = normalizeStudentCode(rawCode);
  if (!code) return [];
  const rows = db
    .prepare(
      `SELECT * FROM student_submissions WHERE studentCode = ? ORDER BY submittedAt DESC LIMIT 50`
    )
    .all(code) as Array<Parameters<typeof rowToSubmission>[0]>;
  return rows.map(rowToSubmission);
}

export function listAllStoreSubmissions(): ExamSubmission[] {
  const rows = db
    .prepare(`SELECT * FROM student_submissions ORDER BY submittedAt DESC LIMIT 200`)
    .all() as Array<Parameters<typeof rowToSubmission>[0]>;
  return rows.map(rowToSubmission);
}

export function gradeStoreSubmission(
  submissionId: string,
  essayScore: number,
  teacherFeedback: string,
  essayDetails?: EssayGradingMap
): ExamSubmission | null {
  const row = db
    .prepare(`SELECT * FROM student_submissions WHERE id = ?`)
    .get(submissionId) as Parameters<typeof rowToSubmission>[0] | undefined;
  if (!row) return null;

  const cleanDetails = essayDetails ? sanitizeEssayDetails(essayDetails) : undefined;
  const computedFromDetails =
    cleanDetails && Object.keys(cleanDetails).length > 0
      ? Object.values(cleanDetails).reduce((acc, q) => acc + q.score, 0)
      : essayScore;

  const cleanScore = Number(
    Math.max(0, Math.min(row.essayMaxScore, computedFromDetails)).toFixed(2)
  );
  const cleanFeedback = teacherFeedback.trim().slice(0, 2000);
  const detailsJson = cleanDetails ? JSON.stringify(cleanDetails) : row.essayDetailsJson || '{}';
  const now = new Date().toISOString();

  db.prepare(
    `UPDATE student_submissions
     SET essayScore = ?, teacherFeedback = ?, essayDetailsJson = ?, status = 'graded', updatedAt = ?
     WHERE id = ?`
  ).run(cleanScore, cleanFeedback, detailsJson, now, submissionId);

  const updated = db
    .prepare(`SELECT * FROM student_submissions WHERE id = ?`)
    .get(submissionId) as Parameters<typeof rowToSubmission>[0];
  markCloudMutation('submissions', 'upsert', submissionId);
  return rowToSubmission(updated);
}

export function deleteStoreSubmission(
  submissionId: string,
  options?: { studentCode?: string; allowGraded?: boolean }
): {
  deleted: boolean;
  hadStoreRow: boolean;
  reason?: 'not_found' | 'forbidden' | 'already_graded';
} {
  const cleanId = submissionId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 128);
  if (!cleanId) {
    return { deleted: false, hadStoreRow: false, reason: 'not_found' };
  }

  const row = db
    .prepare(`SELECT id, studentCode, status FROM student_submissions WHERE id = ?`)
    .get(cleanId) as { id: string; studentCode: string; status: string } | undefined;

  if (options?.studentCode) {
    if (!row) {
      return { deleted: false, hadStoreRow: false, reason: 'not_found' };
    }
    if (row.studentCode !== normalizeStudentCode(options.studentCode)) {
      return { deleted: false, hadStoreRow: true, reason: 'forbidden' };
    }
    if (!options.allowGraded && row.status === 'graded') {
      return { deleted: false, hadStoreRow: true, reason: 'already_graded' };
    }
  }

  const attachmentRows = db
    .prepare(`SELECT id, storedFileName FROM essay_attachments WHERE submissionId = ?`)
    .all(cleanId) as unknown as Array<{ id: string; storedFileName: string }>;

  for (const att of attachmentRows) {
    try {
      const filePath = resolveSafeUploadPath(att.storedFileName);
      if (fs.existsSync(filePath)) {
        fs.unlinkSync(filePath);
      }
    } catch {
      // Ignore missing or unreadable file on disk
    }
  }

  db.prepare(`DELETE FROM essay_attachments WHERE submissionId = ?`).run(cleanId);
  db.prepare(`DELETE FROM essay_grading_overrides WHERE submissionId = ?`).run(cleanId);
  const info = db.prepare(`DELETE FROM student_submissions WHERE id = ?`).run(cleanId);

  const deleted = info.changes > 0 || attachmentRows.length > 0;
  if (deleted) {
    markCloudMutation('submissions', 'delete', cleanId);
    markCloudMutation('overrides', 'delete', cleanId);
    if (attachmentRows.length > 0) {
      markCloudMutation('attachments', 'reconcile');
    }
  }

  return {
    deleted,
    hadStoreRow: Boolean(row),
  };
}

export function upsertOverrideSubmissionGrade(
  submissionId: string,
  essayScore: number,
  teacherFeedback: string,
  essayDetails: EssayGradingMap
): {
  submissionId: string;
  essayScore: number;
  teacherFeedback: string;
  essayDetails: EssayGradingMap;
} {
  const cleanDetails = sanitizeEssayDetails(essayDetails);
  const computedFromDetails =
    Object.keys(cleanDetails).length > 0
      ? Object.values(cleanDetails).reduce((acc, q) => acc + q.score, 0)
      : essayScore;
  const cleanScore = Number(Math.max(0, Math.min(20, computedFromDetails)).toFixed(2));
  const cleanFeedback = teacherFeedback.trim().slice(0, 2000);
  const now = new Date().toISOString();
  const cleanId = submissionId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 128);

  db.prepare(
    `INSERT INTO essay_grading_overrides (
      submissionId, essayScore, teacherFeedback, essayDetailsJson, updatedAt
    ) VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(submissionId) DO UPDATE SET
      essayScore = excluded.essayScore,
      teacherFeedback = excluded.teacherFeedback,
      essayDetailsJson = excluded.essayDetailsJson,
      updatedAt = excluded.updatedAt`
  ).run(cleanId, cleanScore, cleanFeedback, JSON.stringify(cleanDetails), now);

  markCloudMutation('overrides', 'upsert', cleanId);

  return {
    submissionId: cleanId,
    essayScore: cleanScore,
    teacherFeedback: cleanFeedback,
    essayDetails: cleanDetails,
  };
}

export function getGradingOverridesMap(): Record<
  string,
  { essayScore: number; teacherFeedback: string; essayDetails: EssayGradingMap }
> {
  const rows = db
    .prepare(`SELECT submissionId, essayScore, teacherFeedback, essayDetailsJson FROM essay_grading_overrides`)
    .all() as Array<{
    submissionId: string;
    essayScore: number;
    teacherFeedback: string;
    essayDetailsJson: string;
  }>;

  const map: Record<
    string,
    { essayScore: number; teacherFeedback: string; essayDetails: EssayGradingMap }
  > = {};

  for (const r of rows) {
    let parsed: EssayGradingMap = {};
    try {
      parsed = JSON.parse(r.essayDetailsJson) as EssayGradingMap;
    } catch {
      parsed = {};
    }
    map[r.submissionId] = {
      essayScore: r.essayScore,
      teacherFeedback: r.teacherFeedback,
      essayDetails: parsed,
    };
  }

  return map;
}

export interface StoredEssayAttachmentRow {
  id: string;
  ownerUid: string;
  examId: string;
  questionId: string;
  submissionId: string;
  fileName: string;
  mimeType: string;
  kind: EssayAttachmentKind;
  sizeBytes: number;
  storedFileName: string;
  extractedText: string;
  createdAt: string;
}

export function resolveSafeUploadPath(storedFileName: string): string {
  const safeBase = path.basename(storedFileName).replace(/[^a-zA-Z0-9._-]/g, '');
  if (!safeBase) {
    throw new Error('Tên tệp lưu trữ không hợp lệ.');
  }
  const resolved = path.resolve(UPLOADS_DIR, safeBase);
  if (!resolved.startsWith(UPLOADS_DIR + path.sep)) {
    throw new Error('Đường dẫn tệp vượt quá phạm vi cho phép.');
  }
  return resolved;
}

export function saveEssayAttachmentRecord(input: {
  ownerUid: string;
  examId: string;
  questionId: string;
  fileName: string;
  mimeType: string;
  kind: EssayAttachmentKind;
  extension: string;
  buffer: Buffer;
  extractedText?: string;
}): EssayAttachment {
  const id = `att-${Date.now()}-${crypto.randomBytes(6).toString('hex')}`;
  const safeExt = input.extension.replace(/[^a-z0-9]/gi, '').toLowerCase() || 'bin';
  const storedFileName = `${id}.${safeExt}`;
  const fullPath = resolveSafeUploadPath(storedFileName);
  fs.writeFileSync(fullPath, input.buffer);

  const cleanFileName = input.fileName.replace(/[\r\n<>:"/\\|?*]+/g, '_').trim().slice(0, 160) || `bai-lam.${safeExt}`;
  const cleanQuestionId = input.questionId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 60);
  const cleanExamId = input.examId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 128);
  const cleanText = (input.extractedText || '').trim().slice(0, 20000);
  const now = new Date().toISOString();

  db.prepare(
    `INSERT INTO essay_attachments (
      id, ownerUid, examId, questionId, submissionId, fileName, mimeType, kind, sizeBytes, storedFileName, extractedText, createdAt
    ) VALUES (?, ?, ?, ?, '', ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    id,
    input.ownerUid,
    cleanExamId,
    cleanQuestionId,
    cleanFileName,
    input.mimeType,
    input.kind,
    input.buffer.length,
    storedFileName,
    cleanText,
    now
  );

  markCloudMutation('attachments', 'upsert', id);

  return {
    id,
    questionId: cleanQuestionId,
    fileName: cleanFileName,
    mimeType: input.mimeType,
    kind: input.kind,
    sizeBytes: input.buffer.length,
    url: `/api/essay-attachments/${encodeURIComponent(id)}`,
    extractedText: cleanText ? cleanText.slice(0, 2000) : undefined,
    uploadedAt: now,
  };
}

export function getEssayAttachmentRecord(id: string): StoredEssayAttachmentRow | null {
  const cleanId = id.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 80);
  if (!cleanId) return null;
  const row = db
    .prepare(`SELECT * FROM essay_attachments WHERE id = ?`)
    .get(cleanId) as unknown as StoredEssayAttachmentRow | undefined;
  return row || null;
}

export function deleteEssayAttachmentRecord(id: string, ownerUid: string): boolean {
  const existing = getEssayAttachmentRecord(id);
  if (!existing) return false;
  if (existing.ownerUid !== ownerUid || existing.submissionId !== '') {
    return false;
  }

  try {
    const filePath = resolveSafeUploadPath(existing.storedFileName);
    if (fs.existsSync(filePath)) {
      fs.unlinkSync(filePath);
    }
  } catch {
    // Ignore filesystem missing file edge case
  }

  const info = db.prepare(`DELETE FROM essay_attachments WHERE id = ?`).run(existing.id);
  if (info.changes > 0) {
    markCloudMutation('attachments', 'delete', existing.id);
    return true;
  }
  return false;
}

export function linkAttachmentsToSubmission(
  submissionId: string,
  examId: string,
  ownerUid: string,
  attachmentIdsByQuestion: Record<string, string[]>
): EssayAttachmentsMap {
  const result: EssayAttachmentsMap = {};
  if (!attachmentIdsByQuestion || typeof attachmentIdsByQuestion !== 'object') {
    return result;
  }

  const cleanSubId = submissionId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 128);
  const cleanExamId = examId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 128);
  let totalLinked = 0;

  for (const [qIdRaw, idList] of Object.entries(attachmentIdsByQuestion)) {
    if (!Array.isArray(idList) || totalLinked >= 20) continue;
    const qId = qIdRaw.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 60);
    if (!qId) continue;

    const listForQuestion: EssayAttachment[] = [];
    for (const rawAttId of idList.slice(0, 5)) {
      if (totalLinked >= 20 || typeof rawAttId !== 'string') break;
      const row = getEssayAttachmentRecord(rawAttId);
      if (!row) continue;
      if (row.ownerUid !== ownerUid || row.examId !== cleanExamId) continue;
      if (row.submissionId && row.submissionId !== cleanSubId) continue;

      db.prepare(`UPDATE essay_attachments SET submissionId = ?, questionId = ? WHERE id = ?`).run(
        cleanSubId,
        qId,
        row.id
      );
      markCloudMutation('attachments', 'upsert', row.id);

      listForQuestion.push({
        id: row.id,
        questionId: qId,
        fileName: row.fileName,
        mimeType: row.mimeType,
        kind: row.kind,
        sizeBytes: row.sizeBytes,
        url: `/api/essay-attachments/${encodeURIComponent(row.id)}`,
        extractedText: row.extractedText ? row.extractedText.slice(0, 2000) : undefined,
        uploadedAt: row.createdAt,
      });
      totalLinked += 1;
    }

    if (listForQuestion.length > 0) {
      result[qId] = listForQuestion;
    }
  }

  if (Object.keys(result).length > 0) {
    db.prepare(`UPDATE student_submissions SET essayAttachmentsJson = ? WHERE id = ?`).run(
      JSON.stringify(result),
      cleanSubId
    );
    markCloudMutation('submissions', 'upsert', cleanSubId);
  }

  return result;
}

export function getAttachmentsBySubmissionId(submissionId: string): {
  byQuestion: EssayAttachmentsMap;
  rowsByQuestion: Record<string, StoredEssayAttachmentRow[]>;
} {
  const cleanSubId = submissionId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 128);
  if (!cleanSubId) return { byQuestion: {}, rowsByQuestion: {} };

  const rows = db
    .prepare(`SELECT * FROM essay_attachments WHERE submissionId = ? ORDER BY createdAt ASC`)
    .all(cleanSubId) as unknown as StoredEssayAttachmentRow[];

  const byQuestion: EssayAttachmentsMap = {};
  const rowsByQuestion: Record<string, StoredEssayAttachmentRow[]> = {};

  for (const row of rows) {
    if (!byQuestion[row.questionId]) {
      byQuestion[row.questionId] = [];
      rowsByQuestion[row.questionId] = [];
    }
    byQuestion[row.questionId].push({
      id: row.id,
      questionId: row.questionId,
      fileName: row.fileName,
      mimeType: row.mimeType,
      kind: row.kind,
      sizeBytes: row.sizeBytes,
      url: `/api/essay-attachments/${encodeURIComponent(row.id)}`,
      extractedText: row.extractedText ? row.extractedText.slice(0, 2000) : undefined,
      uploadedAt: row.createdAt,
    });
    rowsByQuestion[row.questionId].push(row);
  }

  return { byQuestion, rowsByQuestion };
}

export function getAllSubmissionAttachmentsMap(): Record<string, EssayAttachmentsMap> {
  const rows = db
    .prepare(`SELECT * FROM essay_attachments WHERE submissionId != '' ORDER BY createdAt ASC`)
    .all() as unknown as StoredEssayAttachmentRow[];

  const map: Record<string, EssayAttachmentsMap> = {};
  for (const row of rows) {
    if (!map[row.submissionId]) map[row.submissionId] = {};
    if (!map[row.submissionId][row.questionId]) map[row.submissionId][row.questionId] = [];
    map[row.submissionId][row.questionId].push({
      id: row.id,
      questionId: row.questionId,
      fileName: row.fileName,
      mimeType: row.mimeType,
      kind: row.kind,
      sizeBytes: row.sizeBytes,
      url: `/api/essay-attachments/${encodeURIComponent(row.id)}`,
      extractedText: row.extractedText ? row.extractedText.slice(0, 2000) : undefined,
      uploadedAt: row.createdAt,
    });
  }
  return map;
}

// --- Matrix & Question Bank Helpers ---
const DEFAULT_MATRIX_IDS = new Set(DEFAULT_MATRICES_BY_GRADE.map((m) => m.id));

function rowToMatrix(row: {
  id: string;
  name: string;
  subject: string;
  grade: string;
  className?: string;
  semester: string;
  sourceFileName: string;
  isDefault: number;
  unitsJson: string;
  createdAt: string;
  updatedAt: string;
}): ExamMatrix {
  const cleanClass = cleanClassFilterName(row.className || '');
  return {
    id: row.id,
    name: row.name,
    subject: row.subject,
    grade: normalizeGradeValue(row.grade, 'LỚP 9'),
    className: cleanClass || undefined,
    semester: row.semester,
    sourceFileName: row.sourceFileName || undefined,
    isDefault: row.isDefault === 1 || DEFAULT_MATRIX_IDS.has(row.id),
    units: JSON.parse(row.unitsJson) as MatrixUnit[],
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export function listExamMatrices(filters?: { grade?: string; className?: string }): ExamMatrix[] {
  const rows = db
    .prepare(`SELECT * FROM exam_matrices ORDER BY isDefault DESC, grade ASC, createdAt DESC LIMIT 80`)
    .all() as unknown as Array<Parameters<typeof rowToMatrix>[0]>;
  let items = rows.map(rowToMatrix);

  if (filters?.grade) {
    const targetGradeNum = extractGradeNumber(filters.grade);
    const targetNorm = normalizeGradeValue(filters.grade, '');
    items = items.filter((m) => {
      if (targetGradeNum) return extractGradeNumber(m.grade) === targetGradeNum;
      return m.grade.toUpperCase() === targetNorm;
    });
  }

  if (filters?.className) {
    if (filters.className === '__GENERAL__') {
      items = items.filter((m) => !m.className);
    } else {
      const targetKey = normalizeClassFilterKey(filters.className);
      items = items.filter((m) => normalizeClassFilterKey(m.className) === targetKey);
    }
  }

  return items;
}

export function getExamMatrixById(matrixId: string): ExamMatrix | null {
  const cleanId = matrixId.replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 128);
  if (!cleanId) return null;
  const row = db
    .prepare(`SELECT * FROM exam_matrices WHERE id = ?`)
    .get(cleanId) as unknown as Parameters<typeof rowToMatrix>[0] | undefined;
  return row ? rowToMatrix(row) : null;
}

export function saveExamMatrix(input: {
  id?: string;
  name: string;
  subject: string;
  grade: string;
  className?: string;
  semester: string;
  sourceFileName?: string;
  units: MatrixUnit[];
  createdByUid: string;
}): ExamMatrix {
  const now = new Date().toISOString();
  const id = (
    input.id && input.id.trim()
      ? input.id.trim()
      : `matrix-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`
  )
    .replace(/[^a-zA-Z0-9_-]/g, '-')
    .slice(0, 128);

  const cleanUnits: MatrixUnit[] = (input.units || []).slice(0, 40).map((u, idx) => ({
    id: (u.id || `u${idx + 1}`).replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 60),
    order: Number(u.order) || idx + 1,
    topicName: String(u.topicName || 'Chủ đề').trim().slice(0, 200),
    unitName: String(u.unitName || 'Đơn vị kiến thức').trim().slice(0, 400),
    scorePercent: Math.max(0, Math.min(100, Number(u.scorePercent) || 0)),
    requirements: {
      ...(u.requirements?.NB ? { NB: String(u.requirements.NB).trim().slice(0, 600) } : {}),
      ...(u.requirements?.TH ? { TH: String(u.requirements.TH).trim().slice(0, 600) } : {}),
      ...(u.requirements?.VD ? { VD: String(u.requirements.VD).trim().slice(0, 600) } : {}),
    },
    slots: {
      mcq: {
        NB: Math.max(0, Math.round(Number(u.slots?.mcq?.NB) || 0)),
        TH: Math.max(0, Math.round(Number(u.slots?.mcq?.TH) || 0)),
        VD: Math.max(0, Math.round(Number(u.slots?.mcq?.VD) || 0)),
      },
      true_false: {
        NB: Math.max(0, Math.round(Number(u.slots?.true_false?.NB) || 0)),
        TH: Math.max(0, Math.round(Number(u.slots?.true_false?.TH) || 0)),
        VD: Math.max(0, Math.round(Number(u.slots?.true_false?.VD) || 0)),
      },
      short_answer: {
        NB: Math.max(0, Math.round(Number(u.slots?.short_answer?.NB) || 0)),
        TH: Math.max(0, Math.round(Number(u.slots?.short_answer?.TH) || 0)),
        VD: Math.max(0, Math.round(Number(u.slots?.short_answer?.VD) || 0)),
      },
      essay: {
        NB: Math.max(0, Math.round(Number(u.slots?.essay?.NB) || 0)),
        TH: Math.max(0, Math.round(Number(u.slots?.essay?.TH) || 0)),
        VD: Math.max(0, Math.round(Number(u.slots?.essay?.VD) || 0)),
      },
    },
    specReferences: u.specReferences,
  }));

  if (cleanUnits.length === 0) {
    throw new Error('Ma trận phải có ít nhất 1 đơn vị kiến thức.');
  }

  const name = input.name.trim().slice(0, 200) || 'Ma trận mới';
  const subject = input.subject.trim().slice(0, 100) || 'TOÁN HỌC';
  const grade = normalizeGradeValue(input.grade, 'LỚP 9');
  const className = cleanClassFilterName(input.className || '');
  const semester = input.semester.trim().slice(0, 60) || 'Học kì I';
  const sourceFileName = (input.sourceFileName || '').trim().slice(0, 200);
  const existingRow = db
    .prepare(`SELECT isDefault FROM exam_matrices WHERE id = ?`)
    .get(id) as { isDefault: number } | undefined;
  const isDefault = DEFAULT_MATRIX_IDS.has(id) || existingRow?.isDefault === 1 ? 1 : 0;

  db.prepare(
    `INSERT INTO exam_matrices (
      id, name, subject, grade, className, semester, sourceFileName, isDefault, unitsJson, createdByUid, createdAt, updatedAt
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      name = excluded.name,
      subject = excluded.subject,
      grade = excluded.grade,
      className = excluded.className,
      semester = excluded.semester,
      sourceFileName = excluded.sourceFileName,
      unitsJson = excluded.unitsJson,
      updatedAt = excluded.updatedAt`
  ).run(
    id,
    name,
    subject,
    grade,
    className,
    semester,
    sourceFileName,
    isDefault,
    JSON.stringify(cleanUnits),
    input.createdByUid,
    now,
    now
  );

  // Sync default grade onto questions belonging to this matrix that don't have a custom grade set
  db.prepare(
    `UPDATE question_bank SET grade = ? WHERE matrixId = ? AND TRIM(COALESCE(grade, '')) = ''`
  ).run(grade, id);

  markCloudMutation('matrices', 'upsert', id);
  markCloudMutation('bank', 'reconcile');

  return {
    id,
    name,
    subject,
    grade,
    className: className || undefined,
    semester,
    sourceFileName: sourceFileName || undefined,
    isDefault: isDefault === 1,
    units: cleanUnits,
    createdAt: now,
    updatedAt: now,
  };
}

export function deleteExamMatrix(matrixId: string): {
  deleted: boolean;
  reason?: 'not_found' | 'default_matrix';
} {
  const cleanId = matrixId.replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 128);
  if (!cleanId) return { deleted: false, reason: 'not_found' };
  if (DEFAULT_MATRIX_IDS.has(cleanId)) {
    return { deleted: false, reason: 'default_matrix' };
  }
  const existing = db
    .prepare(`SELECT id, isDefault FROM exam_matrices WHERE id = ?`)
    .get(cleanId) as { id: string; isDefault: number } | undefined;
  if (!existing) {
    return { deleted: false, reason: 'not_found' };
  }
  if (existing.isDefault === 1) {
    return { deleted: false, reason: 'default_matrix' };
  }
  db.prepare(`DELETE FROM question_bank WHERE matrixId = ?`).run(cleanId);
  const info = db.prepare(`DELETE FROM exam_matrices WHERE id = ?`).run(cleanId);
  if (info.changes > 0) {
    markCloudMutation('matrices', 'delete', cleanId);
    markCloudMutation('bank', 'reconcile');
  }
  return { deleted: info.changes > 0 };
}

function rowToQuestionBankItem(row: {
  id: string;
  matrixId: string;
  grade?: string;
  className?: string;
  topicName: string;
  unitId: string;
  unitName: string;
  questionType: string;
  cognitiveLevel: string;
  subItemLevelsJson: string;
  learningOutcome: string;
  specCode: string;
  points: number;
  prompt: string;
  optionsJson: string;
  correctOption: string;
  subItemsJson: string;
  correctAnswer: string;
  solutionGuide: string;
  diagramType: string;
  sourceExamTitle: string;
  createdAt: string;
  updatedAt: string;
}): QuestionBankItem {
  const qType: SectionType =
    row.questionType === 'true_false' ||
    row.questionType === 'short_answer' ||
    row.questionType === 'essay'
      ? row.questionType
      : 'mcq';

  const level: CognitiveLevel =
    row.cognitiveLevel === 'TH' || row.cognitiveLevel === 'VD' ? row.cognitiveLevel : 'NB';

  let subItemLevels: QuestionBankItem['subItemLevels'];
  try {
    const parsed = JSON.parse(row.subItemLevelsJson || '{}') as Record<string, CognitiveLevel>;
    if (parsed && typeof parsed === 'object' && Object.keys(parsed).length > 0) {
      subItemLevels = parsed;
    }
  } catch {
    subItemLevels = undefined;
  }

  let options: McqOption[] | undefined;
  try {
    const arr = JSON.parse(row.optionsJson || '[]') as McqOption[];
    if (Array.isArray(arr) && arr.length > 0) options = arr;
  } catch {
    options = undefined;
  }

  let subItems: TrueFalseSubItem[] | undefined;
  try {
    const arr = JSON.parse(row.subItemsJson || '[]') as TrueFalseSubItem[];
    if (Array.isArray(arr) && arr.length > 0) subItems = arr;
  } catch {
    subItems = undefined;
  }

  const validOpt =
    row.correctOption === 'A' ||
    row.correctOption === 'B' ||
    row.correctOption === 'C' ||
    row.correctOption === 'D'
      ? row.correctOption
      : undefined;

  const cleanClass = cleanClassFilterName(row.className || '');

  return {
    id: row.id,
    matrixId: row.matrixId,
    grade: row.grade ? normalizeGradeValue(row.grade, 'LỚP 9') : undefined,
    className: cleanClass || undefined,
    topicName: row.topicName,
    unitId: row.unitId,
    unitName: row.unitName,
    questionType: qType,
    cognitiveLevel: level,
    subItemLevels,
    learningOutcome: row.learningOutcome,
    specCode: row.specCode || undefined,
    points: row.points,
    prompt: row.prompt,
    options,
    correctOption: validOpt,
    subItems,
    correctAnswer: row.correctAnswer || undefined,
    solutionGuide: row.solutionGuide || undefined,
    diagramType: (
      row.diagramType === 'two_tangents_circle' ||
      row.diagramType === 'angle_bisector_70' ||
      row.diagramType === 'parallel_transversal_ab' ||
      row.diagramType === 'farm_pie_chart'
        ? row.diagramType
        : 'none'
    ) as ExamDiagramType,
    sourceExamTitle: row.sourceExamTitle || undefined,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export function listQuestionBankItems(
  matrixIdOrFilters?:
    | string
    | {
        matrixId?: string;
        grade?: string;
        className?: string;
      }
): QuestionBankItem[] {
  const filters =
    typeof matrixIdOrFilters === 'string'
      ? { matrixId: matrixIdOrFilters }
      : matrixIdOrFilters || {};

  const rows = (
    filters.matrixId
      ? db
          .prepare(
            `SELECT * FROM question_bank WHERE matrixId = ? ORDER BY createdAt DESC LIMIT 1000`
          )
          .all(filters.matrixId)
      : db.prepare(`SELECT * FROM question_bank ORDER BY createdAt DESC LIMIT 1000`).all()
  ) as unknown as Array<Parameters<typeof rowToQuestionBankItem>[0]>;

  let items = rows.map(rowToQuestionBankItem);

  if (filters.grade) {
    const targetGradeNum = extractGradeNumber(filters.grade);
    const targetNorm = normalizeGradeValue(filters.grade, '');
    items = items.filter((q) => {
      if (targetGradeNum) return extractGradeNumber(q.grade) === targetGradeNum;
      return (q.grade || '').toUpperCase() === targetNorm;
    });
  }

  if (filters.className) {
    if (filters.className === '__GENERAL__') {
      items = items.filter((q) => !q.className);
    } else {
      const targetKey = normalizeClassFilterKey(filters.className);
      items = items.filter((q) => normalizeClassFilterKey(q.className) === targetKey);
    }
  }

  return items;
}

export function listDistinctAvailableClasses(): string[] {
  const seen = new Map<string, string>();
  const addClass = (raw?: string | null) => {
    const cleaned = cleanClassFilterName(raw || '');
    const key = normalizeClassFilterKey(cleaned);
    if (key && !seen.has(key)) {
      seen.set(key, cleaned);
    }
  };

  const tables = [
    `SELECT className FROM exam_rooms`,
    `SELECT className FROM student_accounts`,
    `SELECT className FROM published_exams`,
    `SELECT className FROM exam_matrices`,
    `SELECT className FROM question_bank`,
  ];

  for (const sql of tables) {
    try {
      const rows = db.prepare(sql).all() as Array<{ className?: string }>;
      for (const r of rows) addClass(r.className);
    } catch {
      // Ignore if query fails
    }
  }

  return Array.from(seen.values()).sort((a, b) =>
    a.localeCompare(b, 'vi', { numeric: true, sensitivity: 'base' })
  );
}

export function upsertQuestionBankItem(
  input: Partial<QuestionBankItem> & { createdByUid?: string }
): QuestionBankItem {
  const now = new Date().toISOString();
  const id = (
    input.id && input.id.trim()
      ? input.id.trim()
      : `qb-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`
  )
    .replace(/[^a-zA-Z0-9_-]/g, '-')
    .slice(0, 128);

  const matrixId = (input.matrixId || TOAN9_HKI_MATRIX_ID)
    .replace(/[^a-zA-Z0-9_-]/g, '-')
    .slice(0, 128);
  const parentMatrix = getExamMatrixById(matrixId);
  const grade = normalizeGradeValue(
    input.grade || parentMatrix?.grade || 'LỚP 9',
    parentMatrix?.grade || 'LỚP 9'
  );
  const className =
    input.className !== undefined
      ? cleanClassFilterName(input.className)
      : cleanClassFilterName(parentMatrix?.className || '');

  const topicName = String(input.topicName || 'Chủ đề khác').trim().slice(0, 200);
  const unitId = String(input.unitId || parentMatrix?.units[0]?.id || 'u1-pt-he-pt')
    .replace(/[^a-zA-Z0-9_-]/g, '-')
    .slice(0, 60);
  const unitName = String(input.unitName || topicName).trim().slice(0, 400);

  const questionType: SectionType =
    input.questionType === 'true_false' ||
    input.questionType === 'short_answer' ||
    input.questionType === 'essay'
      ? input.questionType
      : 'mcq';

  const cognitiveLevel: CognitiveLevel =
    input.cognitiveLevel === 'TH' || input.cognitiveLevel === 'VD' ? input.cognitiveLevel : 'NB';

  const defaultPts =
    questionType === 'mcq'
      ? 0.25
      : questionType === 'true_false'
      ? 1.0
      : 0.5;
  const points = Number(
    Math.max(0.1, Math.min(10, Number(input.points) || defaultPts)).toFixed(2)
  );
  const prompt = String(input.prompt || '').trim().slice(0, 6000);
  if (!prompt) {
    throw new Error('Nội dung câu hỏi không được để trống.');
  }

  const learningOutcome = String(input.learningOutcome || unitName).trim().slice(0, 600);
  const specCode = String(input.specCode || '').trim().slice(0, 60);
  const solutionGuide = String(input.solutionGuide || '').trim().slice(0, 6000);
  const sourceExamTitle = String(input.sourceExamTitle || '').trim().slice(0, 200);
  const diagramType: ExamDiagramType =
    input.diagramType === 'two_tangents_circle' ||
    input.diagramType === 'angle_bisector_70' ||
    input.diagramType === 'parallel_transversal_ab' ||
    input.diagramType === 'farm_pie_chart'
      ? input.diagramType
      : 'none';

  const cleanOptions: McqOption[] =
    questionType === 'mcq' && Array.isArray(input.options)
      ? input.options.slice(0, 4).map((o, idx) => ({
          label: (['A', 'B', 'C', 'D'][idx] as 'A' | 'B' | 'C' | 'D') || 'A',
          text: String(o.text || '').trim().slice(0, 1000),
        }))
      : [];
  const correctOption =
    questionType === 'mcq' &&
    (input.correctOption === 'A' ||
      input.correctOption === 'B' ||
      input.correctOption === 'C' ||
      input.correctOption === 'D')
      ? input.correctOption
      : questionType === 'mcq'
      ? 'A'
      : '';

  const cleanSubItems: TrueFalseSubItem[] =
    questionType === 'true_false' && Array.isArray(input.subItems)
      ? input.subItems.slice(0, 4).map((s, idx) => ({
          key: (['a', 'b', 'c', 'd'][idx] as 'a' | 'b' | 'c' | 'd') || 'a',
          text: String(s.text || '').trim().slice(0, 1000),
          correctAnswer: Boolean(s.correctAnswer),
        }))
      : [];

  const cleanSubLevels: Partial<Record<'a' | 'b' | 'c' | 'd', CognitiveLevel>> = {};
  if (questionType === 'true_false' && input.subItemLevels) {
    for (const k of ['a', 'b', 'c', 'd'] as const) {
      const lv = input.subItemLevels[k];
      if (lv === 'NB' || lv === 'TH' || lv === 'VD') {
        cleanSubLevels[k] = lv;
      }
    }
  }

  const correctAnswer =
    questionType === 'short_answer' ? String(input.correctAnswer || '').trim().slice(0, 200) : '';

  db.prepare(
    `INSERT INTO question_bank (
      id, matrixId, grade, className, topicName, unitId, unitName, questionType, cognitiveLevel,
      subItemLevelsJson, learningOutcome, specCode, points, prompt,
      optionsJson, correctOption, subItemsJson, correctAnswer, solutionGuide,
      diagramType, sourceExamTitle, createdByUid, createdAt, updatedAt
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      matrixId = excluded.matrixId,
      grade = excluded.grade,
      className = excluded.className,
      topicName = excluded.topicName,
      unitId = excluded.unitId,
      unitName = excluded.unitName,
      questionType = excluded.questionType,
      cognitiveLevel = excluded.cognitiveLevel,
      subItemLevelsJson = excluded.subItemLevelsJson,
      learningOutcome = excluded.learningOutcome,
      specCode = excluded.specCode,
      points = excluded.points,
      prompt = excluded.prompt,
      optionsJson = excluded.optionsJson,
      correctOption = excluded.correctOption,
      subItemsJson = excluded.subItemsJson,
      correctAnswer = excluded.correctAnswer,
      solutionGuide = excluded.solutionGuide,
      diagramType = excluded.diagramType,
      sourceExamTitle = excluded.sourceExamTitle,
      updatedAt = excluded.updatedAt`
  ).run(
    id,
    matrixId,
    grade,
    className,
    topicName,
    unitId,
    unitName,
    questionType,
    cognitiveLevel,
    JSON.stringify(cleanSubLevels),
    learningOutcome,
    specCode,
    points,
    prompt,
    JSON.stringify(cleanOptions),
    correctOption,
    JSON.stringify(cleanSubItems),
    correctAnswer,
    solutionGuide,
    diagramType,
    sourceExamTitle,
    input.createdByUid || 'teacher',
    now,
    now
  );

  markCloudMutation('bank', 'upsert', id);

  return {
    id,
    matrixId,
    grade,
    className: className || undefined,
    topicName,
    unitId,
    unitName,
    questionType,
    cognitiveLevel,
    subItemLevels: Object.keys(cleanSubLevels).length > 0 ? cleanSubLevels : undefined,
    learningOutcome,
    specCode: specCode || undefined,
    points,
    prompt,
    options: cleanOptions.length > 0 ? cleanOptions : undefined,
    correctOption: correctOption ? (correctOption as 'A' | 'B' | 'C' | 'D') : undefined,
    subItems: cleanSubItems.length > 0 ? cleanSubItems : undefined,
    correctAnswer: correctAnswer || undefined,
    solutionGuide: solutionGuide || undefined,
    diagramType,
    sourceExamTitle: sourceExamTitle || undefined,
    createdAt: now,
    updatedAt: now,
  };
}

export function deleteQuestionBankItem(id: string): boolean {
  const cleanId = id.replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 128);
  if (!cleanId) return false;
  const info = db.prepare(`DELETE FROM question_bank WHERE id = ?`).run(cleanId);
  if (info.changes > 0) {
    markCloudMutation('bank', 'delete', cleanId);
    return true;
  }
  return false;
}

export interface TeacherGoogleAccount {
  email: string;
  displayName: string;
  active: boolean;
  isPrimary?: boolean;
  createdAt: string;
  updatedAt: string;
}

export function normalizeTeacherEmail(raw: string): string {
  return raw.trim().toLowerCase().slice(0, 160);
}

export function isAuthorizedTeacherEmail(
  email: string | undefined,
  primaryAdminEmail: string
): boolean {
  if (!email) return false;
  const clean = normalizeTeacherEmail(email);
  if (!clean) return false;
  if (clean === normalizeTeacherEmail(primaryAdminEmail)) return true;

  const row = db
    .prepare(`SELECT active FROM teacher_google_accounts WHERE email = ?`)
    .get(clean) as { active: number } | undefined;
  return Boolean(row && row.active === 1);
}

export function listTeacherGoogleAccounts(
  primaryAdminEmail: string
): TeacherGoogleAccount[] {
  const primaryClean = normalizeTeacherEmail(primaryAdminEmail);
  const rows = db
    .prepare(
      `SELECT email, displayName, active, createdAt, updatedAt FROM teacher_google_accounts ORDER BY createdAt DESC`
    )
    .all() as unknown as Array<{
    email: string;
    displayName: string;
    active: number;
    createdAt: string;
    updatedAt: string;
  }>;

  const list: TeacherGoogleAccount[] = [
    {
      email: primaryClean,
      displayName: 'Giáo viên quản trị chính',
      active: true,
      isPrimary: true,
      createdAt: '',
      updatedAt: '',
    },
  ];

  for (const r of rows) {
    if (r.email === primaryClean) continue;
    list.push({
      email: r.email,
      displayName: r.displayName,
      active: r.active === 1,
      isPrimary: false,
      createdAt: r.createdAt,
      updatedAt: r.updatedAt,
    });
  }

  return list;
}

export function upsertTeacherGoogleAccount(input: {
  email: string;
  displayName?: string;
  addedByUid: string;
}): TeacherGoogleAccount {
  const email = normalizeTeacherEmail(input.email);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new Error('Địa chỉ Gmail giáo viên không hợp lệ.');
  }
  const displayName = (input.displayName || '').trim().slice(0, 120) || email.split('@')[0];
  const now = new Date().toISOString();

  const existing = db
    .prepare(`SELECT createdAt FROM teacher_google_accounts WHERE email = ?`)
    .get(email) as { createdAt: string } | undefined;

  if (existing) {
    db.prepare(
      `UPDATE teacher_google_accounts SET displayName = ?, active = 1, updatedAt = ? WHERE email = ?`
    ).run(displayName, now, email);
  } else {
    db.prepare(
      `INSERT INTO teacher_google_accounts (email, displayName, active, addedByUid, createdAt, updatedAt)
       VALUES (?, ?, 1, ?, ?, ?)`
    ).run(email, displayName, input.addedByUid, now, now);
  }

  markCloudMutation('teachers', 'upsert', email);

  return {
    email,
    displayName,
    active: true,
    isPrimary: false,
    createdAt: existing?.createdAt || now,
    updatedAt: now,
  };
}

export function updateTeacherGoogleAccountStatus(
  email: string,
  active: boolean
): TeacherGoogleAccount | null {
  const clean = normalizeTeacherEmail(email);
  const existing = db
    .prepare(`SELECT email, displayName, createdAt FROM teacher_google_accounts WHERE email = ?`)
    .get(clean) as { email: string; displayName: string; createdAt: string } | undefined;
  if (!existing) return null;

  const now = new Date().toISOString();
  db.prepare(`UPDATE teacher_google_accounts SET active = ?, updatedAt = ? WHERE email = ?`).run(
    active ? 1 : 0,
    now,
    clean
  );

  markCloudMutation('teachers', 'upsert', clean);

  return {
    email: existing.email,
    displayName: existing.displayName,
    active,
    isPrimary: false,
    createdAt: existing.createdAt,
    updatedAt: now,
  };
}

export function deleteTeacherGoogleAccount(email: string): boolean {
  const clean = normalizeTeacherEmail(email);
  if (!clean) return false;
  const info = db.prepare(`DELETE FROM teacher_google_accounts WHERE email = ?`).run(clean);
  if (info.changes > 0) {
    markCloudMutation('teachers', 'delete', clean);
    return true;
  }
  return false;
}

// --- Class-Based Exam Rooms & Time-Bounded Assignments ---
export function cleanClassDisplayName(raw: string): string {
  return String(raw || '')
    .trim()
    .replace(/^lớp\s+/i, '')
    .replace(/\s+/g, ' ')
    .slice(0, 40);
}

export function normalizeClassKey(raw: string): string {
  return cleanClassDisplayName(raw).toUpperCase();
}

export function getVietnamTodayDateStr(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Ho_Chi_Minh',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

export function isValidIsoDateStr(raw: string): boolean {
  if (typeof raw !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
    return false;
  }
  const [y, m, d] = raw.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === m - 1 &&
    dt.getUTCDate() === d
  );
}

function rowToExamRoom(row: {
  id: string;
  classKey: string;
  className: string;
  roomName: string;
  description: string;
  createdByUid: string;
  createdAt: string;
  updatedAt: string;
}): ExamRoom {
  return {
    id: row.id,
    classKey: row.classKey,
    className: row.className,
    roomName: row.roomName,
    description: row.description || undefined,
    createdByUid: row.createdByUid,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function rowToClassAssignment(row: {
  id: string;
  roomId: string;
  classKey: string;
  className: string;
  examId: string;
  startDate: string;
  endDate: string;
  status: string;
  note: string;
  assignedByUid: string;
  assignedByEmail: string;
  createdAt: string;
  updatedAt: string;
  revokedAt: string;
}): ClassExamAssignment {
  const status: ClassAssignmentStatus = row.status === 'revoked' ? 'revoked' : 'active';
  return {
    id: row.id,
    roomId: row.roomId,
    classKey: row.classKey,
    className: row.className,
    examId: row.examId,
    startDate: row.startDate,
    endDate: row.endDate,
    status,
    note: row.note || undefined,
    assignedByUid: row.assignedByUid,
    assignedByEmail: row.assignedByEmail || undefined,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    revokedAt: row.revokedAt || undefined,
  };
}

export function listExamRooms(): ExamRoom[] {
  const rows = db
    .prepare(`SELECT * FROM exam_rooms ORDER BY classKey ASC, createdAt DESC LIMIT 100`)
    .all() as unknown as Array<Parameters<typeof rowToExamRoom>[0]>;
  return rows.map(rowToExamRoom);
}

export function getExamRoomByClass(rawClassName: string): ExamRoom | null {
  const classKey = normalizeClassKey(rawClassName);
  if (!classKey) return null;
  const row = db
    .prepare(`SELECT * FROM exam_rooms WHERE classKey = ?`)
    .get(classKey) as unknown as Parameters<typeof rowToExamRoom>[0] | undefined;
  return row ? rowToExamRoom(row) : null;
}

export function createOrUpdateExamRoom(input: {
  className: string;
  roomName?: string;
  description?: string;
  createdByUid: string;
}): ExamRoom {
  const className = cleanClassDisplayName(input.className);
  const classKey = normalizeClassKey(className);
  if (!classKey) {
    throw new Error('Vui lòng nhập tên lớp cho phòng thi (ví dụ: 9A, 9B).');
  }

  const roomName =
    (input.roomName && input.roomName.trim().slice(0, 120)) ||
    `Phòng thi lớp ${className}`;
  const description = (input.description || '').trim().slice(0, 300);
  const now = new Date().toISOString();

  const existing = db
    .prepare(`SELECT * FROM exam_rooms WHERE classKey = ?`)
    .get(classKey) as unknown as Parameters<typeof rowToExamRoom>[0] | undefined;

  if (existing) {
    db.prepare(
      `UPDATE exam_rooms SET className = ?, roomName = ?, description = ?, updatedAt = ? WHERE id = ?`
    ).run(className, roomName, description, now, existing.id);
    markCloudMutation('rooms', 'upsert', existing.id);
    return {
      ...rowToExamRoom(existing),
      className,
      roomName,
      description: description || undefined,
      updatedAt: now,
    };
  }

  const slug = classKey.replace(/[^A-Z0-9_-]/g, '').slice(0, 24) || 'ROOM';
  const id = `room-${slug}-${crypto.randomBytes(3).toString('hex')}`;
  db.prepare(
    `INSERT INTO exam_rooms (
      id, classKey, className, roomName, description, createdByUid, createdAt, updatedAt
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(id, classKey, className, roomName, description, input.createdByUid, now, now);

  markCloudMutation('rooms', 'upsert', id);

  return {
    id,
    classKey,
    className,
    roomName,
    description: description || undefined,
    createdByUid: input.createdByUid,
    createdAt: now,
    updatedAt: now,
  };
}

export function deleteExamRoom(roomId: string): boolean {
  const cleanId = roomId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 128);
  if (!cleanId) return false;
  db.prepare(`DELETE FROM class_exam_assignments WHERE roomId = ?`).run(cleanId);
  const info = db.prepare(`DELETE FROM exam_rooms WHERE id = ?`).run(cleanId);
  if (info.changes > 0) {
    markCloudMutation('rooms', 'delete', cleanId);
    markCloudMutation('assignments', 'reconcile');
    return true;
  }
  return false;
}

export function listClassExamAssignments(): ClassExamAssignment[] {
  const rows = db
    .prepare(`SELECT * FROM class_exam_assignments ORDER BY createdAt DESC LIMIT 500`)
    .all() as unknown as Array<Parameters<typeof rowToClassAssignment>[0]>;
  return rows.map(rowToClassAssignment);
}

export function assignExamToClassRooms(input: {
  examId: string;
  classNames: string[];
  startDate: string;
  endDate: string;
  note?: string;
  assignedByUid: string;
  assignedByEmail?: string;
}): { rooms: ExamRoom[]; assignments: ClassExamAssignment[] } {
  const exam = getStoreExamById(input.examId);
  if (!exam) {
    throw new Error('Không tìm thấy đề thi được chọn để giao cho lớp.');
  }

  if (!isValidIsoDateStr(input.startDate) || !isValidIsoDateStr(input.endDate)) {
    throw new Error('Ngày bắt đầu và ngày kết thúc phải đúng định dạng ngày/tháng/năm.');
  }

  if (input.startDate > input.endDate) {
    throw new Error('Ngày kết thúc phải lớn hơn hoặc bằng ngày bắt đầu.');
  }

  const uniqueClasses = new Map<string, string>();
  for (const raw of input.classNames || []) {
    const cleaned = cleanClassDisplayName(raw);
    const key = normalizeClassKey(cleaned);
    if (key && !uniqueClasses.has(key)) {
      uniqueClasses.set(key, cleaned);
    }
  }

  if (uniqueClasses.size === 0) {
    throw new Error('Vui lòng chọn ít nhất một phòng lớp để giao đề thi.');
  }

  const note = (input.note || '').trim().slice(0, 300);
  const now = new Date().toISOString();
  const createdRooms: ExamRoom[] = [];
  const createdAssignments: ClassExamAssignment[] = [];

  for (const [classKey, className] of uniqueClasses.entries()) {
    let room = getExamRoomByClass(className);
    if (!room) {
      room = createOrUpdateExamRoom({
        className,
        createdByUid: input.assignedByUid,
      });
    }
    createdRooms.push(room);

    // If an active assignment already exists for this room + exam, update its date window
    const existingActive = db
      .prepare(
        `SELECT * FROM class_exam_assignments WHERE classKey = ? AND examId = ? AND status = 'active' ORDER BY createdAt DESC LIMIT 1`
      )
      .get(classKey, exam.id) as unknown as Parameters<typeof rowToClassAssignment>[0] | undefined;

    if (existingActive) {
      db.prepare(
        `UPDATE class_exam_assignments
         SET startDate = ?, endDate = ?, note = ?, assignedByUid = ?, assignedByEmail = ?, updatedAt = ?
         WHERE id = ?`
      ).run(
        input.startDate,
        input.endDate,
        note,
        input.assignedByUid,
        input.assignedByEmail || '',
        now,
        existingActive.id
      );
      markCloudMutation('assignments', 'upsert', existingActive.id);
      createdAssignments.push({
        ...rowToClassAssignment(existingActive),
        startDate: input.startDate,
        endDate: input.endDate,
        note: note || undefined,
        assignedByUid: input.assignedByUid,
        assignedByEmail: input.assignedByEmail || undefined,
        updatedAt: now,
      });
    } else {
      const id = `assign-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`;
      db.prepare(
        `INSERT INTO class_exam_assignments (
          id, roomId, classKey, className, examId, startDate, endDate, status, note,
          assignedByUid, assignedByEmail, createdAt, updatedAt, revokedAt
        ) VALUES (?, ?, ?, ?, ?, ?, ?, 'active', ?, ?, ?, ?, ?, '')`
      ).run(
        id,
        room.id,
        classKey,
        room.className,
        exam.id,
        input.startDate,
        input.endDate,
        note,
        input.assignedByUid,
        input.assignedByEmail || '',
        now,
        now
      );

      createdAssignments.push({
        id,
        roomId: room.id,
        classKey,
        className: room.className,
        examId: exam.id,
        startDate: input.startDate,
        endDate: input.endDate,
        status: 'active',
        note: note || undefined,
        assignedByUid: input.assignedByUid,
        assignedByEmail: input.assignedByEmail || undefined,
        createdAt: now,
        updatedAt: now,
      });
      markCloudMutation('assignments', 'upsert', id);
    }
  }

  return { rooms: createdRooms, assignments: createdAssignments };
}

export function revokeClassExamAssignment(assignmentId: string): ClassExamAssignment | null {
  const cleanId = assignmentId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 128);
  if (!cleanId) return null;
  const existing = db
    .prepare(`SELECT * FROM class_exam_assignments WHERE id = ?`)
    .get(cleanId) as unknown as Parameters<typeof rowToClassAssignment>[0] | undefined;
  if (!existing) return null;

  const now = new Date().toISOString();
  db.prepare(
    `UPDATE class_exam_assignments SET status = 'revoked', revokedAt = ?, updatedAt = ? WHERE id = ?`
  ).run(now, now, cleanId);

  markCloudMutation('assignments', 'upsert', cleanId);

  return {
    ...rowToClassAssignment(existing),
    status: 'revoked',
    revokedAt: now,
    updatedAt: now,
  };
}

export function deleteClassExamAssignment(assignmentId: string): boolean {
  const cleanId = assignmentId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 128);
  if (!cleanId) return false;
  const info = db.prepare(`DELETE FROM class_exam_assignments WHERE id = ?`).run(cleanId);
  if (info.changes > 0) {
    markCloudMutation('assignments', 'delete', cleanId);
    return true;
  }
  return false;
}

export function listActiveStudentRoomAssignments(studentClassName: string): {
  room: ExamRoom | null;
  todayVN: string;
  assignments: ClassExamAssignment[];
  exams: ExamData[];
} {
  const todayVN = getVietnamTodayDateStr();
  const classKey = normalizeClassKey(studentClassName);
  if (!classKey) {
    return { room: null, todayVN, assignments: [], exams: [] };
  }

  const room = getExamRoomByClass(classKey);
  const rows = db
    .prepare(
      `SELECT * FROM class_exam_assignments
       WHERE classKey = ?
         AND status = 'active'
         AND startDate <= ?
         AND endDate >= ?
       ORDER BY endDate ASC, createdAt DESC`
    )
    .all(classKey, todayVN, todayVN) as unknown as Array<
    Parameters<typeof rowToClassAssignment>[0]
  >;

  const validAssignments: ClassExamAssignment[] = [];
  const exams: ExamData[] = [];
  const seenExamIds = new Set<string>();

  for (const r of rows) {
    const exam = getStoreExamById(r.examId);
    if (!exam || !exam.isPublished) continue;
    validAssignments.push(rowToClassAssignment(r));
    if (!seenExamIds.has(exam.id)) {
      seenExamIds.add(exam.id);
      exams.push(exam);
    }
  }

  return {
    room,
    todayVN,
    assignments: validAssignments,
    exams,
  };
}

export function isExamAllowedForStudent(
  examId: string,
  studentClassName: string
): { allowed: boolean; reason?: 'no_class' | 'not_assigned' | 'expired' | 'revoked' | 'not_started' } {
  const classKey = normalizeClassKey(studentClassName);
  if (!classKey) {
    return { allowed: false, reason: 'no_class' };
  }

  const todayVN = getVietnamTodayDateStr();
  const rows = db
    .prepare(
      `SELECT * FROM class_exam_assignments WHERE classKey = ? AND examId = ? ORDER BY createdAt DESC`
    )
    .all(classKey, examId) as unknown as Array<Parameters<typeof rowToClassAssignment>[0]>;

  if (rows.length === 0) {
    return { allowed: false, reason: 'not_assigned' };
  }

  const activeRows = rows.filter((r) => r.status === 'active');
  if (activeRows.length === 0) {
    return { allowed: false, reason: 'revoked' };
  }

  for (const r of activeRows) {
    if (r.startDate <= todayVN && todayVN <= r.endDate) {
      return { allowed: true };
    }
  }

  const latest = activeRows[0];
  if (todayVN < latest.startDate) {
    return { allowed: false, reason: 'not_started' };
  }
  return { allowed: false, reason: 'expired' };
}




