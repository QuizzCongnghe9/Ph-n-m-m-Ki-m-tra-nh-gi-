import type {
  CognitiveLevel,
  ExamMatrix,
  MatrixUnit,
  SectionType,
} from '../types/exam.ts';

export const TOAN9_HKI_MATRIX_ID = 'matrix-toan9-hki-gdpt2018';

export const TOAN9_HKI_MATRIX: ExamMatrix = {
  id: TOAN9_HKI_MATRIX_ID,
  name: 'Ma trận & Bảng đặc tả Toán 9 — Học kì I (GDPT 2018)',
  subject: 'TOÁN HỌC',
  grade: 'LỚP 9',
  semester: 'Học kì I',
  sourceFileName: 'Ma-tran-Dac-ta-Toan-9-HKI-GDPT2018.pdf',
  isDefault: true,
  units: [
    {
      id: 'u1-pt-he-pt',
      order: 1,
      topicName: 'Phương trình và hệ phương trình',
      unitName: 'Phương trình quy về phương trình bậc nhất một ẩn. Phương trình và hệ hai phương trình bậc nhất hai ẩn',
      scorePercent: 25,
      requirements: {
        NB: 'Nhận biết khái niệm phương trình tích, phương trình chứa ẩn ở mẫu; nhận biết phương trình bậc nhất hai ẩn và nghiệm của hệ hai phương trình bậc nhất hai ẩn.',
        TH: 'Giải được phương trình tích, phương trình chứa ẩn ở mẫu; giải được hệ hai phương trình bậc nhất hai ẩn bằng phương pháp thế hoặc cộng đại số.',
        VD: 'Giải quyết được một số vấn đề thực tiễn gắn với hệ phương trình bậc nhất hai ẩn (bài toán chuyển động, năng suất, tỉ lệ).',
      },
      slots: {
        mcq: { NB: 2, TH: 1, VD: 0 },
        true_false: { NB: 2, TH: 2, VD: 0 },
        short_answer: { NB: 0, TH: 1, VD: 0 },
        essay: { NB: 0, TH: 0, VD: 1 },
      },
    },
    {
      id: 'u2-bat-dang-thuc-bpt',
      order: 2,
      topicName: 'Bất đẳng thức và bất phương trình bậc nhất một ẩn',
      unitName: 'Bất đẳng thức. Bất phương trình bậc nhất một ẩn',
      scorePercent: 15,
      requirements: {
        NB: 'Nhận biết thứ tự trên tập số thực, tính chất liên hệ giữa thứ tự và phép cộng/phép nhân; nhận biết bất phương trình bậc nhất một ẩn.',
        TH: 'Giải được bất phương trình bậc nhất một ẩn và biểu diễn tập nghiệm hợp lý.',
        VD: 'Vận dụng tính chất bất đẳng thức và bất phương trình bậc nhất một ẩn giải quyết bài toán thực tiễn hoặc tìm giá trị lớn nhất, nhỏ nhất đơn giản.',
      },
      slots: {
        mcq: { NB: 2, TH: 0, VD: 0 },
        true_false: { NB: 0, TH: 0, VD: 0 },
        short_answer: { NB: 0, TH: 1, VD: 0 },
        essay: { NB: 0, TH: 0, VD: 0 },
      },
    },
    {
      id: 'u3-can-bac-hai-ba',
      order: 3,
      topicName: 'Căn bậc hai và căn bậc ba',
      unitName: 'Căn bậc hai, căn thức bậc hai, biến đổi đơn giản biểu thức chứa căn thức bậc hai và căn bậc ba',
      scorePercent: 20,
      requirements: {
        NB: 'Nhận biết căn bậc hai số học, căn bậc ba của một số thực; tìm điều kiện xác định của căn thức bậc hai $\\sqrt{A}$.',
        TH: 'Thực hiện được các phép biến đổi đơn giản biểu thức chứa căn thức bậc hai (đưa thừa số ra ngoài/vào trong dấu căn, trục căn thức ở mẫu) và rút gọn biểu thức.',
        VD: 'Vận dụng rút gọn biểu thức chứa căn bậc hai để tính giá trị, giải phương trình hoặc chứng minh đẳng thức, bất đẳng thức.',
      },
      slots: {
        mcq: { NB: 2, TH: 1, VD: 0 },
        true_false: { NB: 0, TH: 0, VD: 0 },
        short_answer: { NB: 0, TH: 0, VD: 1 },
        essay: { NB: 0, TH: 1, VD: 0 },
      },
    },
    {
      id: 'u4-he-thuc-luong-tam-giac-vuong',
      order: 4,
      topicName: 'Hệ thức lượng trong tam giác vuông',
      unitName: 'Tỉ số lượng giác của góc nhọn. Một số hệ thức về cạnh và góc trong tam giác vuông',
      scorePercent: 15,
      requirements: {
        NB: 'Nhận biết các tỉ số lượng giác $\\sin, \\cos, \\tan, \\cot$ của góc nhọn trong tam giác vuông và hệ thức giữa hai góc phụ nhau.',
        TH: 'Tính được giá trị tỉ số lượng giác, độ dài cạnh hoặc số đo góc trong tam giác vuông.',
        VD: 'Vận dụng tỉ số lượng giác để giải quyết bài toán thực tế (tính chiều cao tháp, khoảng cách, góc nâng/hạ).',
      },
      slots: {
        mcq: { NB: 1, TH: 1, VD: 0 },
        true_false: { NB: 0, TH: 0, VD: 0 },
        short_answer: { NB: 0, TH: 0, VD: 1 },
        essay: { NB: 0, TH: 0, VD: 0 },
      },
    },
    {
      id: 'u5-duong-tron',
      order: 5,
      topicName: 'Đường tròn',
      unitName: 'Đường tròn, dây cung, góc ở tâm, góc nội tiếp, vị trí tương đối của đường thẳng và đường tròn, tính chất hai tiếp tuyến cắt nhau',
      scorePercent: 25,
      requirements: {
        NB: 'Nhận biết tâm đối xứng, trục đối xứng của đường tròn; nhận biết tiếp tuyến của đường tròn, góc ở tâm, góc nội tiếp và độ dài cung tròn, diện tích hình quạt tròn.',
        TH: 'Vận dụng tính chất đường kính và dây, tính chất tiếp tuyến và liên hệ giữa góc ở tâm với góc nội tiếp để tính góc, độ dài đoạn thẳng.',
        VD: 'Vận dụng tính chất hai tiếp tuyến cắt nhau, tam giác đồng dạng hoặc tứ giác đặc biệt để chứng minh vuông góc, song song, đồng quy hoặc điểm thuộc đường tròn.',
      },
      slots: {
        mcq: { NB: 1, TH: 1, VD: 0 },
        true_false: { NB: 2, TH: 2, VD: 0 },
        short_answer: { NB: 0, TH: 0, VD: 0 },
        essay: { NB: 0, TH: 0, VD: 1 },
      },
    },
  ],
};

export function getMatrixTypeLabel(qType: SectionType): string {
  switch (qType) {
    case 'mcq':
      return 'Nhiều lựa chọn';
    case 'true_false':
      return 'Đúng – Sai';
    case 'short_answer':
      return 'Trả lời ngắn';
    case 'essay':
      return 'Tự luận';
  }
}

export function getCognitiveLevelLabel(level: CognitiveLevel): string {
  switch (level) {
    case 'NB':
      return 'Nhận biết';
    case 'TH':
      return 'Thông hiểu';
    case 'VD':
      return 'Vận dụng';
  }
}

export function getRequirementForUnitLevel(
  unit: MatrixUnit | undefined,
  level: CognitiveLevel
): string {
  if (!unit) return '';
  return (
    unit.requirements?.[level] ||
    unit.requirements?.NB ||
    unit.requirements?.TH ||
    unit.requirements?.VD ||
    unit.unitName
  );
}
