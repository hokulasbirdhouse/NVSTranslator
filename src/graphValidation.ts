import { BRANCH_MASKS, NORMAL_NODE_TILES } from './railTiles';
import {
  BRANCH_EXTRA_ZONE_BY_MASK,
  BRANCH_OPTIONS_BY_MASK,
  BRANCH_STRAIGHT_DIR,
  CustomBranch,
  DIR_BITS,
  Direction,
  DrawGraph,
  DrawSegment,
  MapBounds,
  StandalonePart,
  Vector,
  canonicalSegment,
  countBits,
  createStandalonePartId,
  dedupeDirs,
  getCurveGeometry,
  getSegmentStubAttrs,
  parsePosKey,
  posKey,
  vecToDir,
} from './types';

// --- Node Mask & Topology Helpers ---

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

export function computeIncidentCounts(segments: DrawSegment[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const s of segments) {
    const k1 = posKey(s.p1.x, s.p1.y);
    const k2 = posKey(s.p2.x, s.p2.y);
    counts.set(k1, (counts.get(k1) || 0) + 1);
    counts.set(k2, (counts.get(k2) || 0) + 1);
  }
  return counts;
}

export function findBranchLegSegments(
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

// --- Graph Normalization ---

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

// --- Graph Validation ---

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
