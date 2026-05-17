import { useState } from 'react';
import { Zap } from 'lucide-react';
import { useAppStore } from '@/lib/store';
import { cn } from '@/lib/utils';
import ZapModal from './ZapModal';

interface ZapButtonProps {
  className?: string;
}

export default function ZapButton({ className }: ZapButtonProps) {
  const { zapSettings } = useAppStore();
  const [open, setOpen] = useState(false);

  const disabled = !zapSettings.creatorLightningAddress;

  return (
    <>
      <button
        onClick={() => setOpen(true)}
        disabled={disabled}
        title={
          disabled
            ? 'Creator lightning address not configured'
            : 'Send a zap to the creator'
        }
        className={cn(
          'rounded-md p-2 transition-colors',
          disabled
            ? 'cursor-not-allowed text-zinc-300 dark:text-zinc-600'
            : 'text-amber-500 hover:bg-amber-50 hover:text-amber-600 dark:hover:bg-amber-950/30 dark:hover:text-amber-400',
          className
        )}
      >
        <Zap className='h-5 w-5' />
      </button>
      {open && <ZapModal onClose={() => setOpen(false)} />}
    </>
  );
}
