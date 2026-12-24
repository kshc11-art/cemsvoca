// 임시 화면. Task 5가 src/ui의 화면으로 바꾸고 이 파일과 TokenSheet.css를 지운다.
import './TokenSheet.css';
import { Button } from '@astryxdesign/core/Button';
import { Heading } from '@astryxdesign/core/Heading';
import { Text } from '@astryxdesign/core/Text';
import { APP_VERSION } from './version.ts';

const SWATCHES = [
  ['바탕', '--color-background-body', '--color-text-primary'],
  ['종이', '--color-background-surface', '--color-text-primary'],
  ['보조', '--color-background-surface', '--color-text-secondary'],
  ['초록', '--color-accent', '--color-on-accent'],
  ['옅은 초록', '--color-accent-muted', '--color-on-accent-muted'],
  ['짙은 초록', '--color-scene-deep', '--color-on-scene'],
  ['몰랐음', '--color-error-muted', '--color-text-error'],
] as const;

export function TokenSheet() {
  return (
    <main className="sheet">
      <Heading level={1}>언어 학습</Heading>
      <Text type="supporting">{APP_VERSION}</Text>
      <p className="sheet-line" lang="zh-Hant-TW">要大杯還是小杯？</p>
      <p className="sheet-line sheet-bold" lang="zh-Hant-TW">買飲料</p>
      <ul className="sheet-swatches">
        {SWATCHES.map(([name, background, color]) => (
          <li key={name} style={{ background: `var(${background})`, color: `var(${color})` }}>{name}</li>
        ))}
      </ul>
      <Button label="오늘 시작" size="lg" variant="primary" width="100%" />
      <Button label="다시 듣기" size="lg" variant="secondary" width="100%" />
      <Button label="닫기" size="md" variant="ghost" />
    </main>
  );
}
