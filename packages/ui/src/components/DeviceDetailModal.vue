<script setup lang="ts">
import {computed,ref,watch} from 'vue';
import {emptyAssetInput,deviceStatusLabels,assetToday,type AssetInput,type DeviceDetail,type DeviceStatus,type MaintenancePlan} from '../../../shared/assets';
import {useConfirm} from '../composables/useConfirm';
import {useUnsavedChanges} from '../composables/useUnsavedChanges';
import {request,apiUrl} from '../utils/api';
import {formatDateTime} from '../utils/format';
import type {Location} from '../types/api';
import ModalFrame from './form/ModalFrame.vue';
import FormSelect from './form/FormSelect.vue';
import FormField from './form/FormField.vue';
import DateField from './form/DateField.vue';
import PriceInput from './form/PriceInput.vue';
import WhereField from './form/WhereField.vue';
import ItemPhoto from './ItemPhoto.vue';
import AssetFields from './AssetFields.vue';
const props=defineProps<{open:boolean;batchId:string;locations:Location[]}>();
const emit=defineEmits<{close:[];changed:[];delete:[batchId:string,name:string];edit:[batchId:string];'storage-place-created':[]}>();
const data=ref<DeviceDetail|null>(null),loading=ref(false),busy=ref(false),error=ref(''),currentId=ref(''),filter=ref('all');
const form=ref({asset:emptyAssetInput(),purchasedAt:'',unitPrice:'',channel:''});
const destination=ref(''),place=ref(''),status=ref<DeviceStatus>('in_use'),endedAt=ref(assetToday()),reason=ref('');
const {askConfirm}=useConfirm();
const emptyPlan=()=>({planId:'',name:'',intervalValue:12,intervalUnit:'months' as 'days'|'months',nextDue:''});
const planForm=ref(emptyPlan()),planEditing=ref(false),completionId=ref(''),completionDate=ref(assetToday()),completionNotes=ref('');
let savedInfo='';
const {markSaved,canLeave}=useUnsavedChanges(()=>({info:form.value,plan:planEditing.value?planForm.value:null,completion:completionId.value?[completionDate.value,completionNotes.value]:null}),busy);
const managed=computed(()=>Boolean(data.value?.asset?.managed));
const current=computed(()=>data.value?.items.find(item=>item.batchId===currentId.value));
const devices=computed(()=>data.value?.items.filter(item=>item.managed&&(filter.value==='all'||item.deviceStatus===filter.value))||[]);
const counts=computed(()=>{const units=data.value?.items.filter(item=>item.managed)||[];return `${units.length} 件设备 · ${units.filter(i=>i.deviceStatus==='in_use').length} 在用 · ${units.filter(i=>i.deviceStatus==='idle').length} 闲置`;});
const statusOptions=Object.entries(deviceStatusLabels).map(([value,label])=>({value,label}));
const actionLabels:Record<string,string>={enable:'开启单件设备管理',update:'更新设备与保修资料',status:'变更设备状态',move:'移动设备',maintenance_save:'保存维护项目',maintenance_complete:'完成维护',maintenance_toggle:'调整维护提醒'};
let sequence=0;
async function load(id=currentId.value){
 const seq=++sequence;loading.value=true;error.value='';
 try{
  const result=await request<DeviceDetail>(`inventory/batches/${id}/asset`);
  if(seq!==sequence||!props.open)return;
  data.value=result;currentId.value=id;
  const a=result.asset;
  form.value={asset:{...emptyAssetInput(),model:result.model,managed:Boolean(a?.managed),serialNumber:a?.serialNumber||'',installationPosition:a?.installationPosition||'',startedAt:a?.startedAt||'',warrantyStart:a?.warrantyStart||'',warrantyUntil:a?.warrantyUntil||'',warrantyProvider:a?.warrantyProvider||'',warrantyNotes:a?.warrantyNotes||'',status:a?.deviceStatus==='idle'?'idle':'in_use'},purchasedAt:result.batch.purchasedAt||'',unitPrice:result.batch.unitPrice===null?'':String(result.batch.unitPrice),channel:result.batch.channel||''};
  status.value=a?.deviceStatus||'in_use';endedAt.value=a?.endedAt||assetToday();destination.value=result.batch.locationId;place.value=result.batch.storagePlaceId||'';reason.value='';planForm.value=emptyPlan();planEditing.value=false;completionId.value='';completionNotes.value='';completionDate.value=assetToday();savedInfo=JSON.stringify(form.value);markSaved();
 }catch(e){if(seq===sequence)error.value=e instanceof Error?e.message:'资料加载失败';}finally{if(seq===sequence)loading.value=false;}
}
watch(()=>[props.open,props.batchId] as const,([open,id])=>{if(open&&id){data.value=null;currentId.value=id;filter.value='all';void load(id);}else{sequence++;data.value=null;markSaved();}},{immediate:true});
async function leave(){if(await canLeave())emit('close');}
async function edit(){if(await canLeave())emit('edit',currentId.value);}
async function select(id:string){if(id===currentId.value||!await canLeave())return;await load(id);}
async function submit(action:string,values:Record<string,unknown>){
 if(!data.value||busy.value)return false;busy.value=true;error.value='';
 try{await request(`inventory/batches/${currentId.value}/asset`,{method:'POST',body:JSON.stringify({action,version:data.value.batch.version,...values})});await load();emit('changed');return true;}
 catch(e){error.value=e instanceof Error?e.message:'操作失败，请重试';return false;}finally{busy.value=false;}
}
async function save(){
 if(!data.value)return;
 if((planEditing.value||completionId.value)&&!await askConfirm({title:'放弃未保存的维护资料？',message:'保存设备资料后会重新加载详情，尚未保存的维护项目或完成说明将丢失。',confirmText:'放弃维护修改',danger:true}))return;
 let confirmed=false;
 if(!managed.value&&form.value.asset.managed){confirmed=await askConfirm({title:'开启单件设备管理？',message:`当前 ${data.value.batch.quantity}${data.value.batch.unit} 库存将拆分为 ${data.value.batch.quantity} 件独立设备，共用本次填写的资料。历史流水保留，之后逐件操作。`,confirmText:'确认拆分'});if(!confirmed)return;}
 await submit(managed.value?'update':'configure',{...form.value,asset:form.value.asset,confirmed});
}
async function changeStatus(){
 if(!await canLeave())return;
 const terminal=['transferred','retired'].includes(status.value);
 if(!await askConfirm({title:`确认设为${deviceStatusLabels[status.value]}？`,message:terminal?'此设备将移出在库数量，停止保修提醒，档案和历史保留；误操作可在此纠正。':'将更新使用状态；恢复在用或闲置会重新计入在库数量。',confirmText:'确认',danger:terminal}))return;
 await submit('status',{status:status.value,endedAt:endedAt.value,reason:reason.value,confirmed:true});
}
async function move(){if(await canLeave())await submit('move',{locationId:destination.value,storagePlaceId:place.value});}

async function allowMaintenance(){
 if(JSON.stringify(form.value)===savedInfo)return true;
 return await askConfirm({title:'放弃未保存的设备资料？',message:'维护操作成功后将重新加载设备资料，本次尚未保存的资料修改会丢失。',confirmText:'放弃资料修改',danger:true});
}
async function editPlan(plan?:MaintenancePlan){if((planEditing.value||completionId.value)&&!await canLeave())return;completionId.value='';planForm.value=plan?{planId:plan.id,name:plan.name,intervalValue:plan.intervalValue,intervalUnit:plan.intervalUnit,nextDue:plan.nextDue}:emptyPlan();planEditing.value=true;}
async function savePlan(){if(await allowMaintenance())await submit('maintenance_save',planForm.value);}
async function beginCompletion(plan:MaintenancePlan){if((planEditing.value||completionId.value)&&!await canLeave())return;planEditing.value=false;completionId.value=plan.id;completionDate.value=assetToday();completionNotes.value='';}
async function completePlan(){
 if(!await allowMaintenance())return;
 if(!await askConfirm({title:'确认已完成维护？',message:'将保留本次记录，并按完成日期和维护周期计算下一次日期。',confirmText:'确认完成'}))return;
 await submit('maintenance_complete',{planId:completionId.value,completedAt:completionDate.value,notes:completionNotes.value,confirmed:true});
}
async function togglePlan(plan:MaintenancePlan){
 if(!await canLeave())return;
 if(!await askConfirm({title:plan.enabled?'停用此维护提醒？':'恢复此维护提醒？',message:plan.enabled?'项目和完成历史会保留，停用期间不再提醒。':'按原下次日期重新判断维护提醒。',confirmText:plan.enabled?'停用提醒':'恢复提醒'}))return;
 await submit('maintenance_toggle',{planId:plan.id,enabled:!plan.enabled});
}
async function cancelMaintenance(){if(await canLeave()){planEditing.value=false;completionId.value='';}}

function describeEvent(detail:string){
 try{const event=JSON.parse(detail),before=event.before?.asset,after=event.after?.asset;
  const changes:string[]=[];
  if(event.after?.intervalValue){changes.push(`${event.after.name} · 下次 ${event.after.nextDue}${event.after.enabled?'':' · 已停用'}`);if(event.completedAt)changes.push(`完成于 ${event.completedAt}`);if(event.notes)changes.push(event.notes);}
  if(before&&after&&before.deviceStatus!==after.deviceStatus)changes.push(`${deviceStatusLabels[before.deviceStatus as DeviceStatus]} → ${deviceStatusLabels[after.deviceStatus as DeviceStatus]}`);
  if(event.before?.batch&&event.after?.batch){const from=event.before.batch,to=event.after.batch;if(from.locationId!==to.locationId||from.storagePlaceId!==to.storagePlaceId)changes.push(`${from.locationName||'原地点'}${from.storagePlaceName?' / '+from.storagePlaceName:''} → ${to.locationName||'新地点'}${to.storagePlaceName?' / '+to.storagePlaceName:''}`);}
  if(after&&before?.warrantyUntil!==after.warrantyUntil)changes.push(`保修截止：${after.warrantyUntil||'未填写'}`);
  if(event.reason)changes.push(event.reason);
  return changes.join(' · ');
 }catch{return '';}
}
function eventDevice(batchId:string){return data.value?.items.find(item=>item.batchId===batchId)?.deviceNumber||'';}

</script>
<template>
 <ModalFrame :open="open" :busy="busy" :title="data?.batch.name || '设备与保修'" description="设备档案、使用状态与保修信息" title-id="device-detail-title" panel-class="stock-form-modal" @close="leave">
  <div class="stock-modal-form device-detail">
   <div class="stock-modal-content">
    <p v-if="loading" role="status">正在加载设备资料…</p>
    <p v-if="error" role="alert" class="form-error">{{error}} <button v-if="!data" type="button" @click="load()">重试</button></p>
    <template v-if="data">
     <div class="device-overview"><ItemPhoto v-if="data.batch.coverImageId" :media-id="data.batch.coverImageId" :thumbnail="apiUrl(`media/${data.batch.coverImageId}?variant=thumb`)" :name="data.batch.name" /><div><strong>{{data.batch.brand || '未填写品牌'}} {{data.model}}</strong><p>{{managed?counts:`${data.batch.quantity}${data.batch.unit} · 按数量管理`}}</p><p v-if="current">{{current.warranty.label}}<span v-if="current.warrantyUntil"> · {{current.warrantyUntil}} 截止</span></p></div></div>
     <button v-if="data.batch.status==='active'" type="button" class="secondary-action" :disabled="busy" @click="edit">编辑物品名称、品牌与分类</button>
     <section v-if="data.items.some(i=>i.managed)" aria-label="单件设备">
      <div class="device-list-heading"><h3>单件设备</h3><FormSelect v-model="filter" aria-label="设备状态筛选" :options="[{value:'all',label:'全部状态'},...statusOptions]" /></div>
      <div class="device-list"><button v-for="item in devices" :key="item.batchId" type="button" :class="{selected:item.batchId===currentId}" :aria-pressed="item.batchId===currentId" :disabled="busy" @click="select(item.batchId)"><strong>{{item.deviceNumber}}<span v-if="item.serialNumber"> · {{item.serialNumber}}</span></strong><span>{{deviceStatusLabels[item.deviceStatus]}} · {{item.locationName}}{{item.storagePlaceName?` / ${item.storagePlaceName}`:''}}</span><small>{{item.warranty.label}}{{item.warrantyUntil?` · ${item.warrantyUntil}`:''}}</small></button></div><p v-if="!devices.length" class="field-hint">此状态下暂无设备</p>
     </section>
     <div v-if="managed && current" class="device-facts"><span>当前设备 <strong>{{current.deviceNumber}}</strong></span><span>状态 <strong>{{deviceStatusLabels[current.deviceStatus]}}</strong></span><span>启用时长 <strong>{{current.elapsedUseDays==null?'未填写启用日期':`${current.elapsedUseDays} 天`}}</strong></span><span v-if="data.asset?.installationPosition">安装位置 <strong>{{data.asset.installationPosition}}</strong></span><span>持有天数 <strong>{{current.ownership.days===null?'未填写购买日期':`${current.ownership.days} 天`}}</strong></span><span>日均持有成本 <strong>{{current.ownership.dailyCost===null?'未填写日期或价格':`¥${current.ownership.dailyCost.toFixed(2)}`}}</strong></span></div>
     <p v-if="managed" class="field-hint">启用时长按自然日计算，包含闲置；转出或报废后截止。日均持有成本按购入价和持有天数计算，转出或报废后截止，不代表实际使用成本。</p>
     <details class="extra-fields" :open="!managed || undefined"><summary>购买与保修资料</summary>
     <form @submit.prevent="save">
      <div class="form-grid"><FormField label="购买日期"><DateField v-model="form.purchasedAt" aria-label="购买日期" /></FormField><FormField label="单件购入价"><PriceInput v-model="form.unitPrice" /></FormField><FormField label="购买渠道" span><input v-model="form.channel" maxlength="200" /></FormField></div>
      <AssetFields v-model="form.asset" :category-key="data.batch.categoryKey" :managed-locked="managed" :quantity="managed?1:Number(data.batch.quantity)" />
      <button class="secondary-action" type="submit" :disabled="busy">{{busy?'正在保存':'保存资料'}}</button>
     </form>
     </details>
     <section v-if="managed" class="device-maintenance" aria-label="周期维护">
      <div class="device-list-heading"><h3>周期维护</h3><button type="button" class="secondary-action" :disabled="busy||['transferred','retired'].includes(data.asset?.deviceStatus||'')" @click="editPlan()">新增维护项目</button></div>
      <p class="field-hint">提前 7 天及逾期提醒；闲置期间继续计时，转出或报废后停止提醒。</p>
      <p v-if="!data.maintenance?.length" class="field-hint">暂无维护项目，可添加滤芯更换、清洁或保养。</p>
      <article v-for="plan in data.maintenance||[]" :key="plan.id" class="maintenance-row">
       <strong>{{plan.name}} <span v-if="!plan.enabled"> · 已停用</span></strong>
       <p>每 {{plan.intervalValue}}{{plan.intervalUnit==='months'?'个月':'天'}} · 下次 {{plan.nextDue}}</p>
       <p v-if="plan.lastCompletedAt">最近完成 {{plan.lastCompletedAt}}</p>
       <p v-if="plan.enabled&&!['transferred','retired'].includes(data.asset?.deviceStatus||'')&&plan.daysRemaining<=7" :class="{'maintenance-overdue':plan.daysRemaining<0}">{{plan.daysRemaining<0?`已逾期 ${-plan.daysRemaining} 天`:plan.daysRemaining===0?'今天维护':`${plan.daysRemaining} 天后维护`}}</p>
       <div class="maintenance-buttons"><button type="button" class="secondary-action" :disabled="busy||!plan.enabled||['transferred','retired'].includes(data.asset?.deviceStatus||'')" @click="beginCompletion(plan)">记录完成</button><button type="button" class="secondary-action" :disabled="busy||['transferred','retired'].includes(data.asset?.deviceStatus||'')" @click="editPlan(plan)">编辑</button><button type="button" class="secondary-action" :disabled="busy||['transferred','retired'].includes(data.asset?.deviceStatus||'')" @click="togglePlan(plan)">{{plan.enabled?'停用提醒':'恢复提醒'}}</button></div>
      </article>
      <form v-if="planEditing" aria-label="维护项目资料" @submit.prevent="savePlan">
       <div class="form-grid"><FormField label="维护项目名称" span><input v-model.trim="planForm.name" required maxlength="200" placeholder="例如更换滤芯" /></FormField><FormField label="维护周期"><input v-model.number="planForm.intervalValue" type="number" min="1" :max="planForm.intervalUnit==='months'?1200:36500" required inputmode="numeric" /></FormField><FormField label="周期单位"><FormSelect v-model="planForm.intervalUnit" aria-label="周期单位" :options="[{value:'months',label:'个月'},{value:'days',label:'天'}]" /></FormField><FormField label="下次维护日期" span><DateField v-model="planForm.nextDue" aria-label="下次维护日期" /></FormField></div>
       <div class="maintenance-buttons"><button type="submit" class="secondary-action" :disabled="busy">保存维护项目</button><button type="button" class="secondary-action" :disabled="busy" @click="cancelMaintenance">取消</button></div>
      </form>
      <form v-if="completionId" aria-label="维护完成记录" @submit.prevent="completePlan"><div class="form-grid"><FormField label="维护完成日期" span><DateField v-model="completionDate" aria-label="维护完成日期" /></FormField><FormField label="维护说明" span><textarea v-model.trim="completionNotes" maxlength="1000" rows="2" placeholder="本次处理内容（选填）"></textarea></FormField></div><div class="maintenance-buttons"><button type="submit" class="secondary-action" :disabled="busy">确认完成维护</button><button type="button" class="secondary-action" :disabled="busy" @click="cancelMaintenance">取消</button></div></form>
     </section>
     <details v-if="managed" class="extra-fields device-actions"><summary>状态与位置操作</summary><div class="form-grid"><FormField label="设备状态"><FormSelect :model-value="status" aria-label="设备状态" :options="statusOptions" @update:model-value="status=$event as DeviceStatus" /></FormField><FormField v-if="['transferred','retired'].includes(status)" label="结束日期"><DateField v-model="endedAt" aria-label="结束日期" /></FormField><FormField label="变更说明" span><input v-model="reason" maxlength="500" placeholder="选填" /></FormField></div><button type="button" class="secondary-action" :disabled="busy||status===data.asset?.deviceStatus" @click="changeStatus">确认状态变更</button><WhereField :locations="locations" :location-id="destination" :place-id="place" @update:location-id="destination=$event;place=''" @update:place-id="place=$event" @created="emit('storage-place-created')" /><button type="button" class="secondary-action" :disabled="busy||['transferred','retired'].includes(data.asset?.deviceStatus||'')" @click="move">移动此设备</button></details>
     <details class="extra-fields"><summary>操作记录（最近 {{data.events.length}} 条）</summary><ul class="device-history"><li v-for="event in data.events" :key="event.id"><strong>{{eventDevice(event.batchId)}} {{actionLabels[event.action]||event.action}}</strong> {{describeEvent(event.detailJson)}}<small>{{formatDateTime(event.occurredAt)}} · {{event.operatorName}}</small></li><li v-if="!data.events.length">暂无设备操作记录，原入库流水保持不变。</li></ul></details>
    </template>
   </div>
   <footer class="modal-footer"><button type="button" class="cancel-button" :disabled="busy" @click="leave">关闭</button><button v-if="data" type="button" class="device-delete" :disabled="busy" @click="emit('delete',currentId,data.batch.name)">{{managed?'删除整个物品':'删除物品'}}</button></footer>
  </div>
 </ModalFrame>
</template>
<style scoped>
.device-maintenance{margin:18px 0}.maintenance-row{padding:12px 0;border-bottom:1px solid var(--line);font-size:13px}.maintenance-row p{margin:6px 0;color:var(--muted);font-size:12px}.maintenance-row .maintenance-overdue{color:var(--red)}.maintenance-buttons{display:flex;gap:8px;flex-wrap:wrap;margin:10px 0}.device-overview{display:flex;gap:12px;align-items:center;margin-bottom:16px}.device-overview img{width:64px;height:64px;object-fit:cover;border-radius:6px}.device-overview p{font-size:12px;color:var(--muted);margin:5px 0}.device-list-heading{display:flex;justify-content:space-between;align-items:center;gap:12px}.device-list-heading h3{font-size:14px}.device-list-heading :deep(.form-select){max-width:150px}.device-list{display:grid;gap:8px;max-height:220px;overflow:auto}.device-list button{display:grid;text-align:left;gap:5px;border:1px solid var(--line);border-radius:6px;background:var(--surface);color:var(--text);padding:10px;min-height:44px}.device-list button.selected{border-color:var(--green);background:var(--green-soft)}.device-list span,.device-list small,.field-hint,.device-history small{font-size:12px;color:var(--muted)}.device-facts{display:grid;grid-template-columns:1fr 1fr;gap:12px;margin:16px 0;font-size:12px}.device-facts span{display:grid;gap:5px}.field-hint{line-height:1.6}.device-actions{margin:16px 0}.device-actions>.secondary-action{margin:8px 0 14px}.device-history{padding-left:18px;font-size:12px;line-height:1.8}.device-history small{display:block}.device-delete{margin-left:auto;color:var(--red);border:1px solid var(--red);background:transparent;min-height:40px;padding:0 14px;border-radius:6px}.secondary-action{min-height:40px}@media(max-width:480px){.device-list{max-height:200px}}
</style>
