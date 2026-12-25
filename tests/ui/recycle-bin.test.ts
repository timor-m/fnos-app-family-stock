import {afterEach,expect,it,vi} from 'vitest';
import {flushPromises,mount} from '@vue/test-utils';
import RecycleBinPage from '../../packages/ui/src/components/RecycleBinPage.vue';
import {request} from '../../packages/ui/src/utils/api';
import {useRecycleBin} from '../../packages/ui/src/composables/useRecycleBin';
vi.mock('../../packages/ui/src/utils/api',()=>({request:vi.fn(),apiUrl:(p:string)=>'/api/'+p}));
const api=vi.mocked(request),wrappers:ReturnType<typeof mount>[]=[];
afterEach(()=>{wrappers.splice(0).forEach(w=>w.unmount());api.mockReset();document.body.innerHTML='';});
const entry={id:'product',kind:'inventory',name:'误删水泵',deletedAt:'2026-12-05 08:00:00',deletedByName:'家人',revision:3,sourceName:'我的家庭',categoryName:'设备',batchCount:2,barcodeConflict:false};
const page=(items:any[])=>({items,total:items.length,page:1,pageSize:20});
async function setup(){api.mockResolvedValueOnce(page([entry]));const wrapper=mount(RecycleBinPage,{props:{userId:'owner'},global:{stubs:{Teleport:true}}});wrappers.push(wrapper);await flushPromises();return wrapper;}

it('requires explicit confirmation and restores the selected deletion revision without merging',async()=>{
 const wrapper=await setup();expect(wrapper.text()).toContain('家人');expect(wrapper.text()).toContain('2 个批次');
 await wrapper.get('[aria-label="恢复 误删水泵"]').trigger('click');
 expect(api.mock.calls.filter(c=>c[1]?.method==='POST')).toHaveLength(0);
 expect(wrapper.get('[role=dialog]').text()).toContain('原数量、位置、药品包装或设备状态保持不变');
 await wrapper.get('input[maxlength="80"]').setValue('恢复水泵');
 const before=useRecycleBin().restoredRevision.value;
 api.mockResolvedValueOnce({restored:true}).mockResolvedValueOnce(page([]));
 await wrapper.get('form').trigger('submit');await flushPromises();
 const posted=api.mock.calls.find(c=>c[1]?.method==='POST')!;
 expect(JSON.parse(String(posted[1]?.body))).toEqual({kind:'inventory',id:'product',revision:3,name:'恢复水泵',clearBarcode:false});
 expect(useRecycleBin().restoredRevision.value).toBe(before+1);expect(wrapper.text()).toContain('回收站为空');
});

it('keeps the record after restore conflicts and asks separately before clearing a duplicate barcode',async()=>{
 const wrapper=await setup();await wrapper.get('[aria-label="恢复 误删水泵"]').trigger('click');
 api.mockRejectedValueOnce(new Error('已有物品使用相同条码，请确认以无条码恢复'));
 await wrapper.get('form').trigger('submit');await flushPromises();
 expect(wrapper.get('[role=alert]').text()).toContain('相同条码');expect(wrapper.get('input[type=checkbox]').element.checked).toBe(false);
 await wrapper.get('input[type=checkbox]').setValue(true);
 api.mockResolvedValueOnce({restored:true}).mockResolvedValueOnce(page([]));
 await wrapper.get('form').trigger('submit');await flushPromises();
 const posted=api.mock.calls.filter(c=>c[1]?.method==='POST').at(-1)!;
 expect(JSON.parse(String(posted[1]?.body))).toMatchObject({clearBarcode:true,revision:3});
});

it('does not show a previous account response after switching users',async()=>{
 let resolve!:(v:unknown)=>void;api.mockImplementationOnce(()=>new Promise(r=>resolve=r));
 const wrapper=mount(RecycleBinPage,{props:{userId:'alice'},global:{stubs:{Teleport:true}}});wrappers.push(wrapper);
 api.mockResolvedValueOnce(page([]));await wrapper.setProps({userId:'bob'});await flushPromises();
 resolve(page([entry]));await flushPromises();expect(wrapper.text()).not.toContain('误删水泵');expect(wrapper.text()).toContain('回收站为空');
});

it('filters recycle entries at the service and reports a stale restore instead of removing the card',async()=>{
 const wrapper=await setup();api.mockResolvedValueOnce(page([{...entry,kind:'items',batchCount:0}]));
 await wrapper.findAll('button').find(b=>b.text()==='衣橱')!.trigger('click');await flushPromises();
 expect(String(api.mock.lastCall?.[0])).toContain('scope=wardrobe');
 await wrapper.get('[aria-label="恢复 误删水泵"]').trigger('click');api.mockRejectedValueOnce(new Error('记录已恢复或再次变动，请刷新回收站'));
 await wrapper.get('form').trigger('submit');await flushPromises();
 expect(wrapper.get('[role=alert]').text()).toContain('刷新回收站');expect(wrapper.findAll('.recycle-row')).toHaveLength(1);
 expect(wrapper.findAll('button').some(b=>/永久删除|清空/.test(b.text()))).toBe(false);
});

it('confirms certificate purging separately and explains historical backup copies',async()=>{
 api.mockResolvedValueOnce(page([{...entry,id:'certificate',kind:'documents',name:'旧证照',batchCount:0}]));
 const wrapper=mount(RecycleBinPage,{props:{userId:'owner'},global:{stubs:{Teleport:true}}});wrappers.push(wrapper);await flushPromises();
 await wrapper.get('[aria-label="彻底删除 旧证照"]').trigger('click');expect(api.mock.calls.some(([,init])=>init?.method==='DELETE')).toBe(false);
 expect(wrapper.get('[role=dialog]').text()).toContain('已有备份仍可能包含该资料');
 api.mockResolvedValueOnce({deleted:true}).mockResolvedValueOnce(page([]));await wrapper.findAll('button').find(b=>b.text()==='确认彻底删除')!.trigger('click');await flushPromises();
 const call=api.mock.calls.find(([,init])=>init?.method==='DELETE')!;expect(call[0]).toBe('documents/certificate');expect(JSON.parse(String(call[1]?.body))).toEqual({permanent:true,revision:3});expect(wrapper.text()).toContain('回收站为空');
});
