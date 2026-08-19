import type { ButtonHTMLAttributes } from 'react';

type Variant = 'primary' | 'secondary' | 'ghost' | 'hold';

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: Variant;
};

const variantStyles: Record<Variant, React.CSSProperties> = {
  primary: { background: 'var(--signal)', color: '#fff', border: '1px solid transparent' },
  hold: { background: 'var(--hold)', color: '#0b0c0e', border: '1px solid transparent' },
  secondary: { background: 'var(--bg-card)', color: 'var(--text-primary)', border: '1px solid var(--border)' },
  ghost: { background: 'transparent', color: 'var(--text-secondary)', border: '1px solid transparent' },
};

export function Button({ variant = 'secondary', className = '', style, ...props }: ButtonProps) {
  return (
    <button
      className={`rounded px-3 py-2 text-sm font-medium transition-opacity disabled:cursor-not-allowed disabled:opacity-40 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 ${className}`}
      style={{ ...variantStyles[variant], outlineColor: 'var(--signal)', ...style }}
      {...props}
    />
  );
}
