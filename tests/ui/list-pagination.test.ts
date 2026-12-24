import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {nextTick} from 'vue';
import {mount} from '@vue/test-utils';
import ListPagination from '../../packages/ui/src/components/ListPagination.vue';
const wrappers:ReturnType<typeof mount>[]=[];
let intersect:(entries:Array<{isIntersecting:boolean}>)=>void;
const disconnect=vi.fn();
beforeEach(()=>{vi.stubGlobal('IntersectionObserver',class{constructor(callback:typeof intersect){intersect=callback;}observe(){}disconnect=disconnect;});});
afterEach(()=>{wrappers.splice(0).forEach(w=>w.unmount());vi.unstubAllGlobals();vi.restoreAllMocks();});
async function setup(props:{page:number;total:number;pageSize?:number;pending?:boolean;hidePendingText?:boolean;label?:string;error?:string}){const w=mount(ListPagination,{props});wrappers.push(w);await nextTick();return w;}
it('keeps a stable placeholder for empty lists and displays completion without navigation controls',async()=>{
 const empty=await setup({page:1,total:0});expect(empty.find('nav').exists()).toBe(true);expect(empty.text()).not.toContain('已全部加载');expect(empty.findAll('button')).toHaveLength(0);
 const loading=await setup({page:1,total:0,pending:true});expect(loading.text()).toContain('正在加载');
 const overlayLoading=await setup({page:1,total:0,pending:true,hidePendingText:true});expect(overlayLoading.text()).not.toContain('正在加载');expect(overlayLoading.get('nav').attributes('aria-busy')).toBe('true');
 const single=await setup({page:1,total:20});expect(single.text()).toContain('已全部加载 · 共 20 条');expect(single.findAll('button')).toHaveLength(0);
 intersect([{isIntersecting:true}]);expect(single.emitted('update:page')).toBeUndefined();
});
it.each([375,1280])('loads once at the visible sentinel at viewport width %i',async width=>{
 vi.spyOn(window,'matchMedia').mockReturnValue({matches:width<=760} as MediaQueryList);
 const w=await setup({page:1,total:41});expect(w.text()).toContain('向下滚动加载更多');expect(w.findAll('button')).toHaveLength(0);
 intersect([{isIntersecting:false}]);expect(w.emitted('update:page')).toBeUndefined();
 intersect([{isIntersecting:true}]);intersect([{isIntersecting:true}]);expect(w.emitted('update:page')).toEqual([[2]]);
 await w.setProps({pending:true});intersect([{isIntersecting:true}]);expect(w.emitted('update:page')).toHaveLength(1);
 await w.setProps({page:2,pending:false});await nextTick();intersect([{isIntersecting:true}]);expect(w.emitted('update:page')).toEqual([[2],[3]]);
});
it('pauses on errors, retries the failed page, and stops at the last page',async()=>{
 const w=await setup({page:1,total:41});intersect([{isIntersecting:true}]);
 await w.setProps({pending:true});await w.setProps({pending:false,error:'offline'});intersect([{isIntersecting:true}]);expect(w.emitted('update:page')).toEqual([[2]]);
 await w.get('button').trigger('click');expect(w.emitted('update:page')).toEqual([[2],[2]]);
 await w.setProps({page:3,error:''});expect(w.text()).toContain('已全部加载');intersect([{isIntersecting:true}]);expect(w.emitted('update:page')).toHaveLength(2);
 w.unmount();expect(disconnect).toHaveBeenCalled();
});
it('retries the current range after a failed refresh and honours server-clamped totals',async()=>{
 const w=await setup({page:99,total:41,error:'offline'});await w.get('button').trigger('click');expect(w.emitted('update:page')).toEqual([[3]]);
 await w.setProps({total:20,error:''});expect(w.text()).toContain('已全部加载');expect(w.findAll('button')).toHaveLength(0);intersect([{isIntersecting:true}]);expect(w.emitted('update:page')).toHaveLength(1);
});
