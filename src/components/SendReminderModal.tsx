import { useState, useEffect } from 'react';
import { Send, Mail, Plus, User, Check, Search } from 'lucide-react';
import { cn } from '@/lib/utils';
import { nostrApi } from '@/lib/api';
import { useAppStore } from '@/lib/store';
import { ParsedEvent } from '@/lib/nostr-utils';
import { format } from 'date-fns';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from '@/components/ui/dialog';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import ContactSelector from './ContactSelector';

interface SendReminderModalProps {
  event: ParsedEvent;
  onClose: () => void;
}

export default function SendReminderModal({
  event,
  onClose,
}: SendReminderModalProps) {
  const { activePubkey, accounts, emailSettings } = useAppStore();
  const activeAccount = activePubkey ? accounts[activePubkey] : null;
  const nsec = activeAccount?.nsec;
  const relays = activeAccount?.relays || [];
  const [selectedPubkeys, setSelectedPubkeys] = useState<string[]>([]);
  const [message, setMessage] = useState('');
  const [sending, setSending] = useState(false);

  // Check if SMTP is properly configured
  const isSmtpConfigured =
    emailSettings.smtp.host &&
    emailSettings.smtp.user &&
    emailSettings.smtp.pass &&
    emailSettings.smtp.from;

  // Check if LLM is properly configured
  const isLlmConfigured = !!emailSettings.llmInstruction;

  // Check if Service is properly configured
  const isServiceConfigured =
    emailSettings.serviceSettings.endpoint &&
    emailSettings.serviceSettings.apiKey;

  // Email Notification State
  const [emailMethod, setEmailMethod] = useState<
    'smtp' | 'llm' | 'service' | 'none'
  >(
    (event.emailMethod || emailSettings.method) === 'service'
      ? 'none'
      : event.emailMethod || emailSettings.method
  );

  // Reminder Channels State
  const [channels, setChannels] = useState<{ nostr: boolean; email: boolean }>({
    nostr: true,
    email: emailMethod !== 'none',
  });

  const [emailServicePayment, setEmailServicePayment] = useState<
    'ecash' | 'lightning'
  >(event.emailServicePayment || emailSettings.serviceSettings.paymentMethod);
  const [emailNotifications, setEmailNotifications] = useState<string[]>(
    event.emailNotifications || [
      ...(emailSettings?.publicEmails || []),
      ...(emailSettings?.privateEmails || []),
    ]
  );
  const [ccEmails, setCcEmails] = useState<string[]>([]);
  const [newEmail, setNewEmail] = useState('');
  const [newCcEmail, setNewCcEmail] = useState('');

  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const timeStr = format(new Date(event.start * 1000), 'PP p');
    setMessage(
      `${event.title}\nTime: ${timeStr}\n\n${event.description || ''}`
    );
  }, [event]);

  const handleSend = async () => {
    if (
      !nsec ||
      (selectedPubkeys.length === 0 && emailNotifications.length === 0) ||
      !message
    )
      return;
    setSending(true);
    setError(null);
    try {
      // 1. Send Nostr DMs
      if (channels.nostr) {
        for (const pk of selectedPubkeys) {
          const hexPubkey = pk.startsWith('npub')
            ? await nostrApi.parsePubkey(pk)
            : pk;
          await nostrApi.sendDirectMessage(nsec, hexPubkey, message, relays);
        }
      }

      // 2. Send Emails
      if (
        channels.email &&
        emailNotifications.length > 0 &&
        emailMethod !== 'none'
      ) {
        if (emailMethod === 'smtp') {
          // Validate SMTP settings
          const smtp = emailSettings.smtp;
          if (!smtp.host || !smtp.user || !smtp.pass || !smtp.from) {
            throw new Error(
              'SMTP settings not configured. Please configure SMTP in Email Settings.'
            );
          }

          // Send emails via SMTP
          for (const recipient of emailNotifications) {
            await nostrApi.sendEmail(
              {
                server: smtp.host,
                port: smtp.port,
                username: smtp.user,
                password: smtp.pass,
                from_email: smtp.from,
              },
              recipient,
              ccEmails,
              `${event.title}`,
              message
            );
          }
        } else if (emailMethod === 'llm') {
          const llmInstruction = emailSettings.llmInstruction;
          if (!llmInstruction) {
            throw new Error(
              'LLM settings not configured. Please configure LLM in Email Settings.'
            );
          }
          for (const recipient of emailNotifications) {
            await nostrApi.sendEmailViaLlm(
              {
                instruction: `${llmInstruction}\n\nEvent Description:\n${message}`,
              },
              recipient,
              ccEmails,
              `${event.title}`,
              message
            );
          }
        } else if (emailMethod === 'service') {
          const service = emailSettings.serviceSettings;
          if (!service.endpoint || !service.apiKey) {
            throw new Error(
              'Service settings not configured. Please configure Service in Email Settings.'
            );
          }
          for (const recipient of emailNotifications) {
            await nostrApi.sendEmailViaService(
              {
                endpoint: service.endpoint,
                api_key: service.apiKey,
                payment_method: emailServicePayment,
              },
              recipient,
              ccEmails,
              `${event.title}`,
              message
            );
          }
        }
      }

      onClose();
    } catch (e) {
      console.error(e);
      setError(
        e instanceof Error
          ? e.message
          : 'Failed to send reminder. Please try again.'
      );
    } finally {
      setSending(false);
    }
  };

  const handleAddEmail = () => {
    if (newEmail && !emailNotifications.includes(newEmail.trim())) {
      const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
      if (!emailRegex.test(newEmail.trim())) {
        alert('Please enter a valid email address');
        return;
      }
      setEmailNotifications([...emailNotifications, newEmail.trim()]);
      setNewEmail('');
    }
  };

  const handleAddCcEmail = () => {
    if (newCcEmail && !ccEmails.includes(newCcEmail.trim())) {
      const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
      if (!emailRegex.test(newCcEmail.trim())) {
        alert('Please enter a valid email address');
        return;
      }
      setCcEmails([...ccEmails, newCcEmail.trim()]);
      setNewCcEmail('');
    }
  };

  const toggleEmailRecipient = (email: string) => {
    if (emailNotifications.includes(email)) {
      setEmailNotifications(emailNotifications.filter((e) => e !== email));
    } else {
      setEmailNotifications([...emailNotifications, email]);
    }
  };

  const toggleCcRecipient = (email: string) => {
    if (ccEmails.includes(email)) {
      setCcEmails(ccEmails.filter((e) => e !== email));
    } else {
      setCcEmails([...ccEmails, email]);
    }
  };

  return (
    <Dialog open={true} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className='flex max-h-[80vh] w-full max-w-md flex-col overflow-hidden p-0 dark:bg-zinc-900'>
        <DialogHeader className='border-b border-zinc-200 p-4 dark:border-zinc-800'>
          <DialogTitle>Send Reminder</DialogTitle>
        </DialogHeader>

        <div className='flex flex-1 flex-col gap-4 overflow-y-auto p-4'>
          {/* Channel Selection */}
          <div className='flex gap-2 rounded-xl bg-zinc-100 p-1 dark:bg-zinc-800'>
            <button
              onClick={() =>
                setChannels({ ...channels, nostr: !channels.nostr })
              }
              className={cn(
                'flex flex-1 items-center justify-center gap-2 rounded-lg py-2 text-xs font-bold transition-all',
                channels.nostr
                  ? 'bg-white text-indigo-600 shadow-sm dark:bg-zinc-700'
                  : 'text-zinc-500'
              )}
            >
              <User size={14} />
              Nostr
            </button>
            <button
              onClick={() =>
                setChannels({ ...channels, email: !channels.email })
              }
              className={cn(
                'flex flex-1 items-center justify-center gap-2 rounded-lg py-2 text-xs font-bold transition-all',
                channels.email
                  ? 'bg-white text-indigo-600 shadow-sm dark:bg-zinc-700'
                  : 'text-zinc-500'
              )}
            >
              <Mail size={14} />
              Email
            </button>
          </div>

          {channels.nostr && (
            <div className='animate-in fade-in slide-in-from-top-1 grid gap-2'>
              <Label className='text-[10px] font-black text-zinc-400 uppercase'>
                Nostr Contacts
              </Label>
              <ContactSelector
                selectedPubkeys={selectedPubkeys}
                onSelect={setSelectedPubkeys}
                multiple
              />
            </div>
          )}

          {channels.email && (
            <div className='animate-in fade-in slide-in-from-top-1 grid gap-4 border-t border-zinc-100 pt-4 dark:border-zinc-800'>
              <div className='grid gap-2'>
                <Label className='flex items-center gap-2 text-[10px] font-black text-zinc-400 uppercase'>
                  <Mail className='h-3.5 w-3.5' />
                  Email Settings
                </Label>
                <div className='flex gap-2'>
                  <Select
                    value={emailMethod}
                    onValueChange={(val) =>
                      setEmailMethod(val as 'smtp' | 'llm' | 'service' | 'none')
                    }
                    disabled={sending}
                  >
                    <SelectTrigger className='h-10 flex-1 rounded-xl dark:bg-zinc-800'>
                      <SelectValue placeholder='Method' />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value='none'>None</SelectItem>
                      <SelectItem value='smtp'>SMTP</SelectItem>
                      <SelectItem value='llm'>LLM</SelectItem>
                      <SelectItem value='service' disabled>
                        Pay per email (Coming Soon)
                      </SelectItem>
                    </SelectContent>
                  </Select>

                  {emailMethod === 'service' && (
                    <Select
                      value={emailServicePayment}
                      onValueChange={(val) =>
                        setEmailServicePayment(val as 'ecash' | 'lightning')
                      }
                      disabled={sending}
                    >
                      <SelectTrigger className='h-10 flex-1 rounded-xl dark:bg-zinc-800'>
                        <SelectValue placeholder='Payment' />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value='lightning'>Lightning</SelectItem>
                        <SelectItem value='ecash'>eCash</SelectItem>
                      </SelectContent>
                    </Select>
                  )}
                </div>
              </div>

              {emailMethod !== 'none' && (
                <div className='animate-in fade-in slide-in-from-top-1 space-y-4'>
                  {emailMethod === 'smtp' && !isSmtpConfigured && (
                    <div className='rounded-lg bg-amber-50 p-3 text-xs text-amber-700 dark:bg-amber-900/20 dark:text-amber-400'>
                      <p className='font-bold'>SMTP not configured</p>
                      <p className='text-[10px] opacity-80'>
                        Please configure SMTP settings in Email Settings before
                        sending emails.
                      </p>
                    </div>
                  )}
                  {emailMethod === 'llm' && !isLlmConfigured && (
                    <div className='rounded-lg bg-amber-50 p-3 text-xs text-amber-700 dark:bg-amber-900/20 dark:text-amber-400'>
                      <p className='font-bold'>LLM not configured</p>
                      <p className='text-[10px] opacity-80'>
                        Please configure LLM instruction in Email Settings
                        before sending emails.
                      </p>
                    </div>
                  )}
                  {emailMethod === 'service' && !isServiceConfigured && (
                    <div className='rounded-lg bg-amber-50 p-3 text-xs text-amber-700 dark:bg-amber-900/20 dark:text-amber-400'>
                      <p className='font-bold'>Service not configured</p>
                      <p className='text-[10px] opacity-80'>
                        Please configure Service endpoint and API key in Email
                        Settings before sending emails.
                      </p>
                    </div>
                  )}
                  <div className='space-y-3'>
                    <div className='flex gap-2'>
                      <div className='relative flex-1'>
                        <Search
                          size={16}
                          className='absolute top-1/2 left-3 -translate-y-1/2 text-zinc-400'
                        />
                        <Input
                          type='email'
                          value={newEmail}
                          onChange={(e) => setNewEmail(e.target.value)}
                          onKeyDown={(e) =>
                            e.key === 'Enter' && handleAddEmail()
                          }
                          placeholder='Search or add email...'
                          className='h-10 rounded-xl bg-zinc-50 pl-10 dark:bg-zinc-800'
                          disabled={sending}
                        />
                      </div>
                      <Button
                        type='button'
                        size='icon'
                        variant='outline'
                        className='h-10 w-10 shrink-0 rounded-xl'
                        onClick={handleAddEmail}
                        disabled={sending}
                      >
                        <Plus className='h-4 w-4' />
                      </Button>
                    </div>

                    <div className='max-h-48 space-y-1 overflow-y-auto rounded-xl border border-zinc-100 bg-zinc-50/50 p-1 dark:border-zinc-800 dark:bg-zinc-900/30'>
                      {/* Current Notification Selection (Selected Items) */}
                      {emailNotifications.map((email) => (
                        <button
                          key={email}
                          type='button'
                          onClick={() => toggleEmailRecipient(email)}
                          className='flex w-full items-center gap-3 rounded-lg bg-zinc-100 p-2 transition-all dark:bg-zinc-800'
                        >
                          <div className='flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-zinc-200 dark:bg-zinc-700'>
                            <Mail size={14} className='text-indigo-600' />
                          </div>
                          <span className='flex-1 truncate text-left text-xs font-bold text-indigo-600'>
                            {email}
                          </span>
                          <div className='flex h-5 w-5 items-center justify-center rounded-full border border-indigo-600 bg-indigo-600 text-white'>
                            <Check size={12} />
                          </div>
                        </button>
                      ))}

                      {/* Filtered Saved Emails (Not yet selected) */}
                      {[
                        ...(emailSettings?.publicEmails || []),
                        ...(emailSettings?.privateEmails || []),
                      ]
                        .filter(
                          (e) =>
                            !emailNotifications.includes(e) &&
                            (newEmail === '' ||
                              e.toLowerCase().includes(newEmail.toLowerCase()))
                        )
                        .map((email) => (
                          <button
                            key={email}
                            type='button'
                            onClick={() => toggleEmailRecipient(email)}
                            className='group flex w-full items-center gap-3 rounded-lg p-2 transition-all hover:bg-zinc-100 dark:hover:bg-zinc-800'
                          >
                            <div className='flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-zinc-200 dark:bg-zinc-700'>
                              <Mail size={14} className='text-zinc-400' />
                            </div>
                            <span className='flex-1 truncate text-left text-xs font-bold text-zinc-600 dark:text-zinc-400'>
                              {email}
                            </span>
                            <div className='flex h-5 w-5 items-center justify-center rounded-full border border-zinc-300 transition-all group-hover:border-indigo-500 dark:border-zinc-600' />
                          </button>
                        ))}

                      {newEmail === '' &&
                        emailNotifications.length === 0 &&
                        (emailSettings?.publicEmails?.length || 0) +
                          (emailSettings?.privateEmails?.length || 0) ===
                          0 && (
                          <div className='py-8 text-center text-xs text-zinc-500'>
                            No emails saved. Type to add one.
                          </div>
                        )}
                    </div>
                  </div>

                  <div className='space-y-3 border-t border-zinc-100 pt-3 dark:border-zinc-800'>
                    <Label className='text-[10px] font-black text-zinc-400 uppercase'>
                      CC Recipients
                    </Label>
                    <div className='flex gap-2'>
                      <div className='relative flex-1'>
                        <Search
                          size={16}
                          className='absolute top-1/2 left-3 -translate-y-1/2 text-zinc-400'
                        />
                        <Input
                          type='email'
                          value={newCcEmail}
                          onChange={(e) => setNewCcEmail(e.target.value)}
                          onKeyDown={(e) =>
                            e.key === 'Enter' && handleAddCcEmail()
                          }
                          placeholder='Add CC email...'
                          className='h-10 rounded-xl bg-zinc-50 pl-10 dark:bg-zinc-800'
                          disabled={sending}
                        />
                      </div>
                      <Button
                        type='button'
                        size='icon'
                        variant='outline'
                        className='h-10 w-10 shrink-0 rounded-xl'
                        onClick={handleAddCcEmail}
                        disabled={sending}
                      >
                        <Plus className='h-4 w-4' />
                      </Button>
                    </div>

                    <div className='max-h-32 space-y-1 overflow-y-auto rounded-xl border border-zinc-100 bg-zinc-50/50 p-1 dark:border-zinc-800 dark:bg-zinc-900/30'>
                      {/* Current CC Selection */}
                      {ccEmails.map((email) => (
                        <button
                          key={email}
                          type='button'
                          onClick={() => toggleCcRecipient(email)}
                          className='flex w-full items-center gap-3 rounded-lg bg-zinc-100 p-2 transition-all dark:bg-zinc-800'
                        >
                          <div className='flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-zinc-200 dark:bg-zinc-700'>
                            <Mail size={14} className='text-indigo-600' />
                          </div>
                          <span className='flex-1 truncate text-left text-xs font-bold text-indigo-600'>
                            {email}
                          </span>
                          <div className='flex h-5 w-5 items-center justify-center rounded-full border border-indigo-600 bg-indigo-600 text-white'>
                            <Check size={12} />
                          </div>
                        </button>
                      ))}

                      {/* Filtered Saved Emails for CC (Not yet selected as CC or Primary) */}
                      {[
                        ...(emailSettings?.publicEmails || []),
                        ...(emailSettings?.privateEmails || []),
                      ]
                        .filter(
                          (e) =>
                            !ccEmails.includes(e) &&
                            !emailNotifications.includes(e) &&
                            (newCcEmail === '' ||
                              e
                                .toLowerCase()
                                .includes(newCcEmail.toLowerCase()))
                        )
                        .map((email) => (
                          <button
                            key={email}
                            type='button'
                            onClick={() => toggleCcRecipient(email)}
                            className='group flex w-full items-center gap-3 rounded-lg p-2 transition-all hover:bg-zinc-100 dark:hover:bg-zinc-800'
                          >
                            <div className='flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-zinc-200 dark:bg-zinc-700'>
                              <Mail size={14} className='text-zinc-400' />
                            </div>
                            <span className='flex-1 truncate text-left text-xs font-bold text-zinc-600 dark:text-zinc-400'>
                              {email}
                            </span>
                            <div className='flex h-5 w-5 items-center justify-center rounded-full border border-zinc-300 transition-all group-hover:border-indigo-500 dark:border-zinc-600' />
                          </button>
                        ))}

                      {newCcEmail === '' &&
                        ccEmails.length === 0 &&
                        (emailSettings?.publicEmails?.length || 0) +
                          (emailSettings?.privateEmails?.length || 0) ===
                          0 && (
                          <div className='py-4 text-center text-[10px] text-zinc-400'>
                            No CC recipients added.
                          </div>
                        )}
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Message Preview */}
          <div className='border-t border-zinc-100 pt-4 dark:border-zinc-800'>
            <label className='mb-1 block text-[10px] font-black text-zinc-400 uppercase'>
              Message Body
            </label>
            <textarea
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              className='h-24 w-full resize-none rounded-xl border border-zinc-200 bg-zinc-50 p-2 text-sm outline-none focus:border-indigo-500 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-100'
            />
          </div>

          {error && (
            <div className='rounded-lg bg-red-50 p-2 text-sm text-red-600 dark:bg-red-900/20 dark:text-red-400'>
              {error}
            </div>
          )}

          {/* Buttons - now inside scrollable content */}
          <DialogFooter className='border-t border-zinc-200 p-4 dark:border-zinc-800'>
            <div className='flex justify-between'>
              <Button variant='outline' onClick={onClose}>
                Cancel
              </Button>
              <Button
                onClick={handleSend}
                disabled={
                  (selectedPubkeys.length === 0 &&
                    emailNotifications.length === 0) ||
                  sending ||
                  (channels.email &&
                    emailMethod === 'smtp' &&
                    !isSmtpConfigured) ||
                  (channels.email &&
                    emailMethod === 'llm' &&
                    !isLlmConfigured) ||
                  (channels.email &&
                    emailMethod === 'service' &&
                    !isServiceConfigured)
                }
                className='gap-2'
              >
                <Send className='h-4 w-4' />
                {sending ? 'Sending...' : 'Send'}
              </Button>
            </div>
          </DialogFooter>
        </div>
      </DialogContent>
    </Dialog>
  );
}
