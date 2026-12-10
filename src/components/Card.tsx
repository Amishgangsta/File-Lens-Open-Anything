import type { ReactNode } from 'react';

type CardProps = {
  children: ReactNode;
  className?: string;
};

/** A crop-marked sheet (light-table design). */
export function Card({ children, className = '' }: CardProps) {
  return <section className={`wb-sheet p-4 ${className}`}>{children}</section>;
}
