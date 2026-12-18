import { DrawGraph, Vector } from './types';
import { isStandaloneSectionText } from './nvsCodec';

// --- Public Types ---

export interface CodeHighlightSpan {
  start: number;
  end: number;
}

export interface ExpandLocateResult {
  nextCode: string;
  expanded: boolean;
  spans: CodeHighlightSpan[];
}

// --- Public API ---

/**
 * Expands any repetition (`[...]^n`) or multi-step straight vector (`(±2k,0)`, `(0,±2k)`, `(±2k,±2k)`)
 * in `code` that covers `targetGridPos`, then returns all raw character spans matching `targetGridPos`.
 */
export function expandAndLocateNVS(
  code: string,
  targetGridPos: Vector,
  totalOffset: Vector
): ExpandLocateResult {
  const targetRaw: Vector = {
    x: targetGridPos.x - totalOffset.x,
    y: targetGridPos.y - totalOffset.y,
  };

  let working = code;
  let expanded = false;

  // Pass 1: expand `[...]^n` repetitions covering targetRaw
  const scan1 = scanNVSStructure(working);
  const repReplacements: Array<{ start: number; end: number; text: string }> = [];
  for (const rep of scan1.reps) {
    if (rep.count > 0 && rep.count <= MAX_REP_EXPAND && rep.visited.some((p) => posEquals(p, targetRaw))) {
      repReplacements.push({
        start: rep.rawStart,
        end: rep.rawEnd,
        text: rep.subContent.repeat(rep.count),
      });
    }
  }
  if (repReplacements.length > 0) {
    working = applyRawReplacements(working, repReplacements);
    expanded = true;
  }

  // Pass 2: expand multi-step straight vectors `(±2k, ...)` only when an omitted intermediate node matches targetRaw
  const scan2 = scanNVSStructure(working);
  const straightReplacements: Array<{ start: number; end: number; text: string }> = [];
  for (const ms of scan2.multiStraights) {
    if (ms.visited.slice(0, -1).some((p) => posEquals(p, targetRaw))) {
      const unit = `(${ms.stepX},${ms.stepY})`;
      straightReplacements.push({
        start: ms.rawStart,
        end: ms.rawEnd,
        text: unit.repeat(ms.k),
      });
    }
  }
  if (straightReplacements.length > 0) {
    working = applyRawReplacements(working, straightReplacements);
    expanded = true;
  }

  // Pass 3: collect all matching coordinate spans on the final expanded code
  const scanFinal = expanded ? scanNVSStructure(working) : scan2;
  const spans: CodeHighlightSpan[] = [];
  for (const nc of scanFinal.nodeCoords) {
    if (posEquals(nc.pos, targetRaw)) {
      spans.push({ start: nc.rawStart, end: nc.rawEnd });
    }
  }

  return {
    nextCode: working,
    expanded,
    spans,
  };
}

export function findAnyNodeNear(
  paths: Array<Array<{
    pos: Vector;
    attr: {
      isBranch?: boolean;
      branchOn?: Vector;
      branchOff?: Vector;
    };
  }>>,
  graph: DrawGraph,
  gx: number,
  gy: number,
  threshold: number = 0.5
): Vector | null {
  let best: Vector | null = null;
  let bestDist = threshold;

  const check = (p: Vector) => {
    const d = Math.hypot(gx - p.x, gy - p.y);
    if (d <= bestDist) {
      bestDist = d;
      best = { x: p.x, y: p.y };
    }
  };

  for (const seg of graph.segments) {
    check(seg.p1);
    check(seg.p2);
  }
  for (const path of paths) {
    for (const node of path) {
      check(node.pos);
      if (node.attr.isBranch) {
        if (node.attr.branchOn) {
          check({ x: node.pos.x + node.attr.branchOn.x, y: node.pos.y + node.attr.branchOn.y });
        }
        if (node.attr.branchOff) {
          check({ x: node.pos.x + node.attr.branchOff.x, y: node.pos.y + node.attr.branchOff.y });
        }
      }
    }
  }

  return best;
}

// --- Internal Structure Scanner & Helpers ---

const MAX_REP_EXPAND = 500;

interface CleanMapping {
  clean: string;
  cleanToRaw: number[];
}

interface ScannedRep {
  rawStart: number;
  rawEnd: number;
  subContent: string;
  count: number;
  visited: Vector[];
}

interface ScannedMultiStraight {
  rawStart: number;
  rawEnd: number;
  stepX: number;
  stepY: number;
  k: number;
  visited: Vector[];
}

interface ScannedNodeCoord {
  rawStart: number;
  rawEnd: number;
  pos: Vector;
}

function buildCleanMapping(code: string): CleanMapping {
  let clean = '';
  const cleanToRaw: number[] = [];
  for (let i = 0; i < code.length; i++) {
    if (!/\s/.test(code[i])) {
      cleanToRaw.push(i);
      clean += code[i];
    }
  }
  return { clean, cleanToRaw };
}

function rawRangeFromClean(
  cleanToRaw: number[],
  cleanStart: number,
  cleanEnd: number
): { rawStart: number; rawEnd: number } {
  return {
    rawStart: cleanToRaw[cleanStart],
    rawEnd: cleanToRaw[cleanEnd - 1] + 1,
  };
}

function parsePair(str: string): Vector {
  const m = str.match(/\((-?\d+),(-?\d+)\)/);
  return m ? { x: parseInt(m[1], 10), y: parseInt(m[2], 10) } : { x: 0, y: 0 };
}

function posEquals(a: Vector, b: Vector): boolean {
  return a.x === b.x && a.y === b.y;
}

function isMultiStepStraight(vx: number, vy: number): boolean {
  const absDx = Math.abs(vx);
  const absDy = Math.abs(vy);
  if ((absDx !== absDy && absDx !== 0 && absDy !== 0) || absDx % 2 !== 0 || absDy % 2 !== 0) {
    return false;
  }
  return Math.max(absDx, absDy) / 2 > 1;
}

function applyRawReplacements(
  src: string,
  replacements: Array<{ start: number; end: number; text: string }>
): string {
  if (replacements.length === 0) return src;
  const sorted = [...replacements].sort((a, b) => b.start - a.start);
  let out = src;
  for (const r of sorted) {
    out = out.slice(0, r.start) + r.text + out.slice(r.end);
  }
  return out;
}

function scanNVSStructure(code: string): {
  reps: ScannedRep[];
  multiStraights: ScannedMultiStraight[];
  nodeCoords: ScannedNodeCoord[];
} {
  const { clean, cleanToRaw } = buildCleanMapping(code);
  const reps: ScannedRep[] = [];
  const multiStraights: ScannedMultiStraight[] = [];
  const nodeCoords: ScannedNodeCoord[] = [];

  if (!clean) return { reps, multiStraights, nodeCoords };

  let cursor = 0;
  const originMatch = clean.match(/^(\((-?\d+),(-?\d+)\)|(-?\d+))?\//);
  if (originMatch) {
    cursor = originMatch[0].length;
  }

  let pathsCodeEnd = clean.length;
  const trailingSlashIdx = clean.indexOf('/', cursor);
  if (trailingSlashIdx !== -1) {
    pathsCodeEnd = trailingSlashIdx;
  } else if (originMatch && isStandaloneSectionText(clean.slice(cursor), !originMatch[1])) {
    pathsCodeEnd = cursor;
  }

  // Split clean.slice(cursor, pathsCodeEnd) by ';' keeping clean index offsets
  const pathRanges: Array<{ start: number; end: number }> = [];
  let segStart = cursor;
  for (let i = cursor; i <= pathsCodeEnd; i++) {
    if (i === pathsCodeEnd || clean[i] === ';') {
      if (i > segStart) {
        pathRanges.push({ start: segStart, end: i });
      }
      segStart = i + 1;
    }
  }

  let lastPathEnd: Vector = { x: 0, y: 0 };

  for (const range of pathRanges) {
    let pCursor = range.start;
    let currentPos: Vector = { ...lastPathEnd };
    let hasNode = false;
    let lastNodePos: Vector = { ...currentPos };

    const slice = clean.slice(pCursor, range.end);
    const startMatch = slice.match(/^\((-?\d+),(-?\d+)\)/);
    if (startMatch) {
      currentPos = {
        x: lastPathEnd.x + parseInt(startMatch[1], 10),
        y: lastPathEnd.y + parseInt(startMatch[2], 10),
      };
      const { rawStart, rawEnd } = rawRangeFromClean(
        cleanToRaw,
        pCursor,
        pCursor + startMatch[0].length
      );
      nodeCoords.push({ rawStart, rawEnd, pos: { ...currentPos } });
      lastNodePos = { ...currentPos };
      hasNode = true;
      pCursor += startMatch[0].length;
    }

    const body = clean.slice(pCursor, range.end);
    const tokenRegex =
      /(\[.*?\]\^\d+)|(b\[.*?\])|(\(-?\d+,-?\d+\))|(ne|nw|se|sw|[ewsn])|(\*|\^|_|[A-Z]?[←→])/g;
    let match: RegExpExecArray | null;

    while ((match = tokenRegex.exec(body)) !== null) {
      const token = match[0];
      const tokCleanStart = pCursor + match.index;
      const tokCleanEnd = tokCleanStart + token.length;

      if (token.startsWith('[')) {
        const repMatch = token.match(/\[(.*?)\]\^(\d+)/);
        if (repMatch) {
          const subContent = repMatch[1];
          const count = parseInt(repMatch[2], 10);
          const subTokens =
            subContent.match(
              /(\(-?\d+,-?\d+\))|(ne|nw|se|sw|[ewsn])|(\*|\^|_|[A-Z]?[←→])/g
            ) || [];
          const visited: Vector[] = [];

          if (count > 0 && count <= MAX_REP_EXPAND) {
            for (let i = 0; i < count; i++) {
              for (const subToken of subTokens) {
                if (subToken.startsWith('(')) {
                  const vec = parsePair(subToken);
                  if (isMultiStepStraight(vec.x, vec.y)) {
                    const k = Math.max(Math.abs(vec.x), Math.abs(vec.y)) / 2;
                    const sx = vec.x / k;
                    const sy = vec.y / k;
                    for (let s = 0; s < k; s++) {
                      currentPos = { x: currentPos.x + sx, y: currentPos.y + sy };
                      visited.push({ ...currentPos });
                    }
                  } else {
                    currentPos = { x: currentPos.x + vec.x, y: currentPos.y + vec.y };
                    visited.push({ ...currentPos });
                  }
                  lastNodePos = { ...currentPos };
                  hasNode = true;
                }
              }
            }
          }

          const { rawStart, rawEnd } = rawRangeFromClean(cleanToRaw, tokCleanStart, tokCleanEnd);
          reps.push({ rawStart, rawEnd, subContent, count, visited });
        }
      } else if (token.startsWith('b[')) {
        if (hasNode) {
          const innerStartClean = tokCleanStart + 2;
          const inner = token.slice(2, -1);
          const coordRe = /\((-?\d+),(-?\d+)\)([^()]*)/g;
          let cm: RegExpExecArray | null;
          let legIdx = 0;
          while ((cm = coordRe.exec(inner)) !== null && legIdx < 2) {
            const dx = parseInt(cm[1], 10);
            const dy = parseInt(cm[2], 10);
            const coordLen = `(${cm[1]},${cm[2]})`.length;
            const cStart = innerStartClean + cm.index;
            const cEnd = cStart + coordLen;
            const { rawStart, rawEnd } = rawRangeFromClean(cleanToRaw, cStart, cEnd);
            nodeCoords.push({
              rawStart,
              rawEnd,
              pos: { x: lastNodePos.x + dx, y: lastNodePos.y + dy },
            });
            legIdx++;
          }
        }
      } else if (token.startsWith('(')) {
        const vec = parsePair(token);
        const { rawStart, rawEnd } = rawRangeFromClean(cleanToRaw, tokCleanStart, tokCleanEnd);

        if (isMultiStepStraight(vec.x, vec.y)) {
          const k = Math.max(Math.abs(vec.x), Math.abs(vec.y)) / 2;
          const stepX = vec.x / k;
          const stepY = vec.y / k;
          const visited: Vector[] = [];
          for (let i = 0; i < k; i++) {
            currentPos = { x: currentPos.x + stepX, y: currentPos.y + stepY };
            visited.push({ ...currentPos });
          }
          multiStraights.push({ rawStart, rawEnd, stepX, stepY, k, visited });
          nodeCoords.push({ rawStart, rawEnd, pos: { ...currentPos } });
          lastNodePos = { ...currentPos };
          hasNode = true;
        } else {
          currentPos = { x: currentPos.x + vec.x, y: currentPos.y + vec.y };
          nodeCoords.push({ rawStart, rawEnd, pos: { ...currentPos } });
          lastNodePos = { ...currentPos };
          hasNode = true;
        }
      }
    }

    if (hasNode) {
      lastPathEnd = { ...lastNodePos };
    }
  }

  return { reps, multiStraights, nodeCoords };
}
