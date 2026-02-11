import { useState, useEffect, useCallback } from 'react';
import { AlertCircle, Bell } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Label } from '@/components/ui/label';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';

interface ReminderSelectorProps {
  value: number; // minutes before event
  onChange: (minutes: number) => void;
  eventStart: Date;
  className?: string;
  disabled?: boolean;
}

const PRESET_REMINDERS = [
  { label: 'None', value: 0 },
  { label: '15 minutes before', value: 15 },
  { label: '1 hour before', value: 60 },
  { label: '1 day before', value: 1440 },
  { label: '1 week before', value: 10080 },
  { label: 'Custom...', value: -1 },
];

const TIME_UNITS = [
  { label: 'minutes', value: 1 },
  { label: 'hours', value: 60 },
  { label: 'days', value: 1440 },
  { label: 'weeks', value: 10080 },
];

export default function ReminderSelector({
  value,
  onChange,
  eventStart,
  className,
  disabled,
}: ReminderSelectorProps) {
  const [isCustom, setIsCustom] = useState(false);
  const [customValue, setCustomValue] = useState(1);
  const [customUnit, setCustomUnit] = useState(60); // Default to hours
  const [error, setError] = useState<string>('');

  // Calculate maximum allowed reminder time (time until event starts)
  const now = new Date();
  const isValidEventStart = eventStart && !isNaN(eventStart.getTime());
  const timeUntilEventMs = isValidEventStart
    ? eventStart.getTime() - now.getTime()
    : 0;
  const timeUntilEvent = Math.floor(timeUntilEventMs / (1000 * 60)); // minutes
  const isEventInPast = timeUntilEventMs < 0;

  useEffect(() => {
    // Check if current value is a preset
    const preset = PRESET_REMINDERS.find(
      (p) => p.value === value && p.value !== -1
    );
    if (preset) {
      setIsCustom(false);
    } else if (value > 0) {
      setIsCustom(true);
      // Find the best unit to display the custom value
      const bestUnit = TIME_UNITS.slice()
        .reverse()
        .find((unit) => value % unit.value === 0);
      if (bestUnit) {
        setCustomValue(value / bestUnit.value);
        setCustomUnit(bestUnit.value);
      } else {
        setCustomValue(value);
        setCustomUnit(1); // minutes
      }
    }
  }, [value]);

  const validateReminder = useCallback(
    (minutes: number) => {
      setError('');

      if (!isValidEventStart) {
        setError('Please set a valid event start date and time first');
        return false;
      }

      if (minutes < 0) {
        setError('Reminder time cannot be negative');
        return false;
      }

      if (minutes === 0) {
        return true; // No reminder is valid
      }

      if (isEventInPast) {
        setError('Cannot set reminder for past events');
        return false;
      }

      if (minutes > timeUntilEvent) {
        const formatTimeString = (totalMinutes: number) => {
          if (totalMinutes <= 0) return 'now';

          const days = Math.floor(totalMinutes / 1440);
          const hours = Math.floor((totalMinutes % 1440) / 60);
          const mins = totalMinutes % 60;

          let timeString = '';
          if (days > 0) timeString += `${days}d `;
          if (hours > 0) timeString += `${hours}h `;
          if (mins > 0) timeString += `${mins}m`;

          return timeString.trim() || '0m';
        };

        const eventTimeString = formatTimeString(timeUntilEvent);
        setError(
          `Event starts in ${eventTimeString}. Reminder cannot be set that far in advance.`
        );
        return false;
      }

      return true;
    },
    [isValidEventStart, isEventInPast, timeUntilEvent]
  );

  useEffect(() => {
    if (isCustom) {
      const totalMinutes = customValue * customUnit;
      validateReminder(totalMinutes);
    } else {
      // Check if current preset is invalid and auto-reset to None
      if (
        value > 0 &&
        isValidEventStart &&
        value > timeUntilEvent &&
        !isEventInPast
      ) {
        onChange(0); // Reset to "None"
        setError('Reminder was too far in advance and has been reset');
        return;
      }
      // Validate preset values
      validateReminder(value);
    }
  }, [
    customValue,
    customUnit,
    timeUntilEvent,
    isCustom,
    value,
    isValidEventStart,
    isEventInPast,
    onChange,
    validateReminder,
  ]);

  const handlePresetChange = (selectedValue: string) => {
    const numValue = parseInt(selectedValue);

    if (numValue === -1) {
      setIsCustom(true);
      const totalMinutes = customValue * customUnit;
      if (validateReminder(totalMinutes)) {
        onChange(totalMinutes);
      }
    } else {
      setIsCustom(false);
      setError('');
      onChange(numValue);
    }
  };

  const handleCustomChange = useCallback(() => {
    if (!isCustom) return;

    const totalMinutes = customValue * customUnit;
    if (validateReminder(totalMinutes)) {
      onChange(totalMinutes);
    }
  }, [isCustom, customValue, customUnit, validateReminder, onChange]);

  useEffect(() => {
    if (isCustom) {
      handleCustomChange();
    }
  }, [isCustom, handleCustomChange]);

  const getCurrentPresetValue = () => {
    if (isCustom) return '-1';
    const preset = PRESET_REMINDERS.find((p) => p.value === value);
    return preset ? preset.value.toString() : '0';
  };

  return (
    <div className={cn('grid gap-2', className)}>
      <Label className='flex items-center gap-2 text-xs font-semibold tracking-wider text-zinc-500 uppercase'>
        <Bell className='h-3.5 w-3.5' />
        <span>Reminder</span>
        {error && (
          <div title={error}>
            <AlertCircle className='h-4 w-4 text-red-500' />
          </div>
        )}
      </Label>

      <div className='space-y-2'>
        <Select
          value={getCurrentPresetValue()}
          onValueChange={handlePresetChange}
          disabled={disabled}
        >
          <SelectTrigger
            className={cn(
              'dark:bg-zinc-900 dark:text-zinc-100',
              error && !isCustom ? 'border-red-500 focus:border-red-500' : ''
            )}
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {PRESET_REMINDERS.map((preset) => {
              const isDisabled =
                preset.value > 0 &&
                isValidEventStart &&
                preset.value > timeUntilEvent &&
                !isEventInPast;

              return (
                <SelectItem
                  key={preset.value}
                  value={preset.value.toString()}
                  disabled={isDisabled}
                >
                  {preset.label}
                  {isDisabled ? ' (too far in advance)' : ''}
                </SelectItem>
              );
            })}
          </SelectContent>
        </Select>

        {isCustom && (
          <div className='flex gap-2'>
            <Input
              type='number'
              min='1'
              value={customValue}
              onChange={(e) =>
                setCustomValue(Math.max(1, parseInt(e.target.value) || 1))
              }
              className={cn(
                'flex-1 dark:bg-zinc-900 dark:text-zinc-100',
                error ? 'border-red-500 focus:border-red-500' : ''
              )}
              placeholder='1'
              disabled={disabled}
            />
            <Select
              value={customUnit.toString()}
              onValueChange={(val) => setCustomUnit(parseInt(val))}
              disabled={disabled}
            >
              <SelectTrigger className='w-32 shrink-0 dark:bg-zinc-900 dark:text-zinc-100'>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {TIME_UNITS.map((unit) => (
                  <SelectItem key={unit.value} value={unit.value.toString()}>
                    {unit.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        )}
      </div>

      {/* Fixed height container for error message to prevent layout shift */}
      <div className='min-h-[1rem]'>
        {error && (
          <p className='text-sm leading-tight text-red-600 dark:text-red-400'>
            {error}
          </p>
        )}
      </div>
    </div>
  );
}
