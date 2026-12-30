import { useEffect, useState } from 'react';
import { useTweenNumber } from '@/hooks/useTweenNumber';

interface CoreStatsBarProps {
  wpm: number;
  accuracy: number;
  errors: number;
  maxCombo: number;
  flowScore: number;
}

interface BestStats {
  wpm: number;
  flowScore: number;
}

const BEST_STATS_KEY = 'weishoushuer-best-typing-stats';

/**
 * 核心数据账条（纸面风格）：六格细线分隔，等宽大数字 + 等宽大写标签
 * Combo 高连击时赭黄底色强调并标注「连击」
 */
export function CoreStatsBar({ wpm, accuracy, errors, maxCombo, flowScore }: CoreStatsBarProps) {
  const [best, setBest] = useState<BestStats>({ wpm: 0, flowScore: 0 });
  // 数字滚动（odometer 效果）
  const wpmDisplay = useTweenNumber(wpm);
  const accDisplay = useTweenNumber(accuracy);

  useEffect(() => {
    try {
      const saved = localStorage.getItem(BEST_STATS_KEY);
      if (saved) setBest(JSON.parse(saved) as BestStats);
    } catch {
      /* ignore */
    }
  }, []);

  const cards = [
    { label: 'WPM', value: wpmDisplay, tone: 'text-text-primary', hot: false },
    {
      label: '准确率',
      value: `${accDisplay}%`,
      tone: accuracy >= 95 ? 'text-success-400' : accuracy > 0 ? 'text-warning-400' : 'text-text-muted',
      hot: false,
    },
    {
      label: '错误数',
      value: errors,
      tone: errors > 0 ? 'text-error-400' : 'text-text-muted',
      hot: false,
    },
    {
      label: 'COMBO',
      value: `×${maxCombo}`,
      tone: maxCombo >= 20 ? 'text-warning-400' : maxCombo > 0 ? 'text-text-primary' : 'text-text-muted',
      hot: maxCombo >= 10,
    },
    { label: 'FLOW', value: flowScore, tone: 'text-text-primary', hot: false },
    { label: '最佳 WPM', value: best.wpm > 0 ? best.wpm : '--', tone: best.wpm > 0 ? 'text-warning-400' : 'text-text-muted', hot: false },
  ];

  return (
    <div className="grid grid-cols-3 md:grid-cols-6 gap-px bg-line border border-line rounded-[2px] overflow-hidden flex-shrink-0">
      {cards.map((card) => (
        <div
          key={card.label}
          className={`relative bg-bg-panel px-4 py-3 min-w-0 ${card.hot ? 'bg-[rgb(var(--c-warn-bg))]' : ''}`}
        >
          <div className="flex items-center justify-between gap-1.5">
            <span className="lbl truncate">{card.label}</span>
            {card.hot && (
              <span className="font-mono text-[9px] leading-none text-warning-400 tracking-[0.08em] flex-shrink-0">
                连击
              </span>
            )}
          </div>
          <div className={`mt-2 font-mono text-[24px] font-semibold leading-none tabular-nums tracking-[-0.02em] truncate ${card.tone}`}>
            {card.value}
          </div>
        </div>
      ))}
    </div>
  );
}
