import {afterEach,expect,it,vi} from 'vitest';
import {flushPromises,mount} from '@vue/test-utils';
import InventoryPage from '../../packages/ui/src/components/InventoryPage.vue';
const wrappers:ReturnType<typeof mount>[]=[];
afterEach(()=>{wrappers.splice(0).forEach(w=>w.unmount());vi.restoreAllMocks();document.body.innerHTML='';});
const photo={id:'drawer',name:'厨房抽屉',hasPhoto:true,photoVersion:2};
function setup(){const w=mount(InventoryPage,{props:{pageData:{items:[],total:0,page:1,pageSize:20,physicalCount:0,subscriptionCount:0},filtered:false,storagePlaces:[photo,{id:'shelf',name:'储物柜'}],selectedLocationId:'home',selectedStoragePlaceId:'shelf',locations:[{id:'home',name:'家中',kind:'home',isDefault:true,storagePlaces:[]}]},global:{stubs:{Teleport:true}}});wrappers.push(w);return w;}
it('previews a filter photo without selecting it, and filters only when its label is clicked',async()=>{
 const w=setup();expect(w.get('.storage-place-chips [aria-pressed="true"]').text()).toContain('储物柜');
 await w.get('[aria-label="查看 厨房抽屉 的照片"]').trigger('click');expect(w.get('.storage-photo-viewer-body img').attributes('alt')).toBe('家中 · 厨房抽屉');expect(w.emitted('select-storage-place')).toBeUndefined();
 await w.get('.storage-photo-viewer [aria-label="关闭"]').trigger('click');expect(w.find('.storage-photo-viewer').exists()).toBe(false);
 await w.get('.storage-filter-label').trigger('click');expect(w.emitted('select-storage-place')).toEqual([['drawer']]);await w.setProps({selectedStoragePlaceId:'drawer'});expect(w.get('.storage-filter-photo').classes()).toContain('active');
});
it('retains overflow hints, reveals the whole photo chip, and resets the mobile strip on location changes',async()=>{
 vi.spyOn(window,'matchMedia').mockReturnValue({matches:true} as MediaQueryList);const w=setup();await flushPromises();const strip=w.get('.storage-place-chips').element as HTMLElement;
 Object.defineProperties(strip,{clientWidth:{value:100},scrollWidth:{value:500}});vi.spyOn(strip,'getBoundingClientRect').mockReturnValue({left:0,right:100} as DOMRect);
 vi.spyOn(w.get('.storage-filter-photo').element,'getBoundingClientRect').mockReturnValue({left:260,right:370} as DOMRect);
 strip.scrollLeft=80;await w.get('.storage-place-chips').trigger('scroll');expect(w.get('.storage-place-scroll').classes()).toContain('has-previous');expect(w.get('.storage-place-scroll').classes()).toContain('has-more');
 strip.scrollLeft=0;await w.setProps({selectedStoragePlaceId:'drawer'});expect(strip.scrollLeft).toBe(294);
 strip.scrollLeft=400;await w.get('.storage-place-chips').trigger('scroll');expect(w.get('.storage-place-scroll').classes()).not.toContain('has-more');
 await w.setProps({selectedLocationId:'other'});expect(strip.scrollLeft).toBe(0);expect(w.get('.storage-place-scroll').classes()).not.toContain('has-previous');expect(w.get('.storage-place-scroll').classes()).toContain('has-more');
});
