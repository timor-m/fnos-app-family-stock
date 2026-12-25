import {afterEach,expect,it,vi} from 'vitest';
import {flushPromises,mount} from '@vue/test-utils';
import {defineComponent,reactive} from 'vue';
import WhereField from '../../packages/ui/src/components/form/WhereField.vue';
import ModalFrame from '../../packages/ui/src/components/form/ModalFrame.vue';
import ManualIntakeModal from '../../packages/ui/src/components/ManualIntakeModal.vue';
import PhotoIntakeModal from '../../packages/ui/src/components/PhotoIntakeModal.vue';
import {emptyMedicineProfile} from '../../packages/shared/medicine';
const wrappers:ReturnType<typeof mount>[]=[];
afterEach(()=>{wrappers.splice(0).forEach(w=>w.unmount());document.body.innerHTML='';vi.restoreAllMocks();});
const place={id:'drawer',name:'厨房抽屉',hasPhoto:true,photoVersion:3};
const location={id:'home',name:'家中',kind:'home',isDefault:true,storagePlaces:[place,{id:'shelf',name:'柜子'}]};
const flat=(places=location.storagePlaces)=>[{...location,storagePlaces:[]},...places.map(p=>({...p,nodeName:p.name,name:'家中 / '+p.name,parentId:'home',storagePlaces:[]}))];
function setup(places=location.storagePlaces){const w=mount(WhereField,{props:{locations:flat(places),locationId:'shelf',placeId:''},global:{stubs:{Teleport:true}}});wrappers.push(w);return w;}
it('previews a tree node photo without changing the selected location, then selects the node',async()=>{
 const w=setup();await w.get('[aria-label="存放位置"]').trigger('click');await w.get('[aria-label="查看 厨房抽屉 的照片"]').trigger('click');
 expect(w.get('.storage-photo-viewer-body img').attributes('src')).toContain('drawer/photo?v=3');expect(w.emitted('update:placeId')).toBeUndefined();expect(w.emitted('update:locationId')).toBeUndefined();
 await w.get('.storage-photo-viewer [aria-label="关闭"]').trigger('click');await w.get('[data-location-id="drawer"]').trigger('click');expect(w.emitted('update:locationId')).toEqual([['drawer']]);
});
it('keeps the picker and entry form open when closing a nested photo, with correct Escape and focus restoration',async()=>{
 const locations=flat([...location.storagePlaces,...Array.from({length:12},(_,i)=>({id:'other-'+i,name:'其他位置 '+i}))]);
 const Host=defineComponent({components:{ModalFrame,WhereField},setup:()=>({locations}),template:'<ModalFrame :open="true" title="录入物品"><WhereField :locations="locations" location-id="shelf" place-id=""/></ModalFrame>'});
 const w=mount(Host,{attachTo:document.body});wrappers.push(w);
 document.querySelector<HTMLButtonElement>('[aria-label="存放位置"]')!.click();await flushPromises();
 const thumb=document.querySelector<HTMLButtonElement>('.location-tree-dialog [aria-label="查看 厨房抽屉 的照片"]')!;thumb.focus();thumb.click();await flushPromises();
 expect(document.querySelectorAll('[role=dialog]')).toHaveLength(3);
 const close=document.querySelector<HTMLButtonElement>('.storage-photo-viewer [aria-label="关闭"]')!;close.dispatchEvent(new MouseEvent('mousedown',{bubbles:true}));close.click();await flushPromises();
 expect(document.querySelector('.location-tree-dialog')).not.toBeNull();expect(document.activeElement).toBe(thumb);expect(w.findComponent(WhereField).emitted('update:placeId')).toBeUndefined();
 thumb.click();await flushPromises();window.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));await flushPromises();expect(document.querySelector('.storage-photo-viewer')).toBeNull();expect(document.querySelector('.location-tree-dialog')).not.toBeNull();
 const choice=document.querySelector<HTMLElement>('.location-tree-dialog [data-location-id="drawer"]')!;choice.click();await flushPromises();expect(w.findComponent(WhereField).emitted('update:locationId')).toEqual([['drawer']]);expect(document.querySelector('.location-tree-dialog')).toBeNull();expect(document.body.style.overflow).toBe('hidden');
});
it('retains a selected photo preview beside the dropdown and drops it when the location changes',async()=>{
 const w=setup([...location.storagePlaces,...Array.from({length:12},(_,i)=>({id:'extra-'+i,name:'其他 '+i}))]);await w.setProps({locationId:'drawer'});
 expect(w.get('.where-selected-place [aria-label="查看 厨房抽屉 的照片"]').exists()).toBe(true);
 await w.setProps({locations:[{...location,id:'other',storagePlaces:[]}],locationId:'other',placeId:''});expect(w.find('.storage-place-photo').exists()).toBe(false);
});
it('lets a non-consumable item use record-only tracking without showing a restock threshold',async()=>{
 const form=reactive({name:'备用钥匙',categoryId:'tool',locationId:'shelf',storagePlaceId:'',quantity:1,unit:'把',medicine:emptyMedicineProfile(),brand:'',specification:'',unitPrice:'',channel:'',lowStockThreshold:'',shelfLifeValue:'',shelfLifeUnit:'month',productionDate:'',expirationDate:'',purchasedAt:'',medicineBatchNumber:'',trackingMode:'stock'});
 const w=mount(ManualIntakeModal,{props:{open:true,form,categories:[{id:'tool',key:'tool',name:'工具',fields:{enabled:[],required:[],defaultUnit:'件',expirationEnabled:false}}],locations:flat(),submitting:false,error:''} as any,global:{stubs:{Teleport:true}}});wrappers.push(w);await flushPromises();
 await w.findAll('button').find(button=>button.text()==='仅记录')!.trigger('click');expect(form.trackingMode).toBe('record');expect(w.text()).not.toContain('低库存提醒');expect(w.text()).not.toContain('到期日期');
});

it.each(['manual','photo'])('shows photos in the actual %s intake form without submitting the form',async mode=>{
 const family={id:'family',name:'家庭',locations:flat()};
 const form={name:'测试物品',categoryId:'food',locationId:'shelf',storagePlaceId:'',quantity:1,unit:'件',medicine:emptyMedicineProfile(),brand:'',specification:'',unitPrice:'',channel:'',lowStockThreshold:'',shelfLifeValue:'',shelfLifeUnit:'month',productionDate:'',expirationDate:'',purchasedAt:'',medicineBatchNumber:''};
 const w=mode==='manual'?mount(ManualIntakeModal,{props:{open:false,form,categories:[],locations:flat(),submitting:false,error:''} as any,global:{stubs:{Teleport:true}}}):mount(PhotoIntakeModal,{props:{open:false,family,categories:[],selectedLocationId:'home'},global:{stubs:{Teleport:true}}});wrappers.push(w);await w.setProps({open:true});await flushPromises();
 const reminder=w.get('input[placeholder*="库存不高于"]');
 expect(reminder.element.closest('details')).toBeNull();
 await reminder.setValue('2');
 if(mode==='manual'){
   expect(Number(form.lowStockThreshold)).toBe(2);
   await w.setProps({form:{...form,productId:'milk',stockQuantity:3,stockUnit:'件',separateBatch:false}} as any);
   expect(w.text()).toContain('合计 4 件');
   expect(w.text()).toContain('相同批次默认累加');
   expect(w.get('input[placeholder*="库存不高于"]').element.closest('details')).toBeNull();
 }
 await w.get('[aria-label="存放位置"]').trigger('click');await w.get('[aria-label="查看 厨房抽屉 的照片"]').trigger('click');expect(w.get('.storage-photo-viewer-body img').attributes('alt')).toBe('家中 · 厨房抽屉');expect(w.emitted('submit')).toBeUndefined();expect(w.emitted('completed')).toBeUndefined();expect(w.emitted('close')).toBeUndefined();
});
