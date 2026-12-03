import {afterEach,expect,it} from 'vitest';
import {mount} from '@vue/test-utils';
import SortControl from '../../packages/ui/src/components/SortControl.vue';
import FormSelect from '../../packages/ui/src/components/form/FormSelect.vue';
const wrappers:ReturnType<typeof mount>[]=[];
afterEach(()=>{wrappers.splice(0).forEach(w=>w.unmount());});
it('shows short sort fields and keeps direction when selecting another inventory field',async()=>{
 const w=mount(SortControl,{props:{modelValue:'name-asc',label:'库存排序',fields:['name','date','created']}});wrappers.push(w);
 expect(w.findComponent(FormSelect).props('options').map(option=>option.label)).toEqual(['名称','到期','入库']);
 await w.get('.sort-direction').trigger('click');expect(w.emitted('update:modelValue')?.[0]).toEqual(['name-desc']);
 await w.setProps({modelValue:'name-desc'});w.findComponent(FormSelect).vm.$emit('update:modelValue','created');expect(w.emitted('update:modelValue')?.at(-1)).toEqual(['created-desc']);
 await w.setProps({modelValue:'created-desc'});expect(w.get('.sort-direction').attributes('aria-label')).toContain('新到旧');await w.get('.sort-direction').trigger('click');expect(w.emitted('update:modelValue')?.at(-1)).toEqual(['created-asc']);
});
it('limits expiry fields to name and expiry and allows reversing name order',async()=>{
 const w=mount(SortControl,{props:{modelValue:'name-asc',label:'临期排序'}});wrappers.push(w);expect(w.findComponent(FormSelect).props('options').map(option=>option.value)).toEqual(['name','date']);await w.get('.sort-direction').trigger('click');expect(w.emitted('update:modelValue')?.[0]).toEqual(['name-desc']);
});

it('uses wardrobe price and entry labels while preserving arrow direction',async()=>{
 const w=mount(SortControl,{props:{modelValue:'created-desc',label:'衣橱排序',fields:['name','price','created'],createdLabel:'录入'}});wrappers.push(w);
 expect(w.findComponent(FormSelect).props('options').map(option=>option.label)).toEqual(['名称','价格','录入']);expect(w.get('.sort-direction').attributes('aria-label')).toContain('录入：新到旧');
 w.findComponent(FormSelect).vm.$emit('update:modelValue','price');expect(w.emitted('update:modelValue')?.at(-1)).toEqual(['price-desc']);await w.setProps({modelValue:'price-desc'});await w.get('.sort-direction').trigger('click');expect(w.emitted('update:modelValue')?.at(-1)).toEqual(['price-asc']);
});
