import {afterEach,expect,it,vi} from 'vitest';
import {flushPromises,mount} from '@vue/test-utils';
import {defineComponent} from 'vue';
import WhereField from '../../packages/ui/src/components/form/WhereField.vue';
import ModalFrame from '../../packages/ui/src/components/form/ModalFrame.vue';
import ManualIntakeModal from '../../packages/ui/src/components/ManualIntakeModal.vue';
import PhotoIntakeModal from '../../packages/ui/src/components/PhotoIntakeModal.vue';
import {emptyMedicineProfile} from '../../packages/shared/medicine';
const wrappers:ReturnType<typeof mount>[]=[];
afterEach(()=>{wrappers.splice(0).forEach(w=>w.unmount());document.body.innerHTML='';vi.restoreAllMocks();});
const place={id:'drawer',name:'厨房抽屉',hasPhoto:true,photoVersion:3};
const location={id:'home',name:'家中',kind:'home',isDefault:true,storagePlaces:[place,{id:'shelf',name:'柜子'}]};
function setup(places=location.storagePlaces){const w=mount(WhereField,{props:{locations:[{...location,storagePlaces:places}],locationId:'home',placeId:'shelf'},global:{stubs:{Teleport:true}}});wrappers.push(w);return w;}
it('previews a quick-choice photo without changing the selected location, then selects by name',async()=>{
 const w=setup();await w.get('[aria-label="查看 厨房抽屉 的照片"]').trigger('click');
 expect(w.get('.storage-photo-viewer-body img').attributes('src')).toContain('drawer/photo?v=3');expect(w.emitted('update:placeId')).toBeUndefined();expect(w.emitted('update:locationId')).toBeUndefined();
 await w.get('[aria-label="关闭"]').trigger('click');await w.findAll('.where-choice>button').find(button=>button.text()==='厨房抽屉')!.trigger('click');expect(w.emitted('update:placeId')).toEqual([['drawer']]);
});
it('keeps the picker and entry form open when closing a nested photo, with correct Escape and focus restoration',async()=>{
 const locations=[{...location,storagePlaces:[...location.storagePlaces,...Array.from({length:12},(_,i)=>({id:'other-'+i,name:'其他位置 '+i}))]}];
 const Host=defineComponent({components:{ModalFrame,WhereField},setup:()=>({locations}),template:'<ModalFrame :open="true" title="录入物品"><WhereField :locations="locations" location-id="home" place-id="shelf"/></ModalFrame>'});
 const w=mount(Host,{attachTo:document.body});wrappers.push(w);
 document.querySelector<HTMLButtonElement>('[aria-label="具体位置"]')!.click();await flushPromises();
 const thumb=document.querySelector<HTMLButtonElement>('.form-select-panel [aria-label="查看 厨房抽屉 的照片"]')!;thumb.focus();thumb.click();await flushPromises();
 expect(document.querySelectorAll('[role=dialog]')).toHaveLength(3);
 const close=document.querySelector<HTMLButtonElement>('.storage-photo-viewer [aria-label="关闭"]')!;close.dispatchEvent(new MouseEvent('mousedown',{bubbles:true}));close.click();await flushPromises();
 expect(document.querySelector('.form-select-panel')).not.toBeNull();expect(document.activeElement).toBe(thumb);expect(w.findComponent(WhereField).emitted('update:placeId')).toBeUndefined();
 thumb.click();await flushPromises();window.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));await flushPromises();expect(document.querySelector('.storage-photo-viewer')).toBeNull();expect(document.querySelector('.form-select-panel')).not.toBeNull();
 const choice=[...document.querySelectorAll<HTMLButtonElement>('.where-place-option>.form-select-option')].find(button=>button.textContent?.includes('厨房抽屉'))!;choice.click();await flushPromises();expect(w.findComponent(WhereField).emitted('update:placeId')).toEqual([['drawer']]);expect(document.querySelector('.form-select-panel')).toBeNull();expect(document.body.style.overflow).toBe('hidden');
});
it('retains a selected photo preview beside the dropdown and drops it when the location changes',async()=>{
 const w=setup([...location.storagePlaces,...Array.from({length:12},(_,i)=>({id:'extra-'+i,name:'其他 '+i}))]);await w.setProps({placeId:'drawer'});
 expect(w.get('.where-selected-place [aria-label="查看 厨房抽屉 的照片"]').exists()).toBe(true);
 await w.setProps({locations:[{...location,id:'other',storagePlaces:[]}],locationId:'other',placeId:''});expect(w.find('.storage-place-photo').exists()).toBe(false);
});
it.each(['manual','photo'])('shows photos in the actual %s intake form without submitting the form',async mode=>{
 const family={id:'family',name:'家庭',locations:[location]};
 const form={name:'测试物品',categoryId:'food',locationId:'home',storagePlaceId:'shelf',quantity:1,unit:'件',medicine:emptyMedicineProfile(),brand:'',specification:'',unitPrice:'',channel:'',lowStockThreshold:'',shelfLifeValue:'',shelfLifeUnit:'month',productionDate:'',expirationDate:'',purchasedAt:'',medicineBatchNumber:''};
 const w=mode==='manual'?mount(ManualIntakeModal,{props:{open:false,form,categories:[],locations:[location],submitting:false,error:''} as any,global:{stubs:{Teleport:true}}}):mount(PhotoIntakeModal,{props:{open:false,family,categories:[],selectedLocationId:'home'},global:{stubs:{Teleport:true}}});wrappers.push(w);await w.setProps({open:true});await flushPromises();
 await w.get('[aria-label="查看 厨房抽屉 的照片"]').trigger('click');expect(w.get('.storage-photo-viewer-body img').attributes('alt')).toBe('家中 · 厨房抽屉');expect(w.emitted('submit')).toBeUndefined();expect(w.emitted('completed')).toBeUndefined();expect(w.emitted('close')).toBeUndefined();
});
