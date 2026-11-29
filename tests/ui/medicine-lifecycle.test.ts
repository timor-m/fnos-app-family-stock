import {afterEach,describe,expect,it,vi} from 'vitest';
import {mount,flushPromises} from '@vue/test-utils';
import {defineComponent} from 'vue';
import InventoryTable from '../../packages/ui/src/components/InventoryTable.vue';
import MedicineLifecycleModal from '../../packages/ui/src/components/MedicineLifecycleModal.vue';
import type {InventoryItem} from '../../packages/ui/src/types/api';
import {emptyMedicineProfile,type MedicineLifecycle} from '../../packages/shared/medicine';
import {request} from '../../packages/ui/src/utils/api';
vi.mock('../../packages/ui/src/utils/api',()=>({request:vi.fn(),apiUrl:(path:string)=>'/api/'+path}));
afterEach(()=>vi.clearAllMocks());
const baseItem={batchId:'batch',productId:'product',name:'样品',categoryName:'药品',quantity:2,unit:'瓶',daysRemaining:100,locationName:'家中',expirationDate:'2099-01-01'};
describe('inventory keeps common actions and routes only medicine to its lifecycle',()=>{
  it('medicine exposes detail rather than silently using a box or all remaining stock',async()=>{
    const item={...baseItem,categoryKey:'medicine'} as InventoryItem;
    const wrapper=mount(InventoryTable,{props:{items:[item],showActions:true}});
    expect(wrapper.findAll('.quick-action-btn')).toHaveLength(0);
    expect(wrapper.get('.row-action').text()).toContain('记录使用');
    await wrapper.get('.row-action').trigger('click');expect(wrapper.emitted('operate')?.[0]).toEqual([item]);
    expect(wrapper.emitted('quick-consume')).toBeUndefined();wrapper.unmount();
  });
  it('food retains its quick consume and use-all controls',()=>{
    const wrapper=mount(InventoryTable,{props:{items:[{...baseItem,categoryKey:'food'} as InventoryItem],showActions:true}});
    expect(wrapper.findAll('.quick-action-btn')).toHaveLength(2);wrapper.unmount();
  });
});
function snapshot(expired=false):MedicineLifecycle {
  return {batch:{id:'batch',productId:'product',quantity:2,unit:'瓶',expirationDate:expired?'2000-01-01':'2099-01-01',batchNumber:null,status:'active',locationId:'home',locationName:'家中',storagePlaceName:'药箱上层'},lot:{batchId:'batch',originBatchId:'batch',batchNumber:'LOT',unitsPerStock:100,baseUnit:'毫升'},profile:emptyMedicineProfile(),packages:[{id:'one',batchId:'batch',label:'瓶 1',quantity:100,unit:'毫升',sealState:'opened',openedAt:'2026-11-29',openedDays:30,status:'active',expiry:expired?'2000-01-01':'2099-01-01',expiryState:expired?'expired':'valid',parentId:null},{id:'two',batchId:'batch',label:'瓶 2',quantity:100,unit:'毫升',sealState:'unknown',openedAt:null,openedDays:null,status:'active',expiry:'2099-01-01',expiryState:'valid',parentId:null}],events:[],images:[]};
}
const frame=defineComponent({props:['open'],template:'<section v-if="open"><slot /></section>'});
it('records use against the selected actual package and preserves separate states',async()=>{
  const data=snapshot();vi.mocked(request).mockResolvedValue(data);
  const wrapper=mount(MedicineLifecycleModal,{props:{open:true,batchId:'batch',name:'药品',locations:[]},global:{stubs:{ModalFrame:frame}}});await flushPromises();
  expect(wrapper.text()).toContain('未记录开封');expect(wrapper.text()).toContain('已开封');
  await wrapper.get('.medicine-use input[type=number]').setValue(2);
  await wrapper.get('form.medicine-use').trigger('submit');await flushPromises();
  const options=vi.mocked(request).mock.calls.find(([,init])=>init?.method==='POST')?.[1];
  expect(JSON.parse(options?.body as string)).toMatchObject({action:'use',packageId:'one',quantity:2});
  wrapper.unmount();
});
it('expired packages lead to cleanup, with no active use submission',async()=>{
  vi.mocked(request).mockResolvedValue(snapshot(true));
  const wrapper=mount(MedicineLifecycleModal,{props:{open:true,batchId:'batch',name:'药品',locations:[]},global:{stubs:{ModalFrame:frame}}});await flushPromises();
  expect(wrapper.get('.medicine-use button[type=submit]').text()).toBe('确认丢弃');
  expect(wrapper.text()).toContain('此包装已过期');wrapper.unmount();
});

it('packaging uses explicit conversion with a live total and can be deferred',async()=>{
  const data=snapshot();data.lot=null;data.packages=[];data.batch.unit='盒';
  vi.mocked(request).mockResolvedValue(data);
  const wrapper=mount(MedicineLifecycleModal,{props:{open:true,batchId:'batch',name:'药品',locations:[]},global:{stubs:{ModalFrame:frame}}});await flushPromises();
  const form=wrapper.get('form.medicine-setup');
  expect(form.get('button[type=submit]').attributes('disabled')).toBeDefined();
  const fields=form.findAll('.form-grid input');
  await fields[1].setValue('板');await fields[3].setValue('片');await fields[2].setValue(24);await fields[0].setValue(4);
  expect(form.get('[role=status]').text()).toContain('共 48片');
  expect(form.get('[role=status]').text()).toContain('分为 4板');
  expect(form.findAll('details input')).toHaveLength(4);
  await form.findAll('details input')[0].setValue(10);
  expect(form.get('button[type=submit]').attributes('disabled')).toBeDefined();
  await form.findAll('details input')[1].setValue(14);
  expect(form.get('button[type=submit]').attributes('disabled')).toBeUndefined();
  await form.trigger('submit');await flushPromises();
  const posted=vi.mocked(request).mock.calls.find(([,options])=>options?.method==='POST');
  expect(JSON.parse(posted![1]!.body as string)).toMatchObject({action:'setup',unitsPerStock:24,baseUnit:'片',packageCount:4,packageQuantities:[10,14,12,12]});
  await form.findAll('button').find(button=>button.text().includes('稍后确认'))!.trigger('click');await flushPromises();
  expect(wrapper.emitted('close')).toBeTruthy();wrapper.unmount();
});
it('closing a saved medicine detail leaves no dirty profile guard behind',async()=>{
  vi.mocked(request).mockResolvedValue(snapshot());
  const wrapper=mount(MedicineLifecycleModal,{props:{open:true,batchId:'batch',name:'药品',locations:[]},global:{stubs:{ModalFrame:frame}}});await flushPromises();
  wrapper.getComponent(frame).vm.$emit('close');await flushPromises();
  expect(wrapper.emitted('close')).toHaveLength(1);
  await wrapper.setProps({open:false});
  const event=new Event('beforeunload',{cancelable:true});window.dispatchEvent(event);
  expect(event.defaultPrevented).toBe(false);wrapper.unmount();
});
