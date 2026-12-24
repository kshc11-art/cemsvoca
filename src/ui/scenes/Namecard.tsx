// 처음 만난 사람: 뚜껑을 연 명함첩과 만년필. 오늘의 명함은 뚜껑과 앞판 사이에 꽂힌다.
export function Namecard() {
  return (
    <>
      <defs>
        <linearGradient id="nc-metal" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#F2E6C8" /><stop offset=".22" stopColor="#C9AE74" /><stop offset=".42" stopColor="#F6EDD6" /><stop offset=".62" stopColor="#BE9F61" /><stop offset="1" stopColor="#8C6F3B" />
        </linearGradient>
        <linearGradient id="nc-inside" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#6F5A30" /><stop offset=".5" stopColor="#A58A53" /><stop offset="1" stopColor="#57451F" /></linearGradient>
        <linearGradient id="nc-card" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#fff" /><stop offset="1" stopColor="#E3EAE6" /></linearGradient>
      </defs>
      <ellipse cx="170" cy="386" rx="142" ry="13" fill="#00140d" opacity=".36" />
      <path d="M52 66q0-20 20-20h196q20 0 20 20v250H52z" fill="url(#nc-metal)" />
      <path d="M52 66q0-20 20-20h196q20 0 20 20" fill="none" stroke="#FFF8E4" strokeOpacity=".8" strokeWidth="1.5" />
      <path d="M64 72q0-14 14-14h184q14 0 14 14v244H64z" fill="url(#nc-inside)" />
      <path d="M64 200 L186 58 h44 L64 252z" fill="#fff" opacity=".13" /><path d="M64 282 L256 58 h12 L64 300z" fill="#fff" opacity=".1" />
      <g transform="rotate(7 180 180)">
        <rect x="74" y="96" width="206" height="128" rx="5" fill="url(#nc-card)" />
        <rect x="252" y="106" width="16" height="16" rx="3" fill="#B92D22" opacity=".85" /><g fill="#15211C" opacity=".22"><rect x="160" y="110" width="78" height="5" rx="2" /><rect x="186" y="122" width="52" height="4" rx="2" /></g>
      </g>
      <g transform="rotate(-5 160 180)">
        <rect x="58" y="106" width="212" height="132" rx="5" fill="url(#nc-card)" /><rect x="58" y="106" width="212" height="132" rx="5" fill="none" stroke="#15211C" strokeOpacity=".08" />
        <circle cx="82" cy="126" r="9" fill="#0C5C45" opacity=".8" /><rect x="98" y="120" width="66" height="5" rx="2" fill="#15211C" opacity=".22" /><rect x="98" y="130" width="42" height="4" rx="2" fill="#15211C" opacity=".16" />
      </g>
    </>
  );
}

/** 이름이 적힌 명함이 없을 때(첫 화면) 그 자리에 두는 빈 명함 */
export function NamecardBlank() {
  return <g transform="rotate(-2 170 230)"><rect x="54" y="150" width="232" height="150" rx="5" fill="#fff" /><g fill="#15211C"><rect x="78" y="178" width="92" height="14" rx="3" opacity=".7" /><rect x="78" y="204" width="60" height="7" rx="3" opacity=".3" /></g></g>;
}

export function NamecardFront() {
  return (
    <>
      <defs>
        <linearGradient id="nc-front" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#FBF3DD" /><stop offset=".08" stopColor="#D7BE86" /><stop offset=".5" stopColor="#C0A264" /><stop offset="1" stopColor="#8F723D" /></linearGradient>
        <linearGradient id="nc-sheen" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stopColor="#4B3A16" stopOpacity=".45" /><stop offset=".16" stopColor="#fff" stopOpacity=".34" /><stop offset=".34" stopColor="#fff" stopOpacity="0" /><stop offset=".78" stopColor="#fff" stopOpacity=".16" /><stop offset="1" stopColor="#4B3A16" stopOpacity=".5" /></linearGradient>
        <linearGradient id="nc-pen" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#7E1A12" /><stop offset=".28" stopColor="#E2594B" /><stop offset=".55" stopColor="#B92D22" /><stop offset="1" stopColor="#6E140D" /></linearGradient>
      </defs>
      <path d="M42 298q0-6 6-6h244q6 0 6 6l-7 70q-2 14-16 14H65q-14 0-16-14z" fill="url(#nc-front)" />
      <path d="M42 298q0-6 6-6h244q6 0 6 6l-7 70q-2 14-16 14H65q-14 0-16-14z" fill="url(#nc-sheen)" />
      <path d="M140 292h60v7q0 6-6 6h-48q-6 0-6-6z" fill="#7A602E" opacity=".55" /><path d="M43 293.500h254" stroke="#FFFBEC" strokeWidth="1.500" opacity=".9" />
      <ellipse cx="206" cy="396" rx="118" ry="6" fill="#00140d" opacity=".3" />
      <g transform="rotate(-4 200 384)">
        <rect x="96" y="377" width="126" height="15" rx="7.500" fill="url(#nc-pen)" /><rect x="216" y="376" width="96" height="17" rx="8.500" fill="url(#nc-pen)" />
        <rect x="213" y="375.500" width="8" height="18" rx="1.500" fill="#E9D59E" /><rect x="236" y="373.500" width="66" height="3.600" rx="1.800" fill="#F1E1B4" />
        <path d="M98 379 L76 384.500 L98 390z" fill="#E9D59E" /><path d="M110 380.500h96M228 380h64" stroke="#fff" strokeOpacity=".5" strokeWidth="1.600" strokeLinecap="round" />
      </g>
    </>
  );
}
