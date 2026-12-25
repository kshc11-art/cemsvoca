import {
  VERSION, ZH_LINES, EN_LINE, STEPS, WAYS, VERDICT_KO,
  pickVoice, lineTimeoutMs, reopenOk, testFileText, checkFileText, iosVersion, resultRows, resultText,
} from './logic.js';
import * as store from './store.js';

const AI_URL = 'https://generativelanguage.googleapis.com/v1beta/models?key=check';
const APP_NAME = '아이폰 확인';
const FILE_NAME = 'cems-check.json';
const LINE_GAP_MS = 1000;
const RECORD_MS = 3000;
const FOOT_REST_MS = 400;

const $ = (id) => document.getElementById(id);
const sleep = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });
const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2);

const runId = newId();
const freshState = () => ({ runId, step: 'install', token: newId() });
let state = freshState();
let storageOk = true;
let turn = 0; // 단계를 옮기면 늘어난다. 앞 단계에서 기다리던 일은 이 값이 달라지면 멈춘다.

// ---------- 화면 도구 ----------

function make(tag, className, text) {
  const el = document.createElement(tag);
  if (className) el.className = className;
  if (text) el.textContent = text;
  return el;
}

function makeIcon(name) {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('class', 'icon');
  svg.setAttribute('aria-hidden', 'true');
  const use = document.createElementNS(ns, 'use');
  use.setAttribute('href', `#i-${name}`);
  svg.append(use);
  return svg;
}

// 글자마다 田字格 한 칸. 낭독기는 칸이 아니라 문장 전체를 읽는다.
function makeCells(chars, perLine) {
  const cells = make('span', 'cells');
  cells.setAttribute('aria-hidden', 'true');
  cells.style.setProperty('--per-line', perLine);
  cells.append(...[...chars].map((char) => make('span', 'cell', char.trim())));
  return cells;
}

function fillLines(list, texts) {
  list.lang = 'zh-Hant-TW';
  const longest = Math.max(...ZH_LINES.map((text) => [...text].length));
  list.replaceChildren(...texts.map((text) => {
    const li = make('li');
    li.append(make('span', 'vh', text), makeCells(text, longest));
    return li;
  }));
}

// 홈 화면 그림: 빈 자리 가운데 이 앱의 아이콘 하나
function fillHome(home) {
  home.replaceChildren(...Array.from({ length: 12 }, (_, i) => {
    const slot = make('span', i === 5 ? 'here' : '');
    if (i === 5) {
      const icon = make('img');
      icon.src = 'icon.svg';
      icon.alt = '';
      slot.append(icon, make('b', '', APP_NAME));
    }
    return slot;
  }));
}

function markLine(list, index) {
  [...list.children].forEach((li, i) => {
    if (i === index) li.setAttribute('aria-current', 'true');
    else li.removeAttribute('aria-current');
  });
}

// 화면마다 채운 단추는 지금 할 일 하나뿐이다.
function emphasize(button) {
  for (const other of button.closest('section').querySelectorAll('.btn')) {
    other.classList.toggle('main', other === button);
  }
}

function say(step, text, { problem = false, quiet = false } = {}) {
  const status = $(`${step}-status`);
  status.classList.toggle('problem', problem);
  status.classList.toggle('vh', quiet);
  status.textContent = text;
}

function reveal(el) {
  el.classList.remove('off');
  el.scrollIntoView({
    block: 'nearest',
    behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
  });
}

function resetAsk(ask) {
  ask.classList.add('off');
  for (const option of ask.querySelectorAll('.option')) option.setAttribute('aria-pressed', 'false');
}

function onAnswer(ask, action) {
  const options = [...ask.querySelectorAll('.option')];
  for (const option of options) {
    const answer = option.textContent;
    option.append(makeIcon('check'));
    option.addEventListener('click', () => {
      for (const other of options) other.setAttribute('aria-pressed', String(other === option));
      action(answer);
    });
  }
}

// 하는 동안 다시 눌러도 겹치지 않는다. disabled와 달리 초점을 잃지 않는다.
function onTap(button, action) {
  button.addEventListener('click', async () => {
    if (button.getAttribute('aria-disabled') === 'true') return;
    button.setAttribute('aria-disabled', 'true');
    try {
      await action();
    } finally {
      button.removeAttribute('aria-disabled');
    }
  });
}

function setNext(step, ready) {
  const next = document.querySelector(`#${step} .next`);
  next.hidden = !ready;
  document.querySelector(`#${step} .foot .btn:not(.next)`).hidden = ready;
  if (ready) emphasize(next);
}

// ---------- 단계 이동과 저장 ----------

async function save() {
  state.runId = runId;
  try {
    await store.save(state);
    storageOk = true;
  } catch {
    storageOk = false; // 메모리의 state로 계속한다.
  }
}

function update(step, change) {
  state[step] = { ...state[step], ...change };
  return save();
}

async function go(step, { focus = true, reopened = false } = {}) {
  leave();
  const main = document.querySelector('main');
  main.inert = true; // 저장을 기다리는 동안 앞 단계의 단추가 눌리지 않게 한다.
  state.step = step;
  if (step === 'keep') state.keep = { persisted: await askPersist() };
  if (step !== 'install') await save();

  for (const section of document.querySelectorAll('section')) section.hidden = section.id !== step;
  showProgress(step);
  enter[step]?.({ reopened });
  main.inert = false;
  restFoot(step);
  scrollTo(0, 0);
  if (focus) $(`${step}-title`).focus({ preventScroll: true });
}

// 다음과 건너뛰기는 같은 자리에 있다. 두 번 눌러 새 단계까지 건너뛰지 않게 잠시 쉰다.
function restFoot(step) {
  const foot = document.querySelector(`#${step} .foot`);
  foot.inert = true;
  setTimeout(() => { foot.inert = false; }, FOOT_REST_MS);
}

// 결과에서 '다시'로 온 단계는 마치면 결과로 돌아간다.
function goNext() {
  const next = state.only ? 'result' : STEPS[STEPS.indexOf(state.step) + 1] ?? 'result';
  delete state.only;
  return go(next);
}

function leave() {
  turn += 1;
  stopSpeech();
  stopMic();
  stopAudio();
  setType('auto');
}

function showProgress(step) {
  const now = STEPS.indexOf(step) + 1;
  $('progress').hidden = now === 0;
  $('progress-text').textContent = `${STEPS.length}단계 가운데 ${now}단계`;
  $('strip').replaceChildren(...STEPS.map((_, i) => make('span', i < now ? 'past' : '')));
}

async function askPersist() {
  try {
    return await Promise.race([navigator.storage?.persist?.(), sleep(1000)]);
  } catch {
    return undefined;
  }
}

// ---------- 음성 ----------

// 0.1.1의 방식: 누른 순간의 speak()뿐이다. 이 아이폰에서 들은 유일한 방식이라 재생 방식과 소리 없는 파일은 '소리 방식' 단계에서만 쓴다.
const synth = window.speechSynthesis;
let utterance = null; // 붙들어 두지 않으면 iOS가 종료 신호를 잃는다.
let cancelledAt = 0;
let tell = () => {}; // '소리 방식' 단계에서 온 신호를 적는다.

const voiceNow = (lang) => pickVoice(synth?.getVoices() ?? [], lang);

// 음성 목록은 늦게 채워질 수 있어 2초까지 다시 본다.
async function findVoice(lang) {
  const until = Date.now() + 2000;
  while (!voiceNow(lang) && Date.now() < until) await sleep(100);
  return voiceNow(lang);
}

function stopSpeech() {
  if (!utterance) return;
  utterance = null;
  synth.cancel();
  cancelledAt = Date.now();
}

function speakLine(text, lang) {
  return new Promise((resolve) => {
    const mine = new SpeechSynthesisUtterance(text);
    mine.onstart = () => tell('시작');
    const finish = (played) => {
      clearTimeout(timer);
      if (utterance === mine) utterance = null;
      resolve(played);
    };
    const timer = setTimeout(() => {
      tell('끝 신호 없음');
      stopSpeech();
      finish(false);
    }, lineTimeoutMs(text));
    mine.lang = lang;
    const voice = voiceNow(lang);
    if (voice) mine.voice = voice;
    mine.onend = () => { tell('끝'); finish(true); };
    mine.onerror = (event) => { tell(`오류 ${event.error}`); finish(false); };
    utterance = mine;
    synth.speak(mine);
  });
}

// 첫 speak()는 누른 순간에 불러야 하므로, 멈춘 직후가 아니면 기다리지 않는다.
async function playLines(texts, lang, onLine = () => {}) {
  const mine = turn;
  let played = 0;
  const rest = cancelledAt + 250 - Date.now(); // cancel() 직후의 speak()는 삼켜질 수 있다.
  if (rest > 0) await sleep(rest);
  for (const [i, text] of texts.entries()) {
    if (i > 0) await sleep(LINE_GAP_MS);
    if (mine !== turn) return null;
    onLine(i);
    if (await speakLine(text, lang)) played += 1;
    onLine(-1);
  }
  return mine === turn ? played : null;
}

const VOICE_STEPS = { zh: 'zh-TW', en: 'en-US' };

function showVoice(step, voice, waiting = false) {
  const lang = VOICE_STEPS[step];
  const text = voice ? `${voice.name}, ${voice.lang}` : waiting ? '확인 중' : `${lang} 없음`;
  $(`${step}-voice`).textContent = `이 아이폰의 음성: ${text}`;
}

function setUpVoiceStep(step, texts, onLine) {
  const lang = VOICE_STEPS[step];
  const play = $(`${step}-play`);
  const ask = $(`${step}-ask`);

  enter[step] = async () => {
    delete state[step];
    resetAsk(ask);
    setNext(step, false);
    emphasize(play);
    say(step, '');
    showVoice(step, voiceNow(lang), true);
    showVoice(step, await findVoice(lang));
  };

  onTap(play, async () => {
    if (!synth) {
      say(step, '음성 재생 기능 없음', { problem: true });
      return;
    }
    say(step, '재생 중', { quiet: true });
    const mine = turn;
    const played = await playLines(texts, lang, onLine);
    const voice = await findVoice(lang);
    if (mine !== turn) return;
    showVoice(step, voice); // 처음 소리를 낸 후에야 목록을 주는 기기가 있다.
    update(step, { voice: voice?.name ?? null, lang: voice?.lang ?? null, played });
    say(step, '재생 완료. 들린 소리 선택', { quiet: true });
    reveal(ask);
  });

  onAnswer(ask, (answer) => {
    update(step, { answer });
    if (answer === '소리 없음') say(step, `음량과 무음 모드 확인 후 ${play.textContent}`);
    else say(step, '');
    setNext(step, true);
  });
}

// ---------- 소리 방식 ----------

// 읽는 소리는 앱의 자리, <audio>와 audioSession은 다른 자리라 서로를 끊을 수 있다. 하나씩 들어 보고 까닭을 가른다.
let type = 'auto';
function setType(next) {
  if (type === next) return;
  type = next;
  try {
    if (navigator.audioSession) navigator.audioSession.type = next;
  } catch { /* 지원하지 않는 값이면 그대로 둔다. */ }
}

function wavFile(secs, at) {
  const size = Math.round(8000 * secs);
  const wav = new DataView(new ArrayBuffer(44 + size));
  const text = (to, value) => [...value].forEach((char, i) => wav.setUint8(to + i, char.charCodeAt(0)));
  text(0, 'RIFF'); wav.setUint32(4, 36 + size, true); text(8, 'WAVEfmt ');
  wav.setUint32(16, 16, true); wav.setUint16(20, 1, true); wav.setUint16(22, 1, true);
  wav.setUint32(24, 8000, true); wav.setUint32(28, 8000, true); wav.setUint16(32, 1, true); wav.setUint16(34, 8, true);
  text(36, 'data'); wav.setUint32(40, size, true);
  for (let i = 0; i < size; i += 1) wav.setUint8(44 + i, Math.round(128 + 127 * at(i)));
  return URL.createObjectURL(new Blob([wav], { type: 'audio/wav' }));
}

let clip = null;
function playClip() { // 소리 없는 0.05초를 한 번
  clip ??= new Audio(wavFile(0.05, () => 0));
  clip.onplaying = () => tell('무음 재생');
  clip.play().catch(() => tell('무음 거절'));
}

async function playTone() {
  const tone = new Audio(wavFile(0.6, (i) => 0.6 * Math.min(1, i / 200) * Math.sin((2 * Math.PI * 440 * i) / 8000)));
  const ended = new Promise((resolve) => { tone.onended = tone.onerror = resolve; });
  tone.onplaying = () => tell('재생');
  await tone.play().catch((error) => tell(`오류 ${error.name}`));
  await Promise.race([ended, sleep(2000)]);
  tone.pause();
  tone.removeAttribute('src');
  tone.load();
}

// 첫 speak()까지 await 없이 간다.
const WAY_START = {
  plain: () => setType('auto'),
  type: () => setType('playback'),
  clip: () => { setType('playback'); playClip(); },
  again: () => setType('auto'),
};

function setUpWaysStep() {
  const ask = $('ways-ask');
  let last = null; // 마지막으로 들은 방식과 그때 온 신호

  const show = () => {
    for (const { id, name } of WAYS) $(`way-${id}`).setAttribute('aria-label', `${name}${state.ways?.[id] ? `, ${state.ways[id].answer}` : ''}`);
    for (const { id } of WAYS) $(`way-${id}-said`).textContent = state.ways?.[id]?.answer ?? '';
  };
  enter.ways = () => {
    delete state.ways;
    last = null;
    resetAsk(ask);
    setNext('ways', false);
    say('ways', '');
    show();
  };

  let busy = false;
  for (const { id, name } of WAYS) {
    $(`way-${id}`).addEventListener('click', async () => {
      if (busy) return;
      if (id !== 'tone' && !synth) return say('ways', '음성 재생 기능 없음', { problem: true });
      busy = true;
      const mine = turn;
      const from = performance.now();
      const heard = [];
      tell = (signal) => heard.push(`${signal} ${((performance.now() - from) / 1000).toFixed(1)}`);
      last = { id, heard };
      for (const way of WAYS) $(`way-${way.id}`).classList.toggle('main', way.id === id);
      say('ways', '재생 중', { quiet: true });
      if (id === 'tone') await playTone();
      else {
        WAY_START[id]();
        const rest = cancelledAt + 250 - Date.now();
        if (rest > 0) await sleep(rest);
        await speakLine(ZH_LINES[0], 'zh-TW');
        if (mine === turn) await sleep(LINE_GAP_MS);
        if (mine === turn) await speakLine(EN_LINE, 'en-US');
      }
      busy = false;
      tell = () => {};
      if (mine !== turn) return;
      for (const option of ask.querySelectorAll('.option')) option.setAttribute('aria-pressed', 'false');
      $('ways-ask-title').textContent = `${name}, 들린 소리`;
      say('ways', '재생 완료. 들린 소리 선택', { quiet: true });
      reveal(ask);
    });
  }
  onAnswer(ask, (answer) => {
    if (!last) return;
    update('ways', { [last.id]: { answer, signals: last.heard.join(', ') } });
    show();
    setNext('ways', true);
  });
}

// ---------- 녹음 ----------

let mic = null;
let audio = null;

function stopMic() { // 마이크가 열려 있으면 음성이 작게 들린다.
  mic?.getTracks().forEach((track) => track.stop());
  mic = null;
}

function stopAudio() {
  if (!audio) return;
  audio.pause();
  URL.revokeObjectURL(audio.src);
  audio = null;
}

const RECORD_PROBLEM = {
  denied: '마이크 사용 거부됨. 아이폰 설정의 Safari 항목에서 마이크 허용 후 다시 녹음',
  unsupported: '녹음 기능 없음',
  failed: '녹음 실패. 마이크를 사용하는 다른 앱을 닫고 다시 녹음',
};

function recordProblem(error) {
  if (error === 'unsupported') return error;
  return ['NotAllowedError', 'SecurityError'].includes(error?.name) ? 'denied' : 'failed';
}

// 녹음이 되면 소리 파일, 그사이 단계를 옮겼으면 null.
async function recordVoice() {
  if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) throw 'unsupported';
  const mine = turn;
  const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  if (mine !== turn) {
    stream.getTracks().forEach((track) => track.stop());
    return null;
  }
  mic = stream;
  try {
    const mimeType = ['audio/mp4', 'audio/webm;codecs=opus'].find((type) => MediaRecorder.isTypeSupported(type));
    const recorder = new MediaRecorder(stream, mimeType ? { mimeType } : {});
    const chunks = [];
    const stopped = new Promise((resolve, reject) => {
      recorder.ondataavailable = (event) => chunks.push(event.data);
      recorder.onstop = resolve;
      recorder.onerror = (event) => reject(event.error);
    });
    recorder.start();
    say('record', '녹음 중, 3초 동안 말하기');
    for (let i = 0; i < 3; i += 1) {
      showSeconds(i + 1, true);
      await sleep(RECORD_MS / 3);
      if (mine !== turn) return null;
    }
    if (recorder.state !== 'inactive') recorder.stop();
    await Promise.race([stopped, sleep(3000)]);
    const blob = new Blob(chunks, { type: recorder.mimeType });
    if (!blob.size) throw new Error('빈 녹음');
    return mine === turn ? blob : null;
  } finally {
    if (mine === turn) stopMic();
  }
}

function showSeconds(count, active = false) {
  const cells = makeCells([...'一二三'].map((char, i) => (i < count ? char : ' ')).join(''), 3);
  cells.lang = 'zh-Hant-TW';
  $('record-seconds').replaceChildren(cells);
  $('record-seconds').setAttribute('aria-current', String(active));
}

// 녹음 → 내 소리 듣기 → 중국어 다시 듣기. 같은 자리에서 단추만 바뀐다.
function showRecordPart(part) {
  const button = { start: $('record-start'), play: $('record-play'), zh: $('record-zh') }[part];
  const hadFocus = $('record').querySelector('.acts').contains(document.activeElement);
  $('record-play').hidden = part !== 'play';
  $('record-zh').hidden = part !== 'zh';
  $('record-seconds').hidden = part === 'zh';
  $('record-lines').hidden = part !== 'zh';
  emphasize(button);
  if (hadFocus) button.focus({ preventScroll: true });
}

function resetRecord() {
  stopSpeech();
  stopAudio();
  delete state.record;
  resetAsk($('heard-ask'));
  resetAsk($('after-ask'));
  setNext('record', false);
  showSeconds(0);
  showRecordPart('start');
  say('record', '');
}

function setUpRecordStep() {
  onTap($('record-start'), async () => {
    const mine = turn;
    resetRecord();
    say('record', '마이크 사용 허용 필요');
    try {
      const blob = await recordVoice();
      if (!blob) return;
      audio = new Audio(URL.createObjectURL(blob));
      showSeconds(3);
      showRecordPart('play');
      say('record', '녹음 완료');
    } catch (error) {
      if (mine !== turn) return;
      const problem = recordProblem(error);
      update('record', { error: problem });
      showSeconds(0);
      say('record', RECORD_PROBLEM[problem], { problem: true });
    }
  });

  onTap($('record-play'), async () => {
    const mine = turn;
    const mineAudio = audio;
    say('record', '재생 중');
    let ok = true;
    try {
      const ended = new Promise((resolve) => {
        mineAudio.onended = mineAudio.onpause = mineAudio.onerror = resolve;
      });
      mineAudio.currentTime = 0;
      await mineAudio.play();
      await Promise.race([ended, sleep(RECORD_MS + 3000)]);
      ok = !mineAudio.error;
    } catch {
      ok = false;
    }
    if (mine !== turn || mineAudio !== audio) return;
    if (ok) say('record', '');
    else say('record', "재생 실패. 다시 녹음하거나 '들리지 않음' 선택", { problem: true });
    reveal($('heard-ask'));
  });

  onAnswer($('heard-ask'), (heard) => {
    stopAudio();
    update('record', { heard });
    $('heard-ask').classList.add('off');
    showRecordPart('zh');
    say('record', '2단계에서 들은 크기와 비교');
  });

  onTap($('record-zh'), async () => {
    const mine = turn;
    const lines = $('record-lines');
    await playLines(ZH_LINES.slice(0, 1), 'zh-TW', (i) => markLine(lines, i));
    if (mine === turn && !$('record-zh').hidden) reveal($('after-ask'));
  });

  onAnswer($('after-ask'), (after) => {
    update('record', { after });
    setNext('record', true);
  });
}

// ---------- 파일 ----------

function downloadFile(file) {
  const link = make('a');
  link.href = URL.createObjectURL(file);
  link.download = file.name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
}

function setUpFileStep() {
  const input = $('file-input');

  onTap($('file-save'), async () => {
    const mine = turn;
    const file = new File([testFileText(state.token)], FILE_NAME, { type: 'application/json' });
    try {
      if (navigator.canShare?.({ files: [file] })) await navigator.share({ files: [file] });
      else downloadFile(file);
    } catch (error) {
      if (mine !== turn) return;
      if (error.name === 'AbortError') { // 공유 창을 닫은 것은 실패가 아니다.
        say('file', '저장 취소됨');
        return;
      }
      downloadFile(file);
    }
    if (mine !== turn) return;
    say('file', '');
    emphasize($('file-pick'));
  });

  $('file-pick').addEventListener('click', () => {
    input.value = ''; // 같은 파일을 다시 선택해도 알 수 있게 한다.
    input.click();
  });

  input.addEventListener('change', async () => {
    const [file] = input.files;
    if (!file) return;
    const mine = turn;
    const text = await file.text().catch(() => null);
    if (mine !== turn) return;
    const ok = text !== null && checkFileText(text, state.token);
    update('file', { ok });
    if (ok) say('file', '저장한 내용과 같음');
    else if (text === null) say('file', `파일 읽기 실패. ${FILE_NAME} 다시 선택`, { problem: true });
    else say('file', `저장한 내용과 다름. ${FILE_NAME} 다시 선택`, { problem: true });
    setNext('file', true);
  });
}

// ---------- 저장 유지 ----------

function sayNotClosed() {
  say('keep', '앱이 닫히지 않음. 앱 전환 화면에서 위로 밀어 닫고 다시 열기');
}

// ---------- 결과 ----------

async function checkAi() {
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), 8000);
  try {
    const response = await fetch(AI_URL, { cache: 'no-store', signal: abort.signal });
    await response.text(); // 본문을 읽을 수 있으면 직접 부를 수 있는 것이다.
    return { ok: true, status: response.status };
  } catch {
    return { ok: false };
  } finally {
    clearTimeout(timer);
  }
}

const ICONS = { pass: 'check', fail: 'cross', unknown: 'dash' };

function showResults({ aiPending = false } = {}) {
  $('result-rows').replaceChildren(...resultRows(state).map((row) => {
    const li = make('li');
    li.dataset.item = row.step;
    const value = make('span', 'value');
    if (row.step === 'ai' && aiPending) {
      value.append(make('span', 'verdict unknown', '확인 중'));
    } else {
      const word = make('span', `verdict ${row.verdict}`);
      word.append(makeIcon(ICONS[row.verdict]), make('span', '', VERDICT_KO[row.verdict]));
      value.append(word);
      if (row.detail) value.append(make('span', 'detail', row.detail));
    }
    li.append(make('span', 'name', row.label), value);
    if (STEPS.includes(row.step) && row.verdict !== 'pass') {
      const again = make('button', 'again', '다시');
      again.type = 'button';
      again.setAttribute('aria-label', `${row.label} 다시`);
      again.addEventListener('click', () => {
        state.only = true;
        go(row.step);
      });
      li.append(again);
    }
    return li;
  }));
}

function setUpResult() {
  const copy = $('result-copy');

  onTap(copy, async () => {
    const text = resultText(state, {
      ios: iosVersion(navigator.userAgent, CSS.supports('anchor-name', '--a')),
      width: screen.width,
      height: screen.height,
    });
    try {
      await navigator.clipboard.writeText(text);
      say('result', '복사 완료');
    } catch {
      say('result', '복사 실패. 아래 글을 길게 눌러 복사', { problem: true });
      const area = $('result-text');
      area.value = text;
      area.hidden = false;
      area.style.height = 'auto';
      area.style.height = `${area.scrollHeight + 2}px`; // 테두리 2px
    }
  });

  onTap($('result-reset'), async () => {
    await store.clear().catch(() => {});
    state = freshState();
    await go('install');
  });
}

// ---------- 단계별 시작 ----------

const isHomeScreenApp = () =>
  navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;

const enter = {
  install() {
    const opened = isHomeScreenApp();
    $('install-how').hidden = opened;
    $('install-done').hidden = !opened;
    setNext('install', opened);
  },

  record: resetRecord,

  file() {
    delete state.file;
    setNext('file', false);
    emphasize($('file-save'));
    say('file', '');
  },

  keep({ reopened }) {
    say('keep', '');
    $('keep-how').hidden = !storageOk;
    if (!storageOk) {
      state.keep = { ok: false };
      say('keep', '저장 실패', { problem: true });
      emphasize($('keep-result'));
    } else if (reopened) {
      sayNotClosed();
    }
  },

  async result() {
    const mine = turn;
    say('result', '');
    $('result-text').hidden = true;
    emphasize($('result-copy'));
    if (!state.ai?.ok) {
      showResults({ aiPending: true });
      $('result-copy').setAttribute('aria-disabled', 'true');
      const ai = await checkAi();
      $('result-copy').removeAttribute('aria-disabled');
      if (mine !== turn) return;
      update('ai', ai);
    }
    showResults();
  },
};

async function boot() {
  $('version').textContent = `${APP_NAME} ${VERSION}`;
  $('en-line').textContent = EN_LINE;
  $('file-name').textContent = FILE_NAME;
  document.querySelectorAll('.home').forEach(fillHome);
  fillLines($('zh-lines'), ZH_LINES);
  fillLines($('record-lines'), ZH_LINES.slice(0, 1));

  setUpWaysStep();
  setUpVoiceStep('zh', ZH_LINES, (i) => markLine($('zh-lines'), i));
  setUpVoiceStep('en', [EN_LINE]);
  setUpRecordStep();
  setUpFileStep();
  setUpResult();

  document.querySelector('#install .next').addEventListener('click', () => {
    state.install = { standalone: true };
    goNext();
  });
  $('install-skip').addEventListener('click', () => {
    state.install = { standalone: false };
    goNext();
  });
  for (const next of document.querySelectorAll('section:not(#install) .next')) next.addEventListener('click', goNext);
  for (const skip of document.querySelectorAll('.skip')) {
    skip.addEventListener('click', () => {
      state[state.step] = { ...state[state.step], skipped: true };
      goNext();
    });
  }
  $('keep-result').addEventListener('click', () => {
    if (storageOk) state.keep = { ...state.keep, skipped: true };
    go('result');
  });

  // 음성 목록이 늦게 오면 표시를 고친다.
  synth?.addEventListener?.('voiceschanged', () => {
    const lang = VOICE_STEPS[state.step];
    if (lang && voiceNow(lang)) showVoice(state.step, voiceNow(lang));
  });
  // 앱을 닫지 않고 돌아왔으면 알린다.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && state.step === 'keep' && storageOk) sayNotClosed();
  });
  document.addEventListener('touchstart', () => {}, { passive: true }); // iOS는 이것이 있어야 :active를 그린다.

  let saved = null;
  try {
    saved = await store.load();
  } catch {
    storageOk = false;
  }
  if (!saved || !$(saved.step)) return go('install', { focus: false });

  state = saved;
  const navType = performance.getEntriesByType('navigation')[0]?.type;
  if (['keep', 'result'].includes(saved.step) && !saved.keep?.ok && storageOk && reopenOk({ savedRunId: saved.runId, currentRunId: runId, navType })) {
    state.keep = { ...saved.keep, ok: true, skipped: false };
    return go('result', { focus: false });
  }
  return go(saved.step, { focus: false, reopened: true });
}

boot();
