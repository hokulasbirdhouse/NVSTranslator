import React from 'react';
import { DrawTool, MapMode, ScaleLevel } from '../types';

const CLASSIC_BTN =
  'px-2.5 py-1 text-xs border border-[#767676] rounded-[3px] whitespace-nowrap shrink-0 cursor-pointer transition-colors';
const INACTIVE_BTN = `${CLASSIC_BTN} bg-[#efefef] hover:bg-[#e2e2e2] text-black`;
const ACTIVE_BTN = `${CLASSIC_BTN} bg-[#d8e6f3] border-[#3b6e9c] text-black font-bold`;
const DISABLED_BTN = `${CLASSIC_BTN} bg-[#f5f5f5] text-[#9e9e9e] border-[#cccccc] cursor-not-allowed`;

interface ToolbarProps {
  scaleLevel: ScaleLevel;
  onApplyScale: (level: ScaleLevel) => void;
  mapMode: MapMode;
  onSetMapMode: (mode: MapMode) => void;
  onResetView: () => void;
  bugRailUnlocked: boolean;
  bugRailEnabled: boolean;
  onToggleBugRail: () => void;
  warning: string;
  failedTiles: string[];
  drawTool: DrawTool;
  onToggleTool: (tool: Exclude<DrawTool, 'move'>) => void;
  undoCount: number;
  maxUndo: number;
  onUndo: () => void;
  canReset: boolean;
  onResetDraw: () => void;
}

export const Toolbar = React.memo(function Toolbar({
  scaleLevel,
  onApplyScale,
  mapMode,
  onSetMapMode,
  onResetView,
  bugRailUnlocked,
  bugRailEnabled,
  onToggleBugRail,
  warning,
  failedTiles,
  drawTool,
  onToggleTool,
  undoCount,
  maxUndo,
  onUndo,
  canReset,
  onResetDraw,
}: ToolbarProps) {
  return (
    <div className="bg-white border-b border-[#9e9e9e] px-6 py-2.5 flex flex-col gap-2 shrink-0">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-4 text-xs">
          <div className="flex items-center gap-1.5">
            <span className="font-bold">画面サイズ:</span>
            <button
              onClick={() => {
                if (scaleLevel === 2) onApplyScale(1);
                else if (scaleLevel === 1) onApplyScale(0.5);
              }}
              disabled={scaleLevel === 0.5}
              className={scaleLevel === 0.5 ? DISABLED_BTN : INACTIVE_BTN}
            >
              縮小
            </button>
            <button
              onClick={() => {
                if (scaleLevel === 0.5) onApplyScale(1);
                else if (scaleLevel === 1) onApplyScale(2);
              }}
              disabled={scaleLevel === 2}
              className={scaleLevel === 2 ? DISABLED_BTN : INACTIVE_BTN}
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
              onClick={() => onSetMapMode('horizontal')}
              className={mapMode === 'horizontal' ? ACTIVE_BTN : INACTIVE_BTN}
            >
              →横
            </button>
            <button
              onClick={() => onSetMapMode('vertical')}
              className={mapMode === 'vertical' ? ACTIVE_BTN : INACTIVE_BTN}
            >
              ↑縦
            </button>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              onClick={onResetView}
              className={INACTIVE_BTN}
              title="表示位置を(1,1)・通常サイズにリセット"
            >
              表示リセット
            </button>
          </div>

          {bugRailUnlocked && (
            <div className="flex items-center gap-1.5">
              <button
                onClick={onToggleBugRail}
                className={bugRailEnabled ? ACTIVE_BTN : INACTIVE_BTN}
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
              `画像の読み込みに失敗 (${failedTiles.length}件): ${failedTiles.slice(0, 5).join(', ')}${
                failedTiles.length > 5 ? ' ...' : ''
              }`}
          </div>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-4 text-xs">
        <div className="flex items-center gap-1.5">
          <button
            onClick={() => onToggleTool('draw')}
            className={drawTool === 'draw' ? ACTIVE_BTN : INACTIVE_BTN}
            title="ONで描く・OFFで移動"
          >
            描く
          </button>
          <button
            onClick={() => onToggleTool('erase')}
            className={drawTool === 'erase' ? ACTIVE_BTN : INACTIVE_BTN}
            title="ONで消しゴム・OFFで移動"
          >
            消しゴム
          </button>
          <button
            onClick={() => onToggleTool('select')}
            className={drawTool === 'select' ? ACTIVE_BTN : INACTIVE_BTN}
            title="範囲を囲んで複数選択・まとめて移動（OFFで移動）"
          >
            複数選択
          </button>
          <button
            onClick={() => onToggleTool('copy')}
            className={drawTool === 'copy' ? ACTIVE_BTN : INACTIVE_BTN}
            title="レールやパーツ・選択範囲を複製（OFFで移動）"
          >
            コピー
          </button>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            onClick={onUndo}
            disabled={undoCount === 0}
            className={undoCount === 0 ? DISABLED_BTN : INACTIVE_BTN}
            title="ひとつ前に戻す（最大20回）"
          >
            一つ戻る ({undoCount}/{maxUndo})
          </button>
          <button
            onClick={onResetDraw}
            disabled={!canReset}
            className={!canReset ? DISABLED_BTN : INACTIVE_BTN}
            title="配置したレールとコードをすべて消去"
          >
            リセット
          </button>
        </div>
      </div>
    </div>
  );
});
