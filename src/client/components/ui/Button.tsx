import { Loader2 } from 'lucide-react';
import { forwardRef, type ButtonHTMLAttributes, type ReactNode } from 'react';

export type ButtonVariant = 'primary' | 'secondary' | 'outline' | 'ghost' | 'danger';
export type ButtonSize = 'xs' | 'sm' | 'md' | 'lg';

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
  leftIcon?: ReactNode;
  rightIcon?: ReactNode;
}

const VARIANT_CLASSES: Record<ButtonVariant, string> = {
  primary:
    'bg-indigo-600 hover:bg-indigo-700 text-white border border-transparent shadow-[0_1px_2px_rgba(15,23,42,0.08)]',
  secondary:
    'bg-[var(--ui-surface)] hover:bg-[var(--ui-surface-subtle)] text-[var(--ui-text)] border border-[var(--ui-border)] shadow-[0_1px_1px_rgba(15,23,42,0.02)]',
  outline:
    'bg-transparent hover:bg-[var(--ui-surface-subtle)] text-[var(--ui-text)] border border-[var(--ui-border)]',
  ghost:
    'bg-transparent hover:bg-[var(--ui-surface-subtle)] text-[var(--ui-text-secondary)] hover:text-[var(--ui-text)] border border-transparent',
  danger:
    'bg-red-600 hover:bg-red-700 text-white border border-transparent shadow-[0_1px_2px_rgba(15,23,42,0.08)]',
};

const SIZE_CLASSES: Record<ButtonSize, string> = {
  xs: 'h-7 px-2.5 text-xs gap-1.5 rounded-md',
  sm: 'h-8 px-3 text-xs gap-1.5 rounded-lg',
  md: 'min-h-[38px] sm:min-h-[36px] px-3.5 py-2 text-[13px] gap-2 rounded-lg',
  lg: 'min-h-[44px] px-4.5 py-2.5 text-sm gap-2 rounded-xl',
};

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  {
    variant = 'primary',
    size = 'md',
    loading = false,
    leftIcon,
    rightIcon,
    disabled,
    className = '',
    type = 'button',
    children,
    ...props
  },
  ref
) {
  const isDisabled = disabled || loading;

  return (
    <button
      ref={ref}
      type={type}
      disabled={isDisabled}
      className={`inline-flex items-center justify-center font-medium transition-all duration-150 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-55 disabled:cursor-not-allowed active:scale-[0.99] ${VARIANT_CLASSES[variant]} ${SIZE_CLASSES[size]} ${className}`}
      {...props}
    >
      {loading ? <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" aria-hidden="true" /> : leftIcon}
      {children}
      {!loading && rightIcon}
    </button>
  );
});
