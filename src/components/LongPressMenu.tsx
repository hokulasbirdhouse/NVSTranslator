import React from 'react';
import { BRANCH_MENU_ICONS, CURVE_MENU_ICONS, STRAIGHT_MENU_ICONS } from '../menuIcons';
import { Direction, LongPressMenuTarget, getBlockColor } from '../types';

export interface LongPressMenuState {
  target: LongPressMenuTarget;
  fingerX: number;
  fingerY: number;
  openedAt: number;
}

interface LongPressMenuProps {
  menu: LongPressMenuState;
  canvasSize: { width: number; height: number };
  unlockedPartCount: number;
  usedPrefixes: string[];
  onUnlockMoreParts: () => void;
  onSelectBranch: (onDir: Direction) => void;
  onSelectCurve: (curve: 'up' | 'down' | 'straight') => void;
  onSelectSegmentPart: (prefix: string) => void;
  onSelectStandalonePartPrefix: (prefix: string) => void;
}

export function LongPressMenu({
  menu,
  canvasSize,
  unlockedPartCount,
  usedPrefixes,
  onUnlockMoreParts,
  onSelectBranch,
  onSelectCurve,
  onSelectSegmentPart,
  onSelectStandalonePartPrefix,
}: LongPressMenuProps) {
  const placeAbove = menu.fingerY >= Math.min(175, canvasSize.height * 0.5);
  const left = Math.max(12, Math.min(Math.max(12, canvasSize.width - 300), menu.fingerX - 70));
  const menuPosStyle: React.CSSProperties = placeAbove
    ? {
        left: `${left}px`,
        bottom: `${Math.max(12, canvasSize.height - Math.max(12, menu.fingerY - 56))}px`,
      }
    : {
        left: `${left}px`,
        top: `${Math.min(Math.max(12, canvasSize.height - 72), menu.fingerY + 56)}px`,
      };

  const renderPartSwatches = (
    activePrefix: string | undefined,
    onSelect: (letter: string) => void,
    titleSuffix: string
  ) => (
    <div className="flex flex-wrap items-center gap-1">
      {Array.from({ length: unlockedPartCount }, (_, idx) => {
        const letter = String.fromCharCode(65 + idx);
        const previewPrefixes = Array.from(new Set([...usedPrefixes, letter]))
          .filter((p) => p !== 'N')
          .sort();
        const swatchColor = getBlockColor(letter, previewPrefixes);
        const isActive = activePrefix === letter;
        return (
          <button
            key={letter}
            type="button"
            onClick={() => onSelect(letter)}
            style={{ backgroundColor: swatchColor }}
            title={`パーツ ${letter} ${titleSuffix}`}
            className={`w-8 h-8 rounded-[3px] flex items-center justify-center text-xs font-bold text-white [text-shadow:0_1px_2px_rgba(0,0,0,0.9)] cursor-pointer border-2 transition-transform ${
              isActive ? 'border-[#facc15] scale-105' : 'border-black/40 hover:border-white'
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
          if (performance.now() - menu.openedAt < 240) return;
          onUnlockMoreParts();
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
  );

  return (
    <div
      onPointerDown={(e) => e.stopPropagation()}
      onPointerUp={(e) => e.stopPropagation()}
      style={menuPosStyle}
      className="absolute z-50 bg-black border border-[#555555] rounded-[4px] shadow-xl p-1.5 flex flex-col gap-1.5 max-w-[290px]"
    >
      {menu.target.type === 'branch' && (
        <div className="flex items-center gap-1.5">
          {menu.target.options.map((opt) => {
            const isActive =
              menu.target.type === 'branch' && opt.onDir === menu.target.currentOnDir;
            return (
              <button
                key={opt.iconKey}
                type="button"
                onClick={() => onSelectBranch(opt.onDir)}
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

      {menu.target.type === 'corner-curve' && (
        <div className="flex items-center gap-1.5">
          {menu.target.options.map((opt) => (
            <button
              key={opt.kind}
              type="button"
              onClick={() => onSelectCurve(opt.curve)}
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

      {menu.target.type === 'segment-menu' && (
        <>
          {(menu.target.curveOptions.length > 0 || menu.target.canMakeStraight) && (
            <div className="flex items-center gap-1.5">
              {menu.target.curveOptions.map((opt) => {
                const isActive =
                  menu.target.type === 'segment-menu' && menu.target.currentKind === opt.kind;
                return (
                  <button
                    key={opt.kind}
                    type="button"
                    onClick={() => onSelectCurve(opt.curve)}
                    className={`p-1 bg-black rounded-[3px] cursor-pointer transition-colors border ${
                      isActive ? 'border-[#facc15]' : 'border-[#444444] hover:border-white'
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
              {menu.target.canMakeStraight && (
                <button
                  type="button"
                  onClick={() => onSelectCurve('straight')}
                  title="直線レールに戻す"
                  className="p-1 bg-black rounded-[3px] cursor-pointer transition-colors border border-[#444444] hover:border-white"
                >
                  <img
                    src={STRAIGHT_MENU_ICONS[menu.target.straightMask || 34]}
                    alt="直線"
                    className="w-12 h-12 block [image-rendering:pixelated]"
                    draggable={false}
                  />
                </button>
              )}
            </div>
          )}

          {renderPartSwatches(menu.target.currentBlock?.prefix, onSelectSegmentPart, 'を配置')}
        </>
      )}

      {menu.target.type === 'standalone-part-menu' &&
        renderPartSwatches(menu.target.currentPrefix, onSelectStandalonePartPrefix, 'に変更')}
    </div>
  );
}
