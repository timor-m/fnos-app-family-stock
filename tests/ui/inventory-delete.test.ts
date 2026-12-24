import {expect,it} from 'vitest';
import {mount} from '@vue/test-utils';
import InventoryOperationModal from '../../packages/ui/src/components/InventoryOperationModal.vue';
import type {InventoryItem} from '../../packages/ui/src/types/api';

it('offers product deletion as its own action and blocks it while saving',async()=>{
 const wrapper=mount(InventoryOperationModal,{props:{
  open:true,item:{name:'误录物品',quantity:1,unit:'件',batchId:'batch',locationName:'家中'} as InventoryItem,
  operationType:'consume',form:{quantity:1,targetQuantity:1,toLocationId:'',toStoragePlaceId:'',reason:''},
  availableTransferLocations:[],submitting:false,error:''
 },global:{stubs:{Teleport:true}}});
 try {
  const button=wrapper.findAll('button').find(button=>button.text()==='删除物品')!;
  expect(button.attributes('type')).toBe('button');
  await button.trigger('click');
  expect(wrapper.emitted('delete')).toHaveLength(1);
  expect(wrapper.emitted('submit')).toBeUndefined();
  await wrapper.setProps({submitting:true});
  expect(wrapper.findAll('button').find(button=>button.text()==='删除物品')!.attributes('disabled')).toBeDefined();
 } finally {wrapper.unmount();}
});
