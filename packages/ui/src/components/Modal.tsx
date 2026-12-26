import React from 'react';
import { CloseButton, ModalFrame } from './ModalFrame.js';

export interface ModalProps {
  isOpen: boolean;
  onClose: () => void;
  title?: React.ReactNode;
  subtitle?: React.ReactNode;
  children: React.ReactNode;
  footer?: React.ReactNode;
  className?: string;
}

/** A small dialog with a title and optional buttons, for questions and short forms. */
export const Modal: React.FC<ModalProps> = ({ isOpen, onClose, title, subtitle, children, footer, className }) => (
  <ModalFrame isOpen={isOpen} onClose={onClose} panel="dialog" label={typeof title === 'string' ? title : 'Dialog'} className={className}>
    <header className="na-panel-head">
      <div>{title && <h2>{title}</h2>}{subtitle && <p>{subtitle}</p>}</div>
      <span className="na-push" />
      <CloseButton onClick={onClose} />
    </header>
    <div className="na-dialog-body">{children}</div>
    {footer && <footer className="na-dialog-foot">{footer}</footer>}
  </ModalFrame>
);
