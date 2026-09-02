import React, {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  ReactNode,
} from "react";
import { createPortal } from "react-dom";
import "./styles.css";

interface DropdownContextType {
  isOpen: boolean;
  setIsOpen: (open: boolean) => void;
  triggerRect: DOMRect | null;
  setTriggerRect: (rect: DOMRect | null) => void;
  close: () => void;
}

const DropdownContext = createContext<DropdownContextType | null>(null);

export interface DropdownMenuProps {
  children: ReactNode;
}

export function DropdownMenu({ children }: DropdownMenuProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [triggerRect, setTriggerRect] = useState<DOMRect | null>(null);

  const close = () => setIsOpen(false);

  return (
    <DropdownContext.Provider
      value={{ isOpen, setIsOpen, triggerRect, setTriggerRect, close }}
    >
      <div className="dropdown-menu-root">{children}</div>
    </DropdownContext.Provider>
  );
}

// 1. Trigger
DropdownMenu.Trigger = function DropdownTrigger({
  children,
}: {
  children: ReactNode;
}) {
  const ctx = useContext(DropdownContext);
  if (!ctx) throw new Error("DropdownMenu.Trigger must be inside DropdownMenu");

  const handleClick = (e: React.MouseEvent<HTMLElement>) => {
    e.preventDefault();
    e.stopPropagation();
    const rect = e.currentTarget.getBoundingClientRect();
    ctx.setTriggerRect(rect);
    ctx.setIsOpen(!ctx.isOpen);
  };

  if (React.isValidElement(children)) {
    return React.cloneElement(children as React.ReactElement<any>, {
      onClick: (e: React.MouseEvent<HTMLElement>) => {
        (children.props as any).onClick?.(e);
        handleClick(e);
      },
    });
  }

  return (
    <div className="dropdown-trigger" onClick={handleClick}>
      {children}
    </div>
  );
};

// 2. Content
DropdownMenu.Content = function DropdownContent({
  children,
  align = "right",
}: {
  children: ReactNode;
  align?: "left" | "right";
}) {
  const ctx = useContext(DropdownContext);
  if (!ctx) throw new Error("DropdownMenu.Content must be inside DropdownMenu");
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!ctx.isOpen) return;
    const handleOutsideClick = (e: MouseEvent) => {
      const target = e.target as HTMLElement;
      if (
        menuRef.current &&
        !menuRef.current.contains(target) &&
        !target.closest(".dropdown-trigger")
      ) {
        ctx.close();
      }
    };
    document.addEventListener("mousedown", handleOutsideClick);
    return () => document.removeEventListener("mousedown", handleOutsideClick);
  }, [ctx.isOpen, ctx]);

  if (!ctx.isOpen || !ctx.triggerRect) return null;

  const rect = ctx.triggerRect;
  const style: React.CSSProperties = {
    position: "fixed",
    top: rect.bottom + 6,
    ...(align === "right"
      ? { right: Math.max(16, window.innerWidth - rect.right) }
      : { left: Math.max(16, rect.left) }),
    zIndex: 2500,
  };

  return createPortal(
    <div
      className="dropdown-content"
      ref={menuRef}
      style={style}
      onClick={(e) => e.stopPropagation()}
    >
      {children}
    </div>,
    document.body,
  );
};

// 3. Item
DropdownMenu.Item = function DropdownItem({
  children,
  icon,
  onClick,
  disabled,
}: {
  children: ReactNode;
  icon?: ReactNode;
  onClick?: () => void;
  disabled?: boolean;
}) {
  const ctx = useContext(DropdownContext);

  const handleClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (disabled) return;
    onClick?.();
    ctx?.close();
  };

  return (
    <button
      type="button"
      className={`dropdown-item ${disabled ? "disabled" : ""}`}
      onClick={handleClick}
      disabled={disabled}
    >
      {icon && <span className="dropdown-item-icon">{icon}</span>}
      <span className="dropdown-item-label">{children}</span>
    </button>
  );
};
