// Render-only UI regression with synthetic context; no Auth, database or provider proof.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { createServer } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';

let server, LearnerWallet, TutorWallet;
before(async () => {
  server = await createServer({ root: fileURLToPath(new URL('..',import.meta.url)), configFile:false,
    logLevel:'silent',server:{middlewareMode:true},plugins:[{
      name:'payos-wallet-unit-context',enforce:'pre',
      resolveId(source) {
        if(source.endsWith('/DemoAuthContext.jsx'))return '\0payos-test-auth';
        if(source.endsWith('/DemoDomainContext.jsx'))return '\0payos-test-domain';
        if(source.endsWith('/api/mode.js'))return '\0payos-test-mode';
        if(source.endsWith('/LearnerHeader.jsx'))return '\0payos-test-header';
        if(source.endsWith('/TutorPages.jsx'))return '\0payos-test-shell';
      },
      load(id) {
        if(id==='\0payos-test-auth')return 'export default () => ({user:{id:"synthetic-user"}})';
        if(id==='\0payos-test-domain')return `export default () => globalThis.__payosWalletRenderFixture;
          export const useTutorIncome = () => ({currentMonth:{key:'2026-10',total:0,lessonCount:0,topSubject:{}},months:[]});`;
        if(id==='\0payos-test-mode')return 'export const isApiMode = () => true';
        if(id==='\0payos-test-header')return 'export default () => null';
        if(id==='\0payos-test-shell')return 'export const TutorShell = ({children}) => children';
      },
    },react()] });
  LearnerWallet=(await server.ssrLoadModule('/src/features/learner/LearnerWallet.jsx')).default;
  TutorWallet=(await server.ssrLoadModule('/src/features/tutor/TutorWallet.jsx')).default;
});
after(async () => { delete globalThis.__payosWalletRenderFixture;await server?.close(); });

function render(Component,enabled) {
  globalThis.__payosWalletRenderFixture={wallets:{'synthetic-user':{
    availableBalance:'0',escrowBalance:'0',pendingBalance:'0',ledger:[],sandbox:null,topup:{enabled},
  }},setListQuery:()=>{},refresh:async()=>{}};
  return renderToStaticMarkup(createElement(MemoryRouter,null,createElement(Component)));
}
function depositButton(html) {
  const button=[...html.matchAll(/<button\b([^>]*)>([\s\S]*?)<\/button>/g)]
    .find(match=>match[2].includes('Nạp tiền payOS')||match[2].includes('Nạp tiền sandbox'));
  assert.ok(button,'Deposit action must be rendered');return button;
}
for(const role of ['Learner','Tutor']) {
  test(`${role} enables payOS deposits when sandbox is disabled`,()=>{
    const html=render(role==='Learner'?LearnerWallet:TutorWallet,true),button=depositButton(html);
    assert.doesNotMatch(button[1],/\bdisabled(?:=|\s|$)/);
    assert.match(button[2],/Nạp tiền payOS/);
    assert.match(html,/Nạp tiền qua payOS/);
  });
  test(`${role} keeps deposits disabled when neither provider is available`,()=>{
    const button=depositButton(render(role==='Learner'?LearnerWallet:TutorWallet,false));
    assert.match(button[1],/\bdisabled(?:=|\s|$)/);
  });
}
