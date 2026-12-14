export type CurveKind = 'ne' | 'nw' | 'se' | 'sw';

export const NORMAL_NODE_TILES: Record<number, string> = {
  1: '/assets/images/NormalNode/1.png',
  2: '/assets/images/NormalNode/2.png',
  3: '/assets/images/NormalNode/3.png',
  4: '/assets/images/NormalNode/4.png',
  5: '/assets/images/NormalNode/5.png',
  6: '/assets/images/NormalNode/6.png',
  8: '/assets/images/NormalNode/8.png',
  9: '/assets/images/NormalNode/9.png',
  10: '/assets/images/NormalNode/10.png',
  12: '/assets/images/NormalNode/12.png',
  16: '/assets/images/NormalNode/16.png',
  17: '/assets/images/NormalNode/17.png',
  18: '/assets/images/NormalNode/18.png',
  20: '/assets/images/NormalNode/20.png',
  24: '/assets/images/NormalNode/24.png',
  32: '/assets/images/NormalNode/32.png',
  33: '/assets/images/NormalNode/33.png',
  34: '/assets/images/NormalNode/34.png',
  36: '/assets/images/NormalNode/36.png',
  40: '/assets/images/NormalNode/40.png',
  41: '/assets/images/NormalNode/41.png',
  48: '/assets/images/NormalNode/48.png',
  64: '/assets/images/NormalNode/64.png',
  65: '/assets/images/NormalNode/65.png',
  66: '/assets/images/NormalNode/66.png',
  68: '/assets/images/NormalNode/68.png',
  72: '/assets/images/NormalNode/72.png',
  74: '/assets/images/NormalNode/74.png',
  80: '/assets/images/NormalNode/80.png',
  96: '/assets/images/NormalNode/96.png',
  128: '/assets/images/NormalNode/128.png',
  129: '/assets/images/NormalNode/129.png',
  130: '/assets/images/NormalNode/130.png',
  132: '/assets/images/NormalNode/132.png',
  136: '/assets/images/NormalNode/136.png',
  144: '/assets/images/NormalNode/144.png',
  146: '/assets/images/NormalNode/146.png',
  160: '/assets/images/NormalNode/160.png',
  164: '/assets/images/NormalNode/164.png',
  192: '/assets/images/NormalNode/192.png',
};

export const OPEN_END_TILES: Record<number, string> = {
  1: '/assets/images/OpenEnd/1.png',
  2: '/assets/images/OpenEnd/2.png',
  4: '/assets/images/OpenEnd/4.png',
  8: '/assets/images/OpenEnd/8.png',
  16: '/assets/images/OpenEnd/16.png',
  32: '/assets/images/OpenEnd/32.png',
  64: '/assets/images/OpenEnd/64.png',
  128: '/assets/images/OpenEnd/128.png',
};

export const EDGE_TILES: Record<number, string> = {
  17: '/assets/images/Edge/17.png',
  34: '/assets/images/Edge/34.png',
  68: '/assets/images/Edge/68.png',
  136: '/assets/images/Edge/136.png',
};

export const OFF_EDGE_TILES: Record<number, string> = {
  34: '/assets/images/OffEdge/34.png',
  136: '/assets/images/OffEdge/136.png',
};

export const OFF_NODE_TILES: Record<number, string> = {
  3: '/assets/images/OffNode/3.png',
  6: '/assets/images/OffNode/6.png',
  9: '/assets/images/OffNode/9.png',
  10: '/assets/images/OffNode/10.png',
  12: '/assets/images/OffNode/12.png',
  18: '/assets/images/OffNode/18.png',
  24: '/assets/images/OffNode/24.png',
  33: '/assets/images/OffNode/33.png',
  34: '/assets/images/OffNode/34.png',
  36: '/assets/images/OffNode/36.png',
  40: '/assets/images/OffNode/40.png',
  48: '/assets/images/OffNode/48.png',
  66: '/assets/images/OffNode/66.png',
  72: '/assets/images/OffNode/72.png',
  96: '/assets/images/OffNode/96.png',
  129: '/assets/images/OffNode/129.png',
  130: '/assets/images/OffNode/130.png',
  132: '/assets/images/OffNode/132.png',
  136: '/assets/images/OffNode/136.png',
  144: '/assets/images/OffNode/144.png',
  160: '/assets/images/OffNode/160.png',
  192: '/assets/images/OffNode/192.png',
};

export interface CurveTilePlacement {
  centerSrc: string;
  adj1: { dx: number; dy: number; src: string };
  adj2: { dx: number; dy: number; src: string };
}

export const CURVE_TILES: Record<CurveKind, CurveTilePlacement> = {
  ne: {
    centerSrc: '/assets/images/Curve/ne.png',
    adj1: { dx: 0, dy: 1, src: '/assets/images/Curve/ne-n.png' },
    adj2: { dx: 1, dy: 0, src: '/assets/images/Curve/ne-e.png' },
  },
  nw: {
    centerSrc: '/assets/images/Curve/nw.png',
    adj1: { dx: 0, dy: 1, src: '/assets/images/Curve/nw-n.png' },
    adj2: { dx: -1, dy: 0, src: '/assets/images/Curve/nw-w.png' },
  },
  se: {
    centerSrc: '/assets/images/Curve/se.png',
    adj1: { dx: 0, dy: -1, src: '/assets/images/Curve/se-s.png' },
    adj2: { dx: 1, dy: 0, src: '/assets/images/Curve/se-e.png' },
  },
  sw: {
    centerSrc: '/assets/images/Curve/sw.png',
    adj1: { dx: 0, dy: -1, src: '/assets/images/Curve/sw-s.png' },
    adj2: { dx: -1, dy: 0, src: '/assets/images/Curve/sw-w.png' },
  },
};

export const BRANCH_MASKS = new Set([41, 74, 146, 164]);

const spriteCache = new Map<string, HTMLCanvasElement>();
let loadingPromise: Promise<void> | null = null;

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

export function loadAllRailTiles(): Promise<void> {
  if (loadingPromise) return loadingPromise;

  const urls = getAllTileUrls();
  loadingPromise = Promise.all(
    urls.map(
      (url) =>
        new Promise<void>((resolve) => {
          if (spriteCache.has(url)) {
            resolve();
            return;
          }
          const img = new Image();
          img.onload = () => {
            spriteCache.set(url, normalizeTo16x16(img));
            resolve();
          };
          img.onerror = () => {
            resolve();
          };
          img.src = url;
        })
    )
  ).then(() => undefined);

  return loadingPromise;
}

export function getRailSprite(url: string): HTMLCanvasElement | undefined {
  return spriteCache.get(url);
}
