import "./styles.css";

interface ProfileAvatarProps {
  name: string;
  color?: string | null;
  size?: "lg" | "modal" | "sm";
  isActive?: boolean;
  className?: string;
}

export function ProfileAvatar({
  name,
  color,
  size = "lg",
  isActive = false,
  className = "",
}: ProfileAvatarProps) {
  const trimmed = name.trim();
  const initial = trimmed ? trimmed.charAt(0).toUpperCase() : "?";

  return (
    <div
      className={`profile-avatar profile-avatar--${size} ${
        isActive ? "profile-avatar--active" : ""
      } ${className}`.trim()}
      style={{ backgroundColor: color || "var(--accent-surface)" }}
      aria-hidden="true"
    >
      <span>{initial}</span>
    </div>
  );
}
