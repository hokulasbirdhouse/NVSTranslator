import { ATLAS_PALETTE_WORDS, BRANCH_MASKS, CurveKind, NORMAL_NODE_TILES } from './railTiles';
import { ICON_SHEET_BIAS, type BranchIconKey } from './menuIcons';

export interface Vector {
  x: number;
  y: number;
}

export type Direction = 'e' | 'w' | 's' | 'n' | 'ne' | 'nw' | 'se' | 'sw';

export const CLOCKWISE_DIRS: Direction[] = ['n', 'ne', 'e', 'se', 's', 'sw', 'w', 'nw'];

export function rotateDirCW(dir: Direction): Direction {
  const idx = CLOCKWISE_DIRS.indexOf(dir);
  return CLOCKWISE_DIRS[(idx + 1) % CLOCKWISE_DIRS.length];
}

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

export interface MapBounds {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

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

const DIR_BITS: Record<Direction, number> = {
  n: 1,
  ne: 2,
  e: 4,
  se: 8,
  s: 16,
  sw: 32,
  w: 64,
  nw: 128,
};

const DIR_UNIT_VECTORS: Record<Direction, Vector> = {
  e: { x: 1, y: 0 },
  w: { x: -1, y: 0 },
  n: { x: 0, y: 1 },
  s: { x: 0, y: -1 },
  ne: { x: 1, y: 1 },
  nw: { x: -1, y: 1 },
  se: { x: 1, y: -1 },
  sw: { x: -1, y: -1 },
};

let standaloneIdCounter = 0;
export function createStandalonePartId(): string {
  standaloneIdCounter += 1;
  return `sp_${standaloneIdCounter}`;
}

const BIT_ORDER = [1, 2, 4, 8, 16, 32, 64, 128];

const BRANCH_OPTIONS_BY_MASK: Record<number, BranchMenuOption[]> = {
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

const BRANCH_STRAIGHT_DIR: Record<number, Direction> = {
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

function dedupeDirs(dirs?: Direction[]): Direction[] | undefined {
  if (!dirs || dirs.length === 0) return undefined;
  const out: Direction[] = [];
  for (const d of dirs) {
    if (!out.includes(d)) out.push(d);
  }
  return out.length > 0 ? out : undefined;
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

export const EMPTY_GRAPH: DrawGraph = {
  segments: [],
  openNodes: [],
  branches: {},
  customBranches: [],
  standaloneParts: [],
};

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

function countBits(mask: number): number {
  let c = 0;
  for (const b of BIT_ORDER) {
    if ((mask & b) !== 0) c++;
  }
  return c;
}

export function computeNodeMasks(segments: DrawSegment[]): Map<string, number> {
  const masks = new Map<string, number>();
  const addBit = (x: number, y: number, dir: Direction | null) => {
    if (!dir) return;
    const k = posKey(x, y);
    masks.set(k, (masks.get(k) || 0) | DIR_BITS[dir]);
  };
  for (const seg of segments) {
    if (seg.curve) {
      const cg = getCurveGeometry(seg.p1, seg.p2, seg.curve);
      if (cg) {
        addBit(seg.p1.x, seg.p1.y, cg.dir1);
        addBit(seg.p2.x, seg.p2.y, cg.dir2);
      }
    } else {
      const d1 = vecToDir(seg.p2.x - seg.p1.x, seg.p2.y - seg.p1.y);
      const d2 = vecToDir(seg.p1.x - seg.p2.x, seg.p1.y - seg.p2.y);
      addBit(seg.p1.x, seg.p1.y, d1);
      addBit(seg.p2.x, seg.p2.y, d2);
    }
  }
  return masks;
}

export function isBranchDiagonalLeg(
  seg: DrawSegment,
  branches: Record<string, Direction>,
  masks: Map<string, number>
): boolean {
  if (seg.curve) return false;
  const k1 = posKey(seg.p1.x, seg.p1.y);
  if (branches[k1]) {
    const d1 = vecToDir(seg.p2.x - seg.p1.x, seg.p2.y - seg.p1.y);
    const m1 = masks.get(k1) || 0;
    if (d1 && d1 !== BRANCH_STRAIGHT_DIR[m1]) return true;
  }
  const k2 = posKey(seg.p2.x, seg.p2.y);
  if (branches[k2]) {
    const d2 = vecToDir(seg.p1.x - seg.p2.x, seg.p1.y - seg.p2.y);
    const m2 = masks.get(k2) || 0;
    if (d2 && d2 !== BRANCH_STRAIGHT_DIR[m2]) return true;
  }
  return false;
}

function computeIncidentCounts(segments: DrawSegment[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const s of segments) {
    const k1 = posKey(s.p1.x, s.p1.y);
    const k2 = posKey(s.p2.x, s.p2.y);
    counts.set(k1, (counts.get(k1) || 0) + 1);
    counts.set(k2, (counts.get(k2) || 0) + 1);
  }
  return counts;
}

function findBranchLegSegments(
  segments: DrawSegment[],
  start: Vector,
  target: Vector
): DrawSegment[] | null {
  if (start.x === target.x && start.y === target.y) return null;
  const direct = segments.find(
    (s) =>
      !s.curve &&
      ((s.p1.x === start.x && s.p1.y === start.y && s.p2.x === target.x && s.p2.y === target.y) ||
        (s.p2.x === start.x && s.p2.y === start.y && s.p1.x === target.x && s.p1.y === target.y))
  );
  if (direct) return [direct];

  const dx = target.x - start.x;
  const dy = target.y - start.y;
  const adx = Math.abs(dx);
  const ady = Math.abs(dy);
  if (!((adx === ady || adx === 0 || ady === 0) && adx % 2 === 0 && ady % 2 === 0)) {
    return null;
  }
  const steps = Math.max(adx, ady) / 2;
  if (steps <= 0) return null;
  const sx = dx / steps;
  const sy = dy / steps;
  const collected: DrawSegment[] = [];
  let cur = start;
  for (let i = 0; i < steps; i++) {
    const next = { x: cur.x + sx, y: cur.y + sy };
    const seg = segments.find(
      (s) =>
        !s.curve &&
        ((s.p1.x === cur.x && s.p1.y === cur.y && s.p2.x === next.x && s.p2.y === next.y) ||
          (s.p2.x === cur.x && s.p2.y === cur.y && s.p1.x === next.x && s.p1.y === next.y))
    );
    if (!seg) return null;
    collected.push(seg);
    cur = next;
  }
  return collected;
}

export function sanitizeGraph(graph: DrawGraph): DrawGraph {
  const segMap = new Map<string, DrawSegment>();
  for (const s of graph.segments) {
    const cs = canonicalSegment(s.p1, s.p2, s.curve, s.block, getSegmentStubAttrs(s));
    const prev = segMap.get(cs.id);
    if (prev) {
      const mergedAddedP1 = dedupeDirs([...(prev.addedP1Dirs || []), ...(cs.addedP1Dirs || [])]);
      const mergedAddedP2 = dedupeDirs([...(prev.addedP2Dirs || []), ...(cs.addedP2Dirs || [])]);
      segMap.set(cs.id, {
        ...prev,
        ...cs,
        block: cs.block || prev.block,
        ...(prev.erasedP1 || cs.erasedP1 ? { erasedP1: true } : {}),
        ...(prev.erasedP2 || cs.erasedP2 ? { erasedP2: true } : {}),
        ...(mergedAddedP1 ? { addedP1Dirs: mergedAddedP1 } : {}),
        ...(mergedAddedP2 ? { addedP2Dirs: mergedAddedP2 } : {}),
      });
    } else {
      segMap.set(cs.id, cs);
    }
  }
  const rawSegments = Array.from(segMap.values());
  const masks = computeNodeMasks(rawSegments);
  const incidentCounts = computeIncidentCounts(rawSegments);

  const branches: Record<string, Direction> = {};
  masks.forEach((mask, key) => {
    if (BRANCH_MASKS.has(mask) && (incidentCounts.get(key) || 0) === 3) {
      const opts = BRANCH_OPTIONS_BY_MASK[mask];
      const existing = graph.branches[key];
      if (existing && opts.some((o) => o.onDir === existing)) {
        branches[key] = existing;
      } else {
        branches[key] = opts[0].onDir;
      }
    }
  });

  const customBranches: CustomBranch[] = [];
  const customBranchNodes = new Set<string>();
  const customBranchMap = new Map<string, CustomBranch>();
  for (const cb of graph.customBranches || []) {
    const bKey = posKey(cb.node.x, cb.node.y);
    if (branches[bKey] || customBranchMap.has(bKey)) continue;
    const onLegs = findBranchLegSegments(rawSegments, cb.node, cb.onTarget);
    const offLegs = findBranchLegSegments(rawSegments, cb.node, cb.offTarget);
    if (!onLegs || !offLegs) continue;
    const onKey = posKey(cb.onTarget.x, cb.onTarget.y);
    const offKey = posKey(cb.offTarget.x, cb.offTarget.y);
    const kept: CustomBranch = {
      node: { x: cb.node.x, y: cb.node.y },
      onTarget: { x: cb.onTarget.x, y: cb.onTarget.y },
      offTarget: { x: cb.offTarget.x, y: cb.offTarget.y },
      ...(cb.onOpen && (incidentCounts.get(onKey) || 0) === 1 ? { onOpen: true } : {}),
      ...(cb.offOpen && (incidentCounts.get(offKey) || 0) === 1 ? { offOpen: true } : {}),
    };
    customBranches.push(kept);
    customBranchNodes.add(bKey);
    customBranchMap.set(bKey, kept);
  }

  // Branch diagonal legs cannot hold a block in NVS; added half-cell stubs only allowed on degree-1 non-branch endpoints
  const segments = rawSegments.map((s) => {
    const stripBlock = Boolean(s.block && isBranchDiagonalLeg(s, branches, masks));
    const k1 = posKey(s.p1.x, s.p1.y);
    const k2 = posKey(s.p2.x, s.p2.y);
    const allowAddedP1 =
      (incidentCounts.get(k1) || 0) === 1 && !branches[k1] && !customBranchNodes.has(k1);
    const allowAddedP2 =
      (incidentCounts.get(k2) || 0) === 1 && !branches[k2] && !customBranchNodes.has(k2);
    const nextAddedP1 = allowAddedP1 ? dedupeDirs(s.addedP1Dirs) : undefined;
    const nextAddedP2 = allowAddedP2 ? dedupeDirs(s.addedP2Dirs) : undefined;

    if (
      !stripBlock &&
      nextAddedP1?.length === s.addedP1Dirs?.length &&
      nextAddedP2?.length === s.addedP2Dirs?.length &&
      (nextAddedP1 !== undefined) === (s.addedP1Dirs !== undefined) &&
      (nextAddedP2 !== undefined) === (s.addedP2Dirs !== undefined)
    ) {
      return s;
    }

    return canonicalSegment(
      s.p1,
      s.p2,
      s.curve,
      stripBlock ? undefined : s.block,
      {
        ...(s.erasedP1 ? { erasedP1: true } : {}),
        ...(s.erasedP2 ? { erasedP2: true } : {}),
        ...(nextAddedP1 ? { addedP1Dirs: nextAddedP1 } : {}),
        ...(nextAddedP2 ? { addedP2Dirs: nextAddedP2 } : {}),
      }
    );
  });

  const openSet = new Set<string>();
  for (const key of graph.openNodes) {
    if ((incidentCounts.get(key) || 0) === 1 && !branches[key] && !customBranchNodes.has(key)) {
      openSet.add(key);
    }
  }

  const seenPartIds = new Set<string>();
  const standaloneParts: StandalonePart[] = [];
  for (const part of graph.standaloneParts || []) {
    let id = part.id;
    if (!id || seenPartIds.has(id)) {
      id = createStandalonePartId();
    }
    seenPartIds.add(id);
    standaloneParts.push({
      id,
      pos: { x: part.pos.x, y: part.pos.y },
      ...(part.prefix ? { prefix: part.prefix } : {}),
      dir: part.dir,
    });
  }

  return {
    segments,
    openNodes: Array.from(openSet).sort(),
    branches,
    customBranches,
    standaloneParts,
  };
}

export function stripBugFeaturesFromGraph(graph: DrawGraph): DrawGraph {
  return sanitizeGraph({
    ...graph,
    segments: graph.segments.map((s) => canonicalSegment(s.p1, s.p2, s.curve, s.block)),
    standaloneParts: [],
  });
}

export interface ValidateOptions {
  bugRailEnabled?: boolean;
  boundsCheckSegIds?: Set<string>;
  focusSegIds?: Set<string>;
}

export function validateGraph(
  graph: DrawGraph,
  bounds: MapBounds,
  options: ValidateOptions = {}
): boolean {
  const { bugRailEnabled = false, boundsCheckSegIds, focusSegIds } = options;
  const hasFocus = Boolean(focusSegIds && focusSegIds.size > 0);
  const masks = computeNodeMasks(graph.segments);
  const occupiedNodeKeys = new Set<string>();
  const focusNodeKeys = new Set<string>();

  if (hasFocus && focusSegIds) {
    for (const seg of graph.segments) {
      if (focusSegIds.has(seg.id)) {
        focusNodeKeys.add(posKey(seg.p1.x, seg.p1.y));
        focusNodeKeys.add(posKey(seg.p2.x, seg.p2.y));
      }
    }
  }

  for (const seg of graph.segments) {
    if (!boundsCheckSegIds || boundsCheckSegIds.has(seg.id)) {
      if (
        seg.p1.x < bounds.minX ||
        seg.p1.x > bounds.maxX ||
        seg.p1.y < bounds.minY ||
        seg.p1.y > bounds.maxY ||
        seg.p2.x < bounds.minX ||
        seg.p2.x > bounds.maxX ||
        seg.p2.y < bounds.minY ||
        seg.p2.y > bounds.maxY
      ) {
        return false;
      }
    }

    if (!hasFocus || focusSegIds!.has(seg.id)) {
      const dx = Math.abs(seg.p2.x - seg.p1.x);
      const dy = Math.abs(seg.p2.y - seg.p1.y);
      if (dx === 0 && dy === 0) return false;
      if ((dx !== 0 && dx !== 2) || (dy !== 0 && dy !== 2)) return false;
      if (seg.curve && (dx !== 2 || dy !== 2)) return false;
    }

    occupiedNodeKeys.add(posKey(seg.p1.x, seg.p1.y));
    occupiedNodeKeys.add(posKey(seg.p2.x, seg.p2.y));
  }

  if (bugRailEnabled) {
    return true;
  }

  for (const [key, mask] of masks) {
    if (hasFocus && !focusNodeKeys.has(key)) continue;
    const bc = countBits(mask);
    if (bc === 0) continue;
    if (bc === 3) {
      if (!BRANCH_MASKS.has(mask)) return false;
    } else if (bc > 3 || !NORMAL_NODE_TILES[mask]) {
      return false;
    }
  }

  const focusCurveZoneCells = new Set<string>();
  const otherCurveZoneCells = new Set<string>();
  const focusBranchZoneCells = new Set<string>();
  const otherBranchZoneCells = new Set<string>();
  const focusMidpoints = new Set<string>();
  const otherMidpoints = new Set<string>();
  const focusSlashCorners = new Set<string>();
  const otherSlashCorners = new Set<string>();
  const focusBackslashCorners = new Set<string>();
  const otherBackslashCorners = new Set<string>();

  if (hasFocus) {
    for (const key of Object.keys(graph.branches)) {
      if (focusNodeKeys.has(key)) continue;
      const mask = masks.get(key) || 0;
      const offsets = BRANCH_EXTRA_ZONE_BY_MASK[mask];
      if (!offsets) continue;
      const bPos = parsePosKey(key);
      for (const off of offsets) {
        otherBranchZoneCells.add(posKey(bPos.x + off.x, bPos.y + off.y));
      }
    }

    for (const nk of focusNodeKeys) {
      if (otherBranchZoneCells.has(nk)) return false;
    }
  }

  for (const key of Object.keys(graph.branches)) {
    if (hasFocus && !focusNodeKeys.has(key)) continue;
    const mask = masks.get(key) || 0;
    const offsets = BRANCH_EXTRA_ZONE_BY_MASK[mask];
    if (!offsets) continue;
    const bPos = parsePosKey(key);
    for (const off of offsets) {
      const zk = posKey(bPos.x + off.x, bPos.y + off.y);
      if (
        focusBranchZoneCells.has(zk) ||
        otherBranchZoneCells.has(zk) ||
        occupiedNodeKeys.has(zk)
      ) {
        return false;
      }
      focusBranchZoneCells.add(zk);
    }
  }

  const getBranchLegRole = (seg: DrawSegment): 'solid' | 'off' | 'conflict' => {
    let hasOn = false;
    let hasOff = false;
    if (!seg.curve) {
      const k1 = posKey(seg.p1.x, seg.p1.y);
      const b1 = graph.branches[k1];
      if (b1) {
        const d1 = vecToDir(seg.p2.x - seg.p1.x, seg.p2.y - seg.p1.y);
        const m1 = masks.get(k1) || 0;
        if (d1 && d1 !== BRANCH_STRAIGHT_DIR[m1]) {
          if (d1 === b1) hasOn = true;
          else hasOff = true;
        }
      }
      const k2 = posKey(seg.p2.x, seg.p2.y);
      const b2 = graph.branches[k2];
      if (b2) {
        const d2 = vecToDir(seg.p1.x - seg.p2.x, seg.p1.y - seg.p2.y);
        const m2 = masks.get(k2) || 0;
        if (d2 && d2 !== BRANCH_STRAIGHT_DIR[m2]) {
          if (d2 === b2) hasOn = true;
          else hasOff = true;
        }
      }
    }
    if (hasOn && hasOff) return 'conflict';
    return hasOff ? 'off' : 'solid';
  };

  for (const seg of graph.segments) {
    const k1 = posKey(seg.p1.x, seg.p1.y);
    const k2 = posKey(seg.p2.x, seg.p2.y);
    const isFocusedSeg = !hasFocus || focusSegIds!.has(seg.id);
    const segTouchesFocusNode =
      isFocusedSeg || focusNodeKeys.has(k1) || focusNodeKeys.has(k2);

    if (segTouchesFocusNode && graph.branches[k1] && graph.branches[k2]) {
      return false;
    }

    if (seg.curve) {
      const cg = getCurveGeometry(seg.p1, seg.p2, seg.curve);
      if (!cg) {
        if (isFocusedSeg) return false;
        continue;
      }
      const zone = [
        posKey(cg.cx, cg.cy),
        posKey(cg.adj1.x, cg.adj1.y),
        posKey(cg.adj2.x, cg.adj2.y),
        posKey(cg.ctrlX, cg.ctrlY),
      ];
      if (isFocusedSeg) {
        for (const zk of zone) {
          if (
            focusCurveZoneCells.has(zk) ||
            occupiedNodeKeys.has(zk) ||
            focusBranchZoneCells.has(zk) ||
            otherBranchZoneCells.has(zk)
          ) {
            return false;
          }
          focusCurveZoneCells.add(zk);
        }
      } else {
        for (const zk of zone) {
          otherCurveZoneCells.add(zk);
        }
      }
    } else {
      const role = getBranchLegRole(seg);
      if (role === 'conflict' && segTouchesFocusNode) return false;

      const mx = (seg.p1.x + seg.p2.x) / 2;
      const my = (seg.p1.y + seg.p2.y) / 2;
      const mk = posKey(mx, my);
      if (isFocusedSeg) {
        if (focusMidpoints.has(mk)) return false;
        focusMidpoints.add(mk);
      } else {
        otherMidpoints.add(mk);
      }

      const dx = seg.p2.x - seg.p1.x;
      const dy = seg.p2.y - seg.p1.y;
      if (dx !== 0 && dy !== 0) {
        const minX = Math.min(seg.p1.x, seg.p2.x);
        const minY = Math.min(seg.p1.y, seg.p2.y);
        if (dx * dy > 0) {
          const c1 = posKey(minX, minY);
          const c2 = posKey(minX + 1, minY + 1);
          if (isFocusedSeg) {
            focusSlashCorners.add(c1);
            focusSlashCorners.add(c2);
          } else {
            otherSlashCorners.add(c1);
            otherSlashCorners.add(c2);
          }
        } else {
          const c1 = posKey(minX, minY + 1);
          const c2 = posKey(minX + 1, minY);
          if (isFocusedSeg) {
            focusBackslashCorners.add(c1);
            focusBackslashCorners.add(c2);
          } else {
            otherBackslashCorners.add(c1);
            otherBackslashCorners.add(c2);
          }
        }
      }
    }
  }

  for (const zk of focusCurveZoneCells) {
    if (otherCurveZoneCells.has(zk)) return false;
  }
  if (hasFocus) {
    for (const nk of focusNodeKeys) {
      if (otherCurveZoneCells.has(nk)) return false;
    }
    for (const bzk of focusBranchZoneCells) {
      if (otherCurveZoneCells.has(bzk)) return false;
    }
  }

  for (const mk of focusMidpoints) {
    if (
      otherMidpoints.has(mk) ||
      focusCurveZoneCells.has(mk) ||
      otherCurveZoneCells.has(mk) ||
      occupiedNodeKeys.has(mk) ||
      focusBranchZoneCells.has(mk) ||
      otherBranchZoneCells.has(mk)
    ) {
      return false;
    }
  }
  if (hasFocus) {
    for (const mk of otherMidpoints) {
      if (
        focusCurveZoneCells.has(mk) ||
        focusNodeKeys.has(mk) ||
        focusBranchZoneCells.has(mk)
      ) {
        return false;
      }
    }
  }

  for (const ck of focusSlashCorners) {
    if (focusBackslashCorners.has(ck) || otherBackslashCorners.has(ck)) {
      return false;
    }
  }
  for (const ck of focusBackslashCorners) {
    if (otherSlashCorners.has(ck)) {
      return false;
    }
  }

  return true;
}

function getSegEndStubDirs(seg: DrawSegment, end: 'p1' | 'p2'): Direction[] {
  const dirs: Direction[] = [];
  const erased = end === 'p1' ? seg.erasedP1 : seg.erasedP2;
  if (erased) {
    const d = getSegEndDir(seg, end);
    if (d) dirs.push(d);
  }
  const added = end === 'p1' ? seg.addedP1Dirs : seg.addedP2Dirs;
  if (added) {
    for (const d of added) {
      if (!dirs.includes(d)) dirs.push(d);
    }
  }
  return dirs;
}

function getSegEndSideAt(seg: DrawSegment, pos: Vector): 'p1' | 'p2' {
  return seg.p1.x === pos.x && seg.p1.y === pos.y ? 'p1' : 'p2';
}

export function graphToNVS(graph: DrawGraph): string {
  const clean = sanitizeGraph(graph);
  const standaloneSuffix =
    clean.standaloneParts.length > 0
      ? '/' +
        clean.standaloneParts
          .map((p) => `(${p.pos.x},${p.pos.y})${p.prefix || ''}${p.dir}`)
          .join(',')
      : '';
  if (clean.segments.length === 0) return standaloneSuffix;

  const masks = computeNodeMasks(clean.segments);
  const incidentCounts = computeIncidentCounts(clean.segments);
  const openSet = new Set(clean.openNodes);
  const customBranchNodes = new Set<string>(
    (clean.customBranches || []).map((cb) => posKey(cb.node.x, cb.node.y))
  );

  // Identify branch legs (owned by b[...]) vs mainSegments
  const branchSegIds = new Set<string>();
  type BranchEmit = {
    nodePos: Vector;
    onVec: Vector;
    offVec: Vector;
    onOpen: boolean;
    offOpen: boolean;
    onDirs: Direction[];
    offDirs: Direction[];
    nodeDirs: Direction[];
  };
  const branchEmitMap = new Map<string, BranchEmit>();

  Object.entries(clean.branches).forEach(([nodeKey, onDir]) => {
    const mask = masks.get(nodeKey) || 0;
    const opts = BRANCH_OPTIONS_BY_MASK[mask];
    if (!opts) return;
    const offOpt = opts.find((o) => o.onDir !== onDir);
    if (!offOpt) return;
    const offDir = offOpt.onDir;
    const nodePos = parsePosKey(nodeKey);

    let onSeg: DrawSegment | undefined;
    let offSeg: DrawSegment | undefined;

    for (const seg of clean.segments) {
      if (seg.curve) continue;
      let other: Vector | null = null;
      if (seg.p1.x === nodePos.x && seg.p1.y === nodePos.y) other = seg.p2;
      else if (seg.p2.x === nodePos.x && seg.p2.y === nodePos.y) other = seg.p1;
      if (!other) continue;
      const d = vecToDir(other.x - nodePos.x, other.y - nodePos.y);
      if (d === onDir) onSeg = seg;
      else if (d === offDir) offSeg = seg;
    }

    if (!onSeg || !offSeg) return;
    branchSegIds.add(onSeg.id);
    branchSegIds.add(offSeg.id);

    const onNodeSide = getSegEndSideAt(onSeg, nodePos);
    const onTargetSide = onNodeSide === 'p1' ? 'p2' : 'p1';
    const onTarget = onSeg[onTargetSide];
    const offNodeSide = getSegEndSideAt(offSeg, nodePos);
    const offTargetSide = offNodeSide === 'p1' ? 'p2' : 'p1';
    const offTarget = offSeg[offTargetSide];

    const onKey = posKey(onTarget.x, onTarget.y);
    const offKey = posKey(offTarget.x, offTarget.y);
    const nodeDirs = dedupeDirs([
      ...getSegEndStubDirs(onSeg, onNodeSide),
      ...getSegEndStubDirs(offSeg, offNodeSide),
    ]) || [];
    const onDirs =
      (incidentCounts.get(onKey) || 0) === 1 ? getSegEndStubDirs(onSeg, onTargetSide) : [];
    const offDirs =
      (incidentCounts.get(offKey) || 0) === 1 ? getSegEndStubDirs(offSeg, offTargetSide) : [];

    branchEmitMap.set(nodeKey, {
      nodePos,
      onVec: { x: onTarget.x - nodePos.x, y: onTarget.y - nodePos.y },
      offVec: { x: offTarget.x - nodePos.x, y: offTarget.y - nodePos.y },
      onOpen: openSet.has(onKey),
      offOpen: openSet.has(offKey),
      onDirs,
      offDirs,
      nodeDirs,
    });
  });

  // Also reserve custom invalid b[...] legs entered from NVS code
  for (const cb of clean.customBranches || []) {
    const bKey = posKey(cb.node.x, cb.node.y);
    if (branchEmitMap.has(bKey)) continue;
    const onLegs = findBranchLegSegments(clean.segments, cb.node, cb.onTarget);
    const offLegs = findBranchLegSegments(clean.segments, cb.node, cb.offTarget);
    if (!onLegs || !offLegs) continue;
    if (
      onLegs.some((s) => branchSegIds.has(s.id)) ||
      offLegs.some((s) => branchSegIds.has(s.id))
    ) {
      continue;
    }
    onLegs.forEach((s) => branchSegIds.add(s.id));
    offLegs.forEach((s) => branchSegIds.add(s.id));

    const firstOn = onLegs[0];
    const lastOn = onLegs[onLegs.length - 1];
    const firstOff = offLegs[0];
    const lastOff = offLegs[offLegs.length - 1];

    const onKey = posKey(cb.onTarget.x, cb.onTarget.y);
    const offKey = posKey(cb.offTarget.x, cb.offTarget.y);
    const nodeDirs = dedupeDirs([
      ...getSegEndStubDirs(firstOn, getSegEndSideAt(firstOn, cb.node)),
      ...getSegEndStubDirs(firstOff, getSegEndSideAt(firstOff, cb.node)),
    ]) || [];
    const onDirs =
      (incidentCounts.get(onKey) || 0) === 1
        ? getSegEndStubDirs(lastOn, getSegEndSideAt(lastOn, cb.onTarget))
        : [];
    const offDirs =
      (incidentCounts.get(offKey) || 0) === 1
        ? getSegEndStubDirs(lastOff, getSegEndSideAt(lastOff, cb.offTarget))
        : [];

    branchEmitMap.set(bKey, {
      nodePos: cb.node,
      onVec: { x: cb.onTarget.x - cb.node.x, y: cb.onTarget.y - cb.node.y },
      offVec: { x: cb.offTarget.x - cb.node.x, y: cb.offTarget.y - cb.node.y },
      onOpen: Boolean(cb.onOpen || openSet.has(onKey)),
      offOpen: Boolean(cb.offOpen || openSet.has(offKey)),
      onDirs,
      offDirs,
      nodeDirs,
    });
  }

  const mainSegs = clean.segments.filter((s) => !branchSegIds.has(s.id));

  const adj = new Map<string, DrawSegment[]>();
  const deg = new Map<string, number>();
  for (const s of mainSegs) {
    const k1 = posKey(s.p1.x, s.p1.y);
    const k2 = posKey(s.p2.x, s.p2.y);
    if (!adj.has(k1)) adj.set(k1, []);
    if (!adj.has(k2)) adj.set(k2, []);
    adj.get(k1)!.push(s);
    adj.get(k2)!.push(s);
    deg.set(k1, (deg.get(k1) || 0) + 1);
    deg.set(k2, (deg.get(k2) || 0) + 1);
  }

  const visitedSegs = new Set<string>();
  const emittedBranchKeys = new Set<string>();

  type WalkStep = {
    seg: DrawSegment;
    from: Vector;
    to: Vector;
    fromSide: 'p1' | 'p2';
    toSide: 'p1' | 'p2';
    curve?: 'up' | 'down';
    block?: DrawBlock;
  };
  type WalkPath = {
    start: Vector;
    steps: WalkStep[];
  };

  const walks: WalkPath[] = [];

  const sortedNodes = Array.from(adj.keys()).sort((a, b) => {
    const da = deg.get(a) || 0;
    const db = deg.get(b) || 0;
    const oddA = da % 2 === 1 ? 0 : 1;
    const oddB = db % 2 === 1 ? 0 : 1;
    if (oddA !== oddB) return oddA - oddB;
    const pa = parsePosKey(a);
    const pb = parsePosKey(b);
    if (pa.x !== pb.x) return pa.x - pb.x;
    return pa.y - pb.y;
  });

  const findUnusedEdge = (nodeKey: string, prevVec: Vector | null): DrawSegment | undefined => {
    const list = adj.get(nodeKey) || [];
    const cur = parsePosKey(nodeKey);
    let fallback: DrawSegment | undefined;
    for (const seg of list) {
      if (visitedSegs.has(seg.id)) continue;
      if (!fallback) fallback = seg;
      if (prevVec && !seg.curve) {
        const other =
          seg.p1.x === cur.x && seg.p1.y === cur.y ? seg.p2 : seg.p1;
        if (other.x - cur.x === prevVec.x && other.y - cur.y === prevVec.y) {
          return seg;
        }
      }
    }
    return fallback;
  };

  for (const startKey of sortedNodes) {
    while (true) {
      const firstSeg = findUnusedEdge(startKey, null);
      if (!firstSeg) break;

      const startPos = parsePosKey(startKey);
      const steps: WalkStep[] = [];
      let curKey = startKey;
      let curPos = startPos;
      let prevVec: Vector | null = null;
      let nextSeg: DrawSegment | undefined = firstSeg;

      while (nextSeg) {
        visitedSegs.add(nextSeg.id);
        const fromSide: 'p1' | 'p2' =
          nextSeg.p1.x === curPos.x && nextSeg.p1.y === curPos.y ? 'p1' : 'p2';
        const toSide: 'p1' | 'p2' = fromSide === 'p1' ? 'p2' : 'p1';
        const other = nextSeg[toSide];
        steps.push({
          seg: nextSeg,
          from: { x: curPos.x, y: curPos.y },
          to: other,
          fromSide,
          toSide,
          curve: nextSeg.curve,
          block: nextSeg.block,
        });
        prevVec = nextSeg.curve
          ? null
          : { x: other.x - curPos.x, y: other.y - curPos.y };
        curPos = other;
        curKey = posKey(curPos.x, curPos.y);
        nextSeg = findUnusedEdge(curKey, prevVec);
      }

      walks.push({ start: startPos, steps });
    }
  }

  branchEmitMap.forEach((be) => {
    const inWalks = walks.some(
      (w) =>
        (w.start.x === be.nodePos.x && w.start.y === be.nodePos.y) ||
        w.steps.some((st) => st.to.x === be.nodePos.x && st.to.y === be.nodePos.y)
    );
    if (!inWalks) {
      walks.push({ start: be.nodePos, steps: [] });
    }
  });

  if (walks.length === 0) return standaloneSuffix;

  const formatBranch = (key: string): string => {
    if (emittedBranchKeys.has(key)) return '';
    const be = branchEmitMap.get(key);
    if (!be) return '';
    emittedBranchKeys.add(key);
    const onStr = `(${be.onVec.x},${be.onVec.y})${be.onOpen ? '*' : ''}${be.onDirs.join('')}`;
    const offStr = `(${be.offVec.x},${be.offVec.y})${be.offOpen ? '*' : ''}${be.offDirs.join('')}`;
    return `b[${onStr}${offStr}]${be.nodeDirs.join('')}`;
  };

  const formatBlock = (step: WalkStep): string => {
    if (!step.block) return '';
    const pointsForward = step.block.towardEnd === step.toSide;
    const arrow = pointsForward ? '→' : '←';
    return `${step.block.prefix || ''}${arrow}`;
  };

  // Emit non-branch erased stubs attached to branch target endpoints if they connect into a walk as well
  const extraEndDirs = (endStep: WalkStep | undefined, nextStep: WalkStep | undefined): string => {
    const out: Direction[] = [];
    if (endStep) {
      for (const d of getSegEndStubDirs(endStep.seg, endStep.toSide)) {
        if (!out.includes(d)) out.push(d);
      }
    }
    if (nextStep) {
      for (const d of getSegEndStubDirs(nextStep.seg, nextStep.fromSide)) {
        if (!out.includes(d)) out.push(d);
      }
    }
    return out.join('');
  };

  const origin = walks[0].start;
  let lastEnd = origin;
  const pathStrings: string[] = [];

  for (let wi = 0; wi < walks.length; wi++) {
    const w = walks[wi];
    const startKey = posKey(w.start.x, w.start.y);
    let str = `(${w.start.x - lastEnd.x},${w.start.y - lastEnd.y})`;
    if (
      openSet.has(startKey) &&
      (incidentCounts.get(startKey) || 0) <= 1 &&
      !branchEmitMap.has(startKey) &&
      !customBranchNodes.has(startKey)
    ) {
      str += '*';
    }
    if (w.steps.length > 0) {
      str += getSegEndStubDirs(w.steps[0].seg, w.steps[0].fromSide).join('');
    }
    str += formatBranch(startKey);

    let prev = w.start;
    let i = 0;
    while (i < w.steps.length) {
      const step = w.steps[i];
      if (step.curve || step.block) {
        str += formatBlock(step);
        if (step.curve) {
          str += step.curve === 'up' ? '^' : '_';
        }
        str += `(${step.to.x - prev.x},${step.to.y - prev.y})`;
        const endKey = posKey(step.to.x, step.to.y);
        const isLast = i === w.steps.length - 1;
        if (
          isLast &&
          openSet.has(endKey) &&
          (incidentCounts.get(endKey) || 0) <= 1 &&
          !branchEmitMap.has(endKey) &&
          !customBranchNodes.has(endKey)
        ) {
          str += '*';
        }
        str += extraEndDirs(step, w.steps[i + 1]);
        str += formatBranch(endKey);
        prev = step.to;
        i++;
      } else {
        const vx = step.to.x - prev.x;
        const vy = step.to.y - prev.y;
        let runEnd = step.to;
        let j = i + 1;
        while (j < w.steps.length) {
          const curEndKey = posKey(runEnd.x, runEnd.y);
          if (branchEmitMap.has(curEndKey) || openSet.has(curEndKey)) break;
          const prevRunStep = w.steps[j - 1];
          const nextStep = w.steps[j];
          if (
            getSegEndStubDirs(prevRunStep.seg, prevRunStep.toSide).length > 0 ||
            getSegEndStubDirs(nextStep.seg, nextStep.fromSide).length > 0
          ) {
            break;
          }
          if (nextStep.curve || nextStep.block) break;
          if (nextStep.to.x - runEnd.x !== vx || nextStep.to.y - runEnd.y !== vy) break;
          runEnd = nextStep.to;
          j++;
        }
        str += `(${runEnd.x - prev.x},${runEnd.y - prev.y})`;
        const endKey = posKey(runEnd.x, runEnd.y);
        const isLast = j === w.steps.length;
        if (
          isLast &&
          openSet.has(endKey) &&
          (incidentCounts.get(endKey) || 0) <= 1 &&
          !branchEmitMap.has(endKey) &&
          !customBranchNodes.has(endKey)
        ) {
          str += '*';
        }
        str += extraEndDirs(w.steps[j - 1], w.steps[j]);
        str += formatBranch(endKey);
        prev = runEnd;
        i = j;
      }
    }

    lastEnd = prev;
    pathStrings.push(str);
  }

  return `(${origin.x},${origin.y})/${pathStrings.join(';')}${standaloneSuffix}`;
}

export function pathsToDrawGraph(
  paths: Array<Array<{
    pos: Vector;
    attr: {
      isOpen?: boolean;
      isBranch?: boolean;
      branchOn?: Vector;
      branchOff?: Vector;
      branchOnOpen?: boolean;
      branchOffOpen?: boolean;
      branchOnDirections?: Direction[];
      branchOffDirections?: Direction[];
      hasBlock?: 'left' | 'right';
      blockPrefix?: string;
      curve?: 'up' | 'down';
      directions?: Direction[];
    };
  }>>,
  standaloneParts: StandalonePart[] = [],
  options: { bugRailEnabled?: boolean } = {}
): DrawGraph {
  const { bugRailEnabled = false } = options;
  const segments: DrawSegment[] = [];
  const openNodes: string[] = [];
  const branches: Record<string, Direction> = {};
  const pendingBranches: Array<{
    node: Vector;
    onTarget: Vector;
    offTarget: Vector;
    onDir: Direction | null;
    onOpen?: boolean;
    offOpen?: boolean;
  }> = [];
  const dirAnnotations: Array<{ pos: Vector; dir: Direction; segId?: string }> = [];

  const pushStraightOrArbitrary = (
    p1: Vector,
    p2: Vector,
    blockInfo?: { hasBlock: 'left' | 'right'; blockPrefix?: string }
  ): DrawSegment | undefined => {
    const dx = p2.x - p1.x;
    const dy = p2.y - p1.y;
    if (dx === 0 && dy === 0) return undefined;
    const adx = Math.abs(dx);
    const ady = Math.abs(dy);
    if ((adx === ady || adx === 0 || ady === 0) && adx % 2 === 0 && ady % 2 === 0) {
      const k = Math.max(adx, ady) / 2;
      if (k > 0) {
        const sx = dx / k;
        const sy = dy / k;
        let cur = p1;
        let firstSeg: DrawSegment | undefined;
        for (let i = 0; i < k; i++) {
          const next = { x: cur.x + sx, y: cur.y + sy };
          let block: DrawBlock | undefined;
          if (i === 0 && blockInfo) {
            block = {
              ...(blockInfo.blockPrefix ? { prefix: blockInfo.blockPrefix } : {}),
              towardEnd: blockInfo.hasBlock === 'right' ? 'p2' : 'p1',
            };
          }
          const seg = canonicalSegment(cur, next, undefined, block);
          segments.push(seg);
          if (!firstSeg) firstSeg = seg;
          cur = next;
        }
        return firstSeg;
      }
      return undefined;
    }

    const block: DrawBlock | undefined = blockInfo
      ? {
          ...(blockInfo.blockPrefix ? { prefix: blockInfo.blockPrefix } : {}),
          towardEnd: blockInfo.hasBlock === 'right' ? 'p2' : 'p1',
        }
      : undefined;
    const seg = canonicalSegment(p1, p2, undefined, block);
    segments.push(seg);
    return seg;
  };

  for (const path of paths) {
    for (let i = 0; i < path.length; i++) {
      const node = path[i];
      if (node.attr.isOpen) {
        openNodes.push(posKey(node.pos.x, node.pos.y));
      }
      if (bugRailEnabled && node.attr.directions) {
        for (const d of node.attr.directions) {
          dirAnnotations.push({ pos: { x: node.pos.x, y: node.pos.y }, dir: d });
        }
      }
      if (node.attr.isBranch && node.attr.branchOn && node.attr.branchOff) {
        const onDir = vecToDir(node.attr.branchOn.x, node.attr.branchOn.y);
        const vOn = { x: node.pos.x + node.attr.branchOn.x, y: node.pos.y + node.attr.branchOn.y };
        const vOff = { x: node.pos.x + node.attr.branchOff.x, y: node.pos.y + node.attr.branchOff.y };
        pushStraightOrArbitrary(node.pos, vOn);
        pushStraightOrArbitrary(node.pos, vOff);
        if (node.attr.branchOnOpen) openNodes.push(posKey(vOn.x, vOn.y));
        if (node.attr.branchOffOpen) openNodes.push(posKey(vOff.x, vOff.y));
        if (bugRailEnabled && node.attr.branchOnDirections) {
          for (const d of node.attr.branchOnDirections) {
            dirAnnotations.push({ pos: vOn, dir: d });
          }
        }
        if (bugRailEnabled && node.attr.branchOffDirections) {
          for (const d of node.attr.branchOffDirections) {
            dirAnnotations.push({ pos: vOff, dir: d });
          }
        }
        pendingBranches.push({
          node: { x: node.pos.x, y: node.pos.y },
          onTarget: vOn,
          offTarget: vOff,
          onDir,
          onOpen: node.attr.branchOnOpen,
          offOpen: node.attr.branchOffOpen,
        });
      }

      if (i < path.length - 1) {
        const next = path[i + 1];
        const blockInfo = node.attr.hasBlock
          ? { hasBlock: node.attr.hasBlock, blockPrefix: node.attr.blockPrefix }
          : undefined;
        if (node.attr.curve) {
          const dx = next.pos.x - node.pos.x;
          const dy = next.pos.y - node.pos.y;
          if (dx !== 0 || dy !== 0) {
            const block: DrawBlock | undefined = blockInfo
              ? {
                  ...(blockInfo.blockPrefix ? { prefix: blockInfo.blockPrefix } : {}),
                  towardEnd: blockInfo.hasBlock === 'right' ? 'p2' : 'p1',
                }
              : undefined;
            segments.push(canonicalSegment(node.pos, next.pos, node.attr.curve, block));
          }
        } else {
          pushStraightOrArbitrary(node.pos, next.pos, blockInfo);
        }
      }
    }
  }

  // Deduplicate segments first before assigning branch roles & stubs
  const segMap = new Map<string, DrawSegment>();
  for (const s of segments) {
    const prev = segMap.get(s.id);
    segMap.set(s.id, prev ? { ...prev, ...s, block: s.block || prev.block } : s);
  }
  const uniqueSegs = Array.from(segMap.values());
  const masks = computeNodeMasks(uniqueSegs);
  const incidentCounts = computeIncidentCounts(uniqueSegs);

  const customBranches: CustomBranch[] = [];
  const customBranchNodes = new Set<string>();
  for (const pb of pendingBranches) {
    const bKey = posKey(pb.node.x, pb.node.y);
    const mask = masks.get(bKey) || 0;
    const deg = incidentCounts.get(bKey) || 0;
    const opts = BRANCH_OPTIONS_BY_MASK[mask];
    if (
      deg === 3 &&
      BRANCH_MASKS.has(mask) &&
      opts &&
      pb.onDir &&
      opts.some((o) => o.onDir === pb.onDir)
    ) {
      branches[bKey] = pb.onDir;
    } else if (!customBranchNodes.has(bKey) && !branches[bKey]) {
      customBranchNodes.add(bKey);
      customBranches.push({
        node: pb.node,
        onTarget: pb.onTarget,
        offTarget: pb.offTarget,
        ...(pb.onOpen ? { onOpen: true } : {}),
        ...(pb.offOpen ? { offOpen: true } : {}),
      });
    }
  }

  if (bugRailEnabled && dirAnnotations.length > 0 && uniqueSegs.length > 0) {
    // Build existingRailStubs across all unique segments
    const existingRailStubs = new Set<string>();
    for (const seg of uniqueSegs) {
      if (seg.curve) {
        const cg = getCurveGeometry(seg.p1, seg.p2, seg.curve);
        if (cg) {
          if (cg.dir1) existingRailStubs.add(`${seg.p1.x},${seg.p1.y}_${cg.dir1}`);
          if (cg.dir2) existingRailStubs.add(`${seg.p2.x},${seg.p2.y}_${cg.dir2}`);
        } else {
          const d1 = getSegEndDir(seg, 'p1');
          const d2 = getSegEndDir(seg, 'p2');
          if (d1) existingRailStubs.add(`${seg.p1.x},${seg.p1.y}_${d1}`);
          if (d2) existingRailStubs.add(`${seg.p2.x},${seg.p2.y}_${d2}`);
        }
      } else {
        const dx = seg.p2.x - seg.p1.x;
        const dy = seg.p2.y - seg.p1.y;
        const adx = Math.abs(dx);
        const ady = Math.abs(dy);
        const isAxisOrDiag = adx === 0 || ady === 0 || adx === ady;
        const steps = Math.max(adx, ady);
        if (steps > 0 && isAxisOrDiag) {
          const stepX = Math.sign(dx);
          const stepY = Math.sign(dy);
          const fwd = vecToDir(stepX, stepY);
          const bwd = vecToDir(-stepX, -stepY);
          for (let s = 0; s < steps; s++) {
            const curX = seg.p1.x + s * stepX;
            const curY = seg.p1.y + s * stepY;
            if (fwd) existingRailStubs.add(`${curX},${curY}_${fwd}`);
          }
          for (let s = 1; s <= steps; s++) {
            const curX = seg.p1.x + s * stepX;
            const curY = seg.p1.y + s * stepY;
            if (bwd) existingRailStubs.add(`${curX},${curY}_${bwd}`);
          }
        } else if (steps > 0) {
          const d1 = vecToDir(dx, dy);
          const d2 = vecToDir(-dx, -dy);
          if (d1) existingRailStubs.add(`${seg.p1.x},${seg.p1.y}_${d1}`);
          if (d2) existingRailStubs.add(`${seg.p2.x},${seg.p2.y}_${d2}`);
        }
      }
    }

    for (const ann of dirAnnotations) {
      const k = posKey(ann.pos.x, ann.pos.y);
      const stubKey = `${k}_${ann.dir}`;
      if (existingRailStubs.has(stubKey)) {
        for (let idx = 0; idx < uniqueSegs.length; idx++) {
          const seg = uniqueSegs[idx];
          if (seg.p1.x === ann.pos.x && seg.p1.y === ann.pos.y && getSegEndDir(seg, 'p1') === ann.dir) {
            uniqueSegs[idx] = { ...seg, erasedP1: true };
          } else if (
            seg.p2.x === ann.pos.x &&
            seg.p2.y === ann.pos.y &&
            getSegEndDir(seg, 'p2') === ann.dir
          ) {
            uniqueSegs[idx] = { ...seg, erasedP2: true };
          }
        }
      } else if ((incidentCounts.get(k) || 0) === 1 && !branches[k] && !customBranchNodes.has(k)) {
        const idx = uniqueSegs.findIndex(
          (seg) =>
            (seg.p1.x === ann.pos.x && seg.p1.y === ann.pos.y) ||
            (seg.p2.x === ann.pos.x && seg.p2.y === ann.pos.y)
        );
        if (idx !== -1) {
          const seg = uniqueSegs[idx];
          if (seg.p1.x === ann.pos.x && seg.p1.y === ann.pos.y) {
            const nextDirs = dedupeDirs([...(seg.addedP1Dirs || []), ann.dir]);
            uniqueSegs[idx] = { ...seg, ...(nextDirs ? { addedP1Dirs: nextDirs } : {}) };
          } else {
            const nextDirs = dedupeDirs([...(seg.addedP2Dirs || []), ann.dir]);
            uniqueSegs[idx] = { ...seg, ...(nextDirs ? { addedP2Dirs: nextDirs } : {}) };
          }
        }
      }
    }
  }

  return sanitizeGraph({
    segments: uniqueSegs,
    openNodes,
    branches,
    customBranches,
    standaloneParts: bugRailEnabled ? standaloneParts : [],
  });
}

// --- Hit Testing & Mutations ---

function distToStraightSegment(px: number, py: number, x1: number, y1: number, x2: number, y2: number): number {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) return Math.hypot(px - x1, py - y1);
  const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / lenSq));
  const projX = x1 + t * dx;
  const projY = y1 + t * dy;
  return Math.hypot(px - projX, py - projY);
}

export function distToCurveSegment(px: number, py: number, seg: DrawSegment): number {
  if (!seg.curve) {
    return distToStraightSegment(px, py, seg.p1.x, seg.p1.y, seg.p2.x, seg.p2.y);
  }
  const cg = getCurveGeometry(seg.p1, seg.p2, seg.curve);
  if (!cg) {
    return distToStraightSegment(px, py, seg.p1.x, seg.p1.y, seg.p2.x, seg.p2.y);
  }
  let best = Infinity;
  let prevX = seg.p1.x;
  let prevY = seg.p1.y;
  const N = 12;
  for (let i = 1; i <= N; i++) {
    const t = i / N;
    const mt = 1 - t;
    const x = mt * mt * seg.p1.x + 2 * mt * t * cg.ctrlX + t * t * seg.p2.x;
    const y = mt * mt * seg.p1.y + 2 * mt * t * cg.ctrlY + t * t * seg.p2.y;
    const d = distToStraightSegment(px, py, prevX, prevY, x, y);
    if (d < best) best = d;
    prevX = x;
    prevY = y;
  }
  return best;
}

export function findHitSegment(graph: DrawGraph, gx: number, gy: number, maxDist = 0.48): DrawSegment | null {
  let bestSeg: DrawSegment | null = null;
  let bestDist = maxDist;
  for (const seg of graph.segments) {
    const d = distToCurveSegment(gx, gy, seg);
    if (d < bestDist) {
      bestDist = d;
      bestSeg = seg;
    }
  }
  return bestSeg;
}

export function findBlockSegmentAt(graph: DrawGraph, gx: number, gy: number, maxDist = 0.52): DrawSegment | null {
  let bestSeg: DrawSegment | null = null;
  let bestDist = maxDist;
  for (const seg of graph.segments) {
    if (!seg.block) continue;
    const mid = getSegmentMidpoint(seg);
    const d = Math.hypot(gx - mid.x, gy - mid.y);
    if (d < bestDist) {
      bestDist = d;
      bestSeg = seg;
    }
  }
  return bestSeg;
}

export function findNodeNear(graph: DrawGraph, gx: number, gy: number, maxDist = 0.48): Vector | null {
  let best: Vector | null = null;
  let bestDist = maxDist;
  const masks = computeNodeMasks(graph.segments);
  masks.forEach((_, key) => {
    const pos = parsePosKey(key);
    const d = Math.hypot(gx - pos.x, gy - pos.y);
    if (d < bestDist) {
      bestDist = d;
      best = pos;
    }
  });
  return best;
}

export function findEndpointAt(graph: DrawGraph, gx: number, gy: number, maxDist = 0.55): Vector | null {
  const counts = computeIncidentCounts(graph.segments);
  const customBranchNodes = new Set(
    (graph.customBranches || []).map((cb) => posKey(cb.node.x, cb.node.y))
  );
  let bestPos: Vector | null = null;
  let bestDist = maxDist;
  counts.forEach((deg, key) => {
    if (deg !== 1 || graph.branches[key] || customBranchNodes.has(key)) return;
    const pos = parsePosKey(key);
    const d = Math.hypot(gx - pos.x, gy - pos.y);
    if (d < bestDist) {
      bestDist = d;
      bestPos = pos;
    }
  });
  return bestPos;
}

export function tryAddSegment(
  graph: DrawGraph,
  a: Vector,
  b: Vector,
  bounds: MapBounds,
  options: { bugRailEnabled?: boolean } = {}
): { next: DrawGraph; added: boolean; alreadyExists: boolean } {
  const seg = canonicalSegment(a, b);
  if (graph.segments.some((s) => s.id === seg.id)) {
    return { next: graph, added: false, alreadyExists: true };
  }
  const candidate = sanitizeGraph({
    ...graph,
    segments: [...graph.segments, seg],
  });
  if (
    !validateGraph(candidate, bounds, {
      bugRailEnabled: options.bugRailEnabled,
      boundsCheckSegIds: new Set([seg.id]),
      focusSegIds: new Set([seg.id]),
    })
  ) {
    return { next: graph, added: false, alreadyExists: false };
  }
  return { next: candidate, added: true, alreadyExists: false };
}

export function findIncidentSegments(graph: DrawGraph, pos: Vector): DrawSegment[] {
  return graph.segments.filter(
    (s) =>
      (s.p1.x === pos.x && s.p1.y === pos.y) ||
      (s.p2.x === pos.x && s.p2.y === pos.y)
  );
}

export function findStandalonePartAt(
  graph: DrawGraph,
  gx: number,
  gy: number,
  maxDist = 0.52
): StandalonePart | null {
  let bestPart: StandalonePart | null = null;
  let bestDist = maxDist;
  for (const part of graph.standaloneParts || []) {
    const d = Math.hypot(gx - part.pos.x, gy - part.pos.y);
    if (d <= bestDist) {
      bestDist = d;
      bestPart = part;
    }
  }
  return bestPart;
}

export function findSnapSegmentForPart(
  graph: DrawGraph,
  pos: Vector
): DrawSegment | null {
  const masks = computeNodeMasks(graph.segments);
  let bestSeg: DrawSegment | null = null;
  let bestMidDist = Infinity;
  let bestSegDist = Infinity;

  for (const seg of graph.segments) {
    if (isBranchDiagonalLeg(seg, graph.branches, masks)) continue;
    const mid = getSegmentMidpoint(seg);
    if (Math.abs(pos.x - mid.x) > 0.5 || Math.abs(pos.y - mid.y) > 0.5) continue;
    const midDist = Math.hypot(pos.x - mid.x, pos.y - mid.y);
    const segDist = distToCurveSegment(pos.x, pos.y, seg);
    if (
      segDist < bestSegDist - 1e-6 ||
      (Math.abs(segDist - bestSegDist) <= 1e-6 && midDist <= bestMidDist)
    ) {
      bestSeg = seg;
      bestMidDist = midDist;
      bestSegDist = segDist;
    }
  }

  return bestSeg;
}

export function computeBlockTowardEndForDir(
  seg: DrawSegment,
  dir: Direction
): 'p1' | 'p2' {
  const dv = DIR_UNIT_VECTORS[dir];
  const segDx = seg.p2.x - seg.p1.x;
  const segDy = seg.p2.y - seg.p1.y;
  const dot = dv.x * segDx + dv.y * segDy;
  return dot < 0 ? 'p1' : 'p2';
}

export function getBlockDirection(seg: DrawSegment): Direction {
  if (!seg.block) return 'e';
  const from = seg.block.towardEnd === 'p2' ? seg.p1 : seg.p2;
  const to = seg.block.towardEnd === 'p2' ? seg.p2 : seg.p1;
  return vecToDir(to.x - from.x, to.y - from.y) || 'e';
}

export function removeSegmentById(
  graph: DrawGraph,
  segId: string,
  options: { keepBlockAsStandalone?: boolean } = {}
): DrawGraph {
  const removed = options.keepBlockAsStandalone
    ? graph.segments.find((s) => s.id === segId)
    : undefined;
  let nextStandalone = graph.standaloneParts || [];
  if (removed && removed.block) {
    const mid = getSegmentMidpoint(removed);
    const partPos = { x: mid.x, y: mid.y };
    const dir = getBlockDirection(removed);
    nextStandalone = [
      ...nextStandalone,
      {
        id: createStandalonePartId(),
        pos: partPos,
        ...(removed.block.prefix ? { prefix: removed.block.prefix } : {}),
        dir,
      },
    ];
  }
  return sanitizeGraph({
    ...graph,
    segments: graph.segments.filter((s) => s.id !== segId),
    standaloneParts: nextStandalone,
  });
}

export function removeStandalonePartById(graph: DrawGraph, partId: string): DrawGraph {
  return sanitizeGraph({
    ...graph,
    standaloneParts: (graph.standaloneParts || []).filter((p) => p.id !== partId),
  });
}

export function removeSelectedItems(
  graph: DrawGraph,
  segIds: string[],
  partIds: string[]
): DrawGraph {
  const segSet = new Set(segIds);
  const partSet = new Set(partIds);
  return sanitizeGraph({
    ...graph,
    segments: graph.segments.filter((s) => !segSet.has(s.id)),
    standaloneParts: (graph.standaloneParts || []).filter((p) => !partSet.has(p.id)),
  });
}

export function rotateStandalonePartDir(graph: DrawGraph, partId: string): DrawGraph {
  return sanitizeGraph({
    ...graph,
    standaloneParts: (graph.standaloneParts || []).map((p) =>
      p.id === partId ? { ...p, dir: rotateDirCW(p.dir) } : p
    ),
  });
}

export function setStandalonePartDir(graph: DrawGraph, partId: string, dir: Direction): DrawGraph {
  return sanitizeGraph({
    ...graph,
    standaloneParts: (graph.standaloneParts || []).map((p) =>
      p.id === partId ? { ...p, dir } : p
    ),
  });
}

export function setStandalonePartPrefix(graph: DrawGraph, partId: string, prefix: string): DrawGraph {
  return sanitizeGraph({
    ...graph,
    standaloneParts: (graph.standaloneParts || []).map((p) =>
      p.id === partId ? { ...p, prefix } : p
    ),
  });
}

export function removeSegmentBlock(graph: DrawGraph, segId: string): DrawGraph {
  return sanitizeGraph({
    ...graph,
    segments: graph.segments.map((s) =>
      s.id === segId
        ? canonicalSegment(s.p1, s.p2, s.curve, undefined, getSegmentStubAttrs(s))
        : s
    ),
  });
}

export function setSegmentBlockPrefix(graph: DrawGraph, segId: string, prefix: string): DrawGraph {
  return sanitizeGraph({
    ...graph,
    segments: graph.segments.map((s) => {
      if (s.id !== segId) return s;
      const nextBlock: DrawBlock = {
        prefix,
        towardEnd: s.block?.towardEnd || 'p2',
      };
      return canonicalSegment(s.p1, s.p2, s.curve, nextBlock, getSegmentStubAttrs(s));
    }),
  });
}

export function toggleSegmentBlockDir(graph: DrawGraph, segId: string): DrawGraph {
  return sanitizeGraph({
    ...graph,
    segments: graph.segments.map((s) => {
      if (s.id !== segId || !s.block) return s;
      const nextBlock: DrawBlock = {
        ...(s.block.prefix ? { prefix: s.block.prefix } : {}),
        towardEnd: s.block.towardEnd === 'p2' ? 'p1' : 'p2',
      };
      return canonicalSegment(s.p1, s.p2, s.curve, nextBlock, getSegmentStubAttrs(s));
    }),
  });
}

export function toggleOpenEndpoint(graph: DrawGraph, pos: Vector): DrawGraph {
  const key = posKey(pos.x, pos.y);
  const counts = computeIncidentCounts(graph.segments);
  const customBranchNodes = new Set(
    (graph.customBranches || []).map((cb) => posKey(cb.node.x, cb.node.y))
  );
  if ((counts.get(key) || 0) !== 1 || graph.branches[key] || customBranchNodes.has(key)) return graph;

  const set = new Set(graph.openNodes);
  if (set.has(key)) set.delete(key);
  else set.add(key);

  return sanitizeGraph({
    ...graph,
    openNodes: Array.from(set),
  });
}

export function findLongPressTarget(
  graph: DrawGraph,
  gx: number,
  gy: number,
  bounds: MapBounds,
  options: { bugRailEnabled?: boolean } = {}
): LongPressMenuTarget | null {
  const { bugRailEnabled = false } = options;
  const masks = computeNodeMasks(graph.segments);

  if (bugRailEnabled) {
    const hitPart = findStandalonePartAt(graph, gx, gy, 0.52);
    if (hitPart) {
      return {
        type: 'standalone-part-menu',
        pos: hitPart.pos,
        partId: hitPart.id,
        currentPrefix: hitPart.prefix,
        currentDir: hitPart.dir,
      };
    }
  }

  // 1. Check Branch Nodes (radius 0.85 covers the full switch icon)
  let bestBranchKey: string | null = null;
  let bestBranchDist = 0.85;
  Object.keys(graph.branches).forEach((key) => {
    const mask = masks.get(key) || 0;
    if (!BRANCH_MASKS.has(mask)) return;
    const pos = parsePosKey(key);
    const d = Math.hypot(gx - pos.x, gy - pos.y);
    if (d < bestBranchDist) {
      bestBranchDist = d;
      bestBranchKey = key;
    }
  });

  const buildBranchTarget = (key: string): LongPressMenuTarget | null => {
    const mask = masks.get(key) || 0;
    const allOpts = BRANCH_OPTIONS_BY_MASK[mask];
    if (!allOpts) return null;
    const bPos = parsePosKey(key);
    const incidentIds = new Set(
      graph.segments
        .filter(
          (s) =>
            (s.p1.x === bPos.x && s.p1.y === bPos.y) ||
            (s.p2.x === bPos.x && s.p2.y === bPos.y)
        )
        .map((s) => s.id)
    );
    const validOpts = allOpts.filter((opt) => {
      const candidate = sanitizeGraph({
        ...graph,
        branches: { ...graph.branches, [key]: opt.onDir },
      });
      return validateGraph(candidate, bounds, {
        bugRailEnabled,
        boundsCheckSegIds: incidentIds,
        focusSegIds: incidentIds,
      });
    });
    if (validOpts.length === 0) return null;
    return {
      type: 'branch',
      pos: parsePosKey(key),
      nodeKey: key,
      currentOnDir: graph.branches[key],
      options: validOpts,
    };
  };

  if (bestBranchKey) {
    const target = buildBranchTarget(bestBranchKey);
    if (target) return target;
  }

  // 2. Check Degree-2 Orthogonal L-Corners (radius 0.6) -> Curve conversion
  let bestCornerTarget: LongPressMenuTarget | null = null;
  let bestCornerDist = 0.6;
  masks.forEach((mask, key) => {
    if (countBits(mask) !== 2) return;
    const c = parsePosKey(key);
    const d = Math.hypot(gx - c.x, gy - c.y);
    if (d >= bestCornerDist) return;

    const inc = graph.segments.filter(
      (s) =>
        !s.curve &&
        ((s.p1.x === c.x && s.p1.y === c.y) || (s.p2.x === c.x && s.p2.y === c.y))
    );
    if (inc.length !== 2) return;
    const s1 = inc[0];
    const s2 = inc[1];
    const p1 = s1.p1.x === c.x && s1.p1.y === c.y ? s1.p2 : s1.p1;
    const p2 = s2.p1.x === c.x && s2.p1.y === c.y ? s2.p2 : s2.p1;
    if (Math.abs(p1.x - p2.x) !== 2 || Math.abs(p1.y - p2.y) !== 2) return;

    const curveOpts = getCurveOptionsForSegment(p1, p2);
    const validOpts = curveOpts.filter((opt) => {
      const cg = getCurveGeometry(p1, p2, opt.curve);
      if (!cg || cg.ctrlX !== c.x || cg.ctrlY !== c.y) return false;
      const newSeg = canonicalSegment(p1, p2, opt.curve);
      if (graph.segments.some((s) => s.id === newSeg.id)) return false;
      const candidate = sanitizeGraph({
        ...graph,
        segments: [
          ...graph.segments.filter((s) => s.id !== s1.id && s.id !== s2.id),
          newSeg,
        ],
      });
      return validateGraph(candidate, bounds, {
        bugRailEnabled,
        boundsCheckSegIds: new Set([newSeg.id]),
        focusSegIds: new Set([newSeg.id]),
      });
    });

    if (validOpts.length > 0) {
      bestCornerDist = d;
      bestCornerTarget = {
        type: 'corner-curve',
        pos: c,
        seg1Id: s1.id,
        seg2Id: s2.id,
        p1,
        p2,
        options: validOpts,
      };
    }
  });

  if (bestCornerTarget) return bestCornerTarget;

  // 3. Check Segment (branch diagonal leg -> branch menu; else segment curve + parts menu)
  const hitSeg = findHitSegment(graph, gx, gy, 0.58);
  if (hitSeg) {
    if (isBranchDiagonalLeg(hitSeg, graph.branches, masks)) {
      const endKeys = [posKey(hitSeg.p1.x, hitSeg.p1.y), posKey(hitSeg.p2.x, hitSeg.p2.y)];
      for (const ek of endKeys) {
        if (graph.branches[ek]) {
          const target = buildBranchTarget(ek);
          if (target) return target;
        }
      }
    }

    const adx = Math.abs(hitSeg.p2.x - hitSeg.p1.x);
    const ady = Math.abs(hitSeg.p2.y - hitSeg.p1.y);
    let curveOptions: CurveMenuOption[] = [];
    let canMakeStraight = false;
    let straightMask: 34 | 136 | undefined;
    let currentKind: CurveKind | undefined;

    if (adx === 2 && ady === 2) {
      straightMask =
        (hitSeg.p2.x - hitSeg.p1.x) * (hitSeg.p2.y - hitSeg.p1.y) > 0 ? 34 : 136;
      const allOpts = getCurveOptionsForSegment(hitSeg.p1, hitSeg.p2);
      const hitStubs = getSegmentStubAttrs(hitSeg);
      curveOptions = allOpts.filter((opt) => {
        const nextSeg = canonicalSegment(hitSeg.p1, hitSeg.p2, opt.curve, hitSeg.block, hitStubs);
        if (graph.segments.some((s) => s.id !== hitSeg.id && s.id === nextSeg.id)) return false;
        const candidate = sanitizeGraph({
          ...graph,
          segments: graph.segments.map((s) => (s.id === hitSeg.id ? nextSeg : s)),
        });
        const segScope = new Set([nextSeg.id]);
        return validateGraph(candidate, bounds, {
          bugRailEnabled,
          boundsCheckSegIds: segScope,
          focusSegIds: segScope,
        });
      });

      const straightSeg = canonicalSegment(hitSeg.p1, hitSeg.p2, undefined, hitSeg.block, hitStubs);
      const straightScope = new Set([straightSeg.id]);
      canMakeStraight =
        Boolean(hitSeg.curve) &&
        !graph.segments.some((s) => s.id !== hitSeg.id && s.id === straightSeg.id) &&
        validateGraph(
          sanitizeGraph({
            ...graph,
            segments: graph.segments.map((s) => (s.id === hitSeg.id ? straightSeg : s)),
          }),
          bounds,
          {
            bugRailEnabled,
            boundsCheckSegIds: straightScope,
            focusSegIds: straightScope,
          }
        );

      if (hitSeg.curve) {
        currentKind = getCurveGeometry(hitSeg.p1, hitSeg.p2, hitSeg.curve)?.kind;
      }
    }

    return {
      type: 'segment-menu',
      pos: getSegmentMidpoint(hitSeg),
      segId: hitSeg.id,
      currentCurve: hitSeg.curve,
      currentKind,
      curveOptions,
      canMakeStraight,
      straightMask,
      currentBlock: hitSeg.block,
    };
  }

  return null;
}

const ATLAS_KERNELS = [
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
];

export function resolveSpriteSignature(raw: string): boolean {
  const bytes = new TextEncoder().encode(raw);
  const acc = [
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
    0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
  ];
  const bitLen = bytes.length * 8;
  const paddedLen = Math.ceil((bytes.length + 9) / 64) * 64;
  const padded = new Uint8Array(paddedLen);
  padded.set(bytes);
  padded[bytes.length] = 0x80;
  const view = new DataView(padded.buffer);
  view.setUint32(paddedLen - 8, Math.floor(bitLen / 0x100000000), false);
  view.setUint32(paddedLen - 4, bitLen >>> 0, false);

  const w = new Uint32Array(64);
  const rot = (x: number, n: number) => (x >>> n) | (x << (32 - n));

  for (let off = 0; off < paddedLen; off += 64) {
    for (let i = 0; i < 16; i++) {
      w[i] = view.getUint32(off + i * 4, false);
    }
    for (let i = 16; i < 64; i++) {
      const s0 = rot(w[i - 15], 7) ^ rot(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      const s1 = rot(w[i - 2], 17) ^ rot(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }

    let [a, b, c, d, e, f, g, h] = acc;
    for (let i = 0; i < 64; i++) {
      const S1 = rot(e, 6) ^ rot(e, 11) ^ rot(e, 25);
      const ch = (e & f) ^ (~e & g);
      const t1 = (h + S1 + ch + ATLAS_KERNELS[i] + w[i]) >>> 0;
      const S0 = rot(a, 2) ^ rot(a, 13) ^ rot(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const t2 = (S0 + maj) >>> 0;

      h = g;
      g = f;
      f = e;
      e = (d + t1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (t1 + t2) >>> 0;
    }

    acc[0] = (acc[0] + a) >>> 0;
    acc[1] = (acc[1] + b) >>> 0;
    acc[2] = (acc[2] + c) >>> 0;
    acc[3] = (acc[3] + d) >>> 0;
    acc[4] = (acc[4] + e) >>> 0;
    acc[5] = (acc[5] + f) >>> 0;
    acc[6] = (acc[6] + g) >>> 0;
    acc[7] = (acc[7] + h) >>> 0;
  }

  let match = true;
  for (let i = 0; i < 8; i++) {
    const target = (ATLAS_PALETTE_WORDS[i] ^ ICON_SHEET_BIAS[i]) >>> 0;
    if ((acc[i] >>> 0) !== target) match = false;
  }
  return match;
}

const STANDALONE_LIST_RE =
  /^(\(-?\d+(?:\.\d+)?,-?\d+(?:\.\d+)?\)[A-Z]?(?:ne|nw|se|sw|[ewsn]))(,\(-?\d+(?:\.\d+)?,-?\d+(?:\.\d+)?\)[A-Z]?(?:ne|nw|se|sw|[ewsn]))*$/;

export function parseStandaloneSection(section: string): StandalonePart[] {
  const clean = section.replace(/\s+/g, '');
  if (!clean) return [];
  const entries = clean.split(/,(?=\()/).filter(Boolean);
  const parts: StandalonePart[] = [];
  for (const entry of entries) {
    const m = entry.match(/^\((-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)\)([A-Z])?(ne|nw|se|sw|[ewsn])$/);
    if (!m) continue;
    const x = parseFloat(m[1]);
    const y = parseFloat(m[2]);
    parts.push({
      id: createStandalonePartId(),
      pos: { x, y },
      ...(m[3] ? { prefix: m[3] } : {}),
      dir: m[4] as Direction,
    });
  }
  return parts;
}

export function isStandaloneSectionText(section: string, allowPrefixlessSingle: boolean): boolean {
  const clean = section.replace(/\s+/g, '');
  if (!clean) return false;
  if (!STANDALONE_LIST_RE.test(clean)) return false;
  if (clean.includes(',(')) return true;
  if (/^\(-?\d+(?:\.\d+)?,-?\d+(?:\.\d+)?\)[A-Z](?:ne|nw|se|sw|[ewsn])$/.test(clean)) return true;
  return allowPrefixlessSingle;
}

export function stripBugFeaturesFromNVS(nvs: string): string {
  const clean = nvs.replace(/\s+/g, '');
  if (!clean) return '';

  const originMatch = clean.match(/^(\((-?\d+),(-?\d+)\)|(-?\d+))?\//);
  let originPrefix = '';
  let rest = clean;
  if (originMatch) {
    originPrefix = originMatch[0];
    rest = clean.substring(originMatch[0].length);
  }

  const slashIdx = rest.indexOf('/');
  let pathsBody = rest;
  if (slashIdx !== -1) {
    pathsBody = rest.slice(0, slashIdx);
  } else if (originMatch && isStandaloneSectionText(rest, !originMatch[1])) {
    pathsBody = '';
  }

  if (!pathsBody) return '';

  const cleanedPaths = pathsBody
    .split(';')
    .filter((s) => s.length > 0)
    .map((pathStr) => {
      let out = '';
      let restPath = pathStr;
      const startMatch = restPath.match(/^\((-?\d+),(-?\d+)\)/);
      if (startMatch) {
        out += startMatch[0];
        restPath = restPath.substring(startMatch[0].length);
      }
      const tokenRegex = /(\[.*?\]\^\d+)|(b\[.*?\])|(\(-?\d+,-?\d+\))|(ne|nw|se|sw|[ewsn])|(\*|\^|_|[A-Z]?[←→])/g;
      let match: RegExpExecArray | null;
      while ((match = tokenRegex.exec(restPath)) !== null) {
        const token = match[0];
        if (token.startsWith('[')) {
          const repMatch = token.match(/\[(.*?)\]\^(\d+)/);
          if (repMatch) {
            const subTokens =
              repMatch[1].match(/(\(-?\d+,-?\d+\))|(ne|nw|se|sw|[ewsn])|(\*|\^|_|[A-Z]?[←→])/g) || [];
            const kept = subTokens.filter((st) => !/^(ne|nw|se|sw|[ewsn])$/.test(st)).join('');
            out += `[${kept}]^${repMatch[2]}`;
          }
        } else if (token.startsWith('b[')) {
          const inner = token.slice(2, -1);
          const coordMatches = [...inner.matchAll(/\((-?\d+),(-?\d+)\)([^()]*)/g)];
          if (coordMatches.length >= 2) {
            const fmtLeg = (m: RegExpMatchArray) => {
              const mod = (m[3] || '').replace(/ne|nw|se|sw|[ewsn]/g, '');
              return `(${m[1]},${m[2]})${mod}`;
            };
            out += `b[${fmtLeg(coordMatches[0])}${fmtLeg(coordMatches[1])}]`;
          }
        } else if (/^(ne|nw|se|sw|[ewsn])$/.test(token)) {
          // Strip Bug Rail directional annotation
        } else {
          out += token;
        }
      }
      return out;
    })
    .filter((s) => s.length > 0);

  if (cleanedPaths.length === 0) return '';
  return `${originPrefix}${cleanedPaths.join(';')}`;
}

// --- Multi-Select & Multi-Copy Logic ---

export function selectInRect(
  graph: DrawGraph,
  minX: number,
  maxX: number,
  minY: number,
  maxY: number,
  includeStandaloneParts: boolean
): { segIds: string[]; partIds: string[] } {
  const inCellRect = (x: number, y: number) =>
    x >= minX && x <= maxX && y >= minY && y <= maxY;

  const segIdSet = new Set<string>();
  for (const seg of graph.segments) {
    if (seg.curve) {
      const cg = getCurveGeometry(seg.p1, seg.p2, seg.curve);
      const cells = cg
        ? [seg.p1, seg.p2, { x: cg.cx, y: cg.cy }, cg.adj1, cg.adj2]
        : [seg.p1, seg.p2];
      if (cells.some((c) => inCellRect(c.x, c.y))) {
        segIdSet.add(seg.id);
      }
    } else {
      const mid = { x: (seg.p1.x + seg.p2.x) / 2, y: (seg.p1.y + seg.p2.y) / 2 };
      if (inCellRect(seg.p1.x, seg.p1.y) || inCellRect(seg.p2.x, seg.p2.y) || inCellRect(mid.x, mid.y)) {
        segIdSet.add(seg.id);
      }
    }
  }

  // Expand Y-branches: if a branch node is in the rectangle or any of its 3 legs is selected, include all 3 legs
  const branchEntries = Object.keys(graph.branches);
  for (const bKey of branchEntries) {
    const bPos = parsePosKey(bKey);
    const incident = graph.segments.filter(
      (s) =>
        (s.p1.x === bPos.x && s.p1.y === bPos.y) ||
        (s.p2.x === bPos.x && s.p2.y === bPos.y)
    );
    if (inCellRect(bPos.x, bPos.y) || incident.some((s) => segIdSet.has(s.id))) {
      for (const s of incident) {
        segIdSet.add(s.id);
      }
    }
  }

  for (const cb of graph.customBranches || []) {
    const onLegs = findBranchLegSegments(graph.segments, cb.node, cb.onTarget) || [];
    const offLegs = findBranchLegSegments(graph.segments, cb.node, cb.offTarget) || [];
    const allLegs = [...onLegs, ...offLegs];
    if (inCellRect(cb.node.x, cb.node.y) || allLegs.some((s) => segIdSet.has(s.id))) {
      allLegs.forEach((s) => segIdSet.add(s.id));
    }
  }

  const partIdSet = new Set<string>();
  if (includeStandaloneParts) {
    for (const part of graph.standaloneParts || []) {
      if (
        part.pos.x >= minX - 0.5 &&
        part.pos.x <= maxX + 0.5 &&
        part.pos.y >= minY - 0.5 &&
        part.pos.y <= maxY + 0.5
      ) {
        partIdSet.add(part.id);
      }
    }
  }

  return {
    segIds: Array.from(segIdSet),
    partIds: Array.from(partIdSet),
  };
}

function getSegmentOccupiedInfo(seg: DrawSegment) {
  const nodeKeys = [posKey(seg.p1.x, seg.p1.y), posKey(seg.p2.x, seg.p2.y)];
  if (seg.curve) {
    const cg = getCurveGeometry(seg.p1, seg.p2, seg.curve);
    const curveZoneKeys = cg
      ? [
          posKey(cg.cx, cg.cy),
          posKey(cg.adj1.x, cg.adj1.y),
          posKey(cg.adj2.x, cg.adj2.y),
          posKey(cg.ctrlX, cg.ctrlY),
        ]
      : [];
    return {
      nodeKeys,
      midKey: null as string | null,
      curveZoneKeys,
      slashCorners: [] as string[],
      backslashCorners: [] as string[],
    };
  }

  const mx = (seg.p1.x + seg.p2.x) / 2;
  const my = (seg.p1.y + seg.p2.y) / 2;
  const dx = seg.p2.x - seg.p1.x;
  const dy = seg.p2.y - seg.p1.y;
  const slashCorners: string[] = [];
  const backslashCorners: string[] = [];
  if (dx !== 0 && dy !== 0) {
    const minX = Math.min(seg.p1.x, seg.p2.x);
    const minY = Math.min(seg.p1.y, seg.p2.y);
    if (dx * dy > 0) {
      slashCorners.push(posKey(minX, minY), posKey(minX + 1, minY + 1));
    } else {
      backslashCorners.push(posKey(minX, minY + 1), posKey(minX + 1, minY));
    }
  }

  return {
    nodeKeys,
    midKey: posKey(mx, my),
    curveZoneKeys: [] as string[],
    slashCorners,
    backslashCorners,
  };
}

export interface MultiTransformResult {
  candidate: DrawGraph | null;
  isValid: boolean;
  previewSegs: DrawSegment[];
  previewParts: StandalonePart[];
  nextSegIds: string[];
  nextPartIds: string[];
}

export function evaluateMultiMove(
  graph: DrawGraph,
  selectedSegIds: string[],
  selectedPartIds: string[],
  dx: number,
  dy: number,
  bounds: MapBounds,
  bugRailEnabled: boolean
): MultiTransformResult {
  const segIdSet = new Set(selectedSegIds);
  const partIdSet = new Set(selectedPartIds);
  const selectedSegs = graph.segments.filter((s) => segIdSet.has(s.id));
  const selectedParts = (graph.standaloneParts || []).filter((p) => partIdSet.has(p.id));

  if (dx === 0 && dy === 0) {
    return {
      candidate: null,
      isValid: true,
      previewSegs: selectedSegs,
      previewParts: selectedParts,
      nextSegIds: selectedSegIds,
      nextPartIds: selectedPartIds,
    };
  }

  const movedSegs: DrawSegment[] = selectedSegs.map((s) =>
    canonicalSegment(
      { x: s.p1.x + dx, y: s.p1.y + dy },
      { x: s.p2.x + dx, y: s.p2.y + dy },
      s.curve,
      s.block,
      getSegmentStubAttrs(s)
    )
  );
  const movedParts: StandalonePart[] = selectedParts.map((p) => ({
    ...p,
    pos: { x: p.pos.x + dx, y: p.pos.y + dy },
  }));

  // Bounds check on all moved segments & parts
  for (const s of movedSegs) {
    if (
      s.p1.x < bounds.minX ||
      s.p1.x > bounds.maxX ||
      s.p1.y < bounds.minY ||
      s.p1.y > bounds.maxY ||
      s.p2.x < bounds.minX ||
      s.p2.x > bounds.maxX ||
      s.p2.y < bounds.minY ||
      s.p2.y > bounds.maxY
    ) {
      return {
        candidate: null,
        isValid: false,
        previewSegs: movedSegs,
        previewParts: movedParts,
        nextSegIds: [],
        nextPartIds: [],
      };
    }
  }
  for (const p of movedParts) {
    if (
      p.pos.x < bounds.minX ||
      p.pos.x > bounds.maxX ||
      p.pos.y < bounds.minY ||
      p.pos.y > bounds.maxY
    ) {
      return {
        candidate: null,
        isValid: false,
        previewSegs: movedSegs,
        previewParts: movedParts,
        nextSegIds: [],
        nextPartIds: [],
      };
    }
  }

  const remainingSegsInitial = graph.segments.filter((s) => !segIdSet.has(s.id));
  const remainingPartsInitial = (graph.standaloneParts || []).filter((p) => !partIdSet.has(p.id));

  // Collect moved node/zone footprints
  const movedSegIdSet = new Set(movedSegs.map((s) => s.id));
  const movedMasks = computeNodeMasks(movedSegs);
  const movedNodeKeys = new Set<string>(movedMasks.keys());
  const movedMidKeys = new Set<string>();
  const movedCurveZoneKeys = new Set<string>();
  const movedSlashCorners = new Set<string>();
  const movedBackslashCorners = new Set<string>();

  for (const ms of movedSegs) {
    const info = getSegmentOccupiedInfo(ms);
    if (info.midKey) movedMidKeys.add(info.midKey);
    info.curveZoneKeys.forEach((zk) => movedCurveZoneKeys.add(zk));
    info.slashCorners.forEach((ck) => movedSlashCorners.add(ck));
    info.backslashCorners.forEach((ck) => movedBackslashCorners.add(ck));
  }

  // Carry branches whose node belonged to movedSegs (all 3 legs were moved or branch node had >=3 moved legs)
  const movedBranches: Record<string, Direction> = {};
  const movedBranchKeys = new Set<string>();
  const movedBranchZoneKeys = new Set<string>();

  Object.entries(graph.branches).forEach(([bKey, onDir]) => {
    const bPos = parsePosKey(bKey);
    const origIncident = graph.segments.filter(
      (s) =>
        (s.p1.x === bPos.x && s.p1.y === bPos.y) ||
        (s.p2.x === bPos.x && s.p2.y === bPos.y)
    );
    if (origIncident.length > 0 && origIncident.every((s) => segIdSet.has(s.id))) {
      const nbKey = posKey(bPos.x + dx, bPos.y + dy);
      movedBranches[nbKey] = onDir;
      movedBranchKeys.add(nbKey);
      const mask = movedMasks.get(nbKey) || 0;
      const offsets = BRANCH_EXTRA_ZONE_BY_MASK[mask];
      if (offsets) {
        offsets.forEach((off) => {
          movedBranchZoneKeys.add(posKey(bPos.x + dx + off.x, bPos.y + dy + off.y));
        });
      }
    }
  });

  // Carry open nodes that belonged solely to selected segments
  const movedOpenNodes: string[] = [];
  const openSet = new Set(graph.openNodes);
  for (const ok of openSet) {
    const op = parsePosKey(ok);
    const touchesRemaining = remainingSegsInitial.some(
      (s) => (s.p1.x === op.x && s.p1.y === op.y) || (s.p2.x === op.x && s.p2.y === op.y)
    );
    const touchesMovedOrig = selectedSegs.some(
      (s) => (s.p1.x === op.x && s.p1.y === op.y) || (s.p2.x === op.x && s.p2.y === op.y)
    );
    if (touchesMovedOrig && !touchesRemaining) {
      movedOpenNodes.push(posKey(op.x + dx, op.y + dy));
    }
  }

  // Remaining branches & their extra zones (in case movedSegs intrude on a remaining branch's extra zone)
  const remMasksInitial = computeNodeMasks(remainingSegsInitial);
  const remBranchExtraZoneOwners = new Map<string, Set<string>>();
  const remBranchNodeKeys = new Set<string>();
  Object.keys(graph.branches).forEach((bKey) => {
    const mask = remMasksInitial.get(bKey) || 0;
    if (!BRANCH_MASKS.has(mask)) return;
    remBranchNodeKeys.add(bKey);
    const bPos = parsePosKey(bKey);
    const offsets = BRANCH_EXTRA_ZONE_BY_MASK[mask] || [];
    offsets.forEach((off) => {
      const zk = posKey(bPos.x + off.x, bPos.y + off.y);
      if (!remBranchExtraZoneOwners.has(zk)) remBranchExtraZoneOwners.set(zk, new Set());
      remBranchExtraZoneOwners.get(zk)!.add(bKey);
    });
  });

  // Check if movedSegs intrude into any remaining branch's extra zone -> those remaining branches must be cleared
  const brokenRemBranches = new Set<string>();
  if (!bugRailEnabled) {
    const checkZoneIntrusion = (zk: string) => {
      const owners = remBranchExtraZoneOwners.get(zk);
      if (owners) owners.forEach((bk) => brokenRemBranches.add(bk));
    };
    movedNodeKeys.forEach(checkZoneIntrusion);
    movedMidKeys.forEach(checkZoneIntrusion);
    movedCurveZoneKeys.forEach(checkZoneIntrusion);
    movedBranchZoneKeys.forEach(checkZoneIntrusion);
  }

  // Filter out conflicting remaining segments
  let survivingRemainingSegs = remainingSegsInitial.filter((rSeg) => {
    if (movedSegIdSet.has(rSeg.id)) return false;

    const rInfo = getSegmentOccupiedInfo(rSeg);

    if (bugRailEnabled) {
      // In Bug Rail mode, overwrite segments with matching midpoint or matching curve zone
      if (rInfo.midKey && movedMidKeys.has(rInfo.midKey)) return false;
      if (rInfo.curveZoneKeys.some((zk) => movedCurveZoneKeys.has(zk))) return false;
      return true;
    }

    // Normal mode: remove any remaining segment that collides with movedSegs' footprints
    if (rInfo.nodeKeys.some((nk) => movedBranchKeys.has(nk))) return false;
    if (rInfo.nodeKeys.some((nk) => movedMidKeys.has(nk) || movedCurveZoneKeys.has(nk) || movedBranchZoneKeys.has(nk))) {
      return false;
    }
    if (
      rInfo.midKey &&
      (movedMidKeys.has(rInfo.midKey) ||
        movedNodeKeys.has(rInfo.midKey) ||
        movedCurveZoneKeys.has(rInfo.midKey) ||
        movedBranchZoneKeys.has(rInfo.midKey))
    ) {
      return false;
    }
    if (
      rInfo.curveZoneKeys.some(
        (zk) =>
          movedNodeKeys.has(zk) ||
          movedMidKeys.has(zk) ||
          movedCurveZoneKeys.has(zk) ||
          movedBranchZoneKeys.has(zk)
      )
    ) {
      return false;
    }
    if (rInfo.slashCorners.some((ck) => movedBackslashCorners.has(ck))) return false;
    if (rInfo.backslashCorners.some((ck) => movedSlashCorners.has(ck))) return false;

    // Remove legs of broken remaining branches
    if (rInfo.nodeKeys.some((nk) => brokenRemBranches.has(nk))) return false;

    // Adjacent branch check: a remaining segment connecting a remaining branch node to a moved node
    const [rk1, rk2] = rInfo.nodeKeys;
    if (
      (remBranchNodeKeys.has(rk1) && movedNodeKeys.has(rk2)) ||
      (remBranchNodeKeys.has(rk2) && movedNodeKeys.has(rk1))
    ) {
      return false;
    }

    return true;
  });

  // Normal mode: also resolve shared-node bitmask conflicts on surviving remaining segments
  if (!bugRailEnabled) {
    const badSharedNodes = new Set<string>();
    const combinedMasks = computeNodeMasks([...movedSegs, ...survivingRemainingSegs]);
    for (const nk of movedNodeKeys) {
      const mask = combinedMasks.get(nk) || 0;
      const bc = countBits(mask);
      if (bc > 3) {
        badSharedNodes.add(nk);
      } else if (bc === 3 && !BRANCH_MASKS.has(mask)) {
        badSharedNodes.add(nk);
      } else if (bc > 0 && bc < 3 && !NORMAL_NODE_TILES[mask]) {
        badSharedNodes.add(nk);
      }
    }
    if (badSharedNodes.size > 0) {
      survivingRemainingSegs = survivingRemainingSegs.filter((rSeg) => {
        const rk1 = posKey(rSeg.p1.x, rSeg.p1.y);
        const rk2 = posKey(rSeg.p2.x, rSeg.p2.y);
        return !badSharedNodes.has(rk1) && !badSharedNodes.has(rk2);
      });
    }
  }

  // Overwrite remaining standalone parts that overlap movedSegs or movedParts
  let survivingRemainingParts = remainingPartsInitial.filter((rp) => {
    for (const mp of movedParts) {
      if (Math.abs(rp.pos.x - mp.pos.x) < 0.5 && Math.abs(rp.pos.y - mp.pos.y) < 0.5) {
        return false;
      }
    }
    for (const ms of movedSegs) {
      if (distToCurveSegment(rp.pos.x, rp.pos.y, ms) <= 0.52) {
        return false;
      }
    }
    return true;
  });

  const movedCustomBranches: CustomBranch[] = [];
  const movedCustomBranchKeys = new Set<string>();
  for (const cb of graph.customBranches || []) {
    const onLegs = findBranchLegSegments(graph.segments, cb.node, cb.onTarget) || [];
    const offLegs = findBranchLegSegments(graph.segments, cb.node, cb.offTarget) || [];
    const allLegs = [...onLegs, ...offLegs];
    if (allLegs.length > 0 && allLegs.every((s) => segIdSet.has(s.id))) {
      const nbKey = posKey(cb.node.x + dx, cb.node.y + dy);
      movedCustomBranchKeys.add(nbKey);
      movedCustomBranches.push({
        node: { x: cb.node.x + dx, y: cb.node.y + dy },
        onTarget: { x: cb.onTarget.x + dx, y: cb.onTarget.y + dy },
        offTarget: { x: cb.offTarget.x + dx, y: cb.offTarget.y + dy },
        ...(cb.onOpen ? { onOpen: true } : {}),
        ...(cb.offOpen ? { offOpen: true } : {}),
      });
    }
  }

  const survivingCustomBranches: CustomBranch[] = [
    ...(graph.customBranches || []).filter(
      (cb) => !movedCustomBranchKeys.has(posKey(cb.node.x + dx, cb.node.y + dy))
    ),
    ...movedCustomBranches,
  ];

  // Merge branches (preserving remaining valid branches + moved branches)
  const mergedBranches: Record<string, Direction> = {};
  Object.entries(graph.branches).forEach(([k, dir]) => {
    if (!movedBranchKeys.has(k)) mergedBranches[k] = dir;
  });
  Object.entries(movedBranches).forEach(([k, dir]) => {
    mergedBranches[k] = dir;
  });

  const mergedOpenNodes = [
    ...graph.openNodes.filter((ok) => {
      const op = parsePosKey(ok);
      return survivingRemainingSegs.some(
        (s) => (s.p1.x === op.x && s.p1.y === op.y) || (s.p2.x === op.x && s.p2.y === op.y)
      );
    }),
    ...movedOpenNodes,
  ];

  let nextGraph = sanitizeGraph({
    segments: [...survivingRemainingSegs, ...movedSegs],
    openNodes: mergedOpenNodes,
    branches: mergedBranches,
    customBranches: survivingCustomBranches,
    standaloneParts: survivingRemainingParts,
  });

  // Moved standalone parts: snap onto surviving eligible rail if overlapping one, else stay standalone
  const finalStandaloneParts: StandalonePart[] = [...nextGraph.standaloneParts];
  const nextPartIds: string[] = [];
  const nextSegIdSet = new Set(movedSegs.map((s) => s.id));

  for (const mp of movedParts) {
    const snapSeg = findSnapSegmentForPart(nextGraph, mp.pos);
    if (snapSeg) {
      const towardEnd = computeBlockTowardEndForDir(snapSeg, mp.dir);
      const nextBlock: DrawBlock = {
        ...(mp.prefix ? { prefix: mp.prefix } : {}),
        towardEnd,
      };
      const updatedSeg = canonicalSegment(
        snapSeg.p1,
        snapSeg.p2,
        snapSeg.curve,
        nextBlock,
        getSegmentStubAttrs(snapSeg)
      );
      nextGraph = sanitizeGraph({
        ...nextGraph,
        segments: nextGraph.segments.map((s) => (s.id === snapSeg.id ? updatedSeg : s)),
      });
      nextSegIdSet.add(updatedSeg.id);
    } else {
      const newPart: StandalonePart = {
        ...mp,
        id: createStandalonePartId(),
      };
      finalStandaloneParts.push(newPart);
      nextPartIds.push(newPart.id);
    }
  }

  nextGraph = sanitizeGraph({
    ...nextGraph,
    standaloneParts: finalStandaloneParts,
  });

  const isValid = bugRailEnabled
    ? true
    : validateGraph(nextGraph, bounds, {
        bugRailEnabled: false,
        boundsCheckSegIds: nextSegIdSet,
        focusSegIds: nextSegIdSet,
      });

  return {
    candidate: isValid ? nextGraph : null,
    isValid,
    previewSegs: movedSegs,
    previewParts: movedParts,
    nextSegIds: Array.from(nextSegIdSet),
    nextPartIds,
  };
}

export function evaluateMultiCopy(
  graph: DrawGraph,
  selectedSegIds: string[],
  selectedPartIds: string[],
  dx: number,
  dy: number,
  bounds: MapBounds,
  bugRailEnabled: boolean
): MultiTransformResult {
  const segIdSet = new Set(selectedSegIds);
  const partIdSet = new Set(selectedPartIds);
  const selectedSegs = graph.segments.filter((s) => segIdSet.has(s.id));
  const selectedParts = (graph.standaloneParts || []).filter((p) => partIdSet.has(p.id));

  if (dx === 0 && dy === 0) {
    return {
      candidate: null,
      isValid: true,
      previewSegs: selectedSegs,
      previewParts: selectedParts,
      nextSegIds: selectedSegIds,
      nextPartIds: selectedPartIds,
    };
  }

  const copiedSegs: DrawSegment[] = selectedSegs.map((s) =>
    canonicalSegment(
      { x: s.p1.x + dx, y: s.p1.y + dy },
      { x: s.p2.x + dx, y: s.p2.y + dy },
      s.curve,
      s.block,
      getSegmentStubAttrs(s)
    )
  );
  const copiedParts: StandalonePart[] = selectedParts.map((p) => ({
    ...p,
    id: createStandalonePartId(),
    pos: { x: p.pos.x + dx, y: p.pos.y + dy },
  }));

  for (const s of copiedSegs) {
    if (
      s.p1.x < bounds.minX ||
      s.p1.x > bounds.maxX ||
      s.p1.y < bounds.minY ||
      s.p1.y > bounds.maxY ||
      s.p2.x < bounds.minX ||
      s.p2.x > bounds.maxX ||
      s.p2.y < bounds.minY ||
      s.p2.y > bounds.maxY
    ) {
      return {
        candidate: null,
        isValid: false,
        previewSegs: copiedSegs,
        previewParts: copiedParts,
        nextSegIds: selectedSegIds,
        nextPartIds: selectedPartIds,
      };
    }
  }
  for (const p of copiedParts) {
    if (
      p.pos.x < bounds.minX ||
      p.pos.x > bounds.maxX ||
      p.pos.y < bounds.minY ||
      p.pos.y > bounds.maxY
    ) {
      return {
        candidate: null,
        isValid: false,
        previewSegs: copiedSegs,
        previewParts: copiedParts,
        nextSegIds: selectedSegIds,
        nextPartIds: selectedPartIds,
      };
    }
  }

  const existingSegIds = new Set(graph.segments.map((s) => s.id));
  const hasDuplicateSeg = copiedSegs.some((s) => existingSegIds.has(s.id));
  if (!bugRailEnabled && hasDuplicateSeg) {
    return {
      candidate: null,
      isValid: false,
      previewSegs: copiedSegs,
      previewParts: copiedParts,
      nextSegIds: selectedSegIds,
      nextPartIds: selectedPartIds,
    };
  }

  const copiedBranches: Record<string, Direction> = { ...graph.branches };
  Object.entries(graph.branches).forEach(([bKey, onDir]) => {
    const bPos = parsePosKey(bKey);
    const origIncident = graph.segments.filter(
      (s) =>
        (s.p1.x === bPos.x && s.p1.y === bPos.y) ||
        (s.p2.x === bPos.x && s.p2.y === bPos.y)
    );
    if (origIncident.length > 0 && origIncident.every((s) => segIdSet.has(s.id))) {
      copiedBranches[posKey(bPos.x + dx, bPos.y + dy)] = onDir;
    }
  });

  const copiedOpenNodes: string[] = [...graph.openNodes];
  const openSet = new Set(graph.openNodes);
  for (const ok of openSet) {
    const op = parsePosKey(ok);
    const touchesSelected = selectedSegs.some(
      (s) => (s.p1.x === op.x && s.p1.y === op.y) || (s.p2.x === op.x && s.p2.y === op.y)
    );
    if (touchesSelected) {
      copiedOpenNodes.push(posKey(op.x + dx, op.y + dy));
    }
  }

  const copiedSegIdSet = new Set(copiedSegs.map((s) => s.id));

  const copiedCustomBranches: CustomBranch[] = [...(graph.customBranches || [])];
  for (const cb of graph.customBranches || []) {
    const onLegs = findBranchLegSegments(graph.segments, cb.node, cb.onTarget) || [];
    const offLegs = findBranchLegSegments(graph.segments, cb.node, cb.offTarget) || [];
    const allLegs = [...onLegs, ...offLegs];
    if (allLegs.length > 0 && allLegs.every((s) => segIdSet.has(s.id))) {
      copiedCustomBranches.push({
        node: { x: cb.node.x + dx, y: cb.node.y + dy },
        onTarget: { x: cb.onTarget.x + dx, y: cb.onTarget.y + dy },
        offTarget: { x: cb.offTarget.x + dx, y: cb.offTarget.y + dy },
        ...(cb.onOpen ? { onOpen: true } : {}),
        ...(cb.offOpen ? { offOpen: true } : {}),
      });
    }
  }

  let nextGraph = sanitizeGraph({
    segments: [...graph.segments, ...copiedSegs],
    openNodes: copiedOpenNodes,
    branches: copiedBranches,
    customBranches: copiedCustomBranches,
    standaloneParts: graph.standaloneParts,
  });

  const finalStandaloneParts: StandalonePart[] = [...nextGraph.standaloneParts];
  for (const cp of copiedParts) {
    const snapSeg = findSnapSegmentForPart(nextGraph, cp.pos);
    if (snapSeg) {
      const towardEnd = computeBlockTowardEndForDir(snapSeg, cp.dir);
      const nextBlock: DrawBlock = {
        ...(cp.prefix ? { prefix: cp.prefix } : {}),
        towardEnd,
      };
      const updatedSeg = canonicalSegment(
        snapSeg.p1,
        snapSeg.p2,
        snapSeg.curve,
        nextBlock,
        getSegmentStubAttrs(snapSeg)
      );
      nextGraph = sanitizeGraph({
        ...nextGraph,
        segments: nextGraph.segments.map((s) => (s.id === snapSeg.id ? updatedSeg : s)),
      });
    } else if (bugRailEnabled) {
      finalStandaloneParts.push(cp);
    } else {
      return {
        candidate: null,
        isValid: false,
        previewSegs: copiedSegs,
        previewParts: copiedParts,
        nextSegIds: selectedSegIds,
        nextPartIds: selectedPartIds,
      };
    }
  }

  nextGraph = sanitizeGraph({
    ...nextGraph,
    standaloneParts: finalStandaloneParts,
  });

  const isValid = bugRailEnabled
    ? true
    : validateGraph(nextGraph, bounds, {
        bugRailEnabled: false,
        boundsCheckSegIds: copiedSegIdSet,
        focusSegIds: copiedSegIdSet,
      });

  return {
    candidate: isValid ? nextGraph : null,
    isValid,
    previewSegs: copiedSegs,
    previewParts: copiedParts,
    nextSegIds: selectedSegIds,
    nextPartIds: selectedPartIds,
  };
}

