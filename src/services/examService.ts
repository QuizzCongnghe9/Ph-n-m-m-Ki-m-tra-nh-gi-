import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import { User } from 'firebase/auth';
import { ADMIN_EMAIL, db, handleFirestoreError, OperationType } from '../firebase';
import { SAMPLE_EXAM_ID, SAMPLE_MATH9_EXAM } from '../data/sampleExam';
import {
  ExamData,
  ExamSubmission,
  StudentAnswersMap,
  StudentProfile,
} from '../types/exam';
import { gradeExamAttempt } from '../utils/scoring';
import { cleanClassFilterName, normalizeGradeValue } from '../utils/gradeClassification';

function sanitizeId(raw: string): string {
  return raw
    .replace(/[^a-zA-Z0-9_-]/g, '-')
    .replace(/-+/g, '-')
    .slice(0, 100);
}

function clampStr(val: string | undefined, max: number): string {
  if (!val) return '';
  return val.trim().slice(0, max);
}

export function isUserAdmin(user: User | null): boolean {
  if (!user || !user.emailVerified || !user.email) return false;
  return user.email.toLowerCase() === ADMIN_EMAIL.toLowerCase();
}

export async function fetchOrCreateStudentProfile(
  user: User,
  overrides?: {
    displayName?: string;
    studentCode?: string;
    className?: string;
    schoolName?: string;
  }
): Promise<StudentProfile> {
  const path = `students/${user.uid}`;
  const docRef = doc(db, 'students', user.uid);

  try {
    const snap = await getDoc(docRef);
    if (snap.exists()) {
      const existing = snap.data() as StudentProfile;
      if (overrides) {
        const nextName = clampStr(overrides.displayName || existing.displayName || user.displayName || 'Thí sinh', 120);
        const nextCode = clampStr(overrides.studentCode ?? existing.studentCode, 40);
        const nextClass = clampStr(overrides.className ?? existing.className, 40);
        const nextSchool = clampStr(overrides.schoolName ?? existing.schoolName, 120);
        await updateDoc(docRef, {
          displayName: nextName,
          studentCode: nextCode,
          className: nextClass,
          schoolName: nextSchool,
          updatedAt: serverTimestamp(),
        });
        return {
          ...existing,
          displayName: nextName,
          studentCode: nextCode,
          className: nextClass,
          schoolName: nextSchool,
        };
      }
      return existing;
    }

    const role: 'student' | 'teacher' = isUserAdmin(user) ? 'teacher' : 'student';
    const newProfile: StudentProfile = {
      uid: user.uid,
      displayName: clampStr(overrides?.displayName || user.displayName || 'Thí sinh mới', 120),
      studentCode: clampStr(overrides?.studentCode || '', 40),
      className: clampStr(overrides?.className || '9A', 40),
      schoolName: clampStr(overrides?.schoolName || 'TRƯỜNG TH & THCS CHƯ ĐANG YA', 120),
      role,
    };

    await setDoc(docRef, {
      ...newProfile,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return newProfile;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function fetchAvailableExams(user: User): Promise<ExamData[]> {
  const results: ExamData[] = [SAMPLE_MATH9_EXAM];
  const seenIds = new Set<string>([SAMPLE_EXAM_ID]);

  try {
    if (isUserAdmin(user)) {
      const adminSnap = await getDocs(query(collection(db, 'exams'), limit(50)));
      adminSnap.forEach((docSnap) => {
        const data = docSnap.data() as ExamData;
        if (!seenIds.has(data.id)) {
          seenIds.add(data.id);
          results.push(data);
        }
      });
      return results;
    }

    const publishedQuery = query(
      collection(db, 'exams'),
      where('isPublished', '==', true),
      limit(50)
    );
    const snap = await getDocs(publishedQuery);
    snap.forEach((docSnap) => {
      const data = docSnap.data() as ExamData;
      if (!seenIds.has(data.id)) {
        seenIds.add(data.id);
        results.push(data);
      }
    });

    const ownQuery = query(
      collection(db, 'exams'),
      where('authorId', '==', user.uid),
      limit(50)
    );
    const ownSnap = await getDocs(ownQuery);
    ownSnap.forEach((docSnap) => {
      const data = docSnap.data() as ExamData;
      if (!seenIds.has(data.id)) {
        seenIds.add(data.id);
        results.push(data);
      }
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'exams');
  }

  return results;
}

export async function saveExamToFirestore(
  examDraft: Omit<ExamData, 'id' | 'authorId' | 'createdAt' | 'updatedAt'>,
  user: User
): Promise<ExamData> {
  const id = sanitizeId(`exam-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`);
  const path = `exams/${id}`;
  const cleanClass = cleanClassFilterName(examDraft.className || '');

  // Keep Firestore payload strictly aligned with firestore.rules whitelist (no className field)
  const firestorePayload: ExamData = {
    id,
    authorId: user.uid,
    title: clampStr(examDraft.title || 'Đề kiểm tra mới', 200),
    school: clampStr(examDraft.school, 160),
    examCode: clampStr(examDraft.examCode || 'ĐỀ TẢI LÊN', 60),
    schoolYear: clampStr(examDraft.schoolYear, 60),
    subject: clampStr(examDraft.subject || 'TOÁN HỌC', 100),
    grade: normalizeGradeValue(examDraft.grade || 'LỚP 9', 'LỚP 9'),
    durationMinutes: Math.min(300, Math.max(5, Math.round(examDraft.durationMinutes || 90))),
    isPublished: Boolean(examDraft.isPublished),
    sourceFileName: clampStr(examDraft.sourceFileName || 'uploaded-exam', 200),
    sections: examDraft.sections.slice(0, 10),
  };

  try {
    await setDoc(doc(db, 'exams', id), {
      ...firestorePayload,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return cleanClass
      ? { ...firestorePayload, className: cleanClass }
      : firestorePayload;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function removeExamFromFirestore(examId: string): Promise<void> {
  if (examId === SAMPLE_EXAM_ID) return;
  const path = `exams/${examId}`;
  try {
    await deleteDoc(doc(db, 'exams', examId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function submitExamAttempt(
  exam: ExamData,
  answers: StudentAnswersMap,
  durationSeconds: number,
  user: User,
  profile: StudentProfile | null
): Promise<ExamSubmission> {
  const summary = gradeExamAttempt(exam, answers);
  const id = sanitizeId(`sub-${Date.now()}-${user.uid.slice(0, 8)}`);
  const path = `submissions/${id}`;

  // Bound answers keys & string values safely to match rules
  const cleanAnswers: StudentAnswersMap = {};
  let keyCount = 0;
  for (const [k, v] of Object.entries(answers)) {
    if (keyCount >= 120) break;
    if (typeof v === 'string' && v.trim().length > 0) {
      cleanAnswers[k.slice(0, 60)] = v.slice(0, 4000);
      keyCount += 1;
    }
  }

  const submission: ExamSubmission = {
    id,
    studentUid: user.uid,
    studentName: clampStr(profile?.displayName || user.displayName || 'Thí sinh', 120),
    studentCode: clampStr(profile?.studentCode || '', 40),
    className: clampStr(profile?.className || '', 40),
    examId: exam.id,
    examTitle: clampStr(`${exam.title} (${exam.examCode || exam.subject})`, 200),
    answers: cleanAnswers,
    mcqScore: summary.mcqScore,
    tfScore: summary.tfScore,
    shortScore: summary.shortScore,
    autoTotalScore: summary.autoTotalScore,
    maxAutoScore: summary.maxAutoScore,
    essayMaxScore: summary.essayMaxScore,
    durationSeconds: Math.max(0, Math.min(36000, Math.round(durationSeconds))),
    status: 'submitted',
  };

  try {
    await setDoc(doc(db, 'submissions', id), {
      ...submission,
      submittedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return {
      ...submission,
      submittedAt: new Date(),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function fetchStudentSubmissions(user: User): Promise<ExamSubmission[]> {
  try {
    const q = query(
      collection(db, 'submissions'),
      where('studentUid', '==', user.uid),
      limit(50)
    );
    const snap = await getDocs(q);
    const list = snap.docs.map((d) => d.data() as ExamSubmission);
    return list.sort((a, b) => {
      const ta = (a.submittedAt as { seconds?: number })?.seconds ?? 0;
      const tb = (b.submittedAt as { seconds?: number })?.seconds ?? 0;
      return tb - ta;
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'submissions');
  }
}

export async function fetchAllSubmissionsForAdmin(): Promise<ExamSubmission[]> {
  try {
    const q = query(
      collection(db, 'submissions'),
      orderBy('submittedAt', 'desc'),
      limit(100)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as ExamSubmission);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'submissions');
  }
}

export async function updateSubmissionEssayGrade(
  submissionId: string,
  essayScore: number,
  teacherFeedback: string
): Promise<void> {
  const path = `submissions/${submissionId}`;
  try {
    await updateDoc(doc(db, 'submissions', submissionId), {
      essayScore: Number(Math.max(0, Math.min(20, essayScore)).toFixed(2)),
      teacherFeedback: clampStr(teacherFeedback, 2000),
      status: 'graded',
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteSubmissionFromFirestore(submissionId: string): Promise<void> {
  const path = `submissions/${submissionId}`;
  try {
    await deleteDoc(doc(db, 'submissions', submissionId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

const BACKUP_DOMAIN_PKS: Record<string, string> = {
  settings: 'key',
  students: 'studentCode',
  teachers: 'email',
  exams: 'id',
  rooms: 'id',
  assignments: 'id',
  submissions: 'id',
  overrides: 'submissionId',
  matrices: 'id',
  bank: 'id',
};

function sanitizeFirestoreRow(row: Record<string, unknown>): Record<string, unknown> {
  const clean: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(row)) {
    if (v !== undefined) {
      clean[k] = v;
    }
  }
  return clean;
}

function estimateValueBytes(val: unknown): number {
  if (val === null || val === undefined) return 4;
  if (typeof val === 'string') return val.length * 2 + 2;
  if (typeof val === 'number' || typeof val === 'boolean') return 8;
  if (Array.isArray(val)) {
    let total = 4;
    for (const item of val) total += estimateValueBytes(item);
    return total;
  }
  if (typeof val === 'object') {
    let total = 4;
    for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
      total += k.length + estimateValueBytes(v);
    }
    return total;
  }
  return 16;
}

function chunkBackupItems(items: Array<Record<string, unknown>>): Array<Array<Record<string, unknown>>> {
  if (items.length === 0) return [];
  const chunks: Array<Array<Record<string, unknown>>> = [];
  let current: Array<Record<string, unknown>> = [];
  let currentBytes = 0;

  for (const item of items) {
    const cleanItem = sanitizeFirestoreRow(item);
    const bytes = estimateValueBytes(cleanItem);
    if (current.length > 0 && (current.length >= 35 || currentBytes + bytes > 340_000)) {
      chunks.push(current);
      current = [];
      currentBytes = 0;
    }
    current.push(cleanItem);
    currentBytes += bytes;
  }
  if (current.length > 0) chunks.push(current);
  return chunks;
}

function areRowMapsEqual(a: Record<string, unknown>, b: Record<string, unknown>): boolean {
  const keysA = Object.keys(a).filter((k) => a[k] !== undefined);
  const keysB = Object.keys(b).filter((k) => b[k] !== undefined);
  if (keysA.length !== keysB.length) return false;
  for (const k of keysA) {
    if (a[k] !== b[k]) return false;
  }
  return true;
}

export async function syncAdminWorkspaceWithFirestore(
  user: User,
  mode: 'bidirectional' | 'push_only' = 'bidirectional'
): Promise<{ restoredCount: number; backedUpCount: number }> {
  if (!isUserAdmin(user)) {
    return { restoredCount: 0, backedUpCount: 0 };
  }

  const idToken = await user.getIdToken();
  const snapRes = await fetch('/api/admin/workspace-snapshot', {
    headers: { Authorization: `Bearer ${idToken}` },
  });
  if (!snapRes.ok) {
    return { restoredCount: 0, backedUpCount: 0 };
  }
  const snapData = (await snapRes.json()) as {
    cloudSync?: string;
    snapshot?: Record<string, Array<Record<string, unknown>>>;
  };
  if (snapData.cloudSync === 'connected' || !snapData.snapshot) {
    return { restoredCount: 0, backedUpCount: 0 };
  }

  const localSnapshot = snapData.snapshot;
  let existingSnap;
  try {
    existingSnap = await getDocs(query(collection(db, 'admin_backups'), limit(500)));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'admin_backups');
  }

  const existingDocIds = new Set<string>();
  const existingChunksByDomain = new Map<
    string,
    Array<{ id: string; chunkIndex: number; items: Array<Record<string, unknown>> }>
  >();

  existingSnap.forEach((docSnap) => {
    existingDocIds.add(docSnap.id);
    const data = docSnap.data() as {
      domain?: string;
      chunkIndex?: number;
      items?: Array<Record<string, unknown>>;
    };
    if (!data?.domain || !Array.isArray(data.items)) return;
    const list = existingChunksByDomain.get(data.domain) || [];
    list.push({
      id: docSnap.id,
      chunkIndex: Number(data.chunkIndex) || 0,
      items: data.items,
    });
    existingChunksByDomain.set(data.domain, list);
  });

  const cloudSnapshot: Record<string, Array<Record<string, unknown>>> = {};
  for (const [domain, chunks] of existingChunksByDomain.entries()) {
    chunks.sort((a, b) => a.chunkIndex - b.chunkIndex);
    cloudSnapshot[domain] = chunks.flatMap((c) => c.items);
  }

  const toRestore: Record<string, Array<Record<string, unknown>>> = {};
  const mergedSnapshot: Record<string, Array<Record<string, unknown>>> = {};
  let restoredCount = 0;

  for (const [domain, pkField] of Object.entries(BACKUP_DOMAIN_PKS)) {
    const localRows = localSnapshot[domain] || [];
    const cloudRows = cloudSnapshot[domain] || [];

    const localByPk = new Map<string, Record<string, unknown>>();
    for (const r of localRows) {
      const pk = String(r[pkField] ?? '');
      if (pk) localByPk.set(pk, sanitizeFirestoreRow(r));
    }

    const cloudByPk = new Map<string, Record<string, unknown>>();
    for (const r of cloudRows) {
      const pk = String(r[pkField] ?? '');
      if (pk) cloudByPk.set(pk, sanitizeFirestoreRow(r));
    }

    const restoreRows: Array<Record<string, unknown>> = [];
    const mergedMap = new Map<string, Record<string, unknown>>();

    for (const [pk, lRow] of localByPk.entries()) {
      mergedMap.set(pk, lRow);
    }

    for (const [pk, cRow] of cloudByPk.entries()) {
      const lRow = localByPk.get(pk);
      const keepCloudWhenPushOnly = domain === 'submissions' || domain === 'overrides';
      if (!lRow) {
        if (mode === 'bidirectional') {
          restoreRows.push(cRow);
          restoredCount += 1;
        }
        if (mode === 'bidirectional' || keepCloudWhenPushOnly) {
          mergedMap.set(pk, cRow);
        }
        continue;
      }

      if (domain === 'settings' && pk === 'session_secret') {
        const cUpdated = String(cRow.updatedAt || '');
        const lUpdated = String(lRow.updatedAt || '');
        if (mode === 'bidirectional' && cUpdated && (!lUpdated || cUpdated < lUpdated)) {
          restoreRows.push(cRow);
          restoredCount += 1;
          mergedMap.set(pk, cRow);
        } else {
          mergedMap.set(pk, cRow);
        }
        continue;
      }

      const cUpdated = String(cRow.updatedAt || '');
      const lUpdated = String(lRow.updatedAt || '');
      if (mode === 'bidirectional' && cUpdated > lUpdated) {
        restoreRows.push(cRow);
        restoredCount += 1;
        mergedMap.set(pk, cRow);
      }
    }

    if (restoreRows.length > 0) {
      toRestore[domain] = restoreRows;
    }
    mergedSnapshot[domain] = Array.from(mergedMap.values());
  }

  if (mode === 'bidirectional' && restoredCount > 0) {
    await fetch('/api/admin/workspace-restore', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify({ snapshot: toRestore }),
    });
  }

  let backedUpCount = 0;
  for (const [domain, pkField] of Object.entries(BACKUP_DOMAIN_PKS)) {
    const targetRows = mergedSnapshot[domain] || [];
    const cloudRows = cloudSnapshot[domain] || [];

    let changed = targetRows.length !== cloudRows.length;
    if (!changed) {
      const cloudMap = new Map(cloudRows.map((r) => [String(r[pkField] ?? ''), r]));
      for (const r of targetRows) {
        const pk = String(r[pkField] ?? '');
        const existingRow = cloudMap.get(pk);
        if (!existingRow || !areRowMapsEqual(r, existingRow)) {
          changed = true;
          break;
        }
      }
    }
    if (!changed) continue;

    const chunks = chunkBackupItems(targetRows);
    const totalChunks = Math.max(1, chunks.length);
    const docsToWrite = chunks.length > 0 ? chunks : [[]];

    for (let idx = 0; idx < docsToWrite.length; idx += 1) {
      const docId = `${domain}_${idx}`;
      const docRef = doc(db, 'admin_backups', docId);
      const chunkItems = docsToWrite[idx];
      try {
        if (existingDocIds.has(docId)) {
          await updateDoc(docRef, {
            chunkIndex: idx,
            totalChunks,
            items: chunkItems,
            updatedAt: serverTimestamp(),
          });
        } else {
          await setDoc(docRef, {
            id: docId,
            authorId: user.uid,
            domain,
            chunkIndex: idx,
            totalChunks,
            items: chunkItems,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
          existingDocIds.add(docId);
        }
        backedUpCount += chunkItems.length;
      } catch (error) {
        handleFirestoreError(
          error,
          existingDocIds.has(docId) ? OperationType.UPDATE : OperationType.CREATE,
          `admin_backups/${docId}`
        );
      }
    }

    const oldChunks = existingChunksByDomain.get(domain) || [];
    for (const oldChunk of oldChunks) {
      const idxMatch = oldChunk.id.match(/_(\d+)$/);
      const oldIdx = idxMatch ? Number(idxMatch[1]) : -1;
      if (oldIdx >= docsToWrite.length) {
        try {
          await deleteDoc(doc(db, 'admin_backups', oldChunk.id));
        } catch (error) {
          handleFirestoreError(error, OperationType.DELETE, `admin_backups/${oldChunk.id}`);
        }
      }
    }
  }

  return { restoredCount, backedUpCount };
}

