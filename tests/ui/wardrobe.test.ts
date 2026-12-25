import {afterEach,expect,it,vi} from 'vitest';
import {flushPromises,mount} from '@vue/test-utils';
import WardrobePage from '../../packages/ui/src/components/WardrobePage.vue';
import WardrobePicker from '../../packages/ui/src/components/WardrobePicker.vue';
import ListPagination from '../../packages/ui/src/components/ListPagination.vue';
import {filterPreferenceKey} from '../../packages/ui/src/utils/filter-preferences';
import SortControl from '../../packages/ui/src/components/SortControl.vue';
import FormSelect from '../../packages/ui/src/components/form/FormSelect.vue';
import LocationTreePicker from '../../packages/ui/src/components/form/LocationTreePicker.vue';
vi.mock('../../packages/ui/src/utils/api',()=>({request:vi.fn(),apiUrl:(path:string)=>'/api/'+path}));
const {toastSpy}=vi.hoisted(()=>({toastSpy:vi.fn()}));
const {askConfirm}=vi.hoisted(()=>({askConfirm:vi.fn().mockResolvedValue(true)}));
vi.mock('../../packages/ui/src/composables/useConfirm',()=>({useConfirm:()=>({askConfirm})}));
vi.mock('../../packages/ui/src/composables/useToast',()=>({useToast:()=>({showToast:toastSpy})}));
import {request} from '../../packages/ui/src/utils/api';
const wrappers:ReturnType<typeof mount>[]=[];
afterEach(()=>{localStorage.clear();wrappers.splice(0).forEach(w=>w.unmount());vi.mocked(request).mockReset();vi.restoreAllMocks();document.body.innerHTML='';});
const profile=(id='mine')=>({id,name:id==='mine'?'我的衣橱':'第二个档案',gender:'unisex',version:1,itemCount:45,brandCount:1,outfitCount:1,totalPriceCents:12345});
const item=(id='coat')=>({kind:'item',id,profileId:'mine',name:'衣物 '+id,version:1,hasImage:false,brandId:'brand',brandName:'品牌',categoryKey:'coat',gender:'unisex',seasons:['spring','winter'],priceCents:19900,size:'M',storageNote:'衣柜二层',notes:'',tags:['通勤'],outfitCount:1});
const brand={kind:'brand',id:'brand',profileId:'mine',name:'品牌',version:1,hasImage:true,itemCount:1,totalPriceCents:19900};
const result=(items:any[],page=1,total=items.length)=>({items,page,pageSize:20,total});
function api(override?:(path:string,q:URLSearchParams,init?:RequestInit)=>unknown){vi.mocked(request).mockImplementation(async(path,init)=>{const url=new URL(String(path),'http://local/'),key=url.pathname.slice(1),custom=override?.(key,url.searchParams,init);if(custom!==undefined)return await custom;if(key==='wardrobe/profiles')return [profile(),profile('second')];if(key==='wardrobe/items')return result([item('page-'+(url.searchParams.get('page')||1))],Number(url.searchParams.get('page')||1),45);if(key==='wardrobe/brands')return result([brand]);if(key==='wardrobe/outfits')return result([{kind:'outfit',id:'outfit',profileId:'mine',name:'通勤搭配',version:1,seasons:['spring','winter'],notes:'上班穿',items:[item()],totalPriceCents:19900}]);throw Error('Unexpected '+path);});}
async function setup(props:Record<string,unknown>={}){const w=mount(WardrobePage,{props,global:{stubs:{Teleport:true}}});wrappers.push(w);await flushPromises();await flushPromises();return w;}
function button(w:ReturnType<typeof mount>,text:string){return w.findAll('button').find(b=>b.text()===text)!;}
function params(){const call=vi.mocked(request).mock.calls.filter(([path])=>String(path).startsWith('wardrobe/items?')).at(-1)!;return new URL(String(call[0]),'http://local').searchParams;}
it('reserves the profile summary and list tools before the first response',async()=>{
 let resolve!:(value:unknown)=>void;
 vi.mocked(request).mockImplementation(path=>path==='wardrobe/profiles'?new Promise(done=>{resolve=done;}):Promise.resolve(result([])));
 const w=mount(WardrobePage,{global:{stubs:{Teleport:true}}});wrappers.push(w);
 expect(w.get('.wardrobe-summary').classes()).toContain('is-placeholder');expect(w.get('.wardrobe-create').classes()).toContain('is-placeholder');expect(w.get('.wardrobe-tools-shell').classes()).toContain('is-placeholder');
 resolve([profile()]);await flushPromises();await flushPromises();
 expect(w.get('.wardrobe-summary').classes()).not.toContain('is-placeholder');expect(w.get('.wardrobe-create').classes()).not.toContain('is-placeholder');expect(w.get('.wardrobe-tools-shell').classes()).not.toContain('is-placeholder');
});

it('loads independent profiles, uses automatic seasons and appends garment batches',async()=>{
 api();const w=await setup();expect(w.find('input[type=search]').exists()).toBe(false);expect(params().get('profileId')).toBe('mine');expect(params().get('season')).toBe('auto');expect(params().has('familyId')).toBe(false);
 w.findComponent(ListPagination).vm.$emit('update:page',2);await flushPromises();expect(w.text()).toContain('衣物 page-1');expect(w.text()).toContain('衣物 page-2');
 await button(w,'外套').trigger('click');await flushPromises();expect(params().get('page')).toBe('1');expect(params().get('category')).toBe('outerwear');expect(w.text()).not.toContain('衣物 page-2');
});
it('reuses the family location tree for filtering and preserves location and note when editing',async()=>{
 let saved:any;
 api((path,_q,init)=>{
  if(path==='wardrobe/items')return result([{...item(),locationId:'drawer',locationName:'卧室 / 衣柜'}]);
  if(path==='wardrobe/items/coat'&&init?.method==='PUT'){saved=JSON.parse(String(init.body));return {...item(),locationId:saved.locationId,locationName:'卧室 / 衣柜',storageNote:saved.storageNote,version:2};}
 });
 const locations=[{id:'bedroom',name:'卧室',nodeName:'卧室',parentId:null,kind:'home',isDefault:true,storagePlaces:[]},{id:'drawer',name:'卧室 / 衣柜',nodeName:'衣柜',parentId:'bedroom',kind:'home',isDefault:false,storagePlaces:[]}];
 const w=await setup({selectedFamilyId:'family',families:[{id:'family',name:'我的家庭',locations}]});
 expect(w.text()).toContain('卧室 / 衣柜 · 衣柜二层');
 w.findAllComponents(LocationTreePicker).find(component=>component.props('ariaLabel')==='衣物位置筛选')!.vm.$emit('update:modelValue','drawer');await flushPromises();expect(params().get('locationId')).toBe('drawer');
 await w.get('.wardrobe-title').trigger('click');
 expect(w.findAllComponents(LocationTreePicker).find(component=>component.props('ariaLabel')==='衣物存放位置')!.props('modelValue')).toBe('drawer');
 await w.get('.wardrobe-editor-form').trigger('submit');await flushPromises();expect(saved.locationId).toBe('drawer');expect(saved.storageNote).toBe('衣柜二层');
});

it('keeps the current cards visible while a filtered request is pending',async()=>{
 let resolve!:(value:unknown)=>void;
 api((path,q)=>path==='wardrobe/items'&&q.get('category')==='outerwear'?new Promise(done=>{resolve=done;}):undefined);
 const w=await setup();expect(w.text()).toContain('衣物 page-1');
 await button(w,'外套').trigger('click');await flushPromises();
 expect(w.text()).toContain('衣物 page-1');expect(w.get('.wardrobe-grid').attributes('aria-busy')).toBe('true');expect(w.get('.list-loading-overlay').text()).toContain('正在整理衣橱');expect(w.get('.pagination-infinite').text()).not.toContain('正在加载');
 resolve(result([]));await flushPromises();expect(w.text()).not.toContain('衣物 page-1');expect(w.find('.wardrobe-grid').exists()).toBe(false);expect(w.find('.list-loading-overlay').exists()).toBe(false);
});

it('keeps new archives private and saves family sharing from archive management',async()=>{
 let saved:any;
 api((path,_q,init)=>{
  if(path==='wardrobe/profiles/mine'&&init?.method==='PUT'){saved=JSON.parse(String(init.body));return {...profile(),access:'owner',sharing:{...saved.sharing,familyName:'我的家庭'}};}
 });
 const w=await setup();await w.setProps({families:[{id:'family',name:'我的家庭'}]});
 await w.get('[aria-label="管理衣橱档案"]').trigger('click');await w.get('[aria-label="新增衣橱档案"]').trigger('click');
 expect((w.get('input[type=radio][value=private]').element as HTMLInputElement).checked).toBe(true);expect(w.find('[aria-label="共享家庭"]').exists()).toBe(false);
 await w.findAll('button').find(b=>b.text()==='取消')!.trigger('click');
 await w.get('[aria-label="管理衣橱档案"]').trigger('click');await w.get('[aria-label="编辑衣橱档案"]').trigger('click');
 await w.get('input[type=radio][value=view]').setValue();
 const familySelect=w.findAllComponents(FormSelect).find(c=>c.props('ariaLabel')==='共享家庭')!;
 familySelect.vm.$emit('update:modelValue','family');await flushPromises();
 await w.get('.wardrobe-editor-form').trigger('submit');await flushPromises();expect(saved.sharing).toEqual({mode:'view',familyId:'family'});
});
it('allows shared viewers to inspect details but hides record mutations and profile management',async()=>{
 api(path=>path==='wardrobe/profiles'?[{...profile(),access:'view',ownerName:'家人',sharing:{mode:'view',familyId:'family',familyName:'我的家庭'}}]:undefined);
 const w=await setup();expect(w.get('[aria-label="新增衣物"]').classes()).toContain('is-placeholder');expect(w.find('[aria-label^="编辑衣物"]').exists()).toBe(false);expect(w.find('[aria-label^="删除衣物"]').exists()).toBe(false);
 await w.get('[aria-label^="查看衣物"]').trigger('click');expect(w.get('[aria-label="衣物名称"]').attributes('disabled')).toBeDefined();expect(w.find('.wardrobe-editor-form button[type=submit]').exists()).toBe(false);
 await w.get('.wardrobe-editor-form .cancel-button').trigger('click');await w.get('[aria-label="管理衣橱档案"]').trigger('click');expect(w.text()).toContain('所有者：家人');expect(w.find('[aria-label="编辑衣橱档案"]').exists()).toBe(false);
});
it('lets collaborators maintain records while keeping profile controls owner-only',async()=>{
 api(path=>path==='wardrobe/profiles'?[{...profile(),access:'collaborate',sharing:{mode:'collaborate',familyId:'family',familyName:'我的家庭'}}]:undefined);
 const w=await setup();expect(w.find('[aria-label="新增衣物"]').exists()).toBe(true);expect(w.find('[aria-label^="编辑衣物"]').exists()).toBe(true);
 await w.get('[aria-label="管理衣橱档案"]').trigger('click');expect(w.find('[aria-label="编辑衣橱档案"]').exists()).toBe(false);
});
it('ignores a previous profile response after switching archives and clears private data on account change',async()=>{
 let resolve!:(value:unknown)=>void;api((path,q)=>path==='wardrobe/items'&&q.get('profileId')==='mine'&&q.get('page')==='2'?new Promise(r=>resolve=r):undefined);const w=await setup();w.findComponent(ListPagination).vm.$emit('update:page',2);await flushPromises();
 w.findAllComponents(FormSelect).find(c=>c.props('ariaLabel')==='衣橱档案')!.vm.$emit('update:modelValue','second');await flushPromises();expect(params().get('profileId')).toBe('second');
 resolve(result([item('old-private')],2,45));await flushPromises();expect(w.text()).not.toContain('old-private');
 window.dispatchEvent(new Event('family-stock-session-changing'));await flushPromises();expect(w.text()).not.toContain('衣物 page-1');expect(w.findAll('.wardrobe-card')).toHaveLength(0);
});
it('resets the category and mobile scroll on every profile switch, including when all categories are already selected',async()=>{
 vi.spyOn(window,'matchMedia').mockImplementation(query=>({matches:query.includes('max-width'),media:query,addEventListener:vi.fn(),removeEventListener:vi.fn()} as unknown as MediaQueryList));
 api();const w=await setup(),strip=w.get('.wardrobe-category-filter').element;
 // Match the browser's non-negative horizontal scroll range; happy-dom does not clamp it.
 let scrollLeft=0;Object.defineProperty(strip,'scrollLeft',{get:()=>scrollLeft,set:(value:number)=>{scrollLeft=Math.max(0,value);},configurable:true});
 const selector=w.findAllComponents(FormSelect).find(c=>c.props('ariaLabel')==='衣橱档案')!;
 await button(w,'外套').trigger('click');await flushPromises();strip.scrollLeft=200;
 selector.vm.$emit('update:modelValue','second');await flushPromises();
 expect(params().has('category')).toBe(false);expect(button(w,'全部分类').attributes('aria-pressed')).toBe('true');expect(strip.scrollLeft).toBe(0);
 strip.scrollLeft=200;
 selector.vm.$emit('update:modelValue','mine');await flushPromises();expect(strip.scrollLeft).toBe(0);
});
it('switches from a brand card to that brand’s garments without losing the selected filter',async()=>{
 api();const w=await setup();await w.get('[role=tab]').trigger('click');await w.findAll('[role=tab]').find(tab=>tab.text()==='品牌')!.trigger('click');await flushPromises();
 await button(w,'查看衣物').trigger('click');await flushPromises();expect(params().get('brandId')).toBe('brand');expect(w.get('.wardrobe-brand-filter').text()).toContain('品牌');
});
it('preserves a newly saved record when its photo fails, so retry does not create duplicates',async()=>{
 let failed=true,creates=0,updates=0;api((path,q,init)=>{
  if(path==='wardrobe/items'&&init?.method==='POST'){creates++;return item('saved');}
  if(path==='wardrobe/items/saved'&&init?.method==='PUT'){updates++;return {...item('saved'),version:2};}
  if(path==='wardrobe/items/saved/image')return failed?Promise.reject(Error('照片上传失败')):{...item('saved'),version:3,hasImage:true};
 });const w=await setup();await button(w,'新增衣物').trigger('click');await w.get('[aria-label="衣物名称"]').setValue('开衫');
 const input=w.get('[aria-label="选择衣物照片"]');Object.defineProperty(input.element,'files',{value:[new File(['photo'],'item.jpg',{type:'image/jpeg'})],configurable:true});await input.trigger('change');await flushPromises();
 await w.get('.wardrobe-editor-form').trigger('submit');await flushPromises();expect(w.text()).toContain('照片上传失败');expect(creates).toBe(1);
 failed=false;await w.get('.wardrobe-editor-form').trigger('submit');await flushPromises();expect(creates).toBe(1);expect(updates).toBe(1);expect(w.find('.wardrobe-editor-form').exists()).toBe(false);
});
it('edits a linked outfit through the separate paginated clothes picker and saves item IDs',async()=>{
 let saved:any;api((path,q,init)=>{if(path==='wardrobe/outfits/outfit'&&init?.method==='PUT'){saved=JSON.parse(String(init.body));return {kind:'outfit',id:'outfit',profileId:'mine',name:saved.name,version:2,seasons:saved.seasons,notes:saved.notes,items:[],totalPriceCents:0};}});
 const w=await setup();await w.findAll('[role=tab]').find(tab=>tab.text()==='搭配')!.trigger('click');await flushPromises();await w.get('[aria-label="编辑搭配 通勤搭配"]').trigger('click');
 await w.findAll('button').find(b=>b.text().startsWith('选择衣物（'))!.trigger('click');await flushPromises();const picker=w.findComponent(WardrobePicker);expect(picker.props('open')).toBe(true);picker.vm.$emit('pick',item('other'));picker.vm.$emit('close');await flushPromises();
 await w.get('.wardrobe-editor-form').trigger('submit');await flushPromises();expect(saved.itemIds).toEqual(['coat','other']);expect(saved.profileId).toBe('mine');
});
it('keeps the profile editor open when deleting the archive is cancelled',async()=>{
 api();const w=await setup();await w.get('[aria-label="管理衣橱档案"]').trigger('click');await w.get('[aria-label="编辑衣橱档案"]').trigger('click');askConfirm.mockResolvedValueOnce(false);await w.get('.wardrobe-delete-profile').trigger('click');await flushPromises();expect(w.find('.wardrobe-editor-form').exists()).toBe(true);expect(vi.mocked(request).mock.calls.some(([,init])=>init?.method==='DELETE')).toBe(false);
});
it('pages the clothes chooser independently and preserves the parent selection',async()=>{
 api();const w=mount(WardrobePicker,{props:{open:true,profileId:'mine',resource:'items',selectedIds:['page-1']},global:{stubs:{Teleport:true}}});wrappers.push(w);await flushPromises();w.findComponent(ListPagination).vm.$emit('update:page',2);await flushPromises();expect(w.text()).toContain('衣物 page-1');expect(w.text()).toContain('衣物 page-2');expect(w.props('selectedIds')).toEqual(['page-1']);expect(params().get('season')).toBeNull();
});
it('keeps mobile filters collapsed while preserving their selections and separates profile management',async()=>{
 vi.spyOn(window,'matchMedia').mockImplementation(query=>({matches:query.includes('max-width'),media:query,addEventListener:vi.fn(),removeEventListener:vi.fn()} as unknown as MediaQueryList));
 api();const w=await setup();expect(w.find('[aria-label="衣橱季节"]').exists()).toBe(false);
 await w.get('.wardrobe-filter-toggle').trigger('click');
 w.findAllComponents(FormSelect).find(c=>c.props('ariaLabel')==='衣橱季节')!.vm.$emit('update:modelValue','all');await flushPromises();
 expect(params().get('season')).toBe('all');await w.get('.wardrobe-filter-toggle').trigger('click');expect(w.find('[aria-label="衣橱季节"]').exists()).toBe(false);expect(w.get('.wardrobe-filter-toggle').text()).toContain('1');
 await w.get('.wardrobe-filter-toggle').trigger('click');expect(w.findAllComponents(FormSelect).find(c=>c.props('ariaLabel')==='衣橱季节')!.props('modelValue')).toBe('all');
 await w.get('[aria-label="管理衣橱档案"]').trigger('click');await w.get('[aria-label="新增衣橱档案"]').trigger('click');await flushPromises();expect(w.get('[aria-label="衣橱档案名称"]').element).toHaveProperty('value','');expect(w.findAll('[role="dialog"]')).toHaveLength(1);
});
it('resets sort paging, preserves filters, scrolls to the top and ignores an older order response',async()=>{
 let resolve!:(value:unknown)=>void;api((path,q)=>path==='wardrobe/items'&&q.get('sort')==='created-desc'&&q.get('page')==='2'?new Promise(r=>resolve=r):undefined);
 const scroll=vi.spyOn(window,'scrollTo').mockImplementation(()=>{}),w=await setup();expect(params().get('sort')).toBe('created-desc');await button(w,'外套').trigger('click');await flushPromises();
 w.findComponent(ListPagination).vm.$emit('update:page',2);await flushPromises();w.findComponent(SortControl).vm.$emit('update:modelValue','price-asc');await flushPromises();
 expect(params().get('sort')).toBe('price-asc');expect(params().get('page')).toBe('1');expect(params().get('category')).toBe('outerwear');expect(scroll).toHaveBeenCalledWith({top:0});
 resolve(result([item('old-order')],2,45));await flushPromises();expect(w.text()).not.toContain('old-order');
 await w.findAll('[role=tab]').find(tab=>tab.text()==='品牌')!.trigger('click');await flushPromises();expect(String(vi.mocked(request).mock.calls.at(-1)?.[0])).toContain('sort=price-asc');
});
it('restores the saved order after leaving the wardrobe and puts filter before sorting',async()=>{
 api();let w=await setup();w.findComponent(SortControl).vm.$emit('update:modelValue','price-desc');await flushPromises();w.unmount();wrappers.splice(wrappers.indexOf(w),1);
 w=await setup();expect(params().get('sort')).toBe('price-desc');expect(w.findComponent(SortControl).props('modelValue')).toBe('price-desc');expect(w.get('.wardrobe-list-actions').element.firstElementChild?.classList.contains('wardrobe-filter-toggle')).toBe(true);
});
it('restores the selected archive and filters before the first list request, while manual archive switches reset categories',async()=>{
 localStorage.setItem(filterPreferenceKey('local-owner','wardrobe'),JSON.stringify({profileId:'second',tab:'items',season:'all',category:'outerwear',gender:'female',brandId:'brand-two',filtersOpen:true}));
 api(path=>path==='wardrobe/brands/brand-two'?{...brand,id:'brand-two',profileId:'second',name:'第二档案品牌'}:undefined);const w=await setup();
 expect(params().get('profileId')).toBe('second');expect(params().get('season')).toBe('all');expect(params().get('category')).toBe('outerwear');expect(params().get('gender')).toBe('female');expect(params().get('brandId')).toBe('brand-two');expect(w.text()).toContain('第二档案品牌');
 w.findAllComponents(FormSelect).find(c=>c.props('ariaLabel')==='衣橱档案')!.vm.$emit('update:modelValue','mine');await flushPromises();expect(params().has('category')).toBe(false);expect(params().has('brandId')).toBe(false);
 const stored=JSON.parse(localStorage.getItem(filterPreferenceKey('local-owner','wardrobe'))!);expect(stored.profileId).toBe('mine');expect(stored.category).toBe('');
});
it('restores wardrobe filters on remount and isolates another login account',async()=>{
 api();let w=await setup();w.findAllComponents(FormSelect).find(c=>c.props('ariaLabel')==='衣橱档案')!.vm.$emit('update:modelValue','second');await flushPromises();await button(w,'外套').trigger('click');await flushPromises();w.unmount();wrappers.splice(wrappers.indexOf(w),1);
 w=await setup();expect(params().get('profileId')).toBe('second');expect(params().get('category')).toBe('outerwear');w.unmount();wrappers.splice(wrappers.indexOf(w),1);
 w=mount(WardrobePage,{props:{ownerId:'other-user'},global:{stubs:{Teleport:true}}});wrappers.push(w);await flushPromises();expect(params().get('profileId')).toBe('mine');expect(params().has('category')).toBe(false);
});
it('falls back from a removed archive and invalid filters, and drops a removed brand',async()=>{
 localStorage.setItem(filterPreferenceKey('local-owner','wardrobe'),JSON.stringify({profileId:'deleted',tab:'invalid',season:'invalid',category:'outerwear',gender:'female',brandId:'deleted'}));api();let w=await setup();expect(params().get('profileId')).toBe('mine');expect(params().get('season')).toBe('auto');expect(params().has('category')).toBe(false);expect(params().has('gender')).toBe(false);w.unmount();wrappers.splice(wrappers.indexOf(w),1);
 localStorage.setItem(filterPreferenceKey('local-owner','wardrobe'),JSON.stringify({profileId:'second',brandId:'deleted'}));api(path=>path==='wardrobe/brands/deleted'?Promise.reject(Error('衣橱记录不存在')):undefined);w=await setup();expect(params().get('profileId')).toBe('second');expect(params().has('brandId')).toBe(false);
});
it('resets wardrobe filters and saved defaults while retaining its selected archive and sort',async()=>{
 localStorage.setItem(filterPreferenceKey('local-owner','wardrobe'),JSON.stringify({profileId:'second',tab:'items',season:'all',category:'outerwear',gender:'female',filtersOpen:true}));localStorage.setItem('family-stock:sort:local-owner:wardrobe','price-desc');api();const w=await setup();
 const vm=w.vm as unknown as {canResetFilters:boolean;resetFilters:()=>Promise<void>};expect(vm.canResetFilters).toBe(true);await vm.resetFilters();await flushPromises();
 expect(params().get('profileId')).toBe('second');expect(params().get('sort')).toBe('price-desc');expect(params().get('season')).toBe('auto');expect(params().has('category')).toBe(false);expect(params().has('gender')).toBe(false);expect(params().has('brandId')).toBe(false);expect(vm.canResetFilters).toBe(false);
 const saved=JSON.parse(localStorage.getItem(filterPreferenceKey('local-owner','wardrobe'))!);expect(saved).toMatchObject({profileId:'second',tab:'items',season:'auto',category:'',gender:'all',brandId:'',filtersOpen:false});
});
it('uses the shared unsaved-changes guard before closing a modified garment',async()=>{
 api();const w=await setup();await button(w,'新增衣物').trigger('click');await w.get('[aria-label="衣物名称"]').setValue('未保存的衣物');
 askConfirm.mockResolvedValueOnce(false);await w.get('.wardrobe-editor .modal-header [aria-label="关闭"]').trigger('click');await flushPromises();expect(w.find('.wardrobe-editor-form').exists()).toBe(true);
 askConfirm.mockResolvedValueOnce(true);await w.get('.wardrobe-editor .modal-header [aria-label="关闭"]').trigger('click');await flushPromises();expect(w.find('.wardrobe-editor-form').exists()).toBe(false);
});

it('moves garments to the recycle bin and offers an undo bound to the deletion revision',async()=>{
 toastSpy.mockClear();
 api((path,_q,init)=>{
  if(path==='wardrobe/items/page-1'&&init?.method==='DELETE')return {deleted:true,trash:{kind:'items',id:'page-1',revision:7}};
  if(path==='trash/restore'&&init?.method==='POST')return {restored:true};
 });
 const w=await setup();await w.get('[aria-label="删除衣物 衣物 page-1"]').trigger('click');await flushPromises();
 expect(askConfirm).toHaveBeenLastCalledWith(expect.objectContaining({confirmText:'移入回收站'}));
 const toast=toastSpy.mock.calls.find(c=>c[0]==='已移入回收站')!;expect(toast[2].actionLabel).toBe('撤销');
 await toast[2].onAction();await flushPromises();
 const posted=vi.mocked(request).mock.calls.find(([path,init])=>path==='trash/restore'&&init?.method==='POST')!;
 expect(JSON.parse(String(posted[1]?.body))).toEqual({kind:'items',id:'page-1',revision:7});
});

it('shows a compact tag count and keeps edit and delete in a dismissible menu',async()=>{
 api(path=>path==='wardrobe/items'?result([{...item(),tags:['通勤','春秋','休闲','户外']}]):undefined);
 const w=await setup();
 expect(w.get('.wardrobe-tags').text()).toContain('+2');
 const panel=w.get('.card-popover');
 expect(panel.isVisible()).toBe(false);
 await w.get('.more-trigger').trigger('click');
 expect(panel.isVisible()).toBe(true);
 expect(panel.text()).toContain('删除衣物');
 await panel.get('[aria-label="编辑衣物 衣物 coat"]').trigger('click');
 expect(panel.isVisible()).toBe(false);
 expect(w.text()).toContain('编辑衣物');
});

it('uses the embedded camera for Android garment photos and preserves the preview when replacement is cancelled',async()=>{
 vi.spyOn(navigator,'userAgent','get').mockReturnValue('Android FNAppVer/1.38.5');
 api();
 const w=await setup();
 await button(w,'新增衣物').trigger('click');
 const input=w.get('[aria-label="选择衣物照片"]');
 const before=vi.mocked(request).mock.calls.length;
 expect(input.element.dispatchEvent(new MouseEvent('click',{cancelable:true}))).toBe(false);
 await flushPromises();
 await w.get('.image-sources button').trigger('click');
 const gallery=w.get('.quick-camera input');
 expect(gallery.attributes('accept')).toBe('image/jpeg,image/png');
 Object.defineProperty(gallery.element,'files',{value:[new File(['pixels'],'item.jpg',{type:'image/jpeg'})]});
 await gallery.trigger('change');
 await w.get('.quick-camera .confirm').trigger('click');
 await flushPromises();
 const src=w.get('.wardrobe-editor-thumb img').attributes('src');
 await w.get('[aria-label="选择衣物照片"]').trigger('click');
 await w.get('.image-sources button').trigger('click');
 await w.get('.quick-camera .close').trigger('click');
 expect(w.get('.wardrobe-editor-thumb img').attributes('src')).toBe(src);
 expect(vi.mocked(request).mock.calls.length).toBe(before);
});
