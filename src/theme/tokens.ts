// 색의 원본. [밝은 화면, 어두운 화면]. 화면에서는 CSS 변수(cemsTheme.ts의 이름)로만 쓴다.
export const colors = {
  page: ['#F4F6F5', '#0F1714'],
  paper: ['#FFFFFF', '#18221E'],
  ink: ['#15211C', '#E9F0EC'],
  inkSoft: ['#4B5A54', '#A9B8B1'],
  inkOff: ['#8A9791', '#5C6963'], // 못 쓰는 단추
  green: ['#0C5C45', '#86CFAE'],
  onGreen: ['#FFFFFF', '#0F1714'],
  greenPale: ['#DCEBE4', '#1D3A30'],
  onGreenPale: ['#0A4A38', '#B9E3CE'],
  greenMid: ['#5E9C86', '#4F8C74'],
  greenSoft: ['#A9CBBD', '#35594B'],
  missed: ['#B92D22', '#FF9C8F'],
  onMissed: ['#FFFFFF', '#0F1714'],
  missedPale: ['#FBE9E6', '#3B211D'],
  // 글자가 얹히는 넓은 초록 바탕(홈 위쪽, 완료, 차림표). 어두운 화면에서도 짙은 초록.
  scene: ['#0C5C45', '#0F4534'],
  sceneDeep: ['#0A4A38', '#0B3427'],
  onScene: ['#FFFFFF', '#E9F0EC'],
  onSceneSoft: ['#D5E4DD', '#B5C9C0'],
  sceneInk: ['#0A4A38', '#0B3427'],
  // 물건에 붙은 종이(이름표, 영수증). 어두운 화면에서도 종이는 밝고, 눈부심만 줄인다.
  tag: ['#FFFFFF', '#E6ECE8'],
  tagInk: ['#15211C', '#15211C'],
  tagInkSoft: ['#4B5A54', '#44534D'],
  stamp: ['#B92D22', '#B92D22'],
  tagGreen: ['#0C5C45', '#0C5C45'],
  tagGreenSoft: ['#9CC3B3', '#8DB3A3'],
  shadow: ['#0014104D', '#00080666'], // 종이가 물건에 드리우는 그늘
  segment: ['#FFFFFF', '#3A4943'], // 둘 이상 가운데 켜진 칸
  line: ['#15211C1F', '#E9F0EC1F'],
  lineStrong: ['#15211C55', '#E9F0EC55'],
  control: ['#75857E', '#6E8078'],
  overlay: ['#0B1F1876', '#000000A6'],
} satisfies Record<string, [light: string, dark: string]>;

type Pair = [light: string, dark: string];
/** 설정의 색: 초록 대신 쓸 것. 초록은 위의 원본 그대로다. 글자가 얹히는 바탕과 글자의 대비는 4.5:1 이상(시험이 잰다) */
export const accents = {
  blue: { green: ['#1F4E79', '#8FC1EE'], greenPale: ['#DFE9F3', '#1C3144'], onGreenPale: ['#173E62', '#BCDAF5'], greenMid: ['#5F8CB5', '#4F7CA3'], greenSoft: ['#A9C4DD', '#34536F'], scene: ['#1F4E79', '#163A5B'], sceneDeep: ['#183F63', '#112E49'], onSceneSoft: ['#D6E3EF', '#B5C6D6'], sceneInk: ['#183F63', '#112E49'], tagGreen: ['#1F4E79', '#1F4E79'], tagGreenSoft: ['#9DB9D4', '#8DA9C4'] },
  brown: { green: ['#6B4423', '#DDB68D'], greenPale: ['#F0E6DC', '#3A2C1F'], onGreenPale: ['#553518', '#EBD0B3'], greenMid: ['#A88561', '#8F6E4C'], greenSoft: ['#D3BCA4', '#5C4733'], scene: ['#6B4423', '#4C3119'], sceneDeep: ['#573719', '#3C2613'], onSceneSoft: ['#EADFD3', '#CDBDAC'], sceneInk: ['#573719', '#3C2613'], tagGreen: ['#6B4423', '#6B4423'], tagGreenSoft: ['#C7AD92', '#B59C82'] },
  gray: { green: ['#3D4A52', '#B9C7CF'], greenPale: ['#E4E9EC', '#2A343A'], onGreenPale: ['#2F3B42', '#D3DEE4'], greenMid: ['#80909A', '#687882'], greenSoft: ['#BAC6CD', '#475660'], scene: ['#3D4A52', '#2C373E'], sceneDeep: ['#313D44', '#232D33'], onSceneSoft: ['#DDE4E8', '#BAC5CB'], sceneInk: ['#313D44', '#232D33'], tagGreen: ['#3D4A52', '#3D4A52'], tagGreenSoft: ['#A9B6BE', '#98A5AD'] },
} satisfies Record<string, Partial<Record<keyof typeof colors, Pair>>>;
export type Accent = 'green' | keyof typeof accents;

/** 색 하나가 쓰이는 CSS 변수의 이름. cemsTheme.ts와 같다 */
const VARS: Record<keyof (typeof accents)['blue'], string[]> = {
  green: ['--color-accent', '--color-text-accent', '--color-icon-accent'], greenPale: ['--color-accent-muted'], onGreenPale: ['--color-on-accent-muted'], greenMid: ['--color-accent-mid'], greenSoft: ['--color-accent-soft'],
  scene: ['--color-scene'], sceneDeep: ['--color-scene-deep'], onSceneSoft: ['--color-on-scene-secondary'], sceneInk: ['--color-scene-ink'], tagGreen: ['--color-tag-accent'], tagGreenSoft: ['--color-tag-accent-soft'],
};
/** 고른 색의 변수들. 테마가 변수를 두는 자리(html과 그 안의 테마)마다 덮는다 */
export function accentCss(accent: Accent): string {
  if (accent === 'green') return '';
  const lines = Object.entries(accents[accent]).flatMap(([name, [light, dark]]) => VARS[name as keyof typeof VARS].map((v) => `${v}: light-dark(${light}, ${dark});`));
  return `html, html [data-astryx-theme] { ${lines.join(' ')} }`;
}
