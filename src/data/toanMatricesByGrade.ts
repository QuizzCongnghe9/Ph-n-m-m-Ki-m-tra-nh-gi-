import type { ExamMatrix } from '../types/exam.ts';
import { TOAN9_HKI_MATRIX } from './toan9HkiMatrix.ts';

export const TOAN6_HKI_MATRIX_ID = 'matrix-toan6-hki-gdpt2018';
export const TOAN7_HKI_MATRIX_ID = 'matrix-toan7-hki-gdpt2018';
export const TOAN8_HKI_MATRIX_ID = 'matrix-toan8-hki-gdpt2018';

export const TOAN6_HKI_MATRIX: ExamMatrix = {
  id: TOAN6_HKI_MATRIX_ID,
  name: 'Ma trận & Bảng đặc tả Toán 6 — Học kì I (GDPT 2018)',
  subject: 'TOÁN HỌC',
  grade: 'LỚP 6',
  semester: 'Học kì I',
  sourceFileName: 'Ma-tran-Dac-ta-Toan-6-HKI-GDPT2018.pdf',
  isDefault: true,
  units: [
    {
      id: 'u6-1-so-tu-nhien',
      order: 1,
      topicName: 'Tập hợp các số tự nhiên',
      unitName: 'Số tự nhiên, phép tính, lũy thừa với số mũ tự nhiên, dấu hiệu chia hết, ước và bội',
      scorePercent: 35,
      requirements: {
        NB: 'Nhận biết tập hợp số tự nhiên, thứ tự thực hiện phép tính, số nguyên tố, hợp số, dấu hiệu chia hết cho 2, 3, 5, 9.',
        TH: 'Thực hiện được các phép tính cộng, trừ, nhân, chia, nâng lên lũy thừa; tìm được ƯCLN, BCNN của hai hoặc ba số tự nhiên.',
        VD: 'Vận dụng tính chất chia hết, ƯCLN, BCNN để giải quyết các bài toán chia nhóm, chia phần quà thực tiễn.',
      },
      slots: {
        mcq: { NB: 3, TH: 1, VD: 0 },
        true_false: { NB: 2, TH: 2, VD: 0 },
        short_answer: { NB: 0, TH: 1, VD: 0 },
        essay: { NB: 0, TH: 1, VD: 1 },
      },
    },
    {
      id: 'u6-2-so-nguyen',
      order: 2,
      topicName: 'Số nguyên',
      unitName: 'Tập hợp số nguyên, thứ tự trong Z, các phép toán và quy tắc dấu ngoặc',
      scorePercent: 30,
      requirements: {
        NB: 'Nhận biết số nguyên âm, số đối, trục số và thứ tự trong tập hợp số nguyên $\\mathbb{Z}$.',
        TH: 'Thực hiện được cộng, trừ, nhân, chia hai số nguyên và áp dụng quy tắc dấu ngoặc tính hợp lý.',
        VD: 'Vận dụng phép tính số nguyên để tính chênh lệch nhiệt độ, độ cao, lãi lỗ trong thực tế.',
      },
      slots: {
        mcq: { NB: 2, TH: 2, VD: 0 },
        true_false: { NB: 0, TH: 0, VD: 0 },
        short_answer: { NB: 0, TH: 1, VD: 1 },
        essay: { NB: 0, TH: 1, VD: 0 },
      },
    },
    {
      id: 'u6-3-hinh-phang',
      order: 3,
      topicName: 'Hình học trực quan',
      unitName: 'Các hình phẳng trong thực tiễn (tam giác đều, hình vuông, lục giác đều, hình thoi, hình bình hành, hình thang cân)',
      scorePercent: 25,
      requirements: {
        NB: 'Nhận dạng được tam giác đều, hình vuông, lục giác đều, hình chữ nhật, hình thoi, hình bình hành, hình thang cân.',
        TH: 'Tính được chu vi và diện tích của các hình phẳng cơ bản theo công thức.',
        VD: 'Giải quyết bài toán thực tiễn liên quan đến lát gạch, rào vườn, tính diện tích mảnh đất ghép hình.',
      },
      slots: {
        mcq: { NB: 2, TH: 1, VD: 0 },
        true_false: { NB: 2, TH: 2, VD: 0 },
        short_answer: { NB: 0, TH: 0, VD: 1 },
        essay: { NB: 0, TH: 0, VD: 1 },
      },
    },
    {
      id: 'u6-4-doi-xung',
      order: 4,
      topicName: 'Tính đối xứng của hình phẳng',
      unitName: 'Hình có trục đối xứng và hình có tâm đối xứng',
      scorePercent: 10,
      requirements: {
        NB: 'Nhận biết được trục đối xứng và tâm đối xứng của một số hình phẳng đơn giản.',
        TH: 'Chỉ ra được số trục đối xứng hoặc tâm đối xứng của hình trong tự nhiên, biển báo, hoa văn.',
        VD: 'Vẽ được hình đối xứng qua trục hoặc qua tâm trên giấy ô vuông.',
      },
      slots: {
        mcq: { NB: 1, TH: 0, VD: 0 },
        true_false: { NB: 0, TH: 0, VD: 0 },
        short_answer: { NB: 0, TH: 0, VD: 0 },
        essay: { NB: 0, TH: 0, VD: 0 },
      },
    },
  ],
};

export const TOAN7_HKI_MATRIX: ExamMatrix = {
  id: TOAN7_HKI_MATRIX_ID,
  name: 'Ma trận & Bảng đặc tả Toán 7 — Học kì I (GDPT 2018)',
  subject: 'TOÁN HỌC',
  grade: 'LỚP 7',
  semester: 'Học kì I',
  sourceFileName: 'Ma-tran-Dac-ta-Toan-7-HKI-GDPT2018.pdf',
  isDefault: true,
  units: [
    {
      id: 'u7-1-so-huu-ti',
      order: 1,
      topicName: 'Số hữu tỉ',
      unitName: 'Tập hợp số hữu tỉ, các phép tính và lũy thừa của một số hữu tỉ',
      scorePercent: 25,
      requirements: {
        NB: 'Nhận biết số hữu tỉ, số đối, biểu diễn số hữu tỉ trên trục số.',
        TH: 'Thực hiện được phép cộng, trừ, nhân, chia, lũy thừa số hữu tỉ và quy tắc chuyển vế tìm $x$.',
        VD: 'Giải quyết bài toán thực tiễn về giảm giá, lãi suất, tỉ lệ phần trăm gắn với số hữu tỉ.',
      },
      slots: {
        mcq: { NB: 2, TH: 1, VD: 0 },
        true_false: { NB: 2, TH: 2, VD: 0 },
        short_answer: { NB: 0, TH: 1, VD: 0 },
        essay: { NB: 0, TH: 1, VD: 0 },
      },
    },
    {
      id: 'u7-2-so-thuc',
      order: 2,
      topicName: 'Số thực',
      unitName: 'Số vô tỉ, căn bậc hai số học, tập hợp số thực, giá trị tuyệt đối và làm tròn số',
      scorePercent: 25,
      requirements: {
        NB: 'Nhận biết số vô tỉ, số thực, căn bậc hai số học và giá trị tuyệt đối của một số thực.',
        TH: 'Tính được căn bậc hai số học của số chính phương, giá trị tuyệt đối và làm tròn, ước lượng số thực.',
        VD: 'Vận dụng tính chất giá trị tuyệt đối và căn bậc hai để tìm $x$ hoặc so sánh biểu thức.',
      },
      slots: {
        mcq: { NB: 2, TH: 1, VD: 0 },
        true_false: { NB: 0, TH: 0, VD: 0 },
        short_answer: { NB: 0, TH: 1, VD: 1 },
        essay: { NB: 0, TH: 0, VD: 1 },
      },
    },
    {
      id: 'u7-3-hinh-khoi',
      order: 3,
      topicName: 'Các hình khối trong thực tiễn',
      unitName: 'Hình hộp chữ nhật, hình lập phương, hình lăng trụ đứng tam giác và tứ giác',
      scorePercent: 20,
      requirements: {
        NB: 'Nhận biết đỉnh, cạnh, mặt của hình hộp chữ nhật, hình lập phương, hình lăng trụ đứng.',
        TH: 'Tính được diện tích xung quanh và thể tích của hình hộp chữ nhật, hình lập phương, hình lăng trụ đứng.',
        VD: 'Giải quyết bài toán thực tế về thể tích bể nước, diện tích sơn tường, hộp đựng.',
      },
      slots: {
        mcq: { NB: 2, TH: 1, VD: 0 },
        true_false: { NB: 0, TH: 0, VD: 0 },
        short_answer: { NB: 0, TH: 0, VD: 1 },
        essay: { NB: 0, TH: 0, VD: 0 },
      },
    },
    {
      id: 'u7-4-goc-song-song-tam-giac',
      order: 4,
      topicName: 'Góc, đường thẳng song song và Tam giác',
      unitName: 'Góc ở vị trí đặc biệt, tia phân giác, tiên đề Euclid, tổng ba góc và hai tam giác bằng nhau',
      scorePercent: 30,
      requirements: {
        NB: 'Nhận biết hai góc kề bù, đối đỉnh, so le trong, đồng vị; nhận biết định lí và tổng ba góc của tam giác.',
        TH: 'Tính được số đo góc nhờ tính chất hai đường thẳng song song, tia phân giác và tổng ba góc tam giác.',
        VD: 'Chứng minh hai tam giác bằng nhau (c.c.c, c.g.c, g.c.g) để suy ra đoạn thẳng hoặc góc bằng nhau, đường thẳng song song.',
      },
      slots: {
        mcq: { NB: 2, TH: 1, VD: 0 },
        true_false: { NB: 2, TH: 2, VD: 0 },
        short_answer: { NB: 0, TH: 0, VD: 0 },
        essay: { NB: 0, TH: 0, VD: 1 },
      },
    },
  ],
};

export const TOAN8_HKI_MATRIX: ExamMatrix = {
  id: TOAN8_HKI_MATRIX_ID,
  name: 'Ma trận & Bảng đặc tả Toán 8 — Học kì I (GDPT 2018)',
  subject: 'TOÁN HỌC',
  grade: 'LỚP 8',
  semester: 'Học kì I',
  sourceFileName: 'Ma-tran-Dac-ta-Toan-8-HKI-GDPT2018.pdf',
  isDefault: true,
  units: [
    {
      id: 'u8-1-da-thuc-hdt',
      order: 1,
      topicName: 'Đa thức và Hằng đẳng thức',
      unitName: 'Đơn thức, đa thức nhiều biến, bảy hằng đẳng thức đáng nhớ và phân tích đa thức thành nhân tử',
      scorePercent: 35,
      requirements: {
        NB: 'Nhận biết đơn thức, đa thức nhiều biến, bậc của đa thức và 7 hằng đẳng thức đáng nhớ.',
        TH: 'Thực hiện được cộng, trừ, nhân, chia đa thức; áp dụng hằng đẳng thức và phân tích đa thức thành nhân tử.',
        VD: 'Vận dụng phân tích đa thức thành nhân tử để giải phương trình tích, rút gọn hoặc tìm GTLN/GTNN.',
      },
      slots: {
        mcq: { NB: 3, TH: 1, VD: 0 },
        true_false: { NB: 2, TH: 2, VD: 0 },
        short_answer: { NB: 0, TH: 1, VD: 1 },
        essay: { NB: 0, TH: 1, VD: 0 },
      },
    },
    {
      id: 'u8-2-phan-thuc',
      order: 2,
      topicName: 'Phân thức đại số',
      unitName: 'Khái niệm, tính chất cơ bản, rút gọn và các phép toán trên phân thức đại số',
      scorePercent: 20,
      requirements: {
        NB: 'Nhận biết phân thức đại số, điều kiện xác định của phân thức và hai phân thức bằng nhau.',
        TH: 'Rút gọn phân thức và thực hiện cộng, trừ, nhân, chia phân thức đại số.',
        VD: 'Vận dụng rút gọn biểu thức hữu tỉ để tính giá trị hoặc tìm điều kiện nguyên.',
      },
      slots: {
        mcq: { NB: 2, TH: 1, VD: 0 },
        true_false: { NB: 0, TH: 0, VD: 0 },
        short_answer: { NB: 0, TH: 1, VD: 0 },
        essay: { NB: 0, TH: 0, VD: 1 },
      },
    },
    {
      id: 'u8-3-tu-giac-pythagore',
      order: 3,
      topicName: 'Định lí Pythagore và Tứ giác',
      unitName: 'Định lí Pythagore, hình thang cân, hình bình hành, hình chữ nhật, hình thoi, hình vuông',
      scorePercent: 35,
      requirements: {
        NB: 'Nhận biết dấu hiệu nhận biết và tính chất về cạnh, góc, đường chéo của các tứ giác đặc biệt.',
        TH: 'Tính được độ dài cạnh, góc hoặc chu vi, diện tích dựa vào định lí Pythagore và tính chất tứ giác.',
        VD: 'Chứng minh tứ giác là hình bình hành, hình chữ nhật, hình thoi, hình vuông và chứng minh ba điểm thẳng hàng.',
      },
      slots: {
        mcq: { NB: 2, TH: 1, VD: 0 },
        true_false: { NB: 2, TH: 2, VD: 0 },
        short_answer: { NB: 0, TH: 0, VD: 1 },
        essay: { NB: 0, TH: 0, VD: 1 },
      },
    },
    {
      id: 'u8-4-du-lieu-bieu-do',
      order: 4,
      topicName: 'Thu thập và biểu diễn dữ liệu',
      unitName: 'Phân loại dữ liệu, lựa chọn và đọc biểu đồ cột, cột kép, hình quạt tròn, đoạn thẳng',
      scorePercent: 10,
      requirements: {
        NB: 'Phân loại được dữ liệu định tính và dữ liệu định lượng; đọc được số liệu từ bảng và biểu đồ.',
        TH: 'Tính toán tỉ lệ phần trăm, so sánh số liệu từ biểu đồ để rút ra nhận xét hợp lý.',
        VD: 'Phát hiện số liệu bất hợp lý và giải quyết vấn đề thống kê đơn giản từ bảng biểu.',
      },
      slots: {
        mcq: { NB: 1, TH: 1, VD: 0 },
        true_false: { NB: 0, TH: 0, VD: 0 },
        short_answer: { NB: 0, TH: 0, VD: 0 },
        essay: { NB: 0, TH: 0, VD: 0 },
      },
    },
  ],
};

export const DEFAULT_MATRICES_BY_GRADE: ExamMatrix[] = [
  TOAN6_HKI_MATRIX,
  TOAN7_HKI_MATRIX,
  TOAN8_HKI_MATRIX,
  TOAN9_HKI_MATRIX,
];
