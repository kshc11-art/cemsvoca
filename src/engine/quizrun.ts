// 0.12.0 연습의 새 종류: 판을 시작하고 이어 가는 일. 문제는 quiz.ts, 답 보기는 quizmark.ts
import type { Clock, Item, LibEntry, LogEntry, Quiz, QuizMode, QuizState, Select, Snapshot } from './types.ts';
import { blankRecord, cardsOn, emptyChanges, todayOf } from './plan.ts';
import { QUIZ_KINDS, ctxOf, inOrder, makeQuiz, quizSeed, quizWords } from './quiz.ts';
import { usesOf, koByLemma } from './uses.ts';
import { keyOf } from './util.ts';

/**
 * 한 판. 대상의 말을 설정의 순서로 놓고 앞에서부터 문제를 만든다(재료가 없는 말은 건너뛴다). pool은 저장 층이 quizWant로 읽은 보기의 재료다.
 * 씨앗은 그날과 그 종류로 답한 수여서, 같은 때에 다시 부르면 같은 판과 같은 보기다. 만들 것이 없으면 null
 */
export function startQuiz(s: Snapshot, recent: LogEntry[], sel: Select, mode: QuizMode, o: { size: number }, pool: LibEntry[], c: Clock): QuizState | null {
  if (mode === 'mix' || !QUIZ_KINDS[mode].langs.includes(sel.lang)) return null;
  const day = todayOf(s, c);
  const seed = quizSeed(recent, mode, day);
  const { words, cands } = quizWords(s, recent, sel, pool, day);
  const ctx = ctxOf(s, sel.lang, cands, seed);
  const quiz: Quiz[] = [];
  const items: Record<string, Item> = {};
  for (const w of inOrder(s, recent, words, seed, day)) {
    if (quiz.length >= o.size) break;
    const q = makeQuiz(mode, w, ctx);
    if (!q) continue;
    quiz.push(q);
    items[w.cand.id] = w.row.item;
  }
  if (!quiz.length) return null;
  const ids = new Set(quiz.map((q) => q.itemId));
  const cards = Object.fromEntries(cardsOn(s, day).filter((k) => ids.has(k.itemId)).map((k) => [keyOf(k.itemId, k.dir), k]));
  const koOf = koByLemma(s.items);
  return {
    v: 1, kind: 'quiz', mode, day, seq: 0, lastMs: c.ms, logBase: c.ms, logN: 0, secs: 0, quiz, at: 0, results: [], first: quiz.length, tries: {},
    uses: quiz.map((q) => usesOf(items[q.itemId]!, q.lang, koOf)), cards, items, speak: {}, record: s.days.find((r) => r.day === day) ?? blankRecord(day), changes: emptyChanges(),
  };
}

export const quizOf = (p: QuizState): Quiz | null => p.quiz[p.at] ?? null;
/** 지금 문제가 판 끝에 다시 낸 것인가 */
export const isRetry = (p: QuizState): boolean => p.at >= p.first;
