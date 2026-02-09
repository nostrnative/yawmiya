import { useAppStore } from '@/lib/store';
import { SettingPage } from './shared';
import { Mail, CheckCircle2, AlertCircle } from 'lucide-react';
import { MarkdownEditor } from '../Markdown';

export function EmailSettings({ onBack }: { onBack: () => void }) {
  const { emailSettings, setEmailSettings } = useAppStore();

  // Check if SMTP is properly configured
  const isSmtpConfigured =
    emailSettings.smtp.host &&
    emailSettings.smtp.user &&
    emailSettings.smtp.pass &&
    emailSettings.smtp.from;

  return (
    <SettingPage
      title='Email Integration'
      description='Configure your preferred email sending methods.'
      onBack={onBack}
    >
      <div className='divide-y divide-zinc-200 dark:divide-zinc-800'>
        {/* SMTP Section */}
        <div className='py-8'>
          <div className='mb-6 flex items-center justify-between gap-3'>
            <div className='flex items-center gap-3'>
              <div className='rounded-xl bg-indigo-50 p-2.5 dark:bg-indigo-900/20'>
                <Mail className='h-5 w-5 text-indigo-600 dark:text-indigo-400' />
              </div>
              <div>
                <h4 className='text-sm font-bold text-zinc-900 dark:text-zinc-100'>
                  SMTP Configuration
                </h4>
                <p className='text-xs text-zinc-500'>
                  Use your own email server to send notifications.
                </p>
              </div>
            </div>
            {isSmtpConfigured ? (
              <div className='flex items-center gap-1.5 rounded-full bg-emerald-50 px-3 py-1.5 text-xs font-bold text-emerald-600 dark:bg-emerald-900/20 dark:text-emerald-400'>
                <CheckCircle2 size={14} />
                Configured
              </div>
            ) : (
              <div className='flex items-center gap-1.5 rounded-full bg-amber-50 px-3 py-1.5 text-xs font-bold text-amber-600 dark:bg-amber-900/20 dark:text-amber-400'>
                <AlertCircle size={14} />
                Not Configured
              </div>
            )}
          </div>
          <div className='rounded-2xl border border-zinc-100 bg-zinc-50/50 p-6 dark:border-zinc-800 dark:bg-zinc-900/30'>
            <div className='space-y-4'>
              <div className='grid grid-cols-2 gap-4'>
                <div className='space-y-1.5'>
                  <label className='text-[10px] font-black text-zinc-400 uppercase'>
                    SMTP Host
                  </label>
                  <input
                    type='text'
                    value={emailSettings.smtp.host}
                    onChange={(e) =>
                      setEmailSettings({
                        smtp: { ...emailSettings.smtp, host: e.target.value },
                      })
                    }
                    className='w-full rounded-lg bg-zinc-100 px-3 py-2 text-sm dark:bg-zinc-800'
                    placeholder='smtp.example.com'
                  />
                </div>
                <div className='space-y-1.5'>
                  <label className='text-[10px] font-black text-zinc-400 uppercase'>
                    Port
                  </label>
                  <input
                    type='number'
                    value={emailSettings.smtp.port}
                    onChange={(e) =>
                      setEmailSettings({
                        smtp: {
                          ...emailSettings.smtp,
                          port: parseInt(e.target.value),
                        },
                      })
                    }
                    className='w-full rounded-lg bg-zinc-100 px-3 py-2 text-sm dark:bg-zinc-800'
                  />
                </div>
              </div>
              <div className='grid grid-cols-2 gap-4'>
                <div className='space-y-1.5'>
                  <label className='text-[10px] font-black text-zinc-400 uppercase'>
                    User / Email
                  </label>
                  <input
                    type='text'
                    value={emailSettings.smtp.user}
                    onChange={(e) =>
                      setEmailSettings({
                        smtp: { ...emailSettings.smtp, user: e.target.value },
                      })
                    }
                    className='w-full rounded-lg bg-zinc-100 px-3 py-2 text-sm dark:bg-zinc-800'
                  />
                </div>
                <div className='space-y-1.5'>
                  <label className='text-[10px] font-black text-zinc-400 uppercase'>
                    Password
                  </label>
                  <input
                    type='password'
                    value={emailSettings.smtp.pass}
                    onChange={(e) =>
                      setEmailSettings({
                        smtp: { ...emailSettings.smtp, pass: e.target.value },
                      })
                    }
                    className='w-full rounded-lg bg-zinc-100 px-3 py-2 text-sm dark:bg-zinc-800'
                  />
                </div>
              </div>
              <div className='space-y-1.5'>
                <label className='text-[10px] font-black text-zinc-400 uppercase'>
                  From Email
                </label>
                <input
                  type='email'
                  value={emailSettings.smtp.from}
                  onChange={(e) =>
                    setEmailSettings({
                      smtp: { ...emailSettings.smtp, from: e.target.value },
                    })
                  }
                  className='w-full rounded-lg bg-zinc-100 px-3 py-2 text-sm dark:bg-zinc-800'
                  placeholder='sender@example.com'
                />
              </div>
            </div>
          </div>
        </div>

        {/* LLM Section */}
        <div className='py-8'>
          <div className='mb-6 flex items-center gap-3'>
            <div className='rounded-xl bg-violet-50 p-2.5 dark:bg-violet-900/20'>
              <Mail className='h-5 w-5 text-violet-600 dark:text-violet-400' />
            </div>
            <div>
              <h4 className='text-sm font-bold text-zinc-900 dark:text-zinc-100'>
                LLM Agent Instructions
              </h4>
              <p className='text-xs text-zinc-500'>
                Define how the agent drafts emails based on event data.
              </p>
            </div>
          </div>
          <div className='rounded-2xl border border-zinc-100 bg-zinc-50/50 p-6 dark:border-zinc-800 dark:bg-zinc-900/30'>
            <div className='space-y-4'>
              <div className='space-y-1.5'>
                <label className='text-[10px] font-black text-zinc-400 uppercase'>
                  Instructions
                </label>
                <MarkdownEditor
                  value={emailSettings.llmInstruction}
                  onChange={(val) =>
                    setEmailSettings({ llmInstruction: val || '' })
                  }
                  height={200}
                />
              </div>
            </div>
          </div>
        </div>

        {/* Paid Service Section */}
        <div className='py-8'>
          <div className='mb-6 flex items-center gap-3'>
            <div className='rounded-xl bg-emerald-50 p-2.5 dark:bg-emerald-900/20'>
              <Mail className='h-5 w-5 text-emerald-600 dark:text-emerald-400' />
            </div>
            <div>
              <h4 className='text-sm font-bold text-zinc-900 dark:text-zinc-100'>
                Pay per email (Coming Soon)
              </h4>
              <p className='text-xs text-zinc-500'>
                External service to handle your emails. This is a pay-per-mail
                feature where you can pay with eCash or Lightning to reach
                users.
              </p>
            </div>
          </div>
          <div className='pointer-events-none rounded-2xl border border-zinc-100 bg-zinc-50/50 p-6 opacity-50 grayscale dark:border-zinc-800 dark:bg-zinc-900/30'>
            <div className='space-y-4'>
              <div className='space-y-1.5'>
                <label className='text-[10px] font-black text-zinc-400 uppercase'>
                  Service Endpoint
                </label>
                <input
                  type='text'
                  disabled
                  value={emailSettings.serviceSettings.endpoint}
                  onChange={(e) =>
                    setEmailSettings({
                      serviceSettings: {
                        ...emailSettings.serviceSettings,
                        endpoint: e.target.value,
                      },
                    })
                  }
                  className='w-full rounded-lg bg-zinc-100 px-3 py-2 text-sm dark:bg-zinc-800'
                  placeholder='https://api.email-service.com'
                />
              </div>
            </div>
          </div>
        </div>
      </div>
    </SettingPage>
  );
}
