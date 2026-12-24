// 단어 덱만 켠 날: 고리로 묶은 단어 카드. 오늘의 덱 이름은 맨 앞 카드에 적힌다.
export function Cards() {
  return (
    <>
      <defs>
        <linearGradient id="cd-paper" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#fff" /><stop offset="1" stopColor="#E3EAE6" /></linearGradient>
        <linearGradient id="cd-ring" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#F2F5F3" /><stop offset=".45" stopColor="#9FB0A8" /><stop offset=".7" stopColor="#DDE6E1" /><stop offset="1" stopColor="#6F8179" /></linearGradient>
      </defs>
      <ellipse cx="170" cy="354" rx="132" ry="12" fill="#00140d" opacity=".36" />
      <g transform="rotate(9 84 150)"><rect x="66" y="128" width="222" height="196" rx="12" fill="#C98A2B" /></g>
      <g transform="rotate(5 84 150)"><rect x="64" y="130" width="222" height="196" rx="12" fill="url(#cd-paper)" /><rect x="64" y="130" width="222" height="196" rx="12" fill="none" stroke="#15211C" strokeOpacity=".12" /></g>
      <g transform="rotate(1.500 84 150)"><rect x="62" y="134" width="222" height="196" rx="12" fill="#DCEBE4" /><rect x="62" y="134" width="222" height="196" rx="12" fill="none" stroke="#15211C" strokeOpacity=".12" /></g>
      <g transform="rotate(-2 84 150)">
        <rect x="58" y="138" width="224" height="198" rx="12" fill="url(#cd-paper)" /><rect x="58" y="138" width="224" height="198" rx="12" fill="none" stroke="#15211C" strokeOpacity=".1" />
        <circle cx="84" cy="164" r="9" fill="#0A4A38" />
      </g>
      <circle cx="87" cy="126" r="42" fill="none" stroke="#00140d" strokeOpacity=".26" strokeWidth="8" />
      <circle cx="84" cy="122" r="42" fill="none" stroke="url(#cd-ring)" strokeWidth="8" /><path d="M52 108a36 36 0 0 1 40-20" fill="none" stroke="#fff" strokeOpacity=".7" strokeWidth="2" strokeLinecap="round" />
    </>
  );
}
