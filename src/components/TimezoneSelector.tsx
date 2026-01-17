import { Select } from '@/components/ui/select';

// Common IANA timezones grouped by region
const TIMEZONE_GROUPS = {
  UTC: ['UTC'],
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
  const handleChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    onChange(e.target.value);
  };

  return (
    <Select
      value={value}
      onChange={handleChange}
      className={className}
      disabled={disabled}
    >
      <option value=''>{placeholder}</option>
      {Object.entries(TIMEZONE_GROUPS).map(([groupName, timezones]) => (
        <optgroup key={groupName} label={groupName}>
          {timezones.map((timezone) => (
            <option key={timezone} value={timezone}>
              {timezone.replace(/_/g, ' ')}
            </option>
          ))}
        </optgroup>
      ))}
    </Select>
  );
}
