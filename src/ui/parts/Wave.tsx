// 소리의 모양. 막대 수는 읽는 시간의 어림, 높이는 문장마다 정해진 무늬다. 실제 소리를 잰 값이 아니다.
import { isOn, readSecs, type SoundState } from '../sound.ts';

const COUNT: [number, number] = [14, 26];

function heights(text: string, secs: number): number[] {
  let seed = [...text].reduce((n, c) => (Math.imul(n, 31) + c.codePointAt(0)!) >>> 0, 7);
  const count = Math.min(COUNT[1], Math.max(COUNT[0], Math.round(secs * 7.4)));
  return Array.from({ length: count }, (_, i) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const swell = 0.45 + 0.55 * Math.sin((Math.PI * (i + 0.5)) / count) * (0.6 + 0.4 * Math.sin(i * 1.7));
    return Math.max(0.14, Math.min(1, swell * (0.55 + (seed % 100) / 160)));
  });
}

export function Wave({ text, lang, now }: { text: string; lang: string; now: SoundState }) {
  const list = heights(text, readSecs(text, lang));
  const secs = readSecs(text, lang, now.rate);
  return (
    <div className="wave" key={now.turn} data-state={isOn(now) ? 'playing' : now.heard > 0 ? 'heard' : 'idle'} aria-hidden="true">
      {list.map((h, i) => <i key={i} style={{ blockSize: `${Math.round(h * 100)}%`, animationDelay: `${((secs * i) / list.length).toFixed(2)}s` }} />)}
    </div>
  );
}
