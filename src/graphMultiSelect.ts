import { BRANCH_MASKS, NORMAL_NODE_TILES } from './railTiles';
import {
  BRANCH_EXTRA_ZONE_BY_MASK,
  CustomBranch,
  Direction,
  DrawBlock,
  DrawGraph,
  DrawSegment,
  MapBounds,
  StandalonePart,
  canonicalSegment,
  countBits,
  createStandalonePartId,
  getCurveGeometry,
  getSegmentStubAttrs,
  parsePosKey,
  posKey,
} from './types';
import {
  computeNodeMasks,
  findBranchLegSegments,
  sanitizeGraph,
  validateGraph,
} from './graphValidation';
import {
  computeBlockTowardEndForDir,
  distToCurveSegment,
  findSnapSegmentForPart,
} from './graphEdit';

// --- Rectangle Selection ---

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
      if (
        inCellRect(seg.p1.x, seg.p1.y) ||
        inCellRect(seg.p2.x, seg.p2.y) ||
        inCellRect(mid.x, mid.y)
      ) {
        segIdSet.add(seg.id);
      }
    }
  }

  // Expand Y-branches: if a branch node is in the rectangle or any of its 3 legs is selected, include all 3 legs
  for (const bKey of Object.keys(graph.branches)) {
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

// --- Multi-Move / Multi-Copy Evaluation ---

export interface MultiTransformResult {
  candidate: DrawGraph | null;
  isValid: boolean;
  previewSegs: DrawSegment[];
  previewParts: StandalonePart[];
  nextSegIds: string[];
  nextPartIds: string[];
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

  let survivingRemainingSegs = remainingSegsInitial.filter((rSeg) => {
    if (movedSegIdSet.has(rSeg.id)) return false;

    const rInfo = getSegmentOccupiedInfo(rSeg);

    if (bugRailEnabled) {
      if (rInfo.midKey && movedMidKeys.has(rInfo.midKey)) return false;
      if (rInfo.curveZoneKeys.some((zk) => movedCurveZoneKeys.has(zk))) return false;
      return true;
    }

    if (rInfo.nodeKeys.some((nk) => movedBranchKeys.has(nk))) return false;
    if (
      rInfo.nodeKeys.some(
        (nk) =>
          movedMidKeys.has(nk) || movedCurveZoneKeys.has(nk) || movedBranchZoneKeys.has(nk)
      )
    ) {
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

    if (rInfo.nodeKeys.some((nk) => brokenRemBranches.has(nk))) return false;

    const [rk1, rk2] = rInfo.nodeKeys;
    if (
      (remBranchNodeKeys.has(rk1) && movedNodeKeys.has(rk2)) ||
      (remBranchNodeKeys.has(rk2) && movedNodeKeys.has(rk1))
    ) {
      return false;
    }

    return true;
  });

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

  const survivingRemainingParts = remainingPartsInitial.filter((rp) => {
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
