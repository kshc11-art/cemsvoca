import type { LangModule } from './types.ts';
import { zhTW } from './zh-TW.ts';
import { en } from './en.ts';

export type { LangModule } from './types.ts';

const MODULES: Record<string, LangModule> = { 'zh-TW': zhTW, en };

export function langOf(id: string): LangModule | undefined {
  return MODULES[id];
}
