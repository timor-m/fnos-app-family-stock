import {afterEach,expect,it} from 'vitest';
import {flushPromises,mount} from '@vue/test-utils';
import LocationTree from '../../packages/ui/src/components/LocationTree.vue';
import LocationTreePicker from '../../packages/ui/src/components/form/LocationTreePicker.vue';
import ManagementModal from '../../packages/ui/src/components/ManagementModal.vue';
const wrappers:ReturnType<typeof mount>[]=[];
afterEach(()=>{wrappers.splice(0).forEach(wrapper=>wrapper.unmount());document.body.innerHTML='';});
const locations=[
 {id:'living',name:'客厅',nodeName:'客厅',parentId:null,kind:'home',isDefault:true,storagePlaces:[]},
 {id:'cabinet',name:'客厅 / 餐边柜',nodeName:'餐边柜',parentId:'living',kind:'home',isDefault:false,storagePlaces:[]},
 {id:'drawer',name:'客厅 / 餐边柜 / 第一层',nodeName:'第一层',parentId:'cabinet',kind:'home',isDefault:false,storagePlaces:[]},
 {id:'bedroom',name:'卧室',nodeName:'卧室',parentId:null,kind:'home',isDefault:false,storagePlaces:[]},
 {id:'wardrobe',name:'卧室 / 第一层',nodeName:'第一层',parentId:'bedroom',kind:'home',isDefault:false,storagePlaces:[]}
];
function tree(props={}){const wrapper=mount(LocationTree,{props:{locations,...props}});wrappers.push(wrapper);return wrapper;}
it('expands branches without selecting and selects a node at any level',async()=>{
 const wrapper=tree();expect(wrapper.find('[data-location-id=drawer]').exists()).toBe(false);
 await wrapper.get('[aria-label="展开 餐边柜"]').trigger('click');expect(wrapper.emitted('update:modelValue')).toBeUndefined();expect(wrapper.get('[data-location-id=drawer]').attributes('aria-level')).toBe('3');
 await wrapper.get('[data-location-id=drawer]').trigger('click');expect(wrapper.emitted('update:modelValue')).toEqual([['drawer']]);
 await wrapper.get('[data-location-id=cabinet]').trigger('click');expect(wrapper.emitted('update:modelValue')?.at(-1)).toEqual(['cabinet']);
 await wrapper.get('[aria-label="收起 客厅"]').trigger('click');expect(wrapper.find('[data-location-id=drawer]').exists()).toBe(false);
});
it('keeps matching nodes under their ancestors and reveals the selected branch',async()=>{
 const wrapper=tree({modelValue:'drawer'});expect(wrapper.get('[data-location-id=drawer]').attributes('aria-selected')).toBe('true');
 await wrapper.get('input[type=search]').setValue('第一层');expect(wrapper.findAll('[role=treeitem]')).toHaveLength(5);expect(wrapper.get('[data-location-id=drawer]').attributes('aria-level')).toBe('3');
 await wrapper.get('input[type=search]').setValue('餐边柜 / 第一层');expect(wrapper.findAll('[role=treeitem]').map(item=>item.attributes('data-location-id'))).toEqual(['living','cabinet','drawer']);
 await wrapper.get('input[type=search]').setValue('不存在');expect(wrapper.get('[role=status]').text()).toBe('没有匹配的位置');
});
it('supports arrow navigation and never selects disabled parents',async()=>{
 const wrapper=tree({modelValue:'cabinet',disabledIds:['cabinet','drawer']});await wrapper.get('[data-location-id=cabinet]').trigger('keydown',{key:'ArrowRight'});expect(wrapper.find('[data-location-id=drawer]').exists()).toBe(true);
 await wrapper.get('[data-location-id=drawer]').trigger('click');await wrapper.get('[data-location-id=cabinet]').trigger('keydown',{key:'Enter'});expect(wrapper.emitted('update:modelValue')).toBeUndefined();
 await wrapper.get('[data-location-id=bedroom]').trigger('keydown',{key:'Enter'});expect(wrapper.emitted('update:modelValue')).toEqual([['bedroom']]);
});
it('shows a tree in the picker, leaves the value intact on cancel and emits once on selection',async()=>{
 const wrapper=mount(LocationTreePicker,{props:{locations,modelValue:'drawer',ariaLabel:'筛选位置',emptyLabel:'全部位置'},global:{stubs:{Teleport:true}}});wrappers.push(wrapper);
 await wrapper.get('[aria-label="筛选位置"]').trigger('click');expect(wrapper.get('[role=tree]').attributes('aria-label')).toBe('筛选位置');expect(wrapper.get('[data-location-id=drawer]').attributes('aria-selected')).toBe('true');
 await wrapper.get('[aria-label="关闭"]').trigger('click');expect(wrapper.emitted('update:modelValue')).toBeUndefined();
 await wrapper.get('[aria-label="筛选位置"]').trigger('click');await wrapper.get('[data-location-id=living]').trigger('click');expect(wrapper.emitted('update:modelValue')).toEqual([['living']]);expect(wrapper.find('[role=dialog]').exists()).toBe(false);
 await wrapper.get('[aria-label="筛选位置"]').trigger('click');await wrapper.get('[data-location-id=""]').trigger('click');expect(wrapper.emitted('update:modelValue')?.at(-1)).toEqual(['']);
});
it('lets the editor move a node to another branch or the root while disabling itself and its descendants',async()=>{
 const wrapper=mount(ManagementModal,{props:{open:true,mode:'rename-location',name:'餐边柜',kind:'home',parentId:'living',parentLocations:locations,editingLocationId:'cabinet',submitting:false,error:''},global:{stubs:{Teleport:true}}});wrappers.push(wrapper);
 await wrapper.get('[aria-label="上级位置"]').trigger('click');expect(wrapper.get('[data-location-id=cabinet]').attributes('aria-disabled')).toBe('true');await wrapper.get('[aria-label="展开 餐边柜"]').trigger('click');expect(wrapper.get('[data-location-id=drawer]').attributes('aria-disabled')).toBe('true');
 await wrapper.get('[data-location-id=drawer]').trigger('click');expect(wrapper.emitted('update:parentId')).toBeUndefined();await wrapper.get('[data-location-id=bedroom]').trigger('click');expect(wrapper.emitted('update:parentId')).toEqual([['bedroom']]);
 await wrapper.get('[aria-label="上级位置"]').trigger('click');await wrapper.get('[data-location-id=""]').trigger('click');expect(wrapper.emitted('update:parentId')?.at(-1)).toEqual(['']);await flushPromises();
});
