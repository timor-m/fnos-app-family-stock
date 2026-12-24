<script setup lang="ts">
import {computed,onBeforeUnmount,ref,shallowRef,watch} from 'vue';
import {BarChart3,ChevronRight,ReceiptText,Trash2} from '@lucide/vue';
import {subscriptionCategories,subscriptionCategoryLabel,type SubscriptionPayment,type SubscriptionStatistics} from '../../../shared/subscriptions';
import {request} from '../utils/api';
import {useConfirm} from '../composables/useConfirm';
import {useToast} from '../composables/useToast';
import ModalFrame from './form/ModalFrame.vue';
import FormSelect from './form/FormSelect.vue';
import DateField from './form/DateField.vue';
import ListPagination from './ListPagination.vue';
import type {PageResult,Subscription} from '../types/api';
const props=defineProps<{familyId:string;canManage:boolean}>();
const emit=defineEmits<{changed:[];category:[value:string]}>();
const today=()=>new Date().toLocaleDateString('en-CA',{timeZone:'Asia/Shanghai'});
const year=ref(Number(today().slice(0,4))),currency=ref(''),mode=ref<'budget'|'actual'|'forecast'>('budget');
const stats=shallowRef<SubscriptionStatistics|null>(null),loading=ref(false),error=ref(''),detail=ref(''),forecastMonth=ref(''),forecastCategory=ref('');
const ledgerOpen=ref(false),ledger=shallowRef<PageResult<SubscriptionPayment>>({items:[],total:0,page:1,pageSize:10}),ledgerLoading=ref(false),ledgerError=ref(''),ledgerSubscription=ref(''),ledgerCategory=ref(''),ledgerMonth=ref('');
const paymentItem=shallowRef<Subscription|null>(null),paymentBusy=ref(false),paymentError=ref('');
const paid=ref({amount:'',currency:'CNY',paidAt:today(),notes:'',requestId:'',advance:false});
const {askConfirm}=useConfirm(),{showToast}=useToast();let generation=0,statsSequence=0,ledgerSequence=0;
const money=(value:number)=>(value/100).toFixed(2);
const field=computed(()=>mode.value==='budget'?'monthlyBudgetCents':mode.value==='actual'?'actualCents':'forecastCents');
const title=computed(()=>mode.value==='budget'?'月均预算':mode.value==='actual'?`${year.value} 年已记录支出`:`${year.value} 年未来预计付款`);
const entries=computed(()=>!stats.value?[]:mode.value==='budget'?stats.value.categories:mode.value==='actual'?stats.value.actualCategories:stats.value.forecastCategories);
const sum=computed(()=>!stats.value?0:mode.value==='budget'?stats.value.monthlyBudgetCents:mode.value==='actual'?stats.value.actualTotalCents:stats.value.forecastTotalCents);
const centerMoney=computed(()=>sum.value>=100000000?(sum.value/1000000).toFixed(1)+'万':money(sum.value));
const months=computed(()=>mode.value==='actual'?stats.value?.monthlyActual||[]:stats.value?.monthlyForecast||[]);
const maxMonth=computed(()=>Math.max(1,...months.value.map(row=>row.amountCents)));
const colors=['#5b7163','#6d8aa3','#9683a5','#c09a68','#a97a83','#7d9b96','#8b9578','#7d8fb0','#b08f71','#8c8c89'];
const color=(key:string)=>colors[Math.max(0,subscriptionCategories.findIndex(item=>item.value===key))];
const arcs=computed(()=>{let start=0;return entries.value.map(row=>{const size=sum.value?row.amountCents/sum.value:0,result={...row,start,size};start+=size;return result;});});
const services=computed(()=>stats.value?.services.filter(row=>row.categoryKey===detail.value&&row[field.value]>0).sort((a,b)=>b[field.value]-a[field.value])||[]);
const categoryTotal=computed(()=>services.value.reduce((sum,row)=>sum+row[field.value],0));
const forecastRows=computed(()=>stats.value?.forecast.filter(row=>(!forecastMonth.value||row.paymentDate.startsWith(forecastMonth.value))&&(!forecastCategory.value||row.categoryKey===forecastCategory.value))||[]);
const detailMonths=computed(()=>{const category=stats.value?.categoryMonths?.find(row=>row.categoryKey===detail.value);return (mode.value==='actual'?category?.actual:category?.forecast)?.map((amountCents,index)=>({month:`${year.value}-${String(index+1).padStart(2,'0')}`,amountCents}))||[];});
const maxDetailMonth=computed(()=>Math.max(1,...detailMonths.value.map(row=>row.amountCents)));
function changePeriod(){stats.value=null;detail.value='';forecastMonth.value='';void load();}
const currencyOptions=computed(()=>(stats.value?.currencies||['CNY']).map(value=>({value,label:value})));
async function load(){
 const sequence=++statsSequence,current=generation;loading.value=true;error.value='';
 try{const params=new URLSearchParams({familyId:props.familyId,year:String(year.value)});if(currency.value)params.set('currency',currency.value);const result=await request<SubscriptionStatistics>(`subscriptions/statistics?${params}`);if(current!==generation||sequence!==statsSequence)return;if(!result||!Array.isArray(result.monthlyActual))throw new Error('读取订阅统计失败');stats.value=result;currency.value=result.currency;}
 catch(e){if(current===generation&&sequence===statsSequence)error.value=e instanceof Error?e.message:'读取订阅统计失败';}
 finally{if(current===generation&&sequence===statsSequence)loading.value=false;}
}
function selectCategory(key:string){detail.value=key;forecastMonth.value='';emit('category',key);}
async function loadLedger(page=1){
 const sequence=++ledgerSequence,current=generation;ledgerLoading.value=true;ledgerError.value='';
 try{const params=new URLSearchParams({familyId:props.familyId,page:String(page),pageSize:'10',year:String(year.value)});if(currency.value)params.set('currency',currency.value);if(ledgerSubscription.value)params.set('subscriptionId',ledgerSubscription.value);if(ledgerCategory.value)params.set('categoryKey',ledgerCategory.value);if(ledgerMonth.value)params.set('month',ledgerMonth.value);
 const result=await request<PageResult<SubscriptionPayment>>(`subscriptions/payments?${params}`);if(current===generation&&sequence===ledgerSequence)ledger.value=result;
 }catch(e){if(current===generation&&sequence===ledgerSequence)ledgerError.value=e instanceof Error?e.message:'读取付款记录失败';}
 finally{if(current===generation&&sequence===ledgerSequence)ledgerLoading.value=false;}
}
function showHistory(item?:Subscription,category='',month=''){ledgerSubscription.value=item?.id||'';ledgerCategory.value=category;ledgerMonth.value=month;ledger.value={items:[],total:0,page:1,pageSize:10};ledgerOpen.value=true;void loadLedger();}
function chooseMonth(month:string,category=''){if(mode.value==='actual')showHistory(undefined,category,month);else{forecastCategory.value=category;detail.value='';forecastMonth.value=month;}}
function record(item:Subscription){if(!props.canManage)return;paymentItem.value=item;paymentError.value='';paid.value={amount:money(item.amountCents),currency:item.currency,paidAt:today(),notes:'',requestId:'payment_'+Array.from(crypto.getRandomValues(new Uint32Array(4))).join('-'),advance:false};}
async function closePayment(){if(paymentBusy.value)return;if(!await askConfirm({title:'放弃本次付款登记？',message:'尚未保存的付款信息会丢失。',confirmText:'放弃登记'}))return;paymentItem.value=null;}
async function savePayment(){
 if(!paymentItem.value||paymentBusy.value)return;paymentBusy.value=true;paymentError.value='';const current=generation,item=paymentItem.value;
 try{await request(`subscriptions/${item.id}/${paid.value.advance?'renew':'payments'}`,{method:'POST',body:JSON.stringify({...paid.value,version:item.version})});if(current!==generation)return;paymentItem.value=null;year.value=Number(paid.value.paidAt.slice(0,4));currency.value=paid.value.currency.toUpperCase();mode.value='actual';stats.value=null;await load();if(ledgerOpen.value)await loadLedger();emit('changed');showToast('付款已记录');}
 catch(e){if(current===generation)paymentError.value=e instanceof Error?e.message:'登记失败';}
 finally{paymentBusy.value=false;}
}
async function removePayment(item:SubscriptionPayment){
 if(paymentBusy.value||!props.canManage)return;if(!await askConfirm({title:'删除这笔付款记录？',message:`${item.subscriptionName} · ${item.currency} ${money(item.amountCents)} · ${item.paidAt}。仅删除本地记账，不退款，也不修改续费日期。`,confirmText:'删除记录',danger:true}))return;
 const current=generation;paymentBusy.value=true;
 try{await request(`subscription-payments/${item.id}`,{method:'DELETE'});if(current!==generation)return;await loadLedger(ledger.value.page);await load();emit('changed');}catch(e){if(current===generation)ledgerError.value=e instanceof Error?e.message:'删除失败';}finally{paymentBusy.value=false;}
}
watch(()=>props.familyId,()=>{generation++;stats.value=null;currency.value='';detail.value='';forecastMonth.value='';ledgerOpen.value=false;paymentItem.value=null;void load();},{immediate:true});
onBeforeUnmount(()=>{generation++;statsSequence++;ledgerSequence++;});
defineExpose({refresh:load,record,showHistory});
</script>

<template>
 <details class="subscription-insights" open>
  <summary><BarChart3 :size="17"/>费用分析<span>预算 · 已付 · 预测</span></summary>
  <div class="insight-content">
   <div class="insight-controls">
    <div class="insight-tabs" role="tablist" aria-label="订阅费用统计"><button v-for="(label,key) in {budget:'月均预算',actual:'已记录支出',forecast:'未来预计'}" :key="key" type="button" role="tab" :aria-selected="mode===key" @click="mode=key as typeof mode">{{label}}</button></div>
    <div class="insight-period"><label v-if="mode!=='budget'">年份<input v-model.number="year" type="number" min="1900" max="9997" aria-label="统计年份" @change="changePeriod"/></label><FormSelect :model-value="currency" :options="currencyOptions" aria-label="统计币种" @update:model-value="currency=$event;changePeriod()"/></div>
   </div>
   <p v-if="error" class="form-error" role="alert">{{error}} <button type="button" @click="load">重试</button></p>
   <p v-else-if="loading&&!stats" role="status">正在读取费用…</p>
   <template v-if="stats">
    <p class="insight-explanation">{{mode==='budget'?'按当前价格和周期折算，试用订阅采用试用后的价格；不同币种分别统计。':mode==='actual'?'仅统计手动登记或确认续费产生的付款，不会从旧订阅推算历史支出。':'按当前价格、周期及继续订阅估算；非自动续费的试用不计入，不会自动扣款。'}}</p>
    <div class="insight-chart">
     <div class="cost-donut">
      <svg viewBox="0 0 100 100" :aria-label="`${title} ${currency} ${money(sum)}`"><circle cx="50" cy="50" r="38" fill="none" stroke="var(--line)" stroke-width="14"/><circle v-for="arc in arcs" :key="arc.categoryKey" cx="50" cy="50" r="38" fill="none" :stroke="color(arc.categoryKey)" stroke-width="14" :stroke-dasharray="`${arc.size*2*Math.PI*38} ${2*Math.PI*38}`" :stroke-dashoffset="-arc.start*2*Math.PI*38" transform="rotate(-90 50 50)" role="button" tabindex="0" :aria-label="`${subscriptionCategoryLabel(arc.categoryKey)} ${money(arc.amountCents)}，查看分类明细`" @click="selectCategory(arc.categoryKey)" @keydown.enter="selectCategory(arc.categoryKey)" @keydown.space.prevent="selectCategory(arc.categoryKey)"/><text x="50" y="46" text-anchor="middle" class="donut-currency">{{currency}}</text><text x="50" y="57" text-anchor="middle" class="donut-money">{{centerMoney}}</text></svg>
      <span>{{title}}</span>
     </div>
     <div class="cost-legend"><button v-for="entry in entries" :key="entry.categoryKey" type="button" @click="selectCategory(entry.categoryKey)"><i :style="{background:color(entry.categoryKey)}"/><span>{{subscriptionCategoryLabel(entry.categoryKey)}}</span><strong>{{money(entry.amountCents)}}</strong><small>{{sum?Math.round(entry.amountCents/sum*100):0}}%</small><ChevronRight :size="13"/></button><p v-if="!entries.length" class="muted">{{mode==='actual'?'还没有付款记录，可从订阅卡片登记或补录。':'当前没有可统计的费用。'}}</p></div>
    </div>
    <div v-if="mode!=='budget'" class="cost-months" :aria-label="mode==='actual'?'月度已记录支出':'月度预计付款'"><button v-for="entry in months" :key="entry.month" type="button" :disabled="!entry.amountCents" :aria-label="`${entry.month} ${currency} ${money(entry.amountCents)}，查看明细`" @click="chooseMonth(entry.month)"><small class="month-amount">{{entry.amountCents?money(entry.amountCents):''}}</small><span class="column-track"><i :style="{height:(entry.amountCents?Math.max(3,entry.amountCents/maxMonth*100):0)+'%'}"/></span><small>{{Number(entry.month.slice(5))}}月</small></button></div>
    <button type="button" class="insight-history-link" @click="showHistory()"><ReceiptText :size="15"/>查看 {{year}} 年付款记录<ChevronRight :size="14"/></button>
   </template>
  </div>
 </details>
 <ModalFrame :open="Boolean(detail)" :title="`${subscriptionCategoryLabel(detail)} · ${title}`" panel-class="subscription-billing-dialog" @close="detail=''">
  <div class="billing-dialog-content"><p class="billing-total">{{currency}} {{money(categoryTotal)}}</p><div v-for="entry in services" :key="`${entry.subscriptionId}-${entry.name}`" class="service-breakdown"><div><strong>{{entry.name}}</strong><span>{{currency}} {{money(entry[field])}}</span></div><span class="breakdown-track"><i :style="{width:(categoryTotal?entry[field]/categoryTotal*100:0)+'%',background:color(detail)}"/></span></div><p v-if="!services.length" class="muted">没有相关费用。</p><div v-if="mode!=='budget'" class="cost-months" aria-label="分类月度费用"><button v-for="entry in detailMonths" :key="entry.month" type="button" :disabled="!entry.amountCents" :aria-label="`${entry.month} ${subscriptionCategoryLabel(detail)} ${currency} ${money(entry.amountCents)}`" @click="chooseMonth(entry.month,detail)"><small class="month-amount">{{entry.amountCents?money(entry.amountCents):''}}</small><span class="column-track"><i :style="{height:(entry.amountCents?Math.max(3,entry.amountCents/maxDetailMonth*100):0)+'%'}"/></span><small>{{Number(entry.month.slice(5))}}月</small></button></div><button v-if="mode==='actual'" type="button" class="secondary-action" @click="showHistory(undefined,detail);detail=''">查看该分类付款记录</button><p class="muted">选择分类后，订阅列表也会按该分类筛选。</p></div>
 </ModalFrame>
 <ModalFrame :open="Boolean(forecastMonth)" :title="`${forecastMonth} · 预计付款`" panel-class="subscription-billing-dialog" @close="forecastMonth=''">
  <div class="billing-dialog-content"><p class="muted">这是继续订阅的费用预估，并非已经发生的扣款。</p><div v-for="(entry,index) in forecastRows" :key="`${entry.subscriptionId}-${index}`" class="payment-row"><div><strong>{{entry.name}}</strong><small>{{entry.paymentDate}} · {{entry.autoRenew?'自动续费':'手动续费'}}</small></div><span>{{currency}} {{money(entry.amountCents)}}</span></div></div>
 </ModalFrame>
 <ModalFrame :open="ledgerOpen" title="付款记录" :busy="paymentBusy" panel-class="subscription-billing-dialog" @close="ledgerOpen=false">
  <div class="billing-dialog-content"><p class="muted">{{year}} 年 · {{currency||'全部币种'}}{{ledgerMonth?' · '+ledgerMonth:''}} · {{ledger.total}} 笔；只记录明确登记的付款，删除订阅后历史账目仍保留。</p><p v-if="ledgerError" class="form-error" role="alert">{{ledgerError}}</p><p v-if="ledgerLoading&&!ledger.items.length" role="status">正在读取…</p><p v-else-if="!ledger.items.length&&!ledgerError" class="muted">还没有付款记录。</p><div v-for="entry in ledger.items" :key="entry.id" class="payment-row"><div><strong>{{entry.subscriptionName}}</strong><small>{{entry.paidAt}} · {{subscriptionCategoryLabel(entry.categoryKey)}} · {{entry.source==='renewal'?'续费登记':'补录'}}</small><small v-if="entry.notes">{{entry.notes}}</small></div><span>{{entry.currency}} {{money(entry.amountCents)}}</span><button v-if="canManage" type="button" class="icon-button danger-button" :disabled="paymentBusy" :aria-label="`删除 ${entry.subscriptionName} 的付款记录`" @click="removePayment(entry)"><Trash2 :size="15"/></button></div><ListPagination label="付款记录分页" :page="ledger.page" :total="ledger.total" :page-size="10" :pending="ledgerLoading||paymentBusy" :error="ledgerError" @update:page="loadLedger"/></div>
 </ModalFrame>
 <ModalFrame :open="Boolean(paymentItem)" title="记录付款" :busy="paymentBusy" panel-class="subscription-billing-dialog" @close="closePayment">
  <form class="billing-dialog-content" @submit.prevent="savePayment"><strong>{{paymentItem?.name}}</strong><p v-if="paymentError" class="form-error" role="alert">{{paymentError}}</p><div class="billing-form-pair"><label class="field"><span>实际付款金额</span><input v-model.trim="paid.amount" aria-label="实际付款金额" required inputmode="decimal" pattern="[0-9]{1,9}(\.[0-9]{1,2})?" :disabled="paymentBusy"/></label><label class="field"><span>币种</span><input v-model.trim="paid.currency" aria-label="付款币种" required minlength="3" maxlength="3" pattern="[A-Za-z]{3}" :disabled="paymentBusy"/></label></div><div class="field"><span>实际付款日期</span><DateField v-model="paid.paidAt" aria-label="实际付款日期"/></div><label class="field"><span>备注</span><input v-model.trim="paid.notes" aria-label="付款备注" maxlength="500" :disabled="paymentBusy"/></label><label v-if="paymentItem?.status==='active'&&paymentItem.cycle!=='lifetime'" class="billing-check"><input v-model="paid.advance" type="checkbox" :disabled="paymentBusy"/>同时确认续费，推进下次付费日期{{paymentItem?.isTrial?'并结束试用':''}}</label><p class="muted">{{paymentItem?.cycle==='lifetime'?'买断付款按实际购买日期计入支出，不产生续费计划。':'不勾选时只补录账目，不改变下次付费日期。'}}本操作不会实际支付或扣款。</p><footer class="modal-footer"><button type="button" class="secondary-action" :disabled="paymentBusy" @click="closePayment">取消</button><button type="submit" class="primary-button" :disabled="paymentBusy||!paid.paidAt">{{paymentBusy?'正在保存…':'记录付款'}}</button></footer></form>
 </ModalFrame>
</template>

<style scoped>
.subscription-insights{border:1px solid var(--line);border-radius:16px;background:var(--surface);margin:28px 0}.subscription-insights>summary{display:flex;align-items:center;gap:8px;cursor:pointer;padding:18px 20px;font-size:13px;font-weight:600}.subscription-insights>summary>span{margin-left:auto;font-size:11px;color:var(--muted);font-weight:400}.insight-content{padding:0 20px 20px}.insight-controls{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap}.insight-tabs{display:flex;gap:4px;padding:3px;background:color-mix(in srgb,var(--line) 55%,var(--surface));border-radius:8px}.insight-tabs button{padding:7px 10px;background:none;border:0;border-radius:6px;font-size:12px;color:var(--muted);cursor:pointer}.insight-tabs button[aria-selected=true]{background:var(--surface);color:var(--green);box-shadow:0 1px 3px #0001}.insight-period{display:flex;gap:8px;align-items:center}.insight-period>label{display:flex;align-items:center;gap:5px;color:var(--muted);font-size:12px}.insight-period input{width:82px;min-height:34px;padding:4px 7px}.insight-period>.form-select{width:84px}.insight-explanation,.muted{font-size:12px;line-height:1.6;color:var(--muted)}.insight-explanation{margin:10px 0}.insight-chart{display:grid;grid-template-columns:180px minmax(0,1fr);align-items:center;gap:32px}.cost-donut{display:grid;justify-items:center;gap:5px;font-size:12px;color:var(--muted)}.cost-donut svg{width:170px;height:170px;overflow:visible}.cost-donut circle[role=button]{cursor:pointer;transition:stroke-width .15s}.cost-donut circle[role=button]:is(:hover,:focus){stroke-width:18;outline:none}.donut-currency{font-size:7px;fill:var(--muted)}.donut-money{font-size:10px;font-weight:600;fill:var(--text)}.cost-legend{display:grid;gap:3px}.cost-legend button{display:flex;align-items:center;gap:10px;min-width:0;padding:10px;border:0;border-radius:6px;background:none;text-align:left;font-size:12px;cursor:pointer;color:var(--text)}.cost-legend button:hover{background:var(--surface-soft)}.cost-legend i{width:9px;height:9px;border-radius:50%;flex-shrink:0}.cost-legend button>span{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.cost-legend strong{min-width:64px;text-align:right;font-variant-numeric:tabular-nums;font-weight:500;white-space:nowrap}.cost-legend small{width:34px;text-align:right;color:var(--muted);font-variant-numeric:tabular-nums}.cost-months{display:grid;grid-template-columns:repeat(12,minmax(0,1fr));gap:5px;border-top:1px dashed var(--line);margin-top:16px;padding-top:16px}.cost-months button{min-width:0;padding:0;border:0;background:transparent;color:var(--muted);font-size:11px;cursor:pointer;display:grid;grid-template-rows:16px 100px 18px;gap:5px}.cost-months button:disabled{cursor:default}.column-track{display:flex;height:100px;align-items:flex-end;background:var(--surface-soft);border-radius:4px;overflow:hidden}.column-track i{width:100%;background:var(--green);border-radius:4px 4px 0 0}.month-amount{font-size:10px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.insight-history-link{display:flex;align-items:center;gap:5px;margin:16px 0 0;padding:4px 0;background:none;border:0;color:var(--green);font-size:12px;cursor:pointer}.billing-dialog-content{display:grid;gap:14px;padding:0 20px 20px;overflow:auto;max-height:70dvh;min-width:0}.billing-total{font-size:22px;font-weight:600;margin:0;color:var(--text)}.service-breakdown>div{display:flex;justify-content:space-between;gap:10px;font-size:13px}.service-breakdown strong{font-weight:500}.breakdown-track{display:block;height:7px;background:var(--surface-soft);margin-top:8px;border-radius:6px;overflow:hidden}.breakdown-track i{display:block;height:100%}.payment-row{display:flex;align-items:center;gap:10px;border-bottom:1px dashed var(--line);padding:10px 0;font-size:13px;min-width:0}.payment-row>div{display:grid;gap:5px;flex:1;min-width:0}.payment-row strong{font-size:13px;font-weight:500;overflow-wrap:anywhere}.payment-row small{font-size:11px;color:var(--muted);overflow-wrap:anywhere}.payment-row>span{white-space:nowrap;font-variant-numeric:tabular-nums}.billing-form-pair{display:grid;grid-template-columns:2fr 1fr;gap:12px}.billing-check{display:flex;gap:8px;align-items:center;font-size:12px}.billing-check input{accent-color:var(--green)}
@media(max-width:600px){.insight-content{padding:0 12px 12px}.insight-chart{grid-template-columns:104px minmax(0,1fr);gap:8px}.cost-donut svg{width:102px;height:102px}.cost-legend strong{min-width:56px}.cost-donut>span{font-size:10px}.cost-legend button{font-size:11px;padding:7px 2px;gap:5px}.cost-legend small{width:25px}.cost-legend button>svg{display:none}.insight-tabs{width:100%;justify-content:space-between}.insight-tabs button{flex:1;padding-inline:6px}.insight-period{margin-left:auto}.month-amount{visibility:hidden}.cost-months button{grid-template-rows:0 80px 18px}.column-track{height:80px}.billing-dialog-content{padding:0 14px 16px}.subscription-insights>summary{padding-inline:12px}}
</style>
<style>.subscription-billing-dialog{width:min(580px,calc(100vw - 28px))}</style>
