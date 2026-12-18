import React, { useState } from 'react';
import { Lock, Unlock } from 'lucide-react';

const APP_TITLE = 'NVS翻訳ツール';
const APP_DESCRIPTION = 'NVSコード、配線図の相互翻訳ツール。/v1.1.1';

const CLASSIC_BTN =
  'px-2.5 py-1 text-xs border border-[#767676] rounded-[3px] whitespace-nowrap shrink-0 cursor-pointer transition-colors';
const INACTIVE_BTN = `${CLASSIC_BTN} bg-[#efefef] hover:bg-[#e2e2e2] text-black`;
const ACTIVE_BTN = `${CLASSIC_BTN} bg-[#d8e6f3] border-[#3b6e9c] text-black font-bold`;

interface AppHeaderProps {
  passphrase: string;
  onPassphraseChange: (value: string) => void;
  isPassphraseValid: boolean;
  bugRailUnlocked: boolean;
  bugRailEnabled: boolean;
  onToggleBugRail: () => void;
}

export const AppHeader = React.memo(function AppHeader({
  passphrase,
  onPassphraseChange,
  isPassphraseValid,
  bugRailUnlocked,
  bugRailEnabled,
  onToggleBugRail,
}: AppHeaderProps) {
  const [isLockHovered, setIsLockHovered] = useState(false);
  const [isLockFocused, setIsLockFocused] = useState(false);
  const showLockPopover = isLockHovered || isLockFocused;

  return (
    <header className="bg-[#fcf4d9] px-6 py-3 shrink-0 flex items-center justify-between gap-4">
      <div className="flex items-baseline gap-4 min-w-0 flex-wrap">
        <h1 className="text-[28px] leading-tight font-bold text-black [text-shadow:2px_2px_3px_rgba(0,0,0,0.22)] shrink-0">
          {APP_TITLE}
        </h1>
        <p className="text-xs text-[#5c5548] leading-snug">{APP_DESCRIPTION}</p>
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
                onChange={(e) => onPassphraseChange(e.target.value)}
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
                    onClick={onToggleBugRail}
                    className={bugRailEnabled ? ACTIVE_BTN : INACTIVE_BTN}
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
  );
});
