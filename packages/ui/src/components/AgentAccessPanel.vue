<script setup lang="ts">
import { onMounted, onBeforeUnmount, ref, watch } from 'vue';
import { RouterLink, useRoute } from 'vue-router';
import { Plus, Trash2, Copy, RefreshCw, Bot } from '@lucide/vue';
import {readListPage} from '../utils/list-loading';
import { request } from '../utils/api';
import { copyTextToClipboard } from '../utils/clipboard';
import { useConfirm } from '../composables/useConfirm';
import { useUnsavedChanges } from '../composables/useUnsavedChanges';
import PageSkeleton from './PageSkeleton.vue';
import ModalFrame from './form/ModalFrame.vue';
import {subscriptionCategoryLabel} from '../../../shared/subscriptions';
import FormSelect from './form/FormSelect.vue';
import ListPagination from './ListPagination.vue';
const props=defineProps<{families:Array<{id:string;name:string}>;selectedFamilyId:string}>();
const scopeNames:Record<string,string>={'inventory:read':'查询库存','history:read':'查询流水','inventory:propose':'提出入库及库存变更','subscription:read':'查询订阅与会员','subscription:propose':'提出订阅变更'};
const statusNames:Record<string,string>={pending:'待确认',unavailable:'授权已失效、权限已变化或接入已停用',expired:'已过期',completed:'已完成',rejected:'已拒绝',conflict:'数据已变动，请重新提出'};
type Operation={operationId:string;status:string;agentName:string;familyId:string;summary:Record<string,any>;expiresAt:string;result:Record<string,any>|null};
type Grant={id:string;name:string;familyName:string;scopes:string[];tokenHint:string;expiresAt:string;revokedAt:string|null;lastUsedAt:string|null};
type Connection={enabled:boolean;publicUrl:string;consoleUrl:string;listenMode:string;listenPort:number};
type GrantPagination={total:number;page:number;pageSize:number};
type Settings=Connection & {listener?:{available:boolean;listening:boolean;host:string|null;port:number|null;error:string};canManage:boolean;grants:Grant[];grantPagination:GrantPagination;operations:Operation[];operationPagination:GrantPagination};
const state=ref<Settings>(),loading=ref(true),busy=ref(false),message=ref(''),editorMessage=ref('');
const grantsLoading=ref(false),grantsError=ref(''),operationsLoading=ref(false),operationsError=ref('');
const grantRetryPage=ref(1),operationRetryPage=ref(1);let grantSequence=0,operationSequence=0,settingsSequence=0;
const connection=ref<Connection>({enabled:false,publicUrl:'',consoleUrl:'',listenMode:'local',listenPort:3335}),editor=ref<{name:string;familyId:string;days:string;history:boolean;write:boolean;subscriptionRead:boolean;subscriptionWrite:boolean}|null>(null);
const issued=ref<{token:string;expiresAt:string}|null>(null),route=useRoute();
const {askConfirm}=useConfirm();
const {markSaved}=useUnsavedChanges(()=>({connection:connection.value,editor:editor.value}),busy);
let baseline='';
function connectionFrom(value:Settings):Connection{return {enabled:value.enabled,publicUrl:value.publicUrl,consoleUrl:value.consoleUrl||new URL(import.meta.env.BASE_URL,window.location.origin).toString().replace(/\/$/,''),listenMode:value.listenMode||'local',listenPort:value.listenPort||3335};}
function useLocalAddress(){connection.value.publicUrl=`http://127.0.0.1:${connection.value.listenPort}/mcp`;}
async function load(resetConnection=true){
 const sequence=++settingsSequence;grantSequence++;operationSequence++;loading.value=!state.value;grantsLoading.value=true;operationsLoading.value=true;grantsError.value='';operationsError.value='';
 try {
  const params=new URLSearchParams({grantsPage:String(state.value?.grantPagination.page||1),grantsPageSize:'10',operationsPage:String(state.value?.operationPagination.page||1),operationsPageSize:'10'});
  if(!state.value&&typeof route.query.operation==='string')params.set('operationId',route.query.operation);
  const result=await request<Settings>(`agent/settings?${params}`);
  if(sequence!==settingsSequence)return;
  const [grants,operations]=await Promise.all([
   readListPage<Grant,GrantPagination&{items:Grant[]}>(n=>n===result.grantPagination.page?Promise.resolve({...result.grantPagination,items:result.grants}):request(`agent/grants?page=${n}&pageSize=10`),result.grantPagination.page,[],item=>item.id),
   readListPage<Operation,GrantPagination&{items:Operation[]}>(n=>n===result.operationPagination.page?Promise.resolve({...result.operationPagination,items:result.operations}):request(`agent/operations?page=${n}&pageSize=10`),result.operationPagination.page,[],item=>item.operationId)
  ]);
  if(sequence!==settingsSequence)return;state.value={...result,grants:grants.items,operations:operations.items};
  if(resetConnection){connection.value=connectionFrom(result);markSaved();}
 }catch(e){if(sequence===settingsSequence)message.value=e instanceof Error?e.message:'加载失败';}
 finally{if(sequence===settingsSequence){loading.value=false;grantsLoading.value=false;operationsLoading.value=false;}}
}
async function loadGrantPage(page:number,append=false){
 const sequence=++grantSequence;grantRetryPage.value=page;grantsLoading.value=true;grantsError.value='';
 try{
  const result=await readListPage<Grant,GrantPagination&{items:Grant[]}>(n=>request(`agent/grants?page=${n}&pageSize=10`),page,state.value?.grants||[],item=>item.id,append);
  if(sequence!==grantSequence||!state.value)return;
  state.value.grants=result.items;state.value.grantPagination={total:result.total,page:result.page,pageSize:result.pageSize};
 }catch(e){if(sequence===grantSequence)grantsError.value=e instanceof Error?e.message:'授权列表加载失败';}
 finally{if(sequence===grantSequence)grantsLoading.value=false;}
}
async function loadOperationPage(page:number,operationId?:string,append=false){
 const sequence=++operationSequence;operationRetryPage.value=page;operationsLoading.value=true;operationsError.value='';
 const params=new URLSearchParams({page:String(page),pageSize:'10'});if(operationId)params.set('operationId',operationId);let locating=Boolean(operationId);
 try{
  const result=await readListPage<Operation,GrantPagination&{items:Operation[]}>(n=>{const query=new URLSearchParams(params);query.set('page',String(n));if(!locating)query.delete('operationId');locating=false;return request(`agent/operations?${query}`);},page,state.value?.operations||[],item=>item.operationId,append);
  if(sequence!==operationSequence||!state.value)return;
  state.value.operations=result.items;state.value.operationPagination={total:result.total,page:result.page,pageSize:result.pageSize};
 }catch(e){if(sequence===operationSequence)operationsError.value=e instanceof Error?e.message:'操作记录加载失败';}
 finally{if(sequence===operationSequence)operationsLoading.value=false;}
}
async function refresh(){if(state.value&&JSON.stringify(connection.value)!==JSON.stringify(connectionFrom(state.value))&&!await askConfirm({title:'放弃未保存的接入设置？',message:'刷新会恢复已保存的配置。',confirmText:'刷新',danger:true}))return;await load();}
function openEditor(){editor.value={name:'',familyId:props.selectedFamilyId||props.families[0]?.id||'',days:'30',history:false,write:false,subscriptionRead:false,subscriptionWrite:false};baseline=JSON.stringify(editor.value);editorMessage.value='';}
async function closeEditor(){if(busy.value)return;if(JSON.stringify(editor.value)!==baseline&&!await askConfirm({title:'放弃未保存的授权？',message:'填写的内容将不会保存。',confirmText:'放弃',danger:true}))return;editor.value=null;}
async function action(run:()=>Promise<void>,inEditor=false){if(busy.value)return;busy.value=true;if(inEditor)editorMessage.value='';else message.value='';try{await run();}catch(e){const text=e instanceof Error?e.message:'操作失败';if(inEditor)editorMessage.value=text;else message.value=text;}finally{busy.value=false;}}
async function saveConnection(){await action(async()=>{await request('agent/settings',{method:'PUT',body:JSON.stringify(connection.value)});await load();message.value='MCP 接入配置已保存';});}
async function createGrant(){if(!editor.value)return;const draft=editor.value;await action(async()=>{const scopes=['inventory:read',...(draft.history?['history:read']:[]),...(draft.write?['inventory:propose']:[]),...(draft.subscriptionRead||draft.subscriptionWrite?['subscription:read']:[]),...(draft.subscriptionWrite?['subscription:propose']:[])];issued.value=await request('agent/grants',{method:'POST',body:JSON.stringify({name:draft.name,familyId:draft.familyId,days:Number(draft.days),scopes})});editor.value=null;await load(false);},true);}
async function revoke(grant:Grant){if(!await askConfirm({title:`撤销「${grant.name}」？`,message:'此 Token 将立即失效，未执行的操作也不能再确认。',confirmText:'撤销授权',danger:true}))return;await action(async()=>{await request(`agent/grants/${grant.id}`,{method:'DELETE'});await load(false);message.value='授权已撤销';});}
function readable(op:Operation){const s=op.summary;if(s.resourceType==='subscription')return `${s.displayName||s.after?.name||'订阅'} · ${subscriptionActions[s.action]||'订阅变更'}`;return !s.operationType?`${s.displayName||s.name} · 入库 ${s.quantity} ${s.unit} · ${s.locationName||s.locationId}`:`${s.displayName||'物品'} · ${({consume:'消耗',discard:'丢弃',transfer:'移动'} as Record<string,string>)[s.operationType]} ${s.quantity} ${s.unit||''} · ${s.locationName||''} · ${s.beforeQuantity} → ${s.afterQuantity}${s.toLocationName?' · 移至 '+s.toLocationName:''}${s.reason?' · '+s.reason:''}`;}

const subscriptionActions:Record<string,string>={create:'新增订阅',update:'编辑订阅',renew:'登记续费',cancel:'取消订阅'};
const subscriptionFields=[['categoryKey','分类'],['autoRenew','自动续费'],['isTrial','免费试用'],['trialEndsOn','试用结束日期'],['reminderDays','提前提醒'],['name','订阅名称'],['amountCents','每期费用'],['cycle','付费周期'],['nextPaymentDate','下次付费日期'],['platformUrl','使用平台网址'],['cancelUrl','退订网址'],['notes','备注'],['status','状态']];
function subscriptionValue(value:Record<string,any>,key:string):string{
 if(value.cycle==='lifetime'&&['autoRenew','isTrial','trialEndsOn','reminderDays','nextPaymentDate'].includes(key))return '不适用（买断 / 终身）';
 if(key==='categoryKey')return subscriptionCategoryLabel(value.categoryKey);
 if(key==='autoRenew'||key==='isTrial')return value[key]?'是':'否';
 if(key==='reminderDays')return value[key]==null?'跟随全局设置':`提前 ${value[key]} 天`;
 if(key==='amountCents')return Number.isFinite(value.amountCents)?`${value.currency||''} ${(value.amountCents/100).toFixed(2)}`.trim():'未填写';
 if(key==='cycle')return ({weekly:'每周',monthly:'每月',quarterly:'每季度',yearly:'每年',lifetime:'买断 / 终身'} as Record<string,string>)[value.cycle]||'未填写';
 if(key==='status')return ({active:'使用中',cancelled:'已取消'} as Record<string,string>)[value.status]||'未填写';
 return String(value[key]||'未填写');
}
function subscriptionRows(op:Operation){return subscriptionFields.map(([key,label])=>({key,label,before:op.summary.before?subscriptionValue(op.summary.before,key):null,after:subscriptionValue(op.summary.after||{},key)}));}
function subscriptionNotice(op:Operation){return op.summary.action==='renew'?'将按当前价格和确认当天记录一笔已付费用，推进下次付费日期；试用会转为付费状态，不会实际扣款。':op.summary.action==='cancel'?'仅取消家藏中的订阅记录和提醒，不会替你在服务商退订。':'';}
async function decide(op:Operation,approve:boolean){
 const subscription=op.summary.resourceType==='subscription';
 const summary=subscription?`${readable(op)}；${subscriptionValue(op.summary.after||{},'amountCents')} / ${subscriptionValue(op.summary.after||{},'cycle')}；下次付费：${subscriptionValue(op.summary.after||{},'nextPaymentDate')}。${subscriptionNotice(op)}`:readable(op);
 if(approve&&!await askConfirm({title:subscription?'确认执行订阅变更？':'确认执行库存变更？',message:summary,confirmText:'确认执行',danger:subscription&&op.summary.action==='cancel'}))return;
 await action(async()=>{const result=await request<Operation>(`agent/operations/${op.operationId}`,{method:'POST',body:JSON.stringify({approve})});await load(false);message.value=statusNames[result.status]||result.status;});
}
async function copy(value:string){message.value=await copyTextToClipboard(value)?'已复制':'复制失败，请手动复制';}
function time(value:string|null){return value?new Date(value).toLocaleString('zh-CN'):'尚未使用';}
function active(grant:Grant){return !grant.revokedAt&&Date.parse(grant.expiresAt)>Date.now();}
onMounted(()=>load());
watch(()=>route.query.operation,id=>{if(state.value&&typeof id==='string')void loadOperationPage(1,id);});
onBeforeUnmount(()=>{grantSequence++;operationSequence++;settingsSequence++;});
</script>
<template>
 <div class="agent-access">
  <PageSkeleton v-if="loading" />
  <template v-else-if="state">
   <section class="agent-band"><header><Bot :size="21"/><div><h2>Agent 接入</h2><p>通过 MCP 查询库存、订阅，或提出需要确认的变更。</p></div><button type="button" class="icon-button" aria-label="刷新 Agent 接入状态" :disabled="busy" @click="refresh"><RefreshCw :size="18"/></button></header>
    <p class="agent-hint">使用支持 Streamable HTTP 和 Bearer Token 的客户端。Token 绑定当前用户与指定家庭；客户端及其模型服务可能获得授权范围内的数据。库存及订阅变更都需在家藏中确认。</p>
    <form v-if="state.canManage" @submit.prevent="saveConnection"><fieldset :disabled="busy"><label class="agent-check"><input v-model="connection.enabled" type="checkbox"/>启用 MCP 接入</label><label class="field"><span>MCP 接入地址</span><input v-model.trim="connection.publicUrl" placeholder="http://设备局域网IP:3335/mcp" maxlength="500"/><small>外部 Agent 使用独立端口，统一网关地址需要飞牛登录。HTTP 仅用于可信局域网，公网需 HTTPS 代理。</small></label><template v-if="state.listener?.available"><div class="listener-fields"><label class="field"><span>访问范围</span><FormSelect v-model="connection.listenMode" :options="[{value:'local',label:'仅本机'},{value:'lan',label:'允许局域网访问'}]" aria-label="MCP 访问范围"/></label><label class="field"><span>独立端口</span><input v-model.number="connection.listenPort" type="number" min="1024" max="65535" required/></label></div><button v-if="connection.listenMode==='local'" class="secondary-action" type="button" @click="useLocalAddress">使用同机地址</button><small>独立入口只提供 MCP，不开放管理页面或确认接口。{{state.listener.listening?`已监听 ${state.listener.host}:${state.listener.port}`:'当前未监听'}}{{state.listener.error?' · '+state.listener.error:''}}</small></template><label class="field"><span>家藏确认页面地址</span><input v-model.trim="connection.consoleUrl" maxlength="500" required/><small>使用应用页面入口打开待确认操作；飞牛部署时仍需登录，与 MCP 独立地址分开。</small></label><button class="primary-button" type="submit">{{busy?'正在保存':'保存接入设置'}}</button></fieldset></form>
    <p v-else class="agent-hint">MCP 接入{{state.enabled?'已启用':'未启用，请联系设备管理员'}}。</p>
    <button v-if="state.publicUrl" type="button" class="secondary-action" @click="copy(state!.publicUrl)"><Copy :size="15"/>复制 MCP 地址</button>
   </section>
   <section class="agent-band"><header><div><h2>我的授权</h2><p>Token 仅在创建时展示，请妥善保存。</p></div><button class="secondary-action" type="button" :disabled="busy" @click="openEditor"><Plus :size="16"/>新增授权</button></header>
    <p v-if="grantsError" role="alert" class="agent-message">{{grantsError}} <button type="button" class="secondary-action" :disabled="grantsLoading" @click="loadGrantPage(grantRetryPage)">重试</button></p>
    <div v-if="!state.grants.length" class="empty-state compact"><Bot :size="28"/><strong>尚未创建授权</strong><span>创建后将 Token 配置到你的 Agent 客户端</span></div>
    <article v-for="grant in state.grants" :key="grant.id" class="agent-row"><div><strong>{{grant.name}}</strong><span>{{grant.familyName}} · {{grant.scopes.map(s=>scopeNames[s]).join('、')}}</span><small>尾号 {{grant.tokenHint}} · {{grant.revokedAt?'已撤销':active(grant)?'有效':'已到期'}} · 到期 {{time(grant.expiresAt)}}</small><small>最近调用：{{time(grant.lastUsedAt)}}</small></div><button v-if="active(grant)" class="icon-button" type="button" :aria-label="`撤销授权 ${grant.name}`" :disabled="busy" @click="revoke(grant)"><Trash2 :size="17"/></button></article>
    <ListPagination :error="grantsError" label="授权分页" :page="state.grantPagination.page" :total="state.grantPagination.total" :page-size="state.grantPagination.pageSize" :pending="busy||grantsLoading" @update:page="next=>loadGrantPage(next,next===state!.grantPagination.page+1)"/>
   </section>
   <section class="agent-band"><header><div><h2>待确认与执行结果</h2><p>仅展示你授权的 Agent 所提出的操作</p></div></header>
    <p v-if="operationsError" role="alert" class="agent-message">{{operationsError}} <button type="button" class="secondary-action" :disabled="operationsLoading" @click="loadOperationPage(operationRetryPage)">重试</button></p>
    <div v-if="!state.operations.length" class="empty-state compact"><strong>暂无待处理操作</strong></div>
    <article v-for="op in state.operations" :key="op.operationId" class="operation-row" :class="{'operation-selected':route.query.operation===op.operationId}">
     <strong>{{readable(op)}}</strong><small>{{op.agentName}} · {{statusNames[op.status]||op.status}} · 有效至 {{time(op.expiresAt)}}</small>
     <template v-if="op.summary.resourceType==='subscription'">
      <dl class="subscription-summary"><div v-for="row in subscriptionRows(op)" :key="row.key"><dt>{{row.label}}</dt><dd><template v-if="row.before!==null && row.before!==row.after"><span class="operation-before">{{row.before}}</span><span aria-label="改为"> → </span></template><strong>{{row.after}}</strong></dd></div></dl>
      <p v-if="subscriptionNotice(op)" class="operation-note">{{subscriptionNotice(op)}}</p>
     </template>
     <div v-if="op.status==='pending'" class="operation-actions"><button class="secondary-action" type="button" :disabled="busy" @click="decide(op,false)">拒绝</button><button class="primary-button" type="button" :disabled="busy" @click="decide(op,true)">确认执行</button></div>
     <p v-if="op.result && op.summary.resourceType==='subscription'" class="subscription-result">订阅：{{op.result.name||op.summary.displayName}} · {{subscriptionValue(op.result,'amountCents')}} / {{subscriptionValue(op.result,'cycle')}} · 下次付费：{{subscriptionValue(op.result,'nextPaymentDate')}} · {{subscriptionValue(op.result,'status')}}</p>
     <p v-else-if="op.result">{{op.result.currentQuantity!==undefined?`执行后剩余：${op.result.currentQuantity}`:'已入库'}} · 批次 {{op.result.batchId}}</p>
    </article>
    <ListPagination :error="operationsError" label="Agent 操作分页" :page="state.operationPagination.page" :total="state.operationPagination.total" :page-size="state.operationPagination.pageSize" :pending="busy||operationsLoading" @update:page="next=>loadOperationPage(next,undefined,next===state!.operationPagination.page+1)"/>
   </section>
   <RouterLink class="agent-log-entry" to="/me/agent/logs"><span><strong>调用记录</strong><small>查看调用状态、耗时，按连接和操作筛选</small></span><span aria-hidden="true">›</span></RouterLink>
  </template>
  <p v-if="message" role="status" class="agent-message">{{message}}</p><button v-if="!loading&&!state" type="button" class="secondary-action" @click="refresh">重新加载</button>
  <ModalFrame panel-class="settings-dialog" :open="!!editor" title="新增 Agent 授权" :busy="busy" @close="closeEditor"><form v-if="editor" class="agent-form" @submit.prevent="createGrant"><fieldset :disabled="busy"><label class="field"><span>连接名称</span><input v-model.trim="editor.name" required maxlength="80" placeholder="例如：飞书家庭助手"/></label><label class="field"><span>授权家庭</span><FormSelect v-model="editor.familyId" :options="families.map(f=>({value:f.id,label:f.name}))" aria-label="授权家庭"/></label><label class="field"><span>有效期</span><FormSelect v-model="editor.days" :options="[{value:'7',label:'7 天'},{value:'30',label:'30 天'},{value:'90',label:'90 天'}]" aria-label="授权有效期"/></label><p>默认仅允许查询实物库存；订阅权限独立选择，旧授权不会自动扩权。</p><label class="agent-check"><input v-model="editor.history" type="checkbox"/>允许查询库存流水</label><label class="agent-check"><input v-model="editor.write" type="checkbox"/>允许提出入库及库存变更（需确认）</label><label class="agent-check"><input v-model="editor.subscriptionRead" type="checkbox" aria-label="允许查询订阅与会员" @change="!editor.subscriptionRead && (editor.subscriptionWrite=false)"/>允许查询订阅与会员</label><label class="agent-check"><input v-model="editor.subscriptionWrite" type="checkbox" aria-label="允许提出订阅变更" @change="editor.subscriptionWrite && (editor.subscriptionRead=true)"/>允许提出订阅变更（需确认）</label><small>将 Token 交给客户端即授权其访问上述家庭数据，不要在群聊中分享。</small><p v-if="editorMessage" role="alert">{{editorMessage}}</p><button class="primary-button" type="submit">{{busy?'正在创建':'创建并保存授权'}}</button></fieldset></form></ModalFrame>
  <ModalFrame panel-class="settings-dialog" :open="!!issued" title="授权已创建" @close="issued=null"><div v-if="issued" class="agent-form"><p>Token 仅显示这一次，请复制保存。关闭后无法再次查看。</p><textarea class="issued-token" readonly aria-label="新建的授权 Token" :value="issued.token"/><small>到期：{{time(issued.expiresAt)}}</small><button class="primary-button" type="button" @click="copy(issued.token)"><Copy :size="16"/>复制 Token</button><p>客户端请求头：Authorization: Bearer &lt;Token&gt;</p><p v-if="message" role="status">{{message}}</p></div></ModalFrame>
 </div>
</template>
<style scoped>
.subscription-summary{display:grid;gap:8px;margin:4px 0;min-width:0}.subscription-summary>div{display:grid;grid-template-columns:100px minmax(0,1fr);gap:10px}.subscription-summary dt{color:var(--muted);font-size:12px}.subscription-summary dd{margin:0;font-size:13px;line-height:1.6;white-space:pre-wrap;overflow-wrap:anywhere}.subscription-summary dd strong{font-size:13px;font-weight:500}.operation-before{color:var(--muted)}.operation-note{color:var(--muted)}
.agent-log-entry{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:16px 0;border-top:1px solid var(--line);color:var(--text);text-decoration:none;}.agent-log-entry>span:first-child{display:grid;gap:5px;}.agent-log-entry strong{font-size:14px;}.agent-log-entry>span:last-child{font-size:24px;color:var(--muted);}
.listener-fields{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:12px;}
.agent-access,.agent-form,fieldset {display:grid;gap:16px;min-width:0;}fieldset{border:0;padding:0;margin:0;}header{display:flex;align-items:center;gap:10px;margin-bottom:14px;}header>div{flex:1;min-width:0;}header svg{color:var(--green);}h2,p{margin:0;}h2{font-size:16px;}header p,small,.agent-hint{color:var(--muted);font-size:12px;line-height:1.65;}header p{margin-top:4px;}.agent-hint{margin-bottom:14px;}.agent-band form{margin-bottom:14px;}.agent-band form button{justify-self:start;}.agent-check{display:flex;gap:8px;align-items:center;font-size:14px;}.agent-check input{width:18px;height:18px;accent-color:var(--green);flex-shrink:0;}.agent-row{display:flex;gap:12px;align-items:center;padding:12px 0;border-bottom:1px solid var(--line);}.agent-row>div{display:grid;gap:5px;flex:1;min-width:0;}.agent-row strong,.operation-row strong{font-size:14px;}.agent-row span{font-size:13px;color:var(--muted);}.agent-row small,.agent-row span,.operation-row{overflow-wrap:anywhere;}.agent-form{padding:20px;}.agent-form p,.operation-row p,.agent-message{font-size:13px;line-height:1.7;overflow-wrap:anywhere;}.issued-token{width:100%;min-height:100px;border:1px solid var(--line-strong);border-radius:10px;padding:12px;resize:none;background:var(--surface);color:var(--text);font:inherit;overflow-wrap:anywhere;}.operation-row{display:grid;gap:8px;padding:14px 0;border-bottom:1px solid var(--line);}.operation-actions{display:flex;gap:10px;justify-content:flex-end;}.operation-selected{background:var(--green-soft);border-radius:8px;padding:12px;}.field input{height:44px;border-radius:10px;}@media(max-width:760px){.agent-form{padding:16px;}.issued-token{font-size:16px;}}
</style>
