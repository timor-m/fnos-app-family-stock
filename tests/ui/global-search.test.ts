import {afterEach,expect,it,vi} from 'vitest';
import {flushPromises,mount} from '@vue/test-utils';
import GlobalSearch from '../../packages/ui/src/components/GlobalSearch.vue';
import ListPagination from '../../packages/ui/src/components/ListPagination.vue';
import {request} from '../../packages/ui/src/utils/api';
vi.mock('../../packages/ui/src/utils/api',()=>({request:vi.fn()}));
const wrappers:ReturnType<typeof mount>[]=[];
afterEach(()=>{wrappers.forEach(w=>w.unmount());wrappers.length=0;vi.useRealTimers();vi.mocked(request).mockReset();});
const page=(items:any[],total=items.length)=>({items,total,page:1,pageSize:10});
const result=()=>({physical:page([{kind:'physical',key:'p',item:{batchId:'batch',name:'牛奶',locationName:'厨房'}}]),subscriptions:page([{id:'sub',name:'视频会员',status:'active',nextPaymentDate:'2026-12-31'}]),wardrobe:page([{id:'shirt',profileId:'mine',name:'牛仔外套',profileName:'我的衣橱',size:'M'}],12)});
async function setup(){vi.useFakeTimers();const w=mount(GlobalSearch,{props:{familyId:'family-a',familyName:'演示家庭'},global:{stubs:{Teleport:true}}});wrappers.push(w);await flushPromises();await w.get('input').trigger('focusin');return w;}
async function search(w:ReturnType<typeof mount>,q:string){await w.get('input').setValue(q);await vi.advanceTimersByTimeAsync(260);await flushPromises();}
it('groups global matches and uses the current family without applying local inventory or season filters',async()=>{
 vi.mocked(request).mockResolvedValue(result());const w=await setup();await search(w,'牛');
 const url=new URL(String(vi.mocked(request).mock.calls[0][0]),'http://test');expect(url.searchParams.get('familyId')).toBe('family-a');expect(url.searchParams.get('q')).toBe('牛');expect(url.searchParams.has('season')).toBe(false);
 expect(w.get('[aria-label="实物搜索结果"]').text()).toContain('牛奶');expect(w.get('[aria-label="订阅搜索结果"]').text()).toContain('视频会员');expect(w.get('[aria-label="衣物搜索结果"]').text()).toContain('我的衣橱');
 await w.get('[aria-label="衣物搜索结果"] .global-search-result').trigger('click');expect(w.emitted('select')?.[0][0]).toMatchObject({kind:'wardrobe',item:{id:'shirt',profileId:'mine'}});
});
it('ignores stale results after query or family changes and clears private results on account change',async()=>{
 let resolve!:(value:any)=>void;vi.mocked(request).mockImplementationOnce(()=>new Promise(r=>resolve=r)).mockResolvedValue(result());const w=await setup();await search(w,'old');await search(w,'new');resolve({...result(),wardrobe:page([{id:'old',name:'旧账号衣物'}])});await flushPromises();expect(w.text()).not.toContain('旧账号衣物');
 await w.setProps({familyId:'family-b'});expect(w.findAll('.global-search-result')).toHaveLength(0);await vi.advanceTimersByTimeAsync(260);await flushPromises();expect(String(vi.mocked(request).mock.calls.at(-1)?.[0])).toContain('family-b');
 window.dispatchEvent(new Event('family-stock-session-changing'));await flushPromises();expect(w.findAll('.global-search-result')).toHaveLength(0);expect((w.get('input').element as HTMLInputElement).value).toBe('');expect(w.find('[role=region]').exists()).toBe(false);
});
it('appends a group independently and keeps other result groups',async()=>{
 vi.mocked(request).mockResolvedValueOnce(result()).mockResolvedValueOnce({...result(),wardrobe:{...page([{id:'shirt2',name:'第二页外套'}],12),page:2}});const w=await setup();await search(w,'衣');
 w.findAllComponents(ListPagination).find(c=>c.props('label')==='衣物搜索结果加载')!.vm.$emit('update:page',2);await flushPromises();expect(w.text()).toContain('牛仔外套');expect(w.text()).toContain('第二页外套');expect(w.text()).toContain('牛奶');expect(String(vi.mocked(request).mock.calls.at(-1)?.[0])).toContain('wardrobePage=2');
});
it('shows results below the input without a dialog and dismisses on Escape, outside clicks or clearing',async()=>{
 vi.mocked(request).mockResolvedValue(result());const w=await setup();expect(w.find('[role=region]').exists()).toBe(false);await search(w,'牛');
 expect(w.find('[role=dialog]').exists()).toBe(false);expect(w.get('input').attributes('aria-expanded')).toBe('true');expect(w.get('[role=region]').attributes('id')).toBe(w.get('input').attributes('aria-controls'));
 await w.get('input').trigger('keydown',{key:'Escape'});expect(w.find('[role=region]').exists()).toBe(false);expect((w.get('input').element as HTMLInputElement).value).toBe('牛');
 await w.get('input').trigger('focusin');await vi.advanceTimersByTimeAsync(260);await flushPromises();expect(w.find('[role=region]').exists()).toBe(true);
 document.body.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true}));await flushPromises();expect(w.find('[role=region]').exists()).toBe(false);
 await search(w,'外套');expect(w.find('[role=region]').exists()).toBe(true);await w.get('[aria-label="清除搜索全部内容"]').trigger('click');expect(w.find('[role=region]').exists()).toBe(false);
});

it('uses a short mobile hint and cancels a pending query without losing its accessible label',async()=>{
 const w=await setup();
 await w.setProps({compact:true});
 await w.get("input").trigger("focusout");
 const input=w.get('input');
 expect(input.attributes('placeholder')).toBe('搜索');
 expect(input.attributes('aria-label')).toBe('搜索全部内容');
 await input.setValue('牛奶');
 expect(input.attributes('placeholder')).toBe('搜索全部内容');
 await w.get('[aria-label="取消搜索"]').trigger('click');
 await vi.advanceTimersByTimeAsync(300);
 expect(request).not.toHaveBeenCalled();
 expect(input.element.value).toBe('');
 expect(w.find('[role=region]').exists()).toBe(false);
});

it('re-queries recent names and forgets them on family change or manual clear',async()=>{
 vi.mocked(request).mockResolvedValue(result());
 const w=await setup();
 await search(w,'牛');
 await w.get('[aria-label="实物搜索结果"] button').trigger('click');
 await w.get('input').trigger('focusin');
 expect(w.get('.recent-terms').text()).toBe('牛');
 await w.get('.recent-name').trigger('click');
 await vi.advanceTimersByTimeAsync(260);
 expect(new URL(String(vi.mocked(request).mock.calls.at(-1)![0]),'http://local').searchParams.get('q')).toBe('牛奶');
 await w.get('input').setValue('');
 await w.get('.recent-search header button').trigger('click');
 expect(w.find('.recent-search').exists()).toBe(false);
 await search(w,'外套');
 await w.get('input').trigger('keydown',{key:'Enter'});
 await w.get('input').setValue('');
 expect(w.get('.recent-terms').text()).toBe('外套');
 await w.setProps({familyId:'family-b'});
 expect(w.find('.recent-search').exists()).toBe(false);
});

it('offers a prefilled draft only for a valid unmatched name with a family',async()=>{
 vi.mocked(request).mockResolvedValue({physical:page([]),subscriptions:page([]),wardrobe:page([])});
 const w=await setup();
 await search(w,'  苏打饼干  ');
 await w.get('.search-create').trigger('click');
 expect(w.emitted('create')?.[0]).toEqual(['苏打饼干']);
 await search(w,'长'.repeat(81));
 expect(w.find('.search-create').exists()).toBe(false);
 await w.setProps({familyId:''});
 await search(w,'外套');
 expect(w.find('.search-create').exists()).toBe(false);
});

it('opens authorized certificate results as documents without loading their originals in search',async()=>{
 vi.mocked(request).mockResolvedValue({...result(),documents:page([{id:'identity',name:'孩子身份证',profileName:'孩子',canEdit:false}])});
 const w=await setup();await search(w,'孩子');
 const group=w.get('[aria-label="证照搜索结果"]');expect(group.text()).toContain('孩子身份证');expect(group.findAll('img')).toHaveLength(0);
 await group.get('.global-search-result').trigger('click');expect(w.emitted('select')?.[0][0]).toMatchObject({kind:'documents',item:{id:'identity'}});
});
