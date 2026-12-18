import {
  BRANCH_MASKS,
  CURVE_TILES,
  EDGE_TILES,
  NORMAL_NODE_TILES,
  OFF_EDGE_TILES,
  OFF_NODE_TILES,
  OPEN_END_TILES,
} from './railTiles';
import {
  ALL_DIRS,
  BRANCH_EXTRA_ZONE_BY_MASK,
  BRANCH_OPTIONS_BY_MASK,
  CellState,
  CustomBranch,
  DIR_BITS,
  Direction,
  DrawBlock,
  DrawGraph,
  DrawSegment,
  MapMode,
  ParseResult,
  RailPath,
  StandalonePart,
  Vector,
  canonicalSegment,
  countBits,
  createStandalonePartId,
  dedupeDirs,
  getCurveGeometry,
  getSegEndDir,
  parsePosKey,
  posKey,
  vecToDir,
} from './types';
import {
  computeIncidentCounts,
  computeNodeMasks,
  findBranchLegSegments,
  sanitizeGraph,
} from './graphValidation';

export const EMPTY_RENDER_SIG = '##';

// --- Standalone Section Parsing ---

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

// --- NVS String Parser ---

const parseVector = (s: string): Vector => {
  const m = s.match(/\((-?\d+),(-?\d+)\)/);
  return m ? { x: parseInt(m[1], 10), y: parseInt(m[2], 10) } : { x: 0, y: 0 };
};

export function parseNVS(code: string): ParseResult {
  const cleanCode = code.replace(/\s+/g, '');
  let origin: Vector = { x: 0, y: 0 };
  let requestedOrigin: { x?: number; y?: number } = {};
  let pathsCode = cleanCode;

  // 1. Extract Origin
  const originMatch = cleanCode.match(/^(\((-?\d+),(-?\d+)\)|(-?\d+))?\//);
  if (originMatch) {
    if (originMatch[2] && originMatch[3]) {
      const rx = parseInt(originMatch[2], 10);
      const ry = parseInt(originMatch[3], 10);
      origin = { x: rx, y: ry };
      requestedOrigin = { x: rx, y: ry };
    } else if (originMatch[4]) {
      const ry = parseInt(originMatch[4], 10);
      origin = { x: 0, y: ry };
      requestedOrigin = { y: ry };
    }
    pathsCode = cleanCode.substring(originMatch[0].length);
  }

  let standaloneParts: StandalonePart[] = [];
  const trailingSlashIdx = pathsCode.indexOf('/');
  if (trailingSlashIdx !== -1) {
    standaloneParts = parseStandaloneSection(pathsCode.slice(trailingSlashIdx + 1));
    pathsCode = pathsCode.slice(0, trailingSlashIdx);
  } else if (originMatch && isStandaloneSectionText(pathsCode, !originMatch[1])) {
    standaloneParts = parseStandaloneSection(pathsCode);
    pathsCode = '';
  }

  const pathStrings = pathsCode.split(';').filter((s) => s.length > 0);
  const paths: RailPath[] = [];
  let lastPathEnd: Vector = { x: 0, y: 0 };

  pathStrings.forEach((pathStr) => {
    const railPath: RailPath = [];
    let currentPos: Vector = { ...lastPathEnd };

    const startMatch = pathStr.match(/^\((-?\d+),(-?\d+)\)/);
    if (startMatch) {
      currentPos = {
        x: lastPathEnd.x + parseInt(startMatch[1], 10),
        y: lastPathEnd.y + parseInt(startMatch[2], 10),
      };
      railPath.push({ pos: { ...currentPos }, attr: {} });
      pathStr = pathStr.substring(startMatch[0].length);
    }

    const tokenRegex = /(\[.*?\]\^\d+)|(b\[.*?\])|(\(-?\d+,-?\d+\))|(ne|nw|se|sw|[ewsn])|(\*|\^|_|[A-Z]?[←→])/g;
    let match: RegExpExecArray | null;

    while ((match = tokenRegex.exec(pathStr)) !== null) {
      const token = match[0];
      const lastNode = railPath[railPath.length - 1];

      if (token.startsWith('[')) {
        const repMatch = token.match(/\[(.*?)\]\^(\d+)/);
        if (repMatch) {
          const subContent = repMatch[1];
          const count = parseInt(repMatch[2], 10);
          const subTokens = subContent.match(/(\(-?\d+,-?\d+\))|(ne|nw|se|sw|[ewsn])|(\*|\^|_|[A-Z]?[←→])/g) || [];

          for (let i = 0; i < count; i++) {
            subTokens.forEach((subToken) => {
              const nextLast = railPath[railPath.length - 1];
              if (subToken.startsWith('(')) {
                const vec = parseVector(subToken);
                currentPos = { x: currentPos.x + vec.x, y: currentPos.y + vec.y };
                railPath.push({ pos: { ...currentPos }, attr: {} });
              } else if (/^(ne|nw|se|sw|[ewsn])$/.test(subToken)) {
                if (nextLast) {
                  if (!nextLast.attr.directions) nextLast.attr.directions = [];
                  nextLast.attr.directions.push(subToken as Direction);
                }
              } else if (subToken === '*') {
                if (nextLast) nextLast.attr.isOpen = true;
              } else if (subToken === '^' || subToken === '_') {
                if (nextLast) nextLast.attr.curve = subToken === '^' ? 'up' : 'down';
              } else if (subToken.endsWith('←') || subToken.endsWith('→')) {
                const isLeft = subToken.endsWith('←');
                const prefix = subToken.length > 1 ? subToken[0] : undefined;
                if (nextLast) {
                  nextLast.attr.hasBlock = isLeft ? 'left' : 'right';
                  nextLast.attr.blockPrefix = prefix;
                }
              }
            });
          }
        }
      } else if (token.startsWith('b[')) {
        const inner = token.slice(2, -1);
        const coordMatches = [...inner.matchAll(/\((-?\d+),(-?\d+)\)([^()]*)/g)];
        if (coordMatches.length >= 2 && lastNode) {
          lastNode.attr.isBranch = true;

          const m1 = coordMatches[0];
          lastNode.attr.branchOn = { x: parseInt(m1[1], 10), y: parseInt(m1[2], 10) };
          const mod1 = m1[3] || '';
          lastNode.attr.branchOnOpen = mod1.includes('*');
          const dirs1 = [...mod1.matchAll(/ne|nw|se|sw|[ewsn]/g)].map((m) => m[0] as Direction);
          if (dirs1.length > 0) lastNode.attr.branchOnDirections = dirs1;

          const m2 = coordMatches[1];
          lastNode.attr.branchOff = { x: parseInt(m2[1], 10), y: parseInt(m2[2], 10) };
          const mod2 = m2[3] || '';
          lastNode.attr.branchOffOpen = mod2.includes('*');
          const dirs2 = [...mod2.matchAll(/ne|nw|se|sw|[ewsn]/g)].map((m) => m[0] as Direction);
          if (dirs2.length > 0) lastNode.attr.branchOffDirections = dirs2;
        }
      } else if (token.startsWith('(')) {
        const vec = parseVector(token);
        const absDx = Math.abs(vec.x);
        const absDy = Math.abs(vec.y);

        // Decompose (±2k, ±2k), (±2k, 0), (0, ±2k) into multiple (±2, ±2/0) segments
        if ((absDx === absDy || absDx === 0 || absDy === 0) && absDx % 2 === 0 && absDy % 2 === 0) {
          const k = Math.max(absDx, absDy) / 2;
          if (k > 0) {
            const stepX = vec.x / k;
            const stepY = vec.y / k;
            for (let i = 0; i < k; i++) {
              currentPos = { x: currentPos.x + stepX, y: currentPos.y + stepY };
              railPath.push({ pos: { ...currentPos }, attr: {} });
            }
          }
        } else {
          currentPos = { x: currentPos.x + vec.x, y: currentPos.y + vec.y };
          railPath.push({ pos: { ...currentPos }, attr: {} });
        }
      } else if (/^(ne|nw|se|sw|[ewsn])$/.test(token)) {
        if (lastNode) {
          if (!lastNode.attr.directions) lastNode.attr.directions = [];
          lastNode.attr.directions.push(token as Direction);
        }
      } else if (token === '*') {
        if (lastNode) lastNode.attr.isOpen = true;
      } else if (token === '^' || token === '_') {
        if (lastNode) lastNode.attr.curve = token === '^' ? 'up' : 'down';
      } else if (token.endsWith('←') || token.endsWith('→')) {
        const isLeft = token.endsWith('←');
        const prefix = token.length > 1 ? token[0] : undefined;
        if (lastNode) {
          lastNode.attr.hasBlock = isLeft ? 'left' : 'right';
          lastNode.attr.blockPrefix = prefix;
        }
      }
    }
    if (railPath.length > 0) {
      lastPathEnd = railPath[railPath.length - 1].pos;
    }
    paths.push(railPath);
  });

  return { origin, paths, requestedOrigin, standaloneParts };
}

// --- Cell Map & Visual Signature Evaluation ---

export function computeDiagramRenderState(
  paths: RailPath[],
  standaloneParts: StandalonePart[],
  bugRailEnabled: boolean
): { cellMap: Map<string, CellState>; visualSignature: string } {
  const existingRailStubs = new Set<string>();
  const uniqueSegs = new Map<string, [Vector, Vector]>();
  const branchNodesSet = new Set<string>();

  const registerUniqueSeg = (a: Vector, b: Vector, curve?: 'up' | 'down') => {
    if (a.x === b.x && a.y === b.y) return;
    const swap = a.x > b.x || (a.x === b.x && a.y > b.y);
    const p1 = swap ? b : a;
    const p2 = swap ? a : b;
    const key = `${p1.x},${p1.y}_${p2.x},${p2.y}${curve ? `_${curve}` : ''}`;
    if (!uniqueSegs.has(key)) uniqueSegs.set(key, [p1, p2]);
  };

  const recordStraightStubs = (originPos: Vector, dx: number, dy: number) => {
    const steps = Math.max(Math.abs(dx), Math.abs(dy));
    if (steps <= 0) return;
    const stepX = dx / steps;
    const stepY = dy / steps;
    for (let s = 0; s < steps; s++) {
      const curX = Math.round(originPos.x + s * stepX);
      const curY = Math.round(originPos.y + s * stepY);
      const fwd = vecToDir(stepX, stepY);
      if (fwd) existingRailStubs.add(`${curX},${curY}_${fwd}`);
    }
    for (let s = 1; s <= steps; s++) {
      const curX = Math.round(originPos.x + s * stepX);
      const curY = Math.round(originPos.y + s * stepY);
      const bwd = vecToDir(-stepX, -stepY);
      if (bwd) existingRailStubs.add(`${curX},${curY}_${bwd}`);
    }
  };

  paths.forEach((path) => {
    for (let i = 0; i < path.length - 1; i++) {
      const n1 = path[i];
      const n2 = path[i + 1];
      registerUniqueSeg(n1.pos, n2.pos, n1.attr.curve);
      if (n1.attr.curve) {
        const cg = getCurveGeometry(n1.pos, n2.pos, n1.attr.curve);
        if (cg) {
          if (cg.dir1) existingRailStubs.add(`${n1.pos.x},${n1.pos.y}_${cg.dir1}`);
          if (cg.dir2) existingRailStubs.add(`${n2.pos.x},${n2.pos.y}_${cg.dir2}`);
        }
      } else {
        recordStraightStubs(n1.pos, n2.pos.x - n1.pos.x, n2.pos.y - n1.pos.y);
      }
    }
  });

  paths.forEach((path) => {
    path.forEach((node) => {
      if (node.attr.isBranch) {
        if (node.attr.branchOn || node.attr.branchOff) {
          branchNodesSet.add(`${node.pos.x},${node.pos.y}`);
        }
        if (node.attr.branchOn) {
          const dx = node.attr.branchOn.x;
          const dy = node.attr.branchOn.y;
          registerUniqueSeg(node.pos, { x: node.pos.x + dx, y: node.pos.y + dy });
          recordStraightStubs(node.pos, dx, dy);
        }
        if (node.attr.branchOff) {
          const dx = node.attr.branchOff.x;
          const dy = node.attr.branchOff.y;
          registerUniqueSeg(node.pos, { x: node.pos.x + dx, y: node.pos.y + dy });
          recordStraightStubs(node.pos, dx, dy);
        }
      }
    });
  });

  const nodeSegmentDegree = new Map<string, number>();
  uniqueSegs.forEach(([p1, p2]) => {
    const k1 = `${p1.x},${p1.y}`;
    const k2 = `${p2.x},${p2.y}`;
    nodeSegmentDegree.set(k1, (nodeSegmentDegree.get(k1) || 0) + 1);
    nodeSegmentDegree.set(k2, (nodeSegmentDegree.get(k2) || 0) + 1);
  });

  const erasedStubs = new Set<string>();
  const addedStubs: { pos: Vector; dir: Direction }[] = [];

  if (bugRailEnabled) {
    const classifyAnnotation = (pos: Vector, dir: Direction) => {
      const key = `${pos.x},${pos.y}_${dir}`;
      if (existingRailStubs.has(key)) {
        erasedStubs.add(key);
      } else {
        const pKey = `${pos.x},${pos.y}`;
        if ((nodeSegmentDegree.get(pKey) || 0) === 1 && !branchNodesSet.has(pKey)) {
          addedStubs.push({ pos, dir });
        }
      }
    };

    paths.forEach((path) => {
      path.forEach((node) => {
        if (node.attr.directions && node.attr.directions.length > 0) {
          node.attr.directions.forEach((dir) => classifyAnnotation(node.pos, dir));
        }
        if (node.attr.isBranch) {
          if (node.attr.branchOn && node.attr.branchOnDirections) {
            const vOn = { x: node.pos.x + node.attr.branchOn.x, y: node.pos.y + node.attr.branchOn.y };
            node.attr.branchOnDirections.forEach((dir) => classifyAnnotation(vOn, dir));
          }
          if (node.attr.branchOff && node.attr.branchOffDirections) {
            const vOff = { x: node.pos.x + node.attr.branchOff.x, y: node.pos.y + node.attr.branchOff.y };
            node.attr.branchOffDirections.forEach((dir) => classifyAnnotation(vOff, dir));
          }
        }
      });
    });
  }

  const cellMap = new Map<string, CellState>();
  const getCell = (x: number, y: number): CellState => {
    const key = `${x},${y}`;
    let cell = cellMap.get(key);
    if (!cell) {
      cell = {
        x,
        y,
        solidMask: 0,
        edgeMask: 0,
        offEdgeMask: 0,
        curveSrcs: [],
        curveZoneCount: 0,
        branchZoneCount: 0,
        isBranch: false,
        isOffTarget: false,
        isOpen: false,
        isEnd: false,
        hasErasedLine: false,
        isError: false,
      };
      cellMap.set(key, cell);
    }
    return cell;
  };

  const addStubToCell = (x: number, y: number, dir: Direction) => {
    const key = `${x},${y}_${dir}`;
    const cell = getCell(x, y);
    if (erasedStubs.has(key)) {
      cell.hasErasedLine = true;
    } else {
      cell.solidMask |= DIR_BITS[dir];
    }
  };

  const segmentEndpoints: Array<[Vector, Vector]> = [];
  paths.forEach((path) => {
    path.forEach((node, nodeIdx) => {
      const cell = getCell(node.pos.x, node.pos.y);
      if (node.attr.isOpen) cell.isOpen = true;
      if (nodeIdx === 0 || nodeIdx === path.length - 1) cell.isEnd = true;
      if (node.attr.isBranch) cell.isBranch = true;

      ALL_DIRS.forEach((d) => {
        if (erasedStubs.has(`${node.pos.x},${node.pos.y}_${d}`)) {
          cell.hasErasedLine = true;
        }
      });
    });

    for (let i = 0; i < path.length - 1; i++) {
      const n1 = path[i];
      const n2 = path[i + 1];
      segmentEndpoints.push([n1.pos, n2.pos]);

      if (n1.attr.curve) {
        const cg = getCurveGeometry(n1.pos, n2.pos, n1.attr.curve);
        if (cg) {
          if (cg.dir1) addStubToCell(n1.pos.x, n1.pos.y, cg.dir1);
          if (cg.dir2) addStubToCell(n2.pos.x, n2.pos.y, cg.dir2);

          const curveDef = CURVE_TILES[cg.kind];
          const cCell = getCell(cg.cx, cg.cy);
          cCell.curveSrcs.push(curveDef.centerSrc);
          cCell.curveZoneCount += 1;

          const a1Cell = getCell(cg.cx + curveDef.adj1.dx, cg.cy + curveDef.adj1.dy);
          a1Cell.curveSrcs.push(curveDef.adj1.src);
          a1Cell.curveZoneCount += 1;

          const a2Cell = getCell(cg.cx + curveDef.adj2.dx, cg.cy + curveDef.adj2.dy);
          a2Cell.curveSrcs.push(curveDef.adj2.src);
          a2Cell.curveZoneCount += 1;

          getCell(cg.ctrlX, cg.ctrlY).curveZoneCount += 1;
        } else {
          getCell(n1.pos.x, n1.pos.y).isError = true;
          getCell(n2.pos.x, n2.pos.y).isError = true;
        }
      } else {
        const dx = n2.pos.x - n1.pos.x;
        const dy = n2.pos.y - n1.pos.y;
        const absDx = Math.abs(dx);
        const absDy = Math.abs(dy);
        const isAxisOrDiag = absDx === 0 || absDy === 0 || absDx === absDy;
        const isOddLength = absDx % 2 !== 0 || absDy % 2 !== 0;
        const steps = Math.max(absDx, absDy);

        if (steps > 0 && isAxisOrDiag) {
          const stepX = Math.sign(dx);
          const stepY = Math.sign(dy);
          if (!bugRailEnabled && isOddLength) {
            for (let s = 1; s <= steps; s++) {
              getCell(n1.pos.x + s * stepX, n1.pos.y + s * stepY).isError = true;
            }
          } else {
            const fwdDir = vecToDir(stepX, stepY);
            const bwdDir = vecToDir(-stepX, -stepY);

            if (fwdDir) addStubToCell(n1.pos.x, n1.pos.y, fwdDir);
            if (bwdDir) addStubToCell(n2.pos.x, n2.pos.y, bwdDir);

            if (fwdDir && bwdDir) {
              const pairMask = DIR_BITS[fwdDir] | DIR_BITS[bwdDir];
              for (let s = 1; s < steps; s++) {
                const curX = n1.pos.x + s * stepX;
                const curY = n1.pos.y + s * stepY;
                getCell(curX, curY).edgeMask |= pairMask;
              }
            }
          }
        } else if (steps > 0) {
          getCell(n1.pos.x, n1.pos.y).isError = true;
          getCell(n2.pos.x, n2.pos.y).isError = true;
        }
      }
    }

    path.forEach((node) => {
      if (node.attr.isBranch) {
        if (node.attr.branchOn) {
          const dx = node.attr.branchOn.x;
          const dy = node.attr.branchOn.y;
          const absDx = Math.abs(dx);
          const absDy = Math.abs(dy);
          const isAxisOrDiag = absDx === 0 || absDy === 0 || absDx === absDy;
          const isOddLength = absDx % 2 !== 0 || absDy % 2 !== 0;
          const steps = Math.max(absDx, absDy);
          if (steps > 0 && isAxisOrDiag) {
            const stepX = Math.sign(dx);
            const stepY = Math.sign(dy);
            if (!bugRailEnabled && isOddLength) {
              for (let s = 1; s <= steps; s++) {
                getCell(node.pos.x + s * stepX, node.pos.y + s * stepY).isError = true;
              }
            } else {
              const fwdDir = vecToDir(stepX, stepY);
              const bwdDir = vecToDir(-stepX, -stepY);
              if (fwdDir) addStubToCell(node.pos.x, node.pos.y, fwdDir);

              const vOnX = node.pos.x + dx;
              const vOnY = node.pos.y + dy;
              segmentEndpoints.push([node.pos, { x: vOnX, y: vOnY }]);
              const vOnCell = getCell(vOnX, vOnY);
              vOnCell.isEnd = true;
              if (node.attr.branchOnOpen) vOnCell.isOpen = true;
              if (bwdDir) addStubToCell(vOnX, vOnY, bwdDir);

              if (fwdDir && bwdDir) {
                const pairMask = DIR_BITS[fwdDir] | DIR_BITS[bwdDir];
                for (let s = 1; s < steps; s++) {
                  const curX = node.pos.x + s * stepX;
                  const curY = node.pos.y + s * stepY;
                  getCell(curX, curY).edgeMask |= pairMask;
                }
              }
            }
          } else if (steps > 0) {
            getCell(node.pos.x, node.pos.y).isError = true;
            getCell(node.pos.x + dx, node.pos.y + dy).isError = true;
          }
        }

        if (node.attr.branchOff) {
          const dx = node.attr.branchOff.x;
          const dy = node.attr.branchOff.y;
          const absDx = Math.abs(dx);
          const absDy = Math.abs(dy);
          const isAxisOrDiag = absDx === 0 || absDy === 0 || absDx === absDy;
          const isOddLength = absDx % 2 !== 0 || absDy % 2 !== 0;
          const steps = Math.max(absDx, absDy);
          if (steps > 0 && isAxisOrDiag) {
            const stepX = Math.sign(dx);
            const stepY = Math.sign(dy);
            if (!bugRailEnabled && isOddLength) {
              for (let s = 1; s <= steps; s++) {
                getCell(node.pos.x + s * stepX, node.pos.y + s * stepY).isError = true;
              }
            } else {
              const fwdDir = vecToDir(stepX, stepY);
              const bwdDir = vecToDir(-stepX, -stepY);
              if (fwdDir) addStubToCell(node.pos.x, node.pos.y, fwdDir);

              if (fwdDir && bwdDir) {
                const pairMask = DIR_BITS[fwdDir] | DIR_BITS[bwdDir];
                for (let s = 1; s < steps; s++) {
                  const curX = node.pos.x + s * stepX;
                  const curY = node.pos.y + s * stepY;
                  getCell(curX, curY).offEdgeMask |= pairMask;
                }
              }

              const vOffX = node.pos.x + dx;
              const vOffY = node.pos.y + dy;
              segmentEndpoints.push([node.pos, { x: vOffX, y: vOffY }]);
              const vOffCell = getCell(vOffX, vOffY);
              vOffCell.isOffTarget = true;
              vOffCell.isEnd = true;
              if (node.attr.branchOffOpen) vOffCell.isOpen = true;
              if (bwdDir) addStubToCell(vOffX, vOffY, bwdDir);
            }
          } else if (steps > 0) {
            getCell(node.pos.x, node.pos.y).isError = true;
            getCell(node.pos.x + dx, node.pos.y + dy).isError = true;
          }
        }
      }
    });
  });

  addedStubs.forEach(({ pos, dir }) => {
    const cell = getCell(pos.x, pos.y);
    cell.solidMask |= DIR_BITS[dir];
  });

  if (!bugRailEnabled) {
    segmentEndpoints.forEach(([p1, p2]) => {
      const c1 = cellMap.get(`${p1.x},${p1.y}`);
      const c2 = cellMap.get(`${p2.x},${p2.y}`);
      if (c1?.isBranch && c2?.isBranch) {
        c1.isError = true;
        c2.isError = true;
      }
    });

    const branchCellsSnapshot = Array.from(cellMap.values()).filter(
      (c) => c.isBranch && BRANCH_MASKS.has(c.solidMask)
    );
    branchCellsSnapshot.forEach((bc) => {
      const offsets = BRANCH_EXTRA_ZONE_BY_MASK[bc.solidMask];
      if (!offsets) return;
      offsets.forEach((off) => {
        getCell(bc.x + off.x, bc.y + off.y).branchZoneCount += 1;
      });
    });

    cellMap.forEach((cell) => {
      if (cell.solidMask !== 0 && (cell.edgeMask !== 0 || cell.offEdgeMask !== 0)) {
        cell.isError = true;
      }
    });
  }

  cellMap.forEach((cell) => {
    if (cell.hasErasedLine && cell.edgeMask !== 0) {
      ALL_DIRS.forEach((d) => {
        if (erasedStubs.has(`${cell.x},${cell.y}_${d}`)) {
          cell.edgeMask &= ~DIR_BITS[d];
        }
      });
    }
    if ((cell.solidMask !== 0 || cell.hasErasedLine) && cell.edgeMask !== 0) {
      cell.solidMask |= cell.edgeMask;
      cell.edgeMask = 0;
    }
  });

  if (!bugRailEnabled) {
    type CornerState = {
      slashCells: CellState[];
      backslashCells: CellState[];
    };
    const corners = new Map<string, CornerState>();
    const getCorner = (kx: number, ky: number): CornerState => {
      const key = `${kx},${ky}`;
      let c = corners.get(key);
      if (!c) {
        c = { slashCells: [], backslashCells: [] };
        corners.set(key, c);
      }
      return c;
    };

    cellMap.forEach((cell) => {
      const mask = cell.solidMask | cell.edgeMask | cell.offEdgeMask;
      if (mask === 0) return;
      if ((mask & 2) !== 0) getCorner(cell.x, cell.y).slashCells.push(cell);
      if ((mask & 32) !== 0) getCorner(cell.x - 1, cell.y - 1).slashCells.push(cell);
      if ((mask & 8) !== 0) getCorner(cell.x, cell.y - 1).backslashCells.push(cell);
      if ((mask & 128) !== 0) getCorner(cell.x - 1, cell.y).backslashCells.push(cell);
    });

    corners.forEach((corner) => {
      if (corner.slashCells.length > 0 && corner.backslashCells.length > 0) {
        corner.slashCells.forEach((c) => {
          c.isError = true;
        });
        corner.backslashCells.forEach((c) => {
          c.isError = true;
        });
      }
    });
  }

  // Evaluate per-cell error flags deterministically & build visual signature
  const cellSigEntries: string[] = [];
  cellMap.forEach((cell) => {
    let cellError = cell.isError;
    if (!bugRailEnabled) {
      if (cell.curveZoneCount > 1) {
        cellError = true;
      } else if (
        cell.curveZoneCount === 1 &&
        (cell.solidMask !== 0 ||
          cell.edgeMask !== 0 ||
          cell.offEdgeMask !== 0 ||
          cell.hasErasedLine ||
          cell.isBranch ||
          cell.isOffTarget)
      ) {
        cellError = true;
      }

      if (cell.branchZoneCount > 1) {
        cellError = true;
      } else if (
        cell.branchZoneCount === 1 &&
        (cell.solidMask !== 0 ||
          cell.edgeMask !== 0 ||
          cell.offEdgeMask !== 0 ||
          cell.hasErasedLine ||
          cell.isBranch ||
          cell.isOffTarget ||
          cell.curveZoneCount > 0)
      ) {
        cellError = true;
      }

      if (cell.edgeMask !== 0 && cell.offEdgeMask !== 0) {
        cellError = true;
      }
      if (cell.offEdgeMask !== 0 && !OFF_EDGE_TILES[cell.offEdgeMask]) {
        cellError = true;
      }
      if (cell.edgeMask !== 0 && !EDGE_TILES[cell.edgeMask]) {
        cellError = true;
      }
    }

    const bitCount = countBits(cell.solidMask);
    let nodeTileUrl: string | undefined;
    if (bitCount > 0) {
      if (cell.isBranch) {
        if (BRANCH_MASKS.has(cell.solidMask) && NORMAL_NODE_TILES[cell.solidMask]) {
          nodeTileUrl = NORMAL_NODE_TILES[cell.solidMask];
        } else if (!bugRailEnabled) {
          cellError = true;
        }
      } else if (cell.isOffTarget) {
        if (bitCount === 1) {
          nodeTileUrl = cell.isOpen
            ? OPEN_END_TILES[cell.solidMask]
            : NORMAL_NODE_TILES[cell.solidMask];
          if (!nodeTileUrl && !bugRailEnabled) cellError = true;
        } else {
          nodeTileUrl = OFF_NODE_TILES[cell.solidMask];
          if (!nodeTileUrl && !bugRailEnabled) cellError = true;
        }
      } else {
        if (bitCount === 1) {
          nodeTileUrl = cell.isOpen
            ? OPEN_END_TILES[cell.solidMask]
            : NORMAL_NODE_TILES[cell.solidMask];
          if (!nodeTileUrl && !bugRailEnabled) cellError = true;
        } else if (!BRANCH_MASKS.has(cell.solidMask) && NORMAL_NODE_TILES[cell.solidMask]) {
          nodeTileUrl = NORMAL_NODE_TILES[cell.solidMask];
        } else if (!bugRailEnabled) {
          cellError = true;
        }
      }
    }

    cell.isError = cellError;
    cell.nodeTileUrl = nodeTileUrl;

    const hasVisible =
      cellError ||
      cell.solidMask !== 0 ||
      cell.edgeMask !== 0 ||
      cell.offEdgeMask !== 0 ||
      cell.curveSrcs.length > 0;
    if (hasVisible) {
      if (cellError) {
        cellSigEntries.push(`${cell.x},${cell.y}:ERR`);
      } else {
        const sortedCurves =
          cell.curveSrcs.length > 1 ? [...cell.curveSrcs].sort().join('+') : cell.curveSrcs[0] || '';
        cellSigEntries.push(
          `${cell.x},${cell.y}:s=${cell.solidMask},e=${cell.edgeMask},oe=${cell.offEdgeMask},c=${sortedCurves},b=${cell.isBranch ? 1 : 0},o=${cell.isOffTarget ? 1 : 0},op=${bitCount === 1 && cell.isOpen ? 1 : 0}`
        );
      }
    }
  });
  cellSigEntries.sort();

  const blockSigEntries: string[] = [];
  paths.forEach((path) => {
    for (let i = 0; i < path.length - 1; i++) {
      const n1 = path[i];
      const n2 = path[i + 1];
      if (!n1.attr.hasBlock) continue;
      if (n1.pos.x === n2.pos.x && n1.pos.y === n2.pos.y) continue;
      blockSigEntries.push(
        `${n1.pos.x},${n1.pos.y}->${n2.pos.x},${n2.pos.y}:${n1.attr.curve || ''}:${n1.attr.hasBlock}:${n1.attr.blockPrefix || ''}`
      );
    }
  });
  blockSigEntries.sort();

  const partSigEntries: string[] = [];
  if (bugRailEnabled && standaloneParts.length > 0) {
    standaloneParts.forEach((p) => {
      partSigEntries.push(`${p.pos.x},${p.pos.y}:${p.prefix || ''}:${p.dir}`);
    });
    partSigEntries.sort();
  }

  const visualSignature = `${cellSigEntries.join('|')}#${blockSigEntries.join('|')}#${partSigEntries.join('|')}`;
  return { cellMap, visualSignature };
}

// --- Cached NVS Normalization ---

type NormalizedNVSResult = {
  origin: Vector;
  totalOffset: Vector;
  paths: RailPath[];
  standaloneParts: StandalonePart[];
  warning: string;
  usedPrefixes: string[];
  cellMap: Map<string, CellState>;
  visualSignature: string;
};

let lastParsedCache: {
  rawCode: string;
  mapMode: MapMode;
  bugRailEnabled: boolean;
  result: NormalizedNVSResult;
} | null = null;

export function parseAndNormalizeNVS(
  rawCode: string,
  mapMode: MapMode,
  bugRailEnabled: boolean
): NormalizedNVSResult {
  if (
    lastParsedCache &&
    lastParsedCache.rawCode === rawCode &&
    lastParsedCache.mapMode === mapMode &&
    lastParsedCache.bugRailEnabled === bugRailEnabled
  ) {
    return lastParsedCache.result;
  }

  const cacheAndReturn = (result: NormalizedNVSResult): NormalizedNVSResult => {
    lastParsedCache = { rawCode, mapMode, bugRailEnabled, result };
    return result;
  };

  try {
    const raw = parseNVS(rawCode);
    const activeStandalone = bugRailEnabled ? raw.standaloneParts : [];
    if (raw.paths.length === 0) {
      const prefixSet = new Set<string>();
      activeStandalone.forEach((p) => {
        if (p.prefix && p.prefix !== 'N') prefixSet.add(p.prefix);
      });
      const { cellMap, visualSignature } = computeDiagramRenderState([], activeStandalone, bugRailEnabled);
      return cacheAndReturn({
        origin: raw.origin,
        totalOffset: { x: raw.origin.x, y: raw.origin.y },
        paths: [] as RailPath[],
        standaloneParts: activeStandalone,
        warning: '',
        usedPrefixes: Array.from(prefixSet).sort(),
        cellMap,
        visualSignature,
      });
    }

    const absolutePaths = raw.paths.map((path) =>
      path.map((node) => ({
        ...node,
        pos: {
          x: raw.origin.x + node.pos.x,
          y: raw.origin.y + node.pos.y,
        },
      }))
    );

    let minX = Infinity,
      maxX = -Infinity;
    let minY = Infinity,
      maxY = -Infinity;
    const expandBounds = (x: number, y: number) => {
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    };
    absolutePaths.forEach((path) => {
      path.forEach((node) => {
        expandBounds(node.pos.x, node.pos.y);
        if (node.attr.isBranch) {
          if (node.attr.branchOn) {
            expandBounds(node.pos.x + node.attr.branchOn.x, node.pos.y + node.attr.branchOn.y);
          }
          if (node.attr.branchOff) {
            expandBounds(node.pos.x + node.attr.branchOff.x, node.pos.y + node.attr.branchOff.y);
          }
        }
      });
    });

    const bounds =
      mapMode === 'horizontal'
        ? { minX: 1, maxX: 240, minY: 1, maxY: 27 }
        : { minX: 1, maxX: 48, minY: 1, maxY: 168 };

    let shiftX = 0;
    let shiftY = 0;
    let warning = '';

    if (minY < 1) {
      shiftY = 1 - minY;
      if (raw.requestedOrigin?.y !== undefined) {
        warning = `警告: 指定されたY座標 ${raw.requestedOrigin.y} ではパスが正の領域に収まりません。`;
      }
    }
    if (maxY + shiftY > bounds.maxY) {
      warning = (warning ? warning + ' ' : '') + '警告: ノードが方眼の垂直範囲外にはみ出しています。';
    }

    if (raw.requestedOrigin && raw.requestedOrigin.x !== undefined) {
      if (minX < 1) {
        shiftX = 1 - minX;
        warning =
          (warning ? warning + ' ' : '') +
          `警告: 指定されたX座標 ${raw.requestedOrigin.x} ではパスが正の領域に収まりません。`;
      }
      if (maxX + shiftX > bounds.maxX) {
        warning = (warning ? warning + ' ' : '') + '警告: ノードが方眼の水平範囲外にはみ出しています。';
      }
    } else {
      shiftX = minX < 1 ? 1 - minX : 0;
      if (maxX + shiftX > bounds.maxX) {
        const over = maxX + shiftX - bounds.maxX;
        const canShiftLeft = minX + shiftX - 1;
        const actualShiftLeft = Math.min(over, canShiftLeft);
        shiftX -= actualShiftLeft;
        if (maxX + shiftX > bounds.maxX) {
          warning = (warning ? warning + ' ' : '') + '警告: ノードが方眼の水平範囲外にはみ出しています。';
        }
      }
    }

    const normalizedPaths = absolutePaths.map((path) =>
      path.map((node) => ({
        ...node,
        pos: {
          x: node.pos.x + shiftX,
          y: node.pos.y + shiftY,
        },
      }))
    );

    const usedPrefixesSet = new Set<string>();
    normalizedPaths.forEach((path) => {
      path.forEach((node) => {
        if (node.attr.blockPrefix && node.attr.blockPrefix !== 'N') {
          usedPrefixesSet.add(node.attr.blockPrefix);
        }
      });
    });
    activeStandalone.forEach((part) => {
      if (part.prefix && part.prefix !== 'N') {
        usedPrefixesSet.add(part.prefix);
      }
    });
    const usedPrefixes = Array.from(usedPrefixesSet).sort();
    const { cellMap, visualSignature } = computeDiagramRenderState(
      normalizedPaths,
      activeStandalone,
      bugRailEnabled
    );

    return cacheAndReturn({
      origin: raw.origin,
      totalOffset: { x: raw.origin.x + shiftX, y: raw.origin.y + shiftY },
      paths: normalizedPaths,
      standaloneParts: activeStandalone,
      warning,
      usedPrefixes,
      cellMap,
      visualSignature,
    });
  } catch (e) {
    console.error('Parse error', e);
    return cacheAndReturn({
      origin: { x: 0, y: 0 },
      totalOffset: { x: 0, y: 0 },
      paths: [] as RailPath[],
      standaloneParts: [] as StandalonePart[],
      warning: '',
      usedPrefixes: [] as string[],
      cellMap: new Map<string, CellState>(),
      visualSignature: EMPTY_RENDER_SIG,
    });
  }
}

// --- Graph <-> NVS Translation ---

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

function collectBranchEmits(
  clean: DrawGraph,
  masks: Map<string, number>,
  incidentCounts: Map<string, number>,
  openSet: Set<string>
): { branchSegIds: Set<string>; branchEmitMap: Map<string, BranchEmit> } {
  const branchSegIds = new Set<string>();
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
    const nodeDirs =
      dedupeDirs([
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
    const nodeDirs =
      dedupeDirs([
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

  return { branchSegIds, branchEmitMap };
}

// --- Graph -> Render State ---

export function drawGraphToRenderState(
  graph: DrawGraph,
  bugRailEnabled: boolean
): {
  paths: RailPath[];
  standaloneParts: StandalonePart[];
  warning: string;
  usedPrefixes: string[];
  cellMap: Map<string, CellState>;
  visualSignature: string;
} {
  const activeStandalone = bugRailEnabled ? graph.standaloneParts || [] : [];
  const masks = computeNodeMasks(graph.segments);
  const incidentCounts = computeIncidentCounts(graph.segments);
  const openSet = new Set(graph.openNodes);
  const customBranchNodes = new Set<string>(
    (graph.customBranches || []).map((cb) => posKey(cb.node.x, cb.node.y))
  );
  const { branchSegIds, branchEmitMap } = collectBranchEmits(
    graph,
    masks,
    incidentCounts,
    openSet
  );

  const paths: RailPath[] = [];
  const usedPrefixesSet = new Set<string>();

  branchEmitMap.forEach((be) => {
    paths.push([
      {
        pos: { x: be.nodePos.x, y: be.nodePos.y },
        attr: {
          isBranch: true,
          branchOn: be.onVec,
          branchOff: be.offVec,
          ...(be.onOpen ? { branchOnOpen: true } : {}),
          ...(be.offOpen ? { branchOffOpen: true } : {}),
          ...(be.onDirs.length > 0 ? { branchOnDirections: be.onDirs } : {}),
          ...(be.offDirs.length > 0 ? { branchOffDirections: be.offDirs } : {}),
          ...(be.nodeDirs.length > 0 ? { directions: be.nodeDirs } : {}),
        },
      },
    ]);
  });

  for (const seg of graph.segments) {
    if (branchSegIds.has(seg.id)) continue;
    const k1 = posKey(seg.p1.x, seg.p1.y);
    const k2 = posKey(seg.p2.x, seg.p2.y);
    const p1Open =
      openSet.has(k1) &&
      (incidentCounts.get(k1) || 0) <= 1 &&
      !branchEmitMap.has(k1) &&
      !customBranchNodes.has(k1);
    const p2Open =
      openSet.has(k2) &&
      (incidentCounts.get(k2) || 0) <= 1 &&
      !branchEmitMap.has(k2) &&
      !customBranchNodes.has(k2);
    const p1Dirs = getSegEndStubDirs(seg, 'p1');
    const p2Dirs = getSegEndStubDirs(seg, 'p2');

    if (seg.block?.prefix && seg.block.prefix !== 'N') {
      usedPrefixesSet.add(seg.block.prefix);
    }

    paths.push([
      {
        pos: { x: seg.p1.x, y: seg.p1.y },
        attr: {
          ...(p1Open ? { isOpen: true } : {}),
          ...(p1Dirs.length > 0 ? { directions: p1Dirs } : {}),
          ...(seg.curve ? { curve: seg.curve } : {}),
          ...(seg.block
            ? {
                hasBlock: seg.block.towardEnd === 'p2' ? ('right' as const) : ('left' as const),
                ...(seg.block.prefix ? { blockPrefix: seg.block.prefix } : {}),
              }
            : {}),
        },
      },
      {
        pos: { x: seg.p2.x, y: seg.p2.y },
        attr: {
          ...(p2Open ? { isOpen: true } : {}),
          ...(p2Dirs.length > 0 ? { directions: p2Dirs } : {}),
        },
      },
    ]);
  }

  for (const part of activeStandalone) {
    if (part.prefix && part.prefix !== 'N') {
      usedPrefixesSet.add(part.prefix);
    }
  }

  const usedPrefixes = Array.from(usedPrefixesSet).sort();
  const { cellMap, visualSignature } = computeDiagramRenderState(
    paths,
    activeStandalone,
    bugRailEnabled
  );

  return {
    paths,
    standaloneParts: activeStandalone,
    warning: '',
    usedPrefixes,
    cellMap,
    visualSignature,
  };
}

// --- Graph -> NVS String ---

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
  const { branchSegIds, branchEmitMap } = collectBranchEmits(
    clean,
    masks,
    incidentCounts,
    openSet
  );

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
        const other = seg.p1.x === cur.x && seg.p1.y === cur.y ? seg.p2 : seg.p1;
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

// --- Parsed Paths -> Draw Graph ---

export function pathsToDrawGraph(
  paths: RailPath[],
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
