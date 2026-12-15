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

// --- Passphrase Verification (SHA-256) ---

const BUG_RAIL_PASSPHRASE_SHA256 =
  '2d2bbff77df32cdced1f9bca333e596117c0139a284b5246f6f159f852be5793';

const SHA256_K = [
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
];

function sha256Hex(input: string): string {
  const bytes = new TextEncoder().encode(input);
  const H = [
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
  const rotr = (x: number, n: number) => (x >>> n) | (x << (32 - n));

  for (let offset = 0; offset < paddedLen; offset += 64) {
    for (let i = 0; i < 16; i++) {
      w[i] = view.getUint32(offset + i * 4, false);
    }
    for (let i = 16; i < 64; i++) {
      const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }

    let [a, b, c, d, e, f, g, h] = H;
    for (let i = 0; i < 64; i++) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + SHA256_K[i] + w[i]) >>> 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;

      h = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }

    H[0] = (H[0] + a) >>> 0;
    H[1] = (H[1] + b) >>> 0;
    H[2] = (H[2] + c) >>> 0;
    H[3] = (H[3] + d) >>> 0;
    H[4] = (H[4] + e) >>> 0;
    H[5] = (H[5] + f) >>> 0;
    H[6] = (H[6] + g) >>> 0;
    H[7] = (H[7] + h) >>> 0;
  }

  return H.map((v) => v.toString(16).padStart(8, '0')).join('');
}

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

  return { origin, paths, requestedOrigin };
};

const parseVector = (s: string): Vector => {
  const m = s.match(/\((-?\d+),(-?\d+)\)/);
  return m ? { x: parseInt(m[1]), y: parseInt(m[2]) } : { x: 0, y: 0 };
};

// --- Main Component ---

export default function App() {
  const [code, setCode] = useState<string>('7/(0,0)*W→(-2,0)W←_(2,-2)(2,2)*;(1,0)*(0,2)^(-2,2)*;(-1,1)*(0,-4)*');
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
  const [isLockHovered, setIsLockHovered] = useState(false);
  const [isLockFocused, setIsLockFocused] = useState(false);

  const isPassphraseValid = useMemo(() => {
    const trimmed = passphrase.trim();
    if (!trimmed) return false;
    return sha256Hex(trimmed) === BUG_RAIL_PASSPHRASE_SHA256;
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

  const { origin, paths, warning, usedPrefixes } = useMemo(() => {
    try {
      const raw = parseNVS(code);
      if (raw.paths.length === 0) return { ...raw, warning: "", usedPrefixes: [] };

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

      // 2. Find global bounds of absolute coordinates
      let minX = Infinity, maxX = -Infinity;
      let minY = Infinity, maxY = -Infinity;
      absolutePaths.forEach(path => {
        path.forEach(node => {
          if (node.pos.x < minX) minX = node.pos.x;
          if (node.pos.x > maxX) maxX = node.pos.x;
          if (node.pos.y < minY) minY = node.pos.y;
          if (node.pos.y > maxY) maxY = node.pos.y;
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
      const usedPrefixes = Array.from(usedPrefixesSet).sort();

      return { origin: raw.origin, paths: normalizedPaths, warning, usedPrefixes };
    } catch (e) {
      console.error("Parse error", e);
      return { origin: { x: 0, y: 0 }, paths: [], warning: "", usedPrefixes: [] };
    }
  }, [code, mapMode]);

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

    // Remove erased direction bits from edgeMask, and fold edgeMask into solidMask when sharing a cell with a node or erased stub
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

        let blockColor = '#FFCCAA';
        if (n1.attr.blockPrefix === 'N') {
          blockColor = '#4ade80';
        } else if (n1.attr.blockPrefix) {
          const prefixIndex = usedPrefixes.indexOf(n1.attr.blockPrefix);
          const totalUsed = usedPrefixes.length;

          if (prefixIndex !== -1) {
            const shuffledIndex = (prefixIndex * 7) % totalUsed;
            const hue = 40 + (shuffledIndex * (280 / Math.max(1, totalUsed - 1)));
            const saturation = 70 + (prefixIndex % 3) * 10;
            const lightness = 45 + (prefixIndex % 2) * 10;
            blockColor = `hsl(${hue}, ${saturation}%, ${lightness}%)`;
          }
        }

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

  }, [paths, origin, zoom, offset, usedPrefixes, mapMode, canvasSize, tilesReady, scaleLevel, bugRailEnabled]);

  // --- Interaction ---

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if (activePointerIdRef.current !== null) return;
    activePointerIdRef.current = e.pointerId;
    e.currentTarget.setPointerCapture(e.pointerId);
    setIsDragging(true);
    dragStart.current = { x: e.clientX - offset.x, y: e.clientY - offset.y };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!isDragging || activePointerIdRef.current !== e.pointerId) return;
    updateClampedOffset(
      e.clientX - dragStart.current.x,
      e.clientY - dragStart.current.y
    );
  };

  const handlePointerEnd = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (activePointerIdRef.current !== e.pointerId) return;
    activePointerIdRef.current = null;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    setIsDragging(false);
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
            NVS翻訳ツール
          </h1>
          <p className="text-xs text-[#5c5548] leading-snug">
            NVSコード→配線図の翻訳ツール。逆翻訳モードも実装予定。/v1.0.0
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
                      onClick={() => {
                        if (!bugRailUnlocked) {
                          setBugRailUnlocked(true);
                          setBugRailEnabled(true);
                        } else {
                          setBugRailEnabled((prev) => !prev);
                        }
                      }}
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
                onClick={() => setBugRailEnabled((prev) => !prev)}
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
          className="bg-white relative overflow-hidden flex-1 touch-none"
          onWheel={handleWheel}
        >
          <canvas
            ref={canvasRef}
            width={canvasSize.width}
            height={canvasSize.height}
            className="block touch-none cursor-grab active:cursor-grabbing"
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerEnd}
            onPointerCancel={handlePointerEnd}
          />
        </div>

        {/* Code Editor Panel (compact ~1.5 lines) */}
        <div className="shrink-0 bg-white border-t border-[#9e9e9e] flex flex-col">
            <div className="px-6 py-1.5 border-b border-[#d4d4d4] flex flex-wrap items-center justify-between gap-2 bg-white">
              <div className="flex flex-wrap items-baseline gap-3">
                <h2 className="text-sm font-bold text-black">NVSコード</h2>
                <span className="text-xs text-[#333333]">
                  {bugRailEnabled
                    ? '* 開放端 / ^ _ 曲線 / b[...] 分岐 / []^n 反復 / e,w,s,n,ne,nw,se,sw 半マス線・消去'
                    : '* 開放端 / ^ _ 曲線 / b[...] 分岐 / []^n 反復'}
                </span>
              </div>
              <button
                onClick={() => setCode('')}
                className={inactiveBtn}
              >
                クリア
              </button>
            </div>
            <textarea
              value={code}
              onChange={(e) => setCode(e.target.value)}
              spellCheck={false}
              className="h-[46px] px-6 py-2 bg-white text-black font-mono text-sm resize-none focus:outline-none leading-snug overflow-y-auto"
              placeholder="NVSコードを入力してください... (例: /(0,0)(2,0)(2,2)*)"
            />
          </div>
      </main>
    </div>
  );
}
