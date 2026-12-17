import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  Eraser,
  GripHorizontal,
  Layers,
  Plus,
  Redo2,
  RotateCcw,
  Sparkles,
  Undo2,
  X,
} from 'lucide-react';
import { MathText } from './MathText';

interface MathTypeModalProps {
  isOpen: boolean;
  questionLabel?: string;
  initialLatex?: string;
  onClose: () => void;
  onInsert: (wrappedLatex: string) => void;
}

interface PaletteItem {
  id: string;
  preview: string;
  insertTex: string;
  cursorBack?: number;
  label: string;
}

interface PaletteGroup {
  id: string;
  iconLatex: string;
  title: string;
  items: PaletteItem[];
}

type CategoryTabId =
  | 'algebra'
  | 'derivs'
  | 'statistics'
  | 'matrices'
  | 'sets'
  | 'trig'
  | 'geometry'
  | 'grade9';

const ROW1_SYMBOL_PALETTES: PaletteGroup[] = [
  {
    id: 'rel',
    iconLatex: '$\\le \\neq \\approx$',
    title: 'So sánh & Quan hệ',
    items: [
      { id: 'eq', preview: '$=$', insertTex: ' = ', label: 'Bằng' },
      { id: 'neq', preview: '$\\neq$', insertTex: ' \\neq ', label: 'Khác' },
      { id: 'approx', preview: '$\\approx$', insertTex: ' \\approx ', label: 'Xấp xỉ' },
      { id: 'lt', preview: '$<$', insertTex: ' < ', label: 'Nhỏ hơn' },
      { id: 'gt', preview: '$>$', insertTex: ' > ', label: 'Lớn hơn' },
      { id: 'le', preview: '$\\le$', insertTex: ' \\le ', label: 'Nhỏ hơn hoặc bằng' },
      { id: 'ge', preview: '$\\ge$', insertTex: ' \\ge ', label: 'Lớn hơn hoặc bằng' },
      { id: 'equiv', preview: '$\\equiv$', insertTex: ' \\equiv ', label: 'Đồng dư / Tương đương' },
      { id: 'sim', preview: '$\\sim$', insertTex: ' \\sim ', label: 'Đồng dạng' },
      { id: 'cong', preview: '$\\cong$', insertTex: ' \\cong ', label: 'Bằng nhau (hình học)' },
      { id: 'll', preview: '$\\ll$', insertTex: ' \\ll ', label: 'Rất nhỏ hơn' },
      { id: 'gg', preview: '$\\gg$', insertTex: ' \\gg ', label: 'Rất lớn hơn' },
    ],
  },
  {
    id: 'spaces',
    iconLatex: '$\\; a,b \\cdots$',
    title: 'Khoảng trắng & Dấu ba chấm',
    items: [
      { id: 'sp', preview: '$a\\;b$', insertTex: '\\; ', label: 'Khoảng trắng nhỏ' },
      { id: 'quad', preview: '$a\\quad b$', insertTex: '\\quad ', label: 'Khoảng trắng rộng' },
      { id: 'cdots', preview: '$\\cdots$', insertTex: '\\cdots', label: 'Ba chấm giữa' },
      { id: 'ldots', preview: '$\\dots$', insertTex: '\\dots', label: 'Ba chấm dưới' },
      { id: 'vdots', preview: '$\\vdots$', insertTex: '\\vdots', label: 'Ba chấm dọc' },
      { id: 'ddots', preview: '$\\ddots$', insertTex: '\\ddots', label: 'Ba chấm chéo' },
      { id: 'semi', preview: '$;$', insertTex: ';\\; ', label: 'Dấu chấm phẩy' },
      { id: 'colon', preview: '$:$', insertTex: ' : ', label: 'Dấu chia / Hai chấm' },
    ],
  },
  {
    id: 'embellish',
    iconLatex: "$a'\\; \\vec{a}\\; \\hat{a}$",
    title: 'Mũ, Vectơ & Dấu phụ',
    items: [
      { id: 'prime', preview: "$a'$", insertTex: "'", label: 'Phẩy (đạo hàm)' },
      { id: 'dprime', preview: "$a''$", insertTex: "''", label: 'Hai phẩy' },
      { id: 'vec', preview: '$\\vec{a}$', insertTex: '\\vec{}', cursorBack: 1, label: 'Vectơ 1 chữ' },
      { id: 'hat', preview: '$\\hat{a}$', insertTex: '\\hat{}', cursorBack: 1, label: 'Mũ góc 1 chữ' },
      { id: 'bar', preview: '$\\bar{x}$', insertTex: '\\bar{}', cursorBack: 1, label: 'Trung bình' },
      { id: 'tilde', preview: '$\\tilde{a}$', insertTex: '\\tilde{}', cursorBack: 1, label: 'Dấu ngã' },
      { id: 'dot', preview: '$\\dot{x}$', insertTex: '\\dot{}', cursorBack: 1, label: 'Chấm trên' },
      { id: 'deg', preview: '$^\\circ$', insertTex: '^\\circ', label: 'Ký hiệu độ' },
    ],
  },
  {
    id: 'ops',
    iconLatex: '$\\pm \\cdot \\otimes$',
    title: 'Phép toán',
    items: [
      { id: 'plus', preview: '$+$', insertTex: ' + ', label: 'Cộng' },
      { id: 'minus', preview: '$-$', insertTex: ' - ', label: 'Trừ' },
      { id: 'pm', preview: '$\\pm$', insertTex: ' \\pm ', label: 'Cộng trừ' },
      { id: 'mp', preview: '$\\mp$', insertTex: ' \\mp ', label: 'Trừ cộng' },
      { id: 'cdot', preview: '$\\cdot$', insertTex: ' \\cdot ', label: 'Nhân chấm' },
      { id: 'times', preview: '$\\times$', insertTex: ' \\times ', label: 'Nhân chéo' },
      { id: 'div', preview: '$\\div$', insertTex: ' \\div ', label: 'Chia' },
      { id: 'circ', preview: '$\\circ$', insertTex: ' \\circ ', label: 'Hợp hàm' },
      { id: 'oplus', preview: '$\\oplus$', insertTex: ' \\oplus ', label: 'Tổng trực tiếp' },
      { id: 'otimes', preview: '$\\otimes$', insertTex: ' \\otimes ', label: 'Tích tenxơ' },
      { id: 'ast', preview: '$\\ast$', insertTex: ' \\ast ', label: 'Dấu sao' },
      { id: 'fact', preview: '$n!$', insertTex: '!', label: 'Giai thừa' },
    ],
  },
  {
    id: 'arrows',
    iconLatex: '$\\to \\Leftrightarrow \\downarrow$',
    title: 'Mũi tên & Suy luận',
    items: [
      { id: 'to', preview: '$\\rightarrow$', insertTex: ' \\rightarrow ', label: 'Mũi tên phải' },
      { id: 'larr', preview: '$\\leftarrow$', insertTex: ' \\leftarrow ', label: 'Mũi tên trái' },
      { id: 'lrarr', preview: '$\\leftrightarrow$', insertTex: ' \\leftrightarrow ', label: 'Hai chiều' },
      { id: 'imp', preview: '$\\Rightarrow$', insertTex: ' \\Rightarrow ', label: 'Suy ra' },
      { id: 'limp', preview: '$\\Leftarrow$', insertTex: ' \\Leftarrow ', label: 'Suy ngược' },
      { id: 'iff', preview: '$\\Leftrightarrow$', insertTex: ' \\Leftrightarrow ', label: 'Tương đương' },
      { id: 'uarr', preview: '$\\uparrow$', insertTex: ' \\uparrow ', label: 'Tăng / Lên' },
      { id: 'darr', preview: '$\\downarrow$', insertTex: ' \\downarrow ', label: 'Giảm / Xuống' },
      { id: 'mapsto', preview: '$\\mapsto$', insertTex: ' \\mapsto ', label: 'Ánh xạ' },
      { id: 'nearr', preview: '$\\nearrow$', insertTex: ' \\nearrow ', label: 'Đồng biến' },
      { id: 'searr', preview: '$\\searrow$', insertTex: ' \\searrow ', label: 'Nghịch biến' },
    ],
  },
  {
    id: 'logic',
    iconLatex: '$\\therefore \\forall \\exists$',
    title: 'Logic toán học',
    items: [
      { id: 'therefore', preview: '$\\therefore$', insertTex: ' \\therefore ', label: 'Vậy nên' },
      { id: 'because', preview: '$\\because$', insertTex: ' \\because ', label: 'Bởi vì' },
      { id: 'forall', preview: '$\\forall$', insertTex: '\\forall ', label: 'Với mọi' },
      { id: 'exists', preview: '$\\exists$', insertTex: '\\exists ', label: 'Tồn tại' },
      { id: 'nexists', preview: '$\\nexists$', insertTex: '\\nexists ', label: 'Không tồn tại' },
      { id: 'land', preview: '$\\land$', insertTex: ' \\land ', label: 'Và (hội)' },
      { id: 'lor', preview: '$\\lor$', insertTex: ' \\lor ', label: 'Hoặc (tuyển)' },
      { id: 'neg', preview: '$\\neg$', insertTex: '\\neg ', label: 'Phủ định' },
    ],
  },
  {
    id: 'sets',
    iconLatex: '$\\notin \\cap \\subset$',
    title: 'Tập hợp số',
    items: [
      { id: 'in', preview: '$\\in$', insertTex: ' \\in ', label: 'Thuộc' },
      { id: 'notin', preview: '$\\notin$', insertTex: ' \\notin ', label: 'Không thuộc' },
      { id: 'sub', preview: '$\\subset$', insertTex: ' \\subset ', label: 'Con thực sự' },
      { id: 'subeq', preview: '$\\subseteq$', insertTex: ' \\subseteq ', label: 'Con' },
      { id: 'sup', preview: '$\\supset$', insertTex: ' \\supset ', label: 'Chứa' },
      { id: 'cup', preview: '$\\cup$', insertTex: ' \\cup ', label: 'Hợp' },
      { id: 'cap', preview: '$\\cap$', insertTex: ' \\cap ', label: 'Giao' },
      { id: 'setm', preview: '$\\setminus$', insertTex: ' \\setminus ', label: 'Hiệu tập hợp' },
      { id: 'empty', preview: '$\\emptyset$', insertTex: '\\emptyset', label: 'Tập rỗng' },
      { id: 'bbN', preview: '$\\mathbb{N}$', insertTex: '\\mathbb{N}', label: 'Số tự nhiên' },
      { id: 'bbZ', preview: '$\\mathbb{Z}$', insertTex: '\\mathbb{Z}', label: 'Số nguyên' },
      { id: 'bbQ', preview: '$\\mathbb{Q}$', insertTex: '\\mathbb{Q}', label: 'Số hữu tỉ' },
      { id: 'bbR', preview: '$\\mathbb{R}$', insertTex: '\\mathbb{R}', label: 'Số thực' },
    ],
  },
  {
    id: 'misc',
    iconLatex: '$\\partial \\infty \\ell$',
    title: 'Ký hiệu Hình học & Giải tích',
    items: [
      { id: 'partial', preview: '$\\partial$', insertTex: '\\partial ', label: 'Đạo hàm riêng' },
      { id: 'infty', preview: '$\\infty$', insertTex: '\\infty', label: 'Vô cực' },
      { id: 'ell', preview: '$\\ell$', insertTex: '\\ell', label: 'Chữ l viết tay' },
      { id: 'perp', preview: '$\\perp$', insertTex: ' \\perp ', label: 'Vuông góc' },
      { id: 'para', preview: '$\\parallel$', insertTex: ' \\parallel ', label: 'Song song' },
      { id: 'tri', preview: '$\\triangle$', insertTex: '\\triangle ', label: 'Tam giác' },
      { id: 'angle', preview: '$\\angle$', insertTex: '\\angle ', label: 'Góc' },
      { id: 'nabla', preview: '$\\nabla$', insertTex: '\\nabla ', label: 'Nabla' },
      { id: 'prime2', preview: '$\\mathbb{C}$', insertTex: '\\mathbb{C}', label: 'Số phức' },
    ],
  },
  {
    id: 'greek-lower',
    iconLatex: '$\\lambda \\omega \\theta$',
    title: 'Chữ Hy Lạp thường',
    items: [
      { id: 'alpha', preview: '$\\alpha$', insertTex: '\\alpha ', label: 'Alpha' },
      { id: 'beta', preview: '$\\beta$', insertTex: '\\beta ', label: 'Beta' },
      { id: 'gamma', preview: '$\\gamma$', insertTex: '\\gamma ', label: 'Gamma' },
      { id: 'delta', preview: '$\\delta$', insertTex: '\\delta ', label: 'Delta' },
      { id: 'eps', preview: '$\\varepsilon$', insertTex: '\\varepsilon ', label: 'Epsilon' },
      { id: 'theta', preview: '$\\theta$', insertTex: '\\theta ', label: 'Theta' },
      { id: 'lambda', preview: '$\\lambda$', insertTex: '\\lambda ', label: 'Lambda' },
      { id: 'mu', preview: '$\\mu$', insertTex: '\\mu ', label: 'Mu' },
      { id: 'pi', preview: '$\\pi$', insertTex: '\\pi ', label: 'Pi' },
      { id: 'rho', preview: '$\\rho$', insertTex: '\\rho ', label: 'Rho' },
      { id: 'sigma', preview: '$\\sigma$', insertTex: '\\sigma ', label: 'Sigma' },
      { id: 'phi', preview: '$\\varphi$', insertTex: '\\varphi ', label: 'Phi' },
      { id: 'omega', preview: '$\\omega$', insertTex: '\\omega ', label: 'Omega' },
    ],
  },
  {
    id: 'greek-upper',
    iconLatex: '$\\Lambda \\Omega \\Theta$',
    title: 'Chữ Hy Lạp hoa',
    items: [
      { id: 'Gamma', preview: '$\\Gamma$', insertTex: '\\Gamma ', label: 'Gamma hoa' },
      { id: 'Delta', preview: '$\\Delta$', insertTex: '\\Delta ', label: 'Delta hoa (Biệt thức)' },
      { id: 'Theta', preview: '$\\Theta$', insertTex: '\\Theta ', label: 'Theta hoa' },
      { id: 'Lambda', preview: '$\\Lambda$', insertTex: '\\Lambda ', label: 'Lambda hoa' },
      { id: 'Pi', preview: '$\\Pi$', insertTex: '\\Pi ', label: 'Pi hoa' },
      { id: 'Sigma', preview: '$\\Sigma$', insertTex: '\\Sigma ', label: 'Sigma hoa' },
      { id: 'Phi', preview: '$\\Phi$', insertTex: '\\Phi ', label: 'Phi hoa' },
      { id: 'Psi', preview: '$\\Psi$', insertTex: '\\Psi ', label: 'Psi hoa' },
      { id: 'Omega', preview: '$\\Omega$', insertTex: '\\Omega ', label: 'Omega hoa' },
    ],
  },
];

const ROW2_TEMPLATE_PALETTES: PaletteGroup[] = [
  {
    id: 'fences',
    iconLatex: '$(\\square)\\; [\\square]$',
    title: 'Ngoặc & Hệ phương trình',
    items: [
      { id: 'paren', preview: '$\\left(\\square\\right)$', insertTex: '\\left(  \\right)', cursorBack: 8, label: 'Ngoặc tròn lớn' },
      { id: 'brack', preview: '$\\left[\\square\\right]$', insertTex: '\\left[  \\right]', cursorBack: 8, label: 'Ngoặc vuông lớn' },
      { id: 'brace', preview: '$\\left\\{\\square\\right\\}$', insertTex: '\\left\\{  \\right\\}', cursorBack: 9, label: 'Ngoặc nhọn tập hợp' },
      { id: 'abs', preview: '$|\\square|$', insertTex: '| |', cursorBack: 1, label: 'Giá trị tuyệt đối' },
      { id: 'cases', preview: '$\\begin{cases} \\square \\\\ \\square \\end{cases}$', insertTex: '\\begin{cases}  \\\\  \\end{cases}', cursorBack: 15, label: 'Hệ phương trình (ngoặc nhọn)' },
      { id: 'cases-sq', preview: '$\\left[\\begin{matrix} \\square \\\\ \\square \\end{matrix}\\right.$', insertTex: '\\left[\\begin{matrix}  \\\\  \\end{matrix}\\right.', cursorBack: 16, label: 'Hoặc (ngoặc vuông)' },
      { id: 'angleb', preview: '$\\langle\\square\\rangle$', insertTex: '\\langle  \\rangle', cursorBack: 8, label: 'Ngoặc nhọn tích vô hướng' },
    ],
  },
  {
    id: 'frac-rad',
    iconLatex: '$\\frac{\\square}{\\square}\\; \\sqrt{\\square}$',
    title: 'Phân số & Căn thức',
    items: [
      { id: 'frac', preview: '$\\frac{\\square}{\\square}$', insertTex: '\\frac{}{}', cursorBack: 3, label: 'Phân số chuẩn' },
      { id: 'dfrac', preview: '$\\dfrac{\\square}{\\square}$', insertTex: '\\dfrac{}{}', cursorBack: 3, label: 'Phân số cỡ lớn' },
      { id: 'sqrt', preview: '$\\sqrt{\\square}$', insertTex: '\\sqrt{}', cursorBack: 1, label: 'Căn bậc hai' },
      { id: 'cbrt', preview: '$\\sqrt[3]{\\square}$', insertTex: '\\sqrt[3]{}', cursorBack: 1, label: 'Căn bậc ba' },
      { id: 'nroot', preview: '$\\sqrt[n]{\\square}$', insertTex: '\\sqrt[]{}', cursorBack: 3, label: 'Căn bậc n' },
      { id: 'slash', preview: '$\\square/\\square$', insertTex: ' / ', label: 'Chia gạch chéo' },
    ],
  },
  {
    id: 'sub-sup',
    iconLatex: '$\\square^{\\square}\\; \\square_{\\square}$',
    title: 'Chỉ số trên & Chỉ số dưới',
    items: [
      { id: 'sq', preview: '$x^2$', insertTex: '^2', label: 'Bình phương' },
      { id: 'cube', preview: '$x^3$', insertTex: '^3', label: 'Lập phương' },
      { id: 'sup', preview: '$\\square^{\\square}$', insertTex: '^{}', cursorBack: 1, label: 'Số mũ bất kỳ' },
      { id: 'sub', preview: '$\\square_{\\square}$', insertTex: '_{}', cursorBack: 1, label: 'Chỉ số dưới' },
      { id: 'subsup', preview: '$\\square_{\\square}^{\\square}$', insertTex: '_{}^{}', cursorBack: 4, label: 'Cả chỉ số dưới và trên' },
      { id: 'comb', preview: '$C_n^k$', insertTex: 'C_{n}^{k}', label: 'Tổ hợp C(n,k)' },
    ],
  },
  {
    id: 'sum',
    iconLatex: '$\\sum \\square$',
    title: 'Tổng Sigma',
    items: [
      { id: 'sum0', preview: '$\\sum \\square$', insertTex: '\\sum ', label: 'Tổng Sigma' },
      { id: 'sum1', preview: '$\\sum_{i=1}^{n} \\square$', insertTex: '\\sum_{i=1}^{n} ', label: 'Tổng từ i=1 đến n' },
      { id: 'sum2', preview: '$\\sum_{\\square}^{\\square}$', insertTex: '\\sum_{}^{} ', cursorBack: 4, label: 'Tổng có cận tuỳ chọn' },
    ],
  },
  {
    id: 'int',
    iconLatex: '$\\int \\oint$',
    title: 'Tích phân & Nguyên hàm',
    items: [
      { id: 'int0', preview: '$\\int \\square\\,dx$', insertTex: '\\int  \\,dx', cursorBack: 5, label: 'Nguyên hàm' },
      { id: 'int1', preview: '$\\int_{a}^{b} \\square\\,dx$', insertTex: '\\int_{a}^{b}  \\,dx', cursorBack: 5, label: 'Tích phân xác định' },
      { id: 'iint', preview: '$\\iint \\square$', insertTex: '\\iint ', label: 'Tích phân hai lớp' },
      { id: 'oint', preview: '$\\oint \\square$', insertTex: '\\oint ', label: 'Tích phân đường kín' },
    ],
  },
  {
    id: 'bars',
    iconLatex: '$\\overline{\\square}\\; \\overrightarrow{\\square}$',
    title: 'Gạch ngang, Góc & Vectơ',
    items: [
      { id: 'widehat', preview: '$\\widehat{ABC}$', insertTex: '\\widehat{}', cursorBack: 1, label: 'Ký hiệu góc' },
      { id: 'over', preview: '$\\overline{AB}$', insertTex: '\\overline{}', cursorBack: 1, label: 'Độ dài đại số / Gạch trên' },
      { id: 'vec2', preview: '$\\overrightarrow{AB}$', insertTex: '\\overrightarrow{}', cursorBack: 1, label: 'Vectơ hai điểm' },
      { id: 'under', preview: '$\\underline{\\square}$', insertTex: '\\underline{}', cursorBack: 1, label: 'Gạch dưới' },
      { id: 'overb', preview: '$\\overbrace{\\square}$', insertTex: '\\overbrace{}^{}', cursorBack: 4, label: 'Chú thích trên' },
      { id: 'underb', preview: '$\\underbrace{\\square}$', insertTex: '\\underbrace{}_{}', cursorBack: 4, label: 'Chú thích dưới' },
    ],
  },
  {
    id: 'label-arrow',
    iconLatex: '$\\xrightarrow{\\square}$',
    title: 'Mũi tên có chú thích',
    items: [
      { id: 'xra', preview: '$\\xrightarrow{\\square}$', insertTex: '\\xrightarrow{}', cursorBack: 1, label: 'Mũi tên ghi chú trên' },
      { id: 'xla', preview: '$\\xleftarrow{\\square}$', insertTex: '\\xleftarrow{}', cursorBack: 1, label: 'Mũi tên trái ghi chú trên' },
      { id: 'lim-x', preview: '$\\lim_{x \\to \\infty}$', insertTex: '\\lim_{x \\to \\infty} ', label: 'Giới hạn x -> vô cực' },
      { id: 'lim-0', preview: '$\\lim_{x \\to 0}$', insertTex: '\\lim_{x \\to 0} ', label: 'Giới hạn x -> 0' },
    ],
  },
  {
    id: 'prod-union',
    iconLatex: '$\\prod \\bigcup$',
    title: 'Tích & Hợp nhiều tập',
    items: [
      { id: 'prod', preview: '$\\prod_{i=1}^{n}$', insertTex: '\\prod_{i=1}^{n} ', label: 'Tích từ 1 đến n' },
      { id: 'bigcup', preview: '$\\bigcup_{i=1}^{n}$', insertTex: '\\bigcup_{i=1}^{n} ', label: 'Hợp từ 1 đến n' },
      { id: 'bigcap', preview: '$\\bigcap_{i=1}^{n}$', insertTex: '\\bigcap_{i=1}^{n} ', label: 'Giao từ 1 đến n' },
    ],
  },
  {
    id: 'matrix',
    iconLatex: '$\\begin{pmatrix} \\cdot & \\cdot \\\\ \\cdot & \\cdot \\end{pmatrix}$',
    title: 'Ma trận & Định thức',
    items: [
      { id: 'mat2', preview: '$\\begin{pmatrix} a & b \\\\ c & d \\end{pmatrix}$', insertTex: '\\begin{pmatrix} a & b \\\\ c & d \\end{pmatrix}', label: 'Ma trận tròn 2x2' },
      { id: 'bmat2', preview: '$\\begin{bmatrix} a & b \\\\ c & d \\end{bmatrix}$', insertTex: '\\begin{bmatrix} a & b \\\\ c & d \\end{bmatrix}', label: 'Ma trận vuông 2x2' },
      { id: 'det2', preview: '$\\begin{vmatrix} a & b \\\\ c & d \\end{vmatrix}$', insertTex: '\\begin{vmatrix} a & b \\\\ c & d \\end{vmatrix}', label: 'Định thức 2x2' },
      { id: 'mat3', preview: '$3\\times 3$', insertTex: '\\begin{pmatrix} a & b & c \\\\ d & e & f \\\\ g & h & i \\end{pmatrix}', label: 'Ma trận 3x3' },
      { id: 'vec-col', preview: '$\\begin{pmatrix} x \\\\ y \\end{pmatrix}$', insertTex: '\\begin{pmatrix} x \\\\ y \\end{pmatrix}', label: 'Vectơ cột' },
    ],
  },
  {
    id: 'box-floor',
    iconLatex: '$\\lfloor \\square \\rfloor\\; \\boxed{\\square}$',
    title: 'Phần nguyên & Đóng khung',
    items: [
      { id: 'floor', preview: '$\\lfloor \\square \\rfloor$', insertTex: '\\lfloor  \\rfloor', cursorBack: 8, label: 'Phần nguyên dưới' },
      { id: 'ceil', preview: '$\\lceil \\square \\rceil$', insertTex: '\\lceil  \\rceil', cursorBack: 7, label: 'Phần nguyên trên' },
      { id: 'boxed', preview: '$\\boxed{\\square}$', insertTex: '\\boxed{}', cursorBack: 1, label: 'Đóng khung đáp số' },
    ],
  },
];

const CATEGORY_TABS: Array<{ id: CategoryTabId; label: string }> = [
  { id: 'algebra', label: 'Algebra' },
  { id: 'derivs', label: 'Derivs' },
  { id: 'statistics', label: 'Statistics' },
  { id: 'matrices', label: 'Matrices' },
  { id: 'sets', label: 'Sets' },
  { id: 'trig', label: 'Trig' },
  { id: 'geometry', label: 'Geometry' },
  { id: 'grade9', label: 'Mẫu Lớp 9' },
];

const CATEGORY_PRESETS: Record<CategoryTabId, PaletteItem[]> = {
  algebra: [
    { id: 'alg1', preview: '$\\sqrt{a^2 + b^2}$', insertTex: '\\sqrt{a^2 + b^2}', label: 'Pythagore' },
    { id: 'alg2', preview: '$\\lim_{x \\to \\infty}$', insertTex: '\\lim_{x \\to \\infty} ', label: 'Giới hạn' },
    { id: 'alg3', preview: '$\\sqrt{b^2 - 4ac}$', insertTex: '\\sqrt{b^2 - 4ac}', label: 'Căn Delta' },
    { id: 'alg4', preview: '$\\frac{-b \\pm \\sqrt{b^2 - 4ac}}{2a}$', insertTex: '\\frac{-b \\pm \\sqrt{b^2 - 4ac}}{2a}', label: 'Công thức nghiệm bậc 2' },
    { id: 'alg5', preview: '$\\frac{n!}{r!(n-r)!}$', insertTex: '\\frac{n!}{r!(n-r)!}', label: 'Tổ hợp' },
    { id: 'alg6', preview: '$\\frac{1}{2}$', insertTex: '\\frac{1}{2}', label: 'Một phần hai' },
  ],
  derivs: [
    { id: 'der1', preview: '$\\frac{d}{dx}$', insertTex: '\\frac{d}{dx}', label: 'Toán tử đạo hàm' },
    { id: 'der2', preview: '$\\frac{dy}{dx}$', insertTex: '\\frac{dy}{dx}', label: 'Đạo hàm y theo x' },
    { id: 'der3', preview: "$f'(x) = 0$", insertTex: "f'(x) = 0", label: 'Cực trị' },
    { id: 'der4', preview: '$\\int_a^b f(x)\\,dx$', insertTex: '\\int_{a}^{b} f(x)\\,dx', label: 'Tích phân xác định' },
    { id: 'der5', preview: '$\\frac{\\partial f}{\\partial x}$', insertTex: '\\frac{\\partial f}{\\partial x}', label: 'Đạo hàm riêng' },
  ],
  statistics: [
    { id: 'st1', preview: '$\\bar{x} = \\frac{1}{n}\\sum_{i=1}^n x_i$', insertTex: '\\bar{x} = \\frac{1}{n}\\sum_{i=1}^{n} x_i', label: 'Trung bình cộng' },
    { id: 'st2', preview: '$P(A) = \\frac{n(A)}{n(\\Omega)}$', insertTex: 'P(A) = \\frac{n(A)}{n(\\Omega)}', label: 'Xác suất cổ điển' },
    { id: 'st3', preview: '$\\binom{n}{k}$', insertTex: '\\binom{n}{k}', label: 'Tổ hợp chập k của n' },
    { id: 'st4', preview: '$\\sigma^2$', insertTex: '\\sigma^2', label: 'Phương sai' },
    { id: 'st5', preview: '$\\mu \\pm z\\frac{\\sigma}{\\sqrt{n}}$', insertTex: '\\mu \\pm z\\frac{\\sigma}{\\sqrt{n}}', label: 'Khoảng tin cậy' },
  ],
  matrices: [
    { id: 'mt1', preview: '$\\begin{cases} ax+by=c \\\\ dx+ey=f \\end{cases}$', insertTex: '\\begin{cases}  \\\\  \\end{cases}', cursorBack: 15, label: 'Hệ 2 phương trình' },
    { id: 'mt2', preview: '$\\begin{pmatrix} a & b \\\\ c & d \\end{pmatrix}$', insertTex: '\\begin{pmatrix} a & b \\\\ c & d \\end{pmatrix}', label: 'Ma trận 2x2' },
    { id: 'mt3', preview: '$\\begin{bmatrix} 1 & 0 \\\\ 0 & 1 \\end{bmatrix}$', insertTex: '\\begin{bmatrix} 1 & 0 \\\\ 0 & 1 \\end{bmatrix}', label: 'Ma trận đơn vị' },
    { id: 'mt4', preview: '$\\begin{vmatrix} a & b \\\\ c & d \\end{vmatrix}$', insertTex: '\\begin{vmatrix} a & b \\\\ c & d \\end{vmatrix}', label: 'Định thức 2x2' },
  ],
  sets: [
    { id: 'set1', preview: '$x \\in \\mathbb{Z}$', insertTex: 'x \\in \\mathbb{Z}', label: 'Thuộc tập số nguyên' },
    { id: 'set2', preview: '$x \\in \\mathbb{R}$', insertTex: 'x \\in \\mathbb{R}', label: 'Thuộc tập số thực' },
    { id: 'set3', preview: '$S = \\emptyset$', insertTex: 'S = \\emptyset', label: 'Vô nghiệm' },
    { id: 'set4', preview: '$A \\cup B$', insertTex: 'A \\cup B', label: 'Hợp hai tập' },
    { id: 'set5', preview: '$A \\cap B$', insertTex: 'A \\cap B', label: 'Giao hai tập' },
    { id: 'set6', preview: '$\\forall x \\in \\mathbb{R}$', insertTex: '\\forall x \\in \\mathbb{R}', label: 'Với mọi x thực' },
  ],
  trig: [
    { id: 'tr1', preview: '$\\sin^2\\alpha + \\cos^2\\alpha = 1$', insertTex: '\\sin^2\\alpha + \\cos^2\\alpha = 1', label: 'Hệ thức cơ bản' },
    { id: 'tr2', preview: '$\\tan\\alpha = \\frac{\\sin\\alpha}{\\cos\\alpha}$', insertTex: '\\tan\\alpha = \\frac{\\sin\\alpha}{\\cos\\alpha}', label: 'Tan theo Sin, Cos' },
    { id: 'tr3', preview: '$\\sin\\alpha = \\frac{AC}{BC}$', insertTex: '\\sin\\alpha = \\frac{AC}{BC}', label: 'Tỉ số lượng giác' },
    { id: 'tr4', preview: '$\\widehat{AOB} = 72^\\circ$', insertTex: '\\widehat{AOB} = 72^\\circ', label: 'Số đo góc' },
    { id: 'tr5', preview: '$\\cos 60^\\circ = \\frac{1}{2}$', insertTex: '\\cos 60^\\circ = \\frac{1}{2}', label: 'Giá trị đặc biệt' },
  ],
  geometry: [
    { id: 'geo1', preview: '$S = \\frac{\\pi R^2 n}{360}$', insertTex: 'S = \\frac{\\pi R^2 n}{360}', label: 'Diện tích quạt tròn' },
    { id: 'geo2', preview: '$AO \\perp BC$', insertTex: 'AO \\perp BC', label: 'Vuông góc' },
    { id: 'geo3', preview: '$AB^2 = BH \\cdot BC$', insertTex: 'AB^2 = BH \\cdot BC', label: 'Hệ thức cạnh huyền' },
    { id: 'geo4', preview: '$AH^2 = BH \\cdot CH$', insertTex: 'AH^2 = BH \\cdot CH', label: 'Hệ thức đường cao' },
    { id: 'geo5', preview: '$\\triangle ABC \\sim \\triangle DEF$', insertTex: '\\triangle ABC \\sim \\triangle DEF', label: 'Tam giác đồng dạng' },
  ],
  grade9: [
    { id: 'g9-1', preview: '$x \\neq 2 \\text{ và } x \\neq -2$', insertTex: 'x \\neq 2 \\text{ và } x \\neq -2', label: 'ĐKXĐ mẫu thức' },
    { id: 'g9-2', preview: '$\\frac{\\sqrt{x} - 1}{\\sqrt{x}}$', insertTex: '\\frac{\\sqrt{x} - 1}{\\sqrt{x}}', label: 'Rút gọn căn' },
    { id: 'g9-3', preview: '$x \\in \\{-2; -1; 0; 1; 2; 3\\}$', insertTex: 'x \\in \\{-2; -1; 0; 1; 2; 3\\}', label: 'Tập giá trị nguyên' },
    { id: 'g9-4', preview: '$BH \\cdot AO = AB \\cdot OB$', insertTex: 'BH \\cdot AO = AB \\cdot OB', label: 'Hệ thức lượng' },
    { id: 'g9-5', preview: '$S = \\pi R^2$', insertTex: 'S = \\pi R^2', label: 'Diện tích hình tròn' },
  ],
};

type BuilderKind = 'none' | 'fraction' | 'system' | 'root';
type StyleMode = 'Math' | 'Text' | 'Bold';
type ZoomLevel = '100%' | '150%' | '200%';

export const MathTypeModal: React.FC<MathTypeModalProps> = ({
  isOpen,
  questionLabel,
  initialLatex = '',
  onClose,
  onInsert,
}) => {
  const [activeTab, setActiveTab] = useState<CategoryTabId>('algebra');
  const [openPaletteId, setOpenPaletteId] = useState<string | null>(null);
  const [latex, setLatex] = useState(initialLatex);
  const [undoStack, setUndoStack] = useState<string[]>([]);
  const [redoStack, setRedoStack] = useState<string[]>([]);

  const [builderKind, setBuilderKind] = useState<BuilderKind>('none');
  const [slotA, setSlotA] = useState('');
  const [slotB, setSlotB] = useState('');
  const [recentFormulas, setRecentFormulas] = useState<string[]>([]);

  // MathType format bar states (Style, Size, Zoom, Color)
  const [styleMode, setStyleMode] = useState<StyleMode>('Math');
  const [zoomLevel, setZoomLevel] = useState<ZoomLevel>('150%');
  const [useDisplaySize, setUseDisplaySize] = useState(true);
  const [colorHex, setColorHex] = useState<'#0F172A' | '#0369A1' | '#DC2626' | '#047857'>('#0F172A');

  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);

  // Draggable modal position
  const [dragOffset, setDragOffset] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const dragStateRef = useRef<{
    dragging: boolean;
    startX: number;
    startY: number;
    origX: number;
    origY: number;
  }>({ dragging: false, startX: 0, startY: 0, origX: 0, origY: 0 });

  useEffect(() => {
    if (!isOpen) {
      dragStateRef.current.dragging = false;
      setDragOffset({ x: 0, y: 0 });
    }
  }, [isOpen]);

  useEffect(() => {
    const onPointerMove = (e: PointerEvent) => {
      if (!dragStateRef.current.dragging) return;
      const rawX = dragStateRef.current.origX + (e.clientX - dragStateRef.current.startX);
      const rawY = dragStateRef.current.origY + (e.clientY - dragStateRef.current.startY);

      const panelEl = panelRef.current;
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const panelW = panelEl?.offsetWidth ?? Math.min(896, vw - 24);
      const panelH = panelEl?.offsetHeight ?? Math.min(640, vh - 24);

      const minVisibleX = Math.min(180, panelW * 0.4);
      const maxX = Math.max(0, (vw + panelW) / 2 - minVisibleX);
      const minX = -maxX;
      const maxY = Math.max(0, (vh + panelH) / 2 - 56);
      const minY = -Math.max(0, (vh - panelH) / 2 - 8);

      const clampedX = Math.min(Math.max(rawX, minX), maxX);
      const clampedY = Math.min(Math.max(rawY, minY), maxY);
      setDragOffset({ x: clampedX, y: clampedY });
    };
    const stopDrag = () => {
      dragStateRef.current.dragging = false;
    };
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', stopDrag);
    window.addEventListener('pointercancel', stopDrag);
    return () => {
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', stopDrag);
      window.removeEventListener('pointercancel', stopDrag);
    };
  }, []);

  const startDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    if ((e.target as HTMLElement).closest('button')) return;
    dragStateRef.current = {
      dragging: true,
      startX: e.clientX,
      startY: e.clientY,
      origX: dragOffset.x,
      origY: dragOffset.y,
    };
  };

  const updateLatexWithHistory = (nextVal: string) => {
    setUndoStack((prev) => [...prev.slice(-24), latex]);
    setRedoStack([]);
    setLatex(nextVal);
  };

  const handleUndo = () => {
    if (undoStack.length === 0) return;
    const prevVal = undoStack[undoStack.length - 1];
    setRedoStack((r) => [...r, latex]);
    setUndoStack((u) => u.slice(0, -1));
    setLatex(prevVal);
  };

  const handleRedo = () => {
    if (redoStack.length === 0) return;
    const nextVal = redoStack[redoStack.length - 1];
    setUndoStack((u) => [...u, latex]);
    setRedoStack((r) => r.slice(0, -1));
    setLatex(nextVal);
  };

  const formattedOutputLatex = useMemo(() => {
    const trimmed = latex.trim();
    if (!trimmed) return '';
    let expr = trimmed;
    if (styleMode === 'Text' && !expr.includes('\\')) {
      expr = `\\text{${expr}}`;
    } else if (styleMode === 'Bold' && !expr.startsWith('\\boldsymbol{')) {
      expr = `\\boldsymbol{${expr}}`;
    }
    if (colorHex !== '#0F172A') {
      expr = `\\color{${colorHex}}{${expr}}`;
    }
    return expr;
  }, [latex, styleMode, colorHex]);

  const previewWrapped = useMemo(() => {
    if (!formattedOutputLatex) return '';
    return useDisplaySize
      ? `$\\displaystyle ${formattedOutputLatex}$`
      : `$${formattedOutputLatex}$`;
  }, [formattedOutputLatex, useDisplaySize]);

  if (!isOpen) return null;

  const insertAtCursor = (snippet: string, cursorBack = 0) => {
    setOpenPaletteId(null);
    const el = inputRef.current;
    if (!el) {
      updateLatexWithHistory(latex + snippet);
      return;
    }
    const start = el.selectionStart ?? latex.length;
    const end = el.selectionEnd ?? latex.length;
    const next = latex.slice(0, start) + snippet + latex.slice(end);
    updateLatexWithHistory(next);

    const nextCursor = Math.max(0, start + snippet.length - cursorBack);
    window.requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(nextCursor, nextCursor);
    });
  };

  const applyBuilder = () => {
    const a = slotA.trim() || '\\square';
    const b = slotB.trim() || '\\square';
    if (builderKind === 'fraction') {
      insertAtCursor(`\\frac{${a}}{${b}}`);
    } else if (builderKind === 'system') {
      insertAtCursor(`\\begin{cases} ${a} \\\\ ${b} \\end{cases}`);
    } else if (builderKind === 'root') {
      if (a === '2' || a === '\\square') {
        insertAtCursor(`\\sqrt{${b}}`);
      } else {
        insertAtCursor(`\\sqrt[${a}]{${b}}`);
      }
    }
    setSlotA('');
    setSlotB('');
    setBuilderKind('none');
  };

  const handleConfirmInsert = () => {
    if (!formattedOutputLatex) return;
    setRecentFormulas((prev) => [
      latex.trim(),
      ...prev.filter((item) => item !== latex.trim()).slice(0, 5),
    ]);
    onInsert(`$${formattedOutputLatex}$`);
    setLatex('');
    setUndoStack([]);
    setRedoStack([]);
    onClose();
  };

  const zoomClass =
    zoomLevel === '200%'
      ? 'text-2xl'
      : zoomLevel === '150%'
      ? 'text-xl'
      : 'text-base';

  const activeDropdownPalette =
    ROW1_SYMBOL_PALETTES.find((p) => p.id === openPaletteId) ||
    ROW2_TEMPLATE_PALETTES.find((p) => p.id === openPaletteId) ||
    null;

  return (
    <div
      className="fixed inset-0 z-50 pointer-events-none flex items-center justify-center p-3 sm:p-4"
      role="dialog"
      aria-label="Trình soạn thảo công thức toán học MathType trực tuyến"
    >
      <div
        ref={panelRef}
        style={{
          transform: `translate3d(${dragOffset.x}px, ${dragOffset.y}px, 0)`,
        }}
        className="pointer-events-auto bg-white border border-slate-300 rounded-xl shadow-2xl max-w-4xl w-full max-h-[94vh] flex flex-col overflow-hidden"
      >
        {/* Classic MathType Draggable Title & Menu Bar */}
        <div
          onPointerDown={startDrag}
          onDoubleClick={() => setDragOffset({ x: 0, y: 0 })}
          title="Kéo giữ để di chuyển bảng đến vị trí tùy ý (nhấp đúp để đưa về giữa)"
          className="px-4 py-2.5 border-b border-slate-200 flex items-center justify-between gap-4 bg-slate-50 cursor-move select-none touch-none"
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <GripHorizontal className="w-4 h-4 text-slate-400 shrink-0" />
            <Layers className="w-4 h-4 text-red-700 shrink-0" />
            <div className="min-w-0">
              <div className="flex items-center gap-2 min-w-0">
                <h3 className="font-display text-sm font-bold text-slate-900 truncate">
                  MathType Online — Trình Soạn Thảo Công Thức Toán
                </h3>
                <span className="hidden sm:inline text-[11px] text-slate-400 whitespace-nowrap shrink-0">
                  · Kéo để di chuyển
                </span>
              </div>
              {questionLabel && (
                <div className="text-[11px] text-slate-500 truncate">
                  Đang chèn vào: {questionLabel}
                </div>
              )}
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {(dragOffset.x !== 0 || dragOffset.y !== 0) && (
              <button
                type="button"
                onClick={() => setDragOffset({ x: 0, y: 0 })}
                title="Đưa bảng về chính giữa màn hình"
                className="p-1.5 rounded border border-slate-200 bg-white text-slate-600 hover:bg-slate-100 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
              </button>
            )}
            <button
              type="button"
              onClick={handleUndo}
              disabled={undoStack.length === 0}
              title="Hoàn tác (Undo)"
              className="p-1.5 rounded border border-slate-200 bg-white text-slate-700 hover:bg-slate-100 disabled:opacity-40 cursor-pointer"
            >
              <Undo2 className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={handleRedo}
              disabled={redoStack.length === 0}
              title="Làm lại (Redo)"
              className="p-1.5 rounded border border-slate-200 bg-white text-slate-700 hover:bg-slate-100 disabled:opacity-40 cursor-pointer"
            >
              <Redo2 className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={onClose}
              className="ml-2 p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-200/60 transition-colors cursor-pointer"
              aria-label="Đóng MathType"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Classic MathType Dual Toolbar + Tabbed Bar */}
        <div className="bg-[#E5E7EB] border-b border-slate-300 p-2.5 space-y-1.5 relative">
          {/* Row 1: Small Symbol Palettes */}
          <div className="grid grid-cols-5 sm:grid-cols-10 gap-1">
            {ROW1_SYMBOL_PALETTES.map((group) => {
              const isOpenGroup = openPaletteId === group.id;
              return (
                <button
                  key={group.id}
                  type="button"
                  title={group.title}
                  onClick={() =>
                    setOpenPaletteId((cur) => (cur === group.id ? null : group.id))
                  }
                  className={`h-8 px-1.5 rounded border text-[11px] flex items-center justify-center gap-0.5 transition-colors cursor-pointer ${
                    isOpenGroup
                      ? 'bg-sky-100 border-sky-600 text-sky-900'
                      : 'bg-white border-slate-300 hover:bg-slate-50 text-slate-900'
                  }`}
                >
                  <span className="truncate">
                    <MathText text={group.iconLatex} />
                  </span>
                  <ChevronDown className="w-2.5 h-2.5 text-slate-500 shrink-0" />
                </button>
              );
            })}
          </div>

          {/* Row 2: Structure Template Palettes */}
          <div className="grid grid-cols-5 sm:grid-cols-10 gap-1">
            {ROW2_TEMPLATE_PALETTES.map((group) => {
              const isOpenGroup = openPaletteId === group.id;
              return (
                <button
                  key={group.id}
                  type="button"
                  title={group.title}
                  onClick={() =>
                    setOpenPaletteId((cur) => (cur === group.id ? null : group.id))
                  }
                  className={`h-8 px-1.5 rounded border text-[11px] flex items-center justify-center gap-0.5 transition-colors cursor-pointer ${
                    isOpenGroup
                      ? 'bg-sky-100 border-sky-600 text-sky-900'
                      : 'bg-white border-slate-300 hover:bg-slate-50 text-slate-900'
                  }`}
                >
                  <span className="truncate">
                    <MathText text={group.iconLatex} />
                  </span>
                  <ChevronDown className="w-2.5 h-2.5 text-slate-500 shrink-0" />
                </button>
              );
            })}
          </div>

          {/* Floating Palette Grid Popover when Row 1 or Row 2 group is clicked */}
          {activeDropdownPalette && (
            <div className="mt-1.5 bg-white border border-slate-300 rounded-lg shadow-lg p-3 space-y-2 z-20">
              <div className="flex items-center justify-between text-xs font-semibold text-slate-700 border-b border-slate-100 pb-1.5">
                <span>{activeDropdownPalette.title}</span>
                <button
                  type="button"
                  onClick={() => setOpenPaletteId(null)}
                  className="text-slate-400 hover:text-slate-700 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
              <div className="grid grid-cols-4 sm:grid-cols-6 lg:grid-cols-8 gap-1.5">
                {activeDropdownPalette.items.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    title={item.label}
                    onClick={() => insertAtCursor(item.insertTex, item.cursorBack ?? 0)}
                    className="min-h-[40px] px-2 py-1 bg-slate-50 hover:bg-sky-50 border border-slate-200 hover:border-sky-500 rounded flex items-center justify-center text-sm text-slate-900 transition-colors cursor-pointer"
                  >
                    <MathText text={item.preview} />
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Row 3: Category Tabs (Algebra, Derivs, Statistics, Matrices, Sets, Trig, Geometry, Mẫu Lớp 9) */}
          <div className="pt-1">
            <div className="flex flex-wrap gap-1">
              {CATEGORY_TABS.map((tab) => {
                const isActive = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setActiveTab(tab.id)}
                    className={`px-2.5 py-1 text-xs font-semibold rounded-t-md border-t border-x transition-colors cursor-pointer whitespace-nowrap ${
                      isActive
                        ? 'bg-[#0284C7] border-[#0369A1] text-white'
                        : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>

            {/* Quick-Expression Strip for Active Tab */}
            <div className="bg-[#F3F4F6] border border-slate-300 rounded-b-md rounded-tr-md p-2 flex flex-wrap gap-1.5">
              {CATEGORY_PRESETS[activeTab].map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  title={preset.label}
                  onClick={() => insertAtCursor(preset.insertTex, preset.cursorBack ?? 0)}
                  className="min-h-[42px] px-3 py-1 bg-white hover:bg-sky-50 border border-slate-300 hover:border-sky-500 rounded flex items-center justify-center text-xs sm:text-sm text-slate-900 transition-colors cursor-pointer"
                >
                  <MathText text={preset.preview} />
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Main Workspace Canvas & Guided Builder */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
          {/* Guided Quick-Template Builder */}
          <div className="border border-slate-200 rounded-lg p-3 bg-slate-50/60 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-700">
                <Sparkles className="w-3.5 h-3.5 text-sky-700" />
                Ghép nhanh cấu trúc (không cần nhớ mã):
              </div>
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={() =>
                    setBuilderKind((k) => (k === 'fraction' ? 'none' : 'fraction'))
                  }
                  className={`px-2.5 py-1 text-xs font-medium rounded border cursor-pointer ${
                    builderKind === 'fraction'
                      ? 'border-sky-600 bg-sky-50 text-sky-800'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  + Phân số (Tử / Mẫu)
                </button>
                <button
                  type="button"
                  onClick={() => setBuilderKind((k) => (k === 'root' ? 'none' : 'root'))}
                  className={`px-2.5 py-1 text-xs font-medium rounded border cursor-pointer ${
                    builderKind === 'root'
                      ? 'border-sky-600 bg-sky-50 text-sky-800'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  + Căn thức
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setBuilderKind((k) => (k === 'system' ? 'none' : 'system'))
                  }
                  className={`px-2.5 py-1 text-xs font-medium rounded border cursor-pointer ${
                    builderKind === 'system'
                      ? 'border-sky-600 bg-sky-50 text-sky-800'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  + Hệ phương trình
                </button>
              </div>
            </div>

            {builderKind !== 'none' && (
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end pt-2 border-t border-slate-200">
                <div className="sm:col-span-5">
                  <label className="block text-[11px] font-medium text-slate-600 mb-1">
                    {builderKind === 'fraction'
                      ? 'Tử số (vd: x + 2)'
                      : builderKind === 'root'
                      ? 'Bậc căn (vd: 2 hoặc 3)'
                      : 'Phương trình 1 (vd: x + y = 4)'}
                  </label>
                  <input
                    type="text"
                    value={slotA}
                    onChange={(e) => setSlotA(e.target.value)}
                    placeholder={builderKind === 'root' ? '2' : ''}
                    className="w-full px-3 py-1.5 text-sm border border-slate-300 bg-white rounded-md font-mono"
                  />
                </div>
                <div className="sm:col-span-5">
                  <label className="block text-[11px] font-medium text-slate-600 mb-1">
                    {builderKind === 'fraction'
                      ? 'Mẫu số (vd: x - 2)'
                      : builderKind === 'root'
                      ? 'Biểu thức trong căn (vd: x - 3)'
                      : 'Phương trình 2 (vd: 2x - y = 5)'}
                  </label>
                  <input
                    type="text"
                    value={slotB}
                    onChange={(e) => setSlotB(e.target.value)}
                    className="w-full px-3 py-1.5 text-sm border border-slate-300 bg-white rounded-md font-mono"
                  />
                </div>
                <div className="sm:col-span-2">
                  <button
                    type="button"
                    onClick={applyBuilder}
                    className="w-full inline-flex items-center justify-center gap-1 px-3 py-1.5 text-xs font-semibold text-white bg-sky-700 hover:bg-sky-800 rounded-md cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Ghép
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Document Canvas Preview Box */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-xs font-semibold text-slate-700">
              <span>Vùng hiển thị công thức (Document Canvas)</span>
              <button
                type="button"
                onClick={() => updateLatexWithHistory('')}
                className="inline-flex items-center gap-1 text-xs font-medium text-slate-500 hover:text-red-700 cursor-pointer"
              >
                <Eraser className="w-3.5 h-3.5" />
                Xoá trắng
              </button>
            </div>
            <div
              className={`min-h-[92px] rounded-lg border-2 border-slate-200 bg-white px-5 py-4 flex items-center justify-center text-slate-900 overflow-x-auto ${zoomClass}`}
            >
              {previewWrapped ? (
                <MathText text={previewWrapped} />
              ) : (
                <span className="text-xs text-slate-400 border border-dashed border-emerald-500 px-2 py-1">
                  Chọn ký hiệu hoặc mẫu công thức phía trên để bắt đầu soạn thảo...
                </span>
              )}
            </div>
          </div>

          {/* Expression Editor Box */}
          <div className="space-y-1.5">
            <label
              htmlFor="mathtype-raw-input"
              className="block text-xs font-semibold text-slate-700"
            >
              Khung chỉnh sửa biểu thức (gõ số, biến x, y, +, - hoặc sửa nội dung trong ngoặc)
            </label>
            <textarea
              ref={inputRef}
              id="mathtype-raw-input"
              rows={2}
              value={latex}
              onChange={(e) => updateLatexWithHistory(e.target.value)}
              placeholder="Ví dụ: \frac{x+2}{x-2} - \frac{x-2}{x+2} = \frac{16}{x^2-4}"
              className="w-full px-3.5 py-2 text-sm font-mono bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-600 focus:border-sky-600"
            />
          </div>

          {recentFormulas.length > 0 && (
            <div className="space-y-1.5">
              <div className="text-xs font-medium text-slate-500">
                Công thức vừa dùng:
              </div>
              <div className="flex flex-wrap gap-2">
                {recentFormulas.map((rf, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => updateLatexWithHistory(rf)}
                    className="px-2.5 py-1 bg-slate-50 border border-slate-200 hover:border-sky-400 rounded text-xs text-slate-800 cursor-pointer"
                  >
                    <MathText text={`$${rf}$`} />
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Classic MathType Status Bar (Style, Size, Zoom, Color) + Action Buttons */}
        <div className="px-4 py-2.5 border-t border-slate-300 bg-[#F1F5F9] flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3 text-xs text-slate-700">
            <label className="inline-flex items-center gap-1.5">
              <span className="text-slate-500">Style:</span>
              <select
                value={styleMode}
                onChange={(e) => setStyleMode(e.target.value as StyleMode)}
                className="bg-white border border-slate-300 rounded px-1.5 py-0.5 text-xs font-medium"
              >
                <option value="Math">Math</option>
                <option value="Text">Text</option>
                <option value="Bold">Bold</option>
              </select>
            </label>

            <button
              type="button"
              onClick={() => setUseDisplaySize((v) => !v)}
              className="bg-white border border-slate-300 rounded px-2 py-0.5 text-xs font-medium cursor-pointer"
            >
              Size: {useDisplaySize ? 'Full' : 'Inline'}
            </button>

            <label className="inline-flex items-center gap-1.5">
              <span className="text-slate-500">Zoom:</span>
              <select
                value={zoomLevel}
                onChange={(e) => setZoomLevel(e.target.value as ZoomLevel)}
                className="bg-white border border-slate-300 rounded px-1.5 py-0.5 text-xs font-medium font-mono-tabular"
              >
                <option value="100%">100%</option>
                <option value="150%">150%</option>
                <option value="200%">200%</option>
              </select>
            </label>

            <div className="inline-flex items-center gap-1.5">
              <span className="text-slate-500">Color:</span>
              {(
                [
                  { hex: '#0F172A', bgClass: 'bg-slate-900', label: 'Đen mặc định' },
                  { hex: '#0369A1', bgClass: 'bg-sky-700', label: 'Xanh dương' },
                  { hex: '#DC2626', bgClass: 'bg-red-600', label: 'Đỏ' },
                  { hex: '#047857', bgClass: 'bg-emerald-700', label: 'Xanh lá' },
                ] as const
              ).map((swatch) => (
                <button
                  key={swatch.hex}
                  type="button"
                  onClick={() => setColorHex(swatch.hex)}
                  aria-label={`Chọn màu ${swatch.label}`}
                  title={swatch.label}
                  className={`w-4 h-4 rounded-sm border cursor-pointer ${swatch.bgClass} ${
                    colorHex === swatch.hex
                      ? 'ring-2 ring-sky-600 border-white'
                      : 'border-slate-400'
                  }`}
                />
              ))}
            </div>
          </div>

          <div className="flex items-center gap-2.5 ml-auto">
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-1.5 text-xs sm:text-sm font-medium text-slate-700 border border-slate-300 bg-white hover:bg-slate-50 rounded-lg transition-colors cursor-pointer"
            >
              Huỷ
            </button>
            <button
              type="button"
              onClick={handleConfirmInsert}
              disabled={!formattedOutputLatex}
              className="inline-flex items-center gap-1.5 px-4 py-1.5 text-xs sm:text-sm font-semibold text-white bg-sky-700 hover:bg-sky-800 disabled:opacity-50 rounded-lg transition-colors cursor-pointer"
            >
              <Check className="w-4 h-4" />
              Chèn công thức
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
