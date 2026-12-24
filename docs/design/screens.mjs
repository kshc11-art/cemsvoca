import fs from 'node:fs';
const ic=(n,s=20,w=1.75)=>fs.readFileSync(`node_modules/lucide-static/icons/${n}.svg`,'utf8').replace(/<!--.*?-->/s,'').replace(/width="24"/,`width="${s}"`).replace(/height="24"/,`height="${s}"`).replace(/stroke-width="2"/,`stroke-width="${w}"`).replace(/class="[^"]*"/,'class="ic"');
const css=`
@import url('node_modules/pretendard/dist/web/variable/pretendardvariable.css');
@import url('node_modules/@fontsource/lxgw-wenkai-tc/400.css');
@import url('node_modules/@fontsource/lxgw-wenkai-tc/700.css');
@import url('node_modules/@fontsource-variable/literata/index.css');
*{box-sizing:border-box;margin:0;padding:0}button{font-family:inherit;color:inherit}
:root{--ink:#15211C;--ink2:#4B5A54;--ink3:#6C7A74;--page:#F4F6F5;--paper:#fff;--line:#15211C1A;--green:#0C5C45;--deep:#0A4A38;--pale:#DCEBE4;--red:#B92D22;--redpale:#FBE9E6}
body{font-family:'Pretendard Variable';color:var(--ink);word-break:keep-all;-webkit-font-smoothing:antialiased;font-variant-numeric:tabular-nums}
.s{width:393px;height:852px;position:relative;overflow:hidden;background:var(--page)}
.zh{font-family:'LXGW WenKai TC';word-break:normal;line-break:strict}
.en{font-family:'Literata Variable'}
.bar{position:absolute;top:18px;left:0;right:0;padding:0 28px;display:flex;justify-content:space-between;align-items:center;font-size:15px;font-weight:600;z-index:5}
.bat{width:24px;height:11px;border:1.4px solid currentColor;border-radius:3.5px;padding:1.4px;opacity:.9}.bat i{display:block;height:100%;width:78%;background:currentColor;border-radius:1px}
.top{position:absolute;top:56px;left:0;right:0;height:44px;padding:0 12px;display:flex;align-items:center;justify-content:space-between}
.tb{width:44px;height:44px;display:grid;place-items:center;color:var(--ink2)}
.top .mid{font-size:15px;color:var(--ink2);font-weight:500}
.btn{height:56px;border-radius:14px;background:var(--green);color:#fff;font-size:18px;font-weight:600;display:grid;place-items:center;width:100%;border:0}
.btn.q{background:transparent;color:var(--ink)}
.btn.o{background:#fff;color:var(--ink);box-shadow:inset 0 0 0 1px #15211C2b}
.foot{position:absolute;left:20px;right:20px;bottom:42px}
.home{position:absolute;bottom:8px;left:50%;width:136px;height:5px;margin-left:-68px;border-radius:3px;background:currentColor;opacity:.85}
.ic{display:block}
.pip{height:4px;border-radius:2px;background:#15211C1f;overflow:hidden;flex:1;margin:0 8px}.pip i{display:block;height:100%;background:var(--green);border-radius:2px}
/* 라벨 */
.tag{background:#fff;border-radius:6px;position:relative}
.date{font-weight:600;font-size:15px;white-space:nowrap}
.date s{color:var(--ink3);font-weight:400;text-decoration-thickness:1px;margin-right:6px}
`;
const bar=(c='')=>`<div class="bar" style="${c}"><span>9:41</span><span class="bat"><i></i></span></div>`;
const homeInd=(c='')=>`<div class="home" style="${c}"></div>`;

// 버블티 컵
const pearls=(()=>{let o='';const P=[[108,356],[126,362],[146,359],[165,363],[184,358],[203,362],[222,357],[116,340],[136,344],[156,341],[175,346],[195,341],[214,343],[126,325],[149,326],[186,327],[207,328],[168,329]];for(const [x,y] of P)o+=`<g><circle cx="${x}" cy="${y}" r="10.4" fill="url(#pearl)"/><ellipse cx="${x-3.4}" cy="${y-4}" rx="2.8" ry="1.9" fill="#fff" opacity=".42"/></g>`;return o})();
const cup=`<svg viewBox="0 0 330 400" width="330" height="400" style="overflow:visible" aria-hidden="true"><defs>
<linearGradient id="tea" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#E9CBA2"/><stop offset=".55" stop-color="#D9AF7E"/><stop offset="1" stop-color="#B98350"/></linearGradient>
<linearGradient id="side" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#3a1f0a" stop-opacity=".34"/><stop offset=".13" stop-color="#3a1f0a" stop-opacity=".04"/><stop offset=".22" stop-color="#fff" stop-opacity=".34"/><stop offset=".3" stop-color="#fff" stop-opacity=".02"/><stop offset=".8" stop-color="#3a1f0a" stop-opacity=".02"/><stop offset="1" stop-color="#3a1f0a" stop-opacity=".4"/></linearGradient>
<radialGradient id="pearl" cx=".38" cy=".32" r=".8"><stop offset="0" stop-color="#5d3a26"/><stop offset=".55" stop-color="#2b1710"/><stop offset="1" stop-color="#160a06"/></radialGradient>
<linearGradient id="film" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#D5E4DC"/><stop offset=".3" stop-color="#fff"/><stop offset=".7" stop-color="#EAF3EE"/><stop offset="1" stop-color="#BBD0C6"/></linearGradient>
<linearGradient id="straw" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#8E2017"/><stop offset=".35" stop-color="#DB4B3E"/><stop offset="1" stop-color="#8E2017"/></linearGradient>
<clipPath id="body"><path d="M72 92 L258 92 L236 366 Q235 378 223 378 L107 378 Q95 378 94 366 Z"/></clipPath></defs>
<ellipse cx="172" cy="384" rx="104" ry="11" fill="#00140d" opacity=".34"/>
<g transform="rotate(9 200 80)"><rect x="188" y="-30" width="23" height="120" fill="url(#straw)"/><ellipse cx="199.500" cy="-30" rx="11.500" ry="4" fill="#E9695C"/><ellipse cx="199.500" cy="-30" rx="8" ry="2.500" fill="#6E140D"/></g>
<g clip-path="url(#body)"><rect x="60" y="92" width="210" height="290" fill="url(#tea)"/>
<g fill="#fff" opacity=".22"><rect x="92" y="104" width="46" height="42" rx="9" transform="rotate(-9 115 125)"/><rect x="150" y="100" width="44" height="44" rx="9" transform="rotate(12 172 122)"/><rect x="205" y="110" width="42" height="40" rx="9" transform="rotate(-6 226 130)"/></g>
<path d="M60 92h210v9q-105 12-210 0z" fill="#F3DFC2" opacity=".85"/>${pearls}<rect x="60" y="92" width="210" height="290" fill="url(#side)"/></g>
<path d="M72 92 L258 92 L236 366 Q235 378 223 378 L107 378 Q95 378 94 366 Z" fill="none" stroke="#fff" stroke-opacity=".35" stroke-width="1.5"/>
<path d="M62 82q0-7 8-8 95-12 190 0 8 1 8 8v7q0 6-7 7-96 9-192 0-7-1-7-7z" fill="url(#film)"/><ellipse cx="165" cy="78" rx="97" ry="9.5" fill="#F7FBF9"/><ellipse cx="165" cy="78" rx="97" ry="9.5" fill="none" stroke="#A9C5B8" stroke-width="1"/>
<g transform="rotate(9 200 80)"><path d="M186 76q13.500 7 27 0v6q-13.500 5-27 0z" fill="#8E2017"/></g>
</svg>`;

const S={};
S.home=`<div class="s" style="background:var(--page)">
<div style="position:absolute;inset:0 0 auto 0;height:548px;background:var(--green);border-radius:0 0 28px 28px;overflow:hidden">
<div style="position:absolute;left:0;right:0;bottom:0;height:92px;background:var(--deep)"></div></div>
${bar('color:#fff')}
<div style="position:absolute;top:64px;left:24px;right:12px;display:flex;justify-content:space-between;align-items:flex-start;color:#fff"><div><div style="font-size:26px;font-weight:700;line-height:1.3">12월 24일</div><div style="font-size:15px;opacity:.82;margin-top:2px">중국어 대화 여섯째 날</div></div><div class="tb" style="color:#fff">${ic('sliders-horizontal',22)}</div></div>
<div style="position:absolute;top:122px;left:36px">${cup}</div>
<div class="tag" style="position:absolute;left:104px;top:262px;width:178px;padding:14px 16px 12px;transform:rotate(-2.5deg);box-shadow:0 1px 1px #00000022,0 10px 22px #2a120033">
<div class="zh" style="font-size:36px;font-weight:700;line-height:1.1">買飲料</div>
<div style="font-size:15px;color:var(--ink2);margin-top:4px">음료 사기</div>
<div style="border-top:1.5px dashed #15211c55;margin:10px 0 9px"></div>
<div style="display:flex;justify-content:space-between;font-size:14px"><span>2일째</span><span>따라 말하기</span></div></div>
<div style="position:absolute;left:24px;right:24px;top:574px">
<div style="display:flex;justify-content:space-between;align-items:baseline"><span style="font-size:20px;font-weight:700">오늘 20분</span><span style="font-size:15px;color:var(--ink2)">오늘이 기한인 표현 18개</span></div>
<div style="display:flex;gap:4px;margin-top:14px">${[['복습','8분',8,'var(--green)'],['대화','8분',8,'#5E9C86'],['써 보기','4분',4,'#A9CBBD']].map(([a,b,f,c])=>`<div style="flex:${f}"><div style="height:10px;border-radius:3px;background:${c}"></div><div style="font-size:15px;font-weight:600;margin-top:8px;white-space:nowrap">${a}</div><div style="font-size:14px;color:var(--ink2);margin-top:1px">${b}</div></div>`).join('')}</div></div>
<div class="foot"><button class="btn">오늘 시작</button></div>${homeInd()}</div>`;

const word=(z,p,st='')=>`<span style="display:inline-flex;flex-direction:column;align-items:center;border-bottom:3px solid transparent;${st}"><span style="font:500 14px/20px 'Pretendard Variable';color:var(--ink2);padding:0 2px;white-space:nowrap">${p}</span><span class="zh" style="font-size:40px;line-height:50px">${z}</span></span>`;
const row=(z,p,k,from,to,miss)=>`<div class="tag" style="display:grid;grid-template-columns:1fr auto;align-items:center;padding:12px 16px;min-height:68px;${miss?'background:var(--redpale)':''}"><div><div style="display:flex;align-items:baseline;gap:8px"><span class="zh" style="font-size:23px;font-weight:700;line-height:1.2">${z}</span><span style="font-size:14px;color:var(--ink2)">${p}</span></div><div style="font-size:15px;margin-top:2px">${k}</div></div><div style="text-align:right"><div style="font-size:13px;color:${miss?'var(--red)':'var(--ink2)'}">${miss?'내일 다시':'다음 기한'}</div><div style="font-size:21px;font-weight:700;color:${miss?'var(--red)':'var(--green)'};line-height:1.25">${to}</div></div></div>`;
const revTop=(n,w)=>`<div class="top"><span class="tb">${ic('x',22)}</span><span class="pip"><i style="width:${w}%"></i></span><span style="font-size:15px;color:var(--ink2);width:56px;text-align:center">${n}</span></div>`;
S.listen=`<div class="s">${bar()}${revTop('7 / 18',36)}
<div style="position:absolute;top:128px;left:24px;right:24px"><div style="font-size:24px;font-weight:700;line-height:1.4">소리만 듣고<br>뜻을 떠올립니다</div></div>
<div style="position:absolute;top:286px;left:0;right:0;display:flex;flex-direction:column;align-items:center">
<div style="display:flex;align-items:center;gap:5px;height:120px">${[18,34,62,88,54,30,72,104,80,46,26,58,92,66,38,22,48,70,40,20].map((h,i)=>`<i style="width:7px;height:${h}px;border-radius:4px;background:${i<9?'var(--green)':'#15211C24'}"></i>`).join('')}</div>
<div style="margin-top:36px;width:84px;height:84px;border-radius:50%;background:var(--paper);box-shadow:inset 0 0 0 1px #15211C1f;display:grid;place-items:center;color:var(--green)">${ic('rotate-ccw',30)}</div><div style="font-size:15px;color:var(--ink2);margin-top:12px">다시 듣기</div></div>
<div class="foot"><button class="btn">답 보기</button></div>${homeInd()}</div>`;
S.review=`<div class="s">${bar()}${revTop('7 / 18',38)}
<div style="position:absolute;top:116px;left:20px;right:20px">
<div style="display:flex;flex-wrap:wrap;gap:6px 6px;align-items:flex-end">${word('要','yào','color:var(--red);border-bottom:3px solid var(--red)')}${word('大','dà')}${word('杯','bēi','border-bottom:3px solid var(--green)')}${word('還是','háishì','border-bottom:3px solid var(--green)')}${word('小','xiǎo')}${word('杯','bēi')}${word('？','&nbsp;','margin-left:-8px')}</div>
<div style="font-size:18px;line-height:1.55;margin-top:18px">큰 컵으로 하시겠어요,<br>작은 컵으로 하시겠어요?</div>
<div style="display:flex;justify-content:space-between;align-items:center;margin-top:28px"><span style="font-size:16px;font-weight:600">몰랐던 표현을 누릅니다</span><span style="color:var(--green);width:44px;height:44px;display:grid;place-items:center">${ic('volume-2',22)}</span></div>
<div style="display:grid;gap:8px;margin-top:4px">${row('還是','háishì','아니면','','1.7.',0)}${row('杯','bēi','잔, 컵','','12.27.',0)}${row('要','yào','원하다','','12.25.',1)}</div></div>
<div class="foot"><button class="btn">다음</button></div>${homeInd()}</div>`;

const ln=(who,z,k,on)=>on?'':`<div style="display:grid;grid-template-columns:52px 1fr;opacity:.62"><span class="zh" style="font-size:16px;line-height:32px;color:var(--ink2)">${who}</span><span class="zh" style="font-size:22px;line-height:32px">${z}</span></div>`;
S.dialog=`<div class="s">${bar()}<div class="top"><span class="tb">${ic('x',22)}</span><span class="mid"><span class="zh" style="font-size:18px;color:var(--ink)">買飲料</span>&nbsp; 줄 보기</span><span style="font-size:15px;color:var(--ink2);width:44px;text-align:center">4/5</span></div>
<div style="position:absolute;top:120px;left:20px;right:20px;display:grid;gap:12px">${ln('店員','你好，請問要喝什麼？')}${ln('客人','我要一杯珍珠奶茶。')}${ln('店員','要大杯還是小杯？')}
<div style="background:#fff;border-radius:16px;margin:8px -8px 0;padding:16px 16px 20px"><div class="zh" style="font-size:16px;color:var(--green);font-weight:700">客人</div>
<div style="display:flex;flex-wrap:wrap;gap:4px 5px;margin-top:4px;align-items:flex-end">${word('大杯','dà bēi')}${word('，','&nbsp;','margin-left:-6px;width:26px')}${word('謝謝','xièxie')}${word('。','&nbsp;','margin-left:-6px;width:26px')}<span style="flex-basis:100%"></span>${word('多少錢','duōshǎo qián','background:var(--pale);border-radius:8px;padding:0 6px;margin-left:-6px;color:var(--deep)')}${word('？','&nbsp;')}</div>
<div class="tag" style="background:var(--green);color:#fff;margin-top:14px;padding:14px 16px;border-radius:10px"><i style="position:absolute;left:58px;top:-7px;width:14px;height:14px;background:var(--green);transform:rotate(45deg);border-radius:2px"></i><div style="display:flex;justify-content:space-between;align-items:baseline"><span style="font-size:19px;font-weight:700">얼마예요?</span><span style="font-size:14px;opacity:.86">내일부터 복습</span></div><div style="font-size:15px;opacity:.9;margin-top:4px"><span class="zh">多少</span> 얼마, 몇 &nbsp;&nbsp; <span class="zh">錢</span> 돈</div></div></div></div>
<div style="position:absolute;left:20px;right:20px;bottom:42px;display:grid;grid-template-columns:56px 1fr;gap:10px"><button class="btn o" style="color:var(--green)">${ic('volume-2',24)}</button><button class="btn">다음 줄</button></div>${homeInd()}</div>`;

const menu=(z,p,on)=>`<div style="display:flex;align-items:baseline;gap:8px;font-size:23px;${on?'color:#fff':'color:#ffffff8f'}"><span class="zh" style="font-weight:${on?700:400}">${z}</span><i style="flex:1;border-bottom:1.5px dotted currentColor;opacity:.5;transform:translateY(-5px)"></i><span style="font-size:20px;font-weight:600">${p}</span></div>`;
S.speak=`<div class="s">${bar()}<div class="top"><span class="tb">${ic('x',22)}</span><span class="mid">써 보기</span><span style="font-size:15px;color:var(--ink2);width:44px;text-align:center">1/3</span></div>
<div style="position:absolute;top:112px;left:20px;right:20px"><div style="background:var(--deep);border-radius:16px;padding:20px 22px 22px;box-shadow:inset 0 0 0 5px #0f3d30"><div class="zh" style="color:#fff;font-size:18px;opacity:.86;margin-bottom:12px">今日飲品</div><div style="display:grid;gap:8px">${menu('紅茶',30,1)}${menu('綠茶',30)}${menu('珍珠奶茶',60)}${menu('檸檬汁',55)}</div></div>
<div style="font-size:26px;font-weight:700;line-height:1.38;margin-top:26px">점원에게 홍차 한 잔을<br>주문하세요</div>
<div class="tag" style="padding:18px 18px 16px;margin-top:22px;border-radius:14px"><div style="display:flex;justify-content:space-between;align-items:flex-start"><div style="display:flex;gap:4px;align-items:flex-end">${[['我要','wǒ yào'],['一杯','yì bēi'],['紅茶','hóngchá']].map(([z,p],i)=>`<span style="display:inline-flex;flex-direction:column;align-items:center;${i==0?'border-bottom:3px solid var(--green)':'border-bottom:3px solid transparent'}"><span style="font-size:14px;color:var(--ink2)">${p}</span><span class="zh" style="font-size:33px;line-height:42px">${z}</span></span>`).join('')}</div><span style="color:var(--green);width:44px;height:44px;display:grid;place-items:center;margin:4px -8px 0 0">${ic('volume-2',22)}</span></div><div style="font-size:16px;color:var(--ink2);margin-top:10px">홍차 한 잔 주세요.</div></div></div>
<div class="foot"><div style="font-size:15px;color:var(--ink2);margin-bottom:10px">내가 한 말과 비교합니다</div><div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:8px">${[['막힘','내일'],['다른 말로 됨','내일'],['됐음','1.7.']].map(([a,b],i)=>`<button class="btn ${i<2?'o':''}" style="height:68px;font-size:16px;align-content:center;gap:2px"><span>${a}</span><span style="font-size:14px;font-weight:500;opacity:.8">${b}</span></button>`).join('')}</div></div>${homeInd()}</div>`;

const ch=(t,ind,core,x='')=>`<div style="padding-left:${ind}px;${core?'':'color:var(--ink2)'}"><span style="${core?'background:linear-gradient(transparent 62%,#C5E0D4 62%,#C5E0D4 92%,transparent 92%);-webkit-box-decoration-break:clone;box-decoration-break:clone':''}">${t}</span>${x}</div>`;
S.read=`<div class="s" style="background:#fff">${bar()}<div class="top"><span class="tb">${ic('x',22)}</span><span class="mid">끊어 읽기</span><span style="font-size:15px;color:var(--ink2);width:44px;text-align:center">1/2</span></div>
<div style="position:absolute;top:116px;left:24px;right:20px"><div class="en" style="font-size:25px;font-weight:600;line-height:1.25">The Bakery on Mill Street</div>
<div class="en" style="font-size:18.500px;line-height:1.55;margin-top:22px;display:grid;gap:8px">${ch('When the bakery on Mill Street <span style="color:var(--green);font-weight:600">changed hands</span> last spring,',0,0)}${ch('most of the neighbors',0,1)}${ch('took it for granted',0,1)}${ch('that the new owner,',20,1)}${ch('a quiet man who had spent twenty years fixing ship engines,',40,0)}${ch('would give up within a month.',20,1)}</div>
<div style="background:var(--green);color:#fff;border-radius:10px;padding:14px 16px;margin-top:26px"><div style="display:flex;justify-content:space-between;align-items:baseline"><span class="en" style="font-size:19px;font-weight:600">change hands</span><span style="font-size:14px;opacity:.86">내일부터 복습</span></div><div style="font-size:16px;margin-top:4px">주인이 바뀌다</div></div>
<div style="font-size:16px;color:var(--ink2);line-height:1.6;margin-top:20px">초록색 줄이 문장의 뼈대입니다.<br>1분에 142낱말, 지난번보다 11낱말 빠릅니다.</div></div>
<div class="foot"><button class="btn">다음 문장</button></div>${homeInd()}</div>`;


const C=JSON.parse(fs.readFileSync('curve.json'));const W=345,H=196,X=d=>8+d/C.end*(W-16),Y=r=>12+(1-r)/0.125*(H-24);
const path=q=>q.map(([d,r],i)=>(i?'L':'M')+X(d).toFixed(1)+' '+Y(r).toFixed(1)).join('');
const days=['12.21.','12.24.','1.7.','3.5.'];const xs=[...C.seg.map(q=>q.day),C.end];
S.memory=`<div class="s">${bar('color:var(--ink);opacity:.4')}<div style="position:absolute;inset:0;background:#0B1F18;opacity:.46"></div>
<div style="position:absolute;top:132px;left:0;right:0;bottom:0;background:#fff;border-radius:24px 24px 0 0;padding:28px 24px"><div style="display:flex;justify-content:space-between;align-items:flex-start"><div><div style="display:flex;align-items:baseline;gap:12px"><span class="zh" style="font-size:46px;font-weight:700;line-height:1.1">還是</span><span style="font-size:17px;color:var(--ink2)">háishì</span></div><div style="font-size:18px;margin-top:6px">아니면 (둘 가운데 하나를 물을 때)</div></div><span class="tb" style="margin:-8px -12px 0 0">${ic('x',22)}</span></div>
<div style="font-size:24px;font-weight:700;margin-top:30px;line-height:1.4">1월 7일에 다시 묻습니다</div><div style="font-size:16px;color:var(--ink2);margin-top:4px;line-height:1.5">그날쯤 떠올릴 가능성이 90%로 낮아집니다</div>
<svg width="${W}" height="${H+26}" viewBox="0 0 ${W} ${H+26}" style="margin-top:22px;display:block;font:500 14px 'Pretendard Variable'"><line x1="0" x2="${W}" y1="${Y(.9)}" y2="${Y(.9)}" stroke="#15211C40" stroke-dasharray="3 4"/><text x="${W}" y="${Y(.9)+19}" text-anchor="end" fill="#4B5A54">90%</text>
<path d="${path(C.pts[0])}" fill="none" stroke="#0C5C45" stroke-width="3"/><path d="${path(C.pts[1])}" fill="none" stroke="#0C5C45" stroke-width="3"/><path d="${path(C.pts[2])}" fill="none" stroke="#9CC3B3" stroke-width="3"/>
${xs.slice(0,3).map((d,i)=>`${i?`<line x1="${X(d)}" x2="${X(d)}" y1="${Y(1)}" y2="${Y(C.pts[i-1].at(-1)[1])}" stroke="${i<2?'#0C5C45':'#9CC3B3'}" stroke-width="1.500"/>`:''}<circle cx="${X(d)}" cy="${Y(1)}" r="5.500" fill="${i<2?'#0C5C45':'#fff'}" stroke="${i<2?'#0C5C45':'#9CC3B3'}" stroke-width="2.500"/>`).join('')}
<text x="${X(3)-2}" y="${H+20}" fill="#15211C" font-weight="700" text-anchor="middle">오늘</text><text x="${X(17)}" y="${H+20}" text-anchor="middle" fill="#4B5A54">1.7.</text><text x="${W}" y="${H+20}" text-anchor="end" fill="#4B5A54">3.5.</text></svg>
<div style="border-top:1.5px dashed #15211c45;margin:22px 0 18px"></div><div style="font-size:16px;font-weight:600">맞힐 때마다 간격이 길어집니다</div><div style="display:flex;align-items:center;gap:10px;margin-top:12px;font-size:20px;font-weight:700"><span style="color:var(--green)">3일</span><span style="flex:3;height:6px;border-radius:3px;background:var(--green)"></span><span style="color:var(--green)">14일</span><span style="flex:14;height:6px;border-radius:3px;background:#9CC3B3"></span><span style="color:var(--ink2)">57일</span></div></div>${homeInd()}</div>`;

const fc=[15,22,9,14,18,7,5,12,20,8,6,11,9,13];
S.done=`<div class="s" style="background:var(--green);color:var(--ink)">${bar('color:#fff')}
<div style="position:absolute;top:84px;left:32px;right:32px;filter:drop-shadow(0 14px 24px #00231955)"><div style="background:#fff;padding:26px 24px 34px;clip-path:polygon(0 0,100% 0,100% calc(100% - 9px),${Array.from({length:23},(_,i)=>`${100-(i+1)*100/24}% ${i%2?'calc(100% - 9px)':'100%'}`).join(',')},0 calc(100% - 9px))">
<div style="display:flex;justify-content:space-between;align-items:baseline"><span style="font-size:25px;font-weight:700">오늘 완료</span><span style="font-size:15px;color:var(--ink2)">12.24. 18분</span></div>
<div style="border-top:1.5px dashed #15211c55;margin:16px 0 14px"></div>
<div style="display:grid;gap:11px;font-size:17px">${[['기억한 표현','26'],['내일 다시 볼 표현','5'],['새로 넣은 표현','6'],['<span class="zh" style="font-size:18px">買飲料</span> 이어 말하기','완료']].map(([a,b])=>`<div style="display:flex;justify-content:space-between"><span>${a}</span><b style="font-weight:700">${b}</b></div>`).join('')}</div>
<div style="border-top:1.5px dashed #15211c55;margin:18px 0 16px"></div>
<div style="font-size:17px;font-weight:700">앞으로 2주 복습</div><div style="font-size:15px;color:var(--ink2);margin-top:3px;line-height:1.5">표현마다 잊을 때가 되는 날에 맞춰 놓았습니다</div>
<div style="display:flex;align-items:flex-end;gap:5px;height:124px;margin-top:16px">${fc.map((n,i)=>`<div style="flex:1;display:flex;flex-direction:column;align-items:center;gap:4px"><span style="font-size:13px;font-weight:${i?400:700};color:${i?'var(--ink2)':'var(--green)'}">${i===0||n>=20?n:''}</span><i style="width:100%;height:${n*4.200}px;border-radius:3px;background:${i?'#BCD6CB':'var(--green)'}"></i></div>`).join('')}</div>
<div style="display:flex;justify-content:space-between;font-size:14px;color:var(--ink2);margin-top:8px"><span>내일</span><span>12.31.</span><span>1.7.</span></div></div></div>
<div class="foot"><button class="btn" style="background:#fff;color:var(--deep)">닫기</button></div>${homeInd('color:#fff')}</div>`;

fs.writeFileSync('app.html',`<!doctype html><html lang="ko"><meta charset="utf-8"><style>${css}body{display:grid;grid-template-columns:repeat(4,393px);gap:36px;padding:36px;background:#C9D1CD;width:max-content}</style>${Object.entries(S).map(([k,v])=>v.replace('class="s"',`class="s" id="${k}"`)).join('\n')}</html>`);
