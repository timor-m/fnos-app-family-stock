<script setup lang="ts">
import LocationTreePicker from "./form/LocationTreePicker.vue";
import {computed,nextTick,ref,watch} from 'vue';
import {useUnsavedChanges} from '../composables/useUnsavedChanges';
import ModalFrame from './form/ModalFrame.vue';
import {request,apiUrl} from '../utils/api';
import {formatDateTime,formatQuantity} from '../utils/format';
import type {Location} from '../types/api';
import {emptyMedicineProfile,type MedicineLifecycle,type MedicineProfile} from '../../../shared/medicine';
const props=defineProps<{open:boolean;batchId:string;name:string;locations:Location[]}>();
const emit=defineEmits<{close:[];changed:[];edit:[];navigate:[batchId:string];delete:[]}>();
const data=ref<MedicineLifecycle|null>(null);
const loading=ref(false); const busy=ref(false); const error=ref('');
const selectedId=ref(''); const mode=ref('use'); const quantity=ref<number|string>(1);
const reason=ref(''); const label=ref(''); const opening=ref(false); const confirmed=ref(false);
const openedAt=ref(''); const openedDays=ref<number|string>(''); const destination=ref(''); const place=ref('');
const profile=ref<MedicineProfile>(emptyMedicineProfile());
const packageQuantities=ref<Array<number|string>>([]);
const setup=ref<{packageCount:number;unitsPerStock:number|string;baseUnit:string;packageKind:string;batchNumber:string}>({packageCount:1,unitsPerStock:'',baseUnit:'',packageKind:'',batchNumber:''});
const {markSaved,canLeave}=useUnsavedChanges(()=>profile.value,busy);
async function leave(action:()=>void){if(await canLeave()){markSaved();action();}}
const setupTotal=computed(()=>Number(((data.value?.batch.quantity||0)*Number(setup.value.unitsPerStock)).toFixed(9)));
const setupValid=computed(()=>Number.isFinite(setupTotal.value)&&setupTotal.value>0&&packageQuantities.value.length>0&&packageQuantities.value.every(value=>Number(value)>0)&&Math.abs(packageQuantities.value.reduce<number>((sum,value)=>sum+Number(value),0)-setupTotal.value)<0.000001);
let sequence=0;
const active=computed(()=>data.value?.packages.filter(pack=>pack.status==='active')||[]);
const ended=computed(()=>data.value?.packages.filter(pack=>pack.status!=='active')||[]);
const selected=computed(()=>data.value?.packages.find(pack=>pack.id===selectedId.value));
const total=computed(()=>active.value.reduce((sum,pack)=>sum+pack.quantity,0));
const destinations=computed(()=>props.locations.filter(location=>location.id!==data.value?.batch.locationId));
const destinationPlaces=computed(()=>destinations.value.find(location=>location.id===destination.value)?.storagePlaces||[]);
const sealLabels={unknown:'未记录开封',sealed:'已确认未开封',opened:'已开封'};
const expiryLabels={unknown:'期限待核对',valid:'有效期内',expiring:'即将到期',expired:'已过期'};
const eventLabels:Record<string,string>={stock_in:'药品入库',setup:'确认实际包装',profile:'更新药品资料',seal:'确认未开封',open:'记录开封',correct_opening:'核对开封记录',split:'拆盒 / 分装',use:'记录使用',discard:'丢弃',move:'移出包装',move_in:'移入包装'};
const needsConfirmation=computed(()=>selected.value && (selected.value.expiryState==='unknown'||selected.value.sealState!=='opened'));
function resetAction() {
  mode.value=selected.value?.expiryState==='expired'?'discard':'use';
  quantity.value=Math.min(1,selected.value?.quantity||1);reason.value=selected.value?.expiryState==='expired'?'过期':'';
  opening.value=false;confirmed.value=false;label.value='';
  openedAt.value=selected.value?.openedAt||'';
  openedDays.value=selected.value?.openedDays??'';destination.value='';place.value='';
}
function apply(result:MedicineLifecycle, initial=false) {
  data.value=result;profile.value={...result.profile};
  if(initial||!result.packages.some(pack=>pack.id===selectedId.value)) selectedId.value=result.packages.find(pack=>pack.status==='active')?.id||result.packages[0]?.id||'';
  resetAction();markSaved();
}
async function load() {
  const current=++sequence;data.value=null;error.value='';loading.value=true;
  try {
    const result=await request<MedicineLifecycle>(`inventory/batches/${props.batchId}/medicine`);
    if(current!==sequence||!props.open)return;
    setup.value={packageCount:Number.isInteger(result.batch.quantity)?Math.max(1,result.batch.quantity):1,unitsPerStock:'',baseUnit:'',packageKind:result.batch.unit,batchNumber:result.batch.batchNumber||''};
    apply(result,true);await nextTick();markSaved();
  }catch(err){if(current===sequence)error.value=err instanceof Error?err.message:'读取药品失败';}
  finally{if(current===sequence)loading.value=false;}
}
async function act(action:string, extra:Record<string,unknown>={}) {
  if(busy.value)return;
  if(action!=='profile'&&!await canLeave())return;
  if(busy.value)return;busy.value=true;error.value='';
  try {
    const result=await request<MedicineLifecycle>(`inventory/batches/${props.batchId}/medicine`,{method:'POST',body:JSON.stringify({action,packageId:selectedId.value,...extra})});
    apply(result);emit('changed');
  }catch(err){error.value=err instanceof Error?err.message:'药品操作失败';}
  finally{busy.value=false;}
}
function submitAction() {
  const extra:Record<string,unknown>={quantity:quantity.value,reason:reason.value,label:label.value,openedAt:openedAt.value,openedDays:openedDays.value,toLocationId:destination.value,toStoragePlaceId:place.value,confirmed:confirmed.value};
  if(mode.value==='use'&&opening.value)extra.opening={openedAt:openedAt.value,openedDays:openedDays.value};
  void act(mode.value,extra);
}
watch(()=>[props.open,props.batchId],()=>{if(props.open&&props.batchId)void load();else sequence++;},{immediate:true});
watch(()=>[setup.value.packageCount,setup.value.unitsPerStock,data.value?.batch.quantity],()=>{
  const count=Number(setup.value.packageCount);const ratio=Number(setup.value.unitsPerStock);
  packageQuantities.value=Number.isInteger(count)&&count>0&&count<=1000&&Number.isFinite(ratio)&&ratio>0?Array.from({length:count},()=>Number(((data.value?.batch.quantity||0)*ratio/count).toFixed(9))):[];
});
watch(selectedId,resetAction);
watch(destination,()=>{place.value='';});
watch(opening,value=>{if(value&&!openedAt.value)openedAt.value=new Date().toLocaleDateString('en-CA',{timeZone:'Asia/Shanghai'});});
</script>
<template>
  <ModalFrame :open="open" :busy="busy" :title="name" description="药品 · 包装与使用记录" panel-class="medicine-lifecycle-modal" @close="leave(()=>emit('close'))">
    <div class="medicine-lifecycle-body">
      <p v-if="loading">正在读取药品信息…</p>
      <p v-if="error" class="form-error" role="alert">{{ error }} <button v-if="!data" type="button" @click="load">重试</button></p>
      <template v-if="data">
        <div class="medicine-lifecycle-summary">
          <p v-if="data.batch.specification || data.batch.brand">{{ [data.batch.brand,data.batch.specification].filter(Boolean).join(' · ') }}</p>
          <p v-if="data.profile.genericName">通用名：{{ data.profile.genericName }}</p>
          <strong>{{ data.batch.locationName }}{{ data.batch.storagePlaceName ? ` · ${data.batch.storagePlaceName}` : '' }}</strong>
          <p v-if="data.lot">剩余 {{ formatQuantity(total) }}{{ data.lot.baseUnit }} · {{ active.length }} 个在库包装</p>
          <p>包装有效期：{{ data.batch.expirationDate || '待核对' }} <span v-if="data.lot?.batchNumber"> · 批号 {{ data.lot.batchNumber }}</span></p>
          <button type="button" class="secondary-action" :disabled="busy || data.batch.status!=='active'" @click="leave(()=>emit('edit'))">编辑批次信息</button>
        </div>
        <form v-if="!data.lot && data.batch.status==='active'" class="medicine-setup" @submit.prevent="act('setup',{...setup,packageQuantities})">
          <h3>确认实际包装</h3>
          <p>当前 {{ formatQuantity(data.batch.quantity) }}{{ data.batch.unit }}。请按实物确认包装和使用单位，不根据规格文字自动换算。</p>
          <div class="form-grid">
            <label class="field"><span>分成几个独立包装</span><input v-model="setup.packageCount" type="number" min="1" max="1000" step="1" required :disabled="busy" /></label>
            <label class="field"><span>每个包装叫什么</span><input v-model.trim="setup.packageKind" maxlength="30" placeholder="例如：瓶、板、袋" required :disabled="busy" /></label>
            <label class="field"><span>每 1{{ data.batch.unit }}有多少{{ setup.baseUnit || '片 / 袋 / 毫升' }}</span><input v-model="setup.unitsPerStock" type="number" min="0.000001" max="1000000" step="any" required :disabled="busy" /></label>
            <label class="field"><span>按什么单位记录使用</span><input v-model.trim="setup.baseUnit" maxlength="12" placeholder="例如：片、袋、毫升" required :disabled="busy" /></label>
            <label class="field span-2"><span>批号</span><input v-model.trim="setup.batchNumber" maxlength="200" :disabled="busy" /></label>
          </div>
          <p class="form-hint">例如：2 盒，每盒 24 片，可确认成 2 盒或 4 板独立包装。请按实物填写，不自动采用规格中的数字。</p>
          <p v-if="setupTotal>0" class="medicine-setup-preview" role="status">{{ formatQuantity(data.batch.quantity) }}{{ data.batch.unit }} × {{ setup.unitsPerStock }}{{ setup.baseUnit }}/{{ data.batch.unit }} = 共 {{ formatQuantity(setupTotal) }}{{ setup.baseUnit }}；分为 {{ setup.packageCount }}{{ setup.packageKind }}。</p>
          <details v-if="packageQuantities.length"><summary>核对各包装剩余量（{{ setup.baseUnit }}）</summary><p class="form-hint">默认均分，可按实物修改。合计应等于 {{ Number((data.batch.quantity * Number(setup.unitsPerStock)).toFixed(9)) }}{{ setup.baseUnit }}。</p><label v-for="(_,index) in packageQuantities" :key="index" class="field"><span>{{ setup.packageKind }} {{ index+1 }} 剩余量</span><input v-model="packageQuantities[index]" type="number" min="0.000001" step="any" required :disabled="busy" /></label></details>
          <p class="form-hint">确认后可拆分包装；拆盒不会自动记为开封，也不会启动开封期限。</p>
          <p v-if="packageQuantities.length&&!setupValid" class="form-error">各包装剩余量合计需与总量一致，请核对后确认。</p>
          <button class="primary-button" type="submit" :disabled="busy||!setupValid">确认包装，开始管理</button>
          <button type="button" class="secondary-action" :disabled="busy" @click="leave(()=>emit('close'))">稍后确认，物品已在库存中</button>
        </form>
        <template v-if="data.lot">
          <h3>实际包装</h3>
          <div class="medicine-packages">
            <button v-for="pack in active" :key="pack.id" type="button" :disabled="busy" :class="{selected:pack.id===selectedId}" @click="selectedId=pack.id">
              <strong>{{ pack.label }} · 剩余 {{ formatQuantity(pack.quantity) }}{{ pack.unit }}</strong>
              <span>{{ sealLabels[pack.sealState] }} · {{ pack.sealState==='unknown'&&pack.expiryState==='valid'?'包装日期有效，开封状态待核对':expiryLabels[pack.expiryState] }}{{ pack.expiry ? ` · ${pack.expiry}` : '' }}</span>
              <small v-if="pack.openedAt">{{ pack.openedAt }} 开封 · {{ pack.openedDays ? `开封后 ${pack.openedDays} 天` : '开封期限待核对' }}</small>
            </button>
          </div>
          <details v-if="ended.length"><summary>已结束的包装（{{ ended.length }}）</summary><button v-for="pack in ended" :key="pack.id" type="button" class="secondary-action" :disabled="busy" @click="selectedId=pack.id">{{ pack.label }} · {{ pack.status==='used_up'?'已用完':'已丢弃' }}</button></details>
          <template v-if="selected">
            <p v-if="selected.status!=='active'" class="form-hint">{{ selected.label }} 已{{ selected.status==='used_up'?'用完':'丢弃' }}，记录已保留。</p>
            <form v-else class="medicine-use" @submit.prevent="submitAction">
              <h3>{{ selected.label }} · {{ mode==='use'?'记录使用':mode==='open'?'记录 / 核对开封':mode==='split'?'拆盒 / 分装':mode==='move'?'移动包装':'清理包装' }}</h3>
              <p v-if="selected.expiryState==='expired'" class="form-warning">此包装已过期，请核对后清理。</p>
              <div v-if="mode==='use'||mode==='split'" class="field"><span>{{ mode==='use'?'实际使用数量':'分出数量' }}（{{ selected.unit }}）</span><input v-model="quantity" type="number" min="0.000001" :max="selected.quantity" step="any" required :disabled="busy" /></div>
              <label v-if="mode==='split'" class="field"><span>分出后的包装名称</span><input v-model.trim="label" maxlength="60" required placeholder="例如：独立药板 1" :disabled="busy" /></label>
              <label v-if="mode==='use' && selected.sealState!=='opened'" class="medicine-check"><input v-model="opening" type="checkbox" :disabled="busy" />本次首次开封这个包装</label>
              <div v-if="mode==='open'||(mode==='use'&&opening)" class="form-grid">
                <label class="field"><span>实际开封日期（不清楚可留空）</span><input v-model="openedAt" type="date" :disabled="busy" /></label>
                <label class="field"><span>开封后期限（天）</span><input v-model="openedDays" type="number" min="1" max="100000" step="1" placeholder="依据说明书确认，可留空" :disabled="busy" /></label>
              </div>
              <label v-if="mode==='use'&&needsConfirmation" class="medicine-check"><input v-model="confirmed" type="checkbox" required :disabled="busy" />已核对包装状态及说明书，确认记录的是实际用量。缺失信息继续标记为待核对。</label>
              <template v-if="mode==='move'"><div class="field"><span>目标位置</span><LocationTreePicker v-model="destination" :locations="locations" :disabled-ids="data?[data.batch.locationId]:[]" aria-label="移动包装的目标位置" :disabled="busy"/></div><label v-if="destinationPlaces.length" class="field"><span>存放位置</span><select v-model="place" :disabled="busy"><option value="">未细分</option><option v-for="position in destinationPlaces" :key="position.id" :value="position.id">{{ position.name }}</option></select></label></template>
              <label class="field"><span>{{ mode==='discard'||(mode==='open'&&selected.sealState==='opened')?'原因（必填）':'备注（选填）' }}</span><textarea v-model.trim="reason" maxlength="200" rows="2" :required="mode==='discard'||(mode==='open'&&selected.sealState==='opened')" :disabled="busy" /></label>
              <button class="primary-button" type="submit" :disabled="busy || (mode==='use'&&selected.expiryState==='expired') || (mode==='move'&&!destination)">{{ busy?'正在保存':mode==='use'?'记录使用':mode==='discard'?'确认丢弃':mode==='move'?'移动此包装':'保存包装记录' }}</button>
            </form>
            <details v-if="selected.status==='active'" class="medicine-more"><summary>包装管理与更多操作</summary><div class="medicine-action-buttons">
              <button type="button" class="secondary-action" :disabled="busy" @click="mode='use'">记录使用</button>
              <button type="button" class="secondary-action" :disabled="busy" @click="mode='open'">{{ selected.sealState==='opened'?'核对开封记录':'记录开封' }}</button>
              <button v-if="selected.sealState==='unknown'" type="button" class="secondary-action" :disabled="busy" @click="act('seal')">确认未开封</button>
              <button type="button" class="secondary-action" :disabled="busy" @click="mode='split'">拆盒 / 分装</button>
              <button type="button" class="secondary-action" :disabled="busy" @click="mode='move'">移动包装</button>
              <button type="button" class="secondary-action" :disabled="busy" @click="mode='discard'">丢弃包装</button>
            </div></details>
          </template>
        </template>
        <details class="medicine-instructions"><summary>说明书与药品资料</summary>
          <div class="medicine-action-buttons"><a v-for="image in data.images" :key="image.id" :href="apiUrl(`media/${image.id}`)" target="_blank" rel="noopener">{{ image.role==='label'?'标签 / 说明书原图':image.role==='date'?'日期原图':'包装原图' }}</a></div>
          <form @submit.prevent="act('profile',{profile})"><div class="form-grid">
            <label class="field"><span>通用名</span><input v-model.trim="profile.genericName" maxlength="2000" :disabled="busy" /></label>
            <label class="field"><span>生产厂家</span><input v-model.trim="profile.manufacturer" maxlength="2000" :disabled="busy" /></label>
            <label class="field span-2"><span>成分原文</span><textarea v-model="profile.ingredients" maxlength="2000" rows="2" :disabled="busy" /></label>
            <label class="field span-2"><span>说明书 / 用法用量原文</span><textarea v-model="profile.instructions" maxlength="10000" rows="5" :disabled="busy" /></label>
            <label class="field span-2"><span>储存要求原文</span><input v-model="profile.storageCondition" maxlength="2000" :disabled="busy" /></label>
            <label class="field span-2"><span>家庭备注</span><textarea v-model="profile.notes" maxlength="2000" rows="2" :disabled="busy" /></label>
          </div><button type="submit" class="secondary-action" :disabled="busy">保存药品资料</button></form>
        </details>
        <button type="button" class="secondary-action" :disabled="busy" @click="leave(()=>emit('delete'))">删除物品</button>
        <details class="medicine-history"><summary>生命周期记录（{{ data.events.length }}）</summary>
          <p v-if="!data.events.length">尚未记录药品操作。</p>
          <article v-for="event in data.events" :key="event.id"><strong>{{ eventLabels[event.type]||event.type }}</strong><span v-if="event.packageLabel"> · {{ event.packageLabel }}</span> · {{ event.operatorName }} · {{ formatDateTime(event.occurredAt) }}<p v-if="event.detail.quantity">{{ event.detail.quantity }}{{ event.detail.unit||data.lot?.baseUnit }}</p><p v-if="event.detail.openedAt">开封日期 {{ event.detail.openedAt }} · {{ event.detail.openedDays ? `${event.detail.openedDays} 天` : '期限待核对' }}</p><p v-if="event.detail.fromLocationName">来自：{{ event.detail.fromLocationName }}</p><p v-if="event.detail.toLocationName">移至：{{ event.detail.toLocationName }} <button type="button" class="secondary-action" :disabled="busy" @click="leave(()=>emit('navigate',String(event.detail.toBatchId)))">查看移动后的包装</button></p><p v-if="event.detail.reason">{{ event.detail.reason }}</p></article>
        </details>
      </template>
    </div>
  </ModalFrame>
</template>
