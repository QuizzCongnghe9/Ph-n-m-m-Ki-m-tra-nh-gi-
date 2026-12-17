import React, { useState } from 'react';
import {
  AlertCircle,
  BookOpen,
  CheckCircle2,
  Eye,
  EyeOff,
  FileText,
  GraduationCap,
  KeyRound,
  ShieldCheck,
  UserCheck,
} from 'lucide-react';
import { MathText } from './MathText';
import { ZoomControl } from './ZoomControl';

interface LoginViewProps {
  onStudentLogin: (studentCode: string, password: string) => Promise<void>;
  onTeacherGoogleLogin: () => Promise<void>;
  onClearError?: () => void;
  isLoading: boolean;
  errorMsg: string | null;
}

export const LoginView: React.FC<LoginViewProps> = ({
  onStudentLogin,
  onTeacherGoogleLogin,
  onClearError,
  isLoading,
  errorMsg,
}) => {
  const [loginMode, setLoginMode] = useState<'student' | 'teacher'>('student');
  const [studentCode, setStudentCode] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showSamplePreview, setShowSamplePreview] = useState(false);

  const switchMode = (mode: 'student' | 'teacher') => {
    setLoginMode(mode);
    onClearError?.();
  };

  const handleStudentSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await onStudentLogin(studentCode.trim(), password);
  };

  return (
    <div className="min-h-screen bg-[#F8FAFC] flex flex-col">
      <header className="bg-white border-b border-slate-200">
        <div className="max-w-6xl mx-auto px-6 py-4 flex items-center justify-between gap-8">
          <span className="font-display text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0">
            EduExam
          </span>
          <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600">
            <a href="#cau-truc" className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0">
              Cấu trúc đề
            </a>
            <a href="#tinh-nang" className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0">
              Tải đề PDF/LaTeX
            </a>
            <a href="#dang-nhap" className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0">
              Phòng thi
            </a>
          </nav>
          <div className="flex items-center gap-2.5 shrink-0">
            <ZoomControl />
            <button
              type="button"
              onClick={() => switchMode(loginMode === 'student' ? 'teacher' : 'student')}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs sm:text-sm font-medium text-slate-700 border border-slate-200 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {loginMode === 'student' ? (
                <>
                  <ShieldCheck className="w-4 h-4 text-sky-700" />
                  Cổng Giáo viên
                </>
              ) : (
                <>
                  <GraduationCap className="w-4 h-4 text-sky-700" />
                  Cổng Học sinh
                </>
              )}
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-6xl w-full mx-auto px-6 py-12 lg:py-16">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-stretch">
          {/* Left Column: Academic Editorial Overview */}
          <div className="lg:col-span-7 flex flex-col justify-between space-y-8">
            <div className="space-y-5">
              <p className="text-xs font-medium text-sky-700 tracking-wide">
                Hệ thống kiểm tra đánh giá trực tuyến · Chuẩn GDPT 2018
              </p>
              <h1 className="font-display text-3xl sm:text-4xl font-bold text-slate-900 leading-tight [text-wrap:balance]">
                Phòng thi trực tuyến theo mã học sinh và kho đề thi LaTeX/PDF
              </h1>
              <p className="text-base text-slate-600 leading-relaxed max-w-2xl">
                Học sinh chỉ cần nhập Mã học sinh và Mật khẩu do giáo viên cấp để vào làm bài ngay. Giáo viên đăng nhập bằng tài khoản quản trị để tải đề PDF/LaTeX, cấp tài khoản học sinh và chấm điểm bài thi.
              </p>
            </div>

            {/* 4-part exam spec grid */}
            <div id="cau-truc" className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="bg-white border border-slate-200 rounded-xl p-5">
                <div className="text-xs font-medium text-slate-500 mb-1">
                  Phần I · 3,0 điểm
                </div>
                <div className="font-display font-semibold text-slate-900 mb-1.5">
                  Trắc nghiệm nhiều lựa chọn
                </div>
                <p className="text-sm text-slate-600 leading-relaxed">
                  12 câu hỏi 4 phương án A, B, C, D. Chấm điểm tự động 0,25 điểm mỗi câu đúng.
                </p>
              </div>

              <div className="bg-white border border-slate-200 rounded-xl p-5">
                <div className="text-xs font-medium text-slate-500 mb-1">
                  Phần II · 2,0 điểm
                </div>
                <div className="font-display font-semibold text-slate-900 mb-1.5">
                  Trắc nghiệm Đúng – Sai
                </div>
                <p className="text-sm text-slate-600 leading-relaxed">
                  Mỗi câu gồm 4 ý a, b, c, d. Tính điểm luỹ tiến chuẩn 0,1 / 0,25 / 0,5 / 1,0 điểm.
                </p>
              </div>

              <div className="bg-white border border-slate-200 rounded-xl p-5">
                <div className="text-xs font-medium text-slate-500 mb-1">
                  Phần III · 2,0 điểm
                </div>
                <div className="font-display font-semibold text-slate-900 mb-1.5">
                  Trả lời ngắn
                </div>
                <p className="text-sm text-slate-600 leading-relaxed">
                  Thí sinh nhập trực tiếp giá trị số (hỗ trợ cả dấu phẩy thập phân kiểu Việt Nam).
                </p>
              </div>

              <div className="bg-white border border-slate-200 rounded-xl p-5">
                <div className="text-xs font-medium text-slate-500 mb-1">
                  Phần IV · 3,0 điểm
                </div>
                <div className="font-display font-semibold text-slate-900 mb-1.5">
                  Tự luận & Hướng dẫn giải
                </div>
                <p className="text-sm text-slate-600 leading-relaxed">
                  Trình bày bài giải, hiển thị hình vẽ minh hoạ và đối chiếu biểu điểm chi tiết.
                </p>
              </div>
            </div>

            {/* Sample preview toggle */}
            <div id="tinh-nang" className="bg-white border border-slate-200 rounded-xl p-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <FileText className="w-5 h-5 text-sky-700 shrink-0" />
                  <div>
                    <div className="text-sm font-semibold text-slate-900">
                      Đề thi mẫu đã nạp sẵn: Kiểm tra Cuối Học Kì I — Toán Lớp 9
                    </div>
                    <div className="text-xs text-slate-500">
                      Trường TH & THCS Chư Đang Ya · Đề số 1 · 90 phút · 23 câu hỏi
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setShowSamplePreview((v) => !v)}
                  className="px-3 py-1.5 text-xs font-medium text-sky-700 border border-sky-200 hover:bg-sky-50 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                >
                  {showSamplePreview ? 'Ẩn xem thử công thức' : 'Xem thử công thức LaTeX'}
                </button>
              </div>

              {showSamplePreview && (
                <div className="mt-4 pt-4 border-t border-slate-100 text-sm text-slate-700 space-y-2">
                  <div>
                    <span className="font-semibold text-slate-900">Câu 2 (Mẫu): </span>
                    <MathText text="Cặp số nào sau đây là nghiệm của hệ phương trình $\begin{cases} x + y = 4 \\ 2x - y = 5 \end{cases}$?" />
                  </div>
                  <div>
                    <span className="font-semibold text-slate-900">Câu 21 (Mẫu): </span>
                    <MathText text="Rút gọn biểu thức $A = \left( \frac{\sqrt{x}}{\sqrt{x} - 1} - \frac{1}{x - \sqrt{x}} \right) : \frac{\sqrt{x} + 1}{\sqrt{x} - 1}$ với $x > 0, x \neq 1$." />
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Right Column: Dual-Mode Login Card */}
          <div id="dang-nhap" className="lg:col-span-5 flex flex-col justify-center">
            <div className="bg-white border border-slate-200 rounded-xl p-7 sm:p-8 space-y-6">
              {/* Interactive Role Selector */}
              <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100 rounded-lg">
                <button
                  type="button"
                  onClick={() => switchMode('student')}
                  className={`px-3 py-2 text-xs sm:text-sm font-semibold rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                    loginMode === 'student'
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Học sinh vào thi
                </button>
                <button
                  type="button"
                  onClick={() => switchMode('teacher')}
                  className={`px-3 py-2 text-xs sm:text-sm font-semibold rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                    loginMode === 'teacher'
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Giáo viên (Admin)
                </button>
              </div>

              {errorMsg && (
                <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
                  {errorMsg}
                </div>
              )}

              {loginMode === 'student' ? (
                <form onSubmit={handleStudentSubmit} className="space-y-5">
                  <div className="space-y-1.5">
                    <div className="inline-flex items-center gap-2 text-xs font-medium text-sky-700">
                      <UserCheck className="w-4 h-4" />
                      Phòng thi trực tuyến cho thí sinh
                    </div>
                    <h2 className="font-display text-2xl font-bold text-slate-900">
                      Đăng nhập vào thi
                    </h2>
                    <p className="text-sm text-slate-600 leading-relaxed">
                      Nhập Mã học sinh và Mật khẩu do giáo viên cung cấp để mở đề thi.
                    </p>
                  </div>

                  <div className="flex items-start gap-2.5 rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900 leading-relaxed">
                    <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                    <div>
                      <span className="font-semibold">Ghi chú: </span>
                      Các em hãy mở trực tiếp đường link bằng trình duyệt{' '}
                      <span className="font-semibold">Chrome</span> hoặc{' '}
                      <span className="font-semibold">Safari</span> (tránh bấm mở trực tiếp trong{' '}
                      <span className="font-semibold">Zalo</span> hoặc{' '}
                      <span className="font-semibold">Messenger</span> để không bị chặn đăng nhập).
                    </div>
                  </div>

                  <div className="space-y-4">
                    <div>
                      <label
                        htmlFor="student-code-input"
                        className="block text-xs font-semibold text-slate-700 mb-1.5"
                      >
                        Mã học sinh
                      </label>
                      <input
                        id="student-code-input"
                        type="text"
                        required
                        autoComplete="username"
                        value={studentCode}
                        onChange={(e) => setStudentCode(e.target.value)}
                        placeholder="Ví dụ: HS9A01"
                        className="w-full px-3.5 py-2.5 text-sm font-mono-tabular uppercase bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-600 focus:border-sky-600"
                      />
                    </div>

                    <div>
                      <label
                        htmlFor="student-password-input"
                        className="block text-xs font-semibold text-slate-700 mb-1.5"
                      >
                        Mật khẩu giáo viên cấp
                      </label>
                      <div className="relative">
                        <input
                          id="student-password-input"
                          type={showPassword ? 'text' : 'password'}
                          required
                          autoComplete="current-password"
                          value={password}
                          onChange={(e) => setPassword(e.target.value)}
                          placeholder="Nhập mật khẩu..."
                          className="w-full pl-3.5 pr-10 py-2.5 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-600 focus:border-sky-600"
                        />
                        <button
                          type="button"
                          onClick={() => setShowPassword((v) => !v)}
                          aria-label={showPassword ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-500 hover:text-slate-700 cursor-pointer"
                        >
                          {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                        </button>
                      </div>
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={isLoading || !studentCode.trim() || !password}
                    className="w-full inline-flex items-center justify-center gap-2.5 px-5 py-3 text-sm font-semibold text-white bg-sky-700 hover:bg-sky-800 disabled:opacity-60 rounded-lg transition-colors cursor-pointer"
                  >
                    <KeyRound className="w-4 h-4" />
                    {isLoading ? 'Đang xác thực...' : 'Vào phòng thi ngay'}
                  </button>

                  <div className="pt-4 border-t border-slate-100 space-y-2 text-xs text-slate-500">
                    <div className="flex items-start gap-2">
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                      <span>Không cần tài khoản Google hoặc email cá nhân.</span>
                    </div>
                    <div className="flex items-start gap-2">
                      <BookOpen className="w-4 h-4 text-sky-700 shrink-0" />
                      <span>Chưa có mã? Liên hệ giáo viên bộ môn để được cấp mã thi.</span>
                    </div>
                  </div>
                </form>
              ) : (
                <div className="space-y-5">
                  <div className="space-y-1.5">
                    <div className="inline-flex items-center gap-2 text-xs font-medium text-sky-700">
                      <ShieldCheck className="w-4 h-4" />
                      Khu vực dành riêng cho Giáo viên
                    </div>
                    <h2 className="font-display text-2xl font-bold text-slate-900">
                      Đăng nhập Giáo viên bằng Google
                    </h2>
                    <p className="text-sm text-slate-600 leading-relaxed">
                      Sử dụng tài khoản Google của Giáo viên quản trị (hoặc Gmail giáo viên đã được cấp quyền) để tải đề PDF/LaTeX, cấp mã học sinh và chấm bài.
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={onTeacherGoogleLogin}
                    disabled={isLoading}
                    className="w-full inline-flex items-center justify-center gap-3 px-5 py-3 text-sm font-semibold text-white bg-slate-900 hover:bg-slate-800 disabled:opacity-60 rounded-lg transition-colors cursor-pointer"
                  >
                    <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                      <path
                        fill="#4285F4"
                        d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
                      />
                      <path
                        fill="#34A853"
                        d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
                      />
                      <path
                        fill="#FBBC05"
                        d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
                      />
                      <path
                        fill="#EA4335"
                        d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
                      />
                    </svg>
                    {isLoading ? 'Đang mở xác thực Google...' : 'Đăng nhập Giáo viên bằng Google'}
                  </button>

                  <div className="pt-4 border-t border-slate-100 space-y-2.5 text-xs text-slate-600">
                    <div className="flex items-start gap-2">
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                      <span>Tải tệp đề thi PDF, LaTeX, TXT và xuất bản cho học sinh.</span>
                    </div>
                    <div className="flex items-start gap-2">
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                      <span>Tạo nhanh Mã học sinh & Mật khẩu cho cả lớp học.</span>
                    </div>
                    <div className="flex items-start gap-2">
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                      <span>Xem bảng điểm tổng hợp và chấm phần Tự luận.</span>
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </main>
    </div>
  );
};
