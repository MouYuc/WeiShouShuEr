import { useEffect, useRef, useState } from 'react';
import Keyboard from 'react-simple-keyboard';
import 'react-simple-keyboard/build/css/index.css';

export interface KeyStrokeInfo {
  /** 实际字符：'\n' Enter、'\t' Tab、'\b' Backspace、' ' 空格 */
  char: string;
  correct: boolean;
  seq: number;
}

interface VirtualKeyboardProps {
  /** 下一个待输入字符 */
  nextChar: string;
  /** 最近一次真实击键（用于正确/错误闪烁反馈） */
  lastInput?: KeyStrokeInfo | null;
  /** 全宽布局：精简顶行（图例由外部左右侧板承担） */
  wide?: boolean;
}

// 符号 → (主键, 是否需要 Shift)
const SHIFT_MAP: Record<string, string> = {
  '~': '`', '!': '1', '@': '2', '#': '3', '$': '4', '%': '5',
  '^': '6', '&': '7', '*': '8', '(': '9', ')': '0',
  '_': '-', '+': '=', '{': '[', '}': ']', '|': '\\',
  ':': ';', '"': "'", '<': ',', '>': '.', '?': '/',
};

function shiftNeeded(ch: string): boolean {
  if (!ch) return false;
  if (/[a-z]/.test(ch)) return false;
  if (/[A-Z]/.test(ch)) return true;
  return Boolean(SHIFT_MAP[ch]);
}

/** 字符 → 当前布局下的按钮名 */
function toButton(ch: string, isShiftLayout: boolean): string {
  if (!ch) return '';
  if (ch === '\n') return '{enter}';
  if (ch === ' ') return '{space}';
  if (ch === '\t') return '{tab}';
  if (ch === '\b') return '{bksp}';
  if (/[a-zA-Z0-9]/.test(ch)) return isShiftLayout ? ch.toUpperCase() : ch.toLowerCase();
  return isShiftLayout ? ch : (SHIFT_MAP[ch] ?? ch);
}

// 指法分区（建议手指）
const FINGER_ZONES: [string, string[]][] = [
  ['左手小指', ['`', '1', 'q', 'a', 'z']],
  ['左手无名指', ['2', 'w', 's', 'x']],
  ['左手中指', ['3', 'e', 'd', 'c']],
  ['左手食指', ['4', '5', 'r', 't', 'f', 'g', 'v', 'b']],
  ['右手食指', ['6', '7', 'y', 'u', 'h', 'j', 'n', 'm']],
  ['右手中指', ['8', 'i', 'k', ',']],
  ['右手无名指', ['9', 'o', 'l', '.']],
  ['右手小指', ['0', '-', '=', 'p', '[', ']', '\\', ';', "'", '/']],
];

function fingerFor(key: string): string {
  if (key === 'space') return '双手拇指';
  for (const [finger, keys] of FINGER_ZONES) {
    if (keys.includes(key)) return finger;
  }
  return '—';
}

const LAYOUT = {
  default: [
    '{escape} 1 2 3 4 5 6 7 8 9 0 - = {bksp}',
    '{tab} q w e r t y u i o p [ ] \\',
    '{lock} a s d f g h j k l ; \' {enter}',
    '{shift} z x c v b n m , . / {shift}',
    '{ctrl} {win} {alt} {space} {alt} {fn} {menu} {ctrl}',
  ],
  shift: [
    '{escape} ! @ # $ % ^ & * ( ) _ + {bksp}',
    '{tab} Q W E R T Y U I O P { } |',
    '{lock} A S D F G H J K L : " {enter}',
    '{shift} Z X C V B N M < > ? {shift}',
    '{ctrl} {win} {alt} {space} {alt} {fn} {menu} {ctrl}',
  ],
};

// 键帽显示：字母统一大写，按钮名保持小写以便匹配
const UPPERCASE_DISPLAY = Object.fromEntries(
  'qwertyuiopasdfghjklzxcvbnm'.split('').map((k) => [k, k.toUpperCase()]),
);

const DISPLAY = {
  ...UPPERCASE_DISPLAY,
  '{escape}': 'Esc',
  '{bksp}': 'Bksp',
  '{tab}': 'Tab',
  '{lock}': 'Caps',
  '{enter}': 'Enter',
  '{shift}': 'Shift',
  '{ctrl}': 'Ctrl',
  '{win}': 'Win',
  '{alt}': 'Alt',
  '{fn}': 'Fn',
  '{menu}': '<svg viewBox="0 0 24 24" width="11" height="11" style="stroke:currentColor;fill:none;stroke-width:2.5;stroke-linecap:round"><path d="M4 7h16M4 12h16M4 17h16"/></svg>',
  '{space}': 'Space',
};

const COMMAND_BUTTONS = ['{enter}', '{tab}', '{bksp}', '{lock}', '{shift}', '{ctrl}', '{alt}', '{win}', '{fn}', '{menu}'];

/** 标准指法 home row：常驻淡绿分区，含 shift 布局的对应按钮名 */
const HOME_ROW_BUTTONS = 'a s d f j k l ; A S D F J K L :';

/** 键帽配色（CSS 变量皮肤）：纸面（默认） / 奶油 / 墨黑 */
const KEYBOARD_SKINS = [
  { id: 'paper', label: '纸面', class: '' },
  { id: 'cream', label: '奶油', class: ' cs-skin-cream' },
  { id: 'ink', label: '墨黑', class: ' cs-skin-ink' },
] as const;

type KeyboardSkinId = (typeof KEYBOARD_SKINS)[number]['id'];

function loadSkin(): KeyboardSkinId {
  try {
    const saved = localStorage.getItem('weishoushuer-kb-skin');
    if (saved === 'deep') return 'paper';
    if (saved === 'cyber') return 'ink';
    return KEYBOARD_SKINS.some((s) => s.id === saved) ? (saved as KeyboardSkinId) : 'paper';
  } catch {
    return 'paper';
  }
}

/**
 * 虚拟键盘（react-simple-keyboard 骨架 + 纸面皮肤）
 * - 当前应按键：反白（墨底纸字）+ 轻微上浮
 * - 正确输入：绿框短闪；错误输入：红框 + shake
 * - 物理键盘按下时虚拟键同步下沉（physicalKeyboardHighlight）
 */
export function VirtualKeyboard({ nextChar, lastInput, wide = false }: VirtualKeyboardProps) {
  const [view, setView] = useState<'keyboard' | 'fingers'>('keyboard');
  const [hidden, setHidden] = useState(false);
  const [flash, setFlash] = useState<{ button: string; ok: boolean } | null>(null);
  const [skin, setSkin] = useState<KeyboardSkinId>(loadSkin);

  const cycleSkin = () => {
    const idx = KEYBOARD_SKINS.findIndex((s) => s.id === skin);
    const next = KEYBOARD_SKINS[(idx + 1) % KEYBOARD_SKINS.length];
    setSkin(next.id);
    try {
      localStorage.setItem('weishoushuer-kb-skin', next.id);
    } catch {
      /* ignore */
    }
  };
  const skinClass = KEYBOARD_SKINS.find((s) => s.id === skin)?.class ?? '';
  const skinLabel = KEYBOARD_SKINS.find((s) => s.id === skin)?.label ?? '纸面';

  const needShift = shiftNeeded(nextChar);
  const layoutName = needShift ? 'shift' : 'default';
  const nextButton = toButton(nextChar, needShift);
  const baseKey = nextChar ? nextChar.toLowerCase() : '';
  const finger = nextChar
    ? fingerFor(nextChar === ' ' ? 'space' : baseKey === "'" || baseKey === '\\' ? baseKey : baseKey)
    : '';

  // 正确 / 错误闪烁（短反馈后自动恢复）
  const lastSeqRef = useRef(0);
  useEffect(() => {
    if (!lastInput || lastInput.seq === lastSeqRef.current) return;
    lastSeqRef.current = lastInput.seq;
    setFlash({ button: toButton(lastInput.char, needShift), ok: lastInput.correct });
    const t = setTimeout(() => setFlash(null), 260);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lastInput?.seq]);

  const buttonTheme: { class: string; buttons: string }[] = [];
  const nextButtons = [nextButton];
  if (needShift) nextButtons.push('{shift}');
  if (nextButton) buttonTheme.push({ class: 'cs-next', buttons: nextButtons.join(' ') });
  if (flash) {
    buttonTheme.push({ class: flash.ok ? 'cs-ok' : 'cs-err', buttons: flash.button });
  }
  buttonTheme.push({ class: 'cs-command', buttons: COMMAND_BUTTONS.join(' ') });
  buttonTheme.push({ class: 'cs-home', buttons: HOME_ROW_BUTTONS });

  const keyboardTheme = `hg-theme-default cs-keyboard${skinClass}`;

  if (hidden) {
    return (
      <div className="flex items-center justify-between px-4 py-1.5 border-t border-line bg-bg-panel">
        <span className="font-mono text-[10.5px] text-text-muted">键盘反馈已收起</span>
        <button
          onClick={() => setHidden(false)}
          className="text-[11px] text-text-primary underline underline-offset-2"
        >
          展开键盘视图
        </button>
      </div>
    );
  }

  const displayCharLabel =
    nextChar === ' ' ? '␣' : nextChar === '\n' ? '⏎' : nextChar === '\t' ? '⇥' : nextChar.toUpperCase();

  const segBtn = (active: boolean) =>
    `px-2.5 py-1 text-[10.5px] leading-none transition-colors border-l border-line-strong first:border-l-0 ${
      active ? 'bg-text-primary text-bg-app' : 'text-text-secondary hover:text-text-primary'
    }`;

  const viewToggles = (
    <div className="inline-flex items-center border border-line-strong rounded-[2px] overflow-hidden bg-bg-panel flex-shrink-0">
      <button onClick={() => setView('keyboard')} className={segBtn(view === 'keyboard')}>
        键盘视图
      </button>
      <button onClick={() => setView('fingers')} className={segBtn(view === 'fingers')}>
        指法提示
      </button>
      {!wide && (
        <button
          onClick={() => setHidden(true)}
          className="px-2.5 py-1 text-[10.5px] leading-none text-text-muted border-l border-line-strong hover:text-text-primary transition-colors"
        >
          收起
        </button>
      )}
    </div>
  );

  // 全宽模式：精简顶行，图例由外部左右侧板承担
  if (wide) {
    return (
      <div className="px-4 py-2.5 select-none min-w-0">
        <div className="flex items-center justify-between gap-3 mb-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              onClick={cycleSkin}
              title="切换键帽配色"
              className="cs-tag cs-tag-dim transition-colors hover:border-text-primary hover:text-text-primary flex-shrink-0"
            >
              键帽 · {skinLabel}
            </button>
            <span className="lbl flex-shrink-0">当前按键</span>
            <span className={`cs-keycap-preview ${nextChar ? 'cs-next' : ''} inline-flex items-center justify-center flex-shrink-0`}>
              {displayCharLabel || '·'}
            </span>
            {nextChar && (
              <span className="hidden lg:inline text-[11px] text-text-muted truncate">
                建议使用：<span className="text-text-primary font-medium">{finger}</span>
              </span>
            )}
          </div>
          {viewToggles}
        </div>

        {view === 'keyboard' ? (
          <Keyboard
            baseClass="cs-keyboard"
            theme={keyboardTheme}
            layout={LAYOUT}
            display={DISPLAY}
            layoutName={layoutName}
            buttonTheme={buttonTheme}
            physicalKeyboardHighlight
            physicalKeyboardHighlightPress
            disableButtonHold
          />
        ) : (
          <div className="grid grid-cols-2 md:grid-cols-3 gap-x-4 gap-y-1.5 py-1">
            {FINGER_ZONES.map(([zone, keys]) => (
              <div key={zone} className="flex items-center gap-2 text-[10.5px]">
                <span className="text-text-primary font-medium flex-shrink-0 w-16">{zone}</span>
                <code className="font-mono text-text-secondary truncate">{keys.join(' ').toUpperCase()}</code>
              </div>
            ))}
            <div className="flex items-center gap-2 text-[10.5px]">
              <span className="text-text-primary font-medium flex-shrink-0 w-16">双手拇指</span>
              <code className="font-mono text-text-secondary">SPACE</code>
            </div>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="border-t border-line bg-bg-panel px-4 py-2 select-none">
      {/* 指引栏 */}
      <div className="flex items-center justify-between gap-3 mb-2">
        <div className="flex items-center gap-2 min-w-0">
          <div className="min-w-0">
            <span className="text-xs font-semibold text-text-primary">键盘指引</span>
            <span className="ml-2 text-[10.5px] text-text-muted hidden md:inline">跟随高亮按键，使用正确指法，建立肌肉记忆。</span>
          </div>
        </div>
        <div className="flex items-center gap-3 flex-shrink-0">
          <span className="lbl hidden sm:inline">当前按键</span>
          <span
            className={`cs-keycap-preview ${nextChar ? 'cs-next' : ''} inline-flex items-center justify-center`}
          >
            {displayCharLabel || '·'}
          </span>
          <span className="hidden lg:inline text-[11px] text-text-muted">
            建议使用：<span className="text-text-primary font-medium">{nextChar ? finger : '—'}</span>
          </span>
          {viewToggles}
        </div>
      </div>

      {view === 'keyboard' ? (
        <>
          <Keyboard
            baseClass="cs-keyboard"
            theme={keyboardTheme}
            layout={LAYOUT}
            display={DISPLAY}
            layoutName={layoutName}
            buttonTheme={buttonTheme}
            physicalKeyboardHighlight
            physicalKeyboardHighlightPress
            disableButtonHold
          />
          {/* 图例 */}
          <div className="flex items-center gap-4 mt-2 text-[10.5px] text-text-muted">
            <span className="flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-[1px] bg-text-primary" /> 当前按键
            </span>
            <span className="flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-[1px] bg-success-500" /> 已输入正确
            </span>
            <span className="flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-[1px] bg-error-500" /> 输入错误
            </span>
            <span className="hidden md:inline ml-auto">按错会红框抖动一下——目标是让手指记住正确路径。</span>
          </div>
        </>
      ) : (
        <div className="grid grid-cols-2 md:grid-cols-3 gap-x-4 gap-y-1.5 py-1">
          {FINGER_ZONES.map(([zone, keys]) => (
            <div key={zone} className="flex items-center gap-2 text-[10.5px]">
              <span className="text-text-primary font-medium flex-shrink-0 w-16">{zone}</span>
              <code className="font-mono text-text-secondary truncate">{keys.join(' ').toUpperCase()}</code>
            </div>
          ))}
          <div className="flex items-center gap-2 text-[10.5px]">
            <span className="text-text-primary font-medium flex-shrink-0 w-16">双手拇指</span>
            <code className="font-mono text-text-secondary">SPACE</code>
          </div>
        </div>
      )}
    </div>
  );
}
