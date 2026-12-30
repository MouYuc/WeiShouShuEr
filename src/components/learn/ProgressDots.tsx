interface ProgressDotsProps {
  total: number;
  current: number;
}

export function ProgressDots({ total, current }: ProgressDotsProps) {
  return (
    <div className="flex items-center gap-[3px]" aria-label={`第 ${current + 1} 段，共 ${total} 段`}>
      {Array.from({ length: total }, (_, i) => (
        <div
          key={i}
          className={`h-[3px] rounded-[0.5px] transition-colors ${
            i === current
              ? 'w-5 bg-text-primary'
              : i < current
                ? 'w-3 bg-text-primary/45'
                : 'w-3 bg-line-strong'
          }`}
        />
      ))}
    </div>
  );
}
