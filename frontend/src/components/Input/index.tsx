import React from "react";
import * as Ph from "phosphor-react";
import "./styles.css";

export type InputSize = "sm" | "md" | "lg";

interface InputRootProps extends React.HTMLAttributes<HTMLDivElement> {
  size?: InputSize;
  multiline?: boolean;
  fullWidth?: boolean;
  disabled?: boolean;
}

function InputRoot({
  size = "md",
  multiline = false,
  fullWidth = false,
  disabled = false,
  className = "",
  children,
  ...rest
}: InputRootProps) {
  const classes = [
    "nocturnus-input-root",
    multiline ? "nocturnus-input-multiline" : `nocturnus-input-${size}`,
    fullWidth ? "nocturnus-input-full" : "",
    disabled ? "nocturnus-input-disabled" : "",
    className,
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <div className={classes} {...rest}>
      {children}
    </div>
  );
}

interface InputIconProps {
  icon: React.ComponentType<{
    size?: number;
    weight?: "thin" | "light" | "regular" | "bold" | "fill" | "duotone";
    className?: string;
  }>;
  size?: number;
  weight?: "thin" | "light" | "regular" | "bold" | "fill" | "duotone";
  className?: string;
}

function InputIcon({
  icon: Icon,
  size = 20,
  weight = "bold",
  className = "",
}: InputIconProps) {
  return (
    <Icon
      size={size}
      weight={weight}
      className={`nocturnus-input-icon ${className}`.trim()}
    />
  );
}

function InputField({
  type = "text",
  className = "",
  ...rest
}: React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <input
      type={type}
      className={`nocturnus-input-field ${className}`.trim()}
      {...rest}
    />
  );
}

function InputTextarea({
  className = "",
  ...rest
}: React.TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return (
    <textarea
      className={`nocturnus-input-textarea ${className}`.trim()}
      {...rest}
    />
  );
}

interface InputClearProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  iconSize?: number;
}

function InputClear({
  iconSize = 14,
  className = "",
  title = "Limpar",
  ...rest
}: InputClearProps) {
  return (
    <button
      type="button"
      title={title}
      className={`nocturnus-input-clear ${className}`.trim()}
      {...rest}
    >
      <Ph.X size={iconSize} weight="bold" />
    </button>
  );
}

export const Input = {
  Root: InputRoot,
  Icon: InputIcon,
  Field: InputField,
  Textarea: InputTextarea,
  Clear: InputClear,
};
