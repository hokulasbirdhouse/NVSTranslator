import React from 'react';

const INACTIVE_BTN =
  'px-2.5 py-1 text-xs border border-[#767676] rounded-[3px] whitespace-nowrap shrink-0 cursor-pointer transition-colors bg-[#efefef] hover:bg-[#e2e2e2] text-black';

interface DisableBugRailModalProps {
  open: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}

export function DisableBugRailModal({ open, onCancel, onConfirm }: DisableBugRailModalProps) {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4"
      onClick={onCancel}
    >
      <div
        className="bg-white border border-[#767676] rounded-[3px] shadow-lg max-w-sm w-full p-4 text-xs text-black"
        onClick={(e) => e.stopPropagation()}
      >
        <p className="leading-relaxed mb-4">
          バグレールをOFFにするとバグを利用して配置したパーツが消えます。本当にOFFにしますか？
        </p>
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onCancel} className={INACTIVE_BTN}>
            キャンセル
          </button>
          <button
            type="button"
            onClick={onConfirm}
            className="px-2.5 py-1 text-xs border border-red-700 bg-red-600 hover:bg-red-700 text-white font-bold rounded-[3px] whitespace-nowrap shrink-0 cursor-pointer transition-colors"
          >
            OFFにする
          </button>
        </div>
      </div>
    </div>
  );
}
