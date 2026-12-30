import { useState, useEffect, useRef } from 'react';

interface PerfectStrikeProps {
  visible: boolean;
  onComplete: () => void;
}

export function PerfectStrike({ visible, onComplete }: PerfectStrikeProps) {
  const [badgeIn, setBadgeIn] = useState(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (!visible) {
      setBadgeIn(false);
      return;
    }

    // 徽章入场
    const t1 = setTimeout(() => setBadgeIn(true), 80);
    // 自动消失
    timerRef.current = setTimeout(() => {
      onComplete();
    }, 2200);

    return () => {
      clearTimeout(t1);
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, [visible, onComplete]);

  if (!visible) return null;

  return (
    <div className="absolute inset-0 pointer-events-none z-30 flex items-center justify-center">
      <div className={badgeIn ? 'perfect-badge-in' : 'opacity-0'}>
        <div className="flex items-center gap-2.5 px-5 py-2.5 rounded-[2px] bg-text-primary text-bg-app font-mono text-[13px] font-semibold tracking-[0.14em] shadow-pop">
          <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M5 13l4 4L19 7" />
          </svg>
          PERFECT STRIKE
        </div>
      </div>
    </div>
  );
}
