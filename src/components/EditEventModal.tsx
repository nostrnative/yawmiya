import { useState, useEffect } from 'react';
import {
  format,
  addMonths,
  addYears,
  addWeeks,
  addDays,
  isAfter,
  differenceInCalendarDays,
  isSameDay,
} from 'date-fns';
import { fromZonedTime, formatInTimeZone } from 'date-fns-tz';
import {
  Trash2,
  Calendar as CalendarIcon,
  MapPin,
  Bell,
  Repeat,
  Send,
  Check,
  X,
  HelpCircle,
  Lock,
  Loader2,
  Copy,
  Ghost,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { ParsedEvent } from '@/lib/nostr-utils';
import { nostrApi, UserProfile, CalendarEventRequest } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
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
import { Switch } from '@/components/ui/switch';
import { useRSVPs } from '@/hooks/useRSVPs';
import { useEventMutations } from '@/hooks/events/use-event-mutations';
import { useGroups } from '@/hooks/useGroups';
import { resolveTargetGroup } from '@/lib/groups';
import { useAppStore } from '@/lib/store';
import SendReminderModal from './SendReminderModal';
import { PrivateCalendarPicker } from './PrivateCalendarPicker';
import ContactSelector from './ContactSelector';
import InviteeList from './InviteeList';
import TimezoneSelector from './TimezoneSelector';
import ReminderSelector from './ReminderSelector';
import { MarkdownEditor } from './Markdown';

const PRESET_COLORS = [
  '#ef4444', // Red
  '#f97316', // Orange
  '#f59e0b', // Amber
  '#eab308', // Yellow
  '#84cc16', // Lime
  '#22c55e', // Green
  '#10b981', // Emerald
  '#06b6d4', // Cyan
  '#0ea5e9', // Sky
  '#3b82f6', // Blue
  '#6366f1', // Indigo
  '#a855f7', // Purple
  '#d946ef', // Fuchsia
  '#ec4899', // Pink
  '#f43f5e', // Rose
  '#71717a', // Zinc
];

interface EditEventModalProps {
  isOpen: boolean;
  onClose: () => void;
  selectedDate: Date | null;
  initialEndDate?: Date | undefined;
  initialEvent: ParsedEvent | null;
  calendars: { identifier: string; name: string }[];
  defaultCalendarId: string | null;
  onEventPublished: (events: CalendarEventRequest[]) => Promise<void>;
  onEventDeleted: (id: string | string[]) => Promise<void>;
  events: ParsedEvent[];
}

export default function EditEventModal({
  isOpen,
  onClose,
  selectedDate,
  initialEndDate,
  initialEvent,
  calendars,
  defaultCalendarId,
  onEventPublished,
  onEventDeleted,
  events,
}: EditEventModalProps) {
  // Form State
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [location, setLocation] = useState('');
  const [calendarId, setCalendarId] = useState(
    'personal-placeholder-internal-id'
  );
  const [color, setColor] = useState('#3b82f6');

  // Date/Time State
  const [eventType, setEventType] = useState<'time' | 'date'>('date');
  const [startDateStr, setStartDateStr] = useState('');
  const [startTimeStr, setStartTimeStr] = useState('09:00');
  const [endDateStr, setEndDateStr] = useState('');
  const [endTimeStr, setEndTimeStr] = useState('10:00');
  const [startTzid, setStartTzid] = useState('');
  const [endTzid, setEndTzid] = useState('');
  const [useSeparateEndTzid, setUseSeparateEndTzid] = useState(false);

  // Recurrance & Reminder
  const [reminderMinutes, setReminderMinutes] = useState(0);
  const [repeatFreq, setRepeatFreq] = useState('none');
  const [repeatUntil, setRepeatUntil] = useState('');

  // Private State
  const [isPrivate, setIsPrivate] = useState(false);
  const [isInvisible, setIsInvisible] = useState(false);
  // Chosen private calendar for a new invisible event (undefined: personal).
  const [chosenGroupPk, setChosenGroupPk] = useState<string | undefined>();
  const { groups: privateCalendars } = useGroups({
    enabled: isOpen && isInvisible,
  });
  const targetGroupPk = resolveTargetGroup(
    privateCalendars,
    initialEvent?.groupPk,
    chosenGroupPk
  );

  // UI State
  const { activePubkey, getAllRelays } = useAppStore();
  const { deleteEventMutation } = useEventMutations();
  const pubkey = activePubkey;
  const [showReminderModal, setShowReminderModal] = useState(false);
  const [selectedInvitees, setSelectedInvitees] = useState<
    { hex: string; npub: string }[]
  >([]);
  const [inviteeProfiles, setInviteeProfiles] = useState<
    Record<string, UserProfile>
  >({});
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [deleteFuture, setDeleteFuture] = useState(false);
  const [showUpdateConfirm, setShowUpdateConfirm] = useState(false);
  const [updateFuture, setUpdateFuture] = useState(false);
  const [showRawEvent, setShowRawEvent] = useState(false);
  const isEdit = !!initialEvent && !!initialEvent.id;

  // Track if any field has changed from the initial event
  const [hasChanges, setHasChanges] = useState(false);

  useEffect(() => {
    if (!isEdit) {
      setHasChanges(true); // Always allow "Save" for new events
      return;
    }

    const checkChanges = () => {
      // If the event has an oldEventId, it's being moved or copied with intent to change,
      // so we should treat it as having changes immediately.
      if (initialEvent.oldEventId) {
        setHasChanges(true);
        return;
      }

      const changed =
        title !== initialEvent.title ||
        description !== initialEvent.description ||
        location !== initialEvent.location ||
        calendarId !==
          (initialEvent.calendarIds[0] || 'personal-placeholder-internal-id') ||
        color !== (initialEvent.color || '#3b82f6') ||
        reminderMinutes !== (initialEvent.reminderMinutes || 0) ||
        repeatFreq !== (initialEvent.freq || 'none') ||
        isPrivate !== (initialEvent.isPrivate || false) ||
        isInvisible !== (initialEvent.is_invisible || false) ||
        eventType !== (initialEvent.isAllDay ? 'date' : 'time') ||
        startDateStr !== (startDateStr_initial || '') ||
        endDateStr !== (endDateStr_initial || '') ||
        (eventType === 'time' &&
          (startTimeStr !== (startTimeStr_initial || '') ||
            endTimeStr !== (endTimeStr_initial || ''))) ||
        startTzid !== (initialEvent.startTzid || '') ||
        endTzid !== (initialEvent.endTzid || '') ||
        selectedInvitees.length !== initialEvent.invitees.length ||
        !selectedInvitees.every(
          (inv) =>
            initialEvent.invitees.includes(inv.hex) ||
            initialEvent.invitees.includes(inv.npub)
        );

      setHasChanges(changed);
    };

    // We need the initial formatted strings to compare against
    const displayTimeZone = initialEvent.startTzid || 'UTC';
    const start = new Date(initialEvent.start * 1000);
    const startDateStr_initial = formatInTimeZone(
      start,
      displayTimeZone,
      'yyyy-MM-dd'
    );
    let endDateStr_initial = '';
    let startTimeStr_initial = '';
    let endTimeStr_initial = '';

    if (initialEvent.isAllDay) {
      if (initialEvent.end) {
        const endDisplayTimeZone = initialEvent.endTzid || displayTimeZone;
        endDateStr_initial = formatInTimeZone(
          new Date(initialEvent.end * 1000),
          endDisplayTimeZone,
          'yyyy-MM-dd'
        );
      } else {
        endDateStr_initial = startDateStr_initial;
      }
    } else {
      startTimeStr_initial = formatInTimeZone(start, displayTimeZone, 'HH:mm');
      if (initialEvent.end) {
        const endDisplayTimeZone = initialEvent.endTzid || displayTimeZone;
        const end = new Date(initialEvent.end * 1000);
        endDateStr_initial = formatInTimeZone(
          end,
          endDisplayTimeZone,
          'yyyy-MM-dd'
        );
        endTimeStr_initial = formatInTimeZone(end, endDisplayTimeZone, 'HH:mm');
      } else {
        endDateStr_initial = startDateStr_initial;
      }
    }

    checkChanges();
  }, [
    isEdit,
    title,
    description,
    location,
    calendarId,
    color,
    reminderMinutes,
    repeatFreq,
    repeatUntil,
    isPrivate,
    isInvisible,
    eventType,
    startDateStr,
    startTimeStr,
    endDateStr,
    endTimeStr,
    startTzid,
    endTzid,
    selectedInvitees,
    initialEvent,
  ]);

  // RSVP Logic
  const eventCoordinate =
    initialEvent && (initialEvent.kind === 31922 || initialEvent.kind === 31923)
      ? `${initialEvent.kind}:${initialEvent.pubkey}:${initialEvent.identifier}`
      : initialEvent?.id;

  const { rsvps, publishRSVP, myRSVP, isPublishing } = useRSVPs(
    eventCoordinate,
    initialEvent?.pubkey
  );
  const isCreator = initialEvent?.pubkey === pubkey;

  // Fetch profiles for invitees
  useEffect(() => {
    if (isOpen && selectedInvitees.length > 0) {
      const fetchInvitees = async () => {
        const relays = getAllRelays();
        const hexKeys = selectedInvitees.map((i) => i.hex);
        // Only fetch profiles we don't have yet
        const missingPubkeys = hexKeys.filter((pk) => !inviteeProfiles[pk]);
        if (missingPubkeys.length === 0) return;

        const fetched = await nostrApi.fetchProfiles(missingPubkeys, relays);
        const map: Record<string, UserProfile> = {};
        fetched.forEach((p) => (map[p.pubkey] = p));
        setInviteeProfiles((prev) => ({ ...prev, ...map }));

        // Backfill npub from fetched profiles
        setSelectedInvitees((prev) =>
          prev.map((inv) => {
            if (!inv.npub && map[inv.hex]?.npub) {
              return { ...inv, npub: map[inv.hex].npub! };
            }
            return inv;
          })
        );
      };
      fetchInvitees();
    }
  }, [isOpen, selectedInvitees, getAllRelays, inviteeProfiles]);

  // Initialize form when modal opens or props change
  useEffect(() => {
    if (isOpen && selectedDate) {
      if (initialEvent) {
        // Edit Mode
        setTitle(initialEvent.title);
        setDescription(initialEvent.description);
        setLocation(initialEvent.location || '');
        setCalendarId(
          initialEvent.calendarIds[0] || 'personal-placeholder-internal-id'
        );
        setColor(initialEvent.color || '#3b82f6');
        setReminderMinutes(initialEvent.reminderMinutes || 0);
        // Convert invitees: npub→hex, hex stays hex
        Promise.all(
          initialEvent.invitees
            .filter((pk) => !!pk)
            .map(async (pk) => {
              if (pk.startsWith('npub')) {
                const hex = await nostrApi.npubToHex(pk);
                return { hex, npub: pk };
              }
              return { hex: pk, npub: '' };
            })
        ).then(setSelectedInvitees);
        setStartTzid(initialEvent.startTzid || '');
        setEndTzid(initialEvent.endTzid || '');
        setUseSeparateEndTzid(
          !!initialEvent.endTzid &&
            initialEvent.endTzid !== initialEvent.startTzid
        );
        // Detect frequency and until date from series if missing on current occurrence
        const freq =
          initialEvent.freq ||
          events.find((e) => e.parent === initialEvent.parent && e.freq)
            ?.freq ||
          'none';
        setRepeatFreq(freq);

        const until =
          initialEvent.until ||
          events.find((e) => e.parent === initialEvent.parent && e.until)
            ?.until;
        setRepeatUntil(until ? format(until * 1000, 'yyyy-MM-dd') : '');

        setIsPrivate(initialEvent.isPrivate || false);
        setIsInvisible(initialEvent.is_invisible || false);

        // When editing, display times in the event's dedicated timezone
        const displayTimeZone = initialEvent.startTzid || 'UTC';
        const start = new Date(initialEvent.start * 1000);
        setStartDateStr(formatInTimeZone(start, displayTimeZone, 'yyyy-MM-dd'));

        if (initialEvent.isAllDay) {
          setEventType('date');
          setStartTimeStr('');
          setEndTimeStr('');
          if (initialEvent.end) {
            const endDisplayTimeZone = initialEvent.endTzid || displayTimeZone;
            setEndDateStr(
              formatInTimeZone(
                new Date(initialEvent.end * 1000),
                endDisplayTimeZone,
                'yyyy-MM-dd'
              )
            );
          } else {
            setEndDateStr(
              formatInTimeZone(start, displayTimeZone, 'yyyy-MM-dd')
            );
          }
        } else {
          setEventType('time');
          setStartTimeStr(formatInTimeZone(start, displayTimeZone, 'HH:mm'));
          if (initialEvent.end) {
            const endDisplayTimeZone = initialEvent.endTzid || displayTimeZone;
            const end = new Date(initialEvent.end * 1000);
            setEndDateStr(
              formatInTimeZone(end, endDisplayTimeZone, 'yyyy-MM-dd')
            );
            setEndTimeStr(formatInTimeZone(end, endDisplayTimeZone, 'HH:mm'));
          } else {
            setEndDateStr(
              formatInTimeZone(start, displayTimeZone, 'yyyy-MM-dd')
            );
            setEndTimeStr('');
          }
        }
      } else {
        // Create Mode
        resetForm();
        const displayTimeZone = 'UTC';
        setStartTzid(displayTimeZone);
        setStartDateStr(
          formatInTimeZone(selectedDate, displayTimeZone, 'yyyy-MM-dd')
        );
        setEndDateStr(
          formatInTimeZone(selectedDate, displayTimeZone, 'yyyy-MM-dd')
        );
        setCalendarId(defaultCalendarId || 'personal-placeholder-internal-id');

        const hasSpecificTime =
          selectedDate.getHours() !== 0 || selectedDate.getMinutes() !== 0;

        if (hasSpecificTime) {
          // Clicked a specific time slot — use that time
          setEventType('time');
          setStartTimeStr(
            formatInTimeZone(selectedDate, displayTimeZone, 'HH:mm')
          );
          const endDate =
            initialEndDate || new Date(selectedDate.getTime() + 60 * 60 * 1000);
          setEndDateStr(
            formatInTimeZone(endDate, displayTimeZone, 'yyyy-MM-dd')
          );
          setEndTimeStr(formatInTimeZone(endDate, displayTimeZone, 'HH:mm'));
        } else if (initialEndDate && !isSameDay(selectedDate, initialEndDate)) {
          // Multi-day drag selection — all day event
          setEventType('date');
          setEndDateStr(
            formatInTimeZone(initialEndDate, displayTimeZone, 'yyyy-MM-dd')
          );
        } else {
          // Check if it was a single-slot click at 00:00 or a default
          // If we have an initialEndDate that is the same as selectedDate,
          // it means the user clicked or selected a specific range that might start at 00:00.
          if (initialEndDate) {
            setEventType('time');
            setStartTimeStr(
              formatInTimeZone(selectedDate, displayTimeZone, 'HH:mm')
            );
            const endDate = initialEndDate;
            setEndDateStr(
              formatInTimeZone(endDate, displayTimeZone, 'yyyy-MM-dd')
            );
            setEndTimeStr(formatInTimeZone(endDate, displayTimeZone, 'HH:mm'));
          } else {
            // Default: timed event 09:00–10:00
            setEventType('time');
            setStartTimeStr('09:00');
            setEndTimeStr('10:00');
          }
        }
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, selectedDate, initialEndDate, initialEvent, defaultCalendarId]);

  const resetForm = () => {
    setTitle('');
    setDescription('');
    setLocation('');
    setColor('#3b82f6');
    setReminderMinutes(0);
    setRepeatFreq('none');
    setRepeatUntil('');
    setSelectedInvitees([]);
    setIsPrivate(false);
    setIsInvisible(false);
    setChosenGroupPk(undefined);
    setEventType('time');
    setStartTimeStr('09:00');
    setEndTimeStr('10:00');
    setStartTzid('');
    setEndTzid('');
    setUseSeparateEndTzid(false);
  };

  // Validation logic for repeat frequency
  const getEventDateDiff = () => {
    if (!startDateStr || !endDateStr) return 0;
    const s = new Date(startDateStr);
    const e = new Date(endDateStr);
    if (e < s) return -1;
    return differenceInCalendarDays(e, s);
  };

  const dateDiff = getEventDateDiff();
  const isDailyAllowed = dateDiff >= 0 && dateDiff < 1;
  const isWeeklyAllowed = dateDiff >= 0 && dateDiff < 7;
  const isMonthlyAllowed = dateDiff >= 0 && dateDiff < 28;
  const isYearlyAllowed = dateDiff >= 0 && dateDiff < 365;

  useEffect(() => {
    if (repeatFreq === 'daily' && !isDailyAllowed) setRepeatFreq('none');
    if (repeatFreq === 'weekly' && !isWeeklyAllowed) setRepeatFreq('none');
    if (repeatFreq === 'monthly' && !isMonthlyAllowed) setRepeatFreq('none');
    if (repeatFreq === 'yearly' && !isYearlyAllowed) setRepeatFreq('none');
  }, [
    dateDiff,
    repeatFreq,
    isDailyAllowed,
    isWeeklyAllowed,
    isMonthlyAllowed,
    isYearlyAllowed,
  ]);

  useEffect(() => {
    if (repeatFreq !== 'none' && !repeatUntil && startDateStr) {
      try {
        const nextDay = addDays(new Date(`${startDateStr}T00:00:00Z`), 1);
        setRepeatUntil(format(nextDay, 'yyyy-MM-dd'));
      } catch (e) {
        console.error('Failed to set default repeat until date:', e);
      }
    }
  }, [repeatFreq, startDateStr, repeatUntil]);

  const handleSubmit = async () => {
    if (!title || !startDateStr) return;

    if (initialEvent && initialEvent.parent) {
      setUpdateFuture(false);
      setShowUpdateConfirm(true);
      return;
    }

    await executeSubmit(false);
  };

  const executeSubmit = async (shouldUpdateSeries: boolean) => {
    if (!title || !startDateStr) return;
    setIsSubmitting(true);

    const hexInvitees = selectedInvitees.map((i) => i.hex);

    const isAllDay = eventType === 'date';

    // For date-based events (kind 31922), track YYYY-MM-DD strings per NIP-52
    let currentStartDate = startDateStr; // YYYY-MM-DD
    let currentEndDate = endDateStr; // YYYY-MM-DD (inclusive in UI, will be made exclusive for NIP-52)

    let currentStart: Date;

    if (isAllDay) {
      // Use UTC midnight for internal date math (recurrence, limits)
      currentStart = new Date(`${startDateStr}T00:00:00Z`);
    } else {
      // Use the selected timezone (assume UTC if not provided)
      // This ensures we do NOT use the browser's local timezone for calculation
      const tz = startTzid || 'UTC';
      const effectiveStartTime = startTimeStr || '09:00';
      currentStart = fromZonedTime(`${startDateStr}T${effectiveStartTime}`, tz);
    }

    let currentEnd: Date | undefined;
    if (endDateStr) {
      if (isAllDay) {
        currentEnd = new Date(`${endDateStr}T00:00:00Z`);
      } else {
        // Fallback hierarchy for end timezone: endTzid (if separate) -> startTzid -> UTC
        const tz =
          (useSeparateEndTzid ? endTzid : startTzid) || startTzid || 'UTC';
        const effectiveEndTime = endTimeStr || '10:00';
        currentEnd = fromZonedTime(`${endDateStr}T${effectiveEndTime}`, tz);
      }
    }

    let durationMs = 0;
    if (currentEnd) {
      durationMs = currentEnd.getTime() - currentStart.getTime();
    }

    // Repeat Logic
    let endDateLimit = currentStart;
    const effectiveRepeatFreq =
      initialEvent?.parent && !shouldUpdateSeries ? 'none' : repeatFreq;

    if (effectiveRepeatFreq !== 'none') {
      if (repeatUntil) {
        endDateLimit = new Date(`${repeatUntil}T23:59:59`);
      } else {
        endDateLimit = addMonths(currentStart, 12);
      }
    }

    const maxLimit = addMonths(new Date(), 12 * 5);
    if (isAfter(endDateLimit, maxLimit)) {
      endDateLimit = maxLimit;
    }

    const repeatChanged =
      initialEvent?.freq !== repeatFreq ||
      (initialEvent?.until
        ? format(initialEvent.until * 1000, 'yyyy-MM-dd')
        : '') !== repeatUntil;

    let iterations = 0;
    const MAX_ITERATIONS = 366 * 5;
    let parentId = initialEvent?.parent || crypto.randomUUID();

    // If repeat settings changed, we must start a new series/id
    if (repeatChanged) {
      parentId = crypto.randomUUID();
    }

    const eventsToPublish: CalendarEventRequest[] = [];
    const idsToDelete: string[] = [];

    if (initialEvent) {
      idsToDelete.push(initialEvent.id);

      if (shouldUpdateSeries) {
        const futureEvents = events.filter(
          (e) =>
            e.parent === initialEvent.parent && e.start > initialEvent.start
        );
        idsToDelete.push(...futureEvents.map((e) => e.id));
      }
    }

    while (iterations < MAX_ITERATIONS) {
      // For date-based events (kind 31922), always set end_date
      // Single-day: end_date = start_date
      // Multi-day: end_date = UI end date
      let nip52EndDate: string | undefined;
      if (isAllDay) {
        nip52EndDate = currentEndDate || currentStartDate;
      }

      const eventData: CalendarEventRequest = {
        title,
        description,
        start: Math.floor(currentStart.getTime() / 1000),
        end: currentEnd ? Math.floor(currentEnd.getTime() / 1000) : undefined,
        location,
        is_all_day: isAllDay,
        color,
        identifier:
          initialEvent && iterations === 0
            ? initialEvent.identifier
            : crypto.randomUUID(),
        old_event_id:
          initialEvent && iterations === 0 ? initialEvent.id : undefined,
        calendar_id:
          calendarId === 'personal-placeholder-internal-id' ? '' : calendarId,
        p_tags: isPrivate ? [] : hexInvitees,
        is_private: isPrivate,
        is_invisible: isInvisible,
        group_pk: isInvisible ? targetGroupPk : undefined,
        // NIP-52 date strings for kind 31922
        start_date: isAllDay ? currentStartDate : undefined,
        end_date: isAllDay ? nip52EndDate : undefined,
      };

      // Add timezone information — default to UTC when not explicitly set
      if (eventType === 'time') {
        eventData.start_tzid = startTzid || 'UTC';
        if (useSeparateEndTzid && endTzid) {
          eventData.end_tzid = endTzid;
        } else {
          // Per NIP-52: If end_tzid is omitted and start_tzid is provided, end_tzid defaults to start_tzid
          eventData.end_tzid = startTzid || 'UTC';
        }
      }

      if (effectiveRepeatFreq !== 'none') {
        eventData.parent = parentId;
        eventData.freq = effectiveRepeatFreq;
        if (repeatUntil) {
          eventData.until = Math.floor(new Date(repeatUntil).getTime() / 1000);
        }
      } else if (initialEvent?.parent) {
        eventData.parent = initialEvent.parent;
      }

      eventData.reminder_minutes = reminderMinutes;
      eventsToPublish.push(eventData);

      if (effectiveRepeatFreq === 'none') break;

      if (effectiveRepeatFreq === 'daily') {
        currentStart = addDays(currentStart, 1);
      } else if (effectiveRepeatFreq === 'weekly') {
        currentStart = addWeeks(currentStart, 1);
      } else if (effectiveRepeatFreq === 'monthly') {
        currentStart = addMonths(currentStart, 1);
      } else if (effectiveRepeatFreq === 'yearly') {
        currentStart = addYears(currentStart, 1);
      }

      if (currentEnd) {
        currentEnd = new Date(currentStart.getTime() + durationMs);
      }

      // Update date strings for all-day recurrence
      if (isAllDay) {
        currentStartDate = format(currentStart, 'yyyy-MM-dd');
        if (currentEnd) {
          currentEndDate = format(currentEnd, 'yyyy-MM-dd');
        }
      }

      if (isAfter(currentStart, endDateLimit)) break;
      iterations++;
    }

    if (idsToDelete.length > 0 && !initialEvent) {
      await onEventDeleted(idsToDelete);
    }

    if (initialEvent && shouldUpdateSeries) {
      // For series updates, we might still need to delete future occurrences if their identifiers change,
      // but for a single event update we definitely don't want to delete it.
      // However, the user's request is to "repost", so we skip deletion here.
    }

    await onEventPublished(eventsToPublish);
    setIsSubmitting(false);
    onClose();
  };

  const handleDelete = () => {
    if (!initialEvent) return;
    setShowDeleteConfirm(true);
    setDeleteFuture(false);
  };

  const confirmDelete = async () => {
    if (!initialEvent) return;
    setIsSubmitting(true);
    let idsToDelete: string | string[] | ParsedEvent = initialEvent;

    if (deleteFuture && initialEvent.parent) {
      const futureEvents = events.filter(
        (e) => e.parent === initialEvent.parent && e.start >= initialEvent.start
      );
      idsToDelete = futureEvents.map((e) => e.id);
    }

    try {
      // Pass the whole event object or IDs to the mutation
      // This ensures useEventMutations knows it's invisible via ev.is_invisible
      await deleteEventMutation.mutateAsync(idsToDelete);

      setShowDeleteConfirm(false);
      onClose();
    } catch (error) {
      console.error('Failed to delete event:', error);
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <>
      <Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
        <DialogContent
          className='flex max-h-[92vh] w-[95vw] flex-col overflow-hidden rounded-2xl p-0 sm:max-w-[520px] sm:rounded-2xl'
          onOpenAutoFocus={(e) => e.preventDefault()}
        >
          <DialogHeader className='px-6 pt-6 pb-2'>
            <DialogTitle className='text-xl font-semibold'>
              {isEdit ? 'Edit Event' : 'Create Event'}
            </DialogTitle>
          </DialogHeader>

          <div className='relative grid gap-6 overflow-y-auto px-6 py-4'>
            <div className='flex items-center justify-between rounded-xl border border-zinc-200 bg-zinc-50/50 p-4 dark:border-zinc-800 dark:bg-zinc-900/30'>
              <div className='flex items-center gap-3'>
                <div
                  className={cn(
                    'rounded-full p-2',
                    isInvisible
                      ? 'bg-purple-50 text-purple-600 dark:bg-purple-900/20'
                      : 'bg-zinc-100 text-zinc-400 dark:bg-zinc-800'
                  )}
                >
                  <Ghost className='h-4 w-4' />
                </div>
                <div className='flex flex-col'>
                  <span className='flex items-center gap-1.5 text-sm font-semibold'>
                    {isInvisible ? 'Invisible Event' : 'Visible Event'}
                  </span>
                  <span className='text-xs text-zinc-500'>
                    {isEdit
                      ? 'Visibility cannot be changed'
                      : isInvisible
                        ? privateCalendars.find(
                            (g) => g.group_pk === targetGroupPk && !g.personal
                          )
                          ? 'Encrypted, shared with the calendar members'
                          : 'Encrypted, synced to all your devices'
                        : 'Visible on Nostr'}
                  </span>
                </div>
              </div>
              <Switch
                checked={isInvisible}
                onCheckedChange={(val) => {
                  setIsInvisible(val);
                  if (val) setIsPrivate(false);
                }}
                disabled={!!initialEvent || isSubmitting}
              />
            </div>

            {isInvisible && (
              <PrivateCalendarPicker
                groups={privateCalendars}
                value={targetGroupPk}
                onChange={setChosenGroupPk}
                // An existing entry never moves between calendars.
                disabled={!!initialEvent || isSubmitting}
              />
            )}

            {isSubmitting && (
              <div className='absolute inset-0 z-50 flex flex-col items-center justify-center bg-white/60 backdrop-blur-[1px] dark:bg-zinc-950/60'>
                <Loader2 className='h-8 w-8 animate-spin text-indigo-600 dark:text-indigo-400' />
                <span className='mt-2 text-sm font-medium text-zinc-600 dark:text-zinc-400'>
                  Saving event...
                </span>
              </div>
            )}
            <div className='flex items-center justify-between rounded-xl border border-zinc-200 bg-zinc-50/50 p-4 dark:border-zinc-800 dark:bg-zinc-900/30'>
              <div className='flex items-center gap-3'>
                <div
                  className={cn(
                    'rounded-full p-2',
                    isPrivate
                      ? 'bg-indigo-50 text-indigo-600 dark:bg-indigo-900/20'
                      : 'bg-zinc-100 text-zinc-400 dark:bg-zinc-800'
                  )}
                >
                  <Lock className='h-4 w-4' />
                </div>
                <div className='flex flex-col'>
                  <span className='text-sm font-semibold'>
                    {isPrivate ? 'Private Event' : 'Public Event'}
                  </span>
                  <span className='text-xs text-zinc-500'>
                    {isEdit
                      ? 'Visibility cannot be changed'
                      : isPrivate
                        ? 'Encrypted and private'
                        : 'Visible to everyone'}
                  </span>
                </div>
              </div>
              <Switch
                checked={isPrivate}
                onCheckedChange={setIsPrivate}
                disabled={!!initialEvent || isSubmitting || isInvisible}
              />
            </div>
            {isEdit && (
              <div className='flex w-full items-center gap-3'>
                <Button
                  variant='outline'
                  size='sm'
                  onClick={handleDelete}
                  className='h-9 flex-1 rounded-lg border-red-200 text-red-600 hover:bg-red-50 hover:text-red-700 dark:border-red-900/30 dark:hover:bg-red-900/20'
                  disabled={isSubmitting}
                >
                  <Trash2 className='mr-2 h-4 w-4' />
                  Delete
                </Button>
                <Button
                  variant='outline'
                  size='sm'
                  onClick={() => setShowReminderModal(true)}
                  className='h-9 flex-1 rounded-lg'
                  disabled={isSubmitting}
                >
                  <Bell className='mr-2 h-4 w-4' />
                  Notify
                </Button>
              </div>
            )}

            <div className='grid gap-2'>
              <Label
                htmlFor='title'
                className='text-xs font-semibold tracking-wider text-zinc-500 uppercase'
              >
                Title
              </Label>
              <Input
                id='title'
                placeholder='Event name'
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className='h-11 rounded-xl text-lg font-medium dark:bg-zinc-900 dark:text-zinc-100'
                disabled={isSubmitting}
              />
            </div>

            <div className='grid gap-2'>
              <Label
                htmlFor='location'
                className='flex items-center gap-2 text-xs font-semibold tracking-wider text-zinc-500 uppercase'
              >
                <MapPin className='h-3.5 w-3.5' />
                Location
              </Label>
              <Input
                id='location'
                value={location}
                onChange={(e) => setLocation(e.target.value)}
                placeholder='Add location'
                className='h-10 rounded-xl dark:bg-zinc-900 dark:text-zinc-100'
                disabled={isSubmitting}
              />
            </div>

            <div className='grid gap-2'>
              <Label
                htmlFor='description'
                className='text-xs font-semibold tracking-wider text-zinc-500 uppercase'
              >
                Description
              </Label>
              <MarkdownEditor
                id='description'
                value={description}
                onChange={(val) => setDescription(val || '')}
                height={150}
                className='rounded-xl dark:bg-zinc-900'
                preview={isEdit ? 'preview' : 'edit'}
                disabled={isSubmitting}
              />
            </div>

            <div className='grid gap-2'>
              <Label
                htmlFor='type'
                className='text-xs font-semibold tracking-wider text-zinc-500 uppercase'
              >
                Type
              </Label>
              <div className='flex w-full rounded-xl border border-zinc-200 bg-zinc-100 p-1 dark:border-zinc-800 dark:bg-zinc-900'>
                <button
                  type='button'
                  disabled={isSubmitting}
                  onClick={() => setEventType('date')}
                  className={cn(
                    'flex-1 rounded-lg py-2 text-sm font-semibold transition-all',
                    eventType === 'date'
                      ? 'bg-white text-zinc-900 shadow-sm dark:bg-zinc-800 dark:text-zinc-100'
                      : 'text-zinc-500 hover:text-zinc-700 dark:text-zinc-400 dark:hover:text-zinc-300',
                    isSubmitting && 'cursor-not-allowed opacity-50'
                  )}
                >
                  All Day
                </button>
                <button
                  type='button'
                  disabled={isSubmitting}
                  onClick={() => {
                    setEventType('time');
                    if (!startTimeStr) setStartTimeStr('09:00');
                    if (!endTimeStr) setEndTimeStr('10:00');
                  }}
                  className={cn(
                    'flex-1 rounded-lg py-2 text-sm font-semibold transition-all',
                    eventType === 'time'
                      ? 'bg-white text-zinc-900 shadow-sm dark:bg-zinc-800 dark:text-zinc-100'
                      : 'text-zinc-500 hover:text-zinc-700 dark:text-zinc-400 dark:hover:text-zinc-300',
                    isSubmitting && 'cursor-not-allowed opacity-50'
                  )}
                >
                  At Time
                </button>
              </div>
            </div>

            <div className='grid grid-cols-2 gap-4'>
              <div className='grid gap-2'>
                <Label className='text-xs font-semibold tracking-wider text-zinc-500 uppercase'>
                  Start
                </Label>
                <Input
                  type='date'
                  value={startDateStr}
                  onChange={(e) => setStartDateStr(e.target.value)}
                  className='h-10 rounded-xl dark:bg-zinc-900 dark:text-zinc-100'
                  disabled={!!initialEvent?.parent || isSubmitting}
                />
                {eventType === 'time' && (
                  <Input
                    type='time'
                    value={startTimeStr}
                    onChange={(e) => setStartTimeStr(e.target.value)}
                    className='h-10 rounded-xl dark:bg-zinc-900 dark:text-zinc-100'
                    disabled={isSubmitting}
                  />
                )}
              </div>
              <div className='grid gap-2'>
                <Label className='text-xs font-semibold tracking-wider text-zinc-500 uppercase'>
                  End
                </Label>
                <Input
                  type='date'
                  value={endDateStr}
                  onChange={(e) => setEndDateStr(e.target.value)}
                  className='h-10 rounded-xl dark:bg-zinc-900 dark:text-zinc-100'
                  disabled={!!initialEvent?.parent || isSubmitting}
                />
                {eventType === 'time' && (
                  <Input
                    type='time'
                    value={endTimeStr}
                    onChange={(e) => setEndTimeStr(e.target.value)}
                    className='h-10 rounded-xl dark:bg-zinc-900 dark:text-zinc-100'
                    disabled={isSubmitting}
                  />
                )}
              </div>
            </div>

            {eventType === 'time' && (
              <div className='grid gap-4'>
                <div className='grid gap-2'>
                  <div className='flex items-center justify-between'>
                    <Label className='text-xs font-semibold tracking-wider text-zinc-500 uppercase'>
                      Timezone
                    </Label>
                    <div className='flex items-center gap-2'>
                      <Label
                        htmlFor='separate-tz'
                        className='text-[10px] font-medium tracking-tight text-zinc-500 uppercase'
                      >
                        Separate End TZ
                      </Label>
                      <Switch
                        id='separate-tz'
                        checked={useSeparateEndTzid}
                        onCheckedChange={setUseSeparateEndTzid}
                        disabled={isSubmitting}
                        className='scale-75'
                      />
                    </div>
                  </div>
                  <TimezoneSelector
                    value={
                      startTzid === ''
                        ? 'utc-placeholder-internal-id'
                        : startTzid
                    }
                    onChange={(val) =>
                      setStartTzid(
                        val === 'utc-placeholder-internal-id' ? '' : val
                      )
                    }
                    placeholder='UTC (default)'
                    className='h-10 rounded-xl dark:bg-zinc-900 dark:text-zinc-100'
                    disabled={isSubmitting}
                  />
                </div>

                {useSeparateEndTzid && (
                  <div className='grid gap-2'>
                    <Label className='text-xs font-semibold tracking-wider text-zinc-500 uppercase'>
                      End Timezone
                    </Label>
                    <TimezoneSelector
                      value={
                        endTzid === '' ? 'utc-placeholder-internal-id' : endTzid
                      }
                      onChange={(val) =>
                        setEndTzid(
                          val === 'utc-placeholder-internal-id' ? '' : val
                        )
                      }
                      placeholder={startTzid || 'UTC (default)'}
                      className='h-10 rounded-xl dark:bg-zinc-900 dark:text-zinc-100'
                      disabled={isSubmitting}
                    />
                  </div>
                )}
              </div>
            )}

            <div className='grid gap-2'>
              <Label className='flex items-center gap-2 text-xs font-semibold tracking-wider text-zinc-500 uppercase'>
                <CalendarIcon className='h-3.5 w-3.5' />
                Calendar
              </Label>
              <Select
                value={calendarId}
                onValueChange={setCalendarId}
                disabled={isSubmitting}
              >
                <SelectTrigger className='h-10 rounded-xl dark:bg-zinc-900 dark:text-zinc-100'>
                  <SelectValue placeholder='Personal' />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value='personal-placeholder-internal-id'>
                    Personal
                  </SelectItem>
                  {calendars.map((cal) => (
                    <SelectItem key={cal.identifier} value={cal.identifier}>
                      {cal.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className='grid gap-2'>
              <Label className='flex items-center gap-2 text-xs font-semibold tracking-wider text-zinc-500 uppercase'>
                <Repeat className='h-3.5 w-3.5' />
                Repeat
              </Label>

              <div className='grid grid-cols-2 gap-4'>
                <Select
                  value={repeatFreq}
                  onValueChange={setRepeatFreq}
                  disabled={isSubmitting}
                >
                  <SelectTrigger className='h-10 rounded-xl dark:bg-zinc-900 dark:text-zinc-100'>
                    <SelectValue placeholder='Does not repeat' />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value='none'>Does not repeat</SelectItem>
                    <SelectItem value='daily' disabled={!isDailyAllowed}>
                      Daily
                    </SelectItem>
                    <SelectItem value='weekly' disabled={!isWeeklyAllowed}>
                      Weekly
                    </SelectItem>
                    <SelectItem value='monthly' disabled={!isMonthlyAllowed}>
                      Monthly
                    </SelectItem>
                    <SelectItem value='yearly' disabled={!isYearlyAllowed}>
                      Yearly
                    </SelectItem>
                  </SelectContent>
                </Select>
                {repeatFreq !== 'none' && (
                  <Input
                    type='date'
                    value={repeatUntil}
                    onChange={(e) => setRepeatUntil(e.target.value)}
                    placeholder='Until date'
                    className='h-10 rounded-xl dark:bg-zinc-900 dark:text-zinc-100'
                    disabled={isSubmitting}
                  />
                )}
              </div>
            </div>

            <div className='grid gap-2'>
              <ReminderSelector
                value={reminderMinutes}
                onChange={setReminderMinutes}
                eventStart={
                  new Date(
                    startDateStr +
                      (eventType === 'time' && startTimeStr
                        ? `T${startTimeStr}`
                        : 'T00:00:00')
                  )
                }
                className='col-span-2'
                disabled={isSubmitting}
              />
            </div>

            <div className='grid gap-3'>
              <Label className='text-xs font-semibold tracking-wider text-zinc-500 uppercase'>
                Color
              </Label>
              <div className='flex flex-wrap items-center gap-3'>
                {PRESET_COLORS.map((c) => (
                  <button
                    key={c}
                    type='button'
                    onClick={() => setColor(c)}
                    disabled={!!initialEvent?.parent || isSubmitting}
                    className={cn(
                      'h-7 w-7 rounded-full border border-white/20 transition-all dark:border-zinc-700',
                      color === c
                        ? 'ring-2 ring-zinc-900 ring-offset-2 dark:ring-zinc-100 dark:ring-offset-zinc-950'
                        : initialEvent?.parent || isSubmitting
                          ? 'cursor-not-allowed opacity-50'
                          : 'hover:scale-110 active:scale-95'
                    )}
                    style={{ backgroundColor: c }}
                    title={c}
                  />
                ))}
                <div className='relative ml-1'>
                  <Label htmlFor='custom-color' className='sr-only'>
                    Custom Color
                  </Label>
                  <div
                    className={cn(
                      'h-7 w-7 overflow-hidden rounded-full border border-white/20 transition-all dark:border-zinc-700',
                      !PRESET_COLORS.includes(color)
                        ? 'ring-2 ring-zinc-900 ring-offset-2 dark:ring-zinc-100 dark:ring-offset-zinc-950'
                        : '',
                      (!!initialEvent?.parent || isSubmitting) &&
                        'cursor-not-allowed opacity-50'
                    )}
                    style={{
                      background: PRESET_COLORS.includes(color)
                        ? 'conic-gradient(from 90deg, #ef4444, #eab308, #22c55e, #3b82f6, #a855f7, #ef4444)'
                        : color,
                    }}
                  >
                    <input
                      id='custom-color'
                      type='color'
                      value={color}
                      onChange={(e) => setColor(e.target.value)}
                      disabled={!!initialEvent?.parent || isSubmitting}
                      className='absolute -top-1 -left-1 h-10 w-10 cursor-pointer opacity-0 disabled:cursor-not-allowed'
                    />
                  </div>
                </div>
              </div>
            </div>

            {!isPrivate && !isInvisible && (
              <div className='grid gap-4 border-t border-zinc-100 pt-6 dark:border-zinc-800'>
                <div className='grid gap-2'>
                  <Label className='flex items-center justify-between text-xs font-semibold tracking-wider text-zinc-500 uppercase'>
                    <span>Invite Guests</span>
                    {selectedInvitees.length > 0 && (
                      <span className='font-normal text-zinc-400 normal-case'>
                        {selectedInvitees.length} selected
                      </span>
                    )}
                  </Label>
                  <ContactSelector
                    multiple
                    selectedPubkeys={selectedInvitees.map((i) => i.hex)}
                    onSelect={(hexKeys) =>
                      setSelectedInvitees(
                        hexKeys.map((hex) => ({
                          hex,
                          npub:
                            selectedInvitees.find((i) => i.hex === hex)?.npub ||
                            inviteeProfiles[hex]?.npub ||
                            '',
                        }))
                      )
                    }
                    disabled={isSubmitting}
                  />
                </div>

                {selectedInvitees.length > 0 && (
                  <div className='grid gap-3 rounded-xl border border-zinc-100 bg-zinc-50/50 p-4 dark:border-zinc-800/50 dark:bg-zinc-900/20'>
                    <div className='flex items-center justify-between'>
                      <Label className='text-xs font-semibold text-zinc-500'>
                        {initialEvent ? 'Invitee Status' : 'Guest List'}
                      </Label>
                      {initialEvent && (
                        <div className='flex gap-2 text-[10px] font-bold uppercase'>
                          <span className='flex items-center gap-1 text-green-600 dark:text-green-500'>
                            <Check className='h-3 w-3' />{' '}
                            {
                              rsvps.filter((r) => r.status === 'accepted')
                                .length
                            }
                          </span>
                          <span className='flex items-center gap-1 text-red-600 dark:text-red-500'>
                            <X className='h-3 w-3' />{' '}
                            {
                              rsvps.filter((r) => r.status === 'declined')
                                .length
                            }
                          </span>
                          <span className='flex items-center gap-1 text-yellow-600 dark:text-yellow-500'>
                            <HelpCircle className='h-3 w-3' />{' '}
                            {
                              rsvps.filter((r) => r.status === 'tentative')
                                .length
                            }
                          </span>
                        </div>
                      )}
                    </div>

                    <InviteeList
                      invitees={selectedInvitees.map((i) => i.hex)}
                      rsvps={rsvps}
                      inviteeProfiles={inviteeProfiles}
                    />

                    {initialEvent && !isCreator && (
                      <div className='mt-2 flex flex-wrap justify-center gap-2'>
                        <Button
                          size='sm'
                          type='button'
                          variant={
                            myRSVP?.status === 'accepted'
                              ? 'default'
                              : 'outline'
                          }
                          disabled={isPublishing || isSubmitting}
                          className={cn(
                            'rounded-lg text-xs',
                            myRSVP?.status === 'accepted' &&
                              'bg-green-600 text-white hover:bg-green-700'
                          )}
                          onClick={async () =>
                            await publishRSVP({ status: 'accepted' })
                          }
                        >
                          {isPublishing && myRSVP?.status !== 'accepted'
                            ? '...'
                            : 'Accept'}
                        </Button>
                        <Button
                          size='sm'
                          type='button'
                          variant={
                            myRSVP?.status === 'declined'
                              ? 'default'
                              : 'outline'
                          }
                          disabled={isPublishing || isSubmitting}
                          className={cn(
                            'rounded-lg text-xs',
                            myRSVP?.status === 'declined' &&
                              'bg-red-600 text-white hover:bg-red-700'
                          )}
                          onClick={async () =>
                            await publishRSVP({ status: 'declined' })
                          }
                        >
                          {isPublishing && myRSVP?.status !== 'declined'
                            ? '...'
                            : 'Decline'}
                        </Button>
                        <Button
                          size='sm'
                          type='button'
                          variant={
                            myRSVP?.status === 'tentative'
                              ? 'default'
                              : 'outline'
                          }
                          disabled={isPublishing || isSubmitting}
                          className={cn(
                            'rounded-lg text-xs',
                            myRSVP?.status === 'tentative' &&
                              'bg-yellow-600 text-white hover:bg-yellow-700'
                          )}
                          onClick={async () =>
                            await publishRSVP({ status: 'tentative' })
                          }
                        >
                          {isPublishing && myRSVP?.status !== 'tentative'
                            ? '...'
                            : 'Tentative'}
                        </Button>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>

          <div className='flex shrink-0 items-center justify-between gap-3 border-t border-zinc-100 px-6 py-4 dark:border-zinc-800'>
            {initialEvent && (
              <Button
                variant='ghost'
                size='sm'
                onClick={() => setShowRawEvent(true)}
                className='text-xs text-zinc-400 hover:text-zinc-600 dark:hover:text-zinc-300'
              >
                {'{ }'} Raw
              </Button>
            )}
            <Button variant='ghost' onClick={onClose} className='rounded-lg'>
              Cancel
            </Button>

            <Button
              onClick={handleSubmit}
              className='h-10 rounded-lg px-6 font-semibold shadow-lg shadow-indigo-500/20'
              disabled={!title || isSubmitting || !hasChanges}
            >
              {isSubmitting ? (
                'Saving...'
              ) : (
                <>
                  <Send className='mr-2 h-4 w-4' />
                  {isEdit ? 'Update' : 'Create'}
                </>
              )}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {showReminderModal && initialEvent && (
        <SendReminderModal
          event={initialEvent}
          onClose={() => setShowReminderModal(false)}
        />
      )}

      <Dialog
        open={showDeleteConfirm}
        onOpenChange={(open) => !open && setShowDeleteConfirm(false)}
      >
        <DialogContent className='sm:max-w-[425px]'>
          <DialogHeader>
            <DialogTitle>Delete Event</DialogTitle>
          </DialogHeader>
          <div className='py-4'>
            <p className='text-sm text-zinc-500'>
              Are you sure you want to delete this event? This action cannot be
              undone.
            </p>

            {initialEvent?.parent && (
              <div className='mt-6 flex items-center justify-between rounded-lg border border-zinc-200 p-4 dark:border-zinc-800'>
                <div className='flex flex-col gap-1'>
                  <Label className='text-sm font-medium'>
                    Delete future occurrences
                  </Label>
                  <p className='text-xs text-zinc-500'>
                    Delete all following events in this series
                  </p>
                </div>
                <Switch
                  checked={deleteFuture}
                  onCheckedChange={setDeleteFuture}
                />
              </div>
            )}
          </div>
          <DialogFooter className='gap-2 sm:gap-0'>
            <Button
              variant='outline'
              onClick={() => setShowDeleteConfirm(false)}
              disabled={isSubmitting}
            >
              Cancel
            </Button>
            <Button
              variant='destructive'
              onClick={confirmDelete}
              disabled={isSubmitting}
            >
              {isSubmitting ? 'Deleting...' : 'Delete'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={showUpdateConfirm}
        onOpenChange={(open) => !open && setShowUpdateConfirm(false)}
      >
        <DialogContent className='sm:max-w-[425px]'>
          <DialogHeader>
            <DialogTitle>Update Event</DialogTitle>
          </DialogHeader>
          <div className='py-4'>
            <p className='text-sm text-zinc-500'>
              Are you sure you want to save these changes?
            </p>

            <div className='mt-6 flex items-center justify-between rounded-lg border border-zinc-200 p-4 dark:border-zinc-800'>
              <div className='flex flex-col gap-1'>
                <Label className='text-sm font-medium'>
                  Update future occurrences
                </Label>
                <p className='text-xs text-zinc-500'>
                  Apply changes to all following events in this series
                </p>
              </div>
              <Switch
                checked={updateFuture}
                onCheckedChange={setUpdateFuture}
              />
            </div>
          </div>
          <DialogFooter className='gap-2 sm:gap-0'>
            <Button
              variant='outline'
              onClick={() => setShowUpdateConfirm(false)}
              disabled={isSubmitting}
            >
              Cancel
            </Button>
            <Button
              onClick={() => {
                setShowUpdateConfirm(false);
                executeSubmit(updateFuture);
              }}
              disabled={isSubmitting}
            >
              {isSubmitting ? 'Saving...' : 'Save'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={showRawEvent}
        onOpenChange={(open) => !open && setShowRawEvent(false)}
      >
        <DialogContent className='flex max-h-[85vh] flex-col sm:max-w-[600px]'>
          <DialogHeader>
            <DialogTitle className='flex items-center justify-between'>
              Raw Event
              {initialEvent && (
                <Button
                  variant='ghost'
                  size='sm'
                  className='h-8 gap-2 text-xs text-zinc-500'
                  onClick={() => {
                    const raw = {
                      id: initialEvent.id,
                      pubkey: initialEvent.pubkey,
                      created_at: initialEvent.createdAt,
                      kind: initialEvent.kind,
                      tags: initialEvent.rawTags,
                      content: initialEvent.description,
                      is_private: initialEvent.isPrivate,
                    };
                    navigator.clipboard.writeText(JSON.stringify(raw, null, 2));
                  }}
                >
                  <Copy className='h-3.5 w-3.5' />
                  Copy
                </Button>
              )}
            </DialogTitle>
          </DialogHeader>
          {initialEvent && (
            <pre className='flex-1 overflow-auto rounded-xl bg-zinc-50 p-4 text-[11px] leading-relaxed text-zinc-600 dark:bg-zinc-900 dark:text-zinc-400'>
              {JSON.stringify(
                {
                  id: initialEvent.id,
                  pubkey: initialEvent.pubkey,
                  created_at: initialEvent.createdAt,
                  kind: initialEvent.kind,
                  tags: initialEvent.rawTags,
                  content: initialEvent.description,
                  is_private: initialEvent.isPrivate,
                },
                null,
                2
              )}
            </pre>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
