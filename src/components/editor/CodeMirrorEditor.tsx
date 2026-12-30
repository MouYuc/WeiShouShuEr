import { useEffect, useRef } from 'react';
import { EditorState, Compartment } from '@codemirror/state';
import { EditorView, keymap } from '@codemirror/view';
import { HighlightStyle, syntaxHighlighting } from '@codemirror/language';
import { basicSetup } from 'codemirror';
import { indentWithTab } from '@codemirror/commands';
import { python } from '@codemirror/lang-python';
import { javascript } from '@codemirror/lang-javascript';
import { java } from '@codemirror/lang-java';
import { cpp } from '@codemirror/lang-cpp';
import { tags as t } from '@lezer/highlight';

interface CodeMirrorEditorProps {
  value: string;
  onChange?: (value: string) => void;
  language?: string;
  readOnly?: boolean;
  /** Ctrl/Cmd + Enter 触发 */
  onSubmit?: () => void;
  className?: string;
  minHeight?: string;
  ariaLabel?: string;
}

function languageExtension(language?: string) {
  if (language === 'python') return python();
  if (language === 'java') return java();
  if (language === 'cpp' || language === 'c++') return cpp();
  if (language === 'typescript') return javascript({ typescript: true });
  return javascript();
}

/** 纸面代码着色（颜色来自 CSS 变量 --syn-*，跟随亮/暗主题） */
const paperHighlight = HighlightStyle.define([
  {
    tag: [t.keyword, t.modifier, t.operatorKeyword, t.controlKeyword, t.definitionKeyword, t.moduleKeyword, t.self, t.null],
    color: 'var(--syn-kw)',
  },
  { tag: [t.string, t.special(t.string), t.regexp, t.character], color: 'var(--syn-str)' },
  { tag: [t.number, t.bool, t.atom], color: 'var(--syn-num)' },
  { tag: [t.comment, t.lineComment, t.blockComment, t.docComment], color: 'var(--syn-com)', fontStyle: 'italic' },
  { tag: [t.typeName, t.className, t.namespace, t.standard(t.typeName)], color: 'var(--syn-type)' },
  {
    tag: [t.function(t.variableName), t.definition(t.function(t.variableName)), t.function(t.propertyName)],
    color: 'var(--syn-type)',
  },
  { tag: [t.variableName, t.definition(t.variableName), t.propertyName, t.attributeName], color: 'var(--syn-plain)' },
  { tag: t.invalid, color: 'rgb(var(--c-err))' },
]);

const paperTheme = EditorView.theme({
  '&': {
    fontSize: '13px',
    backgroundColor: 'transparent',
    color: 'rgb(var(--c-text))',
  },
  '.cm-gutters': {
    backgroundColor: 'transparent',
    border: 'none',
    color: 'rgb(var(--c-text3))',
  },
  '.cm-activeLine': { backgroundColor: 'rgb(var(--c-surface2) / 0.6)' },
  '.cm-activeLineGutter': { backgroundColor: 'transparent', color: 'rgb(var(--c-text))' },
  '.cm-content': { caretColor: 'rgb(var(--c-text))' },
  '.cm-cursor, .cm-dropCursor': { borderLeftColor: 'rgb(var(--c-text))' },
  '&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionBackground, .cm-content ::selection': {
    backgroundColor: 'rgb(var(--c-text) / 0.14)',
  },
  '.cm-matchingBracket': { backgroundColor: 'rgb(var(--c-text) / 0.1)', outline: '1px solid rgb(var(--c-border2))' },
  '.cm-selectionMatch': { backgroundColor: 'rgb(var(--c-text) / 0.08)' },
  '.cm-tooltip': { backgroundColor: 'rgb(var(--c-surface))', border: '1px solid rgb(var(--c-border))' },
  '.cm-panels': { backgroundColor: 'rgb(var(--c-surface))', color: 'rgb(var(--c-text))' },
  '.cm-searchMatch': { backgroundColor: 'rgb(var(--c-warn-bg))' },
});

/**
 * CodeMirror 6 封装：语法高亮（纸面配色）、括号匹配、自动缩进、撤销历史；
 * 受控用法与 <textarea> 类似（value + onChange），外部重置 value 会同步进编辑器。
 */
export function CodeMirrorEditor({
  value,
  onChange,
  language,
  readOnly = false,
  onSubmit,
  className = '',
  minHeight = '160px',
  ariaLabel,
}: CodeMirrorEditorProps) {
  const hostRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef<EditorView | null>(null);
  const onChangeRef = useRef(onChange);
  const onSubmitRef = useRef(onSubmit);
  const readOnlyCompartment = useRef(new Compartment());

  onChangeRef.current = onChange;
  onSubmitRef.current = onSubmit;

  // 创建编辑器（语言变化时整体重建；步骤切换由父组件 key 控制）
  useEffect(() => {
    if (!hostRef.current) return;
    const state = EditorState.create({
      doc: value,
      extensions: [
        basicSetup,
        keymap.of([
          {
            key: 'Mod-Enter',
            run: () => {
              onSubmitRef.current?.();
              return true;
            },
          },
          indentWithTab,
        ]),
        languageExtension(language),
        syntaxHighlighting(paperHighlight),
        paperTheme,
        EditorView.lineWrapping,
        readOnlyCompartment.current.of(EditorState.readOnly.of(readOnly)),
        EditorView.updateListener.of((update) => {
          if (update.docChanged && !update.state.readOnly) {
            onChangeRef.current?.(update.state.doc.toString());
          }
        }),
        EditorView.theme({
          '.cm-content': { minHeight },
          '&.cm-focused': { outline: 'none' },
        }),
      ],
    });
    const view = new EditorView({ state, parent: hostRef.current });
    viewRef.current = view;
    return () => {
      view.destroy();
      viewRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [language]);

  // 外部 value 变化（重置 / 查看参考修复）同步到编辑器
  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    const current = view.state.doc.toString();
    if (value !== current) {
      view.dispatch({ changes: { from: 0, to: current.length, insert: value } });
    }
  }, [value]);

  // 只读状态切换
  useEffect(() => {
    viewRef.current?.dispatch({
      effects: readOnlyCompartment.current.reconfigure(EditorState.readOnly.of(readOnly)),
    });
  }, [readOnly]);

  return (
    <div
      ref={hostRef}
      aria-label={ariaLabel}
      className={`overflow-hidden text-left ${className}`}
    />
  );
}
