export const SOLID3D_CANVAS_WIDTH = 860;
export const SOLID3D_CANVAS_HEIGHT = 520;

export type Solid3dKind =
  | 'cube'
  | 'cuboid'
  | 'pyramid4'
  | 'pyramid3'
  | 'prism3'
  | 'cylinder'
  | 'cone';

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface Vec2 {
  x: number;
  y: number;
}

// 3x3 column-major or row-major rotation matrix (9 numbers, row-major)
export type Mat3 = [
  number, number, number,
  number, number, number,
  number, number, number
];

export interface SolidSliceAnchor {
  id: string;
  edgeIndex: number; // for polyhedra: index in mesh.edges; for cylinder/cone: 0=left-contour,1=right-contour,2=top-rim,3=bottom-rim
  t: number; // [0.02, 0.98]
  angleRad?: number; // used for cylinder/cone rim anchors
}

export interface Solid3dDimensions {
  width: number;  // default 2.2
  height: number; // default 2.2
  depth: number;  // default 2.2
}

export interface Solid3dDoc {
  solidKind: Solid3dKind;
  dimensions: Solid3dDimensions;
  rotMatrix: Mat3;
  zoom?: number;
  showSlicePlane: boolean;
  extractCrossSection: boolean;
  showAngles: boolean;
  showGizmo: boolean;
  showVertexLabels: boolean;
  sliceAnchors: SolidSliceAnchor[];
  sliceColor: string;
}

export interface PolyEdge {
  a: number;
  b: number;
  faceIndices: number[];
}

export interface SolidMesh {
  vertices: Vec3[];
  vertexLabels: string[];
  edges: PolyEdge[];
  faces: number[][];
  isCurved: boolean;
}

export interface ComputedCrossSection {
  points3D: Vec3[];
  points2D: Vec2[]; // true shape orthonormal basis coordinates
  interiorAnglesDeg: number[];
  edgeLengths: number[];
  anchorPositions3D: Vec3[];
  polygonNameVi: string;
}

// --- Vector & Matrix Helpers ---

export function v3Add(a: Vec3, b: Vec3): Vec3 {
  return { x: a.x + b.x, y: a.y + b.y, z: a.z + b.z };
}

export function v3Sub(a: Vec3, b: Vec3): Vec3 {
  return { x: a.x - b.x, y: a.y - b.y, z: a.z - b.z };
}

export function v3Scale(a: Vec3, s: number): Vec3 {
  return { x: a.x * s, y: a.y * s, z: a.z * s };
}

export function v3Dot(a: Vec3, b: Vec3): number {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}

export function v3Cross(a: Vec3, b: Vec3): Vec3 {
  return {
    x: a.y * b.z - a.z * b.y,
    y: a.z * b.x - a.x * b.z,
    z: a.x * b.y - a.y * b.x,
  };
}

export function v3Len(a: Vec3): number {
  return Math.hypot(a.x, a.y, a.z);
}

export function v3Norm(a: Vec3): Vec3 {
  const len = v3Len(a);
  if (len < 1e-9) return { x: 0, y: 0, z: 1 };
  return { x: a.x / len, y: a.y / len, z: a.z / len };
}

export function mat3Identity(): Mat3 {
  return [1, 0, 0, 0, 1, 0, 0, 0, 1];
}

export function mat3Mul(A: Mat3, B: Mat3): Mat3 {
  return [
    A[0] * B[0] + A[1] * B[3] + A[2] * B[6],
    A[0] * B[1] + A[1] * B[4] + A[2] * B[7],
    A[0] * B[2] + A[1] * B[5] + A[2] * B[8],

    A[3] * B[0] + A[4] * B[3] + A[5] * B[6],
    A[3] * B[1] + A[4] * B[4] + A[5] * B[7],
    A[3] * B[2] + A[4] * B[5] + A[5] * B[8],

    A[6] * B[0] + A[7] * B[3] + A[8] * B[6],
    A[6] * B[1] + A[7] * B[4] + A[8] * B[7],
    A[6] * B[2] + A[7] * B[5] + A[8] * B[8],
  ];
}

export function mat3RotX(rad: number): Mat3 {
  const c = Math.cos(rad);
  const s = Math.sin(rad);
  return [1, 0, 0, 0, c, -s, 0, s, c];
}

export function mat3RotY(rad: number): Mat3 {
  const c = Math.cos(rad);
  const s = Math.sin(rad);
  return [c, 0, s, 0, 1, 0, -s, 0, c];
}

export function mat3RotZ(rad: number): Mat3 {
  const c = Math.cos(rad);
  const s = Math.sin(rad);
  return [c, -s, 0, s, c, 0, 0, 0, 1];
}

export function mat3RotAxis(axis: Vec3, rad: number): Mat3 {
  const u = v3Norm(axis);
  const c = Math.cos(rad);
  const s = Math.sin(rad);
  const t = 1 - c;
  return [
    t * u.x * u.x + c,
    t * u.x * u.y - s * u.z,
    t * u.x * u.z + s * u.y,

    t * u.x * u.y + s * u.z,
    t * u.y * u.y + c,
    t * u.y * u.z - s * u.x,

    t * u.x * u.z - s * u.y,
    t * u.y * u.z + s * u.x,
    t * u.z * u.z + c,
  ];
}

export function transformVec3(m: Mat3, v: Vec3): Vec3 {
  return {
    x: m[0] * v.x + m[1] * v.y + m[2] * v.z,
    y: m[3] * v.x + m[4] * v.y + m[5] * v.z,
    z: m[6] * v.x + m[7] * v.y + m[8] * v.z,
  };
}

export function defaultIsoMatrix(): Mat3 {
  // Natural school textbook 3D orientation (slight yaw + pitch)
  return mat3Mul(mat3RotX(0.36), mat3RotY(-0.56));
}

// --- Mesh Construction ---

function buildPolyEdgesFromFaces(faces: number[][]): PolyEdge[] {
  const edgeMap = new Map<string, PolyEdge>();
  faces.forEach((face, fIdx) => {
    for (let i = 0; i < face.length; i++) {
      const a = face[i];
      const b = face[(i + 1) % face.length];
      const minV = Math.min(a, b);
      const maxV = Math.max(a, b);
      const key = `${minV}-${maxV}`;
      const existing = edgeMap.get(key);
      if (existing) {
        if (!existing.faceIndices.includes(fIdx)) {
          existing.faceIndices.push(fIdx);
        }
      } else {
        edgeMap.set(key, { a: minV, b: maxV, faceIndices: [fIdx] });
      }
    }
  });
  return Array.from(edgeMap.values());
}

export function buildSolidMesh(kind: Solid3dKind, dims: Solid3dDimensions): SolidMesh {
  const w = Math.max(0.8, Math.min(4.0, dims.width));
  const h = Math.max(0.8, Math.min(4.0, dims.height));
  const d = Math.max(0.8, Math.min(4.0, dims.depth));
  const hx = (kind === 'cube' ? w : w) / 2;
  const hy = (kind === 'cube' ? w : h) / 2;
  const hz = (kind === 'cube' ? w : d) / 2;

  if (kind === 'cube' || kind === 'cuboid') {
    const vertices: Vec3[] = [
      { x: -hx, y: -hy, z: hz },  // 0: A (front-bottom-left)
      { x: hx, y: -hy, z: hz },   // 1: B (front-bottom-right)
      { x: hx, y: -hy, z: -hz },  // 2: C (back-bottom-right)
      { x: -hx, y: -hy, z: -hz }, // 3: D (back-bottom-left)
      { x: -hx, y: hy, z: hz },   // 4: A'
      { x: hx, y: hy, z: hz },    // 5: B'
      { x: hx, y: hy, z: -hz },   // 6: C'
      { x: -hx, y: hy, z: -hz },  // 7: D'
    ];
    const faces: number[][] = [
      [0, 1, 5, 4], // Front
      [1, 2, 6, 5], // Right
      [2, 3, 7, 6], // Back
      [3, 0, 4, 7], // Left
      [4, 5, 6, 7], // Top
      [3, 2, 1, 0], // Bottom
    ];
    return {
      vertices,
      vertexLabels: ['A', 'B', 'C', 'D', "A'", "B'", "C'", "D'"],
      faces,
      edges: buildPolyEdgesFromFaces(faces),
      isCurved: false,
    };
  }

  if (kind === 'pyramid4') {
    const vertices: Vec3[] = [
      { x: -hx, y: -hy, z: hz },  // 0: A
      { x: hx, y: -hy, z: hz },   // 1: B
      { x: hx, y: -hy, z: -hz },  // 2: C
      { x: -hx, y: -hy, z: -hz }, // 3: D
      { x: 0, y: hy * 1.15, z: 0 }, // 4: S
    ];
    const faces: number[][] = [
      [3, 2, 1, 0], // Base
      [0, 1, 4],    // SAB
      [1, 2, 4],    // SBC
      [2, 3, 4],    // SCD
      [3, 0, 4],    // SDA
    ];
    return {
      vertices,
      vertexLabels: ['A', 'B', 'C', 'D', 'S'],
      faces,
      edges: buildPolyEdgesFromFaces(faces),
      isCurved: false,
    };
  }

  if (kind === 'pyramid3') {
    const r = Math.max(hx, hz) * 1.18;
    const vertices: Vec3[] = [
      { x: -r * 0.866, y: -hy, z: r * 0.5 }, // 0: A
      { x: r * 0.866, y: -hy, z: r * 0.5 },  // 1: B
      { x: 0, y: -hy, z: -r },               // 2: C
      { x: 0, y: hy * 1.15, z: 0 },          // 3: S
    ];
    const faces: number[][] = [
      [2, 1, 0],
      [0, 1, 3],
      [1, 2, 3],
      [2, 0, 3],
    ];
    return {
      vertices,
      vertexLabels: ['A', 'B', 'C', 'S'],
      faces,
      edges: buildPolyEdgesFromFaces(faces),
      isCurved: false,
    };
  }

  if (kind === 'prism3') {
    const r = Math.max(hx, hz) * 1.15;
    const vertices: Vec3[] = [
      { x: -r * 0.866, y: -hy, z: r * 0.5 }, // 0: A
      { x: r * 0.866, y: -hy, z: r * 0.5 },  // 1: B
      { x: 0, y: -hy, z: -r },               // 2: C
      { x: -r * 0.866, y: hy, z: r * 0.5 },  // 3: A'
      { x: r * 0.866, y: hy, z: r * 0.5 },   // 4: B'
      { x: 0, y: hy, z: -r },                // 5: C'
    ];
    const faces: number[][] = [
      [2, 1, 0],
      [3, 4, 5],
      [0, 1, 4, 3],
      [1, 2, 5, 4],
      [2, 0, 3, 5],
    ];
    return {
      vertices,
      vertexLabels: ['A', 'B', 'C', "A'", "B'", "C'"],
      faces,
      edges: buildPolyEdgesFromFaces(faces),
      isCurved: false,
    };
  }

  if (kind === 'cylinder') {
    const sides = 48;
    const rx = hx;
    const rz = hz;
    const vertices: Vec3[] = [];
    for (let i = 0; i < sides; i++) {
      const a = (i / sides) * Math.PI * 2;
      vertices.push({ x: rx * Math.cos(a), y: -hy, z: rz * Math.sin(a) });
    }
    for (let i = 0; i < sides; i++) {
      const a = (i / sides) * Math.PI * 2;
      vertices.push({ x: rx * Math.cos(a), y: hy, z: rz * Math.sin(a) });
    }
    const bottomFace: number[] = [];
    const topFace: number[] = [];
    for (let i = 0; i < sides; i++) {
      bottomFace.push(sides - 1 - i);
      topFace.push(sides + i);
    }
    const faces: number[][] = [bottomFace, topFace];
    for (let i = 0; i < sides; i++) {
      const next = (i + 1) % sides;
      faces.push([i, next, sides + next, sides + i]);
    }
    return {
      vertices,
      vertexLabels: [],
      faces,
      edges: buildPolyEdgesFromFaces(faces),
      isCurved: true,
    };
  }

  // Cone
  const sides = 48;
  const rx = hx * 1.1;
  const rz = hz * 1.1;
  const vertices: Vec3[] = [];
  for (let i = 0; i < sides; i++) {
    const a = (i / sides) * Math.PI * 2;
    vertices.push({ x: rx * Math.cos(a), y: -hy, z: rz * Math.sin(a) });
  }
  const apexIdx = sides;
  vertices.push({ x: 0, y: hy * 1.15, z: 0 });
  const bottomFace: number[] = [];
  for (let i = 0; i < sides; i++) {
    bottomFace.push(sides - 1 - i);
  }
  const faces: number[][] = [bottomFace];
  for (let i = 0; i < sides; i++) {
    const next = (i + 1) % sides;
    faces.push([i, next, apexIdx]);
  }
  return {
    vertices,
    vertexLabels: [],
    faces,
    edges: buildPolyEdgesFromFaces(faces),
    isCurved: true,
  };
}

// --- Preset Slice Anchors ---

export function getDefaultSliceAnchors(kind: Solid3dKind): SolidSliceAnchor[] {
  if (kind === 'cube' || kind === 'cuboid') {
    // 12 edges order check by building mesh
    const mesh = buildSolidMesh(kind, { width: 2.2, height: 2.2, depth: 2.2 });
    const findEdge = (u: number, v: number) => {
      const minV = Math.min(u, v);
      const maxV = Math.max(u, v);
      return Math.max(
        0,
        mesh.edges.findIndex((e) => e.a === minV && e.b === maxV)
      );
    };
    // Nice slanted quadrilateral / pentagon cut by default
    return [
      { id: 's1', edgeIndex: findEdge(0, 4), t: 0.45 }, // AA'
      { id: 's2', edgeIndex: findEdge(1, 5), t: 0.72 }, // BB'
      { id: 's3', edgeIndex: findEdge(3, 7), t: 0.62 }, // DD'
    ];
  }
  if (kind === 'pyramid4') {
    const mesh = buildSolidMesh(kind, { width: 2.2, height: 2.2, depth: 2.2 });
    const findEdge = (u: number, v: number) =>
      Math.max(0, mesh.edges.findIndex((e) => e.a === Math.min(u, v) && e.b === Math.max(u, v)));
    return [
      { id: 's1', edgeIndex: findEdge(0, 4), t: 0.48 }, // SA
      { id: 's2', edgeIndex: findEdge(1, 4), t: 0.62 }, // SB
      { id: 's3', edgeIndex: findEdge(3, 4), t: 0.38 }, // SD
    ];
  }
  if (kind === 'pyramid3') {
    const mesh = buildSolidMesh(kind, { width: 2.2, height: 2.2, depth: 2.2 });
    const findEdge = (u: number, v: number) =>
      Math.max(0, mesh.edges.findIndex((e) => e.a === Math.min(u, v) && e.b === Math.max(u, v)));
    return [
      { id: 's1', edgeIndex: findEdge(0, 3), t: 0.45 }, // SA
      { id: 's2', edgeIndex: findEdge(1, 3), t: 0.6 },  // SB
      { id: 's3', edgeIndex: findEdge(2, 3), t: 0.5 },  // SC
    ];
  }
  if (kind === 'prism3') {
    const mesh = buildSolidMesh(kind, { width: 2.2, height: 2.2, depth: 2.2 });
    const findEdge = (u: number, v: number) =>
      Math.max(0, mesh.edges.findIndex((e) => e.a === Math.min(u, v) && e.b === Math.max(u, v)));
    return [
      { id: 's1', edgeIndex: findEdge(0, 3), t: 0.4 }, // AA'
      { id: 's2', edgeIndex: findEdge(1, 4), t: 0.72 }, // BB'
      { id: 's3', edgeIndex: findEdge(2, 5), t: 0.52 }, // CC'
    ];
  }
  if (kind === 'cylinder') {
    // edgeIndex 0 = vertical line on side (angleRad = 0), 1 = side (angleRad = pi), 2 = side (angleRad = pi/2)
    return [
      { id: 's1', edgeIndex: 0, t: 0.42, angleRad: 0.15 },
      { id: 's2', edgeIndex: 1, t: 0.68, angleRad: Math.PI + 0.15 },
      { id: 's3', edgeIndex: 2, t: 0.55, angleRad: Math.PI * 0.55 },
    ];
  }
  // cone
  return [
    { id: 's1', edgeIndex: 0, t: 0.45, angleRad: 0.1 },
    { id: 's2', edgeIndex: 1, t: 0.68, angleRad: Math.PI + 0.1 },
    { id: 's3', edgeIndex: 2, t: 0.52, angleRad: Math.PI * 0.5 },
  ];
}

export function createCubePresetAnchors(
  sides: 3 | 4 | 5 | 6
): SolidSliceAnchor[] {
  const mesh = buildSolidMesh('cube', { width: 2.2, height: 2.2, depth: 2.2 });
  const findEdge = (u: number, v: number) =>
    Math.max(0, mesh.edges.findIndex((e) => e.a === Math.min(u, v) && e.b === Math.max(u, v)));

  if (sides === 3) {
    // Corner triangle near A'
    return [
      { id: 's1', edgeIndex: findEdge(0, 4), t: 0.45 }, // AA'
      { id: 's2', edgeIndex: findEdge(4, 5), t: 0.55 }, // A'B'
      { id: 's3', edgeIndex: findEdge(4, 7), t: 0.55 }, // A'D'
    ];
  }
  if (sides === 4) {
    // Tilted quadrilateral cutting 4 vertical edges
    return [
      { id: 's1', edgeIndex: findEdge(0, 4), t: 0.38 },
      { id: 's2', edgeIndex: findEdge(1, 5), t: 0.62 },
      { id: 's3', edgeIndex: findEdge(3, 7), t: 0.58 },
    ];
  }
  if (sides === 5) {
    // Pentagon: cuts AA', BB', B'C', D'C', DD' (leaves bottom face untouched)
    return [
      { id: 's1', edgeIndex: findEdge(0, 4), t: 0.6 }, // AA'
      { id: 's2', edgeIndex: findEdge(5, 6), t: 0.5 }, // B'C'
      { id: 's3', edgeIndex: findEdge(7, 6), t: 0.5 }, // D'C'
    ];
  }
  // Regular Hexagon passing through 6 midpoints!
  return [
    { id: 's1', edgeIndex: findEdge(0, 1), t: 0.5 }, // mid AB
    { id: 's2', edgeIndex: findEdge(1, 5), t: 0.5 }, // mid BB' -> wait midpoints: AB, BC, CC', C'D', D'A', A'A
    { id: 's3', edgeIndex: findEdge(3, 7), t: 0.5 }, // mid DD' -> let's use exact regular hexagon midpoints:
  ].map((_, idx) => {
    // Exact regular hexagon plane x - y - z = 0 passes through midpoints of:
    // (0,4) AA' (x=-h,z=+h -> y=x-z=0? wait for (-h,y,h): x-y-z = -2h-y=0 no!)
    // Plane x + y - z = 0 passes through:
    // mid(AB)=(0,-h,h)->0-h-h=-2h no; let's check plane x + y + z = 0!
    // At mid(AB) = (0,-h,h) -> 0 - h + h = 0! YES!
    // At mid(AD) = (-h,-h,0) -> -h - h + 0 = -2h no;
    // Check x + y + z = 0 on cube [-1,1]^3:
    // (+1, 0, -1): mid of (1,-1,-1) C and (1,1,-1) C' -> edge (2, 6) at t=0.5!
    // (+1, -1, 0): mid of B(1,-1,1) and C(1,-1,-1) -> edge (1, 2) at t=0.5!
    // (0, -1, +1): mid of A(-1,-1,1) and B(1,-1,1) -> edge (0, 1) at t=0.5!
    // (-1, 0, +1): mid of A(-1,-1,1) and A'(-1,1,1) -> edge (0, 4) at t=0.5!
    // (-1, +1, 0): mid of A'(-1,1,1) and D'(-1,1,-1) -> edge (4, 7) at t=0.5!
    // (0, +1, -1): mid of D'(-1,1,-1) and C'(1,1,-1) -> edge (7, 6) at t=0.5!
    const hexEdges = [findEdge(0, 1), findEdge(1, 2), findEdge(4, 7)];
    return { id: `s${idx + 1}`, edgeIndex: hexEdges[idx], t: 0.5 };
  });
}

export function createDefaultSolid3dDoc(kind: Solid3dKind = 'cube'): Solid3dDoc {
  return {
    solidKind: kind,
    dimensions: { width: 2.2, height: 2.2, depth: 2.2 },
    rotMatrix: defaultIsoMatrix(),
    zoom: 1,
    showSlicePlane: true,
    extractCrossSection: true,
    showAngles: true,
    showGizmo: false,
    showVertexLabels: true,
    sliceAnchors: getDefaultSliceAnchors(kind),
    sliceColor: '#0EA5E9',
  };
}

// --- Anchor 3D Position & Cross Section Intersection ---

export function getSliceAnchorPos3D(
  anchor: SolidSliceAnchor,
  mesh: SolidMesh,
  kind: Solid3dKind,
  dims: Solid3dDimensions
): Vec3 {
  if (!mesh.isCurved) {
    const edge = mesh.edges[anchor.edgeIndex] ?? mesh.edges[0];
    if (!edge) return { x: 0, y: 0, z: 0 };
    const A = mesh.vertices[edge.a];
    const B = mesh.vertices[edge.b];
    const t = Math.max(0.02, Math.min(0.98, anchor.t));
    return {
      x: A.x + (B.x - A.x) * t,
      y: A.y + (B.y - A.y) * t,
      z: A.z + (B.z - A.z) * t,
    };
  }

  const w = Math.max(0.8, Math.min(4.0, dims.width));
  const h = Math.max(0.8, Math.min(4.0, dims.height));
  const d = Math.max(0.8, Math.min(4.0, dims.depth));
  const hx = w / 2;
  const hy = h / 2;
  const hz = d / 2;
  const ang = anchor.angleRad ?? anchor.edgeIndex * 2.09;
  const t = Math.max(0.03, Math.min(0.97, anchor.t));

  if (kind === 'cylinder') {
    return {
      x: hx * Math.cos(ang),
      y: -hy + 2 * hy * t,
      z: hz * Math.sin(ang),
    };
  }
  // cone
  const rx = hx * 1.1;
  const rz = hz * 1.1;
  const basePt = { x: rx * Math.cos(ang), y: -hy, z: rz * Math.sin(ang) };
  const apex = { x: 0, y: hy * 1.15, z: 0 };
  return {
    x: basePt.x + (apex.x - basePt.x) * t,
    y: basePt.y + (apex.y - basePt.y) * t,
    z: basePt.z + (apex.z - basePt.z) * t,
  };
}

function getPolygonNameVi(n: number, isCurved: boolean): string {
  if (isCurved) return 'Mặt cắt elip / cong';
  if (n === 3) return 'Tam giác (3 cạnh)';
  if (n === 4) return 'Tứ giác (4 cạnh)';
  if (n === 5) return 'Ngũ giác (5 cạnh)';
  if (n === 6) return 'Lục giác (6 cạnh)';
  return `Đa giác (${n} cạnh)`;
}

export function computeCrossSection(
  doc: Solid3dDoc,
  mesh: SolidMesh
): ComputedCrossSection | null {
  if (doc.sliceAnchors.length < 3) return null;

  const anchorPositions3D = doc.sliceAnchors.map((a) =>
    getSliceAnchorPos3D(a, mesh, doc.solidKind, doc.dimensions)
  );
  const [p0, p1, p2] = anchorPositions3D;
  const cross = v3Cross(v3Sub(p1, p0), v3Sub(p2, p0));
  if (v3Len(cross) < 1e-5) return null;

  const normal = v3Norm(cross);
  const planeD = v3Dot(normal, p0);

  // Intersect plane (normal · P = planeD) with every edge of mesh
  const rawPts: Vec3[] = [];
  const eps = 1e-5;
  for (const edge of mesh.edges) {
    const A = mesh.vertices[edge.a];
    const B = mesh.vertices[edge.b];
    const dA = v3Dot(normal, A) - planeD;
    const dB = v3Dot(normal, B) - planeD;

    if (Math.abs(dA) <= eps && Math.abs(dB) <= eps) {
      rawPts.push(A, B);
    } else if (Math.abs(dA) <= eps) {
      rawPts.push(A);
    } else if (Math.abs(dB) <= eps) {
      rawPts.push(B);
    } else if ((dA > 0 && dB < 0) || (dA < 0 && dB > 0)) {
      const t = dA / (dA - dB);
      if (t >= -eps && t <= 1 + eps) {
        rawPts.push({
          x: A.x + (B.x - A.x) * t,
          y: A.y + (B.y - A.y) * t,
          z: A.z + (B.z - A.z) * t,
        });
      }
    }
  }

  // Deduplicate close 3D points
  const uniquePts: Vec3[] = [];
  for (const pt of rawPts) {
    if (!uniquePts.some((u) => v3Len(v3Sub(u, pt)) < 1e-3)) {
      uniquePts.push(pt);
    }
  }

  if (uniquePts.length < 3) return null;

  // Compute centroid & orthonormal basis (u, v) on the cutting plane
  let cx = 0,
    cy = 0,
    cz = 0;
  for (const p of uniquePts) {
    cx += p.x;
    cy += p.y;
    cz += p.z;
  }
  const centroid: Vec3 = {
    x: cx / uniquePts.length,
    y: cy / uniquePts.length,
    z: cz / uniquePts.length,
  };

  // Orient normal consistently so 2D extraction looks natural
  const upRef = Math.abs(normal.y) < 0.9 ? { x: 0, y: 1, z: 0 } : { x: 1, y: 0, z: 0 };
  const uAxis = v3Norm(v3Cross(upRef, normal));
  const vAxis = v3Norm(v3Cross(normal, uAxis));

  const projected = uniquePts.map((pt3) => {
    const rel = v3Sub(pt3, centroid);
    const u = v3Dot(rel, uAxis);
    const v = v3Dot(rel, vAxis);
    return {
      pt3,
      pt2: { x: u, y: v },
      angle: Math.atan2(v, u),
    };
  });

  projected.sort((a, b) => a.angle - b.angle);

  // Also strip collinear intermediate points on polyhedra so a square isn't 8 vertices
  const cleanProj = mesh.isCurved
    ? projected
    : projected.filter((item, idx, arr) => {
        const prev = arr[(idx - 1 + arr.length) % arr.length].pt2;
        const next = arr[(idx + 1) % arr.length].pt2;
        const d1x = item.pt2.x - prev.x;
        const d1y = item.pt2.y - prev.y;
        const d2x = next.x - item.pt2.x;
        const d2y = next.y - item.pt2.y;
        const cross2 = Math.abs(d1x * d2y - d1y * d2x);
        const l1 = Math.hypot(d1x, d1y);
        const l2 = Math.hypot(d2x, d2y);
        if (l1 < 1e-4 || l2 < 1e-4) return false;
        return cross2 / (l1 * l2) > 0.015;
      });

  if (cleanProj.length < 3) return null;

  const points3D = cleanProj.map((p) => p.pt3);
  const points2D = cleanProj.map((p) => p.pt2);

  // Compute interior angles & edge lengths
  const n = points2D.length;
  const interiorAnglesDeg: number[] = [];
  const edgeLengths: number[] = [];
  for (let i = 0; i < n; i++) {
    const prev = points2D[(i - 1 + n) % n];
    const curr = points2D[i];
    const next = points2D[(i + 1) % n];
    const v1 = { x: prev.x - curr.x, y: prev.y - curr.y };
    const v2 = { x: next.x - curr.x, y: next.y - curr.y };
    const l1 = Math.hypot(v1.x, v1.y);
    const l2 = Math.hypot(v2.x, v2.y);
    const dot = v1.x * v2.x + v1.y * v2.y;
    const cosVal = Math.max(-1, Math.min(1, dot / Math.max(1e-9, l1 * l2)));
    interiorAnglesDeg.push((Math.acos(cosVal) * 180) / Math.PI);
    edgeLengths.push(l2);
  }

  return {
    points3D,
    points2D,
    interiorAnglesDeg,
    edgeLengths,
    anchorPositions3D,
    polygonNameVi: getPolygonNameVi(n, mesh.isCurved),
  };
}

// --- 3D Viewport Projection & Rendering ---

export interface Viewport3dLayout {
  centerX: number;
  centerY: number;
  scalePx: number;
  fovDist: number;
  gizmoRadiusPx: number;
  extractBox?: {
    x: number;
    y: number;
    w: number;
    h: number;
  };
}

export function getViewport3dLayout(
  doc: Solid3dDoc,
  width = SOLID3D_CANVAS_WIDTH,
  height = SOLID3D_CANVAS_HEIGHT
): Viewport3dLayout {
  const z = Math.max(0.45, Math.min(2.6, doc.zoom ?? 1));
  if (doc.extractCrossSection && doc.showSlicePlane) {
    const leftW = Math.round(width * 0.6);
    const boxX = leftW + 14;
    const boxW = width - boxX - 18;
    const boxY = 22;
    const boxH = height - 44;
    return {
      centerX: leftW * 0.5,
      centerY: height * 0.52,
      scalePx: Math.min(leftW, height) * 0.25 * z,
      fovDist: 9.0,
      gizmoRadiusPx: Math.min(leftW, height) * 0.36 * z,
      extractBox: { x: boxX, y: boxY, w: boxW, h: boxH },
    };
  }
  return {
    centerX: width * 0.5,
    centerY: height * 0.52,
    scalePx: Math.min(width, height) * 0.27 * z,
    fovDist: 9.5,
    gizmoRadiusPx: Math.min(width, height) * 0.38 * z,
  };
}

export function projectPoint3D(
  worldPt: Vec3,
  rotMatrix: Mat3,
  layout: Viewport3dLayout
): { x: number; y: number; z: number } {
  const r = transformVec3(rotMatrix, worldPt);
  const persp = layout.fovDist / Math.max(2.0, layout.fovDist - r.z);
  return {
    x: layout.centerX + r.x * layout.scalePx * persp,
    y: layout.centerY - r.y * layout.scalePx * persp,
    z: r.z,
  };
}

export type GizmoAxis = 'x' | 'y' | 'z';

export function hitTestGizmoAxis(
  doc: Solid3dDoc,
  px: number,
  py: number,
  width = SOLID3D_CANVAS_WIDTH,
  height = SOLID3D_CANVAS_HEIGHT
): GizmoAxis | null {
  if (!doc.showGizmo) return null;
  const layout = getViewport3dLayout(doc, width, height);
  const radius = 1.95;
  const axes: GizmoAxis[] = ['x', 'y', 'z'];
  let bestAxis: GizmoAxis | null = null;
  let bestDist = 14;

  const steps = 48;
  for (const axis of axes) {
    for (let i = 0; i < steps; i++) {
      const a0 = (i / steps) * Math.PI * 2;
      const a1 = ((i + 1) / steps) * Math.PI * 2;
      const pt3a: Vec3 =
        axis === 'x'
          ? { x: 0, y: Math.cos(a0) * radius, z: Math.sin(a0) * radius }
          : axis === 'y'
          ? { x: Math.cos(a0) * radius, y: 0, z: Math.sin(a0) * radius }
          : { x: Math.cos(a0) * radius, y: Math.sin(a0) * radius, z: 0 };
      const pt3b: Vec3 =
        axis === 'x'
          ? { x: 0, y: Math.cos(a1) * radius, z: Math.sin(a1) * radius }
          : axis === 'y'
          ? { x: Math.cos(a1) * radius, y: 0, z: Math.sin(a1) * radius }
          : { x: Math.cos(a1) * radius, y: Math.sin(a1) * radius, z: 0 };

      const pA = projectPoint3D(pt3a, doc.rotMatrix, layout);
      const pB = projectPoint3D(pt3b, doc.rotMatrix, layout);
      // Only prioritize front-facing ring parts slightly or allow whole ring
      const dx = pB.x - pA.x;
      const dy = pB.y - pA.y;
      const l2 = dx * dx + dy * dy;
      const t =
        l2 > 0
          ? Math.max(0, Math.min(1, ((px - pA.x) * dx + (py - pA.y) * dy) / l2))
          : 0;
      const distPx = Math.hypot(px - (pA.x + t * dx), py - (pA.y + t * dy));
      if (distPx < bestDist) {
        bestDist = distPx;
        bestAxis = axis;
      }
    }
  }
  return bestAxis;
}

export function hitTestSliceAnchor(
  doc: Solid3dDoc,
  mesh: SolidMesh,
  px: number,
  py: number,
  width = SOLID3D_CANVAS_WIDTH,
  height = SOLID3D_CANVAS_HEIGHT
): number | null {
  if (!doc.showSlicePlane) return null;
  const layout = getViewport3dLayout(doc, width, height);
  let bestIdx: number | null = null;
  let bestDist = 18;
  doc.sliceAnchors.forEach((anchor, idx) => {
    const p3 = getSliceAnchorPos3D(anchor, mesh, doc.solidKind, doc.dimensions);
    const p2 = projectPoint3D(p3, doc.rotMatrix, layout);
    const d = Math.hypot(px - p2.x, py - p2.y);
    if (d <= bestDist) {
      bestDist = d;
      bestIdx = idx;
    }
  });
  return bestIdx;
}

export function updateSliceAnchorFromPointer(
  doc: Solid3dDoc,
  mesh: SolidMesh,
  anchorIndex: number,
  px: number,
  py: number,
  width = SOLID3D_CANVAS_WIDTH,
  height = SOLID3D_CANVAS_HEIGHT
): SolidSliceAnchor[] {
  const layout = getViewport3dLayout(doc, width, height);
  const nextAnchors = doc.sliceAnchors.map((a) => ({ ...a }));
  const current = nextAnchors[anchorIndex];
  if (!current) return nextAnchors;

  if (mesh.isCurved) {
    // Allow vertical sliding (t) and azimuthal angle shift smoothly
    const topCenter = projectPoint3D({ x: 0, y: doc.dimensions.height / 2, z: 0 }, doc.rotMatrix, layout);
    const botCenter = projectPoint3D({ x: 0, y: -doc.dimensions.height / 2, z: 0 }, doc.rotMatrix, layout);
    const dy = topCenter.y - botCenter.y;
    const dx = topCenter.x - botCenter.x;
    const lenSq = dx * dx + dy * dy;
    let newT = current.t;
    if (lenSq > 10) {
      newT = ((px - botCenter.x) * dx + (py - botCenter.y) * dy) / lenSq;
    }
    current.t = Math.max(0.05, Math.min(0.95, newT));
    return nextAnchors;
  }

  // Polyhedral solid: project pointer onto structural edges and allow switching edges smoothly!
  const projVerts = mesh.vertices.map((v) => projectPoint3D(v, doc.rotMatrix, layout));

  let bestEdgeIdx = current.edgeIndex;
  let bestT = current.t;
  let bestDist = Infinity;

  mesh.edges.forEach((edge, idx) => {
    const A = projVerts[edge.a];
    const B = projVerts[edge.b];
    const dx = B.x - A.x;
    const dy = B.y - A.y;
    const l2 = dx * dx + dy * dy;
    if (l2 < 9) return;
    const rawT = ((px - A.x) * dx + (py - A.y) * dy) / l2;
    const t = Math.max(0.03, Math.min(0.97, rawT));
    const cx = A.x + t * dx;
    const cy = A.y + t * dy;
    const d = Math.hypot(px - cx, py - cy);
    // Slight hysteresis bias (0.72x) toward keeping current edge unless pointer moves clearly onto another edge
    const weightedDist = idx === current.edgeIndex ? d * 0.72 : d;
    if (weightedDist < bestDist) {
      bestDist = weightedDist;
      bestEdgeIdx = idx;
      bestT = t;
    }
  });

  if (bestDist < 55) {
    // Check non-collinearity before committing
    const trial = nextAnchors.map((a, i) =>
      i === anchorIndex ? { ...a, edgeIndex: bestEdgeIdx, t: bestT } : a
    );
    const p0 = getSliceAnchorPos3D(trial[0], mesh, doc.solidKind, doc.dimensions);
    const p1 = getSliceAnchorPos3D(trial[1], mesh, doc.solidKind, doc.dimensions);
    const p2 = getSliceAnchorPos3D(trial[2], mesh, doc.solidKind, doc.dimensions);
    if (v3Len(v3Cross(v3Sub(p1, p0), v3Sub(p2, p0))) > 0.03) {
      return trial;
    }
  }
  return nextAnchors;
}

function drawCurvedSolidWireframe(
  ctx: CanvasRenderingContext2D,
  doc: Solid3dDoc,
  layout: Viewport3dLayout
): void {
  const w = Math.max(0.8, Math.min(4.0, doc.dimensions.width));
  const h = Math.max(0.8, Math.min(4.0, doc.dimensions.height));
  const d = Math.max(0.8, Math.min(4.0, doc.dimensions.depth));
  const hx = (doc.solidKind === 'cone' ? w * 1.1 : w) / 2;
  const hy = h / 2;
  const hz = (doc.solidKind === 'cone' ? d * 1.1 : d) / 2;

  const drawCircleLoop = (yVal: number, isTop: boolean) => {
    const steps = 64;
    const pts: Array<{ x: number; y: number; z: number; front: boolean }> = [];
    // Normal of base cap in local space
    const localCapNormal: Vec3 = isTop ? { x: 0, y: 1, z: 0 } : { x: 0, y: -1, z: 0 };
    const capFront = transformVec3(doc.rotMatrix, localCapNormal).z > 0;

    for (let i = 0; i <= steps; i++) {
      const a = (i / steps) * Math.PI * 2;
      const lp: Vec3 = { x: hx * Math.cos(a), y: yVal, z: hz * Math.sin(a) };
      const rp = transformVec3(doc.rotMatrix, lp);
      const sp = projectPoint3D(lp, doc.rotMatrix, layout);
      // Side outward radial normal
      const radialLocal: Vec3 = { x: Math.cos(a) / hx, y: 0, z: Math.sin(a) / hz };
      const sideFront = transformVec3(doc.rotMatrix, radialLocal).z > 0;
      pts.push({ x: sp.x, y: sp.y, z: rp.z, front: capFront || sideFront });
    }

    // Subtle fill if cap faces viewer
    if (capFront) {
      ctx.save();
      ctx.fillStyle = 'rgba(226, 232, 240, 0.25)';
      ctx.beginPath();
      pts.forEach((p, idx) => (idx === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }

    // Draw segments with visibility dashed/solid
    for (let i = 0; i < steps; i++) {
      const pA = pts[i];
      const pB = pts[i + 1];
      const isVisible = pA.front || pB.front;
      ctx.save();
      ctx.strokeStyle = '#0F172A';
      ctx.lineWidth = isVisible ? 2.1 : 1.5;
      ctx.setLineDash(isVisible ? [] : [6, 5]);
      ctx.beginPath();
      ctx.moveTo(pA.x, pA.y);
      ctx.lineTo(pB.x, pB.y);
      ctx.stroke();
      ctx.restore();
    }
  };

  // Bottom rim
  drawCircleLoop(-hy, false);

  if (doc.solidKind === 'cylinder') {
    drawCircleLoop(hy, true);
    // Find silhouette left & right angles in screen X
    let minScreenX = Infinity;
    let maxScreenX = -Infinity;
    let minAngle = 0;
    let maxAngle = Math.PI;
    const scanSteps = 120;
    for (let i = 0; i < scanSteps; i++) {
      const a = (i / scanSteps) * Math.PI * 2;
      const p = projectPoint3D({ x: hx * Math.cos(a), y: 0, z: hz * Math.sin(a) }, doc.rotMatrix, layout);
      if (p.x < minScreenX) {
        minScreenX = p.x;
        minAngle = a;
      }
      if (p.x > maxScreenX) {
        maxScreenX = p.x;
        maxAngle = a;
      }
    }
    [minAngle, maxAngle].forEach((a) => {
      const pBot = projectPoint3D({ x: hx * Math.cos(a), y: -hy, z: hz * Math.sin(a) }, doc.rotMatrix, layout);
      const pTop = projectPoint3D({ x: hx * Math.cos(a), y: hy, z: hz * Math.sin(a) }, doc.rotMatrix, layout);
      ctx.save();
      ctx.strokeStyle = '#0F172A';
      ctx.lineWidth = 2.1;
      ctx.beginPath();
      ctx.moveTo(pBot.x, pBot.y);
      ctx.lineTo(pTop.x, pTop.y);
      ctx.stroke();
      ctx.restore();
    });
  } else {
    // Cone silhouette generators from apex
    const apex3 = { x: 0, y: hy * 1.15, z: 0 };
    const apex2 = projectPoint3D(apex3, doc.rotMatrix, layout);
    let minAngleDiff = Infinity;
    let maxAngleDiff = -Infinity;
    let leftPt = apex2;
    let rightPt = apex2;
    const scanSteps = 120;
    const center2 = projectPoint3D({ x: 0, y: -hy, z: 0 }, doc.rotMatrix, layout);
    const axisAng = Math.atan2(center2.y - apex2.y, center2.x - apex2.x);
    for (let i = 0; i < scanSteps; i++) {
      const a = (i / scanSteps) * Math.PI * 2;
      const p = projectPoint3D({ x: hx * Math.cos(a), y: -hy, z: hz * Math.sin(a) }, doc.rotMatrix, layout);
      let diff = Math.atan2(p.y - apex2.y, p.x - apex2.x) - axisAng;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      if (diff < minAngleDiff) {
        minAngleDiff = diff;
        leftPt = p;
      }
      if (diff > maxAngleDiff) {
        maxAngleDiff = diff;
        rightPt = p;
      }
    }
    [leftPt, rightPt].forEach((pt) => {
      ctx.save();
      ctx.strokeStyle = '#0F172A';
      ctx.lineWidth = 2.1;
      ctx.beginPath();
      ctx.moveTo(apex2.x, apex2.y);
      ctx.lineTo(pt.x, pt.y);
      ctx.stroke();
      ctx.restore();
    });
    // Axis dashed line for cone
    ctx.save();
    ctx.strokeStyle = '#64748B';
    ctx.lineWidth = 1.2;
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.moveTo(apex2.x, apex2.y);
    ctx.lineTo(center2.x, center2.y);
    ctx.stroke();
    ctx.restore();
  }
}

function drawRotationGizmo(
  ctx: CanvasRenderingContext2D,
  doc: Solid3dDoc,
  layout: Viewport3dLayout,
  hoveredAxis: GizmoAxis | null,
  activeAxis: GizmoAxis | null
): void {
  const radius = 1.95;
  const axes: Array<{ axis: GizmoAxis; color: string; label: string }> = [
    { axis: 'x', color: '#EF4444', label: 'X' },
    { axis: 'y', color: '#10B981', label: 'Y' },
    { axis: 'z', color: '#3B82F6', label: 'Z' },
  ];
  const steps = 64;

  for (const item of axes) {
    const isHot = hoveredAxis === item.axis || activeAxis === item.axis;
    for (let i = 0; i < steps; i++) {
      const a0 = (i / steps) * Math.PI * 2;
      const a1 = ((i + 1) / steps) * Math.PI * 2;
      const p3a: Vec3 =
        item.axis === 'x'
          ? { x: 0, y: Math.cos(a0) * radius, z: Math.sin(a0) * radius }
          : item.axis === 'y'
          ? { x: Math.cos(a0) * radius, y: 0, z: Math.sin(a0) * radius }
          : { x: Math.cos(a0) * radius, y: Math.sin(a0) * radius, z: 0 };
      const p3b: Vec3 =
        item.axis === 'x'
          ? { x: 0, y: Math.cos(a1) * radius, z: Math.sin(a1) * radius }
          : item.axis === 'y'
          ? { x: Math.cos(a1) * radius, y: 0, z: Math.sin(a1) * radius }
          : { x: Math.cos(a1) * radius, y: Math.sin(a1) * radius, z: 0 };

      const sA = projectPoint3D(p3a, doc.rotMatrix, layout);
      const sB = projectPoint3D(p3b, doc.rotMatrix, layout);
      const isFront = (sA.z + sB.z) * 0.5 >= -0.15;

      ctx.save();
      ctx.strokeStyle = item.color;
      ctx.globalAlpha = isHot ? (isFront ? 0.98 : 0.45) : isFront ? 0.78 : 0.22;
      ctx.lineWidth = isHot ? 3.2 : 1.9;
      ctx.beginPath();
      ctx.moveTo(sA.x, sA.y);
      ctx.lineTo(sB.x, sB.y);
      ctx.stroke();
      ctx.restore();
    }
  }
}

export function renderSolid3dToCanvas(
  ctx: CanvasRenderingContext2D,
  doc: Solid3dDoc,
  options?: {
    forExport?: boolean;
    width?: number;
    height?: number;
    hoveredAnchorIdx?: number | null;
    activeAnchorIdx?: number | null;
    hoveredGizmoAxis?: GizmoAxis | null;
    activeGizmoAxis?: GizmoAxis | null;
  }
): ComputedCrossSection | null {
  const W = options?.width ?? SOLID3D_CANVAS_WIDTH;
  const H = options?.height ?? SOLID3D_CANVAS_HEIGHT;
  const layout = getViewport3dLayout(doc, W, H);
  const mesh = buildSolidMesh(doc.solidKind, doc.dimensions);
  const crossSection = doc.showSlicePlane ? computeCrossSection(doc, mesh) : null;

  ctx.save();
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, W, H);

  if (layout.extractBox) {
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, layout.extractBox.x - 4, H);
    ctx.clip();
  }

  // Subtle backdrop radial cue
  if (!options?.forExport) {
    const grad = ctx.createRadialGradient(
      layout.centerX,
      layout.centerY,
      20,
      layout.centerX,
      layout.centerY,
      layout.scalePx * 2.5
    );
    grad.addColorStop(0, '#F8FAFC');
    grad.addColorStop(1, '#FFFFFF');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, layout.extractBox ? layout.extractBox.x - 8 : W, H);
  }

  // Transform all mesh vertices & face normals
  const rotVerts = mesh.vertices.map((v) => transformVec3(doc.rotMatrix, v));
  const projVerts = mesh.vertices.map((v) => projectPoint3D(v, doc.rotMatrix, layout));

  const faceVisibility = mesh.faces.map((face) => {
    const v0 = rotVerts[face[0]];
    const v1 = rotVerts[face[1]];
    const v2 = rotVerts[face[2]];
    const normal = v3Norm(v3Cross(v3Sub(v1, v0), v3Sub(v2, v0)));
    const avgZ =
      face.reduce((acc, idx) => acc + rotVerts[idx].z, 0) / Math.max(1, face.length);
    return {
      face,
      normal,
      visible: normal.z > 0.015,
      avgZ,
    };
  });

  // 1. Draw subtle shaded front faces for polyhedra
  if (!mesh.isCurved) {
    const lightDir = v3Norm({ x: 0.4, y: 0.75, z: 0.8 });
    const visibleFaces = faceVisibility
      .filter((f) => f.visible)
      .sort((a, b) => a.avgZ - b.avgZ);

    for (const f of visibleFaces) {
      const lum = Math.max(0, v3Dot(f.normal, lightDir));
      const alpha = 0.05 + lum * 0.08;
      ctx.save();
      ctx.fillStyle = `rgba(148, 163, 184, ${alpha.toFixed(3)})`;
      ctx.beginPath();
      f.face.forEach((vIdx, idx) => {
        const pt = projVerts[vIdx];
        if (idx === 0) ctx.moveTo(pt.x, pt.y);
        else ctx.lineTo(pt.x, pt.y);
      });
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }

    // 2. Draw hidden (dashed) edges first, then visible (solid) edges
    const hiddenEdges: PolyEdge[] = [];
    const visibleEdges: PolyEdge[] = [];
    for (const edge of mesh.edges) {
      const isFront = edge.faceIndices.some((fi) => faceVisibility[fi]?.visible);
      if (isFront) visibleEdges.push(edge);
      else hiddenEdges.push(edge);
    }

    ctx.save();
    ctx.strokeStyle = '#64748B';
    ctx.lineWidth = 1.6;
    ctx.setLineDash([6, 5]);
    ctx.lineCap = 'round';
    for (const e of hiddenEdges) {
      const a = projVerts[e.a];
      const b = projVerts[e.b];
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
    }
    ctx.restore();

    ctx.save();
    ctx.strokeStyle = '#0F172A';
    ctx.lineWidth = 2.2;
    ctx.setLineDash([]);
    ctx.lineCap = 'round';
    for (const e of visibleEdges) {
      const a = projVerts[e.a];
      const b = projVerts[e.b];
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
    }
    ctx.restore();
  } else {
    drawCurvedSolidWireframe(ctx, doc, layout);
  }

  // 3. Draw 3D Cross-Section Plane Polygon
  if (crossSection && crossSection.points3D.length >= 3) {
    const csProj = crossSection.points3D.map((p) =>
      projectPoint3D(p, doc.rotMatrix, layout)
    );

    ctx.save();
    ctx.fillStyle = 'rgba(14, 165, 233, 0.22)';
    ctx.beginPath();
    csProj.forEach((p, idx) => (idx === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
    ctx.closePath();
    ctx.fill();

    ctx.strokeStyle = doc.sliceColor || '#0284C7';
    ctx.lineWidth = 2.6;
    ctx.lineJoin = 'round';
    ctx.stroke();

    // Small intersection vertex markers
    for (const p of csProj) {
      ctx.fillStyle = '#0284C7';
      ctx.beginPath();
      ctx.arc(p.x, p.y, 3.2, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    // Draw the 3 draggable anchor handles on the 3D solid edges
    if (!options?.forExport) {
      crossSection.anchorPositions3D.forEach((ap3, idx) => {
        const ap2 = projectPoint3D(ap3, doc.rotMatrix, layout);
        const isHot =
          options?.hoveredAnchorIdx === idx || options?.activeAnchorIdx === idx;
        ctx.save();
        if (isHot) {
          ctx.fillStyle = 'rgba(14, 165, 233, 0.25)';
          ctx.beginPath();
          ctx.arc(ap2.x, ap2.y, 13, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.fillStyle = isHot ? '#0369A1' : '#0EA5E9';
        ctx.strokeStyle = '#FFFFFF';
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.arc(ap2.x, ap2.y, isHot ? 7 : 5.8, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      });
    }
  }

  // 4. Vertex Labels (S, A, B, C, D, A', B'...)
  if (doc.showVertexLabels && !mesh.isCurved && mesh.vertexLabels.length > 0) {
    const center3 = { x: 0, y: 0, z: 0 };
    const center2 = projectPoint3D(center3, doc.rotMatrix, layout);
    ctx.save();
    ctx.font = 'italic 700 13px "Times New Roman", serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    mesh.vertexLabels.forEach((label, idx) => {
      const vp = projVerts[idx];
      if (!vp) return;
      const dx = vp.x - center2.x;
      const dy = vp.y - center2.y;
      const len = Math.hypot(dx, dy) || 1;
      const lx = vp.x + (dx / len) * 15;
      const ly = vp.y + (dy / len) * 15;
      ctx.fillStyle = 'rgba(255,255,255,0.82)';
      ctx.fillRect(lx - 8, ly - 8, 16, 16);
      ctx.fillStyle = '#0F172A';
      ctx.fillText(label, lx, ly);
    });
    ctx.restore();
  }

  // 5. 3-Axis Rotation Gizmo (interactive when toggled on)
  if (doc.showGizmo && !options?.forExport) {
    drawRotationGizmo(
      ctx,
      doc,
      layout,
      options?.hoveredGizmoAxis ?? null,
      options?.activeGizmoAxis ?? null
    );
  }

  if (layout.extractBox) {
    ctx.restore();
  }

  // 6. Extracted True-Shape 2D Cross-Section Panel on Right (like video 00:30–00:45)
  if (layout.extractBox) {
    const box = layout.extractBox;
    ctx.save();
    // Divider & card container
    ctx.fillStyle = '#F8FAFC';
    ctx.strokeStyle = '#CBD5E1';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.roundRect(box.x, box.y, box.w, box.h, 12);
    ctx.fill();
    ctx.stroke();

    // Header
    ctx.fillStyle = '#0F172A';
    ctx.font = '700 13px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillText('Mặt cắt thực (2D)', box.x + 14, box.y + 12);

    if (crossSection && crossSection.points2D.length >= 3) {
      ctx.fillStyle = '#0369A1';
      ctx.font = '600 11.5px "Plus Jakarta Sans", system-ui, sans-serif';
      ctx.fillText(crossSection.polygonNameVi, box.x + 14, box.y + 32);

      // Fit true shape polygon inside box
      const pts2 = crossSection.points2D;
      let minX = Infinity,
        maxX = -Infinity,
        minY = Infinity,
        maxY = -Infinity;
      for (const p of pts2) {
        if (p.x < minX) minX = p.x;
        if (p.x > maxX) maxX = p.x;
        if (p.y < minY) minY = p.y;
        if (p.y > maxY) maxY = p.y;
      }
      const spanX = Math.max(0.2, maxX - minX);
      const spanY = Math.max(0.2, maxY - minY);
      const pad = 42;
      const availW = Math.max(60, box.w - pad * 2);
      const availH = Math.max(60, box.h - 90 - pad);
      const fitScale = Math.min(availW / spanX, availH / spanY);
      const polyCenterX = box.x + box.w / 2;
      const polyCenterY = box.y + 52 + (box.h - 80) / 2;
      const midX = (minX + maxX) / 2;
      const midY = (minY + maxY) / 2;

      const mapped = pts2.map((p) => ({
        x: polyCenterX + (p.x - midX) * fitScale,
        y: polyCenterY - (p.y - midY) * fitScale,
      }));

      ctx.fillStyle = 'rgba(14, 165, 233, 0.22)';
      ctx.strokeStyle = '#0284C7';
      ctx.lineWidth = 2.4;
      ctx.lineJoin = 'round';
      ctx.beginPath();
      mapped.forEach((p, idx) => (idx === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Interior angle arcs & degree labels (when showAngles & non-curved)
      if (doc.showAngles && !mesh.isCurved) {
        const n = mapped.length;
        for (let i = 0; i < n; i++) {
          const prev = mapped[(i - 1 + n) % n];
          const curr = mapped[i];
          const next = mapped[(i + 1) % n];
          const deg = Math.round(crossSection.interiorAnglesDeg[i]);

          // Vertex dot
          ctx.fillStyle = '#0369A1';
          ctx.beginPath();
          ctx.arc(curr.x, curr.y, 3.6, 0, Math.PI * 2);
          ctx.fill();

          // Inward bisector direction for clean degree text placement
          const u1x = prev.x - curr.x;
          const u1y = prev.y - curr.y;
          const l1 = Math.hypot(u1x, u1y) || 1;
          const u2x = next.x - curr.x;
          const u2y = next.y - curr.y;
          const l2 = Math.hypot(u2x, u2y) || 1;
          const bx = u1x / l1 + u2x / l2;
          const by = u1y / l1 + u2y / l2;
          const bl = Math.hypot(bx, by) || 1;
          const labelOffset = Math.min(24, Math.max(14, Math.min(l1, l2) * 0.28));
          const tx = curr.x + (bx / bl) * labelOffset;
          const ty = curr.y + (by / bl) * labelOffset;

          // Subtle angle arc
          const a1 = Math.atan2(u1y, u1x);
          const a2 = Math.atan2(u2y, u2x);
          let diff = a2 - a1;
          while (diff > Math.PI) diff -= Math.PI * 2;
          while (diff < -Math.PI) diff += Math.PI * 2;
          ctx.save();
          ctx.strokeStyle = 'rgba(2, 132, 199, 0.55)';
          ctx.lineWidth = 1.3;
          ctx.beginPath();
          ctx.arc(curr.x, curr.y, Math.min(14, Math.min(l1, l2) * 0.24), a1, a1 + diff, diff < 0);
          ctx.stroke();
          ctx.restore();

          ctx.fillStyle = '#0F172A';
          ctx.font = '600 10.5px "IBM Plex Mono", monospace';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(`${deg}°`, tx, ty);
        }
      }

      // Bottom hint inside panel
      ctx.fillStyle = '#64748B';
      ctx.font = '500 10.5px "Plus Jakarta Sans", system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'bottom';
      ctx.fillText(
        mesh.isCurved
          ? 'Thiết diện thực tế không méo phối cảnh'
          : 'Kéo điểm xanh trên cạnh 3D để đổi mặt cắt',
        box.x + box.w / 2,
        box.y + box.h - 10
      );
    } else {
      ctx.fillStyle = '#94A3B8';
      ctx.font = '500 12px "Plus Jakarta Sans", system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('Chưa xác định được mặt cắt', box.x + box.w / 2, box.y + box.h / 2);
    }
    ctx.restore();
  }

  ctx.restore();
  return crossSection;
}
