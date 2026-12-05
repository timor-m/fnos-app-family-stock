import {expect,it,vi} from 'vitest';
import {defineComponent,ref} from 'vue';
import {flushPromises,mount} from '@vue/test-utils';
import AssetFields from '../../packages/ui/src/components/AssetFields.vue';
import DeviceDetailModal from '../../packages/ui/src/components/DeviceDetailModal.vue';
import ConfirmDialog from '../../packages/ui/src/components/ConfirmDialog.vue';
import StockCard from '../../packages/ui/src/components/StockCard.vue';
import {emptyAssetInput} from '../../packages/shared/assets';
import {useConfirm} from '../../packages/ui/src/composables/useConfirm';
import {request} from '../../packages/ui/src/utils/api';
import {useMessagePreferences} from '../../packages/ui/src/composables/useMessagePreferences';
vi.mock('../../packages/ui/src/utils/api',async original=>({...await original<typeof import('../../packages/ui/src/utils/api')>(),request:vi.fn()}));

it('keeps warranty independent of classification and requires adopting a calculated date',async()=>{
 const wrapper=mount(AssetFields,{props:{modelValue:{...emptyAssetInput(),warrantyStart:'2024-01-31'},categoryKey:'other',quantity:1}});
 try{
  expect(wrapper.get('input[type=checkbox]').element.checked).toBe(false);
  await wrapper.get('input[aria-label="保修月数"]').setValue('1');
  expect(wrapper.emitted('update:modelValue')).toBeUndefined();
  await wrapper.findAll('button').find(b=>b.text()==='采用 2024-02-29')!.trigger('click');
  expect(wrapper.emitted('update:modelValue')![0][0]).toMatchObject({managed:false,warrantyUntil:'2024-02-29'});
  await wrapper.setProps({categoryKey:'tool'});
  expect(wrapper.text()).toContain('此品类适合按单件管理');
 }finally{wrapper.unmount();}
});

it('requires conversion confirmation and reports stale saves without pretending success',async()=>{
 const api=vi.mocked(request);api.mockReset();
 const detail={batch:{id:'batch',name:'水泵',quantity:2,unit:'台',categoryKey:'tool',purchasedAt:'2026-01-01',unitPrice:100,channel:'',version:8},model:'WP-100',asset:null,items:[],events:[]};
 api.mockResolvedValueOnce(detail);
 const Host=defineComponent({components:{DeviceDetailModal,ConfirmDialog},props:{open:Boolean},setup(){return useConfirm();},template:`<DeviceDetailModal :open="open" batch-id="batch" :locations="[]"/><ConfirmDialog :open="!!confirmState" :title="confirmState?.title||''" :message="confirmState?.message||''" @confirm="resolveConfirm(true)" @cancel="resolveConfirm(false)"/>`});
 const wrapper=mount(Host,{props:{open:false},global:{stubs:{Teleport:true}}});
 try{
  await wrapper.setProps({open:true});await flushPromises();
  await wrapper.get('input[type=checkbox]').setValue(true);
  await wrapper.get('form').trigger('submit');await flushPromises();
  expect(wrapper.findAll('[role=alertdialog]')).toHaveLength(1);
  expect(wrapper.get('[role=alertdialog]').text()).toContain('2 件独立设备');
  await wrapper.get('.confirm-dialog button.cancel').trigger('click');await flushPromises();
  expect(api.mock.calls.filter(call=>call[1]?.method==='POST')).toHaveLength(0);
  api.mockRejectedValueOnce(new Error('物品已变更，请刷新后重试'));
  await wrapper.get('form').trigger('submit');await flushPromises();
  await wrapper.get('.confirm-dialog button.confirm').trigger('click');await flushPromises();
  expect(JSON.parse(String(api.mock.lastCall?.[1]?.body))).toMatchObject({action:'configure',version:8,confirmed:true,asset:{managed:true}});
  expect(wrapper.get('[role=alert]').text()).toContain('刷新后重试');
  expect(wrapper.getComponent(DeviceDetailModal).emitted('changed')).toBeUndefined();
 }finally{wrapper.unmount();}
});

it('uses device detail instead of consume shortcuts and preserves other stock actions',()=>{
 const wrapper=mount(StockCard,{props:{item:{batchId:'device',productId:'p',name:'电钻',quantity:1,unit:'台',categoryKey:'tool',locationName:'车间',asset:{managed:true,deviceNumber:'DEV-A',deviceStatus:'idle',warranty:{label:'保修中'}}} as any}});
 try{expect(wrapper.text()).toContain('DEV-A · 闲置 · 保修中');expect(wrapper.findAll('button').some(b=>b.text()==='用完')).toBe(false);expect(wrapper.get('button[aria-label="设备详情 电钻"]').exists()).toBe(true);}finally{wrapper.unmount();}
});

it('ignores a warranty once per date while keeping countdown changes quiet and account scope separate',async()=>{
 localStorage.clear();const scope=ref('alice/home');const data=ref<any>({summary:{expiredCount:0,expiringCount:0,lowStockCount:0},expiring:[],lowStock:[],warrantyReminders:[{batchId:'device',warrantyStart:'2026-01-01',warrantyUntil:'2026-12-31',daysRemaining:10}]});
 let prefs!:ReturnType<typeof useMessagePreferences>;
 const wrapper=mount(defineComponent({setup(){prefs=useMessagePreferences(()=>scope.value,data);return()=>null;}}));
 try{
  prefs.ignore('warranty','device');expect(prefs.filteredDashboard.value!.warrantyReminders).toHaveLength(0);
  data.value.warrantyReminders[0].daysRemaining=9;await flushPromises();expect(prefs.filteredDashboard.value!.warrantyReminders).toHaveLength(0);
  data.value.warrantyReminders[0].warrantyUntil='2027-01-01';await flushPromises();expect(prefs.filteredDashboard.value!.warrantyReminders).toHaveLength(1);
  prefs.toggle('warranty');expect(prefs.filteredDashboard.value!.warrantyReminders).toHaveLength(0);
  scope.value='bob/home';await flushPromises();expect(prefs.filteredDashboard.value!.warrantyReminders).toHaveLength(1);
 }finally{wrapper.unmount();}
});

it('allows clearing a device choice if photo recognition later changes its category to medicine',async()=>{
 const wrapper=mount(AssetFields,{props:{modelValue:{...emptyAssetInput(),managed:true},categoryKey:'medicine',quantity:1}});
 try{
  expect(wrapper.get('input[type=checkbox]').element.disabled).toBe(false);
  await wrapper.get('input[type=checkbox]').setValue(false);
  expect(wrapper.emitted('update:modelValue')![0][0]).toMatchObject({managed:false});
 }finally{wrapper.unmount();}
});

it('opens a stock card by keyboard while keeping quick consumption separate',async()=>{
 const item={batchId:'ordinary',productId:'p',name:'滤芯',quantity:3,unit:'个',categoryKey:'consumable',locationName:'家中'} as any;
 const wrapper=mount(StockCard,{props:{item}});
 try{
  await wrapper.get('article').trigger('keydown',{key:'Enter'});
  expect(wrapper.emitted('operate')).toEqual([[item]]);
  await wrapper.get('button[aria-label="快捷消耗 1 个 滤芯"]').trigger('click');
  expect(wrapper.emitted('operate')).toHaveLength(1);
  expect(wrapper.emitted('quick-consume')).toEqual([[item,'one']]);
  await wrapper.get('.stock-name').trigger('click');expect(wrapper.emitted('operate')).toHaveLength(2);
 }finally{wrapper.unmount();}
});

it('saves per-device maintenance and requires confirming completion before rescheduling',async()=>{
 const api=vi.mocked(request);api.mockReset();
 const asset={...emptyAssetInput(),managed:1,batchId:'pump',deviceNumber:'DEV-PUMP',deviceStatus:'idle',startedAt:'2026-01-01',installationPosition:'厨房水槽下方'};
 const detail={batch:{id:'pump',name:'净水器',quantity:1,unit:'台',categoryKey:'digital',purchasedAt:'2026-01-01',unitPrice:100,channel:'',version:3},model:'WP-100',asset,items:[{...asset,warranty:{label:'未填写保修'},ownership:{days:1,dailyCost:100},elapsedUseDays:30}],maintenance:[],events:[]};
 api.mockResolvedValueOnce(detail);
 const Host=defineComponent({components:{DeviceDetailModal,ConfirmDialog},props:{open:Boolean},setup(){return useConfirm();},template:`<DeviceDetailModal :open="open" batch-id="pump" :locations="[]"/><ConfirmDialog :open="!!confirmState" :title="confirmState?.title||''" :message="confirmState?.message||''" @confirm="resolveConfirm(true)" @cancel="resolveConfirm(false)"/>`});
 const wrapper=mount(Host,{props:{open:false},global:{stubs:{Teleport:true}}});
 try{
  await wrapper.setProps({open:true});await flushPromises();
  expect(wrapper.text()).toContain('启用时长');expect(wrapper.text()).toContain('包含闲置');expect(wrapper.text()).toContain('厨房水槽下方');
  await wrapper.findAll('button').find(b=>b.text()==='新增维护项目')!.trigger('click');
  await wrapper.get('input[placeholder="例如更换滤芯"]').setValue('更换滤芯');
  const dates=wrapper.findAllComponents({name:'DateField'});dates.find(c=>c.props('ariaLabel')==='下次维护日期')!.vm.$emit('update:modelValue','2026-12-05');
  await flushPromises();
  await wrapper.findAll('form')[0].trigger('submit');await flushPromises();
  expect(wrapper.get('[role=alertdialog]').text()).toContain('放弃未保存的维护资料');
  await wrapper.get('.confirm-dialog button.cancel').trigger('click');await flushPromises();
  expect(api.mock.calls.filter(c=>c[1]?.method==='POST')).toHaveLength(0);
  const plan={id:'plan',batchId:'pump',name:'更换滤芯',intervalValue:12,intervalUnit:'months',nextDue:'2026-12-05',enabled:true,lastCompletedAt:null,daysRemaining:0};
  api.mockResolvedValueOnce({batchId:'pump'}).mockResolvedValueOnce({...detail,batch:{...detail.batch,version:4},maintenance:[plan]});
  await wrapper.get('form[aria-label="维护项目资料"]').trigger('submit');await flushPromises();
  const posted=api.mock.calls.filter(c=>c[1]?.method==='POST');expect(JSON.parse(String(posted[0][1]?.body))).toMatchObject({action:'maintenance_save',version:3,name:'更换滤芯',nextDue:'2026-12-05'});
  await wrapper.findAll('button').find(b=>b.text()==='记录完成')!.trigger('click');
  await wrapper.get('textarea[placeholder="本次处理内容（选填）"]').setValue('已换芯');
  await wrapper.get('form[aria-label="维护完成记录"]').trigger('submit');await flushPromises();
  expect(wrapper.get('[role=alertdialog]').text()).toContain('按完成日期');
  expect(api.mock.calls.filter(c=>c[1]?.method==='POST')).toHaveLength(1);
  api.mockResolvedValueOnce({batchId:'pump'}).mockResolvedValueOnce({...detail,batch:{...detail.batch,version:5},maintenance:[{...plan,nextDue:'2027-12-05'}]});
  await wrapper.get('.confirm-dialog button.confirm').trigger('click');await flushPromises();
  const completed=api.mock.calls.filter(c=>c[1]?.method==='POST').at(-1)!;
  expect(JSON.parse(String(completed[1]?.body))).toMatchObject({action:'maintenance_complete',version:4,planId:'plan',notes:'已换芯',confirmed:true});
  expect(wrapper.text()).toContain('2027-12-05');
 }finally{wrapper.unmount();}
});

it('reactivates maintenance reminders when a new cycle is due',async()=>{
 localStorage.clear();const data=ref<any>({summary:{},maintenanceReminders:[{id:'plan',batchId:'pump',nextDue:'2026-12-05',lastCompletedAt:null,daysRemaining:0}]});
 let prefs!:ReturnType<typeof useMessagePreferences>;
 const wrapper=mount(defineComponent({setup(){prefs=useMessagePreferences(()=>'maintenance/home',data);return()=>null;}}));
 try{
  prefs.ignore('maintenance','plan');expect(prefs.filteredDashboard.value!.maintenanceReminders).toHaveLength(0);
  data.value.maintenanceReminders[0].daysRemaining=-1;await flushPromises();expect(prefs.filteredDashboard.value!.maintenanceReminders).toHaveLength(0);
  data.value.maintenanceReminders[0].nextDue='2027-06-05';data.value.maintenanceReminders[0].lastCompletedAt='2026-12-05';await flushPromises();expect(prefs.filteredDashboard.value!.maintenanceReminders).toHaveLength(1);
 }finally{wrapper.unmount();}
});

it('shows ordinary item facts without an editable form and forwards explicit stock actions',async()=>{
 const {default:InventoryDetailModal}=await import('../../packages/ui/src/components/InventoryDetailModal.vue');
 const item={batchId:'filter',name:'滤芯',quantity:2,unit:'个',brand:'品牌',categoryName:'家电耗材',locationName:'家中',storagePlaceName:'厨房',purchasedAt:'2026-01-01',productionDate:null,expirationDate:null,unitPrice:99,channel:'商店',lowStockThreshold:1,stockedByName:'成员',createdAt:'2026-01-01T00:00:00Z'} as any;
 const wrapper=mount(InventoryDetailModal,{props:{open:true,item},global:{stubs:{Teleport:true}}});
 try{
  expect(wrapper.text()).toContain('家中 / 厨房');expect(wrapper.text()).toContain('¥99.00');expect(wrapper.findAll('form')).toHaveLength(0);
  await wrapper.findAll('button').find(b=>b.text()==='库存操作')!.trigger('click');expect(wrapper.emitted('operate')).toEqual([[item]]);
  await wrapper.findAll('button').find(b=>b.text()==='编辑资料')!.trigger('click');expect(wrapper.emitted('edit')).toEqual([[item]]);
 }finally{wrapper.unmount();}
});
