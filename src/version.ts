declare const __APP_VERSION__: string;

/** package.json의 판 번호. 빌드 밖(node --test)에서는 'dev'. */
export const APP_VERSION = typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : 'dev';
