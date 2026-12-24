import {afterEach,expect,it,vi} from 'vitest';
import {flushPromises,mount} from '@vue/test-utils';
import WardrobeOverviewCard from '../../packages/ui/src/components/WardrobeOverviewCard.vue';
import {request} from '../../packages/ui/src/utils/api';
vi.mock('../../packages/ui/src/utils/api',()=>({request:vi.fn()}));
const wrappers:ReturnType<typeof mount>[]=[];
function setup(){const w=mount(WardrobeOverviewCard,{props:{ownerId:'alice'}});wrappers.push(w);return w;}
afterEach(()=>{wrappers.splice(0).forEach(w=>w.unmount());vi.mocked(request).mockReset();});
it('summarizes all personal archives and opens the wardrobe',async()=>{
 vi.mocked(request).mockResolvedValue([{itemCount:9,outfitCount:2},{itemCount:3,outfitCount:1}]);
 const w=setup();await flushPromises();expect(w.text()).toContain('12 件衣物 · 3 套搭配 · 2 个档案');
 await w.get('.wardrobe-overview-link').trigger('click');expect(w.emitted('open')).toHaveLength(1);
 expect(request).toHaveBeenCalledWith('wardrobe/profiles');
});
it('offers a retry on failure and hides empty archives without flashing a loading card',async()=>{
 vi.mocked(request).mockRejectedValueOnce(Error('offline')).mockResolvedValueOnce([{itemCount:0,outfitCount:0}]);
 const w=setup();expect(w.find('section').exists()).toBe(false);
 await flushPromises();expect(w.text()).toContain('暂时无法加载');
 await w.get('.wardrobe-overview-retry').trigger('click');await flushPromises();expect(w.find('section').exists()).toBe(false);
});
it('discards previous account responses and clears private totals when the session changes',async()=>{
 let resolve!:(value:unknown)=>void;
 vi.mocked(request).mockImplementationOnce(()=>new Promise(r=>resolve=r)).mockResolvedValueOnce([{itemCount:2,outfitCount:0}]);
 const w=setup();await w.setProps({ownerId:'bob'});await flushPromises();
 resolve([{itemCount:99,outfitCount:99}]);await flushPromises();expect(w.text()).toContain('2 件衣物');expect(w.text()).not.toContain('99');
 window.dispatchEvent(new Event('family-stock-session-changing'));await flushPromises();expect(w.text()).not.toContain('2 件衣物');
});
