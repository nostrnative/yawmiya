import { format } from 'date-fns';
import { MapPin, Bell, Repeat, Send, Loader2 } from 'lucide-react';
import { cn } from '@/lib/utils';
import { ParsedEvent } from '@/lib/nostr-utils';
import { Label } from '@/components/ui/label';
import { useState, useEffect } from 'react';
import { useAppStore } from '@/lib/store';
import { nostrApi, UserProfile } from '@/lib/api';
import InviteeList from './InviteeList';
import { MarkdownRenderer } from './Markdown';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { useRSVPs } from '@/hooks/useRSVPs';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

interface ViewEventModalProps {
  isOpen: boolean;
  onClose: () => void;
  event: ParsedEvent;
  isCreator?: boolean;
}

export default function ViewEventModal({
  isOpen,
  onClose,
  event,
  isCreator = false,
}: ViewEventModalProps) {
  const { activePubkey, getAllRelays } = useAppStore();
  const pubkey = activePubkey;
  const [inviteeProfiles, setInviteeProfiles] = useState<
    Record<string, UserProfile>
  >({});

  const isInvitee = event.invitees?.includes(pubkey || '');
  const [rsvpStatus, setRsvpStatus] = useState<
    'accepted' | 'declined' | 'tentative'
  >('accepted');
  const [rsvpFb, setRsvpFb] = useState<'free' | 'busy' | undefined>(undefined);
  const [rsvpContent, setRsvpContent] = useState('');

  const eventCoordinate =
    event.kind === 31922 || event.kind === 31923
      ? `${event.kind}:${event.pubkey}:${event.identifier}`
      : event.id;

  const { myRSVP, publishRSVP, rsvps, isPublishing, isLoading } = useRSVPs(
    eventCoordinate,
    event.pubkey
  );

  // Initialize RSVP form from existing RSVP
  useEffect(() => {
    if (myRSVP) {
      setRsvpStatus(myRSVP.status);
      setRsvpFb(myRSVP.fb);
      setRsvpContent(myRSVP.content || '');
    }
  }, [myRSVP]);

  // Fetch profiles for invitees
  useEffect(() => {
    if (isOpen && event.invitees && event.invitees.length > 0) {
      const fetchInvitees = async () => {
        const relays = getAllRelays();
        const fetched = await nostrApi.fetchProfiles(event.invitees, relays);
        const map: Record<string, UserProfile> = {};
        fetched.forEach((p) => (map[p.pubkey] = p));
        setInviteeProfiles((prev) => ({ ...prev, ...map }));
      };
      fetchInvitees();
    }
  }, [isOpen, event, getAllRelays]);

  const startDate = new Date(event.start * 1000);
  const endDate = event.end ? new Date(event.end * 1000) : null;

  const formatReminder = (minutes: number | undefined) => {
    if (!minutes || minutes === 0) return 'None';
    if (minutes < 60) return `${minutes} min before`;
    if (minutes < 1440) return `${Math.floor(minutes / 60)} hour(s) before`;
    return `${Math.floor(minutes / 1440)} day(s) before`;
  };

  const hasChanges =
    !myRSVP ||
    myRSVP.status !== rsvpStatus ||
    (myRSVP.fb ?? undefined) !==
      (rsvpStatus === 'declined' ? undefined : rsvpFb) ||
    (myRSVP.content || '') !== rsvpContent;

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className='flex max-h-[90vh] w-[95vw] flex-col gap-0 overflow-hidden rounded-2xl p-0 sm:max-w-[480px] sm:rounded-2xl'>
        <DialogHeader className='shrink-0 px-6 pt-6 pb-2'>
          <DialogTitle className='text-xl font-semibold'>
            Event Invitation
          </DialogTitle>
        </DialogHeader>

        <div className='flex-1 overflow-y-auto px-6 pb-6'>
          {isLoading ? (
            <div className='flex h-40 items-center justify-center'>
              <Loader2 className='h-8 w-8 animate-spin text-zinc-400' />
            </div>
          ) : (
            <div className='grid gap-5 py-4'>
              <div className='grid gap-2'>
                <Label className='text-xs font-semibold tracking-wider text-zinc-500 uppercase'>
                  Title
                </Label>
                <div className='flex items-center gap-2 rounded-xl border border-zinc-200 bg-zinc-50 p-3 text-lg font-medium dark:border-zinc-800 dark:bg-zinc-900/50 dark:text-zinc-100'>
                  <span className='flex-1'>{event.title}</span>
                  {event.parent && (
                    <Repeat className='h-5 w-5 text-indigo-600 opacity-70' />
                  )}
                </div>
              </div>

              {event.location && (
                <div className='grid gap-2'>
                  <Label className='flex items-center gap-2 text-xs font-semibold tracking-wider text-zinc-500 uppercase'>
                    <MapPin className='h-3.5 w-3.5' />
                    Location
                  </Label>
                  <div className='rounded-xl border border-zinc-200 bg-zinc-50 p-3 text-sm dark:border-zinc-800 dark:bg-zinc-900/50 dark:text-zinc-100'>
                    {event.location}
                  </div>
                </div>
              )}

              {event.description && (
                <div className='grid gap-2'>
                  <Label className='text-xs font-semibold tracking-wider text-zinc-500 uppercase'>
                    Description
                  </Label>
                  <div className='rounded-xl border border-zinc-200 bg-zinc-50 p-3 text-sm dark:border-zinc-800 dark:bg-zinc-900/50'>
                    <MarkdownRenderer source={event.description} />
                  </div>
                </div>
              )}

              <div className='grid grid-cols-2 gap-4'>
                <div className='grid gap-2'>
                  <Label className='text-xs font-semibold tracking-wider text-zinc-500 uppercase'>
                    Start
                  </Label>
                  <div className='rounded-xl border border-zinc-200 bg-zinc-50 p-3 dark:border-zinc-800 dark:bg-zinc-900/50 dark:text-zinc-100'>
                    <div className='text-sm font-medium'>
                      {format(startDate, 'MMM d, yyyy')}
                    </div>
                    {!event.isAllDay && (
                      <div className='text-xs text-zinc-500 dark:text-zinc-400'>
                        {format(startDate, 'h:mm a')}
                      </div>
                    )}
                  </div>
                </div>
                <div className='grid gap-2'>
                  <Label className='text-xs font-semibold tracking-wider text-zinc-500 uppercase'>
                    End
                  </Label>
                  <div className='rounded-xl border border-zinc-200 bg-zinc-50 p-3 dark:border-zinc-800 dark:bg-zinc-900/50 dark:text-zinc-100'>
                    <div className='text-sm font-medium'>
                      {endDate ? format(endDate, 'MMM d, yyyy') : 'Same day'}
                    </div>
                    {endDate && !event.isAllDay && (
                      <div className='text-xs text-zinc-500 dark:text-zinc-400'>
                        {format(endDate, 'h:mm a')}
                      </div>
                    )}
                  </div>
                </div>
              </div>

              <div className='grid gap-4'>
                <div className='grid gap-2'>
                  <Label className='flex items-center gap-2 text-xs font-semibold tracking-wider text-zinc-500 uppercase'>
                    <Bell className='h-3.5 w-3.5' />
                    Reminder
                  </Label>
                  <div className='rounded-xl border border-zinc-200 bg-zinc-50 p-3 text-sm dark:border-zinc-800 dark:bg-zinc-900/50 dark:text-zinc-100'>
                    {formatReminder(event.reminderMinutes)}
                  </div>
                </div>
              </div>

              {event.invitees && event.invitees.length > 0 && (
                <div className='grid gap-3'>
                  <Label className='text-xs font-semibold tracking-wider text-zinc-500 uppercase'>
                    Guests
                  </Label>
                  <div className='flex flex-wrap gap-2'>
                    <div className='rounded-full bg-green-50 px-3 py-1 text-xs font-medium text-green-700 dark:bg-green-900/20 dark:text-green-400'>
                      Accepted:{' '}
                      {rsvps.filter((r) => r.status === 'accepted').length}
                    </div>
                    <div className='rounded-full bg-red-50 px-3 py-1 text-xs font-medium text-red-700 dark:bg-red-900/20 dark:text-red-400'>
                      Declined:{' '}
                      {rsvps.filter((r) => r.status === 'declined').length}
                    </div>
                    <div className='rounded-full bg-yellow-50 px-3 py-1 text-xs font-medium text-yellow-700 dark:bg-yellow-900/20 dark:text-yellow-400'>
                      Tentative:{' '}
                      {rsvps.filter((r) => r.status === 'tentative').length}
                    </div>
                  </div>
                  {isCreator && (
                    <InviteeList
                      invitees={event.invitees}
                      rsvps={rsvps}
                      inviteeProfiles={inviteeProfiles}
                      className='mt-1'
                    />
                  )}
                </div>
              )}

              {!isCreator && isInvitee && (
                <div className='grid gap-5 border-t border-zinc-100 pt-6 dark:border-zinc-800'>
                  <div className='grid gap-2'>
                    <Label className='text-xs font-semibold tracking-wider text-zinc-500 uppercase'>
                      Your Response
                    </Label>
                    <div className='flex w-full rounded-xl border border-zinc-200 bg-zinc-100 p-1 dark:border-zinc-800 dark:bg-zinc-900'>
                      <button
                        type='button'
                        disabled={isPublishing}
                        onClick={() => setRsvpStatus('accepted')}
                        className={cn(
                          'flex-1 rounded-lg py-2 text-sm font-semibold transition-all',
                          rsvpStatus === 'accepted'
                            ? 'bg-green-600 text-white shadow-sm'
                            : 'text-zinc-500 hover:text-zinc-700 dark:text-zinc-400 dark:hover:text-zinc-300',
                          isPublishing && 'cursor-not-allowed opacity-50'
                        )}
                      >
                        Accept
                      </button>
                      <button
                        type='button'
                        disabled={isPublishing}
                        onClick={() => setRsvpStatus('tentative')}
                        className={cn(
                          'flex-1 rounded-lg py-2 text-sm font-semibold transition-all',
                          rsvpStatus === 'tentative'
                            ? 'bg-yellow-600 text-white shadow-sm'
                            : 'text-zinc-500 hover:text-zinc-700 dark:text-zinc-400 dark:hover:text-zinc-300',
                          isPublishing && 'cursor-not-allowed opacity-50'
                        )}
                      >
                        Tentative
                      </button>
                      <button
                        type='button'
                        disabled={isPublishing}
                        onClick={() => {
                          setRsvpStatus('declined');
                          setRsvpFb(undefined);
                        }}
                        className={cn(
                          'flex-1 rounded-lg py-2 text-sm font-semibold transition-all',
                          rsvpStatus === 'declined'
                            ? 'bg-red-600 text-white shadow-sm'
                            : 'text-zinc-500 hover:text-zinc-700 dark:text-zinc-400 dark:hover:text-zinc-300',
                          isPublishing && 'cursor-not-allowed opacity-50'
                        )}
                      >
                        Decline
                      </button>
                    </div>
                  </div>

                  {rsvpStatus !== 'declined' && (
                    <div className='grid gap-2'>
                      <Label className='text-xs font-semibold tracking-wider text-zinc-500 uppercase'>
                        Availability
                      </Label>
                      <div className='flex w-full rounded-xl border border-zinc-200 bg-zinc-100 p-1 dark:border-zinc-800 dark:bg-zinc-900'>
                        <button
                          type='button'
                          disabled={isPublishing}
                          onClick={() =>
                            setRsvpFb(rsvpFb === 'free' ? undefined : 'free')
                          }
                          className={cn(
                            'flex-1 rounded-lg py-2 text-sm font-semibold transition-all',
                            rsvpFb === 'free'
                              ? 'bg-blue-600 text-white shadow-sm'
                              : 'text-zinc-500 hover:text-zinc-700 dark:text-zinc-400 dark:hover:text-zinc-300',
                            isPublishing && 'cursor-not-allowed opacity-50'
                          )}
                        >
                          Free
                        </button>
                        <button
                          type='button'
                          disabled={isPublishing}
                          onClick={() =>
                            setRsvpFb(rsvpFb === 'busy' ? undefined : 'busy')
                          }
                          className={cn(
                            'flex-1 rounded-lg py-2 text-sm font-semibold transition-all',
                            rsvpFb === 'busy'
                              ? 'bg-orange-600 text-white shadow-sm'
                              : 'text-zinc-500 hover:text-zinc-700 dark:text-zinc-400 dark:hover:text-zinc-300',
                            isPublishing && 'cursor-not-allowed opacity-50'
                          )}
                        >
                          Busy
                        </button>
                      </div>
                      <p className='text-[11px] text-zinc-400'>
                        Free if you can still take other commitments, Busy if
                        unavailable.
                      </p>
                    </div>
                  )}

                  <div className='grid gap-2'>
                    <Label className='text-xs font-semibold tracking-wider text-zinc-500 uppercase'>
                      Note (optional)
                    </Label>
                    <Input
                      placeholder='Add a note to your RSVP...'
                      value={rsvpContent}
                      onChange={(e) => setRsvpContent(e.target.value)}
                      disabled={isPublishing}
                      className='h-10 rounded-xl dark:bg-zinc-900 dark:text-zinc-100'
                    />
                  </div>

                  <Button
                    onClick={async () => {
                      await publishRSVP({
                        status: rsvpStatus,
                        fb: rsvpStatus === 'declined' ? undefined : rsvpFb,
                        content: rsvpContent || undefined,
                      });
                    }}
                    disabled={isPublishing || !hasChanges}
                    className='h-10 w-full rounded-lg font-semibold shadow-lg shadow-indigo-500/20'
                  >
                    {isPublishing ? (
                      <>
                        <Loader2 className='mr-2 h-4 w-4 animate-spin' />
                        Saving...
                      </>
                    ) : (
                      <>
                        <Send className='mr-2 h-4 w-4' />
                        {myRSVP ? 'Update Response' : 'Save Response'}
                      </>
                    )}
                  </Button>
                </div>
              )}
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
