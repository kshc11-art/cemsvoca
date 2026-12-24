import type { Pack } from '../engine/types.ts';
import pack0001 from './zh.d.orig-0001.json' with { type: 'json' };
import pack0002 from './zh.d.orig-0002.json' with { type: 'json' };
import pack0003 from './zh.d.orig-0003.json' with { type: 'json' };
import pack0004 from './zh.d.orig-0004.json' with { type: 'json' };

// 내장 묶음. order 순서이며, 뒤 묶음의 교체 문장과 새 상황은 앞 묶음의 낱말을 쓴다.
export const builtinPacks: Pack[] = [pack0001, pack0002, pack0003, pack0004] as unknown as Pack[];

/** 읽기를 처음 해 볼 때의 견본 한 편(자체 작성). 붙여 넣은 글과 같은 길로 들어간다 */
export const sampleText = {
  title: 'The Bakery on Mill Street',
  text: 'When the bakery on Mill Street changed hands last spring, most of the neighbors took it for granted that the new owner, a quiet man who had spent twenty years fixing ship engines, would give up within a month. He did not. He got up at three every morning, burned the first few batches, and kept at it. By autumn the line outside his door ran around the corner, and nobody remembered ever having doubted him.',
};
