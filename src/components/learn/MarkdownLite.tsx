import { Fragment } from 'react';
import { parseInline, parseMarkdownLite } from '@/utils/markdownLite';

interface MarkdownLiteProps {
  text: string;
  className?: string;
}

/**
 * 轻量 Markdown 渲染（课程说明 / 取舍卡 / 逐行解读）：
 * 支持围栏代码块、行内代码与 **加粗**，其余内容原样保留换行与空白。
 */
export function MarkdownLite({ text, className = '' }: MarkdownLiteProps) {
  const blocks = parseMarkdownLite(text);
  return (
    <div className={className}>
      {blocks.map((block, bi) => {
        if (block.type === 'code') {
          return (
            <pre
              key={bi}
              className="my-2 rounded-[2px] border border-line bg-bg-surface px-3 py-2 font-mono text-[11px] leading-relaxed text-text-primary overflow-auto whitespace-pre"
            >
              {block.content}
            </pre>
          );
        }
        return (
          <Fragment key={bi}>
            {parseInline(block.content).map((tok, ti) => {
              if (tok.type === 'code') {
                return (
                  <code
                    key={ti}
                    className="px-1 py-0.5 rounded-[2px] bg-bg-surface border border-line font-mono text-[11px] text-text-primary"
                  >
                    {tok.content}
                  </code>
                );
              }
              if (tok.type === 'bold') {
                return (
                  <strong key={ti} className="font-semibold text-text-primary">
                    {tok.content}
                  </strong>
                );
              }
              return <Fragment key={ti}>{tok.content}</Fragment>;
            })}
          </Fragment>
        );
      })}
    </div>
  );
}
