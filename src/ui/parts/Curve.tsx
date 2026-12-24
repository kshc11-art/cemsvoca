// 기억 곡선. 점과 값은 엔진의 memoryOf가 준 그대로 그린다.
import type { Memory } from '../../engine/index.ts';
import { dateText, dayText } from '../format.ts';

const W = 345;
const H = 176;
const PAD = 8;
const TICK_MIN = 52; // 날짜가 겹치지 않는 가장 좁은 간격

export function Curve({ memory, today }: { memory: Memory; today: number }) {
  const { curve } = memory;
  const start = curve[0]?.day;
  const end = curve.at(-1)?.day;
  if (start === undefined || end === undefined || end === start) return null;
  const low = Math.min(0.88, ...curve.map((p) => p.r));
  const x = (day: number) => PAD + ((day - start) / (end - start)) * (W - PAD * 2);
  const y = (r: number) => PAD + ((1 - r) / (1 - low)) * (H - PAD * 2);

  // 구간마다 새로 1에서 시작한다. 날짜가 되돌아가거나 확률이 커지는 곳에서 끊는다.
  const runs: { seg: Memory['curve'][number]['seg']; points: { day: number; r: number }[] }[] = [];
  for (const p of curve) {
    const run = runs.at(-1);
    const last = run?.points.at(-1);
    if (!run || !last || run.seg !== p.seg || p.r > last.r) runs.push({ seg: p.seg, points: [p] });
    else run.points.push(p);
  }
  const line = (points: { day: number; r: number }[]) => points.map((p, i) => `${i ? 'L' : 'M'}${x(p.day).toFixed(1)} ${y(p.r).toFixed(1)}`).join('');
  const due = runs.find((r) => r.seg === 'next')?.points[0]?.day;

  // 날짜: 오늘, 다음 기한, 끝. 자리가 겹치면 뒤의 것을 뺀다.
  const ticks: { at: number; text: string; isToday?: boolean }[] = [];
  const tick = (day: number, text: string, isToday = false) => { if (ticks.every((t) => Math.abs(t.at - x(day)) >= TICK_MIN)) ticks.push({ at: x(day), text, isToday }); };
  if (today >= start && today <= end) tick(today, '오늘', true);
  tick(end, dateText(end));
  if (due !== undefined) tick(due, dateText(due));
  tick(start, dateText(start));

  const said = due !== undefined ? `${dayText(due, today)} 확인, 알았음이면 다음은 ${dateText(end)}` : `${dateText(start)}부터 ${dateText(end)}까지`;
  return (
    <svg className="curve" viewBox={`0 0 ${W} ${H + 28}`} role="img" aria-label={`기억 곡선. ${said}`}>
      <line className="curve-goal" x1="0" x2={W} y1={y(0.9)} y2={y(0.9)} />
      <text className="curve-text" x={W} y={y(0.9) + 18} textAnchor="end">90%</text>
      {runs.map((run, i) => {
        const before = runs[i - 1]?.points.at(-1);
        const first = run.points[0]!;
        return (
          <g key={`${run.seg}:${first.day}:${i}`} data-seg={run.seg}>
            {before && <line className="curve-lift" x1={x(first.day)} x2={x(first.day)} y1={y(1)} y2={y(before.r)} />}
            <path className="curve-line" d={line(run.points)} />
            <circle className="curve-dot" cx={x(first.day)} cy={y(1)} r="5.5" />
          </g>
        );
      })}
      {ticks.map((t) => <text key={t.text} className="curve-text" data-today={t.isToday || undefined} x={Math.min(W, Math.max(0, t.at))} y={H + 22} textAnchor={t.at < 30 ? 'start' : t.at > W - 30 ? 'end' : 'middle'}>{t.text}</text>)}
    </svg>
  );
}

/** 간격이 어떻게 늘었고, 다음에 맞히면 얼마가 되는지 */
export function Intervals({ memory }: { memory: Memory }) {
  const next = memory.curve.filter((p) => p.seg === 'next');
  const ahead = next.length ? next.at(-1)!.day - next[0]!.day : null;
  const past = memory.intervals.slice(-2);
  if (!past.length) return null;
  const list = [...past.map((days) => ({ days, isNext: false })), ...(ahead ? [{ days: ahead, isNext: true }] : [])];
  return (
    <ol className="intervals" aria-label="간격">
      {list.map(({ days, isNext }, i) => <li key={i} data-next={isNext || undefined} style={{ flexGrow: i ? Math.max(1, Math.sqrt(days)) : 0 }}>{i > 0 && <i aria-hidden="true" />}<b>{days}일</b></li>)}
    </ol>
  );
}
