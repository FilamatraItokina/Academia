import {
  forwardRef,
  type InputHTMLAttributes,
  type ReactNode,
  type SelectHTMLAttributes,
  type TextareaHTMLAttributes,
} from 'react';

export interface FormFieldProps {
  label: string;
  htmlFor?: string;
  required?: boolean;
  error?: string;
  hint?: string;
  className?: string;
  children: ReactNode;
}

export function FormField({
  label,
  htmlFor,
  required = false,
  error,
  hint,
  className = '',
  children,
}: FormFieldProps) {
  return (
    <div className={`space-y-1.5 ${className}`}>
      <label
        htmlFor={htmlFor}
        className="block text-xs font-medium text-[var(--ui-text)]"
      >
        {label}
        {required && (
          <span className="ml-0.5 text-red-600 dark:text-red-400" aria-hidden="true">
            *
          </span>
        )}
      </label>
      {children}
      {error ? (
        <p role="alert" className="text-xs text-red-600 dark:text-red-400">
          {error}
        </p>
      ) : hint ? (
        <p className="text-xs text-[var(--ui-text-secondary)]">{hint}</p>
      ) : null}
    </div>
  );
}

export function FormSection({
  title,
  description,
  children,
  className = '',
}: {
  title: string;
  description?: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <fieldset className={`space-y-4 ${className}`}>
      <div className="border-b border-[var(--ui-border-subtle)] pb-2.5">
        <legend className="text-sm font-semibold text-[var(--ui-text)]">{title}</legend>
        {description && (
          <p className="mt-0.5 text-xs text-[var(--ui-text-secondary)]">{description}</p>
        )}
      </div>
      {children}
    </fieldset>
  );
}

const BASE_CONTROL_CLASS =
  'w-full bg-[var(--ui-surface)] text-[var(--ui-text)] border rounded-lg text-sm transition-colors placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-500 disabled:opacity-60 disabled:cursor-not-allowed';

export interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  hasError?: boolean;
  leftIcon?: ReactNode;
  controlSize?: 'sm' | 'md';
}

export const Input = forwardRef<HTMLInputElement, InputProps>(function Input(
  { hasError = false, leftIcon, controlSize = 'md', className = '', ...props },
  ref
) {
  const heightClass =
    controlSize === 'sm' ? 'h-8 text-xs' : 'min-h-[38px] sm:min-h-[36px] text-sm';
  const borderClass = hasError
    ? 'border-red-500 dark:border-red-500'
    : 'border-[var(--ui-border)]';

  if (leftIcon) {
    return (
      <div className="relative flex items-center">
        <span className="pointer-events-none absolute left-3 text-[var(--ui-text-secondary)] flex items-center">
          {leftIcon}
        </span>
        <input
          ref={ref}
          className={`${BASE_CONTROL_CLASS} ${heightClass} ${borderClass} pl-9 pr-3 py-1.5 ${className}`}
          {...props}
        />
      </div>
    );
  }

  return (
    <input
      ref={ref}
      className={`${BASE_CONTROL_CLASS} ${heightClass} ${borderClass} px-3 py-1.5 ${className}`}
      {...props}
    />
  );
});

export interface TextareaProps extends TextareaHTMLAttributes<HTMLTextAreaElement> {
  hasError?: boolean;
}

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaProps>(function Textarea(
  { hasError = false, className = '', ...props },
  ref
) {
  const borderClass = hasError
    ? 'border-red-500 dark:border-red-500'
    : 'border-[var(--ui-border)]';

  return (
    <textarea
      ref={ref}
      className={`${BASE_CONTROL_CLASS} ${borderClass} px-3 py-2 text-sm ${className}`}
      {...props}
    />
  );
});

export interface SelectProps extends SelectHTMLAttributes<HTMLSelectElement> {
  hasError?: boolean;
  controlSize?: 'sm' | 'md';
}

export const Select = forwardRef<HTMLSelectElement, SelectProps>(function Select(
  { hasError = false, controlSize = 'md', className = '', children, ...props },
  ref
) {
  const heightClass =
    controlSize === 'sm' ? 'h-8 text-xs' : 'min-h-[38px] sm:min-h-[36px] text-sm';
  const borderClass = hasError
    ? 'border-red-500 dark:border-red-500'
    : 'border-[var(--ui-border)]';

  return (
    <select
      ref={ref}
      className={`${BASE_CONTROL_CLASS} ${heightClass} ${borderClass} px-3 py-1.5 ${className}`}
      {...props}
    >
      {children}
    </select>
  );
});
