// 버스표 사기: 정류장에 들어온 시외버스의 앞모습. 표는 그 앞에 놓인다.
const LED = '#FFB53D';

export function Bus() {
  return (
    <>
      <defs>
        <linearGradient id="bus-body" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stopColor="#C9BFA6" /><stop offset=".1" stopColor="#F4EDDC" /><stop offset=".5" stopColor="#FFFBF1" /><stop offset=".9" stopColor="#EFE6D2" /><stop offset="1" stopColor="#B9AE93" /></linearGradient>
        <linearGradient id="bus-red" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stopColor="#7E1A12" /><stop offset=".12" stopColor="#C43428" /><stop offset=".5" stopColor="#DB4B3E" /><stop offset=".88" stopColor="#B92D22" /><stop offset="1" stopColor="#74170F" /></linearGradient>
        <linearGradient id="bus-glass" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#20403F" /><stop offset=".55" stopColor="#4F7F7D" /><stop offset="1" stopColor="#9FC3BE" /></linearGradient>
        <radialGradient id="bus-lamp" cx=".42" cy=".38" r=".7"><stop offset="0" stopColor="#fff" /><stop offset=".55" stopColor="#FFF1C4" /><stop offset="1" stopColor="#C9A75A" /></radialGradient>
        <clipPath id="bus-window"><path d="M66 116q0-14 14-14h180q14 0 14 14l4 92q0 12-12 12H74q-12 0-12-12z" /></clipPath>
      </defs>
      <ellipse cx="170" cy="392" rx="140" ry="13" fill="#00140d" opacity=".38" />
      <rect x="70" y="342" width="44" height="50" rx="9" fill="#141B18" /><rect x="226" y="342" width="44" height="50" rx="9" fill="#141B18" />
      <path d="M44 112h-14q-8 0-8 8v8M296 112h14q8 0 8 8v8" fill="none" stroke="#28332E" strokeWidth="6" strokeLinecap="round" />
      <rect x="10" y="126" width="24" height="50" rx="8" fill="#28332E" /><rect x="306" y="126" width="24" height="50" rx="8" fill="#28332E" />
      <rect x="14" y="131" width="15" height="38" rx="5" fill="#8FB2AD" /><rect x="311" y="131" width="15" height="38" rx="5" fill="#8FB2AD" />
      <rect x="104" y="22" width="132" height="26" rx="9" fill="#CFC5AC" />
      <path d="M44 84q0-46 46-46h160q46 0 46 46v252q0 18-18 18H62q-18 0-18-18z" fill="url(#bus-body)" />
      <path d="M70 44q100-14 200 0" fill="none" stroke="#fff" strokeWidth="3" strokeLinecap="round" opacity=".9" />
      <rect x="84" y="56" width="172" height="36" rx="7" fill="#0E1513" />
      <text x="170" y="83" textAnchor="middle" fontSize="25" fontWeight="700" letterSpacing="9" fill={LED} lang="zh-Hant-TW">客運</text>
      <g fill={LED} opacity=".8">{[98, 104, 110, 230, 236, 242].map((x) => <circle key={x} cx={x} cy="74" r="1.700" />)}</g>
      <path d="M66 116q0-14 14-14h180q14 0 14 14l4 92q0 12-12 12H74q-12 0-12-12z" fill="url(#bus-glass)" />
      <g clipPath="url(#bus-window)">
        <path d="M62 190q30-12 60 0v34H62z" fill="#10201D" opacity=".75" /><circle cx="92" cy="170" r="13" fill="#10201D" opacity=".75" />
        <path d="M74 206a20 9 0 0 1 40 0" fill="none" stroke="#0B1513" strokeWidth="4" />
        <path d="M150 96 L96 226 h34 L184 96zM204 96 L150 226 h14 L218 96z" fill="#fff" opacity=".16" />
      </g>
      <path d="M170 102v118" stroke="#16211D" strokeWidth="3" opacity=".5" /><path d="M164 217 L92 200M176 217 L248 200" stroke="#16211D" strokeWidth="3.500" strokeLinecap="round" />
      <path d="M44 232h252v66H44z" fill="url(#bus-red)" /><path d="M44 235h252" stroke="#fff" strokeOpacity=".45" strokeWidth="2" /><path d="M44 304h252" stroke="#B92D22" strokeWidth="4" />
      {[78, 262].map((x) => <g key={x}><circle cx={x} cy="265" r="19" fill="#4E120C" /><circle cx={x} cy="265" r="15.500" fill="url(#bus-lamp)" /></g>)}
      <rect x="100" y="258" width="16" height="14" rx="4" fill="#FFB53D" /><rect x="224" y="258" width="16" height="14" rx="4" fill="#FFB53D" />
      <path d="M48 322h244v14q0 18-18 18H66q-18 0-18-18z" fill="#2A3531" /><path d="M48 322h244" stroke="#5B6B65" strokeWidth="2" />
      <rect x="138" y="329" width="64" height="20" rx="3" fill="#F4F6F5" /><g fill="#15211C" opacity=".75"><rect x="146" y="336" width="20" height="6" rx="1.500" /><rect x="172" y="336" width="22" height="6" rx="1.500" /></g>
    </>
  );
}
