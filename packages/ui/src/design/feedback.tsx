import React from 'react';
import { Button, type ButtonProps } from '../components/Button.js';
import { semantics, type SemanticTone } from './tokens.js';

export function IconButton({ label, ...props }: Omit<ButtonProps, 'children' | 'iconOnly'> & { label: string }) {
  return <Button {...props} aria-label={label} title={props.title ?? label} iconOnly />;
}

export function EmptyState({ title, detail, action, busy = false }: {
  title: string;
  detail?: string;
  action?: React.ReactNode;
  busy?: boolean;
}) {
  return <section className="na-empty" role="status" aria-busy={busy}>
    <b>{title}</b>
    {detail && <p>{detail}</p>}
    {action}
  </section>;
}

export function Skeleton({ label }: { label: string }) {
  return <div className="na-skeleton" role="status" aria-busy="true">
    <span>{label}</span><i /><i /><i />
  </div>;
}

export function SemanticMark({ tone }: { tone: SemanticTone }) {
  return <span className="na-semantic-mark" data-tone={tone} aria-hidden="true">{semantics[tone].symbol}</span>;
}

export function StatCard({ value, label, highlight }: { value: React.ReactNode; label: React.ReactNode; highlight?: boolean }) {
  return <div className="na-stat-card" data-low={highlight}>
    <b>{value}</b>
    <span>{label}</span>
  </div>;
}
