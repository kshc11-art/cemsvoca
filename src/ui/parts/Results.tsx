// 스스로 매기는 판정 단추. 아래 줄은 그 판정으로 정해지는 다음 날짜다.
import { Button } from '@astryxdesign/core/Button';

export type Result = { label: string; when?: string; onPress: () => void };

/** 마지막 것이 가장 잘한 판정이며 화면에서 하나뿐인 채운 단추다. extra는 그 아래 한 줄 */
export function Results({ list, extra }: { list: Result[]; extra?: Result }) {
  return (
    <div className="results">
      <div className="results-row">
        {list.map(({ label, when, onPress }, i) => (
          <Button key={label} label={when ? `${label}, ${when}` : label} size="lg" variant={i === list.length - 1 ? 'primary' : 'secondary'} onClick={onPress}>
            <span className="result"><span>{label}</span>{when && <span className="result-when">{when}</span>}</span>
          </Button>
        ))}
      </div>
      {extra && (
        <Button label={extra.when ? `${extra.label}, ${extra.when}` : extra.label} variant="ghost" size="md" width="100%" onClick={extra.onPress}>
          <span className="result-line">{extra.label}{extra.when && <span className="result-when">{extra.when}</span>}</span>
        </Button>
      )}
    </div>
  );
}
