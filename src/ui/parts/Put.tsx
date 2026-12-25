// 단어 하나를 넣는 [넣기]. 넣은 후에는 단추가 있던 자리에 언제부터인지 적힌다.
import { Button } from '@astryxdesign/core/Button';

export function Put({ name, added, onPress }: { name: string; added: string | null; onPress: () => void }) {
  return added ? <span className="nb-when nb-added" role="status">{added}</span> : <Button label={`${name} 넣기`} variant="secondary" size="sm" onClick={onPress}>넣기</Button>;
}
