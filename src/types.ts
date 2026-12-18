import { CurveKind } from './railTiles';
import { type BranchIconKey } from './menuIcons';

// --- Core Geometry & Direction Types ---

export interface Vector {
  x: number;
  y: number;
}

export type Direction = 'e' | 'w' | 's' | 'n' | 'ne' | 'nw' | 'se' | 'sw';

export type ScaleLevel = 0.5 | 1 | 2;
export type MapMode = 'horizontal' | 'vertical';
export type DrawTool = 'draw' | 'move' | 'erase' | 'select' | 'copy';

export interface MapBounds {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

// --- Draw Graph Data Model ---

export interface DrawBlock {
  prefix?: string;
  towardEnd: 'p1' | 'p2';
}

export interface StandalonePart {
  id: string;
  pos: Vector;
  prefix?: string;
  dir: Direction;
}

export interface SegmentStubAttrs {
  erasedP1?: boolean;
  erasedP2?: boolean;
  addedP1Dirs?: Direction[];
  addedP2Dirs?: Direction[];
}

export interface CustomBranch {
  node: Vector;
  onTarget: Vector;
  offTarget: Vector;
  onOpen?: boolean;
  offOpen?: boolean;
}

export interface DrawSegment {
  id: string;
  p1: Vector;
  p2: Vector;
  curve?: 'up' | 'down';
  block?: DrawBlock;
  erasedP1?: boolean;
  erasedP2?: boolean;
  addedP1Dirs?: Direction[];
  addedP2Dirs?: Direction[];
}

export interface DrawGraph {
  segments: DrawSegment[];
  openNodes: string[];
  branches: Record<string, Direction>;
  customBranches?: CustomBranch[];
  standaloneParts: StandalonePart[];
}

export interface UndoEntry {
  code: string;
  graph: DrawGraph;
}

// --- NVS Parser & Cell Render Model ---

export type NodeAttr = {
  isOpen?: boolean;
  isBranch?: boolean;
  branchOn?: Vector;
  branchOff?: Vector;
  branchOnOpen?: boolean;
  branchOffOpen?: boolean;
  branchOnDirections?: Direction[];
  branchOffDirections?: Direction[];
  hasBlock?: 'left' | 'right';
  curve?: 'up' | 'down';
  blockPrefix?: string;
  directions?: Direction[];
};

export type PathNode = {
  pos: Vector;
  attr: NodeAttr;
};

export type RailPath = PathNode[];

export type CellState = {
  x: number;
  y: number;
  solidMask: number;
  edgeMask: number;
  offEdgeMask: number;
  curveSrcs: string[];
  curveZoneCount: number;
  branchZoneCount: number;
  isBranch: boolean;
  isOffTarget: boolean;
  isOpen: boolean;
  isEnd: boolean;
  hasErasedLine: boolean;
  isError: boolean;
  nodeTileUrl?: string;
};

export interface ParseResult {
  origin: Vector;
  paths: RailPath[];
  requestedOrigin?: { x?: number; y?: number };
  standaloneParts: StandalonePart[];
}

// --- Long-Press Context Menu Types ---

export interface BranchMenuOption {
  iconKey: BranchIconKey;
  onDir: Direction;
}

export interface CurveMenuOption {
  kind: CurveKind;
  curve: 'up' | 'down';
}

export type LongPressMenuTarget =
  | {
      type: 'branch';
      pos: Vector;
      nodeKey: string;
      currentOnDir: Direction;
      options: BranchMenuOption[];
    }
  | {
      type: 'segment-menu';
      pos: Vector;
      segId: string;
      currentCurve?: 'up' | 'down';
      currentKind?: CurveKind;
      curveOptions: CurveMenuOption[];
      canMakeStraight: boolean;
      straightMask?: 34 | 136;
      currentBlock?: DrawBlock;
    }
  | {
      type: 'corner-curve';
      pos: Vector;
      seg1Id: string;
      seg2Id: string;
      p1: Vector;
      p2: Vector;
      options: CurveMenuOption[];
    }
  | {
      type: 'standalone-part-menu';
      pos: Vector;
      partId: string;
      currentPrefix?: string;
      currentDir: Direction;
    };

// --- Constants ---

export const GRID_SIZE = 40; // 1b = 40px

export const EMPTY_GRAPH: DrawGraph = {
  segments: [],
  openNodes: [],
  branches: {},
  customBranches: [],
  standaloneParts: [],
};

export const ALL_DIRS: Direction[] = ['n', 'ne', 'e', 'se', 's', 'sw', 'w', 'nw'];
export const CLOCKWISE_DIRS: Direction[] = ALL_DIRS;

export const DIR_BITS: Record<Direction, number> = {
  n: 1,
  ne: 2,
  e: 4,
  se: 8,
  s: 16,
  sw: 32,
  w: 64,
  nw: 128,
};

export const BIT_ORDER = [1, 2, 4, 8, 16, 32, 64, 128];

export const DIR_UNIT_VECTORS: Record<Direction, Vector> = {
  e: { x: 1, y: 0 },
  w: { x: -1, y: 0 },
  n: { x: 0, y: 1 },
  s: { x: 0, y: -1 },
  ne: { x: 1, y: 1 },
  nw: { x: -1, y: 1 },
  se: { x: 1, y: -1 },
  sw: { x: -1, y: -1 },
};

export const DIR_VECTORS: Record<Direction, Vector> = {
  e: { x: 0.5, y: 0 },
  w: { x: -0.5, y: 0 },
  n: { x: 0, y: 0.5 },
  s: { x: 0, y: -0.5 },
  ne: { x: 0.5, y: 0.5 },
  nw: { x: -0.5, y: 0.5 },
  se: { x: 0.5, y: -0.5 },
  sw: { x: -0.5, y: -0.5 },
};

export const BRANCH_OPTIONS_BY_MASK: Record<number, BranchMenuOption[]> = {
  41: [
    { iconKey: '41se', onDir: 'se' },
    { iconKey: '41sw', onDir: 'sw' },
  ],
  74: [
    { iconKey: '74ne', onDir: 'ne' },
    { iconKey: '74se', onDir: 'se' },
  ],
  146: [
    { iconKey: '146ne', onDir: 'ne' },
    { iconKey: '146nw', onDir: 'nw' },
  ],
  164: [
    { iconKey: '164nw', onDir: 'nw' },
    { iconKey: '164sw', onDir: 'sw' },
  ],
};

export const BRANCH_STRAIGHT_DIR: Record<number, Direction> = {
  41: 'n',
  74: 'w',
  146: 's',
  164: 'e',
};

const BRANCH_41_EXTRA_ZONE: Vector[] = [
  { x: 0, y: -1 },
  { x: 0, y: -2 },
  { x: -1, y: -2 },
  { x: 1, y: -2 },
];

export const BRANCH_EXTRA_ZONE_BY_MASK: Record<number, Vector[]> = {
  41: BRANCH_41_EXTRA_ZONE,
  74: BRANCH_41_EXTRA_ZONE.map(({ x, y }) => ({ x: -y, y: x })),
  146: BRANCH_41_EXTRA_ZONE.map(({ x, y }) => ({ x: -x, y: -y })),
  164: BRANCH_41_EXTRA_ZONE.map(({ x, y }) => ({ x: y, y: -x })),
};

// --- Small Pure Helpers ---

let standaloneIdCounter = 0;
export function createStandalonePartId(): string {
  standaloneIdCounter += 1;
  return `sp_${standaloneIdCounter}`;
}

export function rotateDirCW(dir: Direction): Direction {
  const idx = CLOCKWISE_DIRS.indexOf(dir);
  return CLOCKWISE_DIRS[(idx + 1) % CLOCKWISE_DIRS.length];
}

export function posKey(x: number, y: number): string {
  return `${x},${y}`;
}

export function parsePosKey(key: string): Vector {
  const [x, y] = key.split(',').map(Number);
  return { x, y };
}

export function vecToDir(dx: number, dy: number): Direction | null {
  const sx = Math.sign(dx);
  const sy = Math.sign(dy);
  if (sx === 1 && sy === 0) return 'e';
  if (sx === -1 && sy === 0) return 'w';
  if (sx === 0 && sy === 1) return 'n';
  if (sx === 0 && sy === -1) return 's';
  if (sx === 1 && sy === 1) return 'ne';
  if (sx === -1 && sy === 1) return 'nw';
  if (sx === 1 && sy === -1) return 'se';
  if (sx === -1 && sy === -1) return 'sw';
  return null;
}

export function countBits(mask: number): number {
  let c = 0;
  for (const b of BIT_ORDER) {
    if ((mask & b) !== 0) c++;
  }
  return c;
}

export function dedupeDirs(dirs?: Direction[]): Direction[] | undefined {
  if (!dirs || dirs.length === 0) return undefined;
  const out: Direction[] = [];
  for (const d of dirs) {
    if (!out.includes(d)) out.push(d);
  }
  return out.length > 0 ? out : undefined;
}

export function getBlockColor(blockPrefix: string | undefined, usedPrefixes: string[]): string {
  if (blockPrefix === 'N') {
    return '#4ade80';
  }
  if (blockPrefix) {
    const prefixIndex = usedPrefixes.indexOf(blockPrefix);
    const totalUsed = usedPrefixes.length;
    if (prefixIndex !== -1) {
      const shuffledIndex = (prefixIndex * 7) % totalUsed;
      const hue = 40 + shuffledIndex * (280 / Math.max(1, totalUsed - 1));
      const saturation = 70 + (prefixIndex % 3) * 10;
      const lightness = 45 + (prefixIndex % 2) * 10;
      return `hsl(${hue}, ${saturation}%, ${lightness}%)`;
    }
  }
  return '#FFCCAA';
}

export function getCurveGeometry(p1: Vector, p2: Vector, curve: 'up' | 'down') {
  const dx = p2.x - p1.x;
  const dy = p2.y - p1.y;
  if (Math.abs(dx) !== 2 || Math.abs(dy) !== 2) return null;

  let ctrlX: number;
  let ctrlY: number;
  if (curve === 'up') {
    if (p1.y > p2.y) {
      ctrlX = p2.x;
      ctrlY = p1.y;
    } else {
      ctrlX = p1.x;
      ctrlY = p2.y;
    }
  } else {
    if (p1.y < p2.y) {
      ctrlX = p2.x;
      ctrlY = p1.y;
    } else {
      ctrlX = p1.x;
      ctrlY = p2.y;
    }
  }

  const cx = Math.round((p1.x + p2.x) / 2);
  const cy = Math.round((p1.y + p2.y) / 2);
  const ox = ctrlX - cx;
  const oy = ctrlY - cy;

  let kind: CurveKind;
  if (ox === 1 && oy === 1) kind = 'ne';
  else if (ox === -1 && oy === 1) kind = 'nw';
  else if (ox === 1 && oy === -1) kind = 'se';
  else kind = 'sw';

  const dir1 = vecToDir(ctrlX - p1.x, ctrlY - p1.y);
  const dir2 = vecToDir(ctrlX - p2.x, ctrlY - p2.y);

  const adj1 = { x: cx, y: cy + (kind === 'ne' || kind === 'nw' ? 1 : -1) };
  const adj2 = { x: cx + (kind === 'ne' || kind === 'se' ? 1 : -1), y: cy };

  return { cx, cy, ctrlX, ctrlY, kind, dir1, dir2, adj1, adj2 };
}

export function getSegmentMidpoint(seg: DrawSegment): Vector {
  if (seg.curve) {
    const cg = getCurveGeometry(seg.p1, seg.p2, seg.curve);
    if (cg) {
      return {
        x: 0.25 * seg.p1.x + 0.5 * cg.ctrlX + 0.25 * seg.p2.x,
        y: 0.25 * seg.p1.y + 0.5 * cg.ctrlY + 0.25 * seg.p2.y,
      };
    }
  }
  return {
    x: (seg.p1.x + seg.p2.x) / 2,
    y: (seg.p1.y + seg.p2.y) / 2,
  };
}

export function getCurveOptionsForSegment(p1: Vector, p2: Vector): CurveMenuOption[] {
  const dx = p2.x - p1.x;
  const dy = p2.y - p1.y;
  if (Math.abs(dx) !== 2 || Math.abs(dy) !== 2) return [];
  if (dx * dy > 0) {
    return [
      { kind: 'nw', curve: 'up' },
      { kind: 'se', curve: 'down' },
    ];
  }
  return [
    { kind: 'ne', curve: 'up' },
    { kind: 'sw', curve: 'down' },
  ];
}

export function getSegmentStubAttrs(seg: DrawSegment): SegmentStubAttrs | undefined {
  if (
    !seg.erasedP1 &&
    !seg.erasedP2 &&
    (!seg.addedP1Dirs || seg.addedP1Dirs.length === 0) &&
    (!seg.addedP2Dirs || seg.addedP2Dirs.length === 0)
  ) {
    return undefined;
  }
  return {
    ...(seg.erasedP1 ? { erasedP1: true } : {}),
    ...(seg.erasedP2 ? { erasedP2: true } : {}),
    ...(seg.addedP1Dirs && seg.addedP1Dirs.length > 0 ? { addedP1Dirs: [...seg.addedP1Dirs] } : {}),
    ...(seg.addedP2Dirs && seg.addedP2Dirs.length > 0 ? { addedP2Dirs: [...seg.addedP2Dirs] } : {}),
  };
}

export function getSegEndDir(seg: DrawSegment, end: 'p1' | 'p2'): Direction | null {
  if (seg.curve) {
    const cg = getCurveGeometry(seg.p1, seg.p2, seg.curve);
    if (cg) return end === 'p1' ? cg.dir1 : cg.dir2;
  }
  const from = end === 'p1' ? seg.p1 : seg.p2;
  const to = end === 'p1' ? seg.p2 : seg.p1;
  return vecToDir(to.x - from.x, to.y - from.y);
}

export function canonicalSegment(
  a: Vector,
  b: Vector,
  curve?: 'up' | 'down',
  block?: DrawBlock,
  stubs?: SegmentStubAttrs
): DrawSegment {
  const swap = a.x > b.x || (a.x === b.x && a.y > b.y);
  const p1 = swap ? { x: b.x, y: b.y } : { x: a.x, y: a.y };
  const p2 = swap ? { x: a.x, y: a.y } : { x: b.x, y: b.y };
  const id = `${p1.x},${p1.y}_${p2.x},${p2.y}${curve ? `_${curve}` : ''}`;
  const outBlock: DrawBlock | undefined = block
    ? {
        ...(block.prefix ? { prefix: block.prefix } : {}),
        towardEnd: swap ? (block.towardEnd === 'p1' ? 'p2' : 'p1') : block.towardEnd,
      }
    : undefined;
  const erasedP1 = stubs ? (swap ? stubs.erasedP2 : stubs.erasedP1) : undefined;
  const erasedP2 = stubs ? (swap ? stubs.erasedP1 : stubs.erasedP2) : undefined;
  const addedP1Dirs = stubs ? dedupeDirs(swap ? stubs.addedP2Dirs : stubs.addedP1Dirs) : undefined;
  const addedP2Dirs = stubs ? dedupeDirs(swap ? stubs.addedP1Dirs : stubs.addedP2Dirs) : undefined;
  return {
    id,
    p1,
    p2,
    ...(curve ? { curve } : {}),
    ...(outBlock ? { block: outBlock } : {}),
    ...(erasedP1 ? { erasedP1: true } : {}),
    ...(erasedP2 ? { erasedP2: true } : {}),
    ...(addedP1Dirs ? { addedP1Dirs } : {}),
    ...(addedP2Dirs ? { addedP2Dirs } : {}),
  };
}

export function cloneGraph(graph: DrawGraph): DrawGraph {
  return {
    segments: graph.segments.map((s) => ({
      id: s.id,
      p1: { x: s.p1.x, y: s.p1.y },
      p2: { x: s.p2.x, y: s.p2.y },
      ...(s.curve ? { curve: s.curve } : {}),
      ...(s.block
        ? {
            block: {
              ...(s.block.prefix ? { prefix: s.block.prefix } : {}),
              towardEnd: s.block.towardEnd,
            },
          }
        : {}),
      ...(s.erasedP1 ? { erasedP1: true } : {}),
      ...(s.erasedP2 ? { erasedP2: true } : {}),
      ...(s.addedP1Dirs && s.addedP1Dirs.length > 0 ? { addedP1Dirs: [...s.addedP1Dirs] } : {}),
      ...(s.addedP2Dirs && s.addedP2Dirs.length > 0 ? { addedP2Dirs: [...s.addedP2Dirs] } : {}),
    })),
    openNodes: [...graph.openNodes],
    branches: { ...graph.branches },
    customBranches: (graph.customBranches || []).map((cb) => ({
      node: { x: cb.node.x, y: cb.node.y },
      onTarget: { x: cb.onTarget.x, y: cb.onTarget.y },
      offTarget: { x: cb.offTarget.x, y: cb.offTarget.y },
      ...(cb.onOpen ? { onOpen: true } : {}),
      ...(cb.offOpen ? { offOpen: true } : {}),
    })),
    standaloneParts: (graph.standaloneParts || []).map((p) => ({
      id: p.id,
      pos: { x: p.pos.x, y: p.pos.y },
      ...(p.prefix ? { prefix: p.prefix } : {}),
      dir: p.dir,
    })),
  };
}
