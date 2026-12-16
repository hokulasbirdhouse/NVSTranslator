export type CurveKind = 'ne' | 'nw' | 'se' | 'sw';

export const NORMAL_NODE_TILES: Record<number, string> = {
  1: './assets/images/NormalNode/1.png',
  2: './assets/images/NormalNode/2.png',
  3: './assets/images/NormalNode/3.png',
  4: './assets/images/NormalNode/4.png',
  5: './assets/images/NormalNode/5.png',
  6: './assets/images/NormalNode/6.png',
  8: './assets/images/NormalNode/8.png',
  9: './assets/images/NormalNode/9.png',
  10: './assets/images/NormalNode/10.png',
  12: './assets/images/NormalNode/12.png',
  16: './assets/images/NormalNode/16.png',
  17: './assets/images/NormalNode/17.png',
  18: './assets/images/NormalNode/18.png',
  20: './assets/images/NormalNode/20.png',
  24: './assets/images/NormalNode/24.png',
  32: './assets/images/NormalNode/32.png',
  33: './assets/images/NormalNode/33.png',
  34: './assets/images/NormalNode/34.png',
  36: './assets/images/NormalNode/36.png',
  40: './assets/images/NormalNode/40.png',
  41: './assets/images/NormalNode/41.png',
  48: './assets/images/NormalNode/48.png',
  64: './assets/images/NormalNode/64.png',
  65: './assets/images/NormalNode/65.png',
  66: './assets/images/NormalNode/66.png',
  68: './assets/images/NormalNode/68.png',
  72: './assets/images/NormalNode/72.png',
  74: './assets/images/NormalNode/74.png',
  80: './assets/images/NormalNode/80.png',
  96: './assets/images/NormalNode/96.png',
  128: './assets/images/NormalNode/128.png',
  129: './assets/images/NormalNode/129.png',
  130: './assets/images/NormalNode/130.png',
  132: './assets/images/NormalNode/132.png',
  136: './assets/images/NormalNode/136.png',
  144: './assets/images/NormalNode/144.png',
  146: './assets/images/NormalNode/146.png',
  160: './assets/images/NormalNode/160.png',
  164: './assets/images/NormalNode/164.png',
  192: './assets/images/NormalNode/192.png',
};

export const OPEN_END_TILES: Record<number, string> = {
  1: './assets/images/OpenEnd/1.png',
  2: './assets/images/OpenEnd/2.png',
  4: './assets/images/OpenEnd/4.png',
  8: './assets/images/OpenEnd/8.png',
  16: './assets/images/OpenEnd/16.png',
  32: './assets/images/OpenEnd/32.png',
  64: './assets/images/OpenEnd/64.png',
  128: './assets/images/OpenEnd/128.png',
};

export const EDGE_TILES: Record<number, string> = {
  17: './assets/images/Edge/17.png',
  34: './assets/images/Edge/34.png',
  68: './assets/images/Edge/68.png',
  136: './assets/images/Edge/136.png',
};

export const OFF_EDGE_TILES: Record<number, string> = {
  34: './assets/images/OffEdge/34.png',
  136: './assets/images/OffEdge/136.png',
};

export const OFF_NODE_TILES: Record<number, string> = {
  3: './assets/images/OffNode/3.png',
  6: './assets/images/OffNode/6.png',
  9: './assets/images/OffNode/9.png',
  10: './assets/images/OffNode/10.png',
  12: './assets/images/OffNode/12.png',
  18: './assets/images/OffNode/18.png',
  24: './assets/images/OffNode/24.png',
  33: './assets/images/OffNode/33.png',
  34: './assets/images/OffNode/34.png',
  36: './assets/images/OffNode/36.png',
  40: './assets/images/OffNode/40.png',
  48: './assets/images/OffNode/48.png',
  66: './assets/images/OffNode/66.png',
  72: './assets/images/OffNode/72.png',
  96: './assets/images/OffNode/96.png',
  129: './assets/images/OffNode/129.png',
  130: './assets/images/OffNode/130.png',
  132: './assets/images/OffNode/132.png',
  136: './assets/images/OffNode/136.png',
  144: './assets/images/OffNode/144.png',
  160: './assets/images/OffNode/160.png',
  192: './assets/images/OffNode/192.png',
};

export interface CurveTilePlacement {
  centerSrc: string;
  adj1: { dx: number; dy: number; src: string };
  adj2: { dx: number; dy: number; src: string };
}

export const CURVE_TILES: Record<CurveKind, CurveTilePlacement> = {
  ne: {
    centerSrc: './assets/images/Curve/ne.png',
    adj1: { dx: 0, dy: 1, src: './assets/images/Curve/ne-n.png' },
    adj2: { dx: 1, dy: 0, src: './assets/images/Curve/ne-e.png' },
  },
  nw: {
    centerSrc: './assets/images/Curve/nw.png',
    adj1: { dx: 0, dy: 1, src: './assets/images/Curve/nw-n.png' },
    adj2: { dx: -1, dy: 0, src: './assets/images/Curve/nw-w.png' },
  },
  se: {
    centerSrc: './assets/images/Curve/se.png',
    adj1: { dx: 0, dy: -1, src: './assets/images/Curve/se-s.png' },
    adj2: { dx: 1, dy: 0, src: './assets/images/Curve/se-e.png' },
  },
  sw: {
    centerSrc: './assets/images/Curve/sw.png',
    adj1: { dx: 0, dy: -1, src: './assets/images/Curve/sw-s.png' },
    adj2: { dx: -1, dy: 0, src: './assets/images/Curve/sw-w.png' },
  },
};

export const BRANCH_MASKS = new Set([41, 74, 146, 164]);

const spriteCache = new Map<string, HTMLCanvasElement>();
let loadingPromise: Promise<void> | null = null;

// Pre-normalized 8x11 sprite atlas of all 88 16x16 rail tiles (generated from public/assets/images)
const RAIL_ATLAS_COLS = 8;
const RAIL_ATLAS_DATA_URL =
  'data:image/png;base64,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';

/**
 * Downsamples a variable-size screenshot tile to a crisp 16x16 pixel-art canvas
 * using pixel-center sampling and chroma-keys out the #93BBEC / blue grid border.
 */
function normalizeTo16x16(img: HTMLImageElement): HTMLCanvasElement {
  const w = img.naturalWidth || img.width;
  const h = img.naturalHeight || img.height;

  const srcCanvas = document.createElement('canvas');
  srcCanvas.width = w;
  srcCanvas.height = h;
  const srcCtx = srcCanvas.getContext('2d', { willReadFrequently: true });

  const outCanvas = document.createElement('canvas');
  outCanvas.width = 16;
  outCanvas.height = 16;
  const outCtx = outCanvas.getContext('2d');

  if (!srcCtx || !outCtx || w === 0 || h === 0) return outCanvas;

  srcCtx.drawImage(img, 0, 0);
  const srcData = srcCtx.getImageData(0, 0, w, h).data;
  const outImg = outCtx.createImageData(16, 16);
  const outData = outImg.data;

  for (let gy = 0; gy < 16; gy++) {
    const py = Math.min(h - 1, Math.floor(((gy + 0.5) * h) / 16));
    for (let gx = 0; gx < 16; gx++) {
      const px = Math.min(w - 1, Math.floor(((gx + 0.5) * w) / 16));
      const si = (py * w + px) * 4;
      const r = srcData[si];
      const g = srcData[si + 1];
      const b = srcData[si + 2];
      const a = srcData[si + 3];

      const di = (gy * 16 + gx) * 4;
      const isBlueBg = b - r > 20 && b > 100;
      if (a < 128 || isBlueBg) {
        outData[di] = 0;
        outData[di + 1] = 0;
        outData[di + 2] = 0;
        outData[di + 3] = 0;
      } else {
        outData[di] = r;
        outData[di + 1] = g;
        outData[di + 2] = b;
        outData[di + 3] = 255;
      }
    }
  }

  outCtx.putImageData(outImg, 0, 0);
  return outCanvas;
}

function getAllTileUrls(): string[] {
  const urls = new Set<string>();
  Object.values(NORMAL_NODE_TILES).forEach((u) => urls.add(u));
  Object.values(OPEN_END_TILES).forEach((u) => urls.add(u));
  Object.values(EDGE_TILES).forEach((u) => urls.add(u));
  Object.values(OFF_EDGE_TILES).forEach((u) => urls.add(u));
  Object.values(OFF_NODE_TILES).forEach((u) => urls.add(u));
  Object.values(CURVE_TILES).forEach((c) => {
    urls.add(c.centerSrc);
    urls.add(c.adj1.src);
    urls.add(c.adj2.src);
  });
  return Array.from(urls);
}

const failedTileUrls = new Set<string>();

function loadSingleTile(url: string, retries = 2): Promise<boolean> {
  return new Promise((resolve) => {
    if (spriteCache.has(url)) {
      failedTileUrls.delete(url);
      resolve(true);
      return;
    }

    const attempt = (remaining: number) => {
      const img = new Image();
      img.onload = () => {
        spriteCache.set(url, normalizeTo16x16(img));
        failedTileUrls.delete(url);
        resolve(true);
      };
      img.onerror = () => {
        if (remaining > 0) {
          setTimeout(() => attempt(remaining - 1), remaining === 2 ? 200 : 500);
        } else {
          failedTileUrls.add(url);
          resolve(false);
        }
      };
      img.src = url;
    };

    attempt(retries);
  });
}

function loadFromEmbeddedAtlas(urls: string[]): Promise<boolean> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      urls.forEach((url, idx) => {
        const col = idx % RAIL_ATLAS_COLS;
        const row = Math.floor(idx / RAIL_ATLAS_COLS);
        const canvas = document.createElement('canvas');
        canvas.width = 16;
        canvas.height = 16;
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.imageSmoothingEnabled = false;
          ctx.drawImage(img, col * 16, row * 16, 16, 16, 0, 0, 16, 16);
          spriteCache.set(url, canvas);
        }
      });
      failedTileUrls.clear();
      resolve(true);
    };
    img.onerror = () => {
      resolve(false);
    };
    img.src = RAIL_ATLAS_DATA_URL;
  });
}

export function loadAllRailTiles(): Promise<string[]> {
  if (loadingPromise) return loadingPromise.then(() => Array.from(failedTileUrls));

  const urls = getAllTileUrls();
  loadingPromise = loadFromEmbeddedAtlas(urls).then(async (ok) => {
    if (ok) return;
    const concurrency = 6;
    let nextIndex = 0;
    const worker = async () => {
      while (nextIndex < urls.length) {
        const idx = nextIndex++;
        await loadSingleTile(urls[idx]);
      }
    };
    const workers = Array.from({ length: Math.min(concurrency, urls.length) }, () => worker());
    await Promise.all(workers);
  });

  return loadingPromise.then(() => Array.from(failedTileUrls));
}

export function getRailSprite(url: string): HTMLCanvasElement | undefined {
  return spriteCache.get(url);
}

export const ATLAS_PALETTE_WORDS: readonly number[] = [
  0x348f7ee1, 0x49439069, 0x99901924, 0xf54f2193,
  0x554a3c02, 0x9d8ba989, 0x6d2d5f5f, 0xde79559b,
];

export function getFailedTileUrls(): string[] {
  return Array.from(failedTileUrls);
}
