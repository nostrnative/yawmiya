import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';

// Common IANA timezones grouped by region
const TIMEZONE_GROUPS = {
  'Offsets / Common': ['UTC', 'CET', 'Etc/GMT-2'],
  'North America': [
    'America/New_York',
    'America/Chicago',
    'America/Denver',
    'America/Los_Angeles',
    'America/Toronto',
    'America/Vancouver',
    'America/Mexico_City',
    'America/Costa_Rica',
  ],
  Europe: [
    'Europe/London',
    'Europe/Paris',
    'Europe/Berlin',
    'Europe/Rome',
    'Europe/Madrid',
    'Europe/Amsterdam',
    'Europe/Stockholm',
    'Europe/Moscow',
  ],
  Asia: [
    'Asia/Tokyo',
    'Asia/Shanghai',
    'Asia/Hong_Kong',
    'Asia/Singapore',
    'Asia/Seoul',
    'Asia/Mumbai',
    'Asia/Dubai',
    'Asia/Bangkok',
  ],
  Australia: [
    'Australia/Sydney',
    'Australia/Melbourne',
    'Australia/Perth',
    'Australia/Adelaide',
  ],
  Other: [
    'Pacific/Auckland',
    'Africa/Cairo',
    'Africa/Johannesburg',
    'America/Sao_Paulo',
    'America/Argentina/Buenos_Aires',
  ],
};

interface TimezoneSelectorProps {
  value?: string;
  onChange: (timezone: string) => void;
  className?: string;
  disabled?: boolean;
  placeholder?: string;
}

export default function TimezoneSelector({
  value = '',
  onChange,
  className,
  disabled,
  placeholder = 'Select timezone',
}: TimezoneSelectorProps) {
  // Device/user timezones outside the curated list still need an item so the
  // trigger shows the selected value.
  const isUnlistedValue =
    !!value &&
    value !== 'utc-placeholder-internal-id' &&
    !Object.values(TIMEZONE_GROUPS).some((zones) => zones.includes(value));

  return (
    <Select value={value} onValueChange={onChange} disabled={disabled}>
      <SelectTrigger className={className}>
        <SelectValue placeholder={placeholder} />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value='utc-placeholder-internal-id'>
          {placeholder}
        </SelectItem>
        {isUnlistedValue && (
          <SelectItem value={value}>{value.replace(/_/g, ' ')}</SelectItem>
        )}
        {Object.entries(TIMEZONE_GROUPS).map(([groupName, timezones]) => (
          <SelectGroup key={groupName}>
            <SelectLabel>{groupName}</SelectLabel>
            {timezones.map((timezone) => (
              <SelectItem key={timezone} value={timezone}>
                {timezone === 'Etc/GMT-2'
                  ? 'CEST (+02:00)'
                  : timezone === 'CET'
                    ? 'CET (+01:00)'
                    : timezone.replace(/_/g, ' ')}
              </SelectItem>
            ))}
          </SelectGroup>
        ))}
      </SelectContent>
    </Select>
  );
}
