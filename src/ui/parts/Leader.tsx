// 차림표의 줄처럼 이름과 값을 점선으로 잇는 단추.
import type { ReactNode } from 'react';
import { Icon } from '../icons.tsx';

/** note: 값 앞의 짧은 표시 */
export function Leader({ label, value, note, onPress }: { label: ReactNode; value: ReactNode; note?: string; onPress: () => void }) {
  return (
    <button type="button" className="leader" onClick={onPress}>
      <span>{label}</span><i aria-hidden="true" />{note && <small>{note}</small>}<b>{value}</b><Icon name="next" size={18} />
    </button>
  );
}
