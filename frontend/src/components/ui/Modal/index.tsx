import { ReactNode, useEffect } from "react";
import { createPortal } from "react-dom";
import * as Ph from "phosphor-react";
import { IconButton } from "../IconButton";
import "./styles.css";

export interface ModalProps {
  isOpen: boolean;
  onClose: () => void;
  size?: "sm" | "md" | "lg";
  children: ReactNode;
  className?: string;
}

export function Modal({
  isOpen,
  onClose,
  size = "md",
  children,
  className = "",
}: ModalProps) {
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        onClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  return createPortal(
    <div
      className="ui-modal-backdrop"
      onClick={onClose}
      role="presentation"
    >
      <div
        className={`ui-modal-dialog size-${size} ${className}`.trim()}
        role="dialog"
        aria-modal="true"
        onClick={(e) => e.stopPropagation()}
      >
        {children}
      </div>
    </div>,
    document.body,
  );
}

function ModalHeader({
  title,
  onClose,
  closeDisabled = false,
  children,
}: {
  title?: ReactNode;
  onClose?: () => void;
  closeDisabled?: boolean;
  children?: ReactNode;
}) {
  return (
    <div className="ui-modal-header">
      <div className="ui-modal-header-main">
        {title && <h2 className="ui-modal-title">{title}</h2>}
        {children}
      </div>
      {onClose && (
        <IconButton
          icon={<Ph.X size={20} weight="bold" />}
          ariaLabel="Fechar"
          size="sm"
          disabled={closeDisabled}
          onClick={onClose}
        />
      )}
    </div>
  );
}

function ModalBody({
  children,
  className = "",
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={`ui-modal-body ${className}`.trim()}>{children}</div>
  );
}

function ModalFooter({
  children,
  className = "",
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={`ui-modal-footer ${className}`.trim()}>{children}</div>
  );
}

Modal.Header = ModalHeader;
Modal.Body = ModalBody;
Modal.Footer = ModalFooter;
