import { describe, it, expect } from 'vitest';
import { parseInline, parseMarkdownLite } from '../markdownLite';

describe('parseMarkdownLite', () => {
  it('纯文本原样返回', () => {
    expect(parseMarkdownLite('第一行\n第二行 O(n * k)')).toEqual([
      { type: 'text', content: '第一行\n第二行 O(n * k)' },
    ]);
  });

  it('无语言标记的围栏代码块，首行是数字时不会被误当成语言', () => {
    const src = '示例输入：\n```\n4\n2 7\n```\n示例输出：\n```\n1 0\n```';
    expect(parseMarkdownLite(src)).toEqual([
      { type: 'text', content: '示例输入：' },
      { type: 'code', lang: '', content: '4\n2 7' },
      { type: 'text', content: '示例输出：' },
      { type: 'code', lang: '', content: '1 0' },
    ]);
  });

  it('带语言标记的代码块会记录 lang 并去掉标记行', () => {
    expect(parseMarkdownLite('看这里：\n```python\nprint(1)\nprint(2)\n```')).toEqual([
      { type: 'text', content: '看这里：' },
      { type: 'code', lang: 'python', content: 'print(1)\nprint(2)' },
    ]);
  });

  it('空字符串返回空数组', () => {
    expect(parseMarkdownLite('')).toEqual([]);
  });

  it('多个代码块之间的文字保留原有空行', () => {
    const src = '前\n```js\nlet a = 1;\n```\n\n后';
    expect(parseMarkdownLite(src)).toEqual([
      { type: 'text', content: '前' },
      { type: 'code', lang: 'js', content: 'let a = 1;' },
      { type: 'text', content: '\n后' },
    ]);
  });
});

describe('parseInline', () => {
  it('加粗与行内代码混合', () => {
    expect(parseInline('**需求：** 第一行读入 `n`（n >= 0）')).toEqual([
      { type: 'bold', content: '需求：' },
      { type: 'text', content: ' 第一行读入 ' },
      { type: 'code', content: 'n' },
      { type: 'text', content: '（n >= 0）' },
    ]);
  });

  it('单个 * 与未闭合的反引号按普通文本保留', () => {
    expect(parseInline('O(n * k) 和 `未闭合')).toEqual([
      { type: 'text', content: 'O(n * k) 和 `未闭合' },
    ]);
  });

  it('行内代码里的 ** 不会被当成加粗', () => {
    expect(parseInline('`x ** 2` 是平方')).toEqual([
      { type: 'code', content: 'x ** 2' },
      { type: 'text', content: ' 是平方' },
    ]);
  });

  it('支持多个加粗段', () => {
    expect(parseInline('**一** 和 **二**')).toEqual([
      { type: 'bold', content: '一' },
      { type: 'text', content: ' 和 ' },
      { type: 'bold', content: '二' },
    ]);
  });
});
