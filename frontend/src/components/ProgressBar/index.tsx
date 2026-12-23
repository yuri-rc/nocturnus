import "./styles.css";

interface ProgressBarProps {
  value: number;
  max: number;
  min?: number;
  step?: number;
  onChange: (value: number) => void;
  className?: string;
  ariaLabel?: string;
  disabled?: boolean;
}

export function ProgressBar({
  value,
  max,
  min = 0,
  step = 1,
  onChange,
  className = "",
  ariaLabel,
  disabled = false,
}: ProgressBarProps) {
  const pct = max > 0 ? Math.min(100, Math.max(0, (value / max) * 100)) : 0;

  return (
    <input
      type="range"
      min={min}
      max={max}
      step={step}
      value={value}
      disabled={disabled}
      aria-label={ariaLabel}
      onChange={(e) => {
        if (!disabled) onChange(parseFloat(e.target.value));
      }}
      className={`progress-bar ${className}`.trim()}
      style={{
        background: disabled
          ? "var(--text-secondary)"
          : `linear-gradient(90deg, var(--color-primary) ${pct}%, var(--text-secondary) ${pct}%)`,
      }}
    />
  );
}
