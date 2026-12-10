import type { ButtonHTMLAttributes, ReactNode } from 'react';

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  children: ReactNode;
  variant?: 'primary' | 'secondary';
};

export function Button({ children, className = '', variant = 'primary', ...props }: ButtonProps) {
  const styles =
    variant === 'primary'
      ? 'border-cyan-400/60 bg-cyan-400 text-slate-950 hover:bg-cyan-300'
      : 'border-slate-600 bg-slate-900 text-slate-100 hover:bg-slate-800';

  return (
    <button
      className={`inline-flex items-center justify-center rounded-md border px-4 py-2 text-sm font-semibold transition disabled:cursor-not-allowed disabled:opacity-50 ${styles} ${className}`}
      {...props}
    >
      {children}
    </button>
  );
}
