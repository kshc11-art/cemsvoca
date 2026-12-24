// Astryx 테마. 고친 뒤 `npm run theme`으로 built/를 다시 만든다.
import { defineTheme } from '@astryxdesign/core/theme';
import { neutralTheme } from '@astryxdesign/theme-neutral/built';
import { colors as c } from './tokens.ts';

const korean = "-apple-system, BlinkMacSystemFont, 'Apple SD Gothic Neo', 'Noto Sans KR', 'Malgun Gothic', sans-serif";
const px = (n: number) => `${n / 16}rem`;

// 간격은 4px 단위. 글자 크기를 키워도 간격은 그대로 둔다.
const steps = ['0', '0-5', '1', '1-5', '2', '3', '4', '5', '6', '7', '8', '9', '10', '11', '12'];
const spacing = Object.fromEntries(steps.map((s) => [`--spacing-${s}`, `${Number(s.replace('-', '.')) * 4}px`]));

const type = {
  '--font-family-body': korean,
  '--font-family-heading': korean,

  // 아이폰의 글자 크기 설정은 Astryx의 Theme이 이 값들에 곱한다.
  '--font-size-4xs': px(12),
  '--font-size-3xs': px(12),
  '--font-size-2xs': px(13),
  '--font-size-xs': px(14),
  '--font-size-sm': px(15),
  '--font-size-base': px(17),
  '--font-size-lg': px(18),
  '--font-size-xl': px(20),
  '--font-size-2xl': px(25),
  '--font-size-3xl': px(34),
  '--font-size-4xl': px(40),
  '--font-size-5xl': px(46),
  '--text-body-leading': '1.5',
  '--text-supporting-leading': '1.5',
  '--text-heading-1-weight': 'var(--font-weight-bold)',
  '--text-heading-2-weight': 'var(--font-weight-bold)',
};

const fast = '140ms';
const medium = '260ms';
const ease = 'cubic-bezier(0.2, 0.8, 0.2, 1)';

export const cemsTheme = defineTheme({
  name: 'cems',
  extends: neutralTheme,
  tokens: {
    ...spacing,

    '--color-background-body': c.page,
    '--color-background-surface': c.paper,
    '--color-background-card': c.paper,
    '--color-background-popover': c.paper,
    '--color-background-muted': c.page,
    '--color-neutral': c.line,
    '--color-text-primary': c.ink,
    '--color-icon-primary': c.ink,
    '--color-text-secondary': c.inkSoft,
    '--color-icon-secondary': c.inkSoft,
    '--color-text-disabled': c.inkOff,
    '--color-icon-disabled': c.inkOff,
    '--color-accent': c.green,
    '--color-text-accent': c.green,
    '--color-icon-accent': c.green,
    '--color-on-accent': c.onGreen,
    '--color-accent-muted': c.greenPale,
    '--color-error': c.missed,
    '--color-text-error': c.missed,
    '--color-on-error': c.onMissed,
    '--color-error-muted': c.missedPale,
    '--color-on-error-muted': c.missed,
    '--color-border': c.line,
    '--color-border-emphasized': c.lineStrong,
    '--color-border-control': c.control,
    '--color-track': c.line,
    '--color-overlay': c.overlay,

    '--radius-inner': '6px',
    '--radius-element': '14px',
    '--radius-container': '16px',
    '--radius-page': '24px',

    '--size-element-sm': '44px',
    '--size-element-md': '48px',
    '--size-element-lg': '56px',

    ...type,

    '--duration-fast-min': fast,
    '--duration-fast': fast,
    '--duration-fast-max': fast,
    '--duration-medium-min': medium,
    '--duration-medium': medium,
    '--duration-medium-max': medium,
    '--ease-standard': ease,
    '--ease-entrance': ease,
    '--ease-move': ease,
    '--ease-exit': ease,
  },
  localTokens: {
    '--color-on-accent-muted': c.onGreenPale,
    '--color-accent-mid': c.greenMid,
    '--color-accent-soft': c.greenSoft,
    '--color-scene': c.scene,
    '--color-scene-deep': c.sceneDeep,
    '--color-on-scene': c.onScene,
    '--color-on-scene-secondary': c.onSceneSoft,
    '--color-scene-ink': c.sceneInk,
    '--color-tag': c.tag,
    '--color-tag-ink': c.tagInk,
    '--color-tag-ink-secondary': c.tagInkSoft,
    '--color-stamp': c.stamp,
    '--color-tag-accent': c.tagGreen,
    '--color-tag-accent-soft': c.tagGreenSoft,
    '--color-shadow-paper': c.shadow,
    '--color-segment': c.segment,

    '--font-ko': korean,
    '--font-zh': "'LXGW WenKai TC', 'PingFang TC', 'Noto Sans TC', sans-serif",
    // 아이폰의 New York. 화면에서 오래 읽는 글꼴이고 기기에 있어 처음부터 그 글꼴로 그려진다(받는 동안 줄이 바뀌지 않는다)
    '--font-en': "ui-serif, 'New York', Georgia, serif",

    // 중국어 크기. 위의 단계를 읽으므로 글자 크기 설정을 함께 따른다.
    '--font-size-zh-sm': 'var(--font-size-lg)',
    '--font-size-zh-md': 'calc(var(--font-size-xl) * 1.15)',
    '--font-size-zh-lg': 'var(--font-size-3xl)',
    '--font-size-zh-xl': 'var(--font-size-4xl)',
    '--font-size-zh-2xl': 'var(--font-size-5xl)',
    '--leading-zh': '1.25',
    // 오래 읽는 영어 글. 375px 폭에서 한 줄에 40자 안팎
    '--font-size-read': 'calc(var(--font-size-base) * 1.12)',
  },
  components: {
    button: {
      base: { fontWeight: '600' },
      'size:lg': { fontSize: 'var(--font-size-lg)' },
      'variant:secondary': {
        backgroundColor: 'var(--color-background-surface)',
        boxShadow: 'inset 0 0 0 1px var(--color-border-emphasized)',
      },
      // 초록 바탕(홈 위쪽, 영수증) 위의 단추
      'variant:on-scene': { backgroundColor: 'var(--color-on-scene)', color: 'var(--color-scene-ink)' },
      'variant:on-scene-quiet': { backgroundColor: 'transparent', color: 'var(--color-on-scene)' },
      // 켠 필터의 이름표. 누르면 꺼진다
      'variant:filter-on': { borderRadius: '999px', backgroundColor: 'var(--color-accent-muted)', color: 'var(--color-on-accent-muted)', fontSize: 'var(--font-size-sm)' },
    },
    'toggle-button': {
      base: { borderRadius: '999px', backgroundColor: 'var(--color-background-surface)', boxShadow: 'inset 0 0 0 1px var(--color-border)', paddingInline: 'var(--spacing-4)', fontSize: 'var(--font-size-sm)', fontWeight: '500' },
      'isPressed:true': { backgroundColor: 'var(--color-accent)', color: 'var(--color-on-accent)', boxShadow: 'none' },
    },
    'segmented-control': { base: { borderRadius: 'var(--radius-element)' } },
    'segmented-control-item': {
      base: { borderRadius: '10px' },
      selected: { backgroundColor: 'var(--color-segment)' },
      'size:md': { height: 'max(44px, 1lh)' },
    },
    'progress-bar-track': { base: { height: '4px', borderRadius: '2px', backgroundColor: 'var(--color-track)' } },
    'progress-bar-fill': { base: { borderRadius: '2px' } },
    'text-input': { base: { backgroundColor: 'var(--color-background-surface)' } },
    'text-area': { base: { backgroundColor: 'var(--color-background-surface)' } },
    'list-item': { base: { paddingInline: 'var(--spacing-4)' } },
    'bottom-sheet': { base: { backgroundColor: 'var(--color-background-surface)' } },
  },
  adaptations: {
    rules: [
      // neutral은 손가락으로 쓰는 좁은 화면의 글자를 다시 정한다. 같은 조건에서 되돌린다.
      { when: { pointer: 'coarse', width: { below: 'lg' } }, value: { tokens: type } },
      {
        when: { motion: 'reduce' },
        value: {
          tokens: {
            '--duration-fast-min': '1ms',
            '--duration-fast': '1ms',
            '--duration-fast-max': '1ms',
            '--duration-medium-min': '1ms',
            '--duration-medium': '1ms',
            '--duration-medium-max': '1ms',
          },
        },
      },
    ],
  },
});
