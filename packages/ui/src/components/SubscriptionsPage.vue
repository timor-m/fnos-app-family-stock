<script setup lang="ts">
import {RouterLink} from 'vue-router';
import { subscriptionConfirmation } from '../utils/subscriptions';
import {computed,onBeforeUnmount,ref,shallowRef,watch} from 'vue';
import {Plus,ImagePlus,Check,Search,BarChart3} from '@lucide/vue';
import {readListPage} from '../utils/list-loading';
import {request,apiUrl} from '../utils/api';
import {useConfirm} from '../composables/useConfirm';
import {useToast} from '../composables/useToast';
import ModalFrame from './form/ModalFrame.vue';
import FormSelect from './form/FormSelect.vue';
import DateField from './form/DateField.vue';
import {subscriptionCategories} from '../../../shared/subscriptions';
import SubscriptionInsights from './SubscriptionInsights.vue';
import SubscriptionCard from './SubscriptionCard.vue';
import ListPagination from './ListPagination.vue';
import type {Subscription as Item,PageResult} from '../types/api';
import {cycleLabels as cycles} from '../utils/subscriptions';
import {subscriptionPresets as presets} from '../utils/subscription-presets';
const emit=defineEmits<{changed:[];createHandled:[];editHandled:[]}>();
const props=defineProps<{familyId:string;canManage:boolean;canConfigurePush?:boolean;createRequested?:boolean;editRequested?:string}>();
const category=ref('all'),search=ref(''),insights=ref<InstanceType<typeof SubscriptionInsights>|null>(null);
const items=ref<Item[]>([]),loading=ref(false),busy=ref(false),error=ref(''),filter=ref('active');
const page=ref(1),total=ref(0),pageSize=20,totals=ref<Array<{currency:string;amountCents:number}>>([]),editLoadingId=ref('');
const open=ref(false),editing=ref<Item|null>(null),file=shallowRef<File|null>(null),preview=ref('');
const logoPicker=ref<HTMLDetailsElement|null>(null);
const logoLoading=ref(false),selectedPreset=ref(''),customCurrency=ref(false),logoSearch=ref('');
const matchingPresets=computed(()=>{const query=logoSearch.value.trim().toLowerCase();return presets.filter(item=>`${item.name} ${item.id} ${item.category}`.toLowerCase().includes(query));});

const empty=()=>({categoryKey:'other',autoRenew:false,isTrial:false,trialEndsOn:'',reminderDays:'' as string|number,name:'',amount:'',currency:'CNY',cycle:'monthly',nextPaymentDate:'',platformUrl:'',cancelUrl:'',notes:'',status:'active',removeLogo:false});
const form=ref(empty());
const lifetime=computed(()=>form.value.cycle==='lifetime');
const currencies=computed(()=>{const options=[{value:'CNY',label:'CNY · 人民币'},{value:'USD',label:'USD · 美元'},{value:'HKD',label:'HKD · 港币'},{value:'EUR',label:'EUR · 欧元'},{value:'JPY',label:'JPY · 日元'},{value:'GBP',label:'GBP · 英镑'},{value:'TWD',label:'TWD · 新台币'}];if(!options.some(option=>option.value===form.value.currency))options.push({value:form.value.currency,label:form.value.currency});options.push({value:'other',label:'其他币种…'});return options;});
const {askConfirm}=useConfirm(),{showToast}=useToast();let initial='',generation=0,handledEditRequest='',listSequence=0,resettingFilters=false;
const monthlyTotals=computed(()=>totals.value.map(({currency,amountCents})=>`${currency} ${(amountCents/100).toFixed(2)}`).join(' / '));
const logoUrl=(item:Item)=>apiUrl(`subscriptions/${item.id}/logo?v=${item.logoVersion}`);
async function load(targetPage=page.value,append=false){
 const current=++listSequence,familyId=props.familyId;loading.value=true;error.value='';
 const params=new URLSearchParams({familyId,page:String(targetPage),pageSize:String(pageSize),status:filter.value,categoryKey:category.value,q:search.value});
 try{type SubscriptionPage=PageResult<Item>&{monthlyTotals:Array<{currency:string;amountCents:number}>};
 const result=await readListPage<Item,SubscriptionPage>(n=>{const query=new URLSearchParams(params);query.set('page',String(n));return request<SubscriptionPage>(`subscriptions?${query}`);},targetPage,items.value,item=>item.id,append);
  if(current===listSequence&&familyId===props.familyId){items.value=result.items;total.value=result.total;page.value=result.page;totals.value=result.monthlyTotals;}
 }catch(e){if(current===listSequence)error.value=e instanceof Error?e.message:'读取订阅失败';}finally{if(current===listSequence)loading.value=false;}
}
function resetList(){items.value=[];page.value=1;total.value=0;void load(1);}

function clearPreview(){if(preview.value)URL.revokeObjectURL(preview.value);preview.value='';file.value=null;selectedPreset.value='';}
function edit(item:Item|null){logoSearch.value='';customCurrency.value=false;editing.value=item;form.value=item?{categoryKey:item.categoryKey||'other',autoRenew:Boolean(item.autoRenew),isTrial:Boolean(item.isTrial),trialEndsOn:item.trialEndsOn||'',reminderDays:item.reminderDays??'',name:item.name,amount:(item.amountCents/100).toFixed(2),currency:item.currency,cycle:item.cycle,nextPaymentDate:item.nextPaymentDate||'',platformUrl:item.platformUrl,cancelUrl:item.cancelUrl,notes:item.notes,status:item.status,removeLogo:false}:empty();clearPreview();error.value='';initial=JSON.stringify(form.value);open.value=true;}
async function close(){if(busy.value||logoLoading.value)return;if((JSON.stringify(form.value)!==initial||file.value)&&!await askConfirm({title:'放弃修改？',message:'尚未保存的订阅信息和 Logo 将丢失。',confirmText:'放弃修改'}))return;open.value=false;clearPreview();error.value='';}
function chooseLogo(event:Event){
 const input=event.target as HTMLInputElement,selected=input.files?.[0];if(!selected)return;
 if(!['image/png','image/jpeg'].includes(selected.type)||selected.size>2*1024**2){error.value='请选择 2 MB 以内的 PNG 或 JPEG 图片';input.value='';return;}
 clearPreview();file.value=selected;preview.value=URL.createObjectURL(selected);form.value.removeLogo=false;error.value='';input.value='';
}
function selectCurrency(value:string){customCurrency.value=value==='other';if(!customCurrency.value)form.value.currency=value;}
async function choosePreset(preset:typeof presets[number]){
 if(busy.value||logoLoading.value)return;logoLoading.value=true;error.value='';
 const current=generation,previous=presets.find(item=>item.id===selectedPreset.value);
 try{
  const response=await fetch(preset.logo);if(!response.ok)throw new Error('内置 Logo 读取失败，请重试');
  const blob=await response.blob();if(current!==generation||!open.value)return;clearPreview();file.value=new File([blob],preset.id+'.png',{type:'image/png'});preview.value=URL.createObjectURL(file.value);selectedPreset.value=preset.id;form.value.removeLogo=false;
  if(form.value.categoryKey==='other'){const categories:Record<string,string>={AI:'ai',VPN:'vpn',影视:'entertainment',影音:'entertainment',视频:'entertainment',音乐:'entertainment',购物:'shopping',健身:'fitness',教育:'learning',学习:'learning',网盘:'cloud',云服务:'cloud',工具:'software'};form.value.categoryKey=categories[preset.category]||'other';}
  if(!form.value.name||form.value.name===previous?.name)form.value.name=preset.name;
  if(!form.value.platformUrl||form.value.platformUrl===previous?.platformUrl)form.value.platformUrl=preset.platformUrl;
  if(logoPicker.value)logoPicker.value.open=false;
 }catch(e){if(current===generation)error.value=e instanceof Error?e.message:'内置 Logo 读取失败';}finally{logoLoading.value=false;}
}
async function save(){if(busy.value||logoLoading.value)return;busy.value=true;error.value='';const familyId=props.familyId,current=generation;
 try{const result=await request<Item>(editing.value?`subscriptions/${editing.value.id}`:'subscriptions',{method:editing.value?'PATCH':'POST',body:JSON.stringify({...form.value,autoRenew:!lifetime.value&&form.value.autoRenew,isTrial:!lifetime.value&&form.value.isTrial,nextPaymentDate:lifetime.value?null:form.value.isTrial?form.value.trialEndsOn:form.value.nextPaymentDate,trialEndsOn:!lifetime.value&&form.value.isTrial?form.value.trialEndsOn:null,reminderDays:lifetime.value||form.value.reminderDays===''?null:Number(form.value.reminderDays),familyId,version:editing.value?.version})});if(current!==generation)return;
  // Keep the saved identity if Logo upload fails, so retry edits instead of creating a duplicate.
  editing.value=result;initial=JSON.stringify(form.value);
  if(file.value){const updated=await request<Item>(`subscriptions/${result.id}/logo?version=${result.version}`,{method:'POST',headers:{'content-type':file.value.type},body:file.value});if(current!==generation)return;editing.value=updated;clearPreview();}
  open.value=false;clearPreview();await reload();emit('changed');showToast('订阅已保存');
 }catch(e){if(current===generation)error.value=e instanceof Error?e.message:'保存订阅失败';}finally{busy.value=false;}}
async function action(item:Item,kind:'renew'|'delete'){if(busy.value)return;
 if(!await askConfirm(subscriptionConfirmation(item,kind)))return;
 busy.value=true;error.value='';const current=generation;
 try{await request(`subscriptions/${item.id}${kind==='renew'?'/renew':''}`,{method:kind==='renew'?'POST':'DELETE',body:JSON.stringify({version:item.version})});if(current!==generation)return;await reload();emit('changed');showToast(kind==='renew'?'续费与付款已记录':'订阅已删除');}catch(e){if(current===generation)error.value=e instanceof Error?e.message:'操作失败';}finally{busy.value=false;}}
watch(()=>props.familyId,()=>{
 generation++;listSequence++;handledEditRequest='';editLoadingId.value='';items.value=[];totals.value=[];open.value=false;editing.value=null;clearPreview();
 resettingFilters=true;filter.value='active';category.value='all';search.value='';resettingFilters=false;resetList();
},{immediate:true,flush:'sync'});
watch([filter,category],()=>{if(!resettingFilters)resetList();},{flush:'sync'});
watch(()=>props.createRequested,requested=>{if(!requested)return;if(props.canManage)edit(null);emit('createHandled');},{immediate:true});
watch([()=>props.editRequested,items,loading,()=>props.canManage,open,busy,logoLoading,editLoadingId],async()=>{
 const id=props.editRequested||'';
 if(!id){handledEditRequest='';return;}
 if(id===handledEditRequest||loading.value||open.value||busy.value||logoLoading.value||editLoadingId.value||!props.canManage)return;
 const familyId=props.familyId,current=generation;
 let item=items.value.find(row=>row.id===id);handledEditRequest=id;
 if(!item){
  editLoadingId.value=id;
  try{item=await request<Item>(`subscriptions/${encodeURIComponent(id)}`);}
  catch(e){if(current===generation)error.value=e instanceof Error?e.message:'读取订阅失败';}
  finally{if(current===generation)editLoadingId.value='';}
 }
 if(current!==generation||props.editRequested!==id||item?.familyId!==familyId)return;
 edit(item);emit('editHandled');
},{immediate:true});
async function reload(){await load();await insights.value?.refresh?.();}
defineExpose({refresh:async()=>{await load(1);await insights.value?.refresh?.();}});
onBeforeUnmount(()=>{generation++;listSequence++;clearPreview();});
</script>
<template>
 <section class="subscriptions-page" aria-label="订阅与会员管理">
  <header class="subscription-heading">
   <p class="subscription-total" title="按付费周期折算，各币种分别统计"><span>月均费用</span><strong>{{monthlyTotals||'—'}}</strong></p>
   <div class="subscription-toolbar"><RouterLink class="secondary-action" to="/expenses"><BarChart3 :size="16"/>费用统计</RouterLink><button v-if="canManage" class="primary-button subscription-create" type="button" :disabled="busy" @click="edit(null)"><Plus :size="16"/>新增订阅</button><FormSelect v-model="filter" :disabled="busy" aria-label="订阅状态" :options="[{value:'active',label:'使用中'},{value:'cancelled',label:'已取消'},{value:'all',label:'全部'}]"/></div>
  </header>
  <SubscriptionInsights ref="insights" :family-id="familyId" :can-manage="canManage" @category="category=$event" @changed="load();emit('changed')"/>
  <div class="subscription-filters"><FormSelect v-model="category" aria-label="订阅分类筛选" :options="[{value:'all',label:'全部分类'},...subscriptionCategories]"/><label class="subscription-search"><Search :size="15"/><input v-model="search" type="search" aria-label="搜索订阅" placeholder="搜索名称或备注" @keydown.enter.prevent="resetList"/><button type="button" @click="resetList">搜索</button></label></div>
  <p v-if="error&&!open" class="form-error" role="alert">{{error}} <button type="button" class="secondary-action" @click="load()">刷新</button></p>
  <p v-if="!canManage" class="muted">你可以查看订阅；修改信息请联系家庭管理员。</p>
  <p v-if="loading&&!items.length" class="subscription-empty" role="status">正在读取订阅…</p>
  <div v-else-if="items.length" class="subscription-list"><SubscriptionCard v-for="item in items" :key="item.id" :item="item" detailed :can-manage="canManage" :busy="busy" @record="insights?.record($event)" @history="insights?.showHistory($event)" @edit="edit" @renew="action($event,'renew')" @delete="action($event,'delete')" /></div><div v-else-if="!error" class="subscription-empty" role="status">
   <p>{{filter==='cancelled'?'暂无已取消的订阅':'暂无订阅记录'}}</p>
   <button v-if="filter==='cancelled'" type="button" class="secondary-action" @click="filter='active'">查看使用中的订阅</button>
   <button v-else-if="canManage" type="button" class="secondary-action" :disabled="busy" @click="edit(null)">新增订阅</button>
  </div>
  <ListPagination :error="error" label="订阅分页" :page="page" :total="total" :page-size="pageSize" :pending="loading||busy" @update:page="next=>load(next,next===page+1)" />
  <ModalFrame :open="open" :busy="busy||logoLoading" :title="editing?'编辑订阅':'新增订阅或会员'" description="记下费用和续费日期，提前留意每次扣费" panel-class="stock-form-modal subscription-modal" @close="close">
   <form class="subscription-form stock-modal-form" @submit.prevent="save">
    <div class="subscription-form-content stock-modal-content">
     <p v-if="error" class="form-error" role="alert">{{error}}</p>
     <label class="field"><span>订阅名称 <em>*</em></span><input v-model.trim="form.name" aria-label="订阅名称" required maxlength="80" placeholder="例如：腾讯视频、百度网盘" :disabled="busy"/></label>
     <div class="subscription-fields"><div class="field"><span>分类</span><FormSelect v-model="form.categoryKey" :options="[...subscriptionCategories]" aria-label="订阅分类" :disabled="busy"/></div><label v-if="!lifetime" class="field"><span>提前提醒（天）</span><input v-model="form.reminderDays" aria-label="订阅提前提醒天数" type="number" min="0" max="365" step="1" placeholder="跟随全局设置" :disabled="busy"/><small class="muted">0 表示到期当天起提醒；留空沿用全局设置，使用已配置的 ntfy 等推送。</small><RouterLink v-if="canConfigurePush" to="/me/push" target="_blank" rel="noopener noreferrer" class="subscription-push-link">配置推送通道</RouterLink></label></div>
     <div v-if="!lifetime" class="subscription-flags"><label><input v-model="form.autoRenew" type="checkbox" :disabled="busy"/>平台已开启自动续费</label><label><input v-model="form.isTrial" type="checkbox" :disabled="busy"/>当前为免费试用</label><small>这里只记录平台状态，不会替你开启、关闭续费或自动扣款。</small></div>
     <div class="subscription-fields subscription-billing"><label class="field"><span>{{lifetime?'买断价格':form.isTrial?'试用后每期费用':'每期费用'}} <em>*</em></span><input v-model="form.amount" aria-label="每期费用" required inputmode="decimal" pattern="[0-9]{1,9}(\.[0-9]{1,2})?" placeholder="0.00" :disabled="busy"/></label><div class="field"><span>币种</span><FormSelect :model-value="customCurrency?'other':form.currency" aria-label="订阅币种" :display-label="customCurrency ? '其他' : form.currency" :options="currencies" :disabled="busy" @update:model-value="selectCurrency"/><input v-if="customCurrency" v-model.trim="form.currency" class="subscription-custom-currency" aria-label="自定义币种" required pattern="[A-Za-z]{3}" maxlength="3" placeholder="三位币种代码，例如 AUD" :disabled="busy"/></div></div>
     <div class="subscription-fields subscription-schedule"><div class="field"><span>付费周期</span><FormSelect v-model="form.cycle" aria-label="付费周期" :disabled="busy" :options="Object.entries(cycles).map(([value,label])=>({value,label}))"/></div><div v-if="!lifetime" class="field"><span>{{form.isTrial?'试用结束 / 首次付费':'下次付费日期'}} <em>*</em></span><DateField v-if="form.isTrial" v-model="form.trialEndsOn" aria-label="试用结束日期" :disabled="busy"/><DateField v-else v-model="form.nextPaymentDate" aria-label="下次付费日期" :disabled="busy"/></div></div>
     <p v-if="lifetime" class="muted">买断 / 终身服务无需续费，不参与续费提醒、月均费用和未来付款预测。保存后可通过“记录 / 补录付款”登记购买日期与实付金额，计入实际支出。</p>
     <section class="subscription-identity" aria-label="订阅 Logo">
      <div class="subscription-logo-field">
       <span class="subscription-logo-preview"><img v-if="preview||(editing?.hasLogo&&!form.removeLogo)" :src="preview||(editing?logoUrl(editing):'')" alt="Logo 预览"/><ImagePlus v-else :size="23"/></span>
       <div class="subscription-logo-copy"><strong>订阅 Logo <small>可选</small></strong><span>选择常用服务，或上传自己的图片</span></div>
       <label class="secondary-action subscription-upload" :class="{disabled:busy||logoLoading}"><ImagePlus :size="14"/>上传图片<input class="subscription-file-input" type="file" accept="image/png,image/jpeg" aria-label="上传订阅 Logo" :disabled="busy||logoLoading" @change="chooseLogo"/></label>
      </div>
      <details ref="logoPicker" class="subscription-logo-presets">
       <summary tabindex="0">内置常用 Logo <span>{{selectedPreset?'已选择 '+presets.find(item=>item.id===selectedPreset)?.name:`${presets.length} 个服务`}}</span></summary>
       <label class="subscription-preset-search"><Search :size="14" aria-hidden="true"/><input v-model="logoSearch" type="search" aria-label="搜索内置 Logo" placeholder="搜索名称或类别，如：网盘" maxlength="80"/></label>
       <div class="subscription-preset-grid" role="group" aria-label="选择内置订阅 Logo">
        <button v-for="preset in matchingPresets" :key="preset.id" type="button" :aria-label="`选择 ${preset.name} Logo`" :aria-pressed="selectedPreset===preset.id" :disabled="busy||logoLoading" @click="choosePreset(preset)"><img :src="preset.logo" alt="" loading="lazy" decoding="async"/><span>{{preset.name}}</span><Check v-if="selectedPreset===preset.id" class="preset-check" :size="12"/></button>
       </div>
       <p v-if="!matchingPresets.length" class="subscription-preset-empty" role="status">没有匹配的 Logo，也可以上传自己的图片。</p>
      </details>
      <p class="subscription-logo-hint">PNG / JPEG · 最大 2 MB · 最长边 4096 像素</p>
      <label v-if="editing?.hasLogo&&!file" class="subscription-checkbox"><input v-model="form.removeLogo" type="checkbox" :disabled="busy"/>移除已有 Logo</label>
     </section>
     <details class="subscription-extra" :open="Boolean(editing)">
      <summary tabindex="0">更多信息 <span>网址、备注与状态</span></summary>
      <div class="subscription-extra-fields">
       <label class="field"><span>使用平台网址</span><input v-model.trim="form.platformUrl" aria-label="使用平台网址" type="url" maxlength="2048" placeholder="https://" :disabled="busy"/></label>
       <label class="field"><span>退订网址</span><input v-model.trim="form.cancelUrl" aria-label="退订网址" type="url" maxlength="2048" placeholder="https://" :disabled="busy"/></label>
       <label class="field"><span>备注</span><textarea v-model="form.notes" aria-label="订阅备注" maxlength="2000" rows="2" placeholder="例如：家庭共享、自动续费方式" :disabled="busy"/></label>
       <div class="field"><span>状态</span><FormSelect v-model="form.status" aria-label="订阅编辑状态" :disabled="busy" :options="[{value:'active',label:'使用中'},{value:'cancelled',label:'已取消（停止提醒）'}]"/></div>
       <p class="muted">“已取消”仅记录状态，退订仍需前往对应平台操作。</p>
      </div>
     </details>
    </div>
    <footer class="subscription-form-actions modal-footer"><button class="secondary-action cancel-button" type="button" :disabled="busy||logoLoading" @click="close">取消</button><button class="primary-button" type="submit" :disabled="busy||logoLoading||(!lifetime&&!(form.isTrial?form.trialEndsOn:form.nextPaymentDate))">{{busy?'正在保存…':'保存订阅'}}</button></footer>
   </form>
  </ModalFrame>
 </section>
</template>
<style scoped>
.subscriptions-page{min-width:0}
.subscription-push-link{color:var(--green);font-size:12px}.subscription-filters{display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:12px}.subscription-filters>.form-select{width:175px;height:var(--filter-control-height)}.subscription-filters :deep(.form-select-trigger){height:var(--filter-control-height);min-height:var(--filter-control-height);box-sizing:border-box}.subscription-search{display:flex;align-items:center;gap:6px;flex:1;min-width:160px;box-sizing:border-box;height:var(--filter-control-height);background:var(--surface);border:1px solid var(--line);border-radius:8px;padding:0 9px;color:var(--muted)}.subscription-search input{width:100%;min-width:0;border:0;outline:0;padding:9px 0;background:transparent;font-size:13px;color:var(--text)}.subscription-search button{border:0;background:transparent;color:var(--green);font-size:12px;white-space:nowrap}.subscription-flags{display:grid;gap:10px;padding:12px;border:1px dashed var(--line);border-radius:8px}.subscription-flags label{display:flex;align-items:center;gap:7px;font-size:13px}.subscription-flags input{accent-color:var(--green)}.subscription-flags small{font-size:11px;color:var(--muted);line-height:1.6}

.subscription-heading{display:flex;justify-content:space-between;align-items:center;gap:12px;margin-bottom:8px;min-width:0}
.subscription-heading button{flex-shrink:0;display:flex;align-items:center;gap:6px}
.subscription-total{display:flex;flex-wrap:wrap;align-items:baseline;gap:4px 8px;flex:1;min-width:0;margin:0;font-size:14px;line-height:1.6}.subscription-total>span{font-size:12px;color:var(--muted);white-space:nowrap}.subscription-total>strong{min-width:0;font-size:14px;font-weight:600;overflow-wrap:anywhere}.muted{font-size:12px;line-height:1.6;color:var(--muted);margin:4px 0}
.subscription-toolbar{display:flex;align-items:center;gap:8px;flex:none}.subscription-toolbar>.form-select{width:112px;height:var(--filter-control-height)}
.subscription-toolbar :is(.secondary-action,.primary-button){display:inline-flex;align-items:center;justify-content:center;box-sizing:border-box;height:var(--filter-control-height);min-height:var(--filter-control-height)}
.subscription-toolbar :deep(.form-select-trigger){box-sizing:border-box;height:var(--filter-control-height);min-height:var(--filter-control-height)}

.subscription-list{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(100%,350px),1fr));gap:14px}
.subscription-empty{background:var(--surface);border:1px dashed var(--line);border-radius:12px;padding:36px 16px;text-align:center;color:var(--muted);font-size:13px}
.subscription-form-content{display:grid;gap:16px;align-content:start}
.subscription-fields{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}
.subscription-logo-field{display:flex;gap:12px;align-items:center;min-width:0}
.subscription-checkbox{display:flex;gap:8px;align-items:center;font-size:12px}
.subscription-form-actions{justify-content:flex-end;gap:8px}
@media(max-width:760px){.subscription-heading .subscription-create{display:none}}
@media(max-width:600px){.subscription-heading{gap:10px}
.subscription-total{font-size:13px}
.subscription-fields{gap:10px}
}

.subscription-identity{min-width:0;border:1px solid var(--line);border-radius:12px;background:var(--surface-soft);padding:14px}
.subscription-logo-preview{display:grid;place-items:center;flex-shrink:0;width:48px;height:48px;border:1px solid var(--line);border-radius:12px;background:var(--surface);color:var(--muted);overflow:hidden}
.subscription-logo-preview img{width:36px;height:36px;object-fit:contain}
.subscription-logo-copy{display:grid;gap:5px;min-width:0;flex:1}
.subscription-logo-copy strong{font-size:13px;font-weight:600}
.subscription-logo-copy small{margin-left:4px;color:var(--muted);font-size:var(--type-caption);font-weight:400}
.subscription-logo-copy>span{color:var(--muted);font-size:var(--type-caption);line-height:1.5}
.subscription-upload{position:relative;display:inline-flex;align-items:center;justify-content:center;gap:5px;flex-shrink:0;min-height:34px;border-radius:8px;padding:0 10px;font-size:12px;cursor:pointer;background:var(--surface)}
.subscription-upload:focus-within{outline:2px solid var(--green);outline-offset:2px}
.subscription-upload.disabled{opacity:.6;cursor:default}
.subscription-file-input{position:absolute;width:1px;height:1px;opacity:0;clip-path:inset(50%);overflow:hidden}
.subscription-logo-hint{margin:9px 0 0;color:var(--muted);font-size:var(--type-caption);line-height:1.6}
.subscription-logo-presets{margin-top:12px;border-top:1px solid var(--line);padding-top:9px}
.subscription-logo-presets summary,.subscription-extra summary{cursor:pointer;color:var(--text);font-size:12px;font-weight:600;line-height:1.6}
.subscription-logo-presets summary>span,.subscription-extra summary>span{margin-left:7px;color:var(--muted);font-size:var(--type-caption);font-weight:400}
.subscription-preset-search{display:flex;align-items:center;gap:7px;border:1px solid var(--line);border-radius:8px;background:var(--surface);padding:0 10px;margin-top:10px;color:var(--muted)}
.subscription-preset-search:focus-within{border-color:#88aa96;box-shadow:0 0 0 3px rgb(47 107 79 / 8%)}
.subscription-preset-search input{flex:1;min-width:0;width:100%;height:36px;border:0;outline:0;background:transparent;color:var(--text);font:inherit;font-size:13px}
.subscription-preset-empty{margin:12px 0 2px;color:var(--muted);font-size:12px;line-height:1.6}
.subscription-preset-grid{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:6px;margin-top:10px;max-height:222px;overflow-y:auto;overscroll-behavior:contain;scrollbar-width:thin;padding:2px;align-content:start}
.subscription-preset-grid button{position:relative;display:grid;justify-items:center;gap:6px;min-width:0;border:1px solid var(--line);border-radius:9px;background:var(--surface);padding:9px 3px;color:var(--text);font-size:var(--type-caption);line-height:1.3}
.subscription-preset-grid button[aria-pressed=true]{border-color:var(--green);background:var(--green-soft);color:var(--green)}
.subscription-preset-grid button:hover:not(:disabled){border-color:#88aa96}
.subscription-preset-grid img{width:28px;height:28px;object-fit:contain;border-radius:6px}.preset-check{position:absolute;right:4px;top:4px;color:var(--green)}
.subscription-checkbox{margin-top:10px}
.subscription-checkbox input{accent-color:var(--green);width:15px;height:15px;flex-shrink:0}
.subscription-form-content>.field>span,.subscription-fields>.field>span,.subscription-extra-fields>.field>span{font-size:12px;font-weight:600}
.subscription-fields{align-items:start}
.subscription-billing{grid-template-columns:minmax(0,1.15fr) minmax(0,1fr)}
.subscription-form-content :deep(.form-select-trigger),.subscription-form-content :deep(.date-field-trigger){height:38px;border-color:var(--line);border-radius:8px;font-size:14px}
.subscription-extra{border-top:1px solid var(--line);padding-top:12px}
.subscription-extra-fields{display:grid;gap:14px;margin-top:14px}
.subscription-extra-fields textarea{min-height:76px}
.subscription-custom-currency{margin-top:8px;text-transform:uppercase}
@media(max-width:760px){
 .subscription-form-content{gap:14px}
.subscription-identity{padding:12px}
.subscription-logo-field{gap:9px}
.subscription-logo-preview{width:42px;height:42px;border-radius:10px}
.subscription-logo-preview img{width:32px;height:32px}
.subscription-logo-copy>span{display:none}
.subscription-upload{min-height:36px;padding-inline:9px}
.subscription-logo-hint{font-size:var(--type-caption)}
 .subscription-preset-grid{grid-template-columns:repeat(4,minmax(0,1fr));max-height:214px}
.subscription-preset-search input{height:40px}
.subscription-preset-grid button{min-height:64px;font-size:var(--type-caption)}
.subscription-fields{gap:10px}
.subscription-form-content :deep(.form-select-trigger),.subscription-form-content :deep(.date-field-trigger){height:40px;font-size:14px}
 .subscription-form-content>.field>span,.subscription-fields>.field>span,.subscription-extra-fields>.field>span{font-size:12px}
 .subscription-logo-presets summary,.subscription-extra summary{padding-block:3px}
.subscription-logo-presets summary>span,.subscription-extra summary>span{font-size:var(--type-caption)}
}
@media(max-width:359px){.subscription-schedule{grid-template-columns:minmax(0,1fr)}}
</style>
