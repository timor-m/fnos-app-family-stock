import {afterEach,expect,it,vi} from 'vitest';
import {flushPromises,mount} from '@vue/test-utils';
import {defineComponent,ref,shallowRef} from 'vue';
import ManagementModal from '../../packages/ui/src/components/ManagementModal.vue';
import ProfilePage from '../../packages/ui/src/components/ProfilePage.vue';
const wrappers:ReturnType<typeof mount>[]=[];
afterEach(()=>{wrappers.splice(0).forEach(w=>w.unmount());vi.restoreAllMocks();document.body.innerHTML='';});
function editor(existing=''){
 const Host=defineComponent({components:{ManagementModal},setup(){return {name:ref('厨房抽屉'),photo:shallowRef<File|null>(null),remove:ref(false),existing};},template:'<ManagementModal :open="true" mode="rename-storage-place" v-model:name="name" kind="home" :submitting="false" error="" :photo-url="existing" v-model:photo-file="photo" v-model:remove-photo="remove"/>'});
 const w=mount(Host,{global:{stubs:{Teleport:true}}});wrappers.push(w);return w;
}
async function choose(w:ReturnType<typeof mount>,file:File){const input=w.get('input[type=file]');Object.defineProperty(input.element,'files',{value:[file],configurable:true});await input.trigger('change');await flushPromises();}
it('allows an existing place to keep, replace or remove its optional photo',async()=>{
 vi.spyOn(URL,'createObjectURL').mockReturnValue('blob:new-photo');const revoke=vi.spyOn(URL,'revokeObjectURL').mockImplementation(()=>{});
 const w=editor('/photo/original');expect(w.get('.place-photo-preview img').attributes('src')).toBe('/photo/original');
 const file=new File(['photo'],'drawer.jpg',{type:'image/jpeg'});await choose(w,file);expect(w.get('.place-photo-preview img').attributes('src')).toBe('blob:new-photo');expect(w.findComponent(ManagementModal).props('photoFile')).toBe(file);
 await w.get('.place-photo-remove').trigger('click');expect(w.find('.place-photo-preview img').exists()).toBe(false);expect(w.findComponent(ManagementModal).props('removePhoto')).toBe(true);expect(revoke).toHaveBeenCalledWith('blob:new-photo');
 await choose(w,file);expect(w.findComponent(ManagementModal).props('removePhoto')).toBe(false);expect(w.text()).toContain('更换照片');
});
it('rejects unsupported or oversized photos without replacing the existing preview',async()=>{
 const w=editor('/photo/original');await choose(w,new File(['bad'],'x.svg',{type:'image/svg+xml'}));expect(w.get('[role=alert]').text()).toContain('JPG 或 PNG');expect(w.get('.place-photo-preview img').attributes('src')).toBe('/photo/original');
 const large=new File(['x'],'large.jpg',{type:'image/jpeg'});Object.defineProperty(large,'size',{value:8*1024**2+1});await choose(w,large);expect(w.get('[role=alert]').text()).toContain('8 MB');expect(w.findComponent(ManagementModal).props('photoFile')).toBeNull();
});
it('shows location photos to family members and opens an accessible full-size preview',async()=>{
 const place={id:'drawer',name:'厨房抽屉',hasPhoto:true,photoVersion:2},location={id:'home',name:'家中',kind:'home',isDefault:true,storagePlaces:[place,{id:'shelf',name:'无照片柜子'}]},family={id:'family',name:'家庭',role:'member',memberCount:2,locations:[{...location,storagePlaces:[]},{...place,nodeName:place.name,name:'家中 / '+place.name,parentId:'home',storagePlaces:[]},{id:'shelf',name:'家中 / 无照片柜子',nodeName:'无照片柜子',parentId:'home',storagePlaces:[]}]};
 const props={profileName:'成员',profileUid:'member',profileRoleLabel:'成员',session:null,currentFamily:family,families:[family],familyMembers:{},canManageFamily:false,expandedProfileSection:'locations',expandedFamilyTreeId:'family',selectedFamilyId:'family',dashboard:null,refreshing:false,ocrStatus:null,aiStatus:null,systemStatus:null};
 const w=mount(ProfilePage,{props:props as any,global:{stubs:{Teleport:true}}});wrappers.push(w);
 expect(w.get('.storage-place-photo img').attributes('src')).toContain('storage-places/drawer/photo?v=2');expect(w.text()).toContain('无照片柜子');
 await w.get('[aria-label="查看 厨房抽屉 的照片"]').trigger('click');expect(w.get('[role=dialog]').attributes('aria-labelledby')).toBeTruthy();expect(w.get('.storage-photo-viewer-body img').attributes('alt')).toBe('家中 · 厨房抽屉');
 await w.get('[role=dialog] [aria-label="关闭"]').trigger('click');expect(w.find('[role=dialog]').exists()).toBe(false);
});
