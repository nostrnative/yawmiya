import { AlertTriangle } from 'lucide-react';

interface ConfirmationModalProps {
  isOpen: boolean;
  title: string;
  description: string;
  confirmLabel?: string;
  cancelLabel?: string;
  onConfirm: () => void;
  onCancel: () => void;
  variant?: 'danger' | 'warning' | 'info';
}

export default function ConfirmationModal({
  isOpen,
  title,
  description,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  onConfirm,
  onCancel,
  variant = 'danger',
}: ConfirmationModalProps) {
  if (!isOpen) return null;

  const variantStyles = {
    danger: 'bg-red-50 text-red-600 dark:bg-red-900/20',
    warning: 'bg-amber-50 text-amber-600 dark:bg-amber-900/20',
    info: 'bg-indigo-50 text-indigo-600 dark:bg-indigo-900/20',
  };

  const buttonStyles = {
    danger: 'bg-red-600 hover:bg-red-700 shadow-red-500/20',
    warning: 'bg-amber-600 hover:bg-amber-700 shadow-amber-500/20',
    info: 'bg-indigo-600 hover:bg-indigo-700 shadow-indigo-500/20',
  };

  return (
    <div className='fixed inset-0 z-[100] flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm'>
      <div className='w-full max-w-sm rounded-3xl border border-zinc-200 bg-white p-6 shadow-2xl dark:border-zinc-800 dark:bg-zinc-950'>
        <div
          className={`mb-4 flex h-12 w-12 items-center justify-center rounded-2xl ${variantStyles[variant]}`}
        >
          <AlertTriangle size={24} />
        </div>
        <h3 className='text-lg font-bold text-zinc-900 dark:text-zinc-50'>
          {title}
        </h3>
        <p className='mt-2 text-sm text-zinc-500'>{description}</p>
        <div className='mt-6 flex gap-3'>
          <button
            onClick={onCancel}
            className='flex-1 rounded-xl border border-zinc-100 bg-zinc-50 py-3 text-sm font-bold text-zinc-900 transition-all hover:bg-zinc-100 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-50 dark:hover:bg-zinc-800'
          >
            {cancelLabel}
          </button>
          <button
            onClick={onConfirm}
            className={`flex-1 rounded-xl py-3 text-sm font-bold text-white shadow-lg transition-all ${buttonStyles[variant]}`}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
