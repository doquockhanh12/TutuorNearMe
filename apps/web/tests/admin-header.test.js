import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { transformWithOxc } from 'vite';

// Execute the real header callback without a browser, server or external request.
const source=fs.readFileSync(new URL('../src/features/admin/AdminShell.jsx',import.meta.url),'utf8');
const header=source.slice(source.indexOf('export function AdminHeader'),source.indexOf('export function AdminSidebar')).replace('export function','function');
const compiled=await transformWithOxc(header,'AdminHeader.jsx',{jsx:{runtime:'classic'}});
function render(logout){
  const navigation=[],errors=[];
  const tree=vm.runInNewContext(`${compiled.code}; AdminHeader({})`,{
    React:{createElement:(type,props,...children)=>({type,props,children})},
    useDemoAuth:()=>({logout}),useNavigate:()=> (...args)=>navigation.push(args),
    useState:value=>[value,next=>{if(typeof next==='string')errors.push(next);}],
    Menu:'Menu',Brand:'Brand',ShieldCheck:'ShieldCheck',ChevronRight:'ChevronRight',
    ThemeHeaderToggle:'ThemeHeaderToggle',NotificationBell:'Notifications',UserAvatarMenu:'UserAvatarMenu',
    Avatar:'Avatar',LogOut:'LogOut',
  });
  const nodes=[];const visit=node=>{if(!node||typeof node!=='object')return;nodes.push(node);node.children?.flat().forEach(visit);};visit(tree);
  const trigger=nodes.find(node=>typeof node.props?.onLogout==='function')?.props.onLogout
    ?? nodes.find(node=>node.props?.['aria-label']==='Đăng xuất')?.props.onClick;
  return {navigation,errors,click:trigger};
}
test('Admin logout waits for backend confirmation before navigating',async()=>{
  let resolve;const pending=new Promise(done=>{resolve=done;});const view=render(()=>pending);
  const click=view.click();assert.equal(view.navigation.length,0);resolve({ok:true,status:204});await click;
  assert.equal(view.navigation[0][0],'/login');
});
test('Admin logout failure stays on the page and displays only safe text/request ID',async()=>{
  const view=render(async()=>({ok:false,status:503,error:'private upstream detail',requestId:'safe-request'}));await view.click();
  assert.equal(view.navigation.length,0);assert.match(view.errors.at(-1),/safe-request/);assert.doesNotMatch(view.errors.at(-1),/private upstream detail/);
});
test('an expired session can leave the protected Admin page',async()=>{
  const view=render(async()=>({ok:false,status:401}));await view.click();assert.equal(view.navigation[0][0],'/login');
});
test('a transport exception cannot produce successful Admin logout navigation',async()=>{
  const view=render(async()=>{throw Error('private infrastructure detail');});await view.click();
  assert.equal(view.navigation.length,0);assert.match(view.errors.at(-1),/Chưa thể/);assert.doesNotMatch(view.errors.at(-1),/infrastructure/);
});
