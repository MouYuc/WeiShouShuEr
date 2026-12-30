import { useState, useEffect, useRef, useCallback, type CSSProperties } from 'react';
import { useComboStore } from '@/stores/comboStore';
import { playSound } from '@/utils/soundEffects';

type ComboEvent = 'increment' | 'reset' | 'new-best';

interface ComboDisplayProps {
  compact?: boolean;
}

interface ComboFlashState {
  combo: number;
  maxCombo: number;
  isNewBest: boolean;
  fadingOut: boolean;
}

export function ComboDisplay({ compact = false }: ComboDisplayProps) {
  const { currentCombo, maxCombo } = useComboStore();
  const [animEvent, setAnimEvent] = useState<ComboEvent | null>(null);
  const [comboVisible, setComboVisible] = useState(false);
  const [newBestVisible, setNewBestVisible] = useState(false);
  const [newBestFadingOut, setNewBestFadingOut] = useState(false);
  const prevComboRef = useRef(0);
  const prevMaxRef = useRef(0);
  const timersRef = useRef<ReturnType<typeof setTimeout>[]>([]);

  const addTimer = useCallback((fn: () => void, ms: number) => {
    const id = setTimeout(fn, ms);
    timersRef.current.push(id);
    return id;
  }, []);

  useEffect(() => {
    return () => {
      timersRef.current.forEach(clearTimeout);
    };
  }, []);

  useEffect(() => {
    if (currentCombo > 0 && !comboVisible) {
      setComboVisible(true);
    }

    if (currentCombo > prevComboRef.current) {
      setAnimEvent('increment');

      // 只在里程碑时播放音效和提示
      if (currentCombo > prevMaxRef.current && prevMaxRef.current > 0) {
        playSound('new-best');
        setNewBestFadingOut(false);
        setNewBestVisible(true);
        addTimer(() => {
          setNewBestFadingOut(true);
          addTimer(() => setNewBestVisible(false), 460);
        }, 1600);
      } else if ([10, 20, 30].includes(currentCombo)) {
        playSound(currentCombo >= 30 ? 'combo-30' : currentCombo >= 20 ? 'combo-20' : 'combo-10');
      }
    } else if (currentCombo === 0 && prevComboRef.current > 0) {
      setAnimEvent('reset');
      playSound('combo-reset');
      const timer = setTimeout(() => {
        setComboVisible(false);
        setAnimEvent(null);
      }, 380);
      timersRef.current.push(timer);
    }

    prevComboRef.current = currentCombo;
    prevMaxRef.current = maxCombo;
  }, [currentCombo, maxCombo, addTimer]);

  useEffect(() => {
    if (animEvent === 'increment') {
      const timer = setTimeout(() => setAnimEvent(null), 260);
      return () => clearTimeout(timer);
    }
  }, [animEvent]);

  // 紧凑模式 - 用于顶部状态栏
  if (compact) {
    if (currentCombo === 0) {
      return <span className="font-mono text-[10.5px] tracking-[0.08em] text-text-muted w-24 text-right">COMBO ×0</span>;
    }
    const tone =
      currentCombo >= 20 ? 'text-warning-400' : currentCombo >= 10 ? 'text-text-primary' : 'text-text-secondary';
    return (
      <div className="flex items-center gap-1.5 flex-shrink-0">
        {newBestVisible && !newBestFadingOut && (
          <span className="cs-tag cs-tag-warn animate-pulse">NEW BEST</span>
        )}
        <span className="lbl !text-[10px]">COMBO</span>
        <span
          className={`font-mono text-[13px] font-semibold tabular-nums transition-all duration-200 ${tone} ${
            animEvent === 'increment' ? 'scale-105' : 'scale-100'
          }`}
        >
          ×{currentCombo}
        </span>
        {currentCombo >= 10 && (
          <span className="font-mono text-[10px] text-text-muted">最佳 ×{maxCombo}</span>
        )}
      </div>
    );
  }

  // 不显示连击的情况
  if (!comboVisible && currentCombo === 0) {
    return null;
  }

  // 完整模式：里程碑（≥10）时显示墨色印章方框
  const isMilestone = currentCombo >= 10;
  const tier = currentCombo >= 30 ? 3 : currentCombo >= 20 ? 2 : 1;
  const stampTone =
    tier === 3
      ? 'border-warning-400 text-warning-400'
      : tier === 2
        ? 'border-text-primary text-text-primary'
        : 'border-line-strong text-text-primary';
  const tierLabel =
    currentCombo >= 30 ? '超神' : currentCombo >= 20 ? '火热' : '不错';
  const comboAnim =
    animEvent === 'increment' ? 'animate-combo-bounce' : animEvent === 'reset' ? 'animate-combo-shake' : '';
  const tierAnim = tier === 3 ? 'combo-breathe-3' : tier === 2 ? 'combo-breathe-2' : 'combo-breathe-1';

  return (
    <div className={`relative flex flex-col items-center justify-center ${isMilestone ? 'h-28' : 'h-10'}`}>
      {newBestVisible && (
        <div className={`absolute -top-1 ${newBestFadingOut ? 'animate-combo-newbest-out' : 'animate-combo-newbest-in'}`}>
          <span className="cs-tag cs-tag-warn font-semibold tracking-[0.08em]">NEW BEST!</span>
        </div>
      )}

      {isMilestone ? (
        <div
          className={`
            relative w-[76px] h-[76px] rounded-[2px] border-2 bg-bg-panel flex flex-col items-center justify-center
            transition-all duration-300 ${stampTone} ${comboAnim} ${tierAnim}
            ${comboVisible ? 'opacity-100' : 'opacity-0'}
          `}
        >
          <span className="font-mono text-[9.5px] tracking-[0.14em] opacity-70 leading-none">COMBO</span>
          <span className="text-[26px] font-semibold font-mono leading-none mt-1.5 tabular-nums">{currentCombo}</span>
          {tier === 3 && (
            <>
              <span className="combo-ember" style={{ left: '16%', top: '32%', '--dx': '-7px', '--delay': '0ms' } as CSSProperties} />
              <span className="combo-ember" style={{ left: '76%', top: '26%', '--dx': '6px', '--delay': '460ms' } as CSSProperties} />
              <span className="combo-ember" style={{ left: '48%', top: '10%', '--dx': '2px', '--delay': '920ms' } as CSSProperties} />
            </>
          )}
        </div>
      ) : (
        <div
          className={`
            flex items-baseline gap-1.5 font-mono font-semibold select-none text-text-secondary
            transition-all duration-300 ${comboAnim}
            ${comboVisible ? 'opacity-100' : 'opacity-0'}
          `}
        >
          <span className="text-[10.5px] tracking-[0.14em] font-normal">COMBO</span>
          <span className="text-xl tabular-nums">×{currentCombo}</span>
        </div>
      )}

      {isMilestone && currentCombo > 0 && (
        <div className="mt-1.5 select-none font-hand text-[14px] text-text-secondary text-center">
          {tierLabel}
        </div>
      )}
    </div>
  );
}

export function ComboFlashOverlay() {
  const { currentCombo, maxCombo } = useComboStore();
  const [flash, setFlash] = useState<ComboFlashState | null>(null);
  const prevComboRef = useRef(0);
  const prevMaxRef = useRef(0);
  const timersRef = useRef<ReturnType<typeof setTimeout>[]>([]);

  const clearTimers = useCallback(() => {
    timersRef.current.forEach(clearTimeout);
    timersRef.current = [];
  }, []);

  useEffect(() => clearTimers, [clearTimers]);

  useEffect(() => {
    if (currentCombo === 0) {
      clearTimers();
      setFlash(null);
      prevComboRef.current = 0;
      prevMaxRef.current = maxCombo;
      return;
    }

    if (currentCombo > prevComboRef.current) {
      clearTimers();
      const isNewBest = currentCombo > prevMaxRef.current && prevMaxRef.current > 0;
      setFlash({
        combo: currentCombo,
        maxCombo,
        isNewBest,
        fadingOut: false,
      });

      timersRef.current.push(
        setTimeout(() => {
          setFlash((current) => current ? { ...current, fadingOut: true } : current);
        }, 650),
      );
      timersRef.current.push(
        setTimeout(() => setFlash(null), 950),
      );
    }

    prevComboRef.current = currentCombo;
    prevMaxRef.current = maxCombo;
  }, [clearTimers, currentCombo, maxCombo]);

  if (!flash) return null;

  // 里程碑 / 新纪录：纸面提示卡
  const isBigMoment = flash.isNewBest || flash.combo === 10 || flash.combo === 20 || flash.combo === 30;

  if (isBigMoment) {
    const title = flash.isNewBest ? '新纪录' : `${flash.combo} 连击`;
    const subtitle = flash.isNewBest ? `最高连击 ×${flash.combo}` : '';

    return (
      <div
        className={`
          pointer-events-none absolute inset-x-0 top-12 z-20 flex justify-center
          transition-all duration-300
          ${flash.fadingOut ? 'opacity-0 -translate-y-2' : 'opacity-100 translate-y-0'}
        `}
        aria-hidden="true"
      >
        <div className="flex items-center gap-4 w-[320px] rounded-[2px] border border-text-primary bg-bg-panel px-4 py-3 shadow-pop">
          <div className="w-12 h-12 rounded-[2px] border border-line-strong bg-bg-surface flex flex-col items-center justify-center flex-shrink-0">
            <span className="font-mono text-[8.5px] tracking-[0.1em] text-text-muted leading-none">MAX</span>
            <span className="font-mono text-[12px] font-semibold text-text-primary leading-none mt-1">×{flash.combo}</span>
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5">
              <span className="text-[13px] font-semibold text-text-primary truncate">{title}</span>
              {flash.isNewBest && (
                <span className="flex-shrink-0 font-mono text-[9px] font-semibold tracking-[0.08em] px-1 py-0.5 rounded-[2px] bg-warning-400 text-bg-panel">NEW</span>
              )}
            </div>
            {subtitle && <p className="text-[11px] text-text-secondary mt-1">{subtitle}</p>}
          </div>
        </div>
      </div>
    );
  }

  const isRecordTone = flash.combo >= 20 || flash.isNewBest;
  const isMilestone = flash.combo >= 10;

  return (
    <div
      className={`
        pointer-events-none absolute inset-x-0 top-12 z-20 flex justify-center
        transition-all duration-300
        ${flash.fadingOut ? 'opacity-0 -translate-y-2' : 'opacity-100 translate-y-0'}
      `}
      aria-hidden="true"
    >
      <div
        className={`
          flex items-center gap-3 rounded-[2px] border px-4 py-2 font-mono font-semibold shadow-pop bg-bg-panel
          animate-combo-bounce
          ${isRecordTone
            ? 'border-warning-400 text-warning-400'
            : isMilestone
              ? 'border-text-primary text-text-primary'
              : 'border-line-strong text-text-primary'}
        `}
      >
        <span className="text-[10.5px] tracking-[0.14em] opacity-70">COMBO</span>
        <span className={`${isMilestone ? 'text-3xl' : 'text-xl'} leading-none tabular-nums`}>
          ×{flash.combo}
        </span>
        {(flash.isNewBest || isMilestone) && (
          <span className="font-mono text-[9.5px] leading-none px-1.5 py-1 rounded-[2px] border border-current">
            {flash.isNewBest ? 'NEW BEST' : `BEST ×${flash.maxCombo}`}
          </span>
        )}
      </div>
    </div>
  );
}
