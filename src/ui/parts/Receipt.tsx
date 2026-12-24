// 영수증: 하루와 연습의 마지막 화면.
import type { ReactNode } from 'react';
import type { DaySummary, Item } from '../../engine/index.ts';
import { dateText, langTag } from '../format.ts';

export function Receipt({ title, when, children }: { title: ReactNode; when: string; children: ReactNode }) {
  return (
    <section className="receipt">
      <div className="receipt-paper">
        <div className="receipt-head">{title}<span>{when}</span></div>
        {children}
      </div>
    </section>
  );
}

export const Cut = () => <hr className="cut" />;

export function Entry({ name, value }: { name: ReactNode; value: ReactNode }) {
  return <div className="entry"><dt>{name}</dt><dd>{value}</dd></div>;
}

/** 여러 번 이어 틀려 쉬어 가는 표현. 없으면 줄도 없다 */
export function HeldEntry({ items, lang }: { items: Item[]; lang: string }) {
  if (!items.length) return null;
  return <Entry name={<>보류한 표현 <span className="entry-steps" data-learn>{items.map((it, i) => <span key={it.id} lang={langTag(it.lang ?? lang)}>{i > 0 && ' · '}{it.lemma}</span>)}</span></>} value={items.length} />;
}

/** 앞으로 14일의 날짜별 복습 수. 값은 엔진이 센 것 그대로다 */
export function Forecast({ list }: { list: DaySummary['forecast'] }) {
  const top = Math.max(...list.map((f) => f.count));
  const middle = list[Math.floor(list.length / 2)];
  const last = list.at(-1);
  if (!last || !middle || top === 0) return <p className="note">첫 복습 후 표시</p>;
  return (
    <figure className="forecast">
      <ol>
        {list.map(({ day, count }, i) => (
          <li key={day} data-next={i === 0 || undefined}>
            <span className="vh">{`${dateText(day)} ${count}개`}</span>
            <b aria-hidden="true">{count > 0 && (i === 0 || count === top) ? count : ''}</b>
            <i style={{ blockSize: `${(count / top) * 100}%` }} aria-hidden="true" />
          </li>
        ))}
      </ol>
      <figcaption aria-hidden="true"><span>내일</span><span>{dateText(middle.day)}</span><span>{dateText(last.day)}</span></figcaption>
    </figure>
  );
}
