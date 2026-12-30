/**
 * 轻量 Markdown 解析：只支持课程说明里实际用到的语法
 * - 围栏代码块 ```lang ... ```
 * - 行内代码 `code`
 * - 加粗 **bold**
 * 返回纯数据结构，便于测试；渲染见 components/learn/MarkdownLite.tsx。
 */

export type MarkdownBlock =
  | { type: 'text'; content: string }
  | { type: 'code'; lang: string; content: string };

export type InlineToken = { type: 'text' | 'code' | 'bold'; content: string };

const LANG_TAG = /^[A-Za-z][A-Za-z0-9_+-]*$/;

/** 按 ``` 切分为文本块与代码块（代码块去掉首尾各一个换行与可选的语言标记行） */
export function parseMarkdownLite(source: string): MarkdownBlock[] {
  const parts = source.split('```');
  const blocks: MarkdownBlock[] = [];
  parts.forEach((part, idx) => {
    if (idx % 2 === 1) {
      let body = part.replace(/^\r?\n/, '').replace(/\r?\n$/, '');
      let lang = '';
      const nl = body.indexOf('\n');
      if (nl > 0) {
        const first = body.slice(0, nl).trim();
        if (LANG_TAG.test(first)) {
          lang = first.toLowerCase();
          body = body.slice(nl + 1);
        }
      }
      blocks.push({ type: 'code', lang, content: body });
    } else {
      let text = part;
      if (idx > 0) text = text.replace(/^\r?\n/, '');
      if (idx < parts.length - 1) text = text.replace(/\r?\n$/, '');
      if (text) blocks.push({ type: 'text', content: text });
    }
  });
  return blocks;
}

/** 把一段文本按 `行内代码` 与 **加粗** 切分为若干 token */
export function parseInline(source: string): InlineToken[] {
  const tokens: InlineToken[] = [];
  const re = /`([^`\n]+)`|\*\*([^*\n]+)\*\*/g;
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(source)) !== null) {
    if (m.index > last) tokens.push({ type: 'text', content: source.slice(last, m.index) });
    if (m[1] !== undefined) {
      tokens.push({ type: 'code', content: m[1] });
    } else {
      tokens.push({ type: 'bold', content: m[2] ?? '' });
    }
    last = m.index + m[0].length;
  }
  if (last < source.length) tokens.push({ type: 'text', content: source.slice(last) });
  return tokens;
}
