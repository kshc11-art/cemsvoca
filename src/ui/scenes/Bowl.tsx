// 식당: 우육면 한 그릇. 주문표는 그릇 앞에 놓인다.
const NOODLES = [
  'M70 176q24-22 60-18t58 16', 'M64 184q34-20 70-12t66 14', 'M78 168q30-18 62-10t52 22', 'M90 190q28-24 60-14t50 12', 'M74 192q20-10 46-6t60 8',
  'M104 164q34-10 58 8t26 20', 'M84 180q40-18 84-2',
];
const SCALLION = [[118, 168], [146, 194], [178, 166], [214, 190], [92, 186], [196, 200], [160, 158]] as const;

export function Bowl() {
  return (
    <>
      <defs>
        <linearGradient id="bowl-side" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stopColor="#AEBFC2" /><stop offset=".16" stopColor="#EEF4F3" /><stop offset=".45" stopColor="#fff" /><stop offset=".8" stopColor="#E3EBEB" /><stop offset="1" stopColor="#9DB0B4" /></linearGradient>
        <radialGradient id="bowl-broth" cx=".45" cy=".4" r=".75"><stop offset="0" stopColor="#C8632A" /><stop offset=".6" stopColor="#99401A" /><stop offset="1" stopColor="#5E220D" /></radialGradient>
        <linearGradient id="bowl-beef" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#9A5A3A" /><stop offset=".5" stopColor="#6E3820" /><stop offset="1" stopColor="#43200F" /></linearGradient>
        <linearGradient id="bowl-stick" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#E2594B" /><stop offset=".5" stopColor="#B92D22" /><stop offset="1" stopColor="#6E140D" /></linearGradient>
        <linearGradient id="bowl-steam" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#fff" stopOpacity="0" /><stop offset=".5" stopColor="#fff" stopOpacity=".4" /><stop offset="1" stopColor="#fff" stopOpacity="0" /></linearGradient>
        <clipPath id="bowl-body"><path d="M22 184C26 292 92 356 126 362h88c34-6 100-70 104-178z" /></clipPath>
        <clipPath id="bowl-soup"><ellipse cx="170" cy="184" rx="130" ry="37" /></clipPath>
      </defs>
      <ellipse cx="172" cy="390" rx="120" ry="12" fill="#00140d" opacity=".36" />
      <g fill="none" stroke="url(#bowl-steam)" strokeWidth="13" strokeLinecap="round">
        <path d="M104 128c-18-24 18-38 0-66s12-34 4-48" /><path d="M158 120c-18-26 20-40 0-70s14-36 4-52" /><path d="M212 126c-14-22 16-34 0-58s10-28 4-40" />
      </g>
      <path d="M128 358h84l-6 22q-1 6-8 6h-56q-7 0-8-6z" fill="#C4D1D2" /><path d="M128 358h84l-2 8h-80z" fill="#8FA3A6" opacity=".6" />
      <path d="M22 184C26 292 92 356 126 362h88c34-6 100-70 104-178z" fill="url(#bowl-side)" />
      <g clipPath="url(#bowl-body)" fill="none" stroke="#23529A">
        <path d="M14 206q156 60 312 0" strokeWidth="3" /><path d="M16 214q154 60 308 0" strokeWidth="1.500" /><path d="M40 282q130 56 260 0" strokeWidth="2" />
        {Array.from({ length: 11 }, (_, i) => {
          const x = 30 + i * 28;
          const y = 236 + 26 * Math.sin((Math.PI * (i + 0.5)) / 11);
          return <path key={x} d={`M${x} ${y + 14}q0-16 14-16t12 11-10 8-6-8`} strokeWidth="2.600" strokeLinecap="round" opacity=".88" />;
        })}
      </g>
      <ellipse cx="170" cy="184" rx="148" ry="46" fill="#F9FCFB" /><ellipse cx="170" cy="184" rx="148" ry="46" fill="none" stroke="#23529A" strokeWidth="3" opacity=".85" />
      <ellipse cx="170" cy="185" rx="134" ry="39" fill="#C9D5D6" /><ellipse cx="170" cy="188" rx="130" ry="36" fill="url(#bowl-broth)" />
      <g clipPath="url(#bowl-soup)">
        <g fill="none" strokeLinecap="round"><g stroke="#B98A45" strokeWidth="8">{NOODLES.map((d) => <path key={d} d={d} />)}</g><g stroke="#F6E2B4" strokeWidth="5.500">{NOODLES.map((d) => <path key={d} d={d} />)}</g></g>
        <g transform="rotate(-8 236 168)"><path d="M214 176q-8-30 22-32t48 20q-8 26-34 24t-36-12z" fill="#2F7A41" /><path d="M222 176q18-20 52-18M236 178q4-16 14-28" stroke="#A9D08B" strokeWidth="3" fill="none" strokeLinecap="round" /></g>
        <g>
          <path d="M122 188l30-12 30 8-4 20-32 8-24-10z" fill="url(#bowl-beef)" /><path d="M128 188l26-9 22 6M130 196l24 4 22-7" stroke="#C98B66" strokeWidth="2" fill="none" opacity=".7" />
          <path d="M176 168l26-14 28 10 2 16-30 10-24-8z" fill="url(#bowl-beef)" /><path d="M182 168l22-10 22 7M184 176l18 7 24-7" stroke="#C98B66" strokeWidth="2" fill="none" opacity=".7" />
        </g>
        {SCALLION.map(([x, y]) => <ellipse key={`${x}-${y}`} cx={x} cy={y} rx="5" ry="3.200" fill="none" stroke="#5FAE57" strokeWidth="2.600" />)}
        <g fill="#F4A64A" opacity=".7"><circle cx="66" cy="196" r="4" /><circle cx="252" cy="204" r="5" /><circle cx="228" cy="212" r="3" /><circle cx="100" cy="208" r="3.500" /></g>
      </g>
      <g transform="rotate(-38 236 172)"><rect x="160" y="160" width="196" height="8" rx="3" fill="url(#bowl-stick)" /><rect x="322" y="160" width="34" height="8" rx="3" fill="#E9D59E" /></g>
      <g transform="rotate(-43 240 176)"><rect x="164" y="168" width="196" height="8" rx="3" fill="url(#bowl-stick)" /><rect x="326" y="168" width="34" height="8" rx="3" fill="#E9D59E" /></g>
      <path d="M24 196q146 78 292 0" fill="none" stroke="#fff" strokeWidth="3" opacity=".7" />
    </>
  );
}
