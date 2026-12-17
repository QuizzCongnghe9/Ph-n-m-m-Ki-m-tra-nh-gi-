import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut, User } from 'firebase/auth';
import {
  BookOpen,
  Calendar,
  Check,
  CheckCircle2,
  Clock,
  DoorOpen,
  Edit3,
  FilePlus2,
  Layers,
  LogOut,
  Play,
  Send,
  ShieldCheck,
  Sparkles,
  Trash2,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import {
  ClassExamRoomsPanel,
  formatVnDate,
  getClientVietnamTodayStr,
} from './components/ClassExamRoomsPanel';
import { ErrorBoundary } from './components/ErrorBoundary';
import { ExamUploaderView } from './components/ExamUploaderView';
import { ExamWorkspace } from './components/ExamWorkspace';
import { HistoryAndGradebook } from './components/HistoryAndGradebook';
import { LoginView } from './components/LoginView';
import { QuestionBankView } from './components/QuestionBankView';
import { SubmissionResultView } from './components/SubmissionResultView';
import {
  TeacherGoogleAccount,
  TeacherStudentAccount,
  TeacherStudentsView,
} from './components/TeacherStudentsView';
import { ZoomControl } from './components/ZoomControl';
import { SAMPLE_EXAM_ID, SAMPLE_MATH9_EXAM } from './data/sampleExam';
import { auth, googleProvider, testConnection } from './firebase';
import {
  deleteSubmissionFromFirestore,
  fetchAllSubmissionsForAdmin,
  fetchAvailableExams,
  isUserAdmin,
  removeExamFromFirestore,
  submitExamAttempt,
  syncAdminWorkspaceWithFirestore,
  updateSubmissionEssayGrade,
} from './services/examService';
import {
  ClassExamAssignment,
  EssayAttachmentsMap,
  EssayGradingMap,
  ExamData,
  ExamRoom,
  ExamSubmission,
  StudentAnswersMap,
  StudentProfile,
} from './types/exam';
import {
  cleanClassFilterName,
  extractGradeNumber,
  formatGradeDisplay,
  GRADE_OPTIONS,
  normalizeClassFilterKey,
  normalizeGradeValue,
} from './utils/gradeClassification';
import { resolveExamForSubmission } from './utils/examVariant';

type AppTab = 'exams' | 'upload' | 'bank' | 'students' | 'history' | 'gradebook';

interface StudentSessionState {
  token: string;
  student: TeacherStudentAccount;
}

async function parseApiJson<T>(res: Response, fallbackError: string): Promise<T> {
  const text = await res.text();
  const trimmed = text.trim();
  if (!trimmed) {
    if (!res.ok) throw new Error(fallbackError);
    return {} as T;
  }
  try {
    return JSON.parse(trimmed) as T;
  } catch {
    if (
      trimmed.startsWith('<') ||
      trimmed.includes('__cookie_check') ||
      trimmed.toLowerCase().includes('<html')
    ) {
      throw new Error(
        'Trình duyệt đang chặn cookie bảo mật hoặc trang trung gian chặn kết nối máy chủ. Vui lòng mở trực tiếp đường dẫn bằng Chrome hoặc Safari và tải lại trang.'
      );
    }
    throw new Error(fallbackError);
  }
}

function countQuestions(exam: ExamData): number {
  return exam.sections.reduce((acc, s) => acc + (s.questions?.length || 0), 0);
}

function AppContent() {
  const [authReady, setAuthReady] = useState(false);
  const [teacherUser, setTeacherUser] = useState<User | null>(null);
  const [studentSession, setStudentSession] = useState<StudentSessionState | null>(null);
  const [loginLoading, setLoginLoading] = useState(false);
  const [loginError, setLoginError] = useState<string | null>(null);

  const [activeTab, setActiveTab] = useState<AppTab>('exams');
  const [exams, setExams] = useState<ExamData[]>([SAMPLE_MATH9_EXAM]);
  const [examsById, setExamsById] = useState<Record<string, ExamData>>({
    [SAMPLE_EXAM_ID]: SAMPLE_MATH9_EXAM,
  });
  const [examsBySubmissionId, setExamsBySubmissionId] = useState<Record<string, ExamData>>({});
  const [studentRoster, setStudentRoster] = useState<TeacherStudentAccount[]>([]);
  const [teacherRoster, setTeacherRoster] = useState<TeacherGoogleAccount[]>([]);
  const [mySubmissions, setMySubmissions] = useState<ExamSubmission[]>([]);
  const [adminSubmissions, setAdminSubmissions] = useState<ExamSubmission[]>([]);
  const [firestoreExamIds, setFirestoreExamIds] = useState<Set<string>>(new Set());
  const [firestoreSubmissionIds, setFirestoreSubmissionIds] = useState<Set<string>>(new Set());
  const [examRooms, setExamRooms] = useState<ExamRoom[]>([]);
  const [classAssignments, setClassAssignments] = useState<ClassExamAssignment[]>([]);
  const [studentRoom, setStudentRoom] = useState<ExamRoom | null>(null);
  const [studentAssignments, setStudentAssignments] = useState<ClassExamAssignment[]>([]);
  const [todayVN, setTodayVN] = useState<string>(() => getClientVietnamTodayStr());
  const [preselectedExamForAssign, setPreselectedExamForAssign] = useState<{
    examId: string;
    nonce: number;
  } | null>(null);
  const roomsSectionRef = useRef<HTMLDivElement>(null);
  const [dataLoading, setDataLoading] = useState(false);

  const [activeExam, setActiveExam] = useState<ExamData | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [reviewPair, setReviewPair] = useState<{
    exam: ExamData;
    submission: ExamSubmission;
  } | null>(null);

  const [examGradeFilter, setExamGradeFilter] = useState<'ALL' | '6' | '7' | '8' | '9'>('ALL');
  const [examClassFilter, setExamClassFilter] = useState<string>('ALL');
  const [editingExamId, setEditingExamId] = useState<string | null>(null);
  const [editExamForm, setEditExamForm] = useState<{
    title: string;
    examCode: string;
    subject: string;
    grade: string;
    className: string;
    durationMinutes: number;
    allowAiGeometryDraw: boolean;
  } | null>(null);
  const [isSavingExamClassification, setIsSavingExamClassification] = useState(false);
  const [examClassificationError, setExamClassificationError] = useState<string | null>(null);
  const [togglingAiExamId, setTogglingAiExamId] = useState<string | null>(null);

  const teacherSyncReadyRef = useRef(false);

  const loadTeacherWorkspace = useCallback(async (currentUser: User) => {
    setDataLoading(true);
    teacherSyncReadyRef.current = false;
    try {
      await syncAdminWorkspaceWithFirestore(currentUser, 'bidirectional').catch(() => null);
      const idToken = await currentUser.getIdToken();
      const [
        firestoreExams,
        rosterRes,
        teachersRes,
        serverSubsRes,
        roomsRes,
        initialServerExamsRes,
        firestoreSubs,
      ] = await Promise.all([
        fetchAvailableExams(currentUser).catch(() => [] as ExamData[]),
        fetch('/api/admin/students', {
          headers: { Authorization: `Bearer ${idToken}` },
        }),
        fetch('/api/admin/teachers', {
          headers: { Authorization: `Bearer ${idToken}` },
        }),
        fetch('/api/admin/submissions', {
          headers: { Authorization: `Bearer ${idToken}` },
        }),
        fetch('/api/admin/rooms', {
          headers: { Authorization: `Bearer ${idToken}` },
        }),
        fetch('/api/admin/exams', {
          headers: { Authorization: `Bearer ${idToken}` },
        }),
        isUserAdmin(currentUser)
          ? fetchAllSubmissionsForAdmin().catch(() => [] as ExamSubmission[])
          : Promise.resolve([] as ExamSubmission[]),
      ]);

      const initialServerExamsData = initialServerExamsRes.ok
        ? ((await initialServerExamsRes.json()) as { exams: ExamData[] })
        : { exams: [] };
      const existingServerExamIds = new Set(
        (initialServerExamsData.exams || []).map((e) => e.id)
      );

      // Sync only missing published Firestore exams to SQLite so existing classification edits are never overwritten
      let syncedAnyFirestoreExam = false;
      for (const ex of firestoreExams) {
        if (ex.id !== SAMPLE_EXAM_ID && ex.isPublished && !existingServerExamIds.has(ex.id)) {
          const syncRes = await fetch('/api/admin/exams', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${idToken}`,
            },
            body: JSON.stringify(ex),
          });
          if (syncRes.ok) syncedAnyFirestoreExam = true;
        }
      }

      let serverExamsList = initialServerExamsData.exams || [];
      if (syncedAnyFirestoreExam) {
        const refreshedRes = await fetch('/api/admin/exams', {
          headers: { Authorization: `Bearer ${idToken}` },
        });
        if (refreshedRes.ok) {
          const refreshedData = (await refreshedRes.json()) as { exams: ExamData[] };
          serverExamsList = refreshedData.exams || serverExamsList;
        }
      }

      const mergedMap = new Map<string, ExamData>();
      for (const ex of [SAMPLE_MATH9_EXAM, ...firestoreExams, ...serverExamsList]) {
        mergedMap.set(ex.id, ex);
      }
      setExams(Array.from(mergedMap.values()));

      if (rosterRes.ok) {
        const rosterData = (await rosterRes.json()) as {
          students: TeacherStudentAccount[];
        };
        setStudentRoster(rosterData.students || []);
      }

      if (teachersRes.ok) {
        const teachersData = (await teachersRes.json()) as {
          teachers: TeacherGoogleAccount[];
        };
        setTeacherRoster(teachersData.teachers || []);
      }

      if (roomsRes.ok) {
        const roomsData = (await roomsRes.json()) as {
          rooms: ExamRoom[];
          assignments: ClassExamAssignment[];
          todayVN?: string;
        };
        setExamRooms(roomsData.rooms || []);
        setClassAssignments(roomsData.assignments || []);
        if (roomsData.todayVN) setTodayVN(roomsData.todayVN);
      }

      setFirestoreExamIds(
        new Set(firestoreExams.filter((e) => e.id !== SAMPLE_EXAM_ID).map((e) => e.id))
      );

      const serverSubsData = serverSubsRes.ok
        ? ((await serverSubsRes.json()) as {
            submissions: ExamSubmission[];
            overrides?: Record<
              string,
              { essayScore: number; teacherFeedback: string; essayDetails: EssayGradingMap }
            >;
            attachmentsBySubmission?: Record<string, EssayAttachmentsMap>;
          })
        : { submissions: [], overrides: {}, attachmentsBySubmission: {} };
      const overridesMap = serverSubsData.overrides || {};
      const attsMap = serverSubsData.attachmentsBySubmission || {};
      const subMap = new Map<string, ExamSubmission>();
      for (const s of serverSubsData.submissions || []) {
        subMap.set(s.id, s);
      }
      const fsSubIds = new Set<string>();
      for (const fsSub of firestoreSubs) {
        fsSubIds.add(fsSub.id);
        if (!subMap.has(fsSub.id)) {
          const ov = overridesMap[fsSub.id];
          const atts = attsMap[fsSub.id];
          const mergedAtts =
            atts && Object.keys(atts).length > 0 ? atts : fsSub.essayAttachments;
          subMap.set(
            fsSub.id,
            ov
              ? {
                  ...fsSub,
                  essayAttachments: mergedAtts,
                  essayScore: ov.essayScore,
                  teacherFeedback: ov.teacherFeedback || fsSub.teacherFeedback,
                  essayDetails: ov.essayDetails,
                  status: 'graded',
                }
              : mergedAtts
              ? { ...fsSub, essayAttachments: mergedAtts }
              : fsSub
          );
        }
      }
      setFirestoreSubmissionIds(fsSubIds);
      setAdminSubmissions(Array.from(subMap.values()));
      teacherSyncReadyRef.current = true;
    } finally {
      setDataLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!teacherUser || !isUserAdmin(teacherUser) || !teacherSyncReadyRef.current) {
      return;
    }
    const timer = window.setTimeout(() => {
      syncAdminWorkspaceWithFirestore(teacherUser, 'push_only').catch(() => null);
    }, 2200);
    return () => window.clearTimeout(timer);
  }, [
    teacherUser,
    studentRoster,
    teacherRoster,
    examRooms,
    classAssignments,
    exams,
    adminSubmissions,
  ]);

  const loadStudentWorkspace = useCallback(async (token: string, silent = false) => {
    if (!silent) setDataLoading(true);
    try {
      const [examsRes, subsRes] = await Promise.all([
        fetch('/api/student/exams', {
          headers: { Authorization: `Bearer ${token}` },
        }),
        fetch('/api/student/submissions', {
          headers: { Authorization: `Bearer ${token}` },
        }),
      ]);

      if (examsRes.status === 401 || subsRes.status === 401) {
        const failedRes = examsRes.status === 401 ? examsRes : subsRes;
        let msg = 'Phiên thi của học sinh đã hết hạn. Vui lòng đăng nhập lại.';
        try {
          const errData = await parseApiJson<{ error?: string }>(failedRes, msg);
          if (errData.error) msg = errData.error;
        } catch (err) {
          if (err instanceof Error) msg = err.message;
        }
        setStudentSession(null);
        setMySubmissions([]);
        setStudentRoom(null);
        setStudentAssignments([]);
        setLoginError(msg);
        return;
      }

      if (examsRes.ok) {
        const data = await parseApiJson<{
          room?: ExamRoom | null;
          assignments?: ClassExamAssignment[];
          exams?: ExamData[];
          todayVN?: string;
        }>(examsRes, 'Không thể tải danh sách đề thi của phòng thi.');
        setStudentRoom(data.room || null);
        setStudentAssignments(data.assignments || []);
        setExams(data.exams || []);
        if (data.todayVN) setTodayVN(data.todayVN);
      } else if (!silent) {
        const errData = await parseApiJson<{ error?: string }>(
          examsRes,
          'Không thể tải phòng thi của lớp.'
        ).catch((e) => ({ error: e instanceof Error ? e.message : undefined }));
        if (errData.error) setLoginError(errData.error);
      }

      if (subsRes.ok) {
        const subData = await parseApiJson<{
          submissions: ExamSubmission[];
          examsById: Record<string, ExamData>;
          examsBySubmissionId?: Record<string, ExamData>;
        }>(subsRes, 'Không thể tải lịch sử bài nộp.');
        setMySubmissions(subData.submissions || []);
        setExamsById((prev) => ({
          ...prev,
          ...(subData.examsById || {}),
        }));
        if (subData.examsBySubmissionId) {
          setExamsBySubmissionId((prev) => ({
            ...prev,
            ...subData.examsBySubmissionId,
          }));
        }
      }
    } catch (err) {
      if (!silent && err instanceof Error) {
        setLoginError(err.message);
      }
    } finally {
      if (!silent) setDataLoading(false);
    }
  }, []);

  // Real-time check for student room expiration / teacher revocation
  useEffect(() => {
    if (!studentSession) return;
    const refreshStudentRoom = () => {
      setTodayVN(getClientVietnamTodayStr());
      if (!activeExam) {
        loadStudentWorkspace(studentSession.token, true);
      }
    };
    const timer = window.setInterval(refreshStudentRoom, 30_000);
    const onFocus = () => refreshStudentRoom();
    window.addEventListener('focus', onFocus);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', onFocus);
    };
  }, [studentSession, activeExam, loadStudentWorkspace]);

  useEffect(() => {
    testConnection();
    const unsub = onAuthStateChanged(auth, async (u) => {
      if (u) {
        try {
          const idToken = await u.getIdToken();
          const verifyRes = await fetch('/api/teacher/me', {
            headers: { Authorization: `Bearer ${idToken}` },
          });
          if (!verifyRes.ok) {
            const errBody = (await verifyRes.json().catch(() => ({}))) as {
              error?: string;
            };
            await signOut(auth);
            setTeacherUser(null);
            setLoginError(
              errBody.error ||
                'Tài khoản Google này chưa được cấp quyền Giáo viên. Học sinh vui lòng đăng nhập bằng Mã học sinh và Mật khẩu do giáo viên cấp.'
            );
            setAuthReady(true);
            return;
          }
        } catch {
          await signOut(auth);
          setTeacherUser(null);
          setLoginError('Không thể xác thực tài khoản Giáo viên với máy chủ. Vui lòng thử lại.');
          setAuthReady(true);
          return;
        }
        setLoginError(null);
        setStudentSession(null);
        setTeacherUser(u);
        setAuthReady(true);
        await loadTeacherWorkspace(u);
      } else {
        setTeacherUser(null);
        setAdminSubmissions([]);
        setStudentRoster([]);
        setTeacherRoster([]);
        setExamRooms([]);
        setClassAssignments([]);
        setAuthReady(true);
      }
    });
    return unsub;
  }, [loadTeacherWorkspace]);

  const handleTeacherGoogleLogin = async () => {
    setLoginLoading(true);
    setLoginError(null);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      const code =
        typeof err === 'object' && err && 'code' in err
          ? String((err as { code?: string }).code)
          : '';
      if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
        setLoginError('Bạn đã đóng cửa sổ đăng nhập Google trước khi hoàn tất.');
      } else if (code === 'auth/popup-blocked') {
        setLoginError(
          'Trình duyệt đang chặn cửa sổ bật lên (popup). Vui lòng cho phép popup cho trang web này rồi thử lại.'
        );
      } else if (code === 'auth/unauthorized-domain') {
        const host = typeof window !== 'undefined' ? window.location.hostname : '';
        setLoginError(
          `Tên miền hiện tại (${host || 'unknown'}) chưa được cấp phép trong Firebase Authentication (Authorized domains).`
        );
      } else {
        setLoginError(
          err instanceof Error
            ? err.message
            : 'Đăng nhập Giáo viên bằng Google không thành công. Vui lòng thử lại.'
        );
      }
    } finally {
      setLoginLoading(false);
    }
  };

  const handleStudentLogin = async (studentCode: string, password: string) => {
    setLoginLoading(true);
    setLoginError(null);
    try {
      const res = await fetch('/api/student/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ studentCode, password }),
      });
      const data = await parseApiJson<{
        token?: string;
        student?: TeacherStudentAccount;
        error?: string;
      }>(res, 'Máy chủ trả về phản hồi không hợp lệ khi đăng nhập.');
      if (!res.ok || !data.token || !data.student) {
        throw new Error(data.error || 'Mã học sinh hoặc mật khẩu không đúng.');
      }
      const session: StudentSessionState = {
        token: data.token,
        student: data.student,
      };
      setStudentSession(session);
      setActiveTab('exams');
      await loadStudentWorkspace(session.token);
    } catch (err) {
      setLoginError(
        err instanceof Error ? err.message : 'Không thể đăng nhập phòng thi.'
      );
    } finally {
      setLoginLoading(false);
    }
  };

  const handleLogout = async () => {
    setLoginError(null);
    setActiveExam(null);
    setReviewPair(null);
    setActiveTab('exams');
    if (teacherUser) {
      await signOut(auth);
      setTeacherUser(null);
      setExamRooms([]);
      setClassAssignments([]);
    }
    if (studentSession) {
      setStudentSession(null);
      setMySubmissions([]);
      setExamsBySubmissionId({});
      setStudentRoom(null);
      setStudentAssignments([]);
      setExams([SAMPLE_MATH9_EXAM]);
    }
  };

  const handleSubmitExam = async (
    answers: StudentAnswersMap,
    durationSeconds: number,
    essayAttachments: EssayAttachmentsMap = {}
  ) => {
    if (!activeExam) return;
    setIsSubmitting(true);

    const attachmentIdsByQuestion: Record<string, string[]> = {};
    for (const [qId, list] of Object.entries(essayAttachments)) {
      if (Array.isArray(list) && list.length > 0) {
        attachmentIdsByQuestion[qId] = list.map((a) => a.id);
      }
    }

    try {
      if (studentSession) {
        const res = await fetch('/api/student/submit', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${studentSession.token}`,
          },
          body: JSON.stringify({
            examId: activeExam.id,
            answers,
            attachmentIdsByQuestion,
            durationSeconds,
          }),
        });
        const data = await parseApiJson<{
          submission?: ExamSubmission;
          exam?: ExamData;
          error?: string;
        }>(res, 'Không thể nộp bài thi.');
        if (!res.ok || !data.submission || !data.exam) {
          throw new Error(data.error || 'Không thể nộp bài thi.');
        }
        const created = data.submission;
        const fullExam = data.exam;
        setMySubmissions((prev) => [created, ...prev]);
        setExamsById((prev) => ({ ...prev, [fullExam.id]: fullExam }));
        setExamsBySubmissionId((prev) => ({ ...prev, [created.id]: fullExam }));
        setReviewPair({ exam: fullExam, submission: created });
        setActiveExam(null);
      } else if (teacherUser) {
        const teacherProfile: StudentProfile = {
          uid: teacherUser.uid,
          displayName: teacherUser.displayName || 'Giáo viên (Thi thử)',
          studentCode: 'GV-TEST',
          className: 'Quản trị',
          role: 'teacher',
        };
        const created = await submitExamAttempt(
          activeExam,
          answers,
          durationSeconds,
          teacherUser,
          teacherProfile
        );

        if (Object.keys(attachmentIdsByQuestion).length > 0) {
          const idToken = await teacherUser.getIdToken();
          const linkRes = await fetch(
            `/api/admin/submissions/${encodeURIComponent(created.id)}/link-attachments`,
            {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${idToken}`,
              },
              body: JSON.stringify({
                examId: activeExam.id,
                attachmentIdsByQuestion,
              }),
            }
          );
          if (linkRes.ok) {
            const linkData = (await linkRes.json()) as {
              essayAttachments?: EssayAttachmentsMap;
            };
            if (
              linkData.essayAttachments &&
              Object.keys(linkData.essayAttachments).length > 0
            ) {
              created.essayAttachments = linkData.essayAttachments;
            }
          }
        }

        setFirestoreSubmissionIds((prev) => new Set(prev).add(created.id));
        setAdminSubmissions((prev) => [created, ...prev]);
        setReviewPair({ exam: activeExam, submission: created });
        setActiveExam(null);
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleDeleteExam = async (examId: string) => {
    if (examId === SAMPLE_EXAM_ID || !teacherUser) return;
    const idToken = await teacherUser.getIdToken();
    const tasks: Array<Promise<unknown>> = [
      fetch(`/api/admin/exams/${encodeURIComponent(examId)}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${idToken}` },
      }),
    ];
    if (firestoreExamIds.has(examId)) {
      tasks.push(removeExamFromFirestore(examId).catch(() => {}));
    }
    await Promise.all(tasks);
    setExams((prev) => prev.filter((e) => e.id !== examId));
    setClassAssignments((prev) => prev.filter((a) => a.examId !== examId));
  };

  const handleGradeSubmission = async (
    submissionId: string,
    essayScore: number,
    teacherFeedback: string,
    essayDetails?: EssayGradingMap
  ) => {
    if (!teacherUser) return;
    const idToken = await teacherUser.getIdToken();
    const isExternalFirestore = firestoreSubmissionIds.has(submissionId);

    const res = await fetch(
      `/api/admin/submissions/${encodeURIComponent(submissionId)}/grade`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          essayScore,
          teacherFeedback,
          essayDetails,
          isExternalFirestore: true,
        }),
      }
    );

    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      throw new Error(data.error || 'Không thể lưu điểm tự luận.');
    }

    const result = (await res.json()) as { storage?: 'sqlite' | 'firestore' };
    if (result.storage === 'firestore' && isExternalFirestore && isUserAdmin(teacherUser)) {
      await updateSubmissionEssayGrade(submissionId, essayScore, teacherFeedback);
    }
  };

  const handleDeleteSubmission = async (submissionId: string) => {
    if (teacherUser) {
      const idToken = await teacherUser.getIdToken();
      const res = await fetch(
        `/api/admin/submissions/${encodeURIComponent(submissionId)}`,
        {
          method: 'DELETE',
          headers: { Authorization: `Bearer ${idToken}` },
        }
      );
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || 'Không thể huỷ bài nộp.');
      }
      if (firestoreSubmissionIds.has(submissionId) && isUserAdmin(teacherUser)) {
        await deleteSubmissionFromFirestore(submissionId).catch(() => {});
      }
      setFirestoreSubmissionIds((prev) => {
        const next = new Set(prev);
        next.delete(submissionId);
        return next;
      });
      setAdminSubmissions((prev) => prev.filter((s) => s.id !== submissionId));
      setReviewPair((prev) => (prev?.submission.id === submissionId ? null : prev));
      return;
    }

    if (studentSession) {
      const res = await fetch(
        `/api/student/submissions/${encodeURIComponent(submissionId)}`,
        {
          method: 'DELETE',
          headers: { Authorization: `Bearer ${studentSession.token}` },
        }
      );
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || 'Không thể huỷ bài nộp.');
      }
      setMySubmissions((prev) => prev.filter((s) => s.id !== submissionId));
      setReviewPair((prev) => (prev?.submission.id === submissionId ? null : prev));
    }
  };

  const isTeacher = Boolean(teacherUser);
  const liveTodayVN = todayVN || getClientVietnamTodayStr();

  const studentAssignmentByExamId = useMemo(() => {
    const m = new Map<string, ClassExamAssignment>();
    for (const a of studentAssignments) {
      if (a.status === 'active' && a.startDate <= liveTodayVN && liveTodayVN <= a.endDate) {
        if (!m.has(a.examId)) m.set(a.examId, a);
      }
    }
    return m;
  }, [studentAssignments, liveTodayVN]);

  const visibleStudentExams = useMemo(() => {
    if (isTeacher) return exams;
    return exams.filter((ex) => studentAssignmentByExamId.has(ex.id));
  }, [isTeacher, exams, studentAssignmentByExamId]);

  const activeTeacherAssignmentsByExamId = useMemo(() => {
    const m = new Map<string, ClassExamAssignment[]>();
    for (const a of classAssignments) {
      if (a.status === 'active' && a.endDate >= liveTodayVN) {
        const list = m.get(a.examId) || [];
        list.push(a);
        m.set(a.examId, list);
      }
    }
    return m;
  }, [classAssignments, liveTodayVN]);

  const submittedExamIdsSet = useMemo(
    () => new Set(mySubmissions.map((s) => s.examId)),
    [mySubmissions]
  );

  const availableClasses = useMemo(() => {
    const classMap = new Map<string, string>();
    const addClass = (raw?: string) => {
      const cleaned = cleanClassFilterName(raw);
      if (!cleaned) return;
      const key = normalizeClassFilterKey(cleaned);
      if (!classMap.has(key)) classMap.set(key, cleaned);
    };
    for (const r of examRooms) addClass(r.className);
    for (const st of studentRoster) addClass(st.className);
    for (const ex of exams) addClass(ex.className);
    return Array.from(classMap.values()).sort((a, b) => a.localeCompare(b, 'vi'));
  }, [examRooms, studentRoster, exams]);

  const filteredTeacherExams = useMemo(() => {
    return exams.filter((ex) => {
      if (examGradeFilter !== 'ALL') {
        const gNum = extractGradeNumber(ex.grade);
        if (gNum !== examGradeFilter) return false;
      }
      if (examClassFilter === '__SHARED__') {
        if (cleanClassFilterName(ex.className)) return false;
      } else if (examClassFilter !== 'ALL') {
        if (normalizeClassFilterKey(ex.className) !== examClassFilter) return false;
      }
      return true;
    });
  }, [exams, examGradeFilter, examClassFilter]);

  const startEditExamClassification = (ex: ExamData) => {
    setEditingExamId(ex.id);
    setExamClassificationError(null);
    setEditExamForm({
      title: ex.title,
      examCode: ex.examCode || '',
      subject: ex.subject || 'TOÁN HỌC',
      grade: normalizeGradeValue(ex.grade, 'LỚP 9'),
      className: cleanClassFilterName(ex.className || ''),
      durationMinutes: Number(ex.durationMinutes) || 90,
      allowAiGeometryDraw: Boolean(ex.allowAiGeometryDraw),
    });
  };

  const handleToggleExamAiGeometry = async (ex: ExamData) => {
    if (!teacherUser) return;
    const nextAllow = !Boolean(ex.allowAiGeometryDraw);
    setTogglingAiExamId(ex.id);
    try {
      const idToken = await teacherUser.getIdToken();
      const res = await fetch(
        `/api/admin/exams/${encodeURIComponent(ex.id)}/ai-geometry`,
        {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${idToken}`,
          },
          body: JSON.stringify({ allowAiGeometryDraw: nextAllow }),
        }
      );
      const data = (await res.json().catch(() => ({}))) as {
        exam?: ExamData;
      };
      if (res.ok && data.exam) {
        const updated = data.exam;
        setExams((prev) => prev.map((item) => (item.id === updated.id ? updated : item)));
        setExamsById((prev) => ({ ...prev, [updated.id]: updated }));
      }
    } finally {
      setTogglingAiExamId(null);
    }
  };

  const handleSaveExamClassification = async (examId: string) => {
    if (!teacherUser || !editExamForm) return;
    setIsSavingExamClassification(true);
    setExamClassificationError(null);
    try {
      const idToken = await teacherUser.getIdToken();
      const res = await fetch(
        `/api/admin/exams/${encodeURIComponent(examId)}/classification`,
        {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${idToken}`,
          },
          body: JSON.stringify({
            title: editExamForm.title,
            examCode: editExamForm.examCode,
            subject: editExamForm.subject,
            grade: normalizeGradeValue(editExamForm.grade, 'LỚP 9'),
            className: cleanClassFilterName(editExamForm.className),
            durationMinutes: Number(editExamForm.durationMinutes) || 90,
            allowAiGeometryDraw: editExamForm.allowAiGeometryDraw,
          }),
        }
      );
      const data = (await res.json().catch(() => ({}))) as {
        exam?: ExamData;
        error?: string;
      };
      if (!res.ok || !data.exam) {
        throw new Error(data.error || 'Không thể cập nhật phân loại đề thi.');
      }
      const updated = data.exam;
      setExams((prev) => prev.map((e) => (e.id === updated.id ? updated : e)));
      setExamsById((prev) => ({ ...prev, [updated.id]: updated }));
      setEditingExamId(null);
      setEditExamForm(null);
    } catch (err) {
      setExamClassificationError(
        err instanceof Error ? err.message : 'Lỗi khi cập nhật phân loại đề thi.'
      );
    } finally {
      setIsSavingExamClassification(false);
    }
  };

  if (!authReady) {
    return (
      <div className="min-h-screen bg-[#F8FAFC] flex items-center justify-center">
        <div className="text-sm text-slate-500">Đang tải hệ thống phòng thi...</div>
      </div>
    );
  }

  if (!teacherUser && !studentSession) {
    return (
      <LoginView
        onStudentLogin={handleStudentLogin}
        onTeacherGoogleLogin={handleTeacherGoogleLogin}
        onClearError={() => setLoginError(null)}
        isLoading={loginLoading}
        errorMsg={loginError}
      />
    );
  }

  const activeProfile: StudentProfile = studentSession
    ? {
        uid: studentSession.student.studentCode,
        displayName: studentSession.student.displayName,
        studentCode: studentSession.student.studentCode,
        className: studentSession.student.className,
        schoolName: studentSession.student.schoolName,
        role: 'student',
      }
    : {
        uid: teacherUser!.uid,
        displayName: teacherUser!.displayName || 'Giáo viên quản trị',
        studentCode: 'GV-ADMIN',
        className: 'Giáo viên',
        role: 'teacher',
      };

  const getActiveAuthToken = async (): Promise<string> => {
    if (studentSession) return studentSession.token;
    if (teacherUser) return teacherUser.getIdToken();
    return '';
  };

  // Active full-screen exam room
  if (activeExam) {
    return (
      <ExamWorkspace
        exam={activeExam}
        profile={activeProfile}
        getAuthToken={getActiveAuthToken}
        onSubmitExam={handleSubmitExam}
        onExitExam={() => setActiveExam(null)}
        isSubmitting={isSubmitting}
      />
    );
  }

  return (
    <div className="min-h-screen bg-[#F8FAFC] flex flex-col">
      {/* Strict 3-Zone Top Bar Contract */}
      <header className="bg-white border-b border-slate-200 sticky top-0 z-30">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-3.5 flex items-center justify-between gap-8">
          <button
            type="button"
            onClick={() => {
              setReviewPair(null);
              setActiveTab('exams');
            }}
            className="font-display text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0 cursor-pointer"
          >
            EduExam
          </button>

          <nav className="flex items-center gap-6 text-sm font-medium overflow-x-auto">
            <button
              type="button"
              onClick={() => {
                setReviewPair(null);
                setActiveTab('exams');
              }}
              className={`whitespace-nowrap shrink-0 py-1 transition-colors cursor-pointer ${
                activeTab === 'exams' && !reviewPair
                  ? 'text-sky-700 underline underline-offset-8 decoration-2'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Phòng thi
            </button>

            {isTeacher ? (
              <>
                <button
                  type="button"
                  onClick={() => {
                    setReviewPair(null);
                    setActiveTab('upload');
                  }}
                  className={`whitespace-nowrap shrink-0 py-1 transition-colors cursor-pointer ${
                    activeTab === 'upload' && !reviewPair
                      ? 'text-sky-700 underline underline-offset-8 decoration-2'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Nạp đề thi
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setReviewPair(null);
                    setActiveTab('bank');
                  }}
                  className={`whitespace-nowrap shrink-0 py-1 transition-colors cursor-pointer ${
                    activeTab === 'bank' && !reviewPair
                      ? 'text-sky-700 underline underline-offset-8 decoration-2'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Kho câu hỏi
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setReviewPair(null);
                    setActiveTab('students');
                  }}
                  className={`whitespace-nowrap shrink-0 py-1 transition-colors cursor-pointer ${
                    activeTab === 'students' && !reviewPair
                      ? 'text-sky-700 underline underline-offset-8 decoration-2'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Cấp mã học sinh
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setReviewPair(null);
                    setActiveTab('gradebook');
                  }}
                  className={`whitespace-nowrap shrink-0 py-1 transition-colors cursor-pointer ${
                    activeTab === 'gradebook' && !reviewPair
                      ? 'text-sky-700 underline underline-offset-8 decoration-2'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Bảng điểm GV
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setReviewPair(null);
                  setActiveTab('history');
                }}
                className={`whitespace-nowrap shrink-0 py-1 transition-colors cursor-pointer ${
                  activeTab === 'history' && !reviewPair
                    ? 'text-sky-700 underline underline-offset-8 decoration-2'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Lịch sử bài làm
              </button>
            )}
          </nav>

          <div className="flex items-center gap-2.5 shrink-0">
            <ZoomControl />
            <button
              type="button"
              onClick={handleLogout}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs sm:text-sm font-medium text-slate-700 border border-slate-200 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <LogOut className="w-4 h-4" />
              Đăng xuất
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1">
        {reviewPair ? (
          <SubmissionResultView
            exam={reviewPair.exam}
            submission={reviewPair.submission}
            isTeacher={isTeacher}
            getAuthToken={getActiveAuthToken}
            onBack={() => setReviewPair(null)}
            onCancelSubmission={() => handleDeleteSubmission(reviewPair.submission.id)}
            onRetake={() => {
              const targetId = reviewPair.exam.id;
              const retakeExam =
                exams.find((e) => e.id === targetId) || reviewPair.exam;
              setReviewPair(null);
              setActiveExam(retakeExam);
            }}
          />
        ) : isTeacher && activeTab === 'upload' && teacherUser ? (
          <ExamUploaderView
            user={teacherUser}
            availableClasses={availableClasses}
            onExamSaved={(saved) => {
              setFirestoreExamIds((prev) => new Set(prev).add(saved.id));
              setExams((prev) => [saved, ...prev.filter((e) => e.id !== saved.id)]);
              setActiveTab('exams');
            }}
            onTakeExamImmediately={(ex) => setActiveExam(ex)}
          />
        ) : isTeacher && activeTab === 'bank' && teacherUser ? (
          <QuestionBankView
            getTeacherToken={() => teacherUser.getIdToken()}
            exams={exams}
            availableClasses={availableClasses}
            onExamPublished={(publishedExam) => {
              setExams((prev) => [
                publishedExam,
                ...prev.filter((e) => e.id !== publishedExam.id),
              ]);
              setActiveTab('exams');
            }}
          />
        ) : isTeacher && activeTab === 'students' && teacherUser ? (
          <TeacherStudentsView
            students={studentRoster}
            teachers={teacherRoster}
            getAuthToken={() => teacherUser.getIdToken()}
            onStudentsChanged={setStudentRoster}
            onTeachersChanged={setTeacherRoster}
            onStudentUpdated={(previousCode, updated) => {
              setAdminSubmissions((prev) =>
                prev.map((sub) =>
                  sub.studentCode === previousCode
                    ? {
                        ...sub,
                        studentCode: updated.studentCode,
                        studentUid: updated.studentCode,
                        studentName: updated.displayName,
                        className: updated.className,
                      }
                    : sub
                )
              );
            }}
          />
        ) : !isTeacher && activeTab === 'history' ? (
          <HistoryAndGradebook
            submissions={mySubmissions}
            exams={Object.values(examsById)}
            isAdminMode={false}
            onInspectSubmission={(sub) => {
              const baseEx =
                examsById[sub.examId] ||
                exams.find((e) => e.id === sub.examId) ||
                SAMPLE_MATH9_EXAM;
              const ex =
                examsBySubmissionId[sub.id] || resolveExamForSubmission(baseEx, sub);
              setReviewPair({ exam: ex, submission: sub });
            }}
            onSubmissionUpdated={() => {}}
            onDeleteSubmission={handleDeleteSubmission}
          />
        ) : isTeacher && activeTab === 'gradebook' && teacherUser ? (
          <HistoryAndGradebook
            submissions={adminSubmissions}
            exams={exams}
            students={studentRoster}
            isAdminMode={true}
            getTeacherToken={() => teacherUser.getIdToken()}
            onInspectSubmission={(sub) => {
              const baseEx = exams.find((e) => e.id === sub.examId) || SAMPLE_MATH9_EXAM;
              const ex = resolveExamForSubmission(baseEx, sub);
              setReviewPair({ exam: ex, submission: sub });
            }}
            onSubmissionUpdated={(updated) => {
              setAdminSubmissions((prev) =>
                prev.map((s) => (s.id === updated.id ? updated : s))
              );
            }}
            onDeleteSubmission={handleDeleteSubmission}
            onGradeSubmission={handleGradeSubmission}
          />
        ) : (
          /* Default Tab: Exam Portal */
          <div className="max-w-6xl mx-auto px-4 sm:px-6 py-8 space-y-8">
            {/* Candidate or Teacher Banner */}
            <section className="bg-white border border-slate-200 rounded-xl p-6">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div className="flex items-start gap-3.5">
                  {isTeacher ? (
                    <ShieldCheck className="w-5 h-5 text-sky-700 mt-1 shrink-0" />
                  ) : (
                    <UserCheck className="w-5 h-5 text-sky-700 mt-1 shrink-0" />
                  )}
                  <div className="space-y-1">
                    <div className="text-xs text-slate-500">
                      {isTeacher
                        ? 'Tài khoản Giáo viên quản trị (Admin)'
                        : 'Thí sinh đang đăng nhập phòng thi'}
                    </div>
                    <h1 className="font-display text-xl font-bold text-slate-900">
                      {activeProfile.displayName}
                    </h1>
                    <div className="text-sm text-slate-600 flex flex-wrap items-center gap-x-2.5 gap-y-1">
                      {isTeacher ? (
                        <>
                          <span>{teacherUser?.email}</span>
                          <span aria-hidden="true">·</span>
                          <span>{studentRoster.length} học sinh đã cấp mã</span>
                          <span aria-hidden="true">·</span>
                          <span>
                            {teacherRoster.filter((t) => t.active).length} giáo viên Google
                          </span>
                        </>
                      ) : (
                        <>
                          <span>
                            Mã học sinh:{' '}
                            <strong className="text-slate-900 font-mono-tabular">
                              {activeProfile.studentCode}
                            </strong>
                          </span>
                          {activeProfile.className && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span>
                                Lớp:{' '}
                                <strong className="text-slate-900">
                                  {activeProfile.className}
                                </strong>
                              </span>
                            </>
                          )}
                          {activeProfile.schoolName && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span>{activeProfile.schoolName}</span>
                            </>
                          )}
                        </>
                      )}
                    </div>
                  </div>
                </div>

                {isTeacher && (
                  <div className="flex flex-wrap items-center gap-3">
                    <button
                      type="button"
                      onClick={() => setActiveTab('bank')}
                      className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-slate-700 border border-slate-200 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                    >
                      <Layers className="w-4 h-4" />
                      Kho câu hỏi & Ma trận
                    </button>
                    <button
                      type="button"
                      onClick={() => setActiveTab('students')}
                      className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-slate-700 border border-slate-200 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                    >
                      <Users className="w-4 h-4" />
                      Cấp mã học sinh
                    </button>
                    <button
                      type="button"
                      onClick={() => setActiveTab('upload')}
                      className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-sky-700 hover:bg-sky-800 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                    >
                      <FilePlus2 className="w-4 h-4" />
                      Tải đề thi mới
                    </button>
                  </div>
                )}
              </div>
            </section>

            {/* Teacher Class Exam Rooms & Assignments */}
            {isTeacher && teacherUser && (
              <div ref={roomsSectionRef}>
                <ClassExamRoomsPanel
                  rooms={examRooms}
                  assignments={classAssignments}
                  exams={exams}
                  students={studentRoster}
                  todayVN={liveTodayVN}
                  preselectedExamForAssign={preselectedExamForAssign}
                  getAuthToken={() => teacherUser.getIdToken()}
                  onRoomsAndAssignmentsUpdated={(nextRooms, nextAssignments, nextToday) => {
                    setExamRooms(nextRooms);
                    setClassAssignments(nextAssignments);
                    if (nextToday) setTodayVN(nextToday);
                  }}
                />
              </div>
            )}

            {/* Available Exams Grid */}
            <section className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="font-display text-lg font-bold text-slate-900">
                    {isTeacher
                      ? `Kho đề thi gốc (${
                          examGradeFilter === 'ALL' && examClassFilter === 'ALL'
                            ? exams.length
                            : `${filteredTeacherExams.length}/${exams.length}`
                        })`
                      : `${studentRoom?.roomName || `Phòng thi lớp ${activeProfile.className || 'của bạn'}`} (${visibleStudentExams.length} đề đang mở)`}
                  </h2>
                  {!isTeacher && (
                    <p className="text-xs text-slate-500 mt-0.5">
                      Chỉ hiển thị các đề giáo viên giao cho lớp {activeProfile.className || 'của bạn'} và còn trong thời hạn làm bài (hôm nay: {formatVnDate(liveTodayVN)}).
                    </p>
                  )}
                </div>
                {dataLoading && (
                  <span className="text-xs text-slate-500">Đang đồng bộ phòng thi...</span>
                )}
              </div>

              {isTeacher && (
                <div className="flex flex-wrap items-center justify-between gap-3 bg-white border border-slate-200 rounded-xl px-4 py-3">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-xs font-semibold text-slate-600 mr-1">
                      Lọc theo khối:
                    </span>
                    <button
                      type="button"
                      onClick={() => setExamGradeFilter('ALL')}
                      className={`px-3 py-1.5 text-xs font-semibold border rounded-lg transition-colors cursor-pointer ${
                        examGradeFilter === 'ALL'
                          ? 'bg-slate-900 text-white border-slate-900'
                          : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      Tất cả
                    </button>
                    {(['6', '7', '8', '9'] as const).map((gNum) => (
                      <button
                        key={gNum}
                        type="button"
                        onClick={() => setExamGradeFilter(gNum)}
                        className={`px-3 py-1.5 text-xs font-semibold border rounded-lg transition-colors cursor-pointer ${
                          examGradeFilter === gNum
                            ? 'bg-sky-700 text-white border-sky-700'
                            : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                        }`}
                      >
                        Khối {gNum}
                      </button>
                    ))}
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <label
                      htmlFor="exam-class-filter"
                      className="text-xs font-semibold text-slate-600"
                    >
                      Theo lớp:
                    </label>
                    <select
                      id="exam-class-filter"
                      value={examClassFilter}
                      onChange={(e) => setExamClassFilter(e.target.value)}
                      className="px-3 py-1.5 text-xs font-medium bg-white border border-slate-300 rounded-lg"
                    >
                      <option value="ALL">Tất cả lớp</option>
                      <option value="__SHARED__">Dùng chung cả khối</option>
                      {availableClasses.map((cls) => (
                        <option key={cls} value={normalizeClassFilterKey(cls)}>
                          Lớp {cls}
                        </option>
                      ))}
                    </select>
                    {(examGradeFilter !== 'ALL' || examClassFilter !== 'ALL') && (
                      <button
                        type="button"
                        onClick={() => {
                          setExamGradeFilter('ALL');
                          setExamClassFilter('ALL');
                        }}
                        className="px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 border border-slate-200 rounded-lg cursor-pointer"
                      >
                        Xoá lọc
                      </button>
                    )}
                  </div>
                </div>
              )}

              {!isTeacher && visibleStudentExams.length === 0 ? (
                <div className="bg-white border border-slate-200 rounded-xl p-10 text-center space-y-2.5">
                  <DoorOpen className="w-8 h-8 text-slate-400 mx-auto" />
                  <div className="text-base font-semibold text-slate-900">
                    Hiện chưa có đề thi nào đang mở trong phòng lớp {activeProfile.className || ''}
                  </div>
                  <p className="text-xs sm:text-sm text-slate-500 max-w-lg mx-auto">
                    {activeProfile.className
                      ? `Giáo viên chưa giao đề mới cho lớp ${activeProfile.className}, hoặc các đề trước đó đã hết thời hạn làm bài / được giáo viên thu hồi.`
                      : 'Tài khoản của bạn chưa được gắn tên lớp. Vui lòng liên hệ giáo viên để cập nhật lớp.'}
                  </p>
                </div>
              ) : isTeacher && filteredTeacherExams.length === 0 ? (
                <div className="bg-white border border-slate-200 rounded-xl p-8 text-center space-y-2.5">
                  <div className="text-sm font-semibold text-slate-900">
                    Không có đề kiểm tra nào khớp bộ lọc khối / lớp hiện tại
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setExamGradeFilter('ALL');
                      setExamClassFilter('ALL');
                    }}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-sky-700 border border-sky-200 hover:bg-sky-50 rounded-lg cursor-pointer"
                  >
                    Hiển thị lại tất cả đề
                  </button>
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                  {(isTeacher ? filteredTeacherExams : visibleStudentExams).map((ex) => {
                    const qCount = countQuestions(ex);
                    const canDelete = isTeacher && ex.id !== SAMPLE_EXAM_ID;
                    const studentAssign = !isTeacher
                      ? studentAssignmentByExamId.get(ex.id)
                      : undefined;
                    const teacherAssigns = isTeacher
                      ? activeTeacherAssignmentsByExamId.get(ex.id) || []
                      : [];
                    const hasSubmitted = !isTeacher && submittedExamIdsSet.has(ex.id);
                    const isEditingThis = isTeacher && editingExamId === ex.id && editExamForm !== null;

                    return (
                      <div
                        key={ex.id}
                        className="bg-white border border-slate-200 rounded-xl p-6 flex flex-col justify-between gap-5"
                      >
                        <div className="space-y-2.5">
                          <div className="text-xs text-slate-500 flex flex-wrap items-center gap-x-2 gap-y-1">
                            <span>{ex.subject}</span>
                            <span aria-hidden="true">·</span>
                            <span className="font-semibold text-sky-800">
                              {formatGradeDisplay(ex.grade)}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span className="font-medium text-slate-700">
                              {ex.className ? `Lớp ${ex.className}` : 'Dùng chung cả khối'}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span>{ex.examCode || 'ĐỀ CHUẨN'}</span>
                            {ex.schoolYear && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span>{ex.schoolYear}</span>
                              </>
                            )}
                          </div>

                          <h3 className="font-display text-lg font-bold text-slate-900 leading-snug">
                            {ex.title}
                          </h3>

                          {ex.school && (
                            <div className="text-xs font-medium text-slate-600">
                              {ex.school}
                            </div>
                          )}

                          {isEditingThis && editExamForm && (
                            <div className="mt-2 p-4 bg-slate-50 border border-slate-200 rounded-xl space-y-3">
                              <div className="text-xs font-bold text-slate-800">
                                Cập nhật phân loại Khối / Lớp &amp; Thông tin đề
                              </div>
                              {examClassificationError && (
                                <div className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
                                  {examClassificationError}
                                </div>
                              )}
                              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                                <div className="sm:col-span-2">
                                  <label className="block text-[11px] font-medium text-slate-600 mb-1">
                                    Tên đề kiểm tra
                                  </label>
                                  <input
                                    type="text"
                                    value={editExamForm.title}
                                    onChange={(e) =>
                                      setEditExamForm({ ...editExamForm, title: e.target.value })
                                    }
                                    className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-lg"
                                  />
                                </div>
                                <div>
                                  <label className="block text-[11px] font-medium text-slate-600 mb-1">
                                    Khối lớp
                                  </label>
                                  <select
                                    value={editExamForm.grade}
                                    onChange={(e) =>
                                      setEditExamForm({ ...editExamForm, grade: e.target.value })
                                    }
                                    className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-lg"
                                  >
                                    {GRADE_OPTIONS.map((opt) => (
                                      <option key={opt.value} value={opt.value}>
                                        {opt.label}
                                      </option>
                                    ))}
                                  </select>
                                </div>
                                <div>
                                  <label className="block text-[11px] font-medium text-slate-600 mb-1">
                                    Lớp (trống = cả khối)
                                  </label>
                                  <input
                                    type="text"
                                    list="app-known-classes"
                                    value={editExamForm.className}
                                    onChange={(e) =>
                                      setEditExamForm({ ...editExamForm, className: e.target.value })
                                    }
                                    placeholder="VD: 6A, 7B, 8A, 9A"
                                    className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-lg"
                                  />
                                </div>
                                <div>
                                  <label className="block text-[11px] font-medium text-slate-600 mb-1">
                                    Mã đề
                                  </label>
                                  <input
                                    type="text"
                                    value={editExamForm.examCode}
                                    onChange={(e) =>
                                      setEditExamForm({ ...editExamForm, examCode: e.target.value })
                                    }
                                    className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-lg"
                                  />
                                </div>
                                <div>
                                  <label className="block text-[11px] font-medium text-slate-600 mb-1">
                                    Thời gian (phút)
                                  </label>
                                  <input
                                    type="number"
                                    min={5}
                                    max={300}
                                    value={editExamForm.durationMinutes}
                                    onChange={(e) =>
                                      setEditExamForm({
                                        ...editExamForm,
                                        durationMinutes: Number(e.target.value) || 90,
                                      })
                                    }
                                    className="w-full px-2.5 py-1.5 text-xs font-mono-tabular bg-white border border-slate-300 rounded-lg"
                                  />
                                </div>
                                <div className="sm:col-span-2 pt-1">
                                  <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
                                    <input
                                      type="checkbox"
                                      checked={editExamForm.allowAiGeometryDraw}
                                      onChange={(e) =>
                                        setEditExamForm({
                                          ...editExamForm,
                                          allowAiGeometryDraw: e.target.checked,
                                        })
                                      }
                                      className="rounded border-slate-300 text-sky-700 focus:ring-sky-600"
                                    />
                                    <span>Cho phép học sinh dùng AI vẽ hình theo đề khi làm bài</span>
                                  </label>
                                </div>
                              </div>
                              <datalist id="app-known-classes">
                                {availableClasses.map((cls) => (
                                  <option key={cls} value={cls} />
                                ))}
                              </datalist>
                              <div className="flex items-center justify-end gap-2 pt-1">
                                <button
                                  type="button"
                                  disabled={isSavingExamClassification}
                                  onClick={() => {
                                    setEditingExamId(null);
                                    setEditExamForm(null);
                                    setExamClassificationError(null);
                                  }}
                                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-600 bg-white border border-slate-300 hover:bg-slate-100 rounded-lg cursor-pointer"
                                >
                                  <X className="w-3.5 h-3.5" />
                                  Huỷ
                                </button>
                                <button
                                  type="button"
                                  disabled={isSavingExamClassification}
                                  onClick={() => handleSaveExamClassification(ex.id)}
                                  className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-white bg-sky-700 hover:bg-sky-800 disabled:opacity-60 rounded-lg cursor-pointer"
                                >
                                  <Check className="w-3.5 h-3.5" />
                                  {isSavingExamClassification ? 'Đang lưu...' : 'Lưu phân loại'}
                                </button>
                              </div>
                            </div>
                          )}

                          <div className="pt-1 flex flex-wrap items-center gap-4 text-xs text-slate-600">
                            <span className="inline-flex items-center gap-1.5 font-mono-tabular">
                              <Clock className="w-3.5 h-3.5 text-slate-400" />
                              {ex.durationMinutes} phút
                            </span>
                            <span className="inline-flex items-center gap-1.5 font-mono-tabular">
                              <BookOpen className="w-3.5 h-3.5 text-slate-400" />
                              {qCount} câu hỏi ({ex.sections.length} phần)
                            </span>
                          </div>

                          {!isTeacher && studentAssign && (
                            <div className="pt-2 space-y-1.5">
                              <div className="inline-flex flex-wrap items-center gap-2 text-xs font-medium text-sky-800 bg-sky-50 border border-sky-200 rounded-lg px-3 py-1.5">
                                <Calendar className="w-3.5 h-3.5 shrink-0" />
                                <span>
                                  Phòng lớp {studentAssign.className} · Làm từ{' '}
                                  <strong className="font-mono-tabular">
                                    {formatVnDate(studentAssign.startDate)}
                                  </strong>{' '}
                                  đến hết{' '}
                                  <strong className="font-mono-tabular">
                                    {formatVnDate(studentAssign.endDate)}
                                  </strong>
                                </span>
                                {studentAssign.endDate === liveTodayVN && (
                                  <span className="text-red-700 font-semibold">
                                    (Hạn cuối hôm nay)
                                  </span>
                                )}
                              </div>
                              {studentAssign.note && (
                                <div className="text-xs text-slate-600">
                                  Lưu ý GV: {studentAssign.note}
                                </div>
                              )}
                              {hasSubmitted && (
                                <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700">
                                  <CheckCircle2 className="w-3.5 h-3.5" />
                                  Bạn đã nộp bài cho đề này (xem lại ở tab Lịch sử bài làm)
                                </div>
                              )}
                            </div>
                          )}

                          {isTeacher && teacherAssigns.length > 0 && (
                            <div className="pt-1.5 text-xs text-emerald-800">
                              Đang giao cho:{' '}
                              <span className="font-semibold">
                                {teacherAssigns
                                  .map(
                                    (a) =>
                                      `Lớp ${a.className} (đến hết ${formatVnDate(a.endDate)})`
                                  )
                                  .join(', ')}
                              </span>
                            </div>
                          )}
                        </div>

                        <div className="pt-4 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2.5">
                          <div className="flex flex-wrap items-center gap-2">
                            <button
                              type="button"
                              onClick={() => {
                                if (!isTeacher && studentAssign) {
                                  const nowToday = getClientVietnamTodayStr();
                                  if (nowToday > studentAssign.endDate) {
                                    setTodayVN(nowToday);
                                    if (studentSession) {
                                      loadStudentWorkspace(studentSession.token, true);
                                    }
                                    return;
                                  }
                                }
                                setActiveExam(ex);
                              }}
                              className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-sky-700 hover:bg-sky-800 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                            >
                              <Play className="w-4 h-4" />
                              {isTeacher ? 'Thi thử đề này' : 'Vào phòng thi'}
                            </button>

                            {isTeacher && (
                              <button
                                type="button"
                                onClick={() => {
                                  setPreselectedExamForAssign({
                                    examId: ex.id,
                                    nonce: Date.now(),
                                  });
                                  roomsSectionRef.current?.scrollIntoView({
                                    behavior: 'smooth',
                                    block: 'start',
                                  });
                                }}
                                className="inline-flex items-center gap-1.5 px-3 py-2.5 text-xs font-semibold text-sky-700 border border-sky-200 hover:bg-sky-50 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                              >
                                <Send className="w-3.5 h-3.5" />
                                Giao cho lớp...
                              </button>
                            )}

                            {isTeacher && (
                              <button
                                type="button"
                                disabled={togglingAiExamId === ex.id}
                                onClick={() => void handleToggleExamAiGeometry(ex)}
                                className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg border transition-colors cursor-pointer whitespace-nowrap disabled:opacity-60 ${
                                  ex.allowAiGeometryDraw
                                    ? 'border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                                    : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                                }`}
                                title="Bật/tắt quyền cho học sinh dùng AI vẽ hình theo nội dung đề"
                              >
                                <Sparkles className="w-3.5 h-3.5" />
                                {togglingAiExamId === ex.id
                                  ? 'Đang lưu...'
                                  : ex.allowAiGeometryDraw
                                  ? 'AI vẽ hình: Đang bật'
                                  : 'AI vẽ hình: Đang tắt'}
                              </button>
                            )}
                          </div>

                          {canDelete && (
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() =>
                                  editingExamId === ex.id
                                    ? (setEditingExamId(null), setEditExamForm(null))
                                    : startEditExamClassification(ex)
                                }
                                className="inline-flex items-center gap-1 px-2.5 py-2 text-xs font-medium text-slate-700 border border-slate-200 hover:bg-slate-50 rounded-lg transition-colors cursor-pointer"
                                title="Phân loại khối / lớp cho đề thi"
                              >
                                <Edit3 className="w-3.5 h-3.5" />
                                Phân loại Khối/Lớp
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDeleteExam(ex.id)}
                                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-red-700 hover:bg-red-50 rounded-lg transition-colors cursor-pointer"
                                title="Xoá đề thi này"
                              >
                                <Trash2 className="w-4 h-4" />
                                Xoá
                              </button>
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          </div>
        )}
      </main>
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <AppContent />
    </ErrorBoundary>
  );
}
