import {afterEach,expect,it,vi} from 'vitest';
vi.mock('../../packages/ui/src/utils/api',()=>({request:vi.fn()}));
import {request} from '../../packages/ui/src/utils/api';
import {useAppContext} from '../../packages/ui/src/composables/useAppContext';
afterEach(()=>{window.dispatchEvent(new Event('family-stock-session-changing'));vi.mocked(request).mockReset();});
it('clears inventory, membership and user state on account changes and ignores late loaders',async()=>{
 const app=useAppContext();app.families.value=[{id:'private-family',name:'旧账号家庭',role:'owner',memberCount:1,locations:[]}];
 app.session.value={authenticated:true,uid:'old-user',username:'旧账号',isAdmin:true};app.familyMembers.value={'private-family':[{userId:'old-user',displayName:'旧账号',role:'owner',joinedAt:''}]};
 let resolve!:(v:unknown)=>void;vi.mocked(request).mockImplementationOnce(()=>new Promise(r=>resolve=r));const pending=app.loadFamilies();
 window.dispatchEvent(new Event('family-stock-session-changing'));
 expect(app.families.value).toEqual([]);expect(app.session.value).toBeNull();expect(app.familyMembers.value).toEqual({});expect(app.dashboard.value).toBeNull();
 resolve([{id:'old-response',name:'旧请求中的家庭',locations:[]}]);await pending;expect(app.families.value).toEqual([]);
});
