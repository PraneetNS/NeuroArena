import React, { createContext, useContext, useState, useCallback } from 'react';
import { AnimatePresence } from 'motion/react';
import * as m from 'motion/react-m';
import { MotionRoot, spring } from '../motion/index.js';
import { CloseIcon, CheckIcon, InfoIcon } from '../icons/index.js';

export type ToastVariant = 'info' | 'success' | 'warning' | 'danger';

export interface ToastItem {
  id: string;
  message: string;
  variant?: ToastVariant;
  duration?: number;
}

interface ToastContextType {
  addToast: (message: string, variant?: ToastVariant, duration?: number) => void;
  removeToast: (id: string) => void;
}

const ToastContext = createContext<ToastContextType | undefined>(undefined);

export const ToastProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const removeToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const addToast = useCallback(
    (message: string, variant: ToastVariant = 'info', duration: number = 3500) => {
      const id = Math.random().toString(36).substring(2, 9);
      setToasts((prev) => [...prev, { id, message, variant, duration }]);

      if (duration > 0) {
        setTimeout(() => {
          removeToast(id);
        }, duration);
      }
    },
    [removeToast]
  );

  return (
    <ToastContext.Provider value={{ addToast, removeToast }}>
      {children}
      <div className="na-toast-container" aria-live="polite">
        <MotionRoot>
          <AnimatePresence>
            {toasts.map((toast) => (
              <m.div
                key={toast.id} role="status" className={`na-toast na-toast--${toast.variant || 'info'}`}
                initial={{ opacity: 0, x: 28, scale: 0.96 }} animate={{ opacity: 1, x: 0, scale: 1 }} exit={{ opacity: 0, x: 16, transition: { duration: 0.12 } }} transition={spring.snap}
              >
                <span style={{ flexShrink: 0, marginTop: 1 }}>{toast.variant === 'success' ? <CheckIcon size={16} /> : <InfoIcon size={16} />}</span>
                <div style={{ flex: 1 }}>{toast.message}</div>
                <button type="button" onClick={() => removeToast(toast.id)} className="na-close" aria-label="Dismiss" style={{ width: 22, height: 22 }}><CloseIcon size={13} /></button>
              </m.div>
            ))}
          </AnimatePresence>
        </MotionRoot>
      </div>
    </ToastContext.Provider>
  );
};

export const useToast = () => {
  const context = useContext(ToastContext);
  if (!context) {
    throw new Error('useToast must be used within a ToastProvider');
  }
  return context;
};
