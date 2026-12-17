import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Ban,
  Calendar,
  CheckCircle2,
  Clock,
  DoorOpen,
  Loader2,
  Plus,
  RefreshCw,
  Send,
  Trash2,
  Users,
} from 'lucide-react';
import { ClassExamAssignment, ExamData, ExamRoom } from '../types/exam';
import { formatGradeDisplay } from '../utils/gradeClassification';
import { TeacherStudentAccount } from './TeacherStudentsView';

export function getClientVietnamTodayStr(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Ho_Chi_Minh',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

export function addDaysIsoDate(isoDate: string, days: number): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return isoDate;
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return dt.toISOString().slice(0, 10);
}

export function formatVnDate(isoDate: string): string {
  if (!isoDate || !/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return isoDate || '—';
  const [y, m, d] = isoDate.split('-');
  return `${d}/${m}/${y}`;
}

export function normalizeClassKeyClient(raw: string): string {
  return String(raw || '')
    .trim()
    .replace(/^lớp\s+/i, '')
    .replace(/\s+/g, ' ')
    .toUpperCase()
    .slice(0, 40);
}

export function computeAssignmentLifecycle(
  a: ClassExamAssignment,
  todayVN: string
): 'active_open' | 'scheduled' | 'expired' | 'revoked' {
  if (a.status === 'revoked') return 'revoked';
  if (todayVN > a.endDate) return 'expired';
  if (todayVN < a.startDate) return 'scheduled';
  return 'active_open';
}

interface ClassExamRoomsPanelProps {
  rooms: ExamRoom[];
  assignments: ClassExamAssignment[];
  exams: ExamData[];
  students: TeacherStudentAccount[];
  todayVN: string;
  preselectedExamForAssign: { examId: string; nonce: number } | null;
  getAuthToken: () => Promise<string>;
  onRoomsAndAssignmentsUpdated: (
    nextRooms: ExamRoom[],
    nextAssignments: ClassExamAssignment[],
    nextTodayVN?: string
  ) => void;
}

export const ClassExamRoomsPanel: React.FC<ClassExamRoomsPanelProps> = ({
  rooms,
  assignments,
  exams,
  students,
  todayVN,
  preselectedExamForAssign,
  getAuthToken,
  onRoomsAndAssignmentsUpdated,
}) => {
  const [selectedRoomKey, setSelectedRoomKey] = useState<string>('ALL');
  const [showCreateRoomForm, setShowCreateRoomForm] = useState(false);
  const [newClassName, setNewClassName] = useState('');
  const [newRoomName, setNewRoomName] = useState('');
  const [newRoomDesc, setNewRoomDesc] = useState('');
  const [isCreatingRoom, setIsCreatingRoom] = useState(false);

  const [showAssignForm, setShowAssignForm] = useState(false);
  const [assignExamId, setAssignExamId] = useState<string>(() => exams[0]?.id || '');
  const [assignClassNames, setAssignClassNames] = useState<string[]>([]);
  const [extraClassInput, setExtraClassInput] = useState('');
  const [startDate, setStartDate] = useState<string>(() => todayVN || getClientVietnamTodayStr());
  const [endDate, setEndDate] = useState<string>(() =>
    addDaysIsoDate(todayVN || getClientVietnamTodayStr(), 3)
  );
  const [assignNote, setAssignNote] = useState('');
  const [isAssigning, setIsAssigning] = useState(false);

  const [confirmRevokeId, setConfirmRevokeId] = useState<string | null>(null);
  const [busyAssignmentId, setBusyAssignmentId] = useState<string | null>(null);
  const [confirmDeleteRoomId, setConfirmDeleteRoomId] = useState<string | null>(null);
  const [busyRoomId, setBusyRoomId] = useState<string | null>(null);

  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const effectiveToday = todayVN || getClientVietnamTodayStr();

  useEffect(() => {
    if (!assignExamId && exams.length > 0) {
      setAssignExamId(exams[0].id);
    }
  }, [exams, assignExamId]);

  useEffect(() => {
    if (!preselectedExamForAssign) return;
    setAssignExamId(preselectedExamForAssign.examId);
    setShowAssignForm(true);
    setErrorMsg(null);
    if (selectedRoomKey !== 'ALL') {
      const rm = rooms.find((r) => r.classKey === selectedRoomKey);
      if (rm) setAssignClassNames([rm.className]);
    }
  }, [preselectedExamForAssign, rooms, selectedRoomKey]);

  const studentCountsByClassKey = useMemo(() => {
    const counts = new Map<string, { displayName: string; count: number }>();
    for (const st of students) {
      const key = normalizeClassKeyClient(st.className);
      if (!key) continue;
      const existing = counts.get(key);
      if (existing) {
        existing.count += 1;
      } else {
        counts.set(key, { displayName: st.className.trim(), count: 1 });
      }
    }
    return counts;
  }, [students]);

  const uncreatedStudentClasses = useMemo(() => {
    const existingKeys = new Set(rooms.map((r) => r.classKey));
    const missing: Array<{ classKey: string; className: string; count: number }> = [];
    for (const [key, info] of studentCountsByClassKey.entries()) {
      if (!existingKeys.has(key)) {
        missing.push({
          classKey: key,
          className: info.displayName,
          count: info.count,
        });
      }
    }
    return missing.sort((a, b) => a.classKey.localeCompare(b.classKey));
  }, [rooms, studentCountsByClassKey]);

  const examById = useMemo(() => {
    const m = new Map<string, ExamData>();
    for (const ex of exams) m.set(ex.id, ex);
    return m;
  }, [exams]);

  const activeCountByRoomKey = useMemo(() => {
    const m = new Map<string, number>();
    for (const a of assignments) {
      if (computeAssignmentLifecycle(a, effectiveToday) === 'active_open') {
        m.set(a.classKey, (m.get(a.classKey) || 0) + 1);
      }
    }
    return m;
  }, [assignments, effectiveToday]);

  const filteredAssignments = useMemo(() => {
    const list =
      selectedRoomKey === 'ALL'
        ? assignments
        : assignments.filter((a) => a.classKey === selectedRoomKey);
    return [...list].sort((a, b) => {
      const rank = (item: ClassExamAssignment) => {
        const st = computeAssignmentLifecycle(item, effectiveToday);
        if (st === 'active_open') return 0;
        if (st === 'scheduled') return 1;
        if (st === 'expired') return 2;
        return 3;
      };
      const diff = rank(a) - rank(b);
      if (diff !== 0) return diff;
      return b.updatedAt.localeCompare(a.updatedAt);
    });
  }, [assignments, selectedRoomKey, effectiveToday]);

  const selectedRoom = useMemo(
    () => rooms.find((r) => r.classKey === selectedRoomKey) || null,
    [rooms, selectedRoomKey]
  );

  const handleCreateRoom = async (
    classNameToCreate: string,
    roomNameToCreate?: string,
    descToCreate?: string
  ) => {
    setErrorMsg(null);
    setSuccessMsg(null);
    setIsCreatingRoom(true);
    try {
      const token = await getAuthToken();
      const res = await fetch('/api/admin/rooms', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          className: classNameToCreate,
          roomName: roomNameToCreate,
          description: descToCreate,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        room?: ExamRoom;
        error?: string;
      };
      if (!res.ok || !data.room) {
        throw new Error(data.error || 'Không thể tạo phòng thi theo lớp.');
      }
      const created = data.room;
      const nextRooms = [
        ...rooms.filter((r) => r.classKey !== created.classKey),
        created,
      ].sort((a, b) => a.classKey.localeCompare(b.classKey));
      onRoomsAndAssignmentsUpdated(nextRooms, assignments, effectiveToday);
      setSelectedRoomKey(created.classKey);
      setShowCreateRoomForm(false);
      setNewClassName('');
      setNewRoomName('');
      setNewRoomDesc('');
      setSuccessMsg(`Đã tạo ${created.roomName} (Lớp ${created.className}).`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Lỗi khi tạo phòng thi.');
    } finally {
      setIsCreatingRoom(false);
    }
  };

  const handleDeleteRoom = async (room: ExamRoom) => {
    setErrorMsg(null);
    setSuccessMsg(null);
    setBusyRoomId(room.id);
    try {
      const token = await getAuthToken();
      const res = await fetch(`/api/admin/rooms/${encodeURIComponent(room.id)}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || 'Không thể xoá phòng thi.');
      }
      const nextRooms = rooms.filter((r) => r.id !== room.id);
      const nextAssignments = assignments.filter((a) => a.roomId !== room.id);
      onRoomsAndAssignmentsUpdated(nextRooms, nextAssignments, effectiveToday);
      if (selectedRoomKey === room.classKey) {
        setSelectedRoomKey('ALL');
      }
      setConfirmDeleteRoomId(null);
      setSuccessMsg(`Đã xoá phòng thi lớp ${room.className}.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Lỗi khi xoá phòng thi.');
    } finally {
      setBusyRoomId(null);
    }
  };

  const toggleClassSelection = (className: string) => {
    const key = normalizeClassKeyClient(className);
    setAssignClassNames((prev) => {
      const exists = prev.some((c) => normalizeClassKeyClient(c) === key);
      if (exists) {
        return prev.filter((c) => normalizeClassKeyClient(c) !== key);
      }
      return [...prev, className];
    });
  };

  const handleAssignSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);

    const extraList = extraClassInput
      .split(/[,;\n]/)
      .map((s) => s.trim())
      .filter(Boolean);
    const combinedClasses = [...assignClassNames, ...extraList];

    if (!assignExamId) {
      setErrorMsg('Vui lòng chọn đề thi để giao.');
      return;
    }
    if (combinedClasses.length === 0) {
      setErrorMsg('Vui lòng chọn ít nhất 1 phòng lớp (hoặc nhập tên lớp mới).');
      return;
    }
    if (!startDate || !endDate) {
      setErrorMsg('Vui lòng chọn đầy đủ ngày bắt đầu và ngày kết thúc.');
      return;
    }
    if (startDate > endDate) {
      setErrorMsg('Ngày kết thúc phải lớn hơn hoặc bằng ngày bắt đầu.');
      return;
    }

    setIsAssigning(true);
    try {
      const token = await getAuthToken();
      const res = await fetch('/api/admin/assignments', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          examId: assignExamId,
          classNames: combinedClasses,
          startDate,
          endDate,
          note: assignNote,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        allRooms?: ExamRoom[];
        allAssignments?: ClassExamAssignment[];
        todayVN?: string;
        error?: string;
      };
      if (!res.ok || !data.allRooms || !data.allAssignments) {
        throw new Error(data.error || 'Không thể giao đề cho phòng lớp.');
      }
      onRoomsAndAssignmentsUpdated(data.allRooms, data.allAssignments, data.todayVN);
      setShowAssignForm(false);
      setExtraClassInput('');
      setAssignNote('');
      const targetExam = examById.get(assignExamId);
      setSuccessMsg(
        `Đã yêu cầu lớp ${combinedClasses.join(', ')} làm đề "${
          targetExam?.title || assignExamId
        }" từ ${formatVnDate(startDate)} đến hết ${formatVnDate(endDate)}.`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Lỗi khi giao đề cho lớp.');
    } finally {
      setIsAssigning(false);
    }
  };

  const handleRevokeAssignment = async (assignment: ClassExamAssignment) => {
    setErrorMsg(null);
    setSuccessMsg(null);
    setBusyAssignmentId(assignment.id);
    try {
      const token = await getAuthToken();
      const res = await fetch(
        `/api/admin/assignments/${encodeURIComponent(assignment.id)}/revoke`,
        {
          method: 'POST',
          headers: { Authorization: `Bearer ${token}` },
        }
      );
      const data = (await res.json().catch(() => ({}))) as {
        assignment?: ClassExamAssignment;
        error?: string;
      };
      if (!res.ok || !data.assignment) {
        throw new Error(data.error || 'Không thể thu hồi đề.');
      }
      const updated = data.assignment;
      onRoomsAndAssignmentsUpdated(
        rooms,
        assignments.map((a) => (a.id === updated.id ? updated : a)),
        effectiveToday
      );
      setConfirmRevokeId(null);
      setSuccessMsg(
        `Đã thu hồi đề khỏi Phòng thi lớp ${assignment.className}. Học sinh lớp ${assignment.className} sẽ không còn thấy đề này.`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Lỗi khi thu hồi đề.');
    } finally {
      setBusyAssignmentId(null);
    }
  };

  const handleDeleteAssignmentRow = async (assignmentId: string) => {
    setErrorMsg(null);
    setBusyAssignmentId(assignmentId);
    try {
      const token = await getAuthToken();
      const res = await fetch(
        `/api/admin/assignments/${encodeURIComponent(assignmentId)}`,
        {
          method: 'DELETE',
          headers: { Authorization: `Bearer ${token}` },
        }
      );
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || 'Không thể xoá mục giao đề.');
      }
      onRoomsAndAssignmentsUpdated(
        rooms,
        assignments.filter((a) => a.id !== assignmentId),
        effectiveToday
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Lỗi khi xoá mục giao đề.');
    } finally {
      setBusyAssignmentId(null);
    }
  };

  const openReassignForRow = (a: ClassExamAssignment) => {
    setAssignExamId(a.examId);
    setAssignClassNames([a.className]);
    setStartDate(a.startDate >= effectiveToday ? a.startDate : effectiveToday);
    setEndDate(
      a.endDate >= effectiveToday
        ? a.endDate
        : addDaysIsoDate(effectiveToday, 3)
    );
    setAssignNote(a.note || '');
    setShowAssignForm(true);
    setErrorMsg(null);
  };

  return (
    <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-sky-700">
            <DoorOpen className="w-4 h-4" />
            Quản lý phòng thi theo từng lớp · Hôm nay: {formatVnDate(effectiveToday)}
          </div>
          <h2 className="font-display text-lg font-bold text-slate-900">
            Phòng Thi Theo Lớp &amp; Giao Đề Có Thời Hạn ({rooms.length} phòng)
          </h2>
          <p className="text-xs text-slate-600 max-w-3xl leading-relaxed">
            Đề thi giao vào phòng của lớp nào chỉ hiển thị đúng trong phòng của lớp đó. Khi hết hạn (sau hết ngày kết thúc) hoặc khi giáo viên bấm thu hồi, đề sẽ tự động biến mất khỏi phòng thi của học sinh.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => {
              setShowCreateRoomForm((v) => !v);
              setErrorMsg(null);
            }}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-700 border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            {showCreateRoomForm ? 'Đóng tạo phòng' : 'Tạo phòng thi theo lớp'}
          </button>

          <button
            type="button"
            onClick={() => {
              setShowAssignForm((v) => !v);
              setErrorMsg(null);
              if (!showAssignForm && selectedRoom) {
                setAssignClassNames([selectedRoom.className]);
              }
            }}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-sky-700 hover:bg-sky-800 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
          >
            <Send className="w-3.5 h-3.5" />
            {showAssignForm ? 'Đóng giao đề' : 'Giao đề cho lớp'}
          </button>
        </div>
      </div>

      {/* Quick suggestions from existing student roster */}
      {uncreatedStudentClasses.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 bg-sky-50/70 border border-sky-200 rounded-lg px-4 py-2.5 text-xs text-slate-700">
          <span className="font-medium text-sky-900">
            Phát hiện lớp từ danh sách học sinh chưa tạo phòng:
          </span>
          {uncreatedStudentClasses.map((cls) => (
            <button
              key={cls.classKey}
              type="button"
              disabled={isCreatingRoom}
              onClick={() => handleCreateRoom(cls.className)}
              className="inline-flex items-center gap-1 px-2.5 py-1 font-semibold text-sky-800 bg-white border border-sky-300 hover:bg-sky-100 rounded-md cursor-pointer"
            >
              <Plus className="w-3 h-3" />
              Tạo phòng Lớp {cls.className} ({cls.count} HS)
            </button>
          ))}
        </div>
      )}

      {errorMsg && (
        <div className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-xs sm:text-sm text-red-700">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{errorMsg}</span>
        </div>
      )}

      {successMsg && (
        <div className="flex items-start gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs sm:text-sm text-emerald-800">
          <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{successMsg}</span>
        </div>
      )}

      {/* Create Room Form */}
      {showCreateRoomForm && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            handleCreateRoom(newClassName, newRoomName, newRoomDesc);
          }}
          className="bg-slate-50 border border-slate-200 rounded-xl p-4 sm:p-5 space-y-4"
        >
          <div className="text-sm font-bold text-slate-900">
            Tạo phòng thi mới theo lớp
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Tên lớp * (khớp với lớp của học sinh)
              </label>
              <input
                type="text"
                required
                value={newClassName}
                onChange={(e) => setNewClassName(e.target.value)}
                placeholder="VD: 9A, 9B, 8A1..."
                className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Tên phòng thi (tuỳ chọn)
              </label>
              <input
                type="text"
                value={newRoomName}
                onChange={(e) => setNewRoomName(e.target.value)}
                placeholder={
                  newClassName.trim()
                    ? `Phòng thi lớp ${newClassName.trim()}`
                    : 'VD: Phòng thi lớp 9A'
                }
                className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Mô tả / Ghi chú (tuỳ chọn)
              </label>
              <input
                type="text"
                value={newRoomDesc}
                onChange={(e) => setNewRoomDesc(e.target.value)}
                placeholder="VD: Phòng kiểm tra Toán lớp 9A"
                className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
              />
            </div>
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowCreateRoomForm(false)}
              className="px-3.5 py-2 text-xs font-medium text-slate-600 border border-slate-300 bg-white hover:bg-slate-50 rounded-lg cursor-pointer"
            >
              Đóng
            </button>
            <button
              type="submit"
              disabled={isCreatingRoom || !newClassName.trim()}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-sky-700 hover:bg-sky-800 disabled:opacity-60 rounded-lg cursor-pointer"
            >
              {isCreatingRoom && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              Lưu phòng thi lớp
            </button>
          </div>
        </form>
      )}

      {/* Assign Exam to Class Rooms Form */}
      {showAssignForm && (
        <form
          onSubmit={handleAssignSubmit}
          className="bg-sky-50/50 border border-sky-200 rounded-xl p-4 sm:p-5 space-y-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-sm font-bold text-slate-900">
              Giao đề thi cho phòng lớp &amp; Đặt thời hạn làm bài
            </div>
            <span className="text-xs text-slate-500">
              Sau hết ngày kết thúc, đề tự động biến mất khỏi phòng lớp
            </span>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            <div className="lg:col-span-5">
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Chọn đề thi yêu cầu học sinh làm *
              </label>
              <select
                value={assignExamId}
                onChange={(e) => setAssignExamId(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
              >
                {exams.map((ex) => (
                  <option key={ex.id} value={ex.id}>
                    [{formatGradeDisplay(ex.grade)}
                    {ex.className ? ` · Lớp ${ex.className}` : ''}] {ex.title} (
                    {ex.examCode || ex.subject} · {ex.durationMinutes}p)
                  </option>
                ))}
              </select>
            </div>

            <div className="lg:col-span-3">
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Từ ngày (Ngày/Tháng/Năm) *
              </label>
              <input
                type="date"
                required
                value={startDate}
                onChange={(e) => {
                  const val = e.target.value;
                  setStartDate(val);
                  if (endDate && val > endDate) setEndDate(val);
                }}
                className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg font-mono-tabular"
              />
              <div className="text-[11px] text-slate-500 mt-1">
                Mở từ: {formatVnDate(startDate)}
              </div>
            </div>

            <div className="lg:col-span-4">
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Làm đến hết ngày (Ngày/Tháng/Năm) *
              </label>
              <input
                type="date"
                required
                min={startDate}
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg font-mono-tabular"
              />
              <div className="text-[11px] text-slate-500 mt-1">
                Hết hạn sau 23:59 ngày {formatVnDate(endDate)}
              </div>
            </div>
          </div>

          <div className="space-y-2">
            <label className="block text-xs font-medium text-slate-700">
              Chọn phòng thi theo lớp nhận đề này * (chỉ lớp được chọn mới thấy đề)
            </label>
            <div className="flex flex-wrap gap-2">
              {rooms.map((rm) => {
                const checked = assignClassNames.some(
                  (c) => normalizeClassKeyClient(c) === rm.classKey
                );
                return (
                  <button
                    key={rm.id}
                    type="button"
                    onClick={() => toggleClassSelection(rm.className)}
                    className={`px-3 py-1.5 text-xs font-semibold border rounded-lg transition-colors cursor-pointer ${
                      checked
                        ? 'bg-sky-700 text-white border-sky-700'
                        : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                    }`}
                  >
                    Lớp {rm.className}
                  </button>
                );
              })}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
              <input
                type="text"
                value={extraClassInput}
                onChange={(e) => setExtraClassInput(e.target.value)}
                placeholder="Hoặc nhập thêm lớp mới (vd: 9A, 9B)..."
                className="w-full px-3 py-2 text-xs sm:text-sm bg-white border border-slate-300 rounded-lg"
              />
              <input
                type="text"
                value={assignNote}
                onChange={(e) => setAssignNote(e.target.value)}
                placeholder="Ghi chú/dặn dò học sinh khi làm đề (tuỳ chọn)..."
                className="w-full px-3 py-2 text-xs sm:text-sm bg-white border border-slate-300 rounded-lg"
              />
            </div>
          </div>

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowAssignForm(false)}
              className="px-3.5 py-2 text-xs font-medium text-slate-600 border border-slate-300 bg-white hover:bg-slate-50 rounded-lg cursor-pointer"
            >
              Đóng
            </button>
            <button
              type="submit"
              disabled={isAssigning}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-sky-700 hover:bg-sky-800 disabled:opacity-60 rounded-lg cursor-pointer"
            >
              {isAssigning ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Send className="w-3.5 h-3.5" />
              )}
              Yêu cầu lớp làm đề này
            </button>
          </div>
        </form>
      )}

      {/* Room Filter Tabs */}
      {rooms.length === 0 ? (
        <div className="border border-dashed border-slate-300 rounded-xl p-8 text-center space-y-2 bg-slate-50/50">
          <DoorOpen className="w-7 h-7 text-slate-400 mx-auto" />
          <div className="text-sm font-semibold text-slate-800">
            Chưa có phòng thi theo lớp nào
          </div>
          <p className="text-xs text-slate-500 max-w-md mx-auto">
            Hãy bấm &ldquo;Tạo phòng thi theo lớp&rdquo; (ví dụ Lớp 9A, 9B) hoặc bấm &ldquo;Giao đề cho lớp&rdquo; để tạo phòng và giao đề có thời hạn cho từng lớp.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 pb-3">
            <button
              type="button"
              onClick={() => setSelectedRoomKey('ALL')}
              className={`px-3.5 py-2 text-xs font-semibold rounded-lg border transition-colors cursor-pointer ${
                selectedRoomKey === 'ALL'
                  ? 'bg-slate-900 text-white border-slate-900'
                  : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
              }`}
            >
              Tất cả phòng lớp ({rooms.length})
            </button>

            {rooms.map((rm) => {
              const activeCount = activeCountByRoomKey.get(rm.classKey) || 0;
              const stCount = studentCountsByClassKey.get(rm.classKey)?.count || 0;
              const isSelected = selectedRoomKey === rm.classKey;
              return (
                <button
                  key={rm.id}
                  type="button"
                  onClick={() => setSelectedRoomKey(rm.classKey)}
                  className={`inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold rounded-lg border transition-colors cursor-pointer ${
                    isSelected
                      ? 'bg-sky-700 text-white border-sky-700'
                      : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  <span>Phòng {rm.className}</span>
                  <span
                    className={`font-mono-tabular text-[11px] ${
                      isSelected ? 'text-sky-100' : 'text-slate-500'
                    }`}
                  >
                    · {activeCount} đề mở · {stCount} HS
                  </span>
                </button>
              );
            })}
          </div>

          {selectedRoom && (
            <div className="flex flex-wrap items-center justify-between gap-3 bg-slate-50 border border-slate-200 rounded-lg px-4 py-3">
              <div className="space-y-0.5">
                <div className="text-sm font-bold text-slate-900">
                  {selectedRoom.roomName}
                </div>
                <div className="text-xs text-slate-600 flex flex-wrap items-center gap-3">
                  <span className="inline-flex items-center gap-1">
                    <Users className="w-3.5 h-3.5 text-slate-400" />
                    {studentCountsByClassKey.get(selectedRoom.classKey)?.count || 0} học sinh lớp {selectedRoom.className}
                  </span>
                  {selectedRoom.description && <span>· {selectedRoom.description}</span>}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setAssignClassNames([selectedRoom.className]);
                    setShowAssignForm(true);
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-sky-700 bg-white border border-sky-200 hover:bg-sky-50 rounded-lg cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Giao đề vào phòng {selectedRoom.className}
                </button>

                {confirmDeleteRoomId === selectedRoom.id ? (
                  <span className="inline-flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={busyRoomId === selectedRoom.id}
                      onClick={() => handleDeleteRoom(selectedRoom)}
                      className="px-2.5 py-1.5 text-xs font-semibold text-white bg-red-600 hover:bg-red-700 rounded-lg cursor-pointer"
                    >
                      Xác nhận xoá phòng
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteRoomId(null)}
                      className="px-2.5 py-1.5 text-xs font-medium text-slate-600 bg-white border border-slate-200 rounded-lg cursor-pointer"
                    >
                      Huỷ
                    </button>
                  </span>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteRoomId(selectedRoom.id)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-red-700 hover:bg-red-50 rounded-lg cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Xoá phòng
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Assignments Table */}
          {filteredAssignments.length === 0 ? (
            <div className="border border-slate-200 rounded-xl p-8 text-center text-xs sm:text-sm text-slate-500">
              {selectedRoom
                ? `Phòng thi lớp ${selectedRoom.className} chưa được giao đề thi nào.`
                : 'Chưa có lượt giao đề nào cho các phòng thi lớp.'}
            </div>
          ) : (
            <div className="overflow-x-auto border border-slate-200 rounded-xl">
              <table className="w-full text-left border-collapse text-sm">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                    <th className="py-3 px-4">Phòng lớp</th>
                    <th className="py-3 px-4">Đề thi được giao</th>
                    <th className="py-3 px-4">Thời hạn làm bài</th>
                    <th className="py-3 px-4">Trạng thái hiển thị</th>
                    <th className="py-3 px-4 text-right">Thao tác</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {filteredAssignments.map((a) => {
                    const ex = examById.get(a.examId);
                    const lifecycle = computeAssignmentLifecycle(a, effectiveToday);
                    const isBusy = busyAssignmentId === a.id;

                    return (
                      <tr key={a.id} className="hover:bg-slate-50/60">
                        <td className="py-3 px-4 whitespace-nowrap">
                          <span className="inline-flex items-center gap-1.5 font-semibold text-slate-900">
                            <DoorOpen className="w-3.5 h-3.5 text-sky-700" />
                            Lớp {a.className}
                          </span>
                        </td>
                        <td className="py-3 px-4">
                          <div className="font-semibold text-slate-900">
                            {ex ? ex.title : `Đề (${a.examId})`}
                          </div>
                          <div className="text-xs text-slate-500">
                            {ex
                              ? `${ex.subject} · ${formatGradeDisplay(ex.grade)}${
                                  ex.className ? ` · Lớp ${ex.className}` : ''
                                } · ${ex.examCode} · ${ex.durationMinutes} phút`
                              : 'Đề thi không còn trong kho'}
                            {a.note ? ` · "${a.note}"` : ''}
                          </div>
                        </td>
                        <td className="py-3 px-4 whitespace-nowrap text-xs font-mono-tabular text-slate-700">
                          <div className="inline-flex items-center gap-1.5">
                            <Calendar className="w-3.5 h-3.5 text-slate-400" />
                            <span>
                              {formatVnDate(a.startDate)} → hết {formatVnDate(a.endDate)}
                            </span>
                          </div>
                        </td>
                        <td className="py-3 px-4 whitespace-nowrap text-xs font-semibold">
                          {lifecycle === 'active_open' && (
                            <span className="text-emerald-700 inline-flex items-center gap-1">
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              Đang mở{a.endDate === effectiveToday ? ' (Hạn cuối hôm nay)' : ''}
                            </span>
                          )}
                          {lifecycle === 'scheduled' && (
                            <span className="text-amber-700 inline-flex items-center gap-1">
                              <Clock className="w-3.5 h-3.5" />
                              Chờ mở ({formatVnDate(a.startDate)})
                            </span>
                          )}
                          {lifecycle === 'expired' && (
                            <span className="text-slate-500">
                              Đã hết hạn (tự ẩn với HS)
                            </span>
                          )}
                          {lifecycle === 'revoked' && (
                            <span className="text-red-700 inline-flex items-center gap-1">
                              <Ban className="w-3.5 h-3.5" />
                              Giáo viên đã thu hồi
                            </span>
                          )}
                        </td>
                        <td className="py-3 px-4 text-right whitespace-nowrap space-x-2">
                          {a.status === 'active' && lifecycle !== 'expired' ? (
                            confirmRevokeId === a.id ? (
                              <span className="inline-flex items-center gap-1.5">
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => handleRevokeAssignment(a)}
                                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-white bg-red-600 hover:bg-red-700 disabled:opacity-60 rounded-lg cursor-pointer"
                                >
                                  {isBusy && <Loader2 className="w-3 h-3 animate-spin" />}
                                  Xác nhận thu hồi
                                </button>
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => setConfirmRevokeId(null)}
                                  className="px-2.5 py-1.5 text-xs font-medium text-slate-600 border border-slate-200 hover:bg-slate-100 rounded-lg cursor-pointer"
                                >
                                  Giữ lại
                                </button>
                              </span>
                            ) : (
                              <>
                                <button
                                  type="button"
                                  onClick={() => openReassignForRow(a)}
                                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-sky-700 border border-sky-200 hover:bg-sky-50 rounded-lg cursor-pointer"
                                >
                                  <Calendar className="w-3.5 h-3.5" />
                                  Sửa hạn
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmRevokeId(a.id)}
                                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-red-700 border border-red-200 hover:bg-red-50 rounded-lg cursor-pointer"
                                >
                                  <Ban className="w-3.5 h-3.5" />
                                  Thu hồi đề
                                </button>
                              </>
                            )
                          ) : (
                            <>
                              <button
                                type="button"
                                onClick={() => openReassignForRow(a)}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-sky-700 border border-sky-200 hover:bg-sky-50 rounded-lg cursor-pointer"
                              >
                                <RefreshCw className="w-3.5 h-3.5" />
                                Giao lại
                              </button>
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => handleDeleteAssignmentRow(a.id)}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-500 hover:text-red-700 hover:bg-red-50 rounded-lg cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                                Xoá
                              </button>
                            </>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </section>
  );
};
