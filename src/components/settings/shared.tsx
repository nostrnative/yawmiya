import { ChevronLeft } from 'lucide-react';

interface SettingPageProps {
  title: string;
  description?: string;
  children: React.ReactNode;
  onBack: () => void;
  headerActions?: React.ReactNode;
}

export function SettingPage({
  title,
  description,
  children,
  onBack,
  headerActions,
}: SettingPageProps) {
  return (
    <div className='h-full overflow-y-auto'>
      <div className='sticky top-0 z-20 bg-zinc-50 dark:bg-zinc-900'>
        <div className='mx-auto max-w-3xl px-4 pt-[env(safe-area-inset-top)]'>
          <div className='flex items-center gap-4 py-4'>
            <button
              onClick={onBack}
              className='rounded-full p-2 transition-colors hover:bg-zinc-100 dark:hover:bg-zinc-800'
            >
              <ChevronLeft className='h-6 w-6 text-zinc-600 dark:text-zinc-400' />
            </button>
            <div className='flex-1'>
              <h2 className='text-2xl font-bold text-zinc-900 dark:text-zinc-50'>
                {title}
              </h2>
              {description && (
                <p className='text-sm text-zinc-500'>{description}</p>
              )}
            </div>
            {headerActions && <div>{headerActions}</div>}
          </div>
        </div>
      </div>
      <div className='mx-auto max-w-3xl'>
        <div className='relative z-0 px-4 pt-4'>
          <div className='divide-y divide-zinc-200 border-t border-zinc-200 dark:divide-zinc-800 dark:border-zinc-800'>
            {children}
          </div>
        </div>
      </div>
    </div>
  );
}

import { ChevronRight } from 'lucide-react';

export function SettingItem({
  label,
  description,
  children,
  icon: Icon,
  onClick,
}: {
  label: string;
  description?: string;
  children?: React.ReactNode;
  icon?: React.ElementType;
  onClick?: () => void;
}) {
  const content = (
    <>
      <div className='flex min-w-0 flex-1 items-center gap-4'>
        {Icon && (
          <div className='shrink-0 rounded-xl bg-zinc-100 p-2.5 dark:bg-zinc-800'>
            <Icon className='h-5 w-5 text-zinc-600 dark:text-zinc-400' />
          </div>
        )}
        <div className='min-w-0 flex-1 text-left'>
          <h4 className='truncate text-sm font-bold text-zinc-900 dark:text-zinc-100'>
            {label}
          </h4>
          {description && (
            <p className='mt-0.5 truncate text-xs leading-relaxed text-zinc-500'>
              {description}
            </p>
          )}
        </div>
      </div>
      <div className='ml-4 flex shrink-0 items-center gap-3'>{children}</div>
    </>
  );

  if (onClick) {
    return (
      <button
        onClick={onClick}
        className='group -mx-2 flex w-full items-center justify-between rounded-xl px-2 py-5 text-left transition-colors hover:bg-zinc-50/50 dark:hover:bg-zinc-900/30'
      >
        {content}
        <ChevronRight className='h-5 w-5 shrink-0 text-zinc-300 transition-colors group-hover:text-zinc-500' />
      </button>
    );
  }

  return (
    <div className='flex items-center justify-between py-6'>{content}</div>
  );
}
