import { Users } from 'lucide-react';
import type { GroupSummary } from '@/lib/api';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';

/** Placeholder for the personal calendar before it exists on any device. */
const PERSONAL = 'personal-group-default';

interface PrivateCalendarPickerProps {
  groups: readonly GroupSummary[];
  /** Resolved target group pubkey; undefined means the personal calendar. */
  value: string | undefined;
  onChange: (groupPk: string | undefined) => void;
  disabled?: boolean;
}

/** Choose which private calendar a new invisible event goes into. */
export function PrivateCalendarPicker({
  groups,
  value,
  onChange,
  disabled,
}: PrivateCalendarPickerProps) {
  const hasPersonal = groups.some((g) => g.personal);
  return (
    <div className='grid gap-2'>
      <Label className='flex items-center gap-2 text-xs font-semibold tracking-wider text-zinc-500 uppercase'>
        <Users className='h-3.5 w-3.5' />
        Private calendar
      </Label>
      <Select
        value={value ?? PERSONAL}
        onValueChange={(v) => onChange(v === PERSONAL ? undefined : v)}
        disabled={disabled}
      >
        <SelectTrigger className='h-10 rounded-xl dark:bg-zinc-900 dark:text-zinc-100'>
          <SelectValue placeholder='Personal' />
        </SelectTrigger>
        <SelectContent>
          {!hasPersonal && <SelectItem value={PERSONAL}>Personal</SelectItem>}
          {groups.map((g) => (
            <SelectItem key={g.group_pk} value={g.group_pk}>
              {g.personal
                ? g.name
                : `${g.name} · ${g.members.length} member${g.members.length === 1 ? '' : 's'}`}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}
