// 음료 사기: 버블티 한 잔.
const PEARLS = [
  [108, 356], [126, 362], [146, 359], [165, 363], [184, 358], [203, 362], [222, 357], [116, 340], [136, 344],
  [156, 341], [175, 346], [195, 341], [214, 343], [126, 325], [149, 326], [186, 327], [207, 328], [168, 329],
] as const;
const BODY = 'M72 92 L258 92 L236 366 Q235 378 223 378 L107 378 Q95 378 94 366 Z';

export function Cup() {
  return (
    <>
      <defs>
        <linearGradient id="cup-tea" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#E9CBA2" /><stop offset=".55" stopColor="#D9AF7E" /><stop offset="1" stopColor="#B98350" /></linearGradient>
        <linearGradient id="cup-side" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#3a1f0a" stopOpacity=".34" /><stop offset=".13" stopColor="#3a1f0a" stopOpacity=".04" /><stop offset=".22" stopColor="#fff" stopOpacity=".34" />
          <stop offset=".3" stopColor="#fff" stopOpacity=".02" /><stop offset=".8" stopColor="#3a1f0a" stopOpacity=".02" /><stop offset="1" stopColor="#3a1f0a" stopOpacity=".4" />
        </linearGradient>
        <radialGradient id="cup-pearl" cx=".38" cy=".32" r=".8"><stop offset="0" stopColor="#5d3a26" /><stop offset=".55" stopColor="#2b1710" /><stop offset="1" stopColor="#160a06" /></radialGradient>
        <linearGradient id="cup-film" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stopColor="#D5E4DC" /><stop offset=".3" stopColor="#fff" /><stop offset=".7" stopColor="#EAF3EE" /><stop offset="1" stopColor="#BBD0C6" /></linearGradient>
        <linearGradient id="cup-straw" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stopColor="#8E2017" /><stop offset=".35" stopColor="#DB4B3E" /><stop offset="1" stopColor="#8E2017" /></linearGradient>
        <clipPath id="cup-body"><path d={BODY} /></clipPath>
      </defs>
      <ellipse cx="172" cy="384" rx="104" ry="11" fill="#00140d" opacity=".34" />
      <g transform="rotate(9 200 80)">
        <rect x="188" y="-30" width="23" height="120" fill="url(#cup-straw)" />
        <ellipse cx="199.5" cy="-30" rx="11.5" ry="4" fill="#E9695C" /><ellipse cx="199.5" cy="-30" rx="8" ry="2.5" fill="#6E140D" />
      </g>
      <g clipPath="url(#cup-body)">
        <rect x="60" y="92" width="210" height="290" fill="url(#cup-tea)" />
        <g fill="#fff" opacity=".22">
          <rect x="92" y="104" width="46" height="42" rx="9" transform="rotate(-9 115 125)" /><rect x="150" y="100" width="44" height="44" rx="9" transform="rotate(12 172 122)" />
          <rect x="205" y="110" width="42" height="40" rx="9" transform="rotate(-6 226 130)" />
        </g>
        <path d="M60 92h210v9q-105 12-210 0z" fill="#F3DFC2" opacity=".85" />
        {PEARLS.map(([x, y]) => (
          <g key={`${x}-${y}`}><circle cx={x} cy={y} r="10.4" fill="url(#cup-pearl)" /><ellipse cx={x - 3.4} cy={y - 4} rx="2.8" ry="1.9" fill="#fff" opacity=".42" /></g>
        ))}
        <rect x="60" y="92" width="210" height="290" fill="url(#cup-side)" />
      </g>
      <path d={BODY} fill="none" stroke="#fff" strokeOpacity=".35" strokeWidth="1.5" />
      <path d="M62 82q0-7 8-8 95-12 190 0 8 1 8 8v7q0 6-7 7-96 9-192 0-7-1-7-7z" fill="url(#cup-film)" />
      <ellipse cx="165" cy="78" rx="97" ry="9.5" fill="#F7FBF9" /><ellipse cx="165" cy="78" rx="97" ry="9.5" fill="none" stroke="#A9C5B8" strokeWidth="1" />
      <g transform="rotate(9 200 80)"><path d="M186 76q13.5 7 27 0v6q-13.5 5-27 0z" fill="#8E2017" /></g>
    </>
  );
}
