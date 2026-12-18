import React, { createContext, useContext, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { XCircle } from 'lucide-react';

interface ModalContextType {
  onClose: () => void;
}

const ModalContext = createContext<ModalContextType | undefined>(undefined);

const SIZE_CLASSES = {
  sm: 'max-w-sm',
  md: 'max-w-md',
  lg: 'max-w-2xl',
  xl: 'max-w-4xl',
} as const;

interface ModalProps {
  isOpen: boolean;
  onClose: () => void;
  size?: keyof typeof SIZE_CLASSES;
  children?: React.ReactNode;
}

export const Modal = ({ isOpen, onClose, size = 'md', children }: ModalProps) => {
  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const content = (
    <ModalContext.Provider value={{ onClose }}>
      <div
        className="fixed inset-0 z-[150] flex items-center justify-center p-4 animate-in fade-in duration-200"
        role="dialog"
        aria-modal="true"
      >
        <div className="absolute inset-0 bg-black/55 backdrop-blur-md" onClick={onClose} />
        <div className={`bg-surface rounded-[32px] border border-cardAccent w-full ${SIZE_CLASSES[size]} max-h-[calc(100dvh-2rem)] shadow-2xl relative z-10 overflow-hidden flex flex-col animate-in zoom-in duration-300`}>
          {children}
        </div>
      </div>
    </ModalContext.Provider>
  );

  if (typeof document !== 'undefined' && document.body) {
    return createPortal(content, document.body);
  }
  return content;
};

Modal.Header = ({ title, subtitle }: { title: string; subtitle?: string }) => {
  const { onClose } = useContext(ModalContext)!;
  return (
    <div className="p-6 border-b border-cardAccent flex justify-between items-center bg-background/20">
      <div>
        <h3 className="text-lg font-black text-textPrimary">{title}</h3>
        {subtitle && <p className="text-xs text-secondary font-bold">{subtitle}</p>}
      </div>
      <button onClick={onClose} className="p-1.5 text-secondary hover:text-textPrimary transition-colors">
        <XCircle size={22} />
      </button>
    </div>
  );
};

Modal.Body = ({ children, className = '' }: { children?: React.ReactNode; className?: string }) => (
  <div className={`p-6 overflow-y-auto custom-scrollbar flex-1 text-textPrimary ${className}`}>
    {children}
  </div>
);

Modal.Footer = ({ children }: { children?: React.ReactNode }) => (
  <div className="p-6 border-t border-cardAccent bg-background/20">
    {children}
  </div>
);
