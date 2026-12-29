// 기기 기능의 창구. 실패는 모두 값으로 알린다.
export { keepSoundCheck, playTone, soundCheck } from './audio.ts';
export type { SoundCheck, SoundWay } from './audio.ts';
export { findVoice, hasVoice, speak } from './speech.ts';
export type { Said, SpeakEnd, SpeakOptions, SpeakResult } from './speech.ts';
export { record } from './recorder.ts';
export type { Clip, RecordError, RecordOptions, RecordResult, Recording } from './recorder.ts';
export { askBadge, badgeState, showBadge } from './badge.ts';
export type { BadgeState } from './badge.ts';
export { keepAwake, requestPersistence } from './keep.ts';
export { githubFeed } from './feed.ts';
export type { FeedFailure, GithubFeed } from './feed.ts';
export { pickFile, saveFile } from './files.ts';
export type { PickResult, SaveResult } from './files.ts';
