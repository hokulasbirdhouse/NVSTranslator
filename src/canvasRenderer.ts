import {
  BRANCH_MASKS,
  EDGE_TILES,
  NORMAL_NODE_TILES,
  OFF_EDGE_TILES,
  OFF_NODE_TILES,
  OPEN_END_TILES,
  getRailSprite,
} from './railTiles';
import {
  BIT_ORDER,
  CellState,
  DIR_VECTORS,
  Direction,
  DrawGraph,
  DrawSegment,
  GRID_SIZE,
  MapBounds,
  MapMode,
  RailPath,
  ScaleLevel,
  StandalonePart,
  Vector,
  getBlockColor,
  getCurveGeometry,
  getSegmentMidpoint,
} from './types';
import { getBlockDirection } from './graphEdit';

// --- Public Render Types ---

export interface MultiWarpPreviewState {
  mode: 'move' | 'copy';
  srcSegs: DrawSegment[];
  srcParts: StandalonePart[];
  previewSegs: DrawSegment[];
  previewParts: StandalonePart[];
  isValid: boolean;
}

export interface WarpPreviewState {
  srcSeg: DrawSegment;
  newP1: Vector;
  newP2: Vector;
  curve?: 'up' | 'down';
  isValid: boolean;
}

export interface PartWarpPreviewState {
  origPos: Vector;
  previewPos: Vector;
  previewDir: Direction;
  prefix?: string;
  isValid: boolean;
}

export interface BaseRenderParams {
  cellMap: Map<string, CellState>;
  paths: RailPath[];
  standaloneParts: StandalonePart[];
  zoom: number;
  offset: Vector;
  usedPrefixes: string[];
  mapMode: MapMode;
  mapBounds: MapBounds;
  scaleLevel: ScaleLevel;
  bugRailEnabled: boolean;
  drawGraph: DrawGraph;
  selection: { segIds: string[]; partIds: string[] };
  isMovingSelection: boolean;
}

export interface OverlayRenderParams {
  zoom: number;
  offset: Vector;
  usedPrefixes: string[];
  rectSelectPreview: { start: Vector; current: Vector } | null;
  multiWarpPreview: MultiWarpPreviewState | null;
  warpPreview: WarpPreviewState | null;
  partWarpPreview: PartWarpPreviewState | null;
  drawOverlayPos: Vector | null;
}

// --- Public Render Entry Points ---

export function renderBaseDiagramCanvas(
  canvas: HTMLCanvasElement,
  params: BaseRenderParams
) {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  ctx.clearRect(0, 0, canvas.width, canvas.height);

  const {
    cellMap,
    paths,
    standaloneParts,
    zoom,
    offset,
    usedPrefixes,
    mapMode,
    mapBounds,
    scaleLevel,
    bugRailEnabled,
    drawGraph,
    selection,
    isMovingSelection,
  } = params;

  const size = GRID_SIZE * zoom;

  // 1. Background & Grid (visible area only, batched strokes)
  drawGridBackground(ctx, canvas.width, canvas.height, offset, size, mapBounds, mapMode, scaleLevel);

  // 2. Yellow Selection Halo behind selected rail tiles
  const showActiveSelection =
    (selection.segIds.length > 0 || selection.partIds.length > 0) && !isMovingSelection;

  if (showActiveSelection && selection.segIds.length > 0) {
    const selSegSet = new Set(selection.segIds);
    ctx.save();
    ctx.strokeStyle = '#facc15';
    ctx.lineWidth = Math.max(10, 14 * zoom);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (const seg of drawGraph.segments) {
      if (!selSegSet.has(seg.id)) continue;
      traceSegmentPath(ctx, seg.p1, seg.p2, seg.curve, offset, size);
      ctx.stroke();
    }
    ctx.restore();
  }

  // 3. Rail Tiles
  drawRailTiles(ctx, canvas.width, canvas.height, cellMap, offset, size, bugRailEnabled);

  // 4. Rail-mounted & Standalone Part Arrow Blocks (with offscreen culling)
  const blockSize = ((GRID_SIZE * 11) / 12) * zoom;
  const halfBlockPad = blockSize * 0.75;
  const radius = 4 * zoom;

  paths.forEach((path) => {
    for (let i = 0; i < path.length - 1; i++) {
      const n1 = path[i];
      const n2 = path[i + 1];
      if (!n1.attr.hasBlock) continue;

      const p1 = { x: offset.x + n1.pos.x * size, y: offset.y - n1.pos.y * size };
      const p2 = { x: offset.x + n2.pos.x * size, y: offset.y - n2.pos.y * size };

      let arrowX: number;
      let arrowY: number;
      let angle = Math.atan2(p2.y - p1.y, p2.x - p1.x);
      if (n1.attr.hasBlock === 'left') angle += Math.PI;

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

      if (
        arrowX + halfBlockPad < 0 ||
        arrowX - halfBlockPad > canvas.width ||
        arrowY + halfBlockPad < 0 ||
        arrowY - halfBlockPad > canvas.height
      ) {
        continue;
      }

      drawPartArrowBox(
        ctx,
        arrowX,
        arrowY,
        angle,
        blockSize,
        radius,
        zoom,
        getBlockColor(n1.attr.blockPrefix, usedPrefixes),
        { strokeBorder: true }
      );
    }
  });

  if (bugRailEnabled && standaloneParts.length > 0) {
    standaloneParts.forEach((part) => {
      const px = offset.x + part.pos.x * size;
      const py = offset.y - part.pos.y * size;
      if (
        px + halfBlockPad < 0 ||
        px - halfBlockPad > canvas.width ||
        py + halfBlockPad < 0 ||
        py - halfBlockPad > canvas.height
      ) {
        return;
      }
      const dv = DIR_VECTORS[part.dir] || { x: 0.5, y: 0 };
      const angle = Math.atan2(-dv.y, dv.x);
      drawPartArrowBox(
        ctx,
        px,
        py,
        angle,
        blockSize,
        radius,
        zoom,
        getBlockColor(part.prefix, usedPrefixes),
        { strokeBorder: true }
      );
    });
  }

  // 5. Yellow border around selected blocks & standalone parts
  if (showActiveSelection) {
    const selSegSet = new Set(selection.segIds);
    const selPartSet = new Set(selection.partIds);
    ctx.save();
    ctx.strokeStyle = '#facc15';
    ctx.lineWidth = Math.max(2.5, 3 * zoom);

    for (const seg of drawGraph.segments) {
      if (!selSegSet.has(seg.id) || !seg.block) continue;
      const mid = getSegmentMidpoint(seg);
      const mx = offset.x + mid.x * size;
      const my = offset.y - mid.y * size;
      if (
        mx + halfBlockPad < 0 ||
        mx - halfBlockPad > canvas.width ||
        my + halfBlockPad < 0 ||
        my - halfBlockPad > canvas.height
      ) {
        continue;
      }
      ctx.beginPath();
      ctx.roundRect(
        mx - blockSize / 2 - 2,
        my - blockSize / 2 - 2,
        blockSize + 4,
        blockSize + 4,
        radius + 1
      );
      ctx.stroke();
    }

    if (bugRailEnabled) {
      for (const part of drawGraph.standaloneParts || []) {
        if (!selPartSet.has(part.id)) continue;
        const px = offset.x + part.pos.x * size;
        const py = offset.y - part.pos.y * size;
        if (
          px + halfBlockPad < 0 ||
          px - halfBlockPad > canvas.width ||
          py + halfBlockPad < 0 ||
          py - halfBlockPad > canvas.height
        ) {
          continue;
        }
        ctx.beginPath();
        ctx.roundRect(
          px - blockSize / 2 - 2,
          py - blockSize / 2 - 2,
          blockSize + 4,
          blockSize + 4,
          radius + 1
        );
        ctx.stroke();
      }
    }
    ctx.restore();
  }
}

export function renderOverlayDiagramCanvas(
  canvas: HTMLCanvasElement,
  params: OverlayRenderParams
) {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  ctx.clearRect(0, 0, canvas.width, canvas.height);

  if (
    !params.rectSelectPreview &&
    !params.multiWarpPreview &&
    !params.warpPreview &&
    !params.partWarpPreview &&
    !params.drawOverlayPos
  ) {
    return;
  }

  const size = GRID_SIZE * params.zoom;
  drawActiveOverlays(ctx, params, size);
}

// --- Base Layer Helpers ---

function drawGridBackground(
  ctx: CanvasRenderingContext2D,
  canvasWidth: number,
  canvasHeight: number,
  offset: Vector,
  size: number,
  mapBounds: MapBounds,
  mapMode: MapMode,
  scaleLevel: ScaleLevel
) {
  const gridAreaX = offset.x + (mapBounds.minX - 0.5) * size;
  const gridAreaY = offset.y - (mapBounds.maxY + 0.5) * size;
  const gridAreaW = (mapBounds.maxX - mapBounds.minX + 1) * size;
  const gridAreaH = (mapBounds.maxY - mapBounds.minY + 1) * size;

  const visLeft = Math.max(0, gridAreaX);
  const visRight = Math.min(canvasWidth, gridAreaX + gridAreaW);
  const visTop = Math.max(0, gridAreaY);
  const visBottom = Math.min(canvasHeight, gridAreaY + gridAreaH);

  if (visRight <= visLeft || visBottom <= visTop) return;

  ctx.fillStyle = '#93BBEC';
  ctx.fillRect(visLeft, visTop, visRight - visLeft, visBottom - visTop);

  ctx.save();
  ctx.beginPath();
  ctx.rect(visLeft, visTop, visRight - visLeft, visBottom - visTop);
  ctx.clip();

  const thickWidth = (size / 10) * 0.75;
  const hideThinGrid = scaleLevel === 0.5;

  const minVisX = Math.max(
    mapBounds.minX,
    Math.floor((visLeft - 1 - offset.x) / size + 0.5)
  );
  const maxVisX = Math.min(
    mapBounds.maxX + 1,
    Math.ceil((visRight + 1 - offset.x) / size + 0.5)
  );
  const minVisY = Math.max(
    mapBounds.minY,
    Math.floor((offset.y - (visBottom + 1)) / size + 0.5)
  );
  const maxVisY = Math.min(
    mapBounds.maxY + 1,
    Math.ceil((offset.y - (visTop - 1)) / size + 0.5)
  );

  // Batch thin grid lines into a single path + stroke
  if (!hideThinGrid) {
    ctx.strokeStyle = '#475569';
    ctx.lineWidth = 1.125;
    ctx.beginPath();
    for (let x = minVisX; x <= maxVisX; x++) {
      const isThick =
        (mapMode === 'horizontal' && (x - 1) % 24 === 0) ||
        (mapMode === 'vertical' && x === 25);
      if (isThick) continue;
      const canvasX = offset.x + (x - 0.5) * size;
      ctx.moveTo(canvasX, visTop);
      ctx.lineTo(canvasX, visBottom);
    }
    for (let y = minVisY; y <= maxVisY; y++) {
      const isThick =
        (mapMode === 'vertical' && (y - 1) % 14 === 0) ||
        (mapMode === 'horizontal' && y === 15);
      if (isThick) continue;
      const canvasY = offset.y - (y - 0.5) * size;
      ctx.moveTo(visLeft, canvasY);
      ctx.lineTo(visRight, canvasY);
    }
    ctx.stroke();
  }

  // Batch thick boundary lines into a single path + stroke
  ctx.strokeStyle = '#94a3b8';
  ctx.lineWidth = thickWidth;
  ctx.beginPath();
  for (let x = minVisX; x <= maxVisX; x++) {
    const isThick =
      (mapMode === 'horizontal' && (x - 1) % 24 === 0) ||
      (mapMode === 'vertical' && x === 25);
    if (!isThick) continue;
    const canvasX = offset.x + (x - 0.5) * size;
    ctx.moveTo(canvasX, visTop);
    ctx.lineTo(canvasX, visBottom);
  }
  for (let y = minVisY; y <= maxVisY; y++) {
    const isThick =
      (mapMode === 'vertical' && (y - 1) % 14 === 0) ||
      (mapMode === 'horizontal' && y === 15);
    if (!isThick) continue;
    const canvasY = offset.y - (y - 0.5) * size;
    ctx.moveTo(visLeft, canvasY);
    ctx.lineTo(visRight, canvasY);
  }
  ctx.stroke();
  ctx.restore();

  ctx.strokeStyle = '#475569';
  ctx.lineWidth = scaleLevel === 0.5 ? 0.75 : 1.5;
  ctx.strokeRect(gridAreaX, gridAreaY, gridAreaW, gridAreaH);
}

function drawRailTiles(
  ctx: CanvasRenderingContext2D,
  canvasWidth: number,
  canvasHeight: number,
  cellMap: Map<string, CellState>,
  offset: Vector,
  size: number,
  bugRailEnabled: boolean
) {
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

  cellMap.forEach((cell) => {
    const cellLeft = offset.x + (cell.x - 0.5) * size;
    const cellTop = offset.y - (cell.y + 0.5) * size;

    if (
      cellLeft + size < 0 ||
      cellLeft > canvasWidth ||
      cellTop + size < 0 ||
      cellTop > canvasHeight
    ) {
      return;
    }

    if (cell.isError) {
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

    // Layer 3: Straight Edge tiles
    if (cell.edgeMask !== 0) {
      if (EDGE_TILES[cell.edgeMask]) {
        drawTileUrl(EDGE_TILES[cell.edgeMask], cellLeft, cellTop);
      } else if (bugRailEnabled) {
        drawEdgeLayered(cell.edgeMask, cellLeft, cellTop);
      }
    }

    // Layer 4: Node / OffNode / OpenEnd tiles (or transparent layered decomposition in Bug Rail mode)
    if (cell.nodeTileUrl) {
      drawTileUrl(cell.nodeTileUrl, cellLeft, cellTop);
    } else if (cell.solidMask !== 0 && bugRailEnabled) {
      drawNodeLayered(cell, cellLeft, cellTop);
    }
  });

  ctx.imageSmoothingEnabled = prevSmoothing;
}

function drawPartArrowBox(
  ctx: CanvasRenderingContext2D,
  centerX: number,
  centerY: number,
  angle: number,
  blockSize: number,
  radius: number,
  zoom: number,
  fillColor: string,
  options: { strokeBorder?: boolean; alpha?: number } = {}
) {
  ctx.save();
  if (options.alpha !== undefined) ctx.globalAlpha = options.alpha;
  ctx.translate(centerX, centerY);

  ctx.fillStyle = fillColor;
  ctx.beginPath();
  ctx.roundRect(-blockSize / 2, -blockSize / 2, blockSize, blockSize, radius);
  ctx.fill();
  if (options.strokeBorder) {
    ctx.strokeStyle = 'rgba(0,0,0,0.2)';
    ctx.lineWidth = 1 * zoom;
    ctx.stroke();
  }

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
}

// --- Overlay Layer Helpers ---

function traceSegmentPath(
  ctx: CanvasRenderingContext2D,
  p1: Vector,
  p2: Vector,
  curve: 'up' | 'down' | undefined,
  offset: Vector,
  size: number
) {
  const p1x = offset.x + p1.x * size;
  const p1y = offset.y - p1.y * size;
  const p2x = offset.x + p2.x * size;
  const p2y = offset.y - p2.y * size;
  ctx.beginPath();
  ctx.moveTo(p1x, p1y);
  if (curve) {
    const cg = getCurveGeometry(p1, p2, curve);
    if (cg) {
      ctx.quadraticCurveTo(offset.x + cg.ctrlX * size, offset.y - cg.ctrlY * size, p2x, p2y);
      return;
    }
  }
  ctx.lineTo(p2x, p2y);
}

function drawActiveOverlays(
  ctx: CanvasRenderingContext2D,
  params: OverlayRenderParams,
  size: number
) {
  const {
    offset,
    zoom,
    usedPrefixes,
    rectSelectPreview,
    multiWarpPreview,
    warpPreview,
    partWarpPreview,
    drawOverlayPos,
  } = params;
  const blockSize = ((GRID_SIZE * 11) / 12) * zoom;
  const radius = 4 * zoom;

  if (rectSelectPreview) {
    const minX = Math.min(rectSelectPreview.start.x, rectSelectPreview.current.x);
    const maxX = Math.max(rectSelectPreview.start.x, rectSelectPreview.current.x);
    const minY = Math.min(rectSelectPreview.start.y, rectSelectPreview.current.y);
    const maxY = Math.max(rectSelectPreview.start.y, rectSelectPreview.current.y);
    const left = offset.x + (minX - 0.5) * size;
    const top = offset.y - (maxY + 0.5) * size;
    const w = (maxX - minX + 1) * size;
    const h = (maxY - minY + 1) * size;

    ctx.save();
    ctx.fillStyle = 'rgba(250, 204, 21, 0.18)';
    ctx.fillRect(left, top, w, h);
    ctx.strokeStyle = '#facc15';
    ctx.lineWidth = Math.max(2.5, 3 * zoom);
    ctx.strokeRect(left + 1.5, top + 1.5, w - 3, h - 3);
    ctx.restore();
    return;
  }

  if (multiWarpPreview) {
    const { mode, srcSegs, srcParts, previewSegs, previewParts, isValid } = multiWarpPreview;
    const strokeColor = isValid ? '#facc15' : '#ef4444';
    const fillTint = isValid ? 'rgba(250, 204, 21, 0.22)' : 'rgba(239, 68, 68, 0.22)';

    ctx.save();
    if (mode === 'move') {
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.78)';
      ctx.lineWidth = Math.max(3, 4.5 * zoom);
      ctx.setLineDash([6 * zoom, 4 * zoom]);
      for (const s of srcSegs) {
        traceSegmentPath(ctx, s.p1, s.p2, s.curve, offset, size);
        ctx.stroke();
      }
      ctx.setLineDash([5 * zoom, 3 * zoom]);
      ctx.lineWidth = Math.max(2, 2.5 * zoom);
      for (const sp of srcParts) {
        const ox = offset.x + sp.pos.x * size - blockSize / 2;
        const oy = offset.y - sp.pos.y * size - blockSize / 2;
        ctx.beginPath();
        ctx.roundRect(ox, oy, blockSize, blockSize, radius);
        ctx.stroke();
      }
      ctx.setLineDash([]);
    }

    ctx.strokeStyle = strokeColor;
    ctx.lineWidth = Math.max(3, 4 * zoom);
    ctx.lineCap = 'round';
    for (const seg of previewSegs) {
      traceSegmentPath(ctx, seg.p1, seg.p2, seg.curve, offset, size);
      ctx.stroke();
    }

    const drawnNodes = new Set<string>();
    const drawDestBox = (gx: number, gy: number) => {
      const key = `${gx},${gy}`;
      if (drawnNodes.has(key)) return;
      drawnNodes.add(key);
      const left = offset.x + (gx - 0.5) * size;
      const top = offset.y - (gy + 0.5) * size;
      ctx.fillStyle = fillTint;
      ctx.fillRect(left, top, size, size);
      ctx.strokeStyle = strokeColor;
      ctx.lineWidth = Math.max(2, 2.5 * zoom);
      ctx.strokeRect(left + 1.25, top + 1.25, size - 2.5, size - 2.5);
    };

    for (const seg of previewSegs) {
      drawDestBox(seg.p1.x, seg.p1.y);
      drawDestBox(seg.p2.x, seg.p2.y);
    }

    const drawPreviewPart = (pos: Vector, dir: Direction, prefix?: string) => {
      const px = offset.x + pos.x * size;
      const py = offset.y - pos.y * size;
      const dv = DIR_VECTORS[dir] || { x: 0.5, y: 0 };
      const angle = Math.atan2(-dv.y, dv.x);
      const previewPrefixes =
        prefix && prefix !== 'N' && !usedPrefixes.includes(prefix)
          ? [...usedPrefixes, prefix].sort()
          : usedPrefixes;
      drawPartArrowBox(ctx, px, py, angle, blockSize, radius, zoom, getBlockColor(prefix, previewPrefixes), {
        alpha: 0.85,
      });
    };

    for (const seg of previewSegs) {
      if (!seg.block) continue;
      drawPreviewPart(getSegmentMidpoint(seg), getBlockDirection(seg), seg.block.prefix);
    }
    for (const part of previewParts) {
      drawPreviewPart(part.pos, part.dir, part.prefix);
      drawDestBox(part.pos.x, part.pos.y);
    }
    ctx.restore();
    return;
  }

  if (warpPreview) {
    const { srcSeg, newP1, newP2, curve, isValid } = warpPreview;
    const strokeColor = isValid ? '#facc15' : '#ef4444';
    const fillTint = isValid ? 'rgba(250, 204, 21, 0.22)' : 'rgba(239, 68, 68, 0.22)';

    ctx.save();
    traceSegmentPath(ctx, srcSeg.p1, srcSeg.p2, srcSeg.curve, offset, size);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.75)';
    ctx.lineWidth = Math.max(3, 5 * zoom);
    ctx.setLineDash([6 * zoom, 4 * zoom]);
    ctx.stroke();
    ctx.setLineDash([]);

    traceSegmentPath(ctx, newP1, newP2, curve, offset, size);
    ctx.strokeStyle = strokeColor;
    ctx.lineWidth = Math.max(3, 4 * zoom);
    ctx.stroke();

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
    return;
  }

  if (partWarpPreview) {
    const { origPos, previewPos, previewDir, prefix, isValid } = partWarpPreview;
    const strokeColor = isValid ? '#facc15' : '#ef4444';
    const fillTint = isValid ? 'rgba(250, 204, 21, 0.22)' : 'rgba(239, 68, 68, 0.22)';

    ctx.save();
    const origLeft = offset.x + origPos.x * size - blockSize / 2;
    const origTop = offset.y - origPos.y * size - blockSize / 2;
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)';
    ctx.lineWidth = Math.max(2, 2.5 * zoom);
    ctx.setLineDash([5 * zoom, 3 * zoom]);
    ctx.beginPath();
    ctx.roundRect(origLeft, origTop, blockSize, blockSize, radius);
    ctx.stroke();
    ctx.setLineDash([]);

    const px = offset.x + previewPos.x * size;
    const py = offset.y - previewPos.y * size;
    const dv = DIR_VECTORS[previewDir] || { x: 0.5, y: 0 };
    const angle = Math.atan2(-dv.y, dv.x);
    const previewPrefixes =
      prefix && prefix !== 'N' && !usedPrefixes.includes(prefix)
        ? [...usedPrefixes, prefix].sort()
        : usedPrefixes;
    drawPartArrowBox(ctx, px, py, angle, blockSize, radius, zoom, getBlockColor(prefix, previewPrefixes), {
      alpha: 0.85,
    });

    const boxLeft = offset.x + (previewPos.x - 0.5) * size;
    const boxTop = offset.y - (previewPos.y + 0.5) * size;
    ctx.fillStyle = fillTint;
    ctx.fillRect(boxLeft, boxTop, size, size);
    ctx.strokeStyle = strokeColor;
    ctx.lineWidth = Math.max(2.5, 3 * zoom);
    ctx.strokeRect(boxLeft + 1.5, boxTop + 1.5, size - 3, size - 3);
    ctx.restore();
    return;
  }

  if (drawOverlayPos) {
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
}
