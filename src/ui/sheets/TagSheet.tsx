// 태그 달기: 말 하나나 여럿에. 누르면 저장된다. 미리 정한 것이 위, 내가 적은 것이 아래.
import { type FormEvent, useState } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { TextInput } from '@astryxdesign/core/TextInput';
import { useAnnounce } from '@astryxdesign/core/hooks';
import { PREFS, TAGS, tagItems, tagList } from '../../engine/index.ts';
import { useApp, useAppState } from '../app.ts';
import { Sheet } from './Sheet.tsx';

export function TagSheet({ itemIds, isOpen, onClose }: { itemIds: string[]; isOpen: boolean; onClose: () => void }) {
  const app = useApp();
  const announce = useAnnounce();
  const { snapshot: s } = useAppState();
  const [text, setText] = useState('');
  const own = s.marks.filter((m) => itemIds.includes(m.itemId));
  const on = (tag: string) => own.filter((m) => m.tags?.includes(tag)).length;
  const list = tagList(s);
  const put = (tag: string, isAdding: boolean) => { if (app.outside((x, c) => tagItems(x, itemIds, isAdding ? [tag] : [], isAdding ? [] : [tag], c))) announce(`${tag} ${isAdding ? '달기' : '떼기'}`); };
  const add = (e: FormEvent) => { e.preventDefault(); if (!text.trim()) return; put(text.trim(), true); setText(''); };
  const chips = (rows: typeof list) => rows.length > 0 && (
    <div className="group-chips">
      {rows.map(({ tag, n }) => {
        const have = on(tag);
        const isAll = have > 0 && have === itemIds.length;
        return (
          <button key={tag} type="button" className="chip" aria-pressed={isAll ? true : have ? 'mixed' : false} onClick={() => put(tag, !isAll)}>
            <span data-learn={TAGS.includes(tag) ? undefined : true}>{tag}</span>{have > 0 && !isAll ? <small className="num">{have} / {itemIds.length}</small> : n > 0 && <small className="num">{n}</small>}
          </button>
        );
      })}
    </div>
  );
  return (
    <Sheet isOpen={isOpen} onClose={onClose} label="태그" head={<h2>태그{itemIds.length > 1 && <small className="num"> {itemIds.length}개</small>}</h2>}>
      <div className="tag-sheet">
        {chips(list.filter((x) => TAGS.includes(x.tag)))}
        {chips(list.filter((x) => !TAGS.includes(x.tag)))}
        <form onSubmit={add}>
          <TextInput label="새 태그" isLabelHidden placeholder="새 태그" value={text} onChange={(v) => setText([...v].slice(0, PREFS.tagLen).join(''))} width="100%" enterKeyHint="done" autoCapitalize="off" autoComplete="off" data-learn />
          <Button label="달기" type="submit" variant="secondary" size="md" isDisabled={!text.trim()} />
        </form>
      </div>
    </Sheet>
  );
}

/** 말 하나의 태그: 이름표와, 여는 단추 */
export function Tags({ itemId, look = 'row' }: { itemId: string; look?: 'row' | 'button' }) {
  const { snapshot } = useAppState();
  const [isOpen, setOpen] = useState(false);
  const tags = snapshot.marks.find((m) => m.itemId === itemId)?.tags ?? [];
  return (
    <>
      {look === 'button' ? <Button label="태그" variant="ghost" size="sm" onClick={() => setOpen(true)}>태그{tags.length > 0 && <small className="num"> {tags.length}</small>}</Button> : (
        <button type="button" className="tags-open" aria-label={tags.length ? `태그 ${tags.join(', ')}` : '태그 달기'} onClick={() => setOpen(true)}>
          {tags.length ? tags.map((t) => <span key={t} className="word-tag" data-learn>{t}</span>) : <span className="word-tag" data-empty>태그</span>}
        </button>
      )}
      <TagSheet itemIds={[itemId]} isOpen={isOpen} onClose={() => setOpen(false)} />
    </>
  );
}
