import {afterEach,expect,it,vi} from 'vitest';
import {flushPromises,mount} from '@vue/test-utils';
import ListTools from '../../packages/ui/src/components/ListTools.vue';
import {request} from '../../packages/ui/src/utils/api';
import type {AssetEntry} from '../../packages/ui/src/types/api';
vi.mock('../../packages/ui/src/utils/api',()=>({request:vi.fn()}));
const {confirm}=vi.hoisted(()=>({confirm:vi.fn()}));
vi.mock('../../packages/ui/src/composables/useConfirm',()=>({useConfirm:()=>({askConfirm:confirm})}));
vi.mock('../../packages/ui/src/composables/useToast',()=>({useToast:()=>({showToast:vi.fn()})}));
const wrappers:ReturnType<typeof mount>[]=[];
const base={scope:'family',preferenceKey:'owner:family:inventory',mode:'summary' as const,filters:{locationId:'a',view:'summary',sort:'name-asc'}};
function setup(assets:AssetEntry[]=[]){
  const w=mount(ListTools,{props:{...base,assets},global:{stubs:{Teleport:true}}});
  wrappers.push(w);
  return w;
}
afterEach(()=>{wrappers.splice(0).forEach(w=>w.unmount());localStorage.clear();vi.resetAllMocks()});

it('stores the new density and named filters under the current preference key only',async()=>{
  const w=setup();
  await w.get('.list-tools button').trigger('click');
  expect(JSON.parse(localStorage.getItem(base.preferenceKey+':tools')!).dense).toBe(true);
  await w.get('.list-tools button:nth-child(2)').trigger('click');
  await w.get('.preset-add input').setValue('厨房物品');
  await w.get('form').trigger('submit');
  const another=setup();
  await another.get('.list-tools button:nth-child(2)').trigger('click');
  await another.get('.preset-row button').trigger('click');
  expect(another.emitted('apply')?.[0]).toEqual([base.filters]);
  await another.setProps({preferenceKey:'other:family:inventory',mode:'none'});
  expect(another.findAll('.list-tools button')).toHaveLength(2);
  await another.get('.list-tools button:nth-child(2)').trigger('click');
  expect(another.find('.preset-row').exists()).toBe(false);
});
it('excludes special and partial items, waits for confirmation, and keeps selections on a conflict',async()=>{
  const assets=[{}, {medicine:true}, {deviceCount:2}, {completeProduct:false}].map((fields,i)=>({
    kind:'physical',key:String(i),item:{productId:String(i),name:'纸巾',unit:'包',quantity:3,locations:['家中'],batchCount:1,completeProduct:true,...fields}
  })) as AssetEntry[];
  const w=setup(assets);
  await w.get('.list-tools button:last-child').trigger('click');
  expect(w.findAll('.bulk-row')).toHaveLength(1);
  await w.get('.bulk-row input').setValue(true);
  confirm.mockResolvedValueOnce(false).mockResolvedValue(true);
  await w.get('.modal-footer .primary-button').trigger('click');
  expect(request).not.toHaveBeenCalled();
  vi.mocked(request).mockRejectedValueOnce(new Error('库存已变化'));
  await w.get('.modal-footer .primary-button').trigger('click');
  await flushPromises();
  expect(w.get('.form-error').text()).toContain('库存已变化');
  expect((w.get('.bulk-row input').element as HTMLInputElement).checked).toBe(true);
  expect(w.emitted('changed')).toBeUndefined();
  vi.mocked(request).mockResolvedValueOnce({count:1});
  await w.get('.modal-footer .primary-button').trigger('click');
  await flushPromises();
  expect(w.emitted('changed')).toHaveLength(1);
});
