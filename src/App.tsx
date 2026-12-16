import React, { useState, useEffect, useRef, useMemo } from 'react';
import { Lock, Unlock } from 'lucide-react';
import {
  BRANCH_MASKS,
  CURVE_TILES,
  CurveKind,
  EDGE_TILES,
  NORMAL_NODE_TILES,
  OFF_EDGE_TILES,
  OFF_NODE_TILES,
  OPEN_END_TILES,
  getRailSprite,
  loadAllRailTiles,
} from './railTiles';
import { BRANCH_MENU_ICONS, CURVE_MENU_ICONS, STRAIGHT_MENU_ICONS } from './menuIcons';
import {
  BRANCH_EXTRA_ZONE_BY_MASK,
  DrawGraph,
  DrawSegment,
  EMPTY_GRAPH,
  LongPressMenuTarget,
  StandalonePart,
  canonicalSegment,
  cloneGraph,
  computeBlockTowardEndForDir,
  computeNodeMasks,
  createStandalonePartId,
  findBlockSegmentAt,
  findEndpointAt,
  findHitSegment,
  findIncidentSegments,
  findLongPressTarget,
  findNodeNear,
  findSnapSegmentForPart,
  findStandalonePartAt,
  getBlockColor,
  getBlockDirection,
  getSegmentMidpoint,
  graphToNVS,
  isStandaloneSectionText,
  parseStandaloneSection,
  pathsToDrawGraph,
  posKey,
  removeSegmentBlock,
  removeSegmentById,
  removeStandalonePartById,
  resolveSpriteSignature,
  rotateStandalonePartDir,
  sanitizeGraph,
  setSegmentBlockPrefix,
  setStandalonePartPrefix,
  stripBugFeaturesFromNVS,
  toggleOpenEndpoint,
  toggleSegmentBlockDir,
  tryAddSegment,
  validateGraph,
} from './drawingLogic';

// --- Editable Header Texts ---

const APP_TITLE = 'NVS翻訳ツール';
const APP_DESCRIPTION = 'NVSコード、配線図の相互翻訳ツール。/v1.0.3';

// --- Types ---

type Vector = { x: number; y: number };

export type Direction = 'e' | 'w' | 's' | 'n' | 'ne' | 'nw' | 'se' | 'sw';

export const DIR_VECTORS: Record<Direction, Vector> = {
  e:  { x: 0.5, y: 0 },
  w:  { x: -0.5, y: 0 },
  n:  { x: 0, y: 0.5 },
  s:  { x: 0, y: -0.5 },
  ne: { x: 0.5, y: 0.5 },
  nw: { x: -0.5, y: 0.5 },
  se: { x: 0.5, y: -0.5 },
  sw: { x: -0.5, y: -0.5 },
};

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

type NodeAttr = {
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

type PathNode = {
  pos: Vector;
  attr: NodeAttr;
};

type RailPath = PathNode[];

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

const ALL_DIRS: Direction[] = ['n', 'ne', 'e', 'se', 's', 'sw', 'w', 'nw'];
const BIT_ORDER = [1, 2, 4, 8, 16, 32, 64, 128];

const getCurveGeometry = (p1: Vector, p2: Vector, curve: 'up' | 'down') => {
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

  return { cx, cy, ctrlX, ctrlY, kind, dir1, dir2 };
};

// --- Constants ---

const GRID_SIZE = 40; // 1b = 40px

// --- Parser Logic ---

interface ParseResult {
  origin: Vector;
  paths: RailPath[];
  requestedOrigin?: { x?: number; y?: number };
  standaloneParts: StandalonePart[];
}

const parseNVS = (code: string): ParseResult => {
  const cleanCode = code.replace(/\s+/g, '');
  let origin: Vector = { x: 0, y: 0 };
  let requestedOrigin: { x?: number; y?: number } = {};
  let pathsCode = cleanCode;

  // 1. Extract Origin
  const originMatch = cleanCode.match(/^(\((-?\d+),(-?\d+)\)|(-?\d+))?\//);
  if (originMatch) {
    if (originMatch[2] && originMatch[3]) {
      const rx = parseInt(originMatch[2]);
      const ry = parseInt(originMatch[3]);
      origin = { x: rx, y: ry };
      requestedOrigin = { x: rx, y: ry };
    } else if (originMatch[4]) {
      const ry = parseInt(originMatch[4]);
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

  const pathStrings = pathsCode.split(';').filter(s => s.length > 0);
  const paths: RailPath[] = [];
  let lastPathEnd: Vector = { x: 0, y: 0 };

  pathStrings.forEach((pathStr) => {
    const railPath: RailPath = [];
    let currentPos: Vector = { ...lastPathEnd };

    // Find start relative coordinate
    const startMatch = pathStr.match(/^\((-?\d+),(-?\d+)\)/);
    if (startMatch) {
      currentPos = { 
        x: lastPathEnd.x + parseInt(startMatch[1]), 
        y: lastPathEnd.y + parseInt(startMatch[2]) 
      };
      railPath.push({ pos: { ...currentPos }, attr: {} });
      pathStr = pathStr.substring(startMatch[0].length);
    }

    // Process segments and flags
    const tokenRegex = /(\[.*?\]\^\d+)|(b\[.*?\])|(\(-?\d+,-?\d+\))|(ne|nw|se|sw|[ewsn])|(\*|\^|_|[A-Z]?[←→])/g;
    let match;
    
    while ((match = tokenRegex.exec(pathStr)) !== null) {
      const token = match[0];
      const lastNode = railPath[railPath.length - 1];

      if (token.startsWith('[')) {
        // Repetition logic
        const repMatch = token.match(/\[(.*?)\]\^(\d+)/);
        if (repMatch) {
          const subContent = repMatch[1];
          const count = parseInt(repMatch[2]);
          const subTokens = subContent.match(/(\(-?\d+,-?\d+\))|(ne|nw|se|sw|[ewsn])|(\*|\^|_|[A-Z]?[←→])/g) || [];
          
          for (let i = 0; i < count; i++) {
            subTokens.forEach(subToken => {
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
        // Branch logic
        const inner = token.slice(2, -1);
        const coordMatches = [...inner.matchAll(/\((-?\d+),(-?\d+)\)([^()]*)/g)];
        if (coordMatches.length >= 2 && lastNode) {
          lastNode.attr.isBranch = true;

          // Branch 1 (ON)
          const m1 = coordMatches[0];
          lastNode.attr.branchOn = { x: parseInt(m1[1]), y: parseInt(m1[2]) };
          const mod1 = m1[3] || '';
          lastNode.attr.branchOnOpen = mod1.includes('*');
          const dirs1 = [...mod1.matchAll(/ne|nw|se|sw|[ewsn]/g)].map(m => m[0] as Direction);
          if (dirs1.length > 0) lastNode.attr.branchOnDirections = dirs1;

          // Branch 2 (OFF)
          const m2 = coordMatches[1];
          lastNode.attr.branchOff = { x: parseInt(m2[1]), y: parseInt(m2[2]) };
          const mod2 = m2[3] || '';
          lastNode.attr.branchOffOpen = mod2.includes('*');
          const dirs2 = [...mod2.matchAll(/ne|nw|se|sw|[ewsn]/g)].map(m => m[0] as Direction);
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
          // Fallback for other vectors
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
};

const parseVector = (s: string): Vector => {
  const m = s.match(/\((-?\d+),(-?\d+)\)/);
  return m ? { x: parseInt(m[1]), y: parseInt(m[2]) } : { x: 0, y: 0 };
};

// --- Main Component ---

export default function App() {
  const [code, setCode] = useState<string>('');
  const [scaleLevel, setScaleLevel] = useState<0.5 | 1 | 2>(1);
  const scaleLevelRef = useRef<0.5 | 1 | 2>(1);
  const [mapMode, setMapMode] = useState<'horizontal' | 'vertical'>('horizontal');
  const [zoom, setZoom] = useState(1);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const [isDragging, setIsDragging] = useState(false);
  const dragStart = useRef({ x: 0, y: 0 });
  const activePointerIdRef = useRef<number | null>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  const [canvasSize, setCanvasSize] = useState<{ width: number; height: number }>({ width: 1200, height: 600 });
  const [tilesReady, setTilesReady] = useState(false);
  const [failedTiles, setFailedTiles] = useState<string[]>([]);

  const [passphrase, setPassphrase] = useState('');
  const [bugRailUnlocked, setBugRailUnlocked] = useState(false);
  const [bugRailEnabled, setBugRailEnabled] = useState(false);
  const [showDisableBugRailConfirm, setShowDisableBugRailConfirm] = useState(false);
  const [isLockHovered, setIsLockHovered] = useState(false);
  const [isLockFocused, setIsLockFocused] = useState(false);

  // --- Drawing Mode State ---
  const MAX_UNDO = 20;
  const [appMode, setAppMode] = useState<'decode' | 'draw'>('decode');
  const [drawTool, setDrawTool] = useState<'draw' | 'move' | 'erase'>('draw');
  const [drawGraph, setDrawGraph] = useState<DrawGraph>(EMPTY_GRAPH);
  const [undoStack, setUndoStack] = useState<DrawGraph[]>([]);
  const [drawOverlayPos, setDrawOverlayPos] = useState<Vector | null>(null);
  const [unlockedPartCount, setUnlockedPartCount] = useState<number>(1);
  const [warpPreview, setWarpPreview] = useState<{
    srcSeg: DrawSegment;
    newP1: Vector;
    newP2: Vector;
    curve?: 'up' | 'down';
    isValid: boolean;
  } | null>(null);
  const [partWarpPreview, setPartWarpPreview] = useState<{
    origPos: Vector;
    previewPos: Vector;
    previewDir: Direction;
    prefix?: string;
    isValid: boolean;
  } | null>(null);
  const [copiedCode, setCopiedCode] = useState(false);
  const [longPressMenu, setLongPressMenu] = useState<{
    target: LongPressMenuTarget;
    fingerX: number;
    fingerY: number;
    openedAt: number;
  } | null>(null);

  const pointersRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const twoFingerPanRef = useRef<{ midX: number; midY: number; offsetX: number; offsetY: number } | null>(null);
  const longPressTimerRef = useRef<number | null>(null);
  const drawSessionRef = useRef<{
    pointerId: number;
    anchor: Vector;
    startClient: { x: number; y: number };
    startLocal: { x: number; y: number };
    startGrid: Vector;
    grabbedPart:
      | { kind: 'standalone'; part: StandalonePart }
      | { kind: 'rail-block'; seg: DrawSegment }
      | null;
    middleGrabSeg: DrawSegment | null;
    moved: boolean;
    longPressTriggered: boolean;
    didMutate: boolean;
    snapshot: DrawGraph;
    currentGraph: DrawGraph;
    backStack: Array<{ anchor: Vector; prevGraph: DrawGraph; mutated: boolean }>;
  } | null>(null);
  const warpSessionRef = useRef<{
    pointerId: number;
    srcSeg: DrawSegment;
    grabGrid: Vector;
    snapshot: DrawGraph;
    baseGraph: DrawGraph;
    carryP1Open: boolean;
    carryP2Open: boolean;
    dx: number;
    dy: number;
    candidate: DrawGraph | null;
    isValid: boolean;
  } | null>(null);
  const partWarpSessionRef = useRef<{
    pointerId: number;
    origPos: Vector;
    origDir: Direction;
    prefix?: string;
    grabGrid: Vector;
    snapshot: DrawGraph;
    baseGraph: DrawGraph;
    dx: number;
    dy: number;
    candidate: DrawGraph | null;
    isValid: boolean;
  } | null>(null);
  const eraseSessionRef = useRef<{
    pointerId: number;
    prevGrid: Vector;
    snapshot: DrawGraph;
    currentGraph: DrawGraph;
    didErase: boolean;
    erasedBlockSegIds: Set<string>;
    erasedStandaloneIds: Set<string>;
    erasedStandalonePosKeys: Set<string>;
  } | null>(null);

  const isPassphraseValid = useMemo(() => {
    const trimmed = passphrase.trim();
    if (!trimmed) return false;
    return resolveSpriteSignature(trimmed);
  }, [passphrase]);
  const showLockPopover = isLockHovered || isLockFocused;

  useEffect(() => {
    loadAllRailTiles().then((failed) => {
      setFailedTiles(failed);
      setTilesReady(true);
    });
  }, []);

  const mapBounds = useMemo(() => {
    return mapMode === 'horizontal' 
      ? { minX: 1, maxX: 240, minY: 1, maxY: 27 }
      : { minX: 1, maxX: 48, minY: 1, maxY: 168 };
  }, [mapMode]);

  // --- Auto-scale and Initial View ---

  const updateClampedOffset = (newX: number, newY: number, currentZoom: number = zoom) => {
    const container = containerRef.current;
    if (!container) return;
    const { width, height } = container.getBoundingClientRect();
    const size = GRID_SIZE * currentZoom;
    
    // Grid bounds in px
    const gridMinX = (mapBounds.minX - 0.5) * size;
    const gridMaxX = (mapBounds.maxX + 0.5) * size;
    const gridMinY = (mapBounds.minY - 0.5) * size;
    const gridMaxY = (mapBounds.maxY + 0.5) * size;

    // Keep only a compact outer margin so panning cannot leave the grid far off-screen
    const outerPad = 20;

    let minXLimit = width - outerPad - gridMaxX;
    let maxXLimit = outerPad - gridMinX;
    let minYLimit = height - outerPad + gridMinY;
    let maxYLimit = outerPad + gridMaxY;

    // Center along an axis if the entire grid fits inside the viewport
    if (minXLimit > maxXLimit) {
      const mid = (minXLimit + maxXLimit) / 2;
      minXLimit = maxXLimit = mid;
    }
    if (minYLimit > maxYLimit) {
      const mid = (minYLimit + maxYLimit) / 2;
      minYLimit = maxYLimit = mid;
    }

    setOffset({
      x: Math.max(minXLimit, Math.min(maxXLimit, newX)),
      y: Math.max(minYLimit, Math.min(maxYLimit, newY)),
    });
  };

  const applyScale = (nextLevel: 0.5 | 1 | 2) => {
    const container = containerRef.current;
    if (!container) return;
    const { width, height } = container.getBoundingClientRect();
    if (width <= 0 || height <= 0) return;

    const baseSize = Math.min(width / 24, height / 14);
    const newZoom = (baseSize / GRID_SIZE) * nextLevel;

    const oldPxPerGrid = GRID_SIZE * zoom;
    const newPxPerGrid = GRID_SIZE * newZoom;
    const centerGridX = (width / 2 - offset.x) / oldPxPerGrid;
    const centerGridY = (offset.y - height / 2) / oldPxPerGrid;

    const newOffsetX = width / 2 - centerGridX * newPxPerGrid;
    const newOffsetY = height / 2 + centerGridY * newPxPerGrid;

    scaleLevelRef.current = nextLevel;
    setScaleLevel(nextLevel);
    setZoom(newZoom);
    setLongPressMenu(null);
    updateClampedOffset(newOffsetX, newOffsetY, newZoom);
  };

  const resetView = (targetLevel: 0.5 | 1 | 2 = 1) => {
    const container = containerRef.current;
    if (!container) return;
    const { width, height } = container.getBoundingClientRect();
    if (width <= 0 || height <= 0) return;

    // Field of view at normal (1x): 24x14 blocks
    const baseSize = Math.min(width / 24, height / 14);
    const size = baseSize * targetLevel;
    const newZoom = size / GRID_SIZE;

    const leftMargin = (width - 24 * baseSize) / 2;
    const topMargin = (height - 14 * baseSize) / 2;

    const targetX = leftMargin - 0.5 * size;
    const targetY = topMargin + (14 * baseSize + 0.5 * size);

    scaleLevelRef.current = targetLevel;
    setScaleLevel(targetLevel);
    setZoom(newZoom);
    setLongPressMenu(null);
    updateClampedOffset(targetX, targetY, newZoom);
  };

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const syncSize = () => {
      const rect = container.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        setCanvasSize({ width: Math.floor(rect.width), height: Math.floor(rect.height) });
      }
    };

    const handleResize = () => {
      syncSize();
      resetView(scaleLevelRef.current);
    };

    syncSize();
    const observer = new ResizeObserver(() => {
      syncSize();
    });
    observer.observe(container);

    resetView(scaleLevelRef.current);
    window.addEventListener('resize', handleResize);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', handleResize);
    };
  }, [mapMode]);

  const { origin, paths, standaloneParts, warning, usedPrefixes } = useMemo(() => {
    try {
      const raw = parseNVS(code);
      const activeStandalone = bugRailEnabled ? raw.standaloneParts : [];
      if (raw.paths.length === 0) {
        const prefixSet = new Set<string>();
        activeStandalone.forEach((p) => {
          if (p.prefix && p.prefix !== 'N') prefixSet.add(p.prefix);
        });
        return {
          origin: raw.origin,
          paths: [],
          standaloneParts: activeStandalone,
          warning: "",
          usedPrefixes: Array.from(prefixSet).sort(),
        };
      }

      // 1. Convert all nodes to absolute coordinates first
      const absolutePaths = raw.paths.map(path => 
        path.map(node => ({
          ...node,
          pos: {
            x: raw.origin.x + node.pos.x,
            y: raw.origin.y + node.pos.y
          }
        }))
      );

      // 2. Find global bounds of absolute coordinates (including branch destinations)
      let minX = Infinity, maxX = -Infinity;
      let minY = Infinity, maxY = -Infinity;
      const expandBounds = (x: number, y: number) => {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      };
      absolutePaths.forEach(path => {
        path.forEach(node => {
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

      const bounds = mapMode === 'horizontal' 
        ? { minX: 1, maxX: 240, minY: 1, maxY: 27 }
        : { minX: 1, maxX: 48, minY: 1, maxY: 168 };

      // 3. Calculate Shifts
      let shiftX = 0;
      let shiftY = 0;
      let warning = "";

      // Y Shift: Always ensure minY >= 1
      if (minY < 1) {
        shiftY = 1 - minY;
        if (raw.requestedOrigin?.y !== undefined) {
          warning = `警告: 指定されたY座標 ${raw.requestedOrigin.y} ではパスが正の領域に収まりません。`;
        }
      }
      // Check if maxY exceeds bounds after shift
      if (maxY + shiftY > bounds.maxY) {
        warning = (warning ? warning + " " : "") + "警告: ノードが方眼の垂直範囲外にはみ出しています。";
      }

      // X Shift
      if (raw.requestedOrigin && raw.requestedOrigin.x !== undefined) {
        // Fixed X origin provided
        if (minX < 1) {
          shiftX = 1 - minX;
          warning = (warning ? warning + " " : "") + `警告: 指定されたX座標 ${raw.requestedOrigin.x} ではパスが正の領域に収まりません。`;
        }
        if (maxX + shiftX > bounds.maxX) {
          warning = (warning ? warning + " " : "") + "警告: ノードが方眼の水平範囲外にはみ出しています。";
        }
      } else {
        // Flexible X origin (numeric-only or no origin)
        // Ensure minX >= 1
        shiftX = minX < 1 ? 1 - minX : 0;
        // If it exceeds maxX, try to shift left
        if (maxX + shiftX > bounds.maxX) {
          const over = (maxX + shiftX) - bounds.maxX;
          const canShiftLeft = (minX + shiftX) - 1;
          const actualShiftLeft = Math.min(over, canShiftLeft);
          shiftX -= actualShiftLeft;
          
          // If still exceeds maxX after shifting left as much as possible
          if (maxX + shiftX > bounds.maxX) {
            warning = (warning ? warning + " " : "") + "警告: ノードが方眼の水平範囲外にはみ出しています。";
          }
        }
      }

      const normalizedPaths = absolutePaths.map(path => 
        path.map(node => ({
          ...node,
          pos: {
            x: node.pos.x + shiftX,
            y: node.pos.y + shiftY
          }
        }))
      );

      const usedPrefixesSet = new Set<string>();
      normalizedPaths.forEach(path => {
        path.forEach(node => {
          if (node.attr.blockPrefix && node.attr.blockPrefix !== 'N') {
            usedPrefixesSet.add(node.attr.blockPrefix);
          }
        });
      });
      activeStandalone.forEach(part => {
        if (part.prefix && part.prefix !== 'N') {
          usedPrefixesSet.add(part.prefix);
        }
      });
      const usedPrefixes = Array.from(usedPrefixesSet).sort();

      return { origin: raw.origin, paths: normalizedPaths, standaloneParts: activeStandalone, warning, usedPrefixes };
    } catch (e) {
      console.error("Parse error", e);
      return { origin: { x: 0, y: 0 }, paths: [], standaloneParts: [], warning: "", usedPrefixes: [] };
    }
  }, [code, mapMode, bugRailEnabled]);

  // --- Rendering ---

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    // Clear 
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    
    const size = GRID_SIZE * zoom;
    
    // 1. Draw Map area background and grid lines
    const gridAreaX = offset.x + (mapBounds.minX - 0.5) * size;
    const gridAreaY = offset.y - (mapBounds.maxY + 0.5) * size;
    const gridAreaW = (mapBounds.maxX - mapBounds.minX + 1) * size;
    const gridAreaH = (mapBounds.maxY - mapBounds.minY + 1) * size;

    // Fill grid area with #93BBEC background
    ctx.fillStyle = '#93BBEC';
    ctx.fillRect(gridAreaX, gridAreaY, gridAreaW, gridAreaH);

    // Save and clip for grid lines
    ctx.save();
    ctx.beginPath();
    ctx.rect(gridAreaX, gridAreaY, gridAreaW, gridAreaH);
    ctx.clip();
    
    const thickWidth = size / 10;
    const hideThinGrid = scaleLevel === 0.5;
    
    // Draw vertical lines
    for (let x = mapBounds.minX; x <= mapBounds.maxX + 1; x++) {
      const canvasX = offset.x + (x - 0.5) * size;
      if (canvasX < gridAreaX - 1 || canvasX > gridAreaX + gridAreaW + 1) continue;

      let isThick = false;
      if (mapMode === 'horizontal' && (x - 1) % 24 === 0) isThick = true;
      if (mapMode === 'vertical' && x === 25) isThick = true;
      if (hideThinGrid && !isThick) continue;

      ctx.strokeStyle = isThick ? '#94a3b8' : '#475569';
      ctx.lineWidth = isThick ? thickWidth : 1.5;
      
      ctx.beginPath();
      ctx.moveTo(canvasX, gridAreaY);
      ctx.lineTo(canvasX, gridAreaY + gridAreaH);
      ctx.stroke();
    }

    // Draw horizontal lines
    for (let y = mapBounds.minY; y <= mapBounds.maxY + 1; y++) {
      const canvasY = offset.y - (y - 0.5) * size;
      if (canvasY < gridAreaY - 1 || canvasY > gridAreaY + gridAreaH + 1) continue;

      let isThick = false;
      if (mapMode === 'vertical' && (y - 1) % 14 === 0) isThick = true;
      if (mapMode === 'horizontal' && y === 15) isThick = true;
      if (hideThinGrid && !isThick) continue;

      ctx.strokeStyle = isThick ? '#94a3b8' : '#475569';
      ctx.lineWidth = isThick ? thickWidth : 1.5;
      
      ctx.beginPath();
      ctx.moveTo(gridAreaX, canvasY);
      ctx.lineTo(gridAreaX + gridAreaW, canvasY);
      ctx.stroke();
    }
    ctx.restore();

    // Draw Map Border
    ctx.strokeStyle = '#475569';
    ctx.lineWidth = scaleLevel === 0.5 ? 1 : 2;
    ctx.strokeRect(gridAreaX, gridAreaY, gridAreaW, gridAreaH);

    // 2. Collect existing rail stubs (half-block segments occupied by rails)
    const existingRailStubs = new Set<string>();

    paths.forEach((path) => {
      for (let i = 0; i < path.length - 1; i++) {
        const n1 = path[i];
        const n2 = path[i + 1];
        if (n1.attr.curve) {
          const cg = getCurveGeometry(n1.pos, n2.pos, n1.attr.curve);
          if (cg) {
            if (cg.dir1) existingRailStubs.add(`${n1.pos.x},${n1.pos.y}_${cg.dir1}`);
            if (cg.dir2) existingRailStubs.add(`${n2.pos.x},${n2.pos.y}_${cg.dir2}`);
          }
        } else {
          const dx = n2.pos.x - n1.pos.x;
          const dy = n2.pos.y - n1.pos.y;
          const steps = Math.max(Math.abs(dx), Math.abs(dy));
          if (steps > 0) {
            const stepX = dx / steps;
            const stepY = dy / steps;
            for (let s = 0; s < steps; s++) {
              const curX = Math.round(n1.pos.x + s * stepX);
              const curY = Math.round(n1.pos.y + s * stepY);
              const fwd = vecToDir(stepX, stepY);
              if (fwd) existingRailStubs.add(`${curX},${curY}_${fwd}`);
            }
            for (let s = 1; s <= steps; s++) {
              const curX = Math.round(n1.pos.x + s * stepX);
              const curY = Math.round(n1.pos.y + s * stepY);
              const bwd = vecToDir(-stepX, -stepY);
              if (bwd) existingRailStubs.add(`${curX},${curY}_${bwd}`);
            }
          }
        }
      }
    });

    // Register branch lines in existingRailStubs
    paths.forEach((path) => {
      path.forEach((node) => {
        if (node.attr.isBranch) {
          if (node.attr.branchOn) {
            const dx = node.attr.branchOn.x;
            const dy = node.attr.branchOn.y;
            const steps = Math.max(Math.abs(dx), Math.abs(dy));
            if (steps > 0) {
              const stepX = dx / steps;
              const stepY = dy / steps;
              for (let s = 0; s < steps; s++) {
                const curX = Math.round(node.pos.x + s * stepX);
                const curY = Math.round(node.pos.y + s * stepY);
                const fwd = vecToDir(stepX, stepY);
                if (fwd) existingRailStubs.add(`${curX},${curY}_${fwd}`);
              }
              for (let s = 1; s <= steps; s++) {
                const curX = Math.round(node.pos.x + s * stepX);
                const curY = Math.round(node.pos.y + s * stepY);
                const bwd = vecToDir(-stepX, -stepY);
                if (bwd) existingRailStubs.add(`${curX},${curY}_${bwd}`);
              }
            }
          }
          if (node.attr.branchOff) {
            const dx = node.attr.branchOff.x;
            const dy = node.attr.branchOff.y;
            const steps = Math.max(Math.abs(dx), Math.abs(dy));
            if (steps > 0) {
              const stepX = dx / steps;
              const stepY = dy / steps;
              for (let s = 0; s < steps; s++) {
                const curX = Math.round(node.pos.x + s * stepX);
                const curY = Math.round(node.pos.y + s * stepY);
                const fwd = vecToDir(stepX, stepY);
                if (fwd) existingRailStubs.add(`${curX},${curY}_${fwd}`);
              }
              for (let s = 1; s <= steps; s++) {
                const curX = Math.round(node.pos.x + s * stepX);
                const curY = Math.round(node.pos.y + s * stepY);
                const bwd = vecToDir(-stepX, -stepY);
                if (bwd) existingRailStubs.add(`${curX},${curY}_${bwd}`);
              }
            }
          }
        }
      });
    });

    // Classify direction annotations (Bug Rail mode only): if overlaps existing rail/branch -> erase, else -> add half-cell stub
    const erasedStubs = new Set<string>();
    const addedStubs: { pos: Vector; dir: Direction }[] = [];

    if (bugRailEnabled) {
      paths.forEach((path) => {
        path.forEach((node) => {
          if (node.attr.directions && node.attr.directions.length > 0) {
            node.attr.directions.forEach((dir) => {
              const key = `${node.pos.x},${node.pos.y}_${dir}`;
              if (existingRailStubs.has(key)) {
                erasedStubs.add(key);
              } else {
                addedStubs.push({ pos: node.pos, dir });
              }
            });
          }
          if (node.attr.isBranch) {
            if (node.attr.branchOn && node.attr.branchOnDirections) {
              const vOn = { x: node.pos.x + node.attr.branchOn.x, y: node.pos.y + node.attr.branchOn.y };
              node.attr.branchOnDirections.forEach((dir) => {
                const key = `${vOn.x},${vOn.y}_${dir}`;
                if (existingRailStubs.has(key)) {
                  erasedStubs.add(key);
                } else {
                  addedStubs.push({ pos: vOn, dir });
                }
              });
            }
            if (node.attr.branchOff && node.attr.branchOffDirections) {
              const vOff = { x: node.pos.x + node.attr.branchOff.x, y: node.pos.y + node.attr.branchOff.y };
              node.attr.branchOffDirections.forEach((dir) => {
                const key = `${vOff.x},${vOff.y}_${dir}`;
                if (existingRailStubs.has(key)) {
                  erasedStubs.add(key);
                } else {
                  addedStubs.push({ pos: vOff, dir });
                }
              });
            }
          }
        });
      });
    }

    // 3. Build 2D Cell State Map for Tile Rasterization
    type CellState = {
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
    };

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

    // Populate cells from paths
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

            // 4th cell completing the 2x2 curve square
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

      // Populate branches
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

    // Add un-overlapped half-cell direction stubs
    addedStubs.forEach(({ pos, dir }) => {
      const cell = getCell(pos.x, pos.y);
      cell.solidMask |= DIR_BITS[dir];
    });

    // Remove erased direction bits from edgeMask, and check non-bug-rail constraints before folding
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

    // Detect diagonal X-crossings across grid corners when Bug Rail mode is OFF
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
        if ((mask & 2) !== 0) getCorner(cell.x, cell.y).slashCells.push(cell);           // NE
        if ((mask & 32) !== 0) getCorner(cell.x - 1, cell.y - 1).slashCells.push(cell);  // SW
        if ((mask & 8) !== 0) getCorner(cell.x, cell.y - 1).backslashCells.push(cell);   // SE
        if ((mask & 128) !== 0) getCorner(cell.x - 1, cell.y).backslashCells.push(cell); // NW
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

    // 4. Draw Tiles on Canvas
    const prevSmoothing = ctx.imageSmoothingEnabled;
    ctx.imageSmoothingEnabled = false;

    const drawTileUrl = (url: string, cellLeft: number, cellTop: number) => {
      const sprite = getRailSprite(url);
      if (sprite) {
        ctx.drawImage(sprite, cellLeft, cellTop, size, size);
      }
    };

    const drawMaskAsOpenEnds = (mask: number, cellLeft: number, cellTop: number) => {
      for (const b of BIT_ORDER) {
        if ((mask & b) !== 0 && OPEN_END_TILES[b]) {
          drawTileUrl(OPEN_END_TILES[b], cellLeft, cellTop);
        }
      }
    };

    const drawOffEdgeLayered = (mask: number, cellLeft: number, cellTop: number) => {
      if (OFF_EDGE_TILES[mask]) {
        drawTileUrl(OFF_EDGE_TILES[mask], cellLeft, cellTop);
        return;
      }
      let rem = mask;
      for (const pair of [34, 136]) {
        if ((rem & pair) === pair && OFF_EDGE_TILES[pair]) {
          drawTileUrl(OFF_EDGE_TILES[pair], cellLeft, cellTop);
          rem &= ~pair;
        }
      }
      for (const pair of [17, 68]) {
        if ((rem & pair) === pair && EDGE_TILES[pair]) {
          drawTileUrl(EDGE_TILES[pair], cellLeft, cellTop);
          rem &= ~pair;
        }
      }
      if (rem !== 0) {
        drawMaskAsOpenEnds(rem, cellLeft, cellTop);
      }
    };

    const drawEdgeLayered = (mask: number, cellLeft: number, cellTop: number) => {
      if (EDGE_TILES[mask]) {
        drawTileUrl(EDGE_TILES[mask], cellLeft, cellTop);
        return;
      }
      let rem = mask;
      for (const pair of [17, 68, 34, 136]) {
        if ((rem & pair) === pair && EDGE_TILES[pair]) {
          drawTileUrl(EDGE_TILES[pair], cellLeft, cellTop);
          rem &= ~pair;
        }
      }
      if (rem !== 0) {
        drawMaskAsOpenEnds(rem, cellLeft, cellTop);
      }
    };

    const drawNodeLayered = (cell: CellState, cellLeft: number, cellTop: number) => {
      if (cell.isBranch) {
        let matchedBranch: number | undefined;
        for (const bm of BRANCH_MASKS) {
          if ((cell.solidMask & bm) === bm && NORMAL_NODE_TILES[bm]) {
            matchedBranch = bm;
            break;
          }
        }
        if (matchedBranch !== undefined) {
          drawMaskAsOpenEnds(cell.solidMask & ~matchedBranch, cellLeft, cellTop);
          drawTileUrl(NORMAL_NODE_TILES[matchedBranch], cellLeft, cellTop);
        } else {
          drawMaskAsOpenEnds(cell.solidMask, cellLeft, cellTop);
        }
        return;
      }

      if (cell.isOffTarget) {
        let matchedOff: number | undefined;
        for (const keyStr of Object.keys(OFF_NODE_TILES)) {
          const om = Number(keyStr);
          if ((cell.solidMask & om) === om) {
            matchedOff = om;
            break;
          }
        }
        if (matchedOff !== undefined) {
          drawMaskAsOpenEnds(cell.solidMask & ~matchedOff, cellLeft, cellTop);
          drawTileUrl(OFF_NODE_TILES[matchedOff], cellLeft, cellTop);
        } else {
          drawMaskAsOpenEnds(cell.solidMask, cellLeft, cellTop);
          const firstBit = BIT_ORDER.find((b) => (cell.solidMask & b) !== 0);
          if (firstBit !== undefined && NORMAL_NODE_TILES[firstBit]) {
            drawTileUrl(NORMAL_NODE_TILES[firstBit], cellLeft, cellTop);
          }
        }
        return;
      }

      drawMaskAsOpenEnds(cell.solidMask, cellLeft, cellTop);
    };

    const countBits = (mask: number) => {
      let c = 0;
      for (const b of BIT_ORDER) {
        if ((mask & b) !== 0) c++;
      }
      return c;
    };

    cellMap.forEach((cell) => {
      const cellLeft = offset.x + (cell.x - 0.5) * size;
      const cellTop = offset.y - (cell.y + 0.5) * size;

      // Skip tiles completely outside viewport
      if (
        cellLeft + size < 0 ||
        cellLeft > canvas.width ||
        cellTop + size < 0 ||
        cellTop > canvas.height
      ) {
        return;
      }

      // Evaluate error conditions: curve 2x2 zone intrusion or out-of-table bitmask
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

      if (cellError) {
        ctx.fillStyle = '#FF69B4';
        ctx.fillRect(cellLeft, cellTop, size, size);
        return;
      }

      // Layer 1: OFF dashed rail edges
      if (cell.offEdgeMask !== 0) {
        if (OFF_EDGE_TILES[cell.offEdgeMask]) {
          drawTileUrl(OFF_EDGE_TILES[cell.offEdgeMask], cellLeft, cellTop);
        } else if (bugRailEnabled) {
          drawOffEdgeLayered(cell.offEdgeMask, cellLeft, cellTop);
        }
      }

      // Layer 2: 3-cell curve tiles
      cell.curveSrcs.forEach((src) => {
        drawTileUrl(src, cellLeft, cellTop);
      });

      // Layer 3: Straight Edge tiles (17, 68, 34, 136)
      if (cell.edgeMask !== 0) {
        if (EDGE_TILES[cell.edgeMask]) {
          drawTileUrl(EDGE_TILES[cell.edgeMask], cellLeft, cellTop);
        } else if (bugRailEnabled) {
          drawEdgeLayered(cell.edgeMask, cellLeft, cellTop);
        }
      }

      // Layer 4: Node / OffNode / OpenEnd tiles (or transparent layered decomposition in Bug Rail mode)
      if (nodeTileUrl) {
        drawTileUrl(nodeTileUrl, cellLeft, cellTop);
      } else if (bitCount > 0 && bugRailEnabled) {
        drawNodeLayered(cell, cellLeft, cellTop);
      }
    });

    ctx.imageSmoothingEnabled = prevSmoothing;

    // 5. Draw Block Arrows (drawn over rail tiles)
    paths.forEach((path) => {
      for (let i = 0; i < path.length - 1; i++) {
        const n1 = path[i];
        const n2 = path[i + 1];
        if (!n1.attr.hasBlock) continue;

        const p1 = { x: offset.x + n1.pos.x * size, y: offset.y - n1.pos.y * size };
        const p2 = { x: offset.x + n2.pos.x * size, y: offset.y - n2.pos.y * size };

        let arrowX: number;
        let arrowY: number;
        const angle = Math.atan2(p2.y - p1.y, p2.x - p1.x);

        const cg = n1.attr.curve ? getCurveGeometry(n1.pos, n2.pos, n1.attr.curve) : null;
        if (cg) {
          const ctrlPx = offset.x + cg.ctrlX * size;
          const ctrlPy = offset.y - cg.ctrlY * size;
          arrowX = 0.25 * p1.x + 0.5 * ctrlPx + 0.25 * p2.x;
          arrowY = 0.25 * p1.y + 0.5 * ctrlPy + 0.25 * p2.y;
        } else {
          arrowX = (p1.x + p2.x) / 2;
          arrowY = (p1.y + p2.y) / 2;
        }

        const blockSize = (GRID_SIZE * 11 / 12) * zoom;
        const radius = 4 * zoom;

        ctx.save();
        ctx.translate(arrowX, arrowY);

        const blockColor = getBlockColor(n1.attr.blockPrefix, usedPrefixes);

        ctx.fillStyle = blockColor;
        ctx.beginPath();
        ctx.roundRect(-blockSize / 2, -blockSize / 2, blockSize, blockSize, radius);
        ctx.fill();
        ctx.strokeStyle = 'rgba(0,0,0,0.2)';
        ctx.lineWidth = 1 * zoom;
        ctx.stroke();

        ctx.save();
        ctx.rotate(angle);
        if (n1.attr.hasBlock === 'left') ctx.rotate(Math.PI);

        const arrowLen = blockSize * 0.6;
        ctx.fillStyle = '#facc15';
        ctx.strokeStyle = '#000000';
        ctx.lineWidth = 1.5 * zoom;

        ctx.beginPath();
        ctx.moveTo(-arrowLen / 2, -arrowLen / 4);
        ctx.lineTo(arrowLen / 6, -arrowLen / 4);
        ctx.lineTo(arrowLen / 6, -arrowLen / 2);
        ctx.lineTo(arrowLen / 2, 0);
        ctx.lineTo(arrowLen / 6, arrowLen / 2);
        ctx.lineTo(arrowLen / 6, arrowLen / 4);
        ctx.lineTo(-arrowLen / 2, arrowLen / 4);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.restore();

        ctx.restore();
      }
    });

    if (bugRailEnabled && standaloneParts.length > 0) {
      standaloneParts.forEach((part) => {
        const px = offset.x + part.pos.x * size;
        const py = offset.y - part.pos.y * size;
        const dv = DIR_VECTORS[part.dir] || { x: 0.5, y: 0 };
        const angle = Math.atan2(-dv.y, dv.x);
        const blockSize = (GRID_SIZE * 11 / 12) * zoom;
        const radius = 4 * zoom;

        ctx.save();
        ctx.translate(px, py);

        ctx.fillStyle = getBlockColor(part.prefix, usedPrefixes);
        ctx.beginPath();
        ctx.roundRect(-blockSize / 2, -blockSize / 2, blockSize, blockSize, radius);
        ctx.fill();
        ctx.strokeStyle = 'rgba(0,0,0,0.2)';
        ctx.lineWidth = 1 * zoom;
        ctx.stroke();

        ctx.save();
        ctx.rotate(angle);

        const arrowLen = blockSize * 0.6;
        ctx.fillStyle = '#facc15';
        ctx.strokeStyle = '#000000';
        ctx.lineWidth = 1.5 * zoom;

        ctx.beginPath();
        ctx.moveTo(-arrowLen / 2, -arrowLen / 4);
        ctx.lineTo(arrowLen / 6, -arrowLen / 4);
        ctx.lineTo(arrowLen / 6, -arrowLen / 2);
        ctx.lineTo(arrowLen / 2, 0);
        ctx.lineTo(arrowLen / 6, arrowLen / 2);
        ctx.lineTo(arrowLen / 6, arrowLen / 4);
        ctx.lineTo(-arrowLen / 2, arrowLen / 4);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.restore();

        ctx.restore();
      });
    }

    // 6. Active Drawing Mode Anchor & Warp Preview Overlays
    if (appMode === 'draw' && warpPreview) {
      const { srcSeg, newP1, newP2, curve, isValid } = warpPreview;
      const strokeColor = isValid ? '#facc15' : '#ef4444';
      const fillTint = isValid ? 'rgba(250, 204, 21, 0.22)' : 'rgba(239, 68, 68, 0.22)';

      ctx.save();
      // Highlight source rail being grabbed
      ctx.beginPath();
      const sp1x = offset.x + srcSeg.p1.x * size;
      const sp1y = offset.y - srcSeg.p1.y * size;
      const sp2x = offset.x + srcSeg.p2.x * size;
      const sp2y = offset.y - srcSeg.p2.y * size;
      ctx.moveTo(sp1x, sp1y);
      if (srcSeg.curve) {
        const scg = getCurveGeometry(srcSeg.p1, srcSeg.p2, srcSeg.curve);
        if (scg) {
          ctx.quadraticCurveTo(
            offset.x + scg.ctrlX * size,
            offset.y - scg.ctrlY * size,
            sp2x,
            sp2y
          );
        } else {
          ctx.lineTo(sp2x, sp2y);
        }
      } else {
        ctx.lineTo(sp2x, sp2y);
      }
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.75)';
      ctx.lineWidth = Math.max(3, 5 * zoom);
      ctx.setLineDash([6 * zoom, 4 * zoom]);
      ctx.stroke();
      ctx.setLineDash([]);

      // Destination preview track
      const np1x = offset.x + newP1.x * size;
      const np1y = offset.y - newP1.y * size;
      const np2x = offset.x + newP2.x * size;
      const np2y = offset.y - newP2.y * size;
      ctx.beginPath();
      ctx.moveTo(np1x, np1y);
      if (curve) {
        const ncg = getCurveGeometry(newP1, newP2, curve);
        if (ncg) {
          ctx.quadraticCurveTo(
            offset.x + ncg.ctrlX * size,
            offset.y - ncg.ctrlY * size,
            np2x,
            np2y
          );
        } else {
          ctx.lineTo(np2x, np2y);
        }
      } else {
        ctx.lineTo(np2x, np2y);
      }
      ctx.strokeStyle = strokeColor;
      ctx.lineWidth = Math.max(3, 4 * zoom);
      ctx.stroke();

      // Yellow (or Red if invalid) borders on destination endpoint cells
      const drawEndpointBox = (gx: number, gy: number) => {
        const left = offset.x + (gx - 0.5) * size;
        const top = offset.y - (gy + 0.5) * size;
        ctx.fillStyle = fillTint;
        ctx.fillRect(left, top, size, size);
        ctx.strokeStyle = strokeColor;
        ctx.lineWidth = Math.max(2.5, 3 * zoom);
        ctx.strokeRect(left + 1.5, top + 1.5, size - 3, size - 3);
      };
      drawEndpointBox(newP1.x, newP1.y);
      drawEndpointBox(newP2.x, newP2.y);
      ctx.restore();
    } else if (appMode === 'draw' && partWarpPreview) {
      const { origPos, previewPos, previewDir, prefix, isValid } = partWarpPreview;
      const strokeColor = isValid ? '#facc15' : '#ef4444';
      const fillTint = isValid ? 'rgba(250, 204, 21, 0.22)' : 'rgba(239, 68, 68, 0.22)';
      const blockSize = (GRID_SIZE * 11 / 12) * zoom;
      const radius = 4 * zoom;

      ctx.save();
      // Dashed white outline at original part location
      const origLeft = offset.x + origPos.x * size - blockSize / 2;
      const origTop = offset.y - origPos.y * size - blockSize / 2;
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)';
      ctx.lineWidth = Math.max(2, 2.5 * zoom);
      ctx.setLineDash([5 * zoom, 3 * zoom]);
      ctx.beginPath();
      ctx.roundRect(origLeft, origTop, blockSize, blockSize, radius);
      ctx.stroke();
      ctx.setLineDash([]);

      // Destination preview part (translucent)
      const px = offset.x + previewPos.x * size;
      const py = offset.y - previewPos.y * size;
      const dv = DIR_VECTORS[previewDir] || { x: 0.5, y: 0 };
      const angle = Math.atan2(-dv.y, dv.x);
      const previewPrefixes =
        prefix && prefix !== 'N' && !usedPrefixes.includes(prefix)
          ? [...usedPrefixes, prefix].sort()
          : usedPrefixes;

      ctx.save();
      ctx.globalAlpha = 0.85;
      ctx.translate(px, py);
      ctx.fillStyle = getBlockColor(prefix, previewPrefixes);
      ctx.beginPath();
      ctx.roundRect(-blockSize / 2, -blockSize / 2, blockSize, blockSize, radius);
      ctx.fill();

      ctx.save();
      ctx.rotate(angle);
      const arrowLen = blockSize * 0.6;
      ctx.fillStyle = '#facc15';
      ctx.strokeStyle = '#000000';
      ctx.lineWidth = 1.5 * zoom;
      ctx.beginPath();
      ctx.moveTo(-arrowLen / 2, -arrowLen / 4);
      ctx.lineTo(arrowLen / 6, -arrowLen / 4);
      ctx.lineTo(arrowLen / 6, -arrowLen / 2);
      ctx.lineTo(arrowLen / 2, 0);
      ctx.lineTo(arrowLen / 6, arrowLen / 2);
      ctx.lineTo(arrowLen / 6, arrowLen / 4);
      ctx.lineTo(-arrowLen / 2, arrowLen / 4);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
      ctx.restore();

      // Yellow (or Red if invalid) cell border around destination
      const boxLeft = offset.x + (previewPos.x - 0.5) * size;
      const boxTop = offset.y - (previewPos.y + 0.5) * size;
      ctx.fillStyle = fillTint;
      ctx.fillRect(boxLeft, boxTop, size, size);
      ctx.strokeStyle = strokeColor;
      ctx.lineWidth = Math.max(2.5, 3 * zoom);
      ctx.strokeRect(boxLeft + 1.5, boxTop + 1.5, size - 3, size - 3);
      ctx.restore();
    } else if (appMode === 'draw' && drawOverlayPos) {
      const cx = offset.x + drawOverlayPos.x * size;
      const cy = offset.y - drawOverlayPos.y * size;
      ctx.save();
      ctx.beginPath();
      ctx.arc(cx, cy, size * 0.42, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.95)';
      ctx.lineWidth = Math.max(2, 2.5 * zoom);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(cx, cy, size * 0.42 + 2, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(0, 0, 0, 0.75)';
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.restore();
    }

  }, [paths, standaloneParts, origin, zoom, offset, usedPrefixes, mapMode, canvasSize, tilesReady, scaleLevel, bugRailEnabled, appMode, drawOverlayPos, warpPreview, partWarpPreview]);

  // --- Drawing Mode Actions ---

  const clearLongPressTimer = () => {
    if (longPressTimerRef.current !== null) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
  };

  useEffect(() => {
    return () => {
      clearLongPressTimer();
    };
  }, []);

  const pushUndoSnapshot = (snapshot: DrawGraph) => {
    setUndoStack((prev) => [...prev.slice(-(MAX_UNDO - 1)), cloneGraph(snapshot)]);
  };

  const applyNewGraph = (nextGraph: DrawGraph, recordSnapshot?: DrawGraph) => {
    if (recordSnapshot) {
      pushUndoSnapshot(recordSnapshot);
    }
    setDrawGraph(nextGraph);
    setCode(graphToNVS(nextGraph));
  };

  const handleSwitchAppMode = (nextMode: 'decode' | 'draw') => {
    if (nextMode === appMode) return;
    clearLongPressTimer();
    setLongPressMenu(null);
    setDrawOverlayPos(null);
    setWarpPreview(null);
    setPartWarpPreview(null);
    drawSessionRef.current = null;
    warpSessionRef.current = null;
    partWarpSessionRef.current = null;
    eraseSessionRef.current = null;

    if (nextMode === 'draw') {
      const imported = pathsToDrawGraph(paths, standaloneParts);
      let maxLetterIdx = 1;
      imported.segments.forEach((s) => {
        if (s.block?.prefix && s.block.prefix.length === 1) {
          const codePoint = s.block.prefix.charCodeAt(0);
          if (codePoint >= 65 && codePoint <= 90) {
            maxLetterIdx = Math.max(maxLetterIdx, codePoint - 64);
          }
        }
      });
      imported.standaloneParts.forEach((p) => {
        if (p.prefix && p.prefix.length === 1) {
          const codePoint = p.prefix.charCodeAt(0);
          if (codePoint >= 65 && codePoint <= 90) {
            maxLetterIdx = Math.max(maxLetterIdx, codePoint - 64);
          }
        }
      });
      setUnlockedPartCount((prev) => Math.max(prev, maxLetterIdx));
      setDrawGraph(imported);
      setUndoStack([]);
      setDrawTool('draw');
    }
    setAppMode(nextMode);
  };

  const handleToggleBugRail = () => {
    if (!bugRailUnlocked) {
      setBugRailUnlocked(true);
      setBugRailEnabled(true);
      return;
    }
    if (!bugRailEnabled) {
      setBugRailEnabled(true);
      return;
    }
    setShowDisableBugRailConfirm(true);
  };

  const confirmDisableBugRail = () => {
    setShowDisableBugRailConfirm(false);
    setBugRailEnabled(false);
    clearLongPressTimer();
    if (longPressMenu?.target.type === 'standalone-part-menu') {
      setLongPressMenu(null);
    }

    const cleanedGraph = sanitizeGraph({
      ...drawGraph,
      standaloneParts: [],
    });
    setDrawGraph(cleanedGraph);
    setUndoStack((prev) =>
      prev.map((snap) =>
        sanitizeGraph({
          ...snap,
          standaloneParts: [],
        })
      )
    );

    if (appMode === 'draw') {
      setCode(graphToNVS(cleanedGraph));
    } else {
      setCode((prevCode) => stripBugFeaturesFromNVS(prevCode));
    }
  };

  const handleUndo = () => {
    if (undoStack.length === 0) return;
    clearLongPressTimer();
    setLongPressMenu(null);
    setDrawOverlayPos(null);
    setWarpPreview(null);
    setPartWarpPreview(null);
    const prev = undoStack[undoStack.length - 1];
    setUndoStack((s) => s.slice(0, -1));
    setDrawGraph(prev);
    setCode(graphToNVS(prev));
  };

  const handleResetDraw = () => {
    clearLongPressTimer();
    setLongPressMenu(null);
    setDrawOverlayPos(null);
    setWarpPreview(null);
    setPartWarpPreview(null);
    if (drawGraph.segments.length > 0 || (drawGraph.standaloneParts?.length || 0) > 0) {
      pushUndoSnapshot(drawGraph);
    }
    setDrawGraph(EMPTY_GRAPH);
    setCode('');
  };

  const handleCopyCode = async () => {
    if (!code) return;
    try {
      await navigator.clipboard.writeText(code);
      setCopiedCode(true);
      window.setTimeout(() => setCopiedCode(false), 1500);
    } catch {
      // Fallback ignored if clipboard blocked
    }
  };

  const clientToGrid = (clientX: number, clientY: number): { localX: number; localY: number; gx: number; gy: number } | null => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    const localX = clientX - rect.left;
    const localY = clientY - rect.top;
    const size = GRID_SIZE * zoom;
    const gx = (localX - offset.x) / size;
    const gy = (offset.y - localY) / size;
    return { localX, localY, gx, gy };
  };

  const openMenuForTarget = (target: LongPressMenuTarget, fingerLocal?: { x: number; y: number }) => {
    const size = GRID_SIZE * zoom;
    const fingerX = fingerLocal ? fingerLocal.x : offset.x + target.pos.x * size;
    const fingerY = fingerLocal ? fingerLocal.y : offset.y - target.pos.y * size;
    setLongPressMenu({
      target,
      fingerX,
      fingerY,
      openedAt: performance.now(),
    });
  };

  const handleSelectMenuBranch = (onDir: Direction) => {
    if (!longPressMenu || longPressMenu.target.type !== 'branch') return;
    if (performance.now() - longPressMenu.openedAt < 240) return;
    const { nodeKey, pos } = longPressMenu.target;
    const incidentIds = new Set<string>(
      drawGraph.segments
        .filter(
          (s) =>
            (s.p1.x === pos.x && s.p1.y === pos.y) ||
            (s.p2.x === pos.x && s.p2.y === pos.y)
        )
        .map((s) => s.id)
    );
    const candidate = sanitizeGraph({
      ...drawGraph,
      branches: { ...drawGraph.branches, [nodeKey]: onDir },
    });
    if (
      validateGraph(candidate, mapBounds, {
        bugRailEnabled,
        boundsCheckSegIds: incidentIds,
        focusSegIds: incidentIds,
      })
    ) {
      applyNewGraph(candidate, drawGraph);
    }
    setLongPressMenu(null);
  };

  const handleSelectMenuCurve = (curve: 'up' | 'down' | 'straight') => {
    if (!longPressMenu) return;
    if (performance.now() - longPressMenu.openedAt < 240) return;
    const target = longPressMenu.target;
    if (target.type === 'segment-menu') {
      const candidate = sanitizeGraph({
        ...drawGraph,
        segments: drawGraph.segments.map((s) => {
          if (s.id !== target.segId) return s;
          return curve === 'straight'
            ? canonicalSegment(s.p1, s.p2, undefined, s.block)
            : canonicalSegment(s.p1, s.p2, curve, s.block);
        }),
      });
      if (
        validateGraph(candidate, mapBounds, {
          bugRailEnabled,
          boundsCheckSegIds: new Set([target.segId]),
          focusSegIds: new Set([target.segId]),
        })
      ) {
        applyNewGraph(candidate, drawGraph);
      }
    } else if (target.type === 'corner-curve' && curve !== 'straight') {
      const newSeg = canonicalSegment(target.p1, target.p2, curve);
      const candidate = sanitizeGraph({
        ...drawGraph,
        segments: [
          ...drawGraph.segments.filter((s) => s.id !== target.seg1Id && s.id !== target.seg2Id),
          newSeg,
        ],
      });
      if (
        validateGraph(candidate, mapBounds, {
          bugRailEnabled,
          boundsCheckSegIds: new Set([newSeg.id]),
          focusSegIds: new Set([newSeg.id]),
        })
      ) {
        applyNewGraph(candidate, drawGraph);
      }
    }
    setLongPressMenu(null);
  };

  const handleSelectMenuPart = (prefix: string) => {
    if (!longPressMenu || longPressMenu.target.type !== 'segment-menu') return;
    if (performance.now() - longPressMenu.openedAt < 240) return;
    const next = setSegmentBlockPrefix(drawGraph, longPressMenu.target.segId, prefix);
    if (
      validateGraph(next, mapBounds, {
        bugRailEnabled,
        boundsCheckSegIds: new Set([longPressMenu.target.segId]),
        focusSegIds: new Set([longPressMenu.target.segId]),
      })
    ) {
      applyNewGraph(next, drawGraph);
    }
    setLongPressMenu(null);
  };

  const handleSelectMenuStandalonePartPrefix = (prefix: string) => {
    if (!longPressMenu || longPressMenu.target.type !== 'standalone-part-menu') return;
    if (performance.now() - longPressMenu.openedAt < 240) return;
    const next = setStandalonePartPrefix(drawGraph, longPressMenu.target.partId, prefix);
    applyNewGraph(next, drawGraph);
    setLongPressMenu(null);
  };

  const evaluatePartWarp = (
    baseGraph: DrawGraph,
    origPos: Vector,
    origDir: Direction,
    prefix: string | undefined,
    dx: number,
    dy: number
  ) => {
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
      const towardEnd = computeBlockTowardEndForDir(snapSeg, origDir);
      const nextBlock = { ...(prefix ? { prefix } : {}), towardEnd };
      const nextSeg = canonicalSegment(snapSeg.p1, snapSeg.p2, snapSeg.curve, nextBlock);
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
  };

  // --- Interaction ---

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    // 2-finger touch panning works in any mode/tool
    if (pointersRef.current.size === 2) {
      clearLongPressTimer();
      setDrawOverlayPos(null);
      setWarpPreview(null);
      setPartWarpPreview(null);
      if (drawSessionRef.current?.didMutate) {
        pushUndoSnapshot(drawSessionRef.current.snapshot);
      }
      if (eraseSessionRef.current?.didErase) {
        pushUndoSnapshot(eraseSessionRef.current.snapshot);
      }
      drawSessionRef.current = null;
      warpSessionRef.current = null;
      partWarpSessionRef.current = null;
      eraseSessionRef.current = null;
      activePointerIdRef.current = null;
      setIsDragging(false);

      const pts = Array.from(pointersRef.current.values() as Iterable<Vector>);
      twoFingerPanRef.current = {
        midX: (pts[0].x + pts[1].x) / 2,
        midY: (pts[0].y + pts[1].y) / 2,
        offsetX: offset.x,
        offsetY: offset.y,
      };
      return;
    }

    if (pointersRef.current.size > 2) return;

    const isPanAction =
      appMode === 'decode' ||
      drawTool === 'move' ||
      (e.pointerType === 'mouse' && (e.button === 1 || e.button === 2));

    if (isPanAction) {
      if (e.pointerType === 'mouse' && e.button !== 0 && e.button !== 1 && e.button !== 2) return;
      if (activePointerIdRef.current !== null) return;
      activePointerIdRef.current = e.pointerId;
      e.currentTarget.setPointerCapture(e.pointerId);
      setIsDragging(true);
      setLongPressMenu(null);
      dragStart.current = { x: e.clientX - offset.x, y: e.clientY - offset.y };
      return;
    }

    if (e.pointerType === 'mouse' && e.button !== 0) return;
    const coords = clientToGrid(e.clientX, e.clientY);
    if (!coords) return;

    setLongPressMenu(null);
    e.currentTarget.setPointerCapture(e.pointerId);

    if (drawTool === 'erase') {
      const snapshot = cloneGraph(drawGraph);
      let current = cloneGraph(drawGraph);
      let didErase = false;
      const erasedBlockSegIds = new Set<string>();
      const erasedStandaloneIds = new Set<string>();
      const erasedStandalonePosKeys = new Set<string>();

      const standaloneHit = bugRailEnabled
        ? findStandalonePartAt(current, coords.gx, coords.gy, 0.52)
        : null;
      if (standaloneHit) {
        current = removeStandalonePartById(current, standaloneHit.id);
        erasedStandaloneIds.add(standaloneHit.id);
        erasedStandalonePosKeys.add(posKey(standaloneHit.pos.x, standaloneHit.pos.y));
        didErase = true;
      } else {
        const blockHit = findBlockSegmentAt(current, coords.gx, coords.gy, 0.52);
        if (blockHit) {
          current = removeSegmentBlock(current, blockHit.id);
          erasedBlockSegIds.add(blockHit.id);
          didErase = true;
        } else {
          const hit = findHitSegment(current, coords.gx, coords.gy, 0.52);
          if (hit) {
            current = removeSegmentById(current, hit.id);
            didErase = true;
          }
        }
      }

      if (didErase) {
        setDrawGraph(current);
        setCode(graphToNVS(current));
      }
      eraseSessionRef.current = {
        pointerId: e.pointerId,
        prevGrid: { x: coords.gx, y: coords.gy },
        snapshot,
        currentGraph: current,
        didErase,
        erasedBlockSegIds,
        erasedStandaloneIds,
        erasedStandalonePosKeys,
      };
      return;
    }

    // drawTool === 'draw' — Priority: parts (standalone / rail-mounted) > rail nodes/segments
    const standaloneHit = bugRailEnabled
      ? findStandalonePartAt(drawGraph, coords.gx, coords.gy, 0.52)
      : null;
    const blockHit = findBlockSegmentAt(drawGraph, coords.gx, coords.gy, 0.52);
    let grabbedPart:
      | { kind: 'standalone'; part: StandalonePart }
      | { kind: 'rail-block'; seg: DrawSegment }
      | null = null;
    if (standaloneHit && blockHit) {
      const dStandalone = Math.hypot(coords.gx - standaloneHit.pos.x, coords.gy - standaloneHit.pos.y);
      const blockMid = getSegmentMidpoint(blockHit);
      const dBlock = Math.hypot(coords.gx - blockMid.x, coords.gy - blockMid.y);
      grabbedPart =
        dStandalone <= dBlock
          ? { kind: 'standalone', part: standaloneHit }
          : { kind: 'rail-block', seg: blockHit };
    } else if (standaloneHit) {
      grabbedPart = { kind: 'standalone', part: standaloneHit };
    } else if (blockHit) {
      grabbedPart = { kind: 'rail-block', seg: blockHit };
    }

    const nearNode = grabbedPart ? null : findNodeNear(drawGraph, coords.gx, coords.gy, 0.45);
    const middleGrabSeg =
      grabbedPart || nearNode ? null : findHitSegment(drawGraph, coords.gx, coords.gy, 0.55);

    const ax = Math.max(mapBounds.minX, Math.min(mapBounds.maxX, Math.round(coords.gx)));
    const ay = Math.max(mapBounds.minY, Math.min(mapBounds.maxY, Math.round(coords.gy)));
    const snapshot = cloneGraph(drawGraph);
    const current = cloneGraph(drawGraph);

    drawSessionRef.current = {
      pointerId: e.pointerId,
      anchor: { x: ax, y: ay },
      startClient: { x: e.clientX, y: e.clientY },
      startLocal: { x: coords.localX, y: coords.localY },
      startGrid: { x: coords.gx, y: coords.gy },
      grabbedPart,
      middleGrabSeg,
      moved: false,
      longPressTriggered: false,
      didMutate: false,
      snapshot,
      currentGraph: current,
      backStack: [],
    };
    if (!grabbedPart && !middleGrabSeg) {
      setDrawOverlayPos({ x: ax, y: ay });
    }

    clearLongPressTimer();
    longPressTimerRef.current = window.setTimeout(() => {
      const session = drawSessionRef.current;
      if (!session || session.pointerId !== e.pointerId || session.moved) return;
      const target = findLongPressTarget(
        session.currentGraph,
        session.startGrid.x,
        session.startGrid.y,
        mapBounds,
        { bugRailEnabled }
      );
      if (target) {
        session.longPressTriggered = true;
        setDrawOverlayPos(null);
        openMenuForTarget(target, session.startLocal);
      }
    }, 420);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (pointersRef.current.has(e.pointerId)) {
      pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    }

    if (twoFingerPanRef.current && pointersRef.current.size >= 2) {
      const pts = Array.from(pointersRef.current.values() as Iterable<Vector>);
      const curMidX = (pts[0].x + pts[1].x) / 2;
      const curMidY = (pts[0].y + pts[1].y) / 2;
      updateClampedOffset(
        twoFingerPanRef.current.offsetX + (curMidX - twoFingerPanRef.current.midX),
        twoFingerPanRef.current.offsetY + (curMidY - twoFingerPanRef.current.midY)
      );
      return;
    }

    if (isDragging && activePointerIdRef.current === e.pointerId) {
      updateClampedOffset(
        e.clientX - dragStart.current.x,
        e.clientY - dragStart.current.y
      );
      return;
    }

    if (appMode !== 'draw') return;

    const coords = clientToGrid(e.clientX, e.clientY);
    if (!coords) return;

    if (eraseSessionRef.current && eraseSessionRef.current.pointerId === e.pointerId) {
      const session = eraseSessionRef.current;
      const dx = coords.gx - session.prevGrid.x;
      const dy = coords.gy - session.prevGrid.y;
      const dist = Math.hypot(dx, dy);
      const samples = Math.max(1, Math.ceil(dist / 0.28));
      let changed = false;

      for (let i = 1; i <= samples; i++) {
        const sx = session.prevGrid.x + (dx * i) / samples;
        const sy = session.prevGrid.y + (dy * i) / samples;
        const standaloneHit = bugRailEnabled
          ? findStandalonePartAt(session.currentGraph, sx, sy, 0.52)
          : null;
        const standalonePosKey = standaloneHit
          ? posKey(standaloneHit.pos.x, standaloneHit.pos.y)
          : '';
        if (
          standaloneHit &&
          !session.erasedStandaloneIds.has(standaloneHit.id) &&
          !session.erasedStandalonePosKeys.has(standalonePosKey)
        ) {
          session.currentGraph = removeStandalonePartById(session.currentGraph, standaloneHit.id);
          session.erasedStandaloneIds.add(standaloneHit.id);
          session.erasedStandalonePosKeys.add(standalonePosKey);
          session.didErase = true;
          changed = true;
        } else {
          const blockHit = findBlockSegmentAt(session.currentGraph, sx, sy, 0.52);
          if (blockHit && !session.erasedBlockSegIds.has(blockHit.id)) {
            session.currentGraph = removeSegmentBlock(session.currentGraph, blockHit.id);
            session.erasedBlockSegIds.add(blockHit.id);
            session.didErase = true;
            changed = true;
          } else {
            const hit = findHitSegment(session.currentGraph, sx, sy, 0.52);
            if (hit && !session.erasedBlockSegIds.has(hit.id)) {
              session.currentGraph = removeSegmentById(session.currentGraph, hit.id);
              session.didErase = true;
              changed = true;
            }
          }
        }
      }
      session.prevGrid = { x: coords.gx, y: coords.gy };
      if (changed) {
        setDrawGraph(session.currentGraph);
        setCode(graphToNVS(session.currentGraph));
      }
      return;
    }

    // Active part warp drag (standalone or rail-mounted)
    if (partWarpSessionRef.current && partWarpSessionRef.current.pointerId === e.pointerId) {
      const ws = partWarpSessionRef.current;
      const dx = Math.round(coords.gx - ws.grabGrid.x);
      const dy = Math.round(coords.gy - ws.grabGrid.y);
      const evaluated = evaluatePartWarp(ws.baseGraph, ws.origPos, ws.origDir, ws.prefix, dx, dy);
      ws.dx = dx;
      ws.dy = dy;
      ws.candidate = evaluated.candidate;
      ws.isValid = evaluated.isValid;
      setPartWarpPreview({
        origPos: ws.origPos,
        previewPos: evaluated.previewPos,
        previewDir: evaluated.previewDir,
        prefix: ws.prefix,
        isValid: evaluated.isValid,
      });
      return;
    }

    // Active rail warp drag
    if (warpSessionRef.current && warpSessionRef.current.pointerId === e.pointerId) {
      const ws = warpSessionRef.current;
      const dx = Math.round(coords.gx - ws.grabGrid.x);
      const dy = Math.round(coords.gy - ws.grabGrid.y);
      const newP1 = { x: ws.srcSeg.p1.x + dx, y: ws.srcSeg.p1.y + dy };
      const newP2 = { x: ws.srcSeg.p2.x + dx, y: ws.srcSeg.p2.y + dy };

      if (dx === 0 && dy === 0) {
        ws.dx = 0;
        ws.dy = 0;
        ws.candidate = null;
        ws.isValid = true;
        setWarpPreview({
          srcSeg: ws.srcSeg,
          newP1,
          newP2,
          curve: ws.srcSeg.curve,
          isValid: true,
        });
        return;
      }

      const movedSeg = canonicalSegment(newP1, newP2, ws.srcSeg.curve, ws.srcSeg.block);
      const duplicate = ws.baseGraph.segments.some((s) => s.id === movedSeg.id);
      let isValid = false;
      let candidate: DrawGraph | null = null;

      if (!duplicate) {
        const nextOpen = [...ws.baseGraph.openNodes];
        if (ws.carryP1Open) nextOpen.push(posKey(newP1.x, newP1.y));
        if (ws.carryP2Open) nextOpen.push(posKey(newP2.x, newP2.y));
        candidate = sanitizeGraph({
          ...ws.baseGraph,
          segments: [...ws.baseGraph.segments, movedSeg],
          openNodes: nextOpen,
        });
        isValid = validateGraph(candidate, mapBounds, {
          bugRailEnabled,
          boundsCheckSegIds: new Set([movedSeg.id]),
          focusSegIds: new Set([movedSeg.id]),
        });
      }

      ws.dx = dx;
      ws.dy = dy;
      ws.isValid = isValid;
      ws.candidate = isValid ? candidate : null;
      setWarpPreview({
        srcSeg: ws.srcSeg,
        newP1,
        newP2,
        curve: ws.srcSeg.curve,
        isValid,
      });
      return;
    }

    const session = drawSessionRef.current;
    if (!session || session.pointerId !== e.pointerId || session.longPressTriggered) return;

    if (!session.moved) {
      const pxDist = Math.hypot(
        e.clientX - session.startClient.x,
        e.clientY - session.startClient.y
      );
      const moveThreshold = e.pointerType === 'mouse' ? 8 : 12;
      if (pxDist > moveThreshold) {
        session.moved = true;
        clearLongPressTimer();

        // Immediate grab-and-warp when dragging a part (standalone or rail-mounted)
        if (session.grabbedPart) {
          const gp = session.grabbedPart;
          const origPos =
            gp.kind === 'standalone'
              ? { x: gp.part.pos.x, y: gp.part.pos.y }
              : getSegmentMidpoint(gp.seg);
          const origDir =
            gp.kind === 'standalone' ? gp.part.dir : getBlockDirection(gp.seg);
          const prefix =
            gp.kind === 'standalone' ? gp.part.prefix : gp.seg.block?.prefix;
          const baseGraph =
            gp.kind === 'standalone'
              ? removeStandalonePartById(session.snapshot, gp.part.id)
              : removeSegmentBlock(session.snapshot, gp.seg.id);

          drawSessionRef.current = null;
          setDrawOverlayPos(null);

          const dx = Math.round(coords.gx - session.startGrid.x);
          const dy = Math.round(coords.gy - session.startGrid.y);
          const evaluated = evaluatePartWarp(baseGraph, origPos, origDir, prefix, dx, dy);

          partWarpSessionRef.current = {
            pointerId: e.pointerId,
            origPos,
            origDir,
            prefix,
            grabGrid: session.startGrid,
            snapshot: session.snapshot,
            baseGraph,
            dx,
            dy,
            candidate: evaluated.candidate,
            isValid: evaluated.isValid,
          };
          setPartWarpPreview({
            origPos,
            previewPos: evaluated.previewPos,
            previewDir: evaluated.previewDir,
            prefix,
            isValid: evaluated.isValid,
          });
          return;
        }

        // Immediate grab-and-warp when dragging from the middle of an existing rail
        if (session.middleGrabSeg) {
          const srcSeg = session.middleGrabSeg;
          const masks = computeNodeMasks(session.snapshot.segments);
          const openSet = new Set(session.snapshot.openNodes);
          const k1 = posKey(srcSeg.p1.x, srcSeg.p1.y);
          const k2 = posKey(srcSeg.p2.x, srcSeg.p2.y);
          // Carry open-end '*' along if this endpoint belonged solely to srcSeg
          const p1SegCount = session.snapshot.segments.filter(
            (s) =>
              (s.p1.x === srcSeg.p1.x && s.p1.y === srcSeg.p1.y) ||
              (s.p2.x === srcSeg.p1.x && s.p2.y === srcSeg.p1.y)
          ).length;
          const p2SegCount = session.snapshot.segments.filter(
            (s) =>
              (s.p1.x === srcSeg.p2.x && s.p1.y === srcSeg.p2.y) ||
              (s.p2.x === srcSeg.p2.x && s.p2.y === srcSeg.p2.y)
          ).length;

          const baseGraph = removeSegmentById(session.snapshot, srcSeg.id);
          drawSessionRef.current = null;
          setDrawOverlayPos(null);

          warpSessionRef.current = {
            pointerId: e.pointerId,
            srcSeg,
            grabGrid: session.startGrid,
            snapshot: session.snapshot,
            baseGraph,
            carryP1Open: p1SegCount === 1 && !session.snapshot.branches[k1] && openSet.has(k1) && (masks.get(k1) || 0) > 0,
            carryP2Open: p2SegCount === 1 && !session.snapshot.branches[k2] && openSet.has(k2) && (masks.get(k2) || 0) > 0,
            dx: 0,
            dy: 0,
            candidate: null,
            isValid: true,
          };

          const dx = Math.round(coords.gx - session.startGrid.x);
          const dy = Math.round(coords.gy - session.startGrid.y);
          const newP1 = { x: srcSeg.p1.x + dx, y: srcSeg.p1.y + dy };
          const newP2 = { x: srcSeg.p2.x + dx, y: srcSeg.p2.y + dy };
          const movedSeg = canonicalSegment(newP1, newP2, srcSeg.curve, srcSeg.block);
          const dup = dx !== 0 || dy !== 0 ? baseGraph.segments.some((s) => s.id === movedSeg.id) : false;
          let valid = dx === 0 && dy === 0;
          if (!dup && (dx !== 0 || dy !== 0)) {
            const nextOpen = [...baseGraph.openNodes];
            if (warpSessionRef.current.carryP1Open) nextOpen.push(posKey(newP1.x, newP1.y));
            if (warpSessionRef.current.carryP2Open) nextOpen.push(posKey(newP2.x, newP2.y));
            const cand = sanitizeGraph({
              ...baseGraph,
              segments: [...baseGraph.segments, movedSeg],
              openNodes: nextOpen,
            });
            valid = validateGraph(cand, mapBounds, {
              bugRailEnabled,
              boundsCheckSegIds: new Set([movedSeg.id]),
              focusSegIds: new Set([movedSeg.id]),
            });
            warpSessionRef.current.candidate = valid ? cand : null;
          }
          warpSessionRef.current.dx = dx;
          warpSessionRef.current.dy = dy;
          warpSessionRef.current.isValid = valid;
          setWarpPreview({ srcSeg, newP1, newP2, curve: srcSeg.curve, isValid: valid });
          return;
        }
      }
    }

    if ((session.grabbedPart || session.middleGrabSeg) && !session.moved) {
      return;
    }

    let stepGuard = 0;
    let updatedGraph = false;

    while (stepGuard < 32) {
      stepGuard++;
      const dx = coords.gx - session.anchor.x;
      const dy = coords.gy - session.anchor.y;
      const dist = Math.hypot(dx, dy);
      if (dist < 1.5) break;

      session.moved = true;
      clearLongPressTimer();

      const octant = Math.round(Math.atan2(dy, dx) / (Math.PI / 4));
      const sx = Math.round(Math.cos(octant * (Math.PI / 4)));
      const sy = Math.round(Math.sin(octant * (Math.PI / 4)));
      if (sx === 0 && sy === 0) break;

      const nextPos: Vector = {
        x: session.anchor.x + 2 * sx,
        y: session.anchor.y + 2 * sy,
      };

      // 1. Dragging backward onto the previous anchor in this stroke restores prevGraph (Plan C)
      const topBack = session.backStack[session.backStack.length - 1];
      if (topBack && topBack.anchor.x === nextPos.x && topBack.anchor.y === nextPos.y) {
        session.backStack.pop();
        if (topBack.mutated) {
          session.currentGraph = cloneGraph(topBack.prevGraph);
          session.didMutate = true;
          updatedGraph = true;
        }
        session.anchor = { ...topBack.anchor };
        continue;
      }

      // 2. Rewind-erase existing rail from a degree-1 endpoint (including curved rails via diagonal drag)
      const anchorKey = posKey(session.anchor.x, session.anchor.y);
      if (!session.currentGraph.branches[anchorKey]) {
        const incident = findIncidentSegments(session.currentGraph, session.anchor);
        if (incident.length === 1) {
          const seg = incident[0];
          const otherEnd =
            seg.p1.x === session.anchor.x && seg.p1.y === session.anchor.y ? seg.p2 : seg.p1;
          if (otherEnd.x === nextPos.x && otherEnd.y === nextPos.y) {
            session.backStack.push({
              anchor: { ...session.anchor },
              prevGraph: cloneGraph(session.currentGraph),
              mutated: true,
            });
            session.currentGraph = removeSegmentById(session.currentGraph, seg.id, {
              keepBlockAsStandalone: bugRailEnabled,
            });
            session.didMutate = true;
            updatedGraph = true;
            session.anchor = nextPos;
            continue;
          }
        }
      }

      if (
        nextPos.x < mapBounds.minX ||
        nextPos.x > mapBounds.maxX ||
        nextPos.y < mapBounds.minY ||
        nextPos.y > mapBounds.maxY
      ) {
        break;
      }

      const res = tryAddSegment(session.currentGraph, session.anchor, nextPos, mapBounds, {
        bugRailEnabled,
      });
      if (res.added) {
        session.backStack.push({
          anchor: { ...session.anchor },
          prevGraph: cloneGraph(session.currentGraph),
          mutated: true,
        });
        session.currentGraph = res.next;
        session.didMutate = true;
        updatedGraph = true;
        session.anchor = nextPos;
      } else if (res.alreadyExists) {
        session.backStack.push({
          anchor: { ...session.anchor },
          prevGraph: session.currentGraph,
          mutated: false,
        });
        session.anchor = nextPos;
      } else {
        break;
      }
    }

    setDrawOverlayPos({ x: session.anchor.x, y: session.anchor.y });
    if (updatedGraph) {
      setDrawGraph(session.currentGraph);
      setCode(graphToNVS(session.currentGraph));
    }
  };

  const handlePointerEnd = (e: React.PointerEvent<HTMLCanvasElement>) => {
    pointersRef.current.delete(e.pointerId);
    if (pointersRef.current.size < 2) {
      twoFingerPanRef.current = null;
    }

    if (activePointerIdRef.current === e.pointerId) {
      activePointerIdRef.current = null;
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
      setIsDragging(false);
    }

    if (eraseSessionRef.current && eraseSessionRef.current.pointerId === e.pointerId) {
      const session = eraseSessionRef.current;
      eraseSessionRef.current = null;
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
      if (session.didErase) {
        pushUndoSnapshot(session.snapshot);
      }
      return;
    }

    if (partWarpSessionRef.current && partWarpSessionRef.current.pointerId === e.pointerId) {
      const ws = partWarpSessionRef.current;
      partWarpSessionRef.current = null;
      setPartWarpPreview(null);
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
      if (e.type === 'pointerup' && ws.isValid && ws.candidate && (ws.dx !== 0 || ws.dy !== 0)) {
        applyNewGraph(ws.candidate, ws.snapshot);
      }
      return;
    }

    if (warpSessionRef.current && warpSessionRef.current.pointerId === e.pointerId) {
      const ws = warpSessionRef.current;
      warpSessionRef.current = null;
      setWarpPreview(null);
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
      if (e.type === 'pointerup' && ws.isValid && ws.candidate && (ws.dx !== 0 || ws.dy !== 0)) {
        applyNewGraph(ws.candidate, ws.snapshot);
      }
      return;
    }

    const session = drawSessionRef.current;
    if (session && session.pointerId === e.pointerId) {
      clearLongPressTimer();
      drawSessionRef.current = null;
      setDrawOverlayPos(null);
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }

      if (e.type === 'pointerup' && !session.moved && !session.longPressTriggered) {
        if (session.grabbedPart?.kind === 'standalone') {
          const next = rotateStandalonePartDir(
            session.currentGraph,
            session.grabbedPart.part.id
          );
          applyNewGraph(next, session.snapshot);
        } else if (session.grabbedPart?.kind === 'rail-block') {
          const next = toggleSegmentBlockDir(
            session.currentGraph,
            session.grabbedPart.seg.id
          );
          applyNewGraph(next, session.snapshot);
        } else {
          const coords = clientToGrid(e.clientX, e.clientY);
          if (coords) {
            const ep = findEndpointAt(session.currentGraph, coords.gx, coords.gy, 0.6);
            if (ep) {
              const next = toggleOpenEndpoint(session.currentGraph, ep);
              applyNewGraph(next, session.snapshot);
            }
          }
        }
      } else if (session.didMutate) {
        if (graphToNVS(session.currentGraph) !== graphToNVS(session.snapshot)) {
          pushUndoSnapshot(session.snapshot);
        }
      }
    }
  };

  const handleCanvasContextMenu = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (appMode !== 'draw') return;
    e.preventDefault();
    if (drawTool !== 'draw') return;
    const coords = clientToGrid(e.clientX, e.clientY);
    if (!coords) return;
    const target = findLongPressTarget(drawGraph, coords.gx, coords.gy, mapBounds, {
      bugRailEnabled,
    });
    if (target) {
      openMenuForTarget(target, { x: coords.localX, y: coords.localY });
    }
  };

  const handleWheel = (e: React.WheelEvent) => {
    // Panning with two-finger scroll or mouse wheel
    updateClampedOffset(
      offset.x - e.deltaX,
      offset.y - e.deltaY
    );
  };

  const classicBtn =
    'px-2.5 py-1 text-xs border border-[#767676] rounded-[3px] whitespace-nowrap shrink-0 cursor-pointer transition-colors';
  const inactiveBtn = `${classicBtn} bg-[#efefef] hover:bg-[#e2e2e2] text-black`;
  const activeBtn = `${classicBtn} bg-[#d8e6f3] border-[#3b6e9c] text-black font-bold`;

  return (
    <div className="flex flex-col h-[100dvh] bg-white text-black overflow-hidden">
      {/* Cream Banner Title Header */}
      <header className="bg-[#fcf4d9] px-6 py-3 shrink-0 flex items-center justify-between gap-4">
        <div className="flex items-baseline gap-4 min-w-0 flex-wrap">
          <h1 className="text-[28px] leading-tight font-bold text-black [text-shadow:2px_2px_3px_rgba(0,0,0,0.22)] shrink-0">
            {APP_TITLE}
          </h1>
          <p className="text-xs text-[#5c5548] leading-snug">
            {APP_DESCRIPTION}
          </p>
        </div>

        <div
          className="relative shrink-0"
          onMouseEnter={() => setIsLockHovered(true)}
          onMouseLeave={() => setIsLockHovered(false)}
        >
          <button
            type="button"
            aria-label="あいことば"
            className={`p-1.5 rounded-[3px] transition-colors cursor-pointer ${
              bugRailUnlocked
                ? 'text-amber-700 hover:bg-[#f2e6c2]'
                : 'text-[#6b6456] hover:text-black hover:bg-[#f2e6c2]'
            }`}
          >
            {bugRailUnlocked ? <Unlock className="w-4 h-4" /> : <Lock className="w-4 h-4" />}
          </button>

          {showLockPopover && (
            <div className="absolute right-0 top-full pt-1.5 z-50">
              <div className="w-72 bg-white border border-[#9e9e9e] rounded-[3px] shadow-md p-3 text-xs text-black">
                <p className="text-[#333333] mb-2 leading-snug">
                  あいことばを入れるとバグレールを使えるようになります
                </p>
                <input
                  type="text"
                  value={passphrase}
                  onChange={(e) => setPassphrase(e.target.value)}
                  onFocus={() => setIsLockFocused(true)}
                  onBlur={() => setIsLockFocused(false)}
                  placeholder="あいことばを入力"
                  className="w-full px-2 py-1 text-xs border border-[#767676] rounded-[3px] bg-white text-black focus:outline-none focus:border-[#3b6e9c]"
                />
                {(isPassphraseValid || bugRailUnlocked) && (
                  <div className="mt-2 flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={handleToggleBugRail}
                      className={bugRailEnabled ? activeBtn : inactiveBtn}
                    >
                      {!bugRailUnlocked
                        ? 'バグレールを解放'
                        : bugRailEnabled
                        ? 'バグレール: ON'
                        : 'バグレール: OFF'}
                    </button>
                    {bugRailUnlocked && (
                      <span className="text-[11px] text-[#555555]">
                        {bugRailEnabled ? '有効中' : '停止中'}
                      </span>
                    )}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </header>

      {/* Simple Classic Toolbar */}
      <div className="bg-white border-b border-[#9e9e9e] px-6 py-2.5 flex flex-wrap items-center justify-between gap-4 shrink-0">
        <div className="flex flex-wrap items-center gap-4 text-xs">
          <div className="flex items-center gap-1.5">
            <button
              onClick={() => handleSwitchAppMode(appMode === 'decode' ? 'draw' : 'decode')}
              className={activeBtn}
              title="クリックして「コード→図」と「図→コード」を切り替え"
            >
              {appMode === 'decode' ? '⇄ コード→図' : '⇄ 図→コード'}
            </button>
          </div>

          {appMode === 'draw' && (
            <>
              <div className="flex items-center gap-1.5">
                <button
                  onClick={() => {
                    setDrawTool('draw');
                    setLongPressMenu(null);
                  }}
                  className={drawTool === 'draw' ? activeBtn : inactiveBtn}
                >
                  描く
                </button>
                <button
                  onClick={() => {
                    setDrawTool('move');
                    setLongPressMenu(null);
                  }}
                  className={drawTool === 'move' ? activeBtn : inactiveBtn}
                >
                  移動
                </button>
                <button
                  onClick={() => {
                    setDrawTool('erase');
                    setLongPressMenu(null);
                  }}
                  className={drawTool === 'erase' ? activeBtn : inactiveBtn}
                >
                  消しゴム
                </button>
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  onClick={handleUndo}
                  disabled={undoStack.length === 0}
                  className={
                    undoStack.length === 0
                      ? `${classicBtn} bg-[#f5f5f5] text-[#9e9e9e] border-[#cccccc] cursor-not-allowed`
                      : inactiveBtn
                  }
                  title="ひとつ前に戻す（最大20回）"
                >
                  一つ戻る ({undoStack.length}/{MAX_UNDO})
                </button>
                <button
                  onClick={handleResetDraw}
                  disabled={drawGraph.segments.length === 0 && (drawGraph.standaloneParts?.length || 0) === 0}
                  className={
                    drawGraph.segments.length === 0 && (drawGraph.standaloneParts?.length || 0) === 0
                      ? `${classicBtn} bg-[#f5f5f5] text-[#9e9e9e] border-[#cccccc] cursor-not-allowed`
                      : inactiveBtn
                  }
                  title="配置したレールをすべて消去"
                >
                  リセット
                </button>
              </div>
            </>
          )}

          <div className="flex items-center gap-1.5">
            <span className="font-bold">画面サイズ:</span>
            <button
              onClick={() => {
                if (scaleLevel === 2) applyScale(1);
                else if (scaleLevel === 1) applyScale(0.5);
              }}
              disabled={scaleLevel === 0.5}
              className={
                scaleLevel === 0.5
                  ? `${classicBtn} bg-[#f5f5f5] text-[#9e9e9e] border-[#cccccc] cursor-not-allowed`
                  : inactiveBtn
              }
            >
              縮小
            </button>
            <button
              onClick={() => {
                if (scaleLevel === 0.5) applyScale(1);
                else if (scaleLevel === 1) applyScale(2);
              }}
              disabled={scaleLevel === 2}
              className={
                scaleLevel === 2
                  ? `${classicBtn} bg-[#f5f5f5] text-[#9e9e9e] border-[#cccccc] cursor-not-allowed`
                  : inactiveBtn
              }
            >
              拡大
            </button>
            <span className="text-xs text-[#333333] font-bold">
              {scaleLevel === 1 ? '通常' : scaleLevel === 2 ? '2倍' : '半分'}
            </span>
          </div>

          <div className="flex items-center gap-1.5">
            <span className="font-bold">向き:</span>
            <button
              onClick={() => setMapMode('horizontal')}
              className={mapMode === 'horizontal' ? activeBtn : inactiveBtn}
            >
              →横
            </button>
            <button
              onClick={() => setMapMode('vertical')}
              className={mapMode === 'vertical' ? activeBtn : inactiveBtn}
            >
              ↑縦
            </button>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              onClick={() => resetView(1)}
              className={inactiveBtn}
              title="表示位置を(1,1)・通常サイズにリセット"
            >
              表示リセット
            </button>
          </div>

          {bugRailUnlocked && (
            <div className="flex items-center gap-1.5">
              <button
                onClick={handleToggleBugRail}
                className={bugRailEnabled ? activeBtn : inactiveBtn}
              >
                バグレール: {bugRailEnabled ? 'ON' : 'OFF'}
              </button>
            </div>
          )}
        </div>

        {(warning || failedTiles.length > 0) && (
          <div className="text-xs font-bold text-red-700 bg-red-50 border border-red-400 px-3 py-1 rounded-[3px] max-w-full break-all">
            {warning}
            {warning && failedTiles.length > 0 ? ' / ' : ''}
            {failedTiles.length > 0 &&
              `画像の読み込みに失敗 (${failedTiles.length}件): ${failedTiles.slice(0, 5).join(', ')}${failedTiles.length > 5 ? ' ...' : ''}`}
          </div>
        )}
      </div>

      {/* Main Content */}
      <main className="flex-1 flex flex-col overflow-hidden bg-white">
        {/* Canvas Panel (Grid kept unchanged) */}
        <div
          ref={containerRef}
          className="bg-white relative overflow-hidden flex-1 touch-none select-none"
          onWheel={handleWheel}
        >
          <canvas
            ref={canvasRef}
            width={canvasSize.width}
            height={canvasSize.height}
            className={`block touch-none ${
              appMode === 'decode' || drawTool === 'move'
                ? 'cursor-grab active:cursor-grabbing'
                : 'cursor-crosshair'
            }`}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerEnd}
            onPointerCancel={handlePointerEnd}
            onContextMenu={handleCanvasContextMenu}
          />

          {/* Black-background Long-Press Menu for Curve / Branch / Parts */}
          {appMode === 'draw' && longPressMenu && (() => {
            const placeAbove = longPressMenu.fingerY >= Math.min(175, canvasSize.height * 0.5);
            const left = Math.max(
              12,
              Math.min(Math.max(12, canvasSize.width - 300), longPressMenu.fingerX - 70)
            );
            const menuPosStyle: React.CSSProperties = placeAbove
              ? {
                  left: `${left}px`,
                  bottom: `${Math.max(12, canvasSize.height - Math.max(12, longPressMenu.fingerY - 56))}px`,
                }
              : {
                  left: `${left}px`,
                  top: `${Math.min(Math.max(12, canvasSize.height - 72), longPressMenu.fingerY + 56)}px`,
                };
            return (
            <div
              onPointerDown={(e) => e.stopPropagation()}
              onPointerUp={(e) => e.stopPropagation()}
              style={menuPosStyle}
              className="absolute z-50 bg-black border border-[#555555] rounded-[4px] shadow-xl p-1.5 flex flex-col gap-1.5 max-w-[290px]"
            >
              {longPressMenu.target.type === 'branch' && (
                <div className="flex items-center gap-1.5">
                  {longPressMenu.target.options.map((opt) => {
                    const isActive =
                      longPressMenu.target.type === 'branch' &&
                      opt.onDir === longPressMenu.target.currentOnDir;
                    return (
                      <button
                        key={opt.iconKey}
                        type="button"
                        onClick={() => handleSelectMenuBranch(opt.onDir)}
                        className={`p-1 bg-black rounded-[3px] cursor-pointer transition-colors border ${
                          isActive ? 'border-[#facc15]' : 'border-[#444444] hover:border-white'
                        }`}
                      >
                        <img
                          src={BRANCH_MENU_ICONS[opt.iconKey]}
                          alt={opt.iconKey}
                          className="w-12 h-12 block [image-rendering:pixelated]"
                          draggable={false}
                        />
                      </button>
                    );
                  })}
                </div>
              )}

              {longPressMenu.target.type === 'corner-curve' && (
                <div className="flex items-center gap-1.5">
                  {longPressMenu.target.options.map((opt) => (
                    <button
                      key={opt.kind}
                      type="button"
                      onClick={() => handleSelectMenuCurve(opt.curve)}
                      className="p-1 bg-black rounded-[3px] cursor-pointer transition-colors border border-[#444444] hover:border-white"
                    >
                      <img
                        src={CURVE_MENU_ICONS[opt.kind]}
                        alt={opt.kind}
                        className="w-12 h-12 block [image-rendering:pixelated]"
                        draggable={false}
                      />
                    </button>
                  ))}
                </div>
              )}

              {longPressMenu.target.type === 'segment-menu' && (
                <>
                  {(longPressMenu.target.curveOptions.length > 0 ||
                    longPressMenu.target.canMakeStraight) && (
                    <div className="flex items-center gap-1.5">
                      {longPressMenu.target.curveOptions.map((opt) => {
                        const isActive =
                          longPressMenu.target.type === 'segment-menu' &&
                          longPressMenu.target.currentKind === opt.kind;
                        return (
                          <button
                            key={opt.kind}
                            type="button"
                            onClick={() => handleSelectMenuCurve(opt.curve)}
                            className={`p-1 bg-black rounded-[3px] cursor-pointer transition-colors border ${
                              isActive
                                ? 'border-[#facc15]'
                                : 'border-[#444444] hover:border-white'
                            }`}
                          >
                            <img
                              src={CURVE_MENU_ICONS[opt.kind]}
                              alt={opt.kind}
                              className="w-12 h-12 block [image-rendering:pixelated]"
                              draggable={false}
                            />
                          </button>
                        );
                      })}
                      {longPressMenu.target.canMakeStraight && (
                        <button
                          type="button"
                          onClick={() => handleSelectMenuCurve('straight')}
                          title="直線レールに戻す"
                          className="p-1 bg-black rounded-[3px] cursor-pointer transition-colors border border-[#444444] hover:border-white"
                        >
                          <img
                            src={STRAIGHT_MENU_ICONS[longPressMenu.target.straightMask || 34]}
                            alt="直線"
                            className="w-12 h-12 block [image-rendering:pixelated]"
                            draggable={false}
                          />
                        </button>
                      )}
                    </div>
                  )}

                  {/* Parts A-Z Color Swatches + Unlock '+' */}
                  <div className="flex flex-wrap items-center gap-1">
                    {Array.from({ length: unlockedPartCount }, (_, idx) => {
                      const letter = String.fromCharCode(65 + idx);
                      const previewPrefixes = Array.from(new Set([...usedPrefixes, letter]))
                        .filter((p) => p !== 'N')
                        .sort();
                      const swatchColor = getBlockColor(letter, previewPrefixes);
                      const isActive =
                        longPressMenu.target.type === 'segment-menu' &&
                        longPressMenu.target.currentBlock?.prefix === letter;
                      return (
                        <button
                          key={letter}
                          type="button"
                          onClick={() => handleSelectMenuPart(letter)}
                          style={{ backgroundColor: swatchColor }}
                          title={`パーツ ${letter} を配置`}
                          className={`w-8 h-8 rounded-[3px] flex items-center justify-center text-xs font-bold text-white [text-shadow:0_1px_2px_rgba(0,0,0,0.9)] cursor-pointer border-2 transition-transform ${
                            isActive
                              ? 'border-[#facc15] scale-105'
                              : 'border-black/40 hover:border-white'
                          }`}
                        >
                          {letter}
                        </button>
                      );
                    })}
                    <button
                      type="button"
                      disabled={unlockedPartCount >= 26}
                      onClick={() => {
                        if (performance.now() - longPressMenu.openedAt < 240) return;
                        setUnlockedPartCount((prev) => Math.min(26, prev + 1));
                      }}
                      title={
                        unlockedPartCount >= 26
                          ? 'Zまで解放済みです'
                          : `${String.fromCharCode(65 + unlockedPartCount)}を追加`
                      }
                      className={`w-8 h-8 rounded-[3px] flex items-center justify-center text-sm font-bold border ${
                        unlockedPartCount >= 26
                          ? 'bg-[#1a1a1a] text-[#555555] border-[#333333] cursor-not-allowed'
                          : 'bg-black text-white border-[#666666] hover:border-white cursor-pointer'
                      }`}
                    >
                      ＋
                    </button>
                  </div>
                </>
              )}

              {longPressMenu.target.type === 'standalone-part-menu' && (
                <div className="flex flex-wrap items-center gap-1">
                  {Array.from({ length: unlockedPartCount }, (_, idx) => {
                    const letter = String.fromCharCode(65 + idx);
                    const previewPrefixes = Array.from(new Set([...usedPrefixes, letter]))
                      .filter((p) => p !== 'N')
                      .sort();
                    const swatchColor = getBlockColor(letter, previewPrefixes);
                    const isActive =
                      longPressMenu.target.type === 'standalone-part-menu' &&
                      longPressMenu.target.currentPrefix === letter;
                    return (
                      <button
                        key={letter}
                        type="button"
                        onClick={() => handleSelectMenuStandalonePartPrefix(letter)}
                        style={{ backgroundColor: swatchColor }}
                        title={`パーツ ${letter} に変更`}
                        className={`w-8 h-8 rounded-[3px] flex items-center justify-center text-xs font-bold text-white [text-shadow:0_1px_2px_rgba(0,0,0,0.9)] cursor-pointer border-2 transition-transform ${
                          isActive
                            ? 'border-[#facc15] scale-105'
                            : 'border-black/40 hover:border-white'
                        }`}
                      >
                        {letter}
                      </button>
                    );
                  })}
                  <button
                    type="button"
                    disabled={unlockedPartCount >= 26}
                    onClick={() => {
                      if (performance.now() - longPressMenu.openedAt < 240) return;
                      setUnlockedPartCount((prev) => Math.min(26, prev + 1));
                    }}
                    title={
                      unlockedPartCount >= 26
                        ? 'Zまで解放済みです'
                        : `${String.fromCharCode(65 + unlockedPartCount)}を追加`
                    }
                    className={`w-8 h-8 rounded-[3px] flex items-center justify-center text-sm font-bold border ${
                      unlockedPartCount >= 26
                        ? 'bg-[#1a1a1a] text-[#555555] border-[#333333] cursor-not-allowed'
                        : 'bg-black text-white border-[#666666] hover:border-white cursor-pointer'
                    }`}
                  >
                    ＋
                  </button>
                </div>
              )}
            </div>
            );
          })()}
        </div>

        {/* Code Editor Panel (compact ~1.5 lines) */}
        <div className="shrink-0 bg-white border-t border-[#9e9e9e] flex flex-col">
            <div className="px-6 py-1.5 border-b border-[#d4d4d4] flex flex-wrap items-center justify-between gap-2 bg-white">
              <div className="flex flex-wrap items-baseline gap-3">
                <h2 className="text-sm font-bold text-black">NVSコード</h2>
                <span className="text-xs text-[#333333]">
                  {appMode === 'draw'
                    ? 'パーツ配置はレール長押しから、分岐レールはレールをY字に配置、長押しで切り替え'
                    : bugRailEnabled
                    ? '* 開放端 / ^ _ 曲線 / b[...] 分岐 / []^n 反復 / e,w,s,n,ne,nw,se,sw 半マス線・消去'
                    : '* 開放端 / ^ _ 曲線 / b[...] 分岐 / []^n 反復'}
                </span>
              </div>
              {appMode === 'draw' ? (
                <button
                  onClick={handleCopyCode}
                  disabled={!code}
                  className={
                    !code
                      ? `${classicBtn} bg-[#f5f5f5] text-[#9e9e9e] border-[#cccccc] cursor-not-allowed`
                      : inactiveBtn
                  }
                >
                  {copiedCode ? 'コピー済み' : 'コピー'}
                </button>
              ) : (
                <button
                  onClick={() => setCode('')}
                  className={inactiveBtn}
                >
                  クリア
                </button>
              )}
            </div>
            <textarea
              value={code}
              onChange={(e) => {
                if (appMode === 'decode') setCode(e.target.value);
              }}
              readOnly={appMode === 'draw'}
              spellCheck={false}
              className={`h-[46px] px-6 py-2 font-mono text-sm resize-none focus:outline-none leading-snug overflow-y-auto ${
                appMode === 'draw' ? 'bg-[#fafafa] text-black' : 'bg-white text-black'
              }`}
              placeholder={
                appMode === 'draw'
                  ? '方眼をなぞるとNVSコードが自動生成されます'
                  : 'NVSコードを入力してください... (例: /(0,0)(2,0)(2,2)*)'
              }
            />
          </div>
      </main>

      {showDisableBugRailConfirm && (
        <div
          className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4"
          onClick={() => setShowDisableBugRailConfirm(false)}
        >
          <div
            className="bg-white border border-[#767676] rounded-[3px] shadow-lg max-w-sm w-full p-4 text-xs text-black"
            onClick={(e) => e.stopPropagation()}
          >
            <p className="leading-relaxed mb-4">
              バグレールをOFFにするとバグを利用して配置したパーツが消えます。本当にOFFにしますか？
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowDisableBugRailConfirm(false)}
                className={inactiveBtn}
              >
                キャンセル
              </button>
              <button
                type="button"
                onClick={confirmDisableBugRail}
                className="px-2.5 py-1 text-xs border border-red-700 bg-red-600 hover:bg-red-700 text-white font-bold rounded-[3px] whitespace-nowrap shrink-0 cursor-pointer transition-colors"
              >
                OFFにする
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
