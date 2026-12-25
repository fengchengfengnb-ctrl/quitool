import {
  AlertTriangle,
  CheckCircle2,
  CircleAlert,
  Info,
  X,
} from 'lucide-react';
import type { ToastMessage } from '../types';

interface ToastsProps {
  toasts: ToastMessage[];
  onDismiss: (id: number) => void;
}

export function Toasts({ toasts, onDismiss }: ToastsProps) {
  return (
    <div className="toast-stack" aria-live="polite" aria-label="提示消息">
      {toasts.map((message) => {
        const Icon =
          message.tone === 'success'
            ? CheckCircle2
            : message.tone === 'warning'
              ? AlertTriangle
              : message.tone === 'error'
                ? CircleAlert
                : Info;
        return (
          <div key={message.id} className={`toast ${message.tone ?? 'info'}`} role="status">
            <Icon size={19} className="toast-icon" />
            <span className="toast-text">{message.text}</span>
            <button
              type="button"
              className="toast-close"
              aria-label="关闭提示"
              onClick={() => onDismiss(message.id)}
            >
              <X size={16} />
            </button>
          </div>
        );
      })}
    </div>
  );
}

