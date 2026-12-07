// 팝업 화면을 가짜 데이터로 띄워 스크린샷 (Electron 없이 확인용)
const { chromium } = require('playwright');
const path = require('path');
const stub = `
const now=Date.now();const iso=(d)=>new Date(now+d*86400000).toISOString();
const D={todos:[
 {id:'t1',url:'https://notion.so',title:'HUD 기준 UI 시안 2세트',members:['최재정'],done:false,due:'2026-11-21',meetings:['m3'],tracks:['k1'],edited:iso(-10)},
 {id:'t2',url:'https://notion.so',title:'민지 최종 스크립트 받아서 플레이어에 적용 · 수정',members:['최재정'],done:false,due:'2026-12-12',meetings:['m3'],tracks:[],edited:iso(-3)},
 {id:'t3',url:'https://notion.so',title:'맵 · 지역 정리 시트 만들어서 민지에게 전달',members:['최재정'],done:true,due:'2026-11-21',meetings:['m3'],tracks:[],edited:iso(-1)},
 {id:'t4',url:'https://notion.so',title:'챕터 1 스크립트 정리 · 수정',members:['남민지'],done:false,due:'2026-12-12',meetings:['m3'],tracks:[],edited:iso(-1)},
 {id:'t5',url:'https://notion.so',title:'상점가 더미 건물 카테고리 · 위치 구체화',members:['한승우'],done:true,due:'2026-12-12',meetings:['m3'],tracks:[],edited:iso(-1)}],
 meetings:[{id:'m3',url:'https://notion.so',title:'메인회의',date:'2026-12-05T10:30:00+09:00',kind:'메인회의',mode:'비대면',todos:[]},{id:'m4',url:'https://notion.so',title:'메인회의',date:'2026-12-12T10:30:00+09:00',kind:'메인회의',mode:'비대면',todos:[]},{id:'m2',url:'https://notion.so',title:'메인회의',date:'2026-11-21T10:30:00+09:00',kind:'메인회의',mode:'비대면',todos:[]}].sort((a,b)=>a.date.localeCompare(b.date)),
 posts:[{id:'p1',url:'https://notion.so',title:'[게시글 제목]',type:'논의사항',fields:['UI'],status:'진행 중',importance:'높음',author:'최재정',created:iso(-2)}],
 tracks:[{id:'k1',title:'HUD',status:'진행 중',part:'UI'}],loadedAt:new Date().toISOString()};
let work={status:'idle',elapsed:0,today:0};
const st=()=>({settings:{me:'최재정',hasToken:true,nudgeOn:true,nudgeMinutes:30},members:['최재정','한승우','남민지','장민준','정재윤','최우아'],data:D,team:[{name:'최재정',minutes:250,online:work.status!=='idle'},{name:'한승우',minutes:400,online:true},{name:'남민지',minutes:95,online:false},{name:'장민준',minutes:0,online:false},{name:'정재윤',minutes:0,online:false},{name:'최우아',minutes:0,online:false}],update:{version:'0.3.0',url:'https://github.com'},error:null,work,hasNews:false});
window.api={openUpdate(){},state:async()=>st(),refresh:async()=>st(),saveSettings:async()=>st(),setDone:async()=>true,createTodo:async()=>({}),decisions:async()=>['대화창: 말풍선 유지. 독백 · 상황 대사는 시스템 팝업','다음 회의: 11/21 (토) 10:30'],work:async(a)=>{work=a==='start'?{status:'running',elapsed:3723000,today:3723000}:work;return st();},open(){},togglePopup(){},hidePopup(){},iconHover(){},onState(){},onBubble(){}};`;
(async () => {
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 380, height: 680 } });
  await p.addInitScript(stub);
  await p.goto('file://' + path.resolve('src/renderer/popup.html'));
  await p.waitForTimeout(300);
  const shots = [];
  const shot = async (n) => { const f = `/home/claude/abismo-widget/test/shot-${n}.png`; await p.screenshot({ path: f }); shots.push(f); };
  await shot('todo');
  await p.click('[data-act=tab][data-v=meeting]'); await shot('meeting');
  await p.click('[data-act=past]'); await p.waitForTimeout(100); await shot('past');
  await p.click('[data-act=back]'); await p.click('[data-act=next]'); await shot('next');
  await p.click('[data-act=back]'); await p.click('[data-act=tab][data-v=board]'); await shot('board');
  await p.click('[data-act=tab][data-v=todo]'); await p.click('[data-act=add]'); await shot('add');
  await p.click('[data-act=back]'); await p.click('[data-act=work][data-v=start]'); await shot('work');
  await p.click('[data-act=tab][data-v=team]'); await shot('team');
  await p.click('[data-act=setup]'); await shot('setup');
  console.log(shots.join('\n'));
  const ic = await b.newPage({ viewport: { width: 240, height: 76 } });
  await ic.addInitScript(stub.replace("status:'idle',elapsed:0,today:0","status:'running',elapsed:3723000,today:5400000"));
  await ic.goto('file://' + path.resolve('src/renderer/icon.html'));
  await ic.waitForTimeout(300);
  await ic.screenshot({ path: '/home/claude/abismo-widget/test/shot-icon.png', omitBackground: true });
  await b.close();
})();
