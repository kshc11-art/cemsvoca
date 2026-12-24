// 차림표의 줄처럼 이름과 값을 점선으로 잇는 단추.
import type { ReactNode } from 'react';
import { Icon } from '../icons.tsx';

export function Leader({ label, value, onPress }: { label: ReactNode; value: ReactNode; onPress: () => void }) {
  return (
    <button type="button" className="leader" onClick={onPress}>
      <span>{label}</span><i aria-hidden="true" /><b>{value}</b><Icon name="next" size={18} />
    </button>
  );
}
