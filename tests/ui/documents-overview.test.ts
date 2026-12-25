import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {flushPromises,mount} from '@vue/test-utils';
import Card from '../../packages/ui/src/components/DocumentsOverviewCard.vue';
import OverviewPage from '../../packages/ui/src/components/OverviewPage.vue';
import {request} from '../../packages/ui/src/utils/api';
import {defaultHome,parseHome} from '../../packages/shared/home';
vi.mock('../../packages/ui/src/utils/api',()=>({request:vi.fn()}));
let wrappers:ReturnType<typeof mount>[]=[];
const summary={total:7,profileCount:3,expiringSoon:2,expired:1};
beforeEach(()=>{vi.mocked(request).mockReset().mockResolvedValue(summary);Object.defineProperty(document,'hidden',{configurable:true,value:false});});
afterEach(()=>{wrappers.forEach(w=>w.unmount());wrappers=[];vi.useRealTimers();});
async function setup(){const w=mount(Card,{props:{ownerId:'alice'}});wrappers.push(w);await flushPromises();return w;}
it('shows accessible totals and expiry attention without loading originals, and opens certificates',async()=>{
 const w=await setup();expect(request).toHaveBeenCalledWith('documents/summary',expect.objectContaining({signal:expect.any(AbortSignal)}));
 expect(w.text()).toContain('7 份证照 · 3 个人员档案');expect(w.text()).toContain('30 天内到期 2 份');expect(w.text()).toContain('已到期 1 份');expect(w.find('img').exists()).toBe(false);
 await w.get('[aria-label="打开家庭证照"]').trigger('click');expect(w.emitted('open')).toEqual([[]]);
});
it('keeps an empty entry visible and offers retry after a failed summary',async()=>{
 vi.mocked(request).mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce({total:0,profileCount:0,expiringSoon:0,expired:0});
 const w=await setup();expect(w.text()).toContain('暂时无法读取');await w.get('.documents-overview-retry').trigger('click');await flushPromises();
 expect(w.text()).toContain('添加第一份证照');expect(w.find('.documents-overview-attention').exists()).toBe(false);
});
it('clears old account totals, ignores late responses and releases pending requests',async()=>{
 let resolve!:(value:unknown)=>void;vi.mocked(request).mockImplementationOnce(()=>new Promise(r=>resolve=r));
 const w=await setup();await w.setProps({ownerId:'bob'});await flushPromises();resolve({total:99,profileCount:99,expiringSoon:99,expired:99});await flushPromises();
 expect(w.text()).toContain('7 份证照');expect(w.text()).not.toContain('99');window.dispatchEvent(new Event('family-stock-session-changing'));await flushPromises();expect(w.text()).not.toContain('7 份证照');
});
it('revalidates summaries and clears them while backgrounded',async()=>{
 vi.useFakeTimers();const w=await setup();vi.mocked(request).mockResolvedValueOnce({total:0,profileCount:0,expiringSoon:0,expired:0});await vi.advanceTimersByTimeAsync(15000);await flushPromises();expect(w.text()).toContain('添加第一份证照');
 Object.defineProperty(document,'hidden',{configurable:true,value:true});document.dispatchEvent(new Event('visibilitychange'));await flushPromises();expect(w.text()).not.toContain('添加第一份证照');const calls=vi.mocked(request).mock.calls.length;
 await vi.advanceTimersByTimeAsync(30000);expect(request).toHaveBeenCalledTimes(calls);
 Object.defineProperty(document,'hidden',{configurable:true,value:false});document.dispatchEvent(new Event('visibilitychange'));await flushPromises();expect(w.text()).toContain('7 份证照');
});
it('supports overview ordering and hiding while retaining existing saved layouts',async()=>{
 const old={...defaultHome,modules:defaultHome.modules.filter(key=>key!=='documents')};expect(parseHome(old)).toEqual(old);
 const home={...defaultHome,modules:['documents','metrics'] as const};
 const w=mount(OverviewPage,{props:{dashboard:{homePreferences:home,summary:{},lowStock:[],expiring:[],recent:[],subscriptions:[]} as any,recentItems:[],filtered:false},slots:{documents:'<div class="certificate-slot">家庭证照</div>'}});wrappers.push(w);
 expect(w.get('.overview-page').element.firstElementChild?.className).toBe('certificate-slot');
 await w.setProps({dashboard:{homePreferences:{...defaultHome,modules:['metrics']},summary:{},lowStock:[],expiring:[],recent:[],subscriptions:[]} as any});expect(w.find('.certificate-slot').exists()).toBe(false);
});
