// 설계서 5.1과 8장의 고정값
export const APP = '0.13.0';
export const PARAMS = 'fsrs6-default-r90-m365';
// 채점 규칙의 이름(0.10.0). 기록마다 남는다. 등급을 내는 법을 바꾸면 이름도 바꾼다. 이 이름이 없는 줄은 0.9.0까지의 규칙이다
export const RULE = 'g4';
export const W = [
  0.212, 1.2931, 2.3065, 8.2956, 6.4133, 0.8334, 3.0194, 0.001, 1.8722, 0.1666, 0.796, 1.4835, 0.0614, 0.2629,
  1.6483, 0.6014, 1.8729, 0.5425, 0.0912, 0.0658, 0.1542,
];
export const RETENTION = 0.9;
export const MAX_INTERVAL = 365;
// 기한 전의 맞힘을 계산하기 시작하는 때: 간격의 이만큼이 지난 뒤(0.10.0). 그 전의 맞힘은 기록만 남는다
export const EARLY_SHARE = 0.5;

export const SHARE = { review: 0.4, text: 0.4, tryout: 0.2 };
export const HOLD_REVIEW_SHARE = 0.6;
export const NEW_CARDS_PER_DAY = 20;
export const TARGETS_PER_SCREEN = 6;
export const EST = { screen: 8, target: 3, newTarget: 6, produce: 18, newProduce: 36 };
export const EST_SAMPLE = 50;
export const EST_SCALE: [number, number] = [0.5, 3];
export const CANDIDATE_DAYS = 14;
export const HOLD_CANDIDATES = 20;
export const HOLD_DAYS = 2;
export const SUSPEND_MISSES = 4;
// '몰랐음'으로 쉬어 가는 표현이 스스로 돌아오기까지의 날(달력)
export const HELD_REST_DAYS = 14;
export const BACK_AFTER_DAYS = 7;
export const START_MIN_SECS = 180;
export const LINE_SECS = 45;
export const FORECAST_DAYS = 14;
// 화면 하나에 머문 시간으로 세는 상한. 닫았다 다시 연 사이의 시간이 구간 시간에 들어가지 않게 한다
export const STEP_MAX_SECS = 300;
// 복습 화면은 길어야 36초로 잡은 화면이다. 300초면 한 번 멈춘 것이 10분 과정의 복습 상한(240초)을 다 쓴다
export const REVIEW_STEP_MAX_SECS = 60;

/** 낱말 확인의 단추 넷(0.13.0): 어려움의 첫 간격, 알았음의 확인까지(known일에서 spread일 사이로 말마다 흩는다), 하루에 복습에 서는 아는 말 확인의 수, 넘긴 말에서 하루에 뽑는 수, 목록 한 쪽 */
export const FIRST = { hardDays: 3, known: 21, spread: 14, perDay: 3, draw: 2, page: 20 };
