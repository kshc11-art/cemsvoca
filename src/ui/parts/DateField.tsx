// 날짜 칸. 기기의 날짜 선택을 그대로 쓰고, 보이는 글은 앱의 표기(2.22.)다.
// Astryx의 DateInput은 여러 나라의 달력까지 들어 있어 앱이 100KB쯤 커진다.
import { useId } from 'react';
import { Field } from '@astryxdesign/core/Field';
import { IconButton } from '@astryxdesign/core/IconButton';
import { dayOfIso, farText, isoOf } from '../format.ts';
import { Icon } from '../icons.tsx';

type Props = { label: string; value: number | undefined; /** 이 학습일부터 */ min: number; today: number; isDisabled?: boolean; onChange: (day: number | undefined) => void };

export function DateField({ label, value, min, today, isDisabled, onChange }: Props) {
  const id = useId();
  return (
    <Field label={label} inputID={id} width="100%">
      <div className="date">
        <span aria-hidden="true" data-empty={value === undefined || undefined}>{value === undefined ? '없음' : farText(value, today)}</span>
        <input
          id={id} type="date" value={value === undefined ? '' : isoOf(value)} min={isoOf(min)} disabled={isDisabled}
          onClick={(e) => { try { e.currentTarget.showPicker?.(); } catch { /* 기기가 스스로 연다 */ } }}
          onChange={(e) => { const next = e.currentTarget.value ? dayOfIso(e.currentTarget.value) : undefined; if (next === undefined || next >= min) onChange(next); }}
        />
        {value !== undefined && !isDisabled && <IconButton label={`${label} 지우기`} icon={<Icon name="close" size={18} />} variant="ghost" size="sm" onClick={() => onChange(undefined)} />}
      </div>
    </Field>
  );
}
