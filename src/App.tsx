import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { loadAllRailTiles } from './railTiles';
import { resolveSpriteSignature } from './bugRailAccess';
import {
  Direction,
  DrawGraph,
  DrawSegment,
  DrawTool,
  EMPTY_GRAPH,
  GRID_SIZE,
  MapMode,
  ScaleLevel,
  StandalonePart,
  UndoEntry,
  Vector,
  canonicalSegment,
  cloneGraph,
  getSegmentMidpoint,
  getSegmentStubAttrs,
  posKey,
} from './types';
import {
  EMPTY_RENDER_SIG,
  drawGraphToRenderState,
  graphToNVS,
  parseAndNormalizeNVS,
  pathsToDrawGraph,
  stripBugFeaturesFromNVS,
} from './nvsCodec';
import {
  computeNodeMasks,
  sanitizeGraph,
  stripBugFeaturesFromGraph,
  validateGraph,
} from './graphValidation';
import {
  eraseAlongStroke,
  evaluatePartWarp,
  findBlockSegmentAt,
  findEndpointAt,
  findHitSegment,
  findIncidentSegments,
  findLongPressTarget,
  findNodeNear,
  findStandalonePartAt,
  getBlockDirection,
  isPointerOnSelection,
  removeSegmentBlock,
  removeSegmentById,
  removeSelectedItems,
  removeStandalonePartById,
  rotateStandalonePartDir,
  setSegmentBlockPrefix,
  setStandalonePartPrefix,
  toggleOpenEndpoint,
  toggleSegmentBlockDir,
  tryAddSegment,
} from './graphEdit';
import { evaluateMultiCopy, evaluateMultiMove, selectInRect } from './graphMultiSelect';
import { CodeHighlightSpan, expandAndLocateNVS, findAnyNodeNear } from './nvsHighlight';
import {
  MultiWarpPreviewState,
  PartWarpPreviewState,
  WarpPreviewState,
  renderBaseDiagramCanvas,
  renderOverlayDiagramCanvas,
} from './canvasRenderer';
import { AppHeader } from './components/AppHeader';
import { Toolbar } from './components/Toolbar';
import { LongPressMenu, LongPressMenuState } from './components/LongPressMenu';
import { CodeEditorPanel } from './components/CodeEditorPanel';
import { DisableBugRailModal } from './components/DisableBugRailModal';

// --- Constants & Hook Helpers ---

const MAX_UNDO = 20;

function useEventCallback<Args extends unknown[], R>(fn: (...args: Args) => R): (...args: Args) => R {
  const fnRef = useRef(fn);
  useLayoutEffect(() => {
    fnRef.current = fn;
  });
  return useCallback((...args: Args) => fnRef.current(...args), []);
}

export default function App() {
  // --- Viewport & UI State ---
  const [code, setCode] = useState<string>('');
  const [scaleLevel, setScaleLevel] = useState<ScaleLevel>(1);
  const scaleLevelRef = useRef<ScaleLevel>(1);
  const [mapMode, setMapMode] = useState<MapMode>('horizontal');
  const [zoom, setZoom] = useState(1);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const [isDragging, setIsDragging] = useState(false);
  const dragStart = useRef({ x: 0, y: 0 });
  const activePointerIdRef = useRef<number | null>(null);
  const baseCanvasRef = useRef<HTMLCanvasElement>(null);
  const overlayCanvasRef = useRef<HTMLCanvasElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  const [canvasSize, setCanvasSize] = useState<{ width: number; height: number }>({
    width: 1200,
    height: 600,
  });
  const [tilesReady, setTilesReady] = useState(false);
  const [failedTiles, setFailedTiles] = useState<string[]>([]);

  const [passphrase, setPassphrase] = useState('');
  const [bugRailUnlocked, setBugRailUnlocked] = useState(false);
  const [bugRailEnabled, setBugRailEnabled] = useState(false);
  const [showDisableBugRailConfirm, setShowDisableBugRailConfirm] = useState(false);

  // --- Unified Editing & Undo History ---
  const [drawTool, setDrawTool] = useState<DrawTool>('draw');
  const [drawGraph, setDrawGraph] = useState<DrawGraph>(EMPTY_GRAPH);
  const [pendingCodeSync, setPendingCodeSync] = useState(false);
  const [undoStack, setUndoStack] = useState<UndoEntry[]>([]);
  const committedCheckpointRef = useRef<{ code: string; graph: DrawGraph; sig: string }>({
    code: '',
    graph: EMPTY_GRAPH,
    sig: EMPTY_RENDER_SIG,
  });

  const [drawOverlayPos, setDrawOverlayPos] = useState<Vector | null>(null);
  const [unlockedPartCount, setUnlockedPartCount] = useState<number>(1);
  const [selection, setSelection] = useState<{ segIds: string[]; partIds: string[] }>({
    segIds: [],
    partIds: [],
  });
  const [rectSelectPreview, setRectSelectPreview] = useState<{
    start: Vector;
    current: Vector;
  } | null>(null);
  const [multiWarpPreview, setMultiWarpPreview] = useState<MultiWarpPreviewState | null>(null);
  const [warpPreview, setWarpPreview] = useState<WarpPreviewState | null>(null);
  const [partWarpPreview, setPartWarpPreview] = useState<PartWarpPreviewState | null>(null);
  const [copiedCode, setCopiedCode] = useState(false);
  const [codeHighlight, setCodeHighlight] = useState<{
    code: string;
    spans: CodeHighlightSpan[];
  } | null>(null);

  const lastTapRef = useRef<{
    time: number;
    gridPos: Vector;
    revertState?: {
      code: string;
      graph: DrawGraph;
      sig: string;
      undoStack: UndoEntry[];
    };
  } | null>(null);
  const panTapRef = useRef<{
    pointerId: number;
    button: number;
    startClient: Vector;
    moved: boolean;
  } | null>(null);
  const emptyTapRef = useRef<{
    pointerId: number;
    startClient: Vector;
  } | null>(null);
  const [longPressMenu, setLongPressMenu] = useState<LongPressMenuState | null>(null);

  // --- Pointer & Gesture Session Refs ---
  const pointersRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const twoFingerPanRef = useRef<{
    midX: number;
    midY: number;
    offsetX: number;
    offsetY: number;
  } | null>(null);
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
    snapshotCode: string;
    snapshot: DrawGraph;
    currentGraph: DrawGraph;
    backStack: Array<{ anchor: Vector; prevGraph: DrawGraph; mutated: boolean }>;
  } | null>(null);
  const warpSessionRef = useRef<{
    pointerId: number;
    mode: 'move' | 'copy';
    moved: boolean;
    startClient: { x: number; y: number };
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
    mode: 'move' | 'copy';
    moved: boolean;
    startClient: { x: number; y: number };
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
  const rectSelectSessionRef = useRef<{
    pointerId: number;
    startClient: { x: number; y: number };
    startGrid: Vector;
    currentGrid: Vector;
    moved: boolean;
  } | null>(null);
  const multiWarpSessionRef = useRef<{
    pointerId: number;
    mode: 'move' | 'copy';
    moved: boolean;
    startClient: { x: number; y: number };
    segIds: string[];
    partIds: string[];
    srcSegs: DrawSegment[];
    srcParts: StandalonePart[];
    grabGrid: Vector;
    snapshot: DrawGraph;
    dx: number;
    dy: number;
    candidate: DrawGraph | null;
    isValid: boolean;
    nextSegIds: string[];
    nextPartIds: string[];
  } | null>(null);
  const eraseSessionRef = useRef<{
    pointerId: number;
    prevGrid: Vector;
    snapshotCode: string;
    snapshot: DrawGraph;
    currentGraph: DrawGraph;
    didErase: boolean;
    pendingSelection: { segIds: string[]; partIds: string[] } | null;
    erasedBlockSegIds: Set<string>;
    erasedStandaloneIds: Set<string>;
    erasedStandalonePosKeys: Set<string>;
  } | null>(null);

  // --- Derived Bounds & Tile Asset Loading ---

  const isPassphraseValid = useMemo(() => {
    const trimmed = passphrase.trim();
    return trimmed ? resolveSpriteSignature(trimmed) : false;
  }, [passphrase]);

  useEffect(() => {
    loadAllRailTiles().then((failed) => {
      setFailedTiles(failed);
      setTilesReady(true);
    });
  }, []);

  const mapBounds = useMemo(
    () =>
      mapMode === 'horizontal'
        ? { minX: 1, maxX: 240, minY: 1, maxY: 27 }
        : { minX: 1, maxX: 48, minY: 1, maxY: 168 },
    [mapMode]
  );

  // --- Viewport Scaling & Panning ---

  const updateClampedOffset = (newX: number, newY: number, currentZoom: number = zoom) => {
    const container = containerRef.current;
    if (!container) return;
    const { width, height } = container.getBoundingClientRect();
    const size = GRID_SIZE * currentZoom;

    const gridMinX = (mapBounds.minX - 0.5) * size;
    const gridMaxX = (mapBounds.maxX + 0.5) * size;
    const gridMinY = (mapBounds.minY - 0.5) * size;
    const gridMaxY = (mapBounds.maxY + 0.5) * size;
    const outerPad = 20;

    let minXLimit = width - outerPad - gridMaxX;
    let maxXLimit = outerPad - gridMinX;
    let minYLimit = height - outerPad + gridMinY;
    let maxYLimit = outerPad + gridMaxY;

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

  const applyScale = (nextLevel: ScaleLevel) => {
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

    scaleLevelRef.current = nextLevel;
    setScaleLevel(nextLevel);
    setZoom(newZoom);
    setLongPressMenu(null);
    updateClampedOffset(
      width / 2 - centerGridX * newPxPerGrid,
      height / 2 + centerGridY * newPxPerGrid,
      newZoom
    );
  };

  const resetView = (targetLevel: ScaleLevel = 1) => {
    const container = containerRef.current;
    if (!container) return;
    const { width, height } = container.getBoundingClientRect();
    if (width <= 0 || height <= 0) return;

    const baseSize = Math.min(width / 24, height / 14);
    const size = baseSize * targetLevel;
    const newZoom = size / GRID_SIZE;
    const leftMargin = (width - 24 * baseSize) / 2;
    const topMargin = (height - 14 * baseSize) / 2;

    scaleLevelRef.current = targetLevel;
    setScaleLevel(targetLevel);
    setZoom(newZoom);
    setLongPressMenu(null);
    updateClampedOffset(leftMargin - 0.5 * size, topMargin + (14 * baseSize + 0.5 * size), newZoom);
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
    const observer = new ResizeObserver(syncSize);
    observer.observe(container);

    resetView(scaleLevelRef.current);
    window.addEventListener('resize', handleResize);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', handleResize);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mapMode]);

  // --- Derived Render State & Dual-Canvas Rendering ---

  const codeRenderState = useMemo(
    () => parseAndNormalizeNVS(code, mapMode, bugRailEnabled),
    [code, mapMode, bugRailEnabled]
  );

  const graphRenderState = useMemo(
    () => (pendingCodeSync ? drawGraphToRenderState(drawGraph, bugRailEnabled) : null),
    [pendingCodeSync, drawGraph, bugRailEnabled]
  );

  const { paths, standaloneParts, warning, usedPrefixes, cellMap, visualSignature } =
    graphRenderState ?? codeRenderState;

  useEffect(() => {
    if (codeRenderState.visualSignature !== committedCheckpointRef.current.sig) {
      committedCheckpointRef.current.sig = codeRenderState.visualSignature;
      const nextGraph = pathsToDrawGraph(
        codeRenderState.paths,
        codeRenderState.standaloneParts,
        { bugRailEnabled }
      );
      committedCheckpointRef.current.graph = cloneGraph(nextGraph);
      setDrawGraph(nextGraph);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mapMode]);

  const isMovingSelection = Boolean(multiWarpPreview && multiWarpPreview.mode === 'move');

  useEffect(() => {
    const canvas = baseCanvasRef.current;
    if (!canvas) return;
    const rafId = window.requestAnimationFrame(() => {
      renderBaseDiagramCanvas(canvas, {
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
      });
    });
    return () => window.cancelAnimationFrame(rafId);
  }, [
    cellMap,
    paths,
    standaloneParts,
    zoom,
    offset,
    usedPrefixes,
    mapMode,
    mapBounds,
    canvasSize,
    tilesReady,
    scaleLevel,
    bugRailEnabled,
    drawGraph,
    selection,
    isMovingSelection,
  ]);

  useEffect(() => {
    const canvas = overlayCanvasRef.current;
    if (!canvas) return;
    const rafId = window.requestAnimationFrame(() => {
      renderOverlayDiagramCanvas(canvas, {
        zoom,
        offset,
        usedPrefixes,
        rectSelectPreview,
        multiWarpPreview,
        warpPreview,
        partWarpPreview,
        drawOverlayPos,
      });
    });
    return () => window.cancelAnimationFrame(rafId);
  }, [
    zoom,
    offset,
    usedPrefixes,
    canvasSize,
    rectSelectPreview,
    multiWarpPreview,
    warpPreview,
    partWarpPreview,
    drawOverlayPos,
  ]);

  // --- Shared Editing & History Helpers ---

  const clearLongPressTimer = () => {
    if (longPressTimerRef.current !== null) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
  };

  useEffect(() => () => clearLongPressTimer(), []);

  const syncUnlockedLettersFromGraph = (graph: DrawGraph) => {
    let maxLetterIdx = 1;
    const inspectPrefix = (prefix?: string) => {
      if (prefix && prefix.length === 1) {
        const cp = prefix.charCodeAt(0);
        if (cp >= 65 && cp <= 90) {
          maxLetterIdx = Math.max(maxLetterIdx, cp - 64);
        }
      }
    };
    graph.segments.forEach((s) => inspectPrefix(s.block?.prefix));
    (graph.standaloneParts || []).forEach((p) => inspectPrefix(p.prefix));
    setUnlockedPartCount((prev) => Math.max(prev, maxLetterIdx));
  };

  const pushUndoEntry = (entry: UndoEntry) => {
    setUndoStack((prev) => [
      ...prev.slice(-(MAX_UNDO - 1)),
      { code: entry.code, graph: cloneGraph(entry.graph) },
    ]);
  };

  const commitGraphEditSession = (
    snapshotCode: string,
    snapshotGraph: DrawGraph,
    finalGraph: DrawGraph
  ) => {
    setPendingCodeSync(false);
    const curCode = graphToNVS(finalGraph);
    const curSig = parseAndNormalizeNVS(curCode, mapMode, bugRailEnabled).visualSignature;
    if (curSig !== committedCheckpointRef.current.sig) {
      pushUndoEntry({ code: snapshotCode, graph: snapshotGraph });
      setCode(curCode);
      committedCheckpointRef.current = {
        code: curCode,
        graph: cloneGraph(finalGraph),
        sig: curSig,
      };
      return true;
    }
    return false;
  };

  const applyNewGraph = (nextGraph: DrawGraph, recordSnapshot?: DrawGraph, recordCode?: string) => {
    setPendingCodeSync(false);
    const nextCode = graphToNVS(nextGraph);
    const parsed = parseAndNormalizeNVS(nextCode, mapMode, bugRailEnabled);
    setDrawGraph(nextGraph);
    setCode(nextCode);
    setCodeHighlight(null);

    if (parsed.visualSignature !== committedCheckpointRef.current.sig && recordSnapshot) {
      pushUndoEntry({
        code: recordCode ?? committedCheckpointRef.current.code,
        graph: recordSnapshot,
      });
    }
    committedCheckpointRef.current = {
      code: nextCode,
      graph: cloneGraph(nextGraph),
      sig: parsed.visualSignature,
    };
  };

  const handleCodeChange = (nextCode: string) => {
    clearLongPressTimer();
    setPendingCodeSync(false);
    setLongPressMenu(null);
    setDrawOverlayPos(null);
    setRectSelectPreview(null);
    setMultiWarpPreview(null);
    setWarpPreview(null);
    setPartWarpPreview(null);
    setCodeHighlight(null);
    lastTapRef.current = null;
    drawSessionRef.current = null;
    warpSessionRef.current = null;
    partWarpSessionRef.current = null;
    rectSelectSessionRef.current = null;
    multiWarpSessionRef.current = null;
    eraseSessionRef.current = null;

    setCode(nextCode);
    const parsed = parseAndNormalizeNVS(nextCode, mapMode, bugRailEnabled);
    if (parsed.visualSignature !== committedCheckpointRef.current.sig) {
      const nextGraph = pathsToDrawGraph(parsed.paths, parsed.standaloneParts, {
        bugRailEnabled,
      });
      pushUndoEntry({
        code: committedCheckpointRef.current.code,
        graph: committedCheckpointRef.current.graph,
      });
      committedCheckpointRef.current = {
        code: nextCode,
        graph: cloneGraph(nextGraph),
        sig: parsed.visualSignature,
      };
      setDrawGraph(nextGraph);
      setSelection({ segIds: [], partIds: [] });
      syncUnlockedLettersFromGraph(nextGraph);
    }
  };

  const syncOnBugRailEnabled = () => {
    const parsed = parseAndNormalizeNVS(code, mapMode, true);
    const nextGraph = pathsToDrawGraph(parsed.paths, parsed.standaloneParts, {
      bugRailEnabled: true,
    });
    setDrawGraph(nextGraph);
    setCodeHighlight(null);
    syncUnlockedLettersFromGraph(nextGraph);
    committedCheckpointRef.current = {
      code,
      graph: cloneGraph(nextGraph),
      sig: parsed.visualSignature,
    };
  };

  const handleToggleBugRail = () => {
    setPendingCodeSync(false);
    if (!bugRailUnlocked) {
      setBugRailUnlocked(true);
      setBugRailEnabled(true);
      syncOnBugRailEnabled();
      return;
    }
    if (!bugRailEnabled) {
      setBugRailEnabled(true);
      syncOnBugRailEnabled();
      return;
    }
    setShowDisableBugRailConfirm(true);
  };

  const confirmDisableBugRail = () => {
    setShowDisableBugRailConfirm(false);
    setBugRailEnabled(false);
    clearLongPressTimer();
    setPendingCodeSync(false);
    if (longPressMenu?.target.type === 'standalone-part-menu') {
      setLongPressMenu(null);
    }
    setSelection((prev) => ({ ...prev, partIds: [] }));
    setRectSelectPreview(null);
    setMultiWarpPreview(null);
    setCodeHighlight(null);
    lastTapRef.current = null;
    rectSelectSessionRef.current = null;
    multiWarpSessionRef.current = null;

    const cleanedCode = stripBugFeaturesFromNVS(code);
    const parsed = parseAndNormalizeNVS(cleanedCode, mapMode, false);
    const cleanedGraph = pathsToDrawGraph(parsed.paths, [], { bugRailEnabled: false });
    setDrawGraph(cleanedGraph);
    setCode(cleanedCode);
    setUndoStack((prev) =>
      prev.map((entry) => ({
        code: stripBugFeaturesFromNVS(entry.code),
        graph: stripBugFeaturesFromGraph(entry.graph),
      }))
    );
    committedCheckpointRef.current = {
      code: cleanedCode,
      graph: cloneGraph(cleanedGraph),
      sig: parsed.visualSignature,
    };
  };

  const handleUndo = () => {
    if (undoStack.length === 0) return;
    clearLongPressTimer();
    setPendingCodeSync(false);
    setLongPressMenu(null);
    setDrawOverlayPos(null);
    setSelection({ segIds: [], partIds: [] });
    setRectSelectPreview(null);
    setMultiWarpPreview(null);
    setWarpPreview(null);
    setPartWarpPreview(null);
    setCodeHighlight(null);
    lastTapRef.current = null;
    rectSelectSessionRef.current = null;
    multiWarpSessionRef.current = null;

    const prev = undoStack[undoStack.length - 1];
    setUndoStack((s) => s.slice(0, -1));
    const parsed = parseAndNormalizeNVS(prev.code, mapMode, bugRailEnabled);
    setDrawGraph(prev.graph);
    setCode(prev.code);
    syncUnlockedLettersFromGraph(prev.graph);
    committedCheckpointRef.current = {
      code: prev.code,
      graph: cloneGraph(prev.graph),
      sig: parsed.visualSignature,
    };
  };

  const handleResetDraw = () => {
    clearLongPressTimer();
    setPendingCodeSync(false);
    setLongPressMenu(null);
    setDrawOverlayPos(null);
    setSelection({ segIds: [], partIds: [] });
    setRectSelectPreview(null);
    setMultiWarpPreview(null);
    setWarpPreview(null);
    setPartWarpPreview(null);
    setCodeHighlight(null);
    lastTapRef.current = null;
    rectSelectSessionRef.current = null;
    multiWarpSessionRef.current = null;
    if (committedCheckpointRef.current.sig !== EMPTY_RENDER_SIG) {
      pushUndoEntry({
        code: committedCheckpointRef.current.code,
        graph: committedCheckpointRef.current.graph,
      });
    }
    setDrawGraph(EMPTY_GRAPH);
    setCode('');
    committedCheckpointRef.current = {
      code: '',
      graph: EMPTY_GRAPH,
      sig: EMPTY_RENDER_SIG,
    };
  };

  const handleCopyCode = async () => {
    const activeCode = pendingCodeSync ? graphToNVS(drawGraph) : code;
    if (!activeCode) return;
    try {
      await navigator.clipboard.writeText(activeCode);
      setCopiedCode(true);
      window.setTimeout(() => setCopiedCode(false), 1500);
    } catch {
      // Fallback ignored if clipboard blocked
    }
  };

  const handleSetMapMode = (nextMode: MapMode) => {
    if (pendingCodeSync) {
      setCode(graphToNVS(drawGraph));
      setPendingCodeSync(false);
    }
    setMapMode(nextMode);
  };

  const handleToggleTool = (tool: Exclude<DrawTool, 'move'>) => {
    setDrawTool((prev) => (prev === tool ? 'move' : tool));
    if (tool === 'draw') {
      setSelection({ segIds: [], partIds: [] });
    }
    setRectSelectPreview(null);
    setMultiWarpPreview(null);
    setLongPressMenu(null);
  };

  // --- Long-Press Context Menu Actions ---

  const clientToGrid = (clientX: number, clientY: number) => {
    const canvas = baseCanvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    const localX = clientX - rect.left;
    const localY = clientY - rect.top;
    const size = GRID_SIZE * zoom;
    return {
      localX,
      localY,
      gx: (localX - offset.x) / size,
      gy: (offset.y - localY) / size,
    };
  };

  const openMenuForTarget = (target: LongPressMenuState['target'], fingerLocal?: Vector) => {
    const size = GRID_SIZE * zoom;
    setLongPressMenu({
      target,
      fingerX: fingerLocal ? fingerLocal.x : offset.x + target.pos.x * size,
      fingerY: fingerLocal ? fingerLocal.y : offset.y - target.pos.y * size,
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
      const targetSeg = drawGraph.segments.find((s) => s.id === target.segId);
      if (targetSeg) {
        const updatedSeg = canonicalSegment(
          targetSeg.p1,
          targetSeg.p2,
          curve === 'straight' ? undefined : curve,
          targetSeg.block,
          getSegmentStubAttrs(targetSeg)
        );
        const hasDup = drawGraph.segments.some(
          (s) => s.id !== target.segId && s.id === updatedSeg.id
        );
        if (!hasDup) {
          const candidate = sanitizeGraph({
            ...drawGraph,
            segments: drawGraph.segments.map((s) => (s.id === target.segId ? updatedSeg : s)),
          });
          if (
            validateGraph(candidate, mapBounds, {
              bugRailEnabled,
              boundsCheckSegIds: new Set([updatedSeg.id]),
              focusSegIds: new Set([updatedSeg.id]),
            })
          ) {
            applyNewGraph(candidate, drawGraph);
          }
        }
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

  // --- Double-Tap Code Highlight & Tap Handling ---

  const handleNodeDoubleTap = (
    targetGridPos: Vector,
    overrideCode?: string,
    overrideOffset?: Vector
  ) => {
    const activeCode = overrideCode ?? committedCheckpointRef.current.code;
    const parsedCurrent = parseAndNormalizeNVS(activeCode, mapMode, bugRailEnabled);
    const activeOffset = overrideOffset ?? parsedCurrent.totalOffset;
    const res = expandAndLocateNVS(activeCode, targetGridPos, activeOffset);

    if (res.expanded && res.nextCode !== activeCode) {
      const parsed = parseAndNormalizeNVS(res.nextCode, mapMode, bugRailEnabled);
      const nextGraph = pathsToDrawGraph(parsed.paths, parsed.standaloneParts, {
        bugRailEnabled,
      });
      setCode(res.nextCode);
      setDrawGraph(nextGraph);
      committedCheckpointRef.current = {
        code: res.nextCode,
        graph: cloneGraph(nextGraph),
        sig: parsed.visualSignature,
      };
    }

    if (res.spans.length > 0) {
      setCodeHighlight({ code: res.nextCode, spans: res.spans });
    } else {
      setCodeHighlight(null);
    }
  };

  const processCanvasTap = (
    clientX: number,
    clientY: number,
    endpointAction?: {
      endpoint: Vector;
      runToggle: () => void;
      snapshotBeforeTap: {
        code: string;
        graph: DrawGraph;
        sig: string;
        undoStack: UndoEntry[];
      };
    }
  ) => {
    const coords = clientToGrid(clientX, clientY);
    if (!coords) {
      lastTapRef.current = null;
      setCodeHighlight(null);
      return;
    }

    const hitNode = findAnyNodeNear(paths, drawGraph, coords.gx, coords.gy, 0.5);
    const now = performance.now();
    const prev = lastTapRef.current;
    const isDoubleTap = Boolean(
      hitNode &&
        prev &&
        now - prev.time <= 360 &&
        prev.gridPos.x === hitNode.x &&
        prev.gridPos.y === hitNode.y
    );

    if (isDoubleTap && hitNode) {
      lastTapRef.current = null;
      if (prev?.revertState) {
        const rev = prev.revertState;
        const parsedRev = parseAndNormalizeNVS(rev.code, mapMode, bugRailEnabled);
        setUndoStack(rev.undoStack);
        setDrawGraph(cloneGraph(rev.graph));
        setCode(rev.code);
        committedCheckpointRef.current = {
          code: rev.code,
          graph: cloneGraph(rev.graph),
          sig: rev.sig,
        };
        handleNodeDoubleTap(hitNode, rev.code, parsedRev.totalOffset);
      } else {
        handleNodeDoubleTap(hitNode);
      }
      return;
    }

    setCodeHighlight(null);
    if (endpointAction) {
      endpointAction.runToggle();
      lastTapRef.current = {
        time: now,
        gridPos: hitNode || endpointAction.endpoint,
        revertState: endpointAction.snapshotBeforeTap,
      };
    } else if (hitNode) {
      lastTapRef.current = { time: now, gridPos: hitNode };
    } else {
      lastTapRef.current = null;
    }
  };

  // --- Shared Hit / Session Helpers for Pointer Interactions ---

  const pickGrabbedPartAt = (gx: number, gy: number) => {
    const standaloneHit = bugRailEnabled ? findStandalonePartAt(drawGraph, gx, gy, 0.52) : null;
    const blockHit = findBlockSegmentAt(drawGraph, gx, gy, 0.52);
    if (standaloneHit && blockHit) {
      const dStandalone = Math.hypot(gx - standaloneHit.pos.x, gy - standaloneHit.pos.y);
      const blockMid = getSegmentMidpoint(blockHit);
      const dBlock = Math.hypot(gx - blockMid.x, gy - blockMid.y);
      return dStandalone <= dBlock
        ? { kind: 'standalone' as const, part: standaloneHit }
        : { kind: 'rail-block' as const, seg: blockHit };
    }
    if (standaloneHit) return { kind: 'standalone' as const, part: standaloneHit };
    if (blockHit) return { kind: 'rail-block' as const, seg: blockHit };
    return null;
  };

  const buildWarpOpenFlags = (graph: DrawGraph, seg: DrawSegment) => {
    const masks = computeNodeMasks(graph.segments);
    const openSet = new Set(graph.openNodes);
    const k1 = posKey(seg.p1.x, seg.p1.y);
    const k2 = posKey(seg.p2.x, seg.p2.y);
    const countTouching = (p: Vector) =>
      graph.segments.filter(
        (s) => (s.p1.x === p.x && s.p1.y === p.y) || (s.p2.x === p.x && s.p2.y === p.y)
      ).length;
    return {
      carryP1Open:
        countTouching(seg.p1) === 1 && !graph.branches[k1] && openSet.has(k1) && (masks.get(k1) || 0) > 0,
      carryP2Open:
        countTouching(seg.p2) === 1 && !graph.branches[k2] && openSet.has(k2) && (masks.get(k2) || 0) > 0,
    };
  };

  const evaluateSingleSegWarp = (
    baseGraph: DrawGraph,
    srcSeg: DrawSegment,
    carryP1Open: boolean,
    carryP2Open: boolean,
    mode: 'move' | 'copy',
    dx: number,
    dy: number
  ) => {
    const newP1 = { x: srcSeg.p1.x + dx, y: srcSeg.p1.y + dy };
    const newP2 = { x: srcSeg.p2.x + dx, y: srcSeg.p2.y + dy };
    if (dx === 0 && dy === 0) {
      return { newP1, newP2, candidate: null as DrawGraph | null, isValid: true };
    }
    const movedSeg = canonicalSegment(
      newP1,
      newP2,
      srcSeg.curve,
      srcSeg.block,
      getSegmentStubAttrs(srcSeg)
    );
    const duplicate = baseGraph.segments.some((s) => s.id === movedSeg.id);
    if (duplicate && !(mode === 'copy' && bugRailEnabled)) {
      return { newP1, newP2, candidate: null as DrawGraph | null, isValid: false };
    }
    const nextOpen = [...baseGraph.openNodes];
    if (carryP1Open) nextOpen.push(posKey(newP1.x, newP1.y));
    if (carryP2Open) nextOpen.push(posKey(newP2.x, newP2.y));
    const candidate = sanitizeGraph({
      ...baseGraph,
      segments: [...baseGraph.segments, movedSeg],
      openNodes: nextOpen,
    });
    const isValid = validateGraph(candidate, mapBounds, {
      bugRailEnabled,
      boundsCheckSegIds: new Set([movedSeg.id]),
      focusSegIds: new Set([movedSeg.id]),
    });
    return { newP1, newP2, candidate: isValid ? candidate : null, isValid };
  };

  // --- Pointer Event Handlers ---

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    // 2-finger touch panning works in any mode/tool
    if (pointersRef.current.size === 2) {
      clearLongPressTimer();
      setPendingCodeSync(false);
      setDrawOverlayPos(null);
      setRectSelectPreview(null);
      setMultiWarpPreview(null);
      setWarpPreview(null);
      setPartWarpPreview(null);
      if (drawSessionRef.current?.didMutate) {
        const ds = drawSessionRef.current;
        if (!commitGraphEditSession(ds.snapshotCode, ds.snapshot, ds.currentGraph)) {
          setDrawGraph(ds.snapshot);
          setCode(ds.snapshotCode);
        }
      }
      if (eraseSessionRef.current?.didErase) {
        const es = eraseSessionRef.current;
        if (!commitGraphEditSession(es.snapshotCode, es.snapshot, es.currentGraph)) {
          setDrawGraph(es.snapshot);
          setCode(es.snapshotCode);
        }
      }
      drawSessionRef.current = null;
      warpSessionRef.current = null;
      partWarpSessionRef.current = null;
      rectSelectSessionRef.current = null;
      multiWarpSessionRef.current = null;
      eraseSessionRef.current = null;
      panTapRef.current = null;
      emptyTapRef.current = null;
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
      drawTool === 'move' || (e.pointerType === 'mouse' && (e.button === 1 || e.button === 2));

    if (isPanAction) {
      if (e.pointerType === 'mouse' && e.button !== 0 && e.button !== 1 && e.button !== 2) return;
      if (activePointerIdRef.current !== null) return;
      activePointerIdRef.current = e.pointerId;
      e.currentTarget.setPointerCapture(e.pointerId);
      setIsDragging(true);
      setLongPressMenu(null);
      dragStart.current = { x: e.clientX - offset.x, y: e.clientY - offset.y };
      panTapRef.current =
        drawTool === 'move' && (e.pointerType !== 'mouse' || e.button === 0)
          ? {
              pointerId: e.pointerId,
              button: e.button,
              startClient: { x: e.clientX, y: e.clientY },
              moved: false,
            }
          : null;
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

      const hasSelection = selection.segIds.length > 0 || selection.partIds.length > 0;
      let pendingSelection: { segIds: string[]; partIds: string[] } | null = null;
      if (hasSelection && isPointerOnSelection(current, selection, coords.gx, coords.gy, bugRailEnabled)) {
        current = removeSelectedItems(current, selection.segIds, selection.partIds);
        setSelection({ segIds: [], partIds: [] });
        didErase = true;
      } else {
        if (hasSelection) {
          pendingSelection = selection;
        }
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
      }

      if (didErase) {
        setCodeHighlight(null);
        setDrawGraph(current);
        setPendingCodeSync(true);
      }
      eraseSessionRef.current = {
        pointerId: e.pointerId,
        prevGrid: { x: coords.gx, y: coords.gy },
        snapshotCode: committedCheckpointRef.current.code,
        snapshot,
        currentGraph: current,
        didErase,
        pendingSelection,
        erasedBlockSegIds,
        erasedStandaloneIds,
        erasedStandalonePosKeys,
      };
      return;
    }

    if (drawTool === 'select') {
      if (
        (selection.segIds.length > 0 || selection.partIds.length > 0) &&
        isPointerOnSelection(drawGraph, selection, coords.gx, coords.gy, bugRailEnabled)
      ) {
        const segIdSet = new Set(selection.segIds);
        const partIdSet = new Set(selection.partIds);
        multiWarpSessionRef.current = {
          pointerId: e.pointerId,
          mode: 'move',
          moved: false,
          startClient: { x: e.clientX, y: e.clientY },
          segIds: selection.segIds,
          partIds: selection.partIds,
          srcSegs: drawGraph.segments.filter((s) => segIdSet.has(s.id)),
          srcParts: bugRailEnabled
            ? (drawGraph.standaloneParts || []).filter((p) => partIdSet.has(p.id))
            : [],
          grabGrid: { x: coords.gx, y: coords.gy },
          snapshot: cloneGraph(drawGraph),
          dx: 0,
          dy: 0,
          candidate: null,
          isValid: true,
          nextSegIds: selection.segIds,
          nextPartIds: selection.partIds,
        };
        return;
      }

      const startGrid = {
        x: Math.max(mapBounds.minX, Math.min(mapBounds.maxX, Math.round(coords.gx))),
        y: Math.max(mapBounds.minY, Math.min(mapBounds.maxY, Math.round(coords.gy))),
      };
      rectSelectSessionRef.current = {
        pointerId: e.pointerId,
        startClient: { x: e.clientX, y: e.clientY },
        startGrid,
        currentGrid: startGrid,
        moved: false,
      };
      setRectSelectPreview({ start: startGrid, current: startGrid });
      return;
    }

    if (drawTool === 'copy') {
      const hasSelection = selection.segIds.length > 0 || selection.partIds.length > 0;
      if (
        hasSelection &&
        isPointerOnSelection(drawGraph, selection, coords.gx, coords.gy, bugRailEnabled)
      ) {
        const segIdSet = new Set(selection.segIds);
        const partIdSet = new Set(selection.partIds);
        multiWarpSessionRef.current = {
          pointerId: e.pointerId,
          mode: 'copy',
          moved: false,
          startClient: { x: e.clientX, y: e.clientY },
          segIds: selection.segIds,
          partIds: selection.partIds,
          srcSegs: drawGraph.segments.filter((s) => segIdSet.has(s.id)),
          srcParts: bugRailEnabled
            ? (drawGraph.standaloneParts || []).filter((p) => partIdSet.has(p.id))
            : [],
          grabGrid: { x: coords.gx, y: coords.gy },
          snapshot: cloneGraph(drawGraph),
          dx: 0,
          dy: 0,
          candidate: null,
          isValid: true,
          nextSegIds: selection.segIds,
          nextPartIds: selection.partIds,
        };
        return;
      }

      if (hasSelection) {
        setSelection({ segIds: [], partIds: [] });
      }

      const grabbedPart = pickGrabbedPartAt(coords.gx, coords.gy);
      if (grabbedPart) {
        const origPos =
          grabbedPart.kind === 'standalone'
            ? { x: grabbedPart.part.pos.x, y: grabbedPart.part.pos.y }
            : getSegmentMidpoint(grabbedPart.seg);
        const origDir =
          grabbedPart.kind === 'standalone' ? grabbedPart.part.dir : getBlockDirection(grabbedPart.seg);
        const prefix =
          grabbedPart.kind === 'standalone' ? grabbedPart.part.prefix : grabbedPart.seg.block?.prefix;
        const snapshot = cloneGraph(drawGraph);
        partWarpSessionRef.current = {
          pointerId: e.pointerId,
          mode: 'copy',
          moved: false,
          startClient: { x: e.clientX, y: e.clientY },
          origPos,
          origDir,
          prefix,
          grabGrid: { x: coords.gx, y: coords.gy },
          snapshot,
          baseGraph: cloneGraph(snapshot),
          dx: 0,
          dy: 0,
          candidate: null,
          isValid: true,
        };
        return;
      }

      const railHit = findHitSegment(drawGraph, coords.gx, coords.gy, 0.55);
      if (railHit) {
        const snapshot = cloneGraph(drawGraph);
        const openFlags = buildWarpOpenFlags(snapshot, railHit);
        warpSessionRef.current = {
          pointerId: e.pointerId,
          mode: 'copy',
          moved: false,
          startClient: { x: e.clientX, y: e.clientY },
          srcSeg: railHit,
          grabGrid: { x: coords.gx, y: coords.gy },
          snapshot,
          baseGraph: cloneGraph(snapshot),
          ...openFlags,
          dx: 0,
          dy: 0,
          candidate: null,
          isValid: true,
        };
      } else {
        emptyTapRef.current = {
          pointerId: e.pointerId,
          startClient: { x: e.clientX, y: e.clientY },
        };
      }
      return;
    }

    // drawTool === 'draw'
    if (selection.segIds.length > 0 || selection.partIds.length > 0) {
      setSelection({ segIds: [], partIds: [] });
    }
    const grabbedPart = pickGrabbedPartAt(coords.gx, coords.gy);
    const nearNode = grabbedPart ? null : findNodeNear(drawGraph, coords.gx, coords.gy, 0.45);
    const middleGrabSeg =
      grabbedPart || nearNode ? null : findHitSegment(drawGraph, coords.gx, coords.gy, 0.55);

    const ax = Math.max(mapBounds.minX, Math.min(mapBounds.maxX, Math.round(coords.gx)));
    const ay = Math.max(mapBounds.minY, Math.min(mapBounds.maxY, Math.round(coords.gy)));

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
      snapshotCode: committedCheckpointRef.current.code,
      snapshot: cloneGraph(drawGraph),
      currentGraph: cloneGraph(drawGraph),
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
      if (panTapRef.current && panTapRef.current.pointerId === e.pointerId && !panTapRef.current.moved) {
        const pxDist = Math.hypot(
          e.clientX - panTapRef.current.startClient.x,
          e.clientY - panTapRef.current.startClient.y
        );
        if (pxDist > (e.pointerType === 'mouse' ? 6 : 10)) {
          panTapRef.current.moved = true;
        }
      }
      updateClampedOffset(e.clientX - dragStart.current.x, e.clientY - dragStart.current.y);
      return;
    }

    const coords = clientToGrid(e.clientX, e.clientY);
    if (!coords) return;

    if (eraseSessionRef.current && eraseSessionRef.current.pointerId === e.pointerId) {
      const session = eraseSessionRef.current;
      const nextGrid = { x: coords.gx, y: coords.gy };
      const { nextGraph, changed, clearedSelection } = eraseAlongStroke(
        session.currentGraph,
        session.prevGrid,
        nextGrid,
        {
          bugRailEnabled,
          pendingSelection: session.pendingSelection,
          erasedBlockSegIds: session.erasedBlockSegIds,
          erasedStandaloneIds: session.erasedStandaloneIds,
          erasedStandalonePosKeys: session.erasedStandalonePosKeys,
        }
      );
      session.prevGrid = nextGrid;
      if (clearedSelection) {
        session.pendingSelection = null;
        setSelection({ segIds: [], partIds: [] });
      }
      if (changed) {
        session.currentGraph = nextGraph;
        session.didErase = true;
        setCodeHighlight(null);
        setDrawGraph(nextGraph);
        setPendingCodeSync(true);
      }
      return;
    }

    if (rectSelectSessionRef.current && rectSelectSessionRef.current.pointerId === e.pointerId) {
      const rs = rectSelectSessionRef.current;
      const cx = Math.max(mapBounds.minX, Math.min(mapBounds.maxX, Math.round(coords.gx)));
      const cy = Math.max(mapBounds.minY, Math.min(mapBounds.maxY, Math.round(coords.gy)));
      const pxDist = Math.hypot(e.clientX - rs.startClient.x, e.clientY - rs.startClient.y);
      if (pxDist > (e.pointerType === 'mouse' ? 8 : 12) || cx !== rs.startGrid.x || cy !== rs.startGrid.y) {
        rs.moved = true;
      }
      if (cx === rs.currentGrid.x && cy === rs.currentGrid.y) return;
      rs.currentGrid = { x: cx, y: cy };
      setRectSelectPreview({ start: rs.startGrid, current: rs.currentGrid });
      return;
    }

    if (multiWarpSessionRef.current && multiWarpSessionRef.current.pointerId === e.pointerId) {
      const ms = multiWarpSessionRef.current;
      const wasMoved = ms.moved;
      if (!ms.moved) {
        const pxDist = Math.hypot(e.clientX - ms.startClient.x, e.clientY - ms.startClient.y);
        if (pxDist <= (e.pointerType === 'mouse' ? 8 : 12)) return;
        ms.moved = true;
      }
      const dx = Math.round(coords.gx - ms.grabGrid.x);
      const dy = Math.round(coords.gy - ms.grabGrid.y);
      if (wasMoved && dx === ms.dx && dy === ms.dy) return;
      const res =
        ms.mode === 'move'
          ? evaluateMultiMove(ms.snapshot, ms.segIds, ms.partIds, dx, dy, mapBounds, bugRailEnabled)
          : evaluateMultiCopy(ms.snapshot, ms.segIds, ms.partIds, dx, dy, mapBounds, bugRailEnabled);
      ms.dx = dx;
      ms.dy = dy;
      ms.candidate = res.candidate;
      ms.isValid = res.isValid;
      ms.nextSegIds = res.nextSegIds;
      ms.nextPartIds = res.nextPartIds;
      setMultiWarpPreview({
        mode: ms.mode,
        srcSegs: ms.srcSegs,
        srcParts: ms.srcParts,
        previewSegs: res.previewSegs,
        previewParts: res.previewParts,
        isValid: res.isValid,
      });
      return;
    }

    if (partWarpSessionRef.current && partWarpSessionRef.current.pointerId === e.pointerId) {
      const ws = partWarpSessionRef.current;
      const wasMoved = ws.moved;
      if (!ws.moved) {
        const pxDist = Math.hypot(e.clientX - ws.startClient.x, e.clientY - ws.startClient.y);
        if (pxDist <= (e.pointerType === 'mouse' ? 8 : 12)) return;
        ws.moved = true;
      }
      const dx = Math.round(coords.gx - ws.grabGrid.x);
      const dy = Math.round(coords.gy - ws.grabGrid.y);
      if (wasMoved && dx === ws.dx && dy === ws.dy) return;
      const evaluated = evaluatePartWarp(
        ws.baseGraph,
        ws.origPos,
        ws.origDir,
        ws.prefix,
        dx,
        dy,
        mapBounds,
        bugRailEnabled,
        { disallowBlockOverwrite: ws.mode === 'copy' && !bugRailEnabled }
      );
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

    if (warpSessionRef.current && warpSessionRef.current.pointerId === e.pointerId) {
      const ws = warpSessionRef.current;
      const wasMoved = ws.moved;
      if (!ws.moved) {
        const pxDist = Math.hypot(e.clientX - ws.startClient.x, e.clientY - ws.startClient.y);
        if (pxDist <= (e.pointerType === 'mouse' ? 8 : 12)) return;
        ws.moved = true;
      }
      const dx = Math.round(coords.gx - ws.grabGrid.x);
      const dy = Math.round(coords.gy - ws.grabGrid.y);
      if (wasMoved && dx === ws.dx && dy === ws.dy) return;
      const evaluated = evaluateSingleSegWarp(
        ws.baseGraph,
        ws.srcSeg,
        ws.carryP1Open,
        ws.carryP2Open,
        ws.mode,
        dx,
        dy
      );
      ws.dx = dx;
      ws.dy = dy;
      ws.isValid = evaluated.isValid;
      ws.candidate = evaluated.candidate;
      setWarpPreview({
        srcSeg: ws.srcSeg,
        newP1: evaluated.newP1,
        newP2: evaluated.newP2,
        curve: ws.srcSeg.curve,
        isValid: evaluated.isValid,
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
      if (pxDist > (e.pointerType === 'mouse' ? 8 : 12)) {
        session.moved = true;
        clearLongPressTimer();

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
          const evaluated = evaluatePartWarp(
            baseGraph,
            origPos,
            origDir,
            prefix,
            dx,
            dy,
            mapBounds,
            bugRailEnabled
          );

          partWarpSessionRef.current = {
            pointerId: e.pointerId,
            mode: 'move',
            moved: true,
            startClient: session.startClient,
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

        if (session.middleGrabSeg) {
          const srcSeg = session.middleGrabSeg;
          const openFlags = buildWarpOpenFlags(session.snapshot, srcSeg);
          const baseGraph = removeSegmentById(session.snapshot, srcSeg.id);
          drawSessionRef.current = null;
          setDrawOverlayPos(null);

          const dx = Math.round(coords.gx - session.startGrid.x);
          const dy = Math.round(coords.gy - session.startGrid.y);
          const evaluated = evaluateSingleSegWarp(
            baseGraph,
            srcSeg,
            openFlags.carryP1Open,
            openFlags.carryP2Open,
            'move',
            dx,
            dy
          );

          warpSessionRef.current = {
            pointerId: e.pointerId,
            mode: 'move',
            moved: true,
            startClient: session.startClient,
            srcSeg,
            grabGrid: session.startGrid,
            snapshot: session.snapshot,
            baseGraph,
            ...openFlags,
            dx,
            dy,
            candidate: evaluated.candidate,
            isValid: evaluated.isValid,
          };
          setWarpPreview({
            srcSeg,
            newP1: evaluated.newP1,
            newP2: evaluated.newP2,
            curve: srcSeg.curve,
            isValid: evaluated.isValid,
          });
          return;
        }
      }
    }

    if ((session.grabbedPart || session.middleGrabSeg) && !session.moved) return;

    let stepGuard = 0;
    let updatedGraph = false;
    const prevAnchorX = session.anchor.x;
    const prevAnchorY = session.anchor.y;

    while (stepGuard < 32) {
      stepGuard++;
      const dx = coords.gx - session.anchor.x;
      const dy = coords.gy - session.anchor.y;
      if (Math.hypot(dx, dy) < 1.5) break;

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

      // 1. Rewind backward onto previous anchor in this stroke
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

      // 2. Rewind-erase existing rail from a degree-1 endpoint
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

    if (session.anchor.x !== prevAnchorX || session.anchor.y !== prevAnchorY) {
      setDrawOverlayPos({ x: session.anchor.x, y: session.anchor.y });
    }
    if (updatedGraph) {
      setCodeHighlight(null);
      setDrawGraph(session.currentGraph);
      setPendingCodeSync(true);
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
      const pt = panTapRef.current;
      if (pt && pt.pointerId === e.pointerId) {
        panTapRef.current = null;
        if (e.type === 'pointerup' && !pt.moved && (e.pointerType !== 'mouse' || pt.button === 0)) {
          processCanvasTap(e.clientX, e.clientY);
        }
      }
      return;
    }

    if (emptyTapRef.current && emptyTapRef.current.pointerId === e.pointerId) {
      const et = emptyTapRef.current;
      emptyTapRef.current = null;
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
      if (e.type === 'pointerup') {
        const pxDist = Math.hypot(e.clientX - et.startClient.x, e.clientY - et.startClient.y);
        if (pxDist <= (e.pointerType === 'mouse' ? 8 : 12)) {
          processCanvasTap(e.clientX, e.clientY);
        }
      }
      return;
    }

    if (eraseSessionRef.current && eraseSessionRef.current.pointerId === e.pointerId) {
      const session = eraseSessionRef.current;
      eraseSessionRef.current = null;
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
      if (session.didErase) {
        setCodeHighlight(null);
        lastTapRef.current = null;
        if (!commitGraphEditSession(session.snapshotCode, session.snapshot, session.currentGraph)) {
          setDrawGraph(session.snapshot);
          setCode(session.snapshotCode);
        }
      } else {
        setPendingCodeSync(false);
      }
      return;
    }

    if (rectSelectSessionRef.current && rectSelectSessionRef.current.pointerId === e.pointerId) {
      const rs = rectSelectSessionRef.current;
      rectSelectSessionRef.current = null;
      setRectSelectPreview(null);
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
      if (e.type === 'pointerup') {
        if (!rs.moved && (selection.segIds.length > 0 || selection.partIds.length > 0)) {
          setSelection({ segIds: [], partIds: [] });
        } else {
          const minX = Math.min(rs.startGrid.x, rs.currentGrid.x);
          const maxX = Math.max(rs.startGrid.x, rs.currentGrid.x);
          const minY = Math.min(rs.startGrid.y, rs.currentGrid.y);
          const maxY = Math.max(rs.startGrid.y, rs.currentGrid.y);
          setSelection(selectInRect(drawGraph, minX, maxX, minY, maxY, bugRailEnabled));
        }
        if (!rs.moved) {
          processCanvasTap(e.clientX, e.clientY);
        }
      }
      return;
    }

    if (multiWarpSessionRef.current && multiWarpSessionRef.current.pointerId === e.pointerId) {
      const ms = multiWarpSessionRef.current;
      multiWarpSessionRef.current = null;
      setMultiWarpPreview(null);
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
      if (e.type === 'pointerup' && ms.moved && ms.isValid && ms.candidate && (ms.dx !== 0 || ms.dy !== 0)) {
        lastTapRef.current = null;
        applyNewGraph(ms.candidate, ms.snapshot);
        if (ms.mode === 'move') {
          setSelection({ segIds: ms.nextSegIds, partIds: ms.nextPartIds });
        }
      } else if (e.type === 'pointerup' && !ms.moved) {
        processCanvasTap(e.clientX, e.clientY);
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
      if (e.type === 'pointerup' && ws.moved && ws.isValid && ws.candidate && (ws.dx !== 0 || ws.dy !== 0)) {
        lastTapRef.current = null;
        applyNewGraph(ws.candidate, ws.snapshot);
      } else if (e.type === 'pointerup' && !ws.moved) {
        processCanvasTap(e.clientX, e.clientY);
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
      if (e.type === 'pointerup' && ws.moved && ws.isValid && ws.candidate && (ws.dx !== 0 || ws.dy !== 0)) {
        lastTapRef.current = null;
        applyNewGraph(ws.candidate, ws.snapshot);
      } else if (e.type === 'pointerup' && !ws.moved) {
        processCanvasTap(e.clientX, e.clientY);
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
          lastTapRef.current = null;
          applyNewGraph(
            rotateStandalonePartDir(session.currentGraph, session.grabbedPart.part.id),
            session.snapshot
          );
        } else if (session.grabbedPart?.kind === 'rail-block') {
          lastTapRef.current = null;
          applyNewGraph(
            toggleSegmentBlockDir(session.currentGraph, session.grabbedPart.seg.id),
            session.snapshot
          );
        } else {
          const coords = clientToGrid(e.clientX, e.clientY);
          const ep = coords
            ? findEndpointAt(session.currentGraph, coords.gx, coords.gy, 0.6)
            : null;
          if (ep) {
            const snapshotBeforeTap = {
              code: committedCheckpointRef.current.code,
              graph: cloneGraph(drawGraph),
              sig: committedCheckpointRef.current.sig,
              undoStack,
            };
            processCanvasTap(e.clientX, e.clientY, {
              endpoint: ep,
              runToggle: () => {
                const next = toggleOpenEndpoint(session.currentGraph, ep);
                applyNewGraph(next, session.snapshot);
              },
              snapshotBeforeTap,
            });
          } else {
            processCanvasTap(e.clientX, e.clientY);
          }
        }
      } else if (session.didMutate) {
        setCodeHighlight(null);
        lastTapRef.current = null;
        if (!commitGraphEditSession(session.snapshotCode, session.snapshot, session.currentGraph)) {
          setDrawGraph(session.snapshot);
          setCode(session.snapshotCode);
        }
      } else {
        setPendingCodeSync(false);
      }
    }
  };

  const handleCanvasContextMenu = (e: React.MouseEvent<HTMLCanvasElement>) => {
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
    updateClampedOffset(offset.x - e.deltaX, offset.y - e.deltaY);
  };

  // --- Stable Panel Callbacks & Render ---

  const stableToggleBugRail = useEventCallback(handleToggleBugRail);
  const stableApplyScale = useEventCallback(applyScale);
  const stableSetMapMode = useEventCallback(handleSetMapMode);
  const stableResetView = useEventCallback(() => resetView(1));
  const stableToggleTool = useEventCallback(handleToggleTool);
  const stableUndo = useEventCallback(handleUndo);
  const stableResetDraw = useEventCallback(handleResetDraw);
  const stableCodeChange = useEventCallback(handleCodeChange);
  const stableCopyCode = useEventCallback(handleCopyCode);

  const canReset =
    Boolean(code) ||
    drawGraph.segments.length > 0 ||
    (drawGraph.standaloneParts?.length || 0) > 0;

  return (
    <div className="flex flex-col h-[100dvh] bg-white text-black overflow-hidden">
      <AppHeader
        passphrase={passphrase}
        onPassphraseChange={setPassphrase}
        isPassphraseValid={isPassphraseValid}
        bugRailUnlocked={bugRailUnlocked}
        bugRailEnabled={bugRailEnabled}
        onToggleBugRail={stableToggleBugRail}
      />

      <Toolbar
        scaleLevel={scaleLevel}
        onApplyScale={stableApplyScale}
        mapMode={mapMode}
        onSetMapMode={stableSetMapMode}
        onResetView={stableResetView}
        bugRailUnlocked={bugRailUnlocked}
        bugRailEnabled={bugRailEnabled}
        onToggleBugRail={stableToggleBugRail}
        warning={warning}
        failedTiles={failedTiles}
        drawTool={drawTool}
        onToggleTool={stableToggleTool}
        undoCount={undoStack.length}
        maxUndo={MAX_UNDO}
        onUndo={stableUndo}
        canReset={canReset}
        onResetDraw={stableResetDraw}
      />

      <main className="flex-1 flex flex-col overflow-hidden bg-white">
        <div
          ref={containerRef}
          className="bg-white relative overflow-hidden flex-1 touch-none select-none"
          onWheel={handleWheel}
        >
          <canvas
            ref={baseCanvasRef}
            width={canvasSize.width}
            height={canvasSize.height}
            className={`block touch-none ${
              drawTool === 'move' ? 'cursor-grab active:cursor-grabbing' : 'cursor-crosshair'
            }`}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerEnd}
            onPointerCancel={handlePointerEnd}
            onContextMenu={handleCanvasContextMenu}
          />
          <canvas
            ref={overlayCanvasRef}
            width={canvasSize.width}
            height={canvasSize.height}
            className="pointer-events-none absolute inset-0 block"
          />

          {longPressMenu && (
            <LongPressMenu
              menu={longPressMenu}
              canvasSize={canvasSize}
              unlockedPartCount={unlockedPartCount}
              usedPrefixes={usedPrefixes}
              onUnlockMoreParts={() => setUnlockedPartCount((prev) => Math.min(26, prev + 1))}
              onSelectBranch={handleSelectMenuBranch}
              onSelectCurve={handleSelectMenuCurve}
              onSelectSegmentPart={handleSelectMenuPart}
              onSelectStandalonePartPrefix={handleSelectMenuStandalonePartPrefix}
            />
          )}
        </div>

        <CodeEditorPanel
          code={code}
          bugRailEnabled={bugRailEnabled}
          copiedCode={copiedCode}
          codeHighlight={codeHighlight}
          onCodeChange={stableCodeChange}
          onCopyCode={stableCopyCode}
          onUndo={stableUndo}
        />
      </main>

      <DisableBugRailModal
        open={showDisableBugRailConfirm}
        onCancel={() => setShowDisableBugRailConfirm(false)}
        onConfirm={confirmDisableBugRail}
      />
    </div>
  );
}
