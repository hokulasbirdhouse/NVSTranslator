import { BRANCH_MASKS, CurveKind } from './railTiles';
import {
  BRANCH_OPTIONS_BY_MASK,
  CurveMenuOption,
  DIR_UNIT_VECTORS,
  Direction,
  DrawBlock,
  DrawGraph,
  DrawSegment,
  LongPressMenuTarget,
  MapBounds,
  StandalonePart,
  Vector,
  canonicalSegment,
  countBits,
  createStandalonePartId,
  getCurveGeometry,
  getCurveOptionsForSegment,
  getSegmentMidpoint,
  getSegmentStubAttrs,
  parsePosKey,
  posKey,
  rotateDirCW,
  vecToDir,
} from './types';
import {
  computeIncidentCounts,
  computeNodeMasks,
  isBranchDiagonalLeg,
  sanitizeGraph,
  validateGraph,
} from './graphValidation';

// --- Geometry & Hit Testing ---

function isWithinSegmentAABB(px: number, py: number, seg: DrawSegment, margin: number): boolean {
  const minX = seg.p1.x < seg.p2.x ? seg.p1.x : seg.p2.x;
  const maxX = seg.p1.x > seg.p2.x ? seg.p1.x : seg.p2.x;
  if (px < minX - margin || px > maxX + margin) return false;
  const minY = seg.p1.y < seg.p2.y ? seg.p1.y : seg.p2.y;
  const maxY = seg.p1.y > seg.p2.y ? seg.p1.y : seg.p2.y;
  return py >= minY - margin && py <= maxY + margin;
}

function segmentIntersectsAABB(
  seg: DrawSegment,
  minX: number,
  maxX: number,
  minY: number,
  maxY: number
): boolean {
  const sMinX = seg.p1.x < seg.p2.x ? seg.p1.x : seg.p2.x;
  const sMaxX = seg.p1.x > seg.p2.x ? seg.p1.x : seg.p2.x;
  if (sMaxX < minX || sMinX > maxX) return false;
  const sMinY = seg.p1.y < seg.p2.y ? seg.p1.y : seg.p2.y;
  const sMaxY = seg.p1.y > seg.p2.y ? seg.p1.y : seg.p2.y;
  return sMaxY >= minY && sMinY <= maxY;
}

function distToStraightSegment(
  px: number,
  py: number,
  x1: number,
  y1: number,
  x2: number,
  y2: number
): number {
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

export function findHitSegment(
  graph: DrawGraph,
  gx: number,
  gy: number,
  maxDist = 0.48
): DrawSegment | null {
  let bestSeg: DrawSegment | null = null;
  let bestDist = maxDist;
  for (const seg of graph.segments) {
    if (!isWithinSegmentAABB(gx, gy, seg, bestDist)) continue;
    const d = distToCurveSegment(gx, gy, seg);
    if (d < bestDist) {
      bestDist = d;
      bestSeg = seg;
    }
  }
  return bestSeg;
}

export function findBlockSegmentAt(
  graph: DrawGraph,
  gx: number,
  gy: number,
  maxDist = 0.52
): DrawSegment | null {
  let bestSeg: DrawSegment | null = null;
  let bestDist = maxDist;
  for (const seg of graph.segments) {
    if (!seg.block || !isWithinSegmentAABB(gx, gy, seg, bestDist)) continue;
    const mid = getSegmentMidpoint(seg);
    const d = Math.hypot(gx - mid.x, gy - mid.y);
    if (d < bestDist) {
      bestDist = d;
      bestSeg = seg;
    }
  }
  return bestSeg;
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
    if (Math.abs(gx - part.pos.x) > bestDist || Math.abs(gy - part.pos.y) > bestDist) continue;
    const d = Math.hypot(gx - part.pos.x, gy - part.pos.y);
    if (d <= bestDist) {
      bestDist = d;
      bestPart = part;
    }
  }
  return bestPart;
}

export function findNodeNear(
  graph: DrawGraph,
  gx: number,
  gy: number,
  maxDist = 0.48
): Vector | null {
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

export function findEndpointAt(
  graph: DrawGraph,
  gx: number,
  gy: number,
  maxDist = 0.55
): Vector | null {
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

export function findIncidentSegments(graph: DrawGraph, pos: Vector): DrawSegment[] {
  return graph.segments.filter(
    (s) =>
      (s.p1.x === pos.x && s.p1.y === pos.y) ||
      (s.p2.x === pos.x && s.p2.y === pos.y)
  );
}

export function findSnapSegmentForPart(graph: DrawGraph, pos: Vector): DrawSegment | null {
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

export function isPointerOnSelection(
  graph: DrawGraph,
  sel: { segIds: string[]; partIds: string[] },
  gx: number,
  gy: number,
  bugRailOn: boolean
): boolean {
  if (sel.segIds.length === 0 && sel.partIds.length === 0) return false;
  if (bugRailOn && sel.partIds.length > 0) {
    const partIdSet = new Set(sel.partIds);
    for (const p of graph.standaloneParts || []) {
      if (
        partIdSet.has(p.id) &&
        Math.abs(gx - p.pos.x) <= 0.56 &&
        Math.abs(gy - p.pos.y) <= 0.56
      ) {
        return true;
      }
    }
  }
  if (sel.segIds.length > 0) {
    const segIdSet = new Set(sel.segIds);
    for (const seg of graph.segments) {
      if (!segIdSet.has(seg.id)) continue;
      if (isWithinSegmentAABB(gx, gy, seg, 0.55) && distToCurveSegment(gx, gy, seg) <= 0.55) {
        return true;
      }
      if (seg.block && isWithinSegmentAABB(gx, gy, seg, 0.56)) {
        const mid = getSegmentMidpoint(seg);
        if (Math.abs(gx - mid.x) <= 0.56 && Math.abs(gy - mid.y) <= 0.56) return true;
      }
    }
  }
  return false;
}

// --- Block Direction Helpers ---

export function computeBlockTowardEndForDir(seg: DrawSegment, dir: Direction): 'p1' | 'p2' {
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

// --- Graph Mutations ---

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

export interface EraseStrokeOptions {
  bugRailEnabled: boolean;
  pendingSelection: { segIds: string[]; partIds: string[] } | null;
  erasedBlockSegIds: Set<string>;
  erasedStandaloneIds: Set<string>;
  erasedStandalonePosKeys: Set<string>;
}

export interface EraseStrokeResult {
  nextGraph: DrawGraph;
  changed: boolean;
  clearedSelection: boolean;
}

/**
 * Erases items continuously along the drag vector from `prevGrid` to `nextGrid`.
 * Pre-filters candidates against the stroke AABB and defers `sanitizeGraph` to run at most once at the end.
 */
export function eraseAlongStroke(
  graph: DrawGraph,
  prevGrid: Vector,
  nextGrid: Vector,
  options: EraseStrokeOptions
): EraseStrokeResult {
  const hitRadius = 0.52;
  const strokeMinX = Math.min(prevGrid.x, nextGrid.x) - hitRadius;
  const strokeMaxX = Math.max(prevGrid.x, nextGrid.x) + hitRadius;
  const strokeMinY = Math.min(prevGrid.y, nextGrid.y) - hitRadius;
  const strokeMaxY = Math.max(prevGrid.y, nextGrid.y) + hitRadius;

  const nearbySegs = graph.segments.filter((seg) =>
    segmentIntersectsAABB(seg, strokeMinX, strokeMaxX, strokeMinY, strokeMaxY)
  );
  const nearbyParts = options.bugRailEnabled
    ? (graph.standaloneParts || []).filter(
        (part) =>
          part.pos.x >= strokeMinX &&
          part.pos.x <= strokeMaxX &&
          part.pos.y >= strokeMinY &&
          part.pos.y <= strokeMaxY
      )
    : [];

  let pendingSelection = options.pendingSelection;
  if (!pendingSelection && nearbySegs.length === 0 && nearbyParts.length === 0) {
    return { nextGraph: graph, changed: false, clearedSelection: false };
  }

  const dx = nextGrid.x - prevGrid.x;
  const dy = nextGrid.y - prevGrid.y;
  const dist = Math.hypot(dx, dy);
  const samples = Math.max(1, Math.ceil(dist / 0.28));

  const removedSegIds = new Set<string>();
  const clearedBlockSegIds = new Set<string>();
  const removedPartIds = new Set<string>();
  let changed = false;
  let clearedSelection = false;

  for (let i = 1; i <= samples; i++) {
    const sx = prevGrid.x + (dx * i) / samples;
    const sy = prevGrid.y + (dy * i) / samples;

    if (
      pendingSelection &&
      isPointerOnSelection(graph, pendingSelection, sx, sy, options.bugRailEnabled)
    ) {
      for (const id of pendingSelection.segIds) removedSegIds.add(id);
      for (const id of pendingSelection.partIds) removedPartIds.add(id);
      pendingSelection = null;
      clearedSelection = true;
      changed = true;
      continue;
    }

    if (options.bugRailEnabled && nearbyParts.length > 0) {
      let bestPart: StandalonePart | null = null;
      let bestPartDist = hitRadius;
      for (const part of nearbyParts) {
        if (removedPartIds.has(part.id)) continue;
        if (Math.abs(sx - part.pos.x) > bestPartDist || Math.abs(sy - part.pos.y) > bestPartDist) {
          continue;
        }
        const d = Math.hypot(sx - part.pos.x, sy - part.pos.y);
        if (d <= bestPartDist) {
          bestPartDist = d;
          bestPart = part;
        }
      }
      if (bestPart) {
        const pk = posKey(bestPart.pos.x, bestPart.pos.y);
        if (
          !options.erasedStandaloneIds.has(bestPart.id) &&
          !options.erasedStandalonePosKeys.has(pk)
        ) {
          removedPartIds.add(bestPart.id);
          options.erasedStandaloneIds.add(bestPart.id);
          options.erasedStandalonePosKeys.add(pk);
          changed = true;
          continue;
        }
      }
    }

    let bestBlockSeg: DrawSegment | null = null;
    let bestBlockDist = hitRadius;
    for (const seg of nearbySegs) {
      if (
        removedSegIds.has(seg.id) ||
        !seg.block ||
        clearedBlockSegIds.has(seg.id) ||
        !isWithinSegmentAABB(sx, sy, seg, bestBlockDist)
      ) {
        continue;
      }
      const mid = getSegmentMidpoint(seg);
      const d = Math.hypot(sx - mid.x, sy - mid.y);
      if (d < bestBlockDist) {
        bestBlockDist = d;
        bestBlockSeg = seg;
      }
    }

    if (bestBlockSeg && !options.erasedBlockSegIds.has(bestBlockSeg.id)) {
      clearedBlockSegIds.add(bestBlockSeg.id);
      options.erasedBlockSegIds.add(bestBlockSeg.id);
      changed = true;
      continue;
    }

    let bestRailSeg: DrawSegment | null = null;
    let bestRailDist = hitRadius;
    for (const seg of nearbySegs) {
      if (removedSegIds.has(seg.id) || !isWithinSegmentAABB(sx, sy, seg, bestRailDist)) {
        continue;
      }
      const d = distToCurveSegment(sx, sy, seg);
      if (d < bestRailDist) {
        bestRailDist = d;
        bestRailSeg = seg;
      }
    }

    if (bestRailSeg && !options.erasedBlockSegIds.has(bestRailSeg.id)) {
      removedSegIds.add(bestRailSeg.id);
      changed = true;
    }
  }

  if (!changed) {
    return { nextGraph: graph, changed: false, clearedSelection: false };
  }

  const nextSegments: DrawSegment[] = [];
  for (const seg of graph.segments) {
    if (removedSegIds.has(seg.id)) continue;
    if (clearedBlockSegIds.has(seg.id)) {
      nextSegments.push(
        canonicalSegment(seg.p1, seg.p2, seg.curve, undefined, getSegmentStubAttrs(seg))
      );
    } else {
      nextSegments.push(seg);
    }
  }

  const nextStandaloneParts =
    removedPartIds.size > 0
      ? (graph.standaloneParts || []).filter((p) => !removedPartIds.has(p.id))
      : graph.standaloneParts;

  return {
    nextGraph: sanitizeGraph({
      ...graph,
      segments: nextSegments,
      standaloneParts: nextStandaloneParts,
    }),
    changed: true,
    clearedSelection,
  };
}

export function rotateStandalonePartDir(graph: DrawGraph, partId: string): DrawGraph {
  return sanitizeGraph({
    ...graph,
    standaloneParts: (graph.standaloneParts || []).map((p) =>
      p.id === partId ? { ...p, dir: rotateDirCW(p.dir) } : p
    ),
  });
}

export function setStandalonePartPrefix(
  graph: DrawGraph,
  partId: string,
  prefix: string
): DrawGraph {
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

export function setSegmentBlockPrefix(
  graph: DrawGraph,
  segId: string,
  prefix: string
): DrawGraph {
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
  if ((counts.get(key) || 0) !== 1 || graph.branches[key] || customBranchNodes.has(key)) {
    return graph;
  }

  const set = new Set(graph.openNodes);
  if (set.has(key)) set.delete(key);
  else set.add(key);

  return sanitizeGraph({
    ...graph,
    openNodes: Array.from(set),
  });
}

export function evaluatePartWarp(
  baseGraph: DrawGraph,
  origPos: Vector,
  origDir: Direction,
  prefix: string | undefined,
  dx: number,
  dy: number,
  mapBounds: MapBounds,
  bugRailEnabled: boolean,
  options: { disallowBlockOverwrite?: boolean } = {}
) {
  if (dx === 0 && dy === 0) {
    return {
      previewPos: origPos,
      previewDir: origDir,
      candidate: null as DrawGraph | null,
      isValid: true,
    };
  }

  const rawNewPos = { x: origPos.x + dx, y: origPos.y + dy };
  const snapSeg = findSnapSegmentForPart(baseGraph, rawNewPos);
  if (snapSeg) {
    if (options.disallowBlockOverwrite && snapSeg.block) {
      return {
        previewPos: getSegmentMidpoint(snapSeg),
        previewDir: origDir,
        candidate: null as DrawGraph | null,
        isValid: false,
      };
    }
    const towardEnd = computeBlockTowardEndForDir(snapSeg, origDir);
    const nextBlock = { ...(prefix ? { prefix } : {}), towardEnd };
    const nextSeg = canonicalSegment(
      snapSeg.p1,
      snapSeg.p2,
      snapSeg.curve,
      nextBlock,
      getSegmentStubAttrs(snapSeg)
    );
    const candidate = sanitizeGraph({
      ...baseGraph,
      segments: baseGraph.segments.map((s) => (s.id === snapSeg.id ? nextSeg : s)),
    });
    return {
      previewPos: getSegmentMidpoint(snapSeg),
      previewDir: getBlockDirection(nextSeg),
      candidate,
      isValid: true,
    };
  }

  if (!bugRailEnabled) {
    return {
      previewPos: rawNewPos,
      previewDir: origDir,
      candidate: null as DrawGraph | null,
      isValid: false,
    };
  }

  const inBounds =
    rawNewPos.x >= mapBounds.minX &&
    rawNewPos.x <= mapBounds.maxX &&
    rawNewPos.y >= mapBounds.minY &&
    rawNewPos.y <= mapBounds.maxY;
  if (!inBounds) {
    return {
      previewPos: rawNewPos,
      previewDir: origDir,
      candidate: null as DrawGraph | null,
      isValid: false,
    };
  }

  const newPart: StandalonePart = {
    id: createStandalonePartId(),
    pos: rawNewPos,
    ...(prefix ? { prefix } : {}),
    dir: origDir,
  };
  const candidate = sanitizeGraph({
    ...baseGraph,
    standaloneParts: [...(baseGraph.standaloneParts || []), newPart],
  });
  return {
    previewPos: rawNewPos,
    previewDir: origDir,
    candidate,
    isValid: true,
  };
}

// --- Long-Press / Right-Click Target Resolution ---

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
