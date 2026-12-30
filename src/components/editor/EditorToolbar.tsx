interface EditorToolbarProps {
  fileName: string;
  onReset?: () => void;
  onRun?: () => void;
}

export function EditorToolbar({ fileName, onReset, onRun }: EditorToolbarProps) {
  return (
    <div className="flex items-center justify-between h-10 px-4 bg-bg-panel border-b border-line">
      <span className="text-xs text-text-secondary font-mono">{fileName}</span>
      <div className="flex items-center gap-1.5">
        {onRun && (
          <button
            onClick={onRun}
            className="cs-btn-sm h-7 px-3 text-[11px]"
          >
            运行
          </button>
        )}
        {onReset && (
          <button
            onClick={onReset}
            className="cs-btn-ghost h-7 px-2 text-[11px]"
          >
            重置
          </button>
        )}
      </div>
    </div>
  );
}
