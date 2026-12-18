import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { CodeHighlightSpan } from '../nvsHighlight';

const CLASSIC_BTN =
  'px-2.5 py-1 text-xs border border-[#767676] rounded-[3px] whitespace-nowrap shrink-0 cursor-pointer transition-colors';
const INACTIVE_BTN = `${CLASSIC_BTN} bg-[#efefef] hover:bg-[#e2e2e2] text-black`;
const DISABLED_BTN = `${CLASSIC_BTN} bg-[#f5f5f5] text-[#9e9e9e] border-[#cccccc] cursor-not-allowed`;

interface CodeEditorPanelProps {
  code: string;
  bugRailEnabled: boolean;
  copiedCode: boolean;
  codeHighlight: { code: string; spans: CodeHighlightSpan[] } | null;
  onCodeChange: (nextCode: string) => void;
  onCopyCode: () => void;
  onUndo: () => void;
}

export const CodeEditorPanel = React.memo(function CodeEditorPanel({
  code,
  bugRailEnabled,
  copiedCode,
  codeHighlight,
  onCodeChange,
  onCopyCode,
  onUndo,
}: CodeEditorPanelProps) {
  const [textareaScrollTop, setTextareaScrollTop] = useState(0);
  const [textareaInnerWidth, setTextareaInnerWidth] = useState(0);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const firstHighlightMarkRef = useRef<HTMLElement | null>(null);

  useLayoutEffect(() => {
    const ta = textareaRef.current;
    if (!ta) return;
    if (ta.clientWidth !== textareaInnerWidth) {
      setTextareaInnerWidth(ta.clientWidth);
    }
    if (ta.scrollTop !== textareaScrollTop) {
      setTextareaScrollTop(ta.scrollTop);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [code, codeHighlight]);

  useEffect(() => {
    const ta = textareaRef.current;
    if (!ta) return;
    const ro = new ResizeObserver(() => {
      setTextareaInnerWidth(ta.clientWidth);
    });
    ro.observe(ta);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    const ta = textareaRef.current;
    const mark = firstHighlightMarkRef.current;
    if (!ta || !mark || !codeHighlight || codeHighlight.spans.length === 0) return;
    const markTop = mark.offsetTop;
    const markBottom = markTop + mark.offsetHeight;
    const viewTop = ta.scrollTop;
    const viewH = ta.clientHeight;
    if (markTop < viewTop + 4 || markBottom > viewTop + viewH - 4) {
      const nextScroll = Math.max(0, markTop - viewH / 2 + mark.offsetHeight / 2);
      ta.scrollTop = nextScroll;
      setTextareaScrollTop(ta.scrollTop);
    }
  }, [codeHighlight, textareaInnerWidth]);

  const renderBackdropContent = () => {
    if (!codeHighlight || codeHighlight.code !== code || codeHighlight.spans.length === 0) {
      return code ? `${code} ` : null;
    }
    const sorted = [...codeHighlight.spans].sort((a, b) => a.start - b.start);
    const nodes: React.ReactNode[] = [];
    let cursor = 0;
    let isFirstMark = true;

    for (const sp of sorted) {
      const s = Math.max(cursor, sp.start);
      const e = Math.max(s, Math.min(code.length, sp.end));
      if (s > cursor) {
        nodes.push(<span key={`t_${cursor}`}>{code.slice(cursor, s)}</span>);
      }
      if (e > s) {
        const attachRef = isFirstMark;
        isFirstMark = false;
        nodes.push(
          <mark
            key={`m_${s}_${e}`}
            ref={attachRef ? firstHighlightMarkRef : undefined}
            className="bg-[#fef08a] text-transparent rounded-[2px]"
          >
            {code.slice(s, e)}
          </mark>
        );
      }
      cursor = e;
    }
    if (cursor < code.length) {
      nodes.push(<span key={`t_${cursor}`}>{code.slice(cursor)}</span>);
    }
    nodes.push(<span key="t_end"> </span>);
    return nodes;
  };

  return (
    <div className="shrink-0 bg-white border-t border-[#9e9e9e] flex flex-col">
      <div className="px-6 py-1.5 border-b border-[#d4d4d4] flex flex-wrap items-center justify-between gap-2 bg-white">
        <div className="flex flex-wrap items-baseline gap-3">
          <h2 className="text-sm font-bold text-black">NVSコード</h2>
          <span className="text-xs text-[#333333]">
            {bugRailEnabled
              ? 'パーツ配置はレール長押し・分岐はY字長押し / * 開放端 / ^ _ 曲線 / b[...] 分岐 / []^n 反復 / e,w,s,n,ne,nw,se,sw 半マス線・消去'
              : 'パーツ配置はレール長押し・分岐はY字長押し / * 開放端 / ^ _ 曲線 / b[...] 分岐 / []^n 反復'}
          </span>
        </div>
        <button
          onClick={onCopyCode}
          disabled={!code}
          className={!code ? DISABLED_BTN : INACTIVE_BTN}
        >
          {copiedCode ? 'コピー済み' : 'コピー'}
        </button>
      </div>
      <div className="relative h-[46px] bg-white overflow-hidden">
        <div
          aria-hidden="true"
          className="absolute inset-0 overflow-hidden pointer-events-none select-none z-0"
        >
          <div
            style={{
              transform: `translateY(${-textareaScrollTop}px)`,
              width: textareaInnerWidth ? `${textareaInnerWidth}px` : '100%',
            }}
            className="px-6 py-2 font-mono text-sm leading-snug whitespace-pre-wrap break-words text-transparent"
          >
            {renderBackdropContent()}
          </div>
        </div>
        <textarea
          ref={textareaRef}
          value={code}
          onChange={(e) => onCodeChange(e.target.value)}
          onScroll={(e) => setTextareaScrollTop(e.currentTarget.scrollTop)}
          onKeyDown={(e) => {
            if (
              (e.ctrlKey || e.metaKey) &&
              !e.shiftKey &&
              !e.altKey &&
              e.key.toLowerCase() === 'z'
            ) {
              e.preventDefault();
              onUndo();
            }
          }}
          spellCheck={false}
          className="relative z-10 w-full h-full px-6 py-2 font-mono text-sm resize-none focus:outline-none leading-snug overflow-y-auto bg-transparent text-black"
          placeholder="方眼をなぞるか、NVSコードを入力してください... (例: /(0,0)(2,0)(2,2)*)"
        />
      </div>
    </div>
  );
});
