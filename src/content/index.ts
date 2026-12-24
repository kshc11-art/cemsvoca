import type { Pack } from '../engine/types.ts';
import pack0001 from './zh.d.orig-0001.json' with { type: 'json' };
import pack0002 from './zh.d.orig-0002.json' with { type: 'json' };
import pack0003 from './zh.d.orig-0003.json' with { type: 'json' };
import pack0004 from './zh.d.orig-0004.json' with { type: 'json' };

// 내장 묶음. order 순서이며, 뒤 묶음의 교체 문장과 새 상황은 앞 묶음의 낱말을 쓴다.
export const builtinPacks: Pack[] = [pack0001, pack0002, pack0003, pack0004] as unknown as Pack[];
