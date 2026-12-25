<script setup lang="ts">
import {computed,onBeforeUnmount,ref,watch,onMounted,useId} from 'vue';
import {Package,Shirt,CreditCard,ChevronRight,FileText} from '@lucide/vue';
import SearchField from './form/SearchField.vue';
import ListPagination from './ListPagination.vue';
import {request} from '../utils/api';
import type {GlobalSearchResults,GlobalSearchSelection} from '../types/api';
const props=defineProps<{familyId:string;familyName?:string;compact?:boolean}>();
const emit=defineEmits<{select:[item:GlobalSearchSelection];create:[name:string]}>()
const recent=defineModel<{queries:string[];names:string[]}>('recent',{default:()=>({queries:[],names:[]})});
const suggestions=computed(()=>recent.value.queries.length>0||recent.value.names.length>0);
const showPanel=computed(()=>expanded.value&&Boolean(query.value.trim()||suggestions.value));
function remember(values:string[],text:string){
 return [text,...values.filter(value=>value!==text)].slice(0,5);
}
function rememberQuery(){
 const text=query.value.trim();
 if(text)recent.value={...recent.value,queries:remember(recent.value.queries,text)};
}
function clearRecent(){
 recent.value={queries:[],names:[]};
 root.value?.querySelector('input')?.focus();
}
function repeat(text:string){
 root.value?.querySelector('input')?.focus();
 query.value=text;
}
function create(){
 const name=query.value.trim();
 if(!props.familyId||!name||name.length>80)return;
 cancelSearch();
 emit('create',name);
}
const query=ref(''),results=ref<GlobalSearchResults|null>(null),pending=ref(false),error=ref('');
const root=ref<HTMLElement|null>(null),expanded=ref(false),resultsId=useId();
let timer:ReturnType<typeof setTimeout>|undefined,controller:AbortController|undefined,sequence=0;
const groups=computed(()=>{
 if(!results.value)return [];
 const data=results.value;
 return [
  {key:'physical' as const,label:'实物',icon:Package,page:data.physical,rows:data.physical.items.flatMap(entry=>entry.kind==='physical'&&'batchId' in entry.item?[{id:entry.item.batchId,name:entry.item.name,detail:[entry.item.brand,entry.item.locationName,entry.item.storagePlaceName].filter(Boolean).join(' · '),selection:{kind:'physical' as const,item:entry.item}}]:[])},
  {key:'subscriptions' as const,label:'订阅',icon:CreditCard,page:data.subscriptions,rows:data.subscriptions.items.map(item=>({id:item.id,name:item.name,detail:`${item.status==='cancelled'?'已取消':'续费日期 '+item.nextPaymentDate}`,selection:{kind:'subscription' as const,item}}))},
  {key:'documents' as const,label:'证照',icon:FileText,page:data.documents||{items:[],total:0,page:1,pageSize:10},rows:(data.documents?.items||[]).map(item=>({id:item.id,name:item.name,detail:item.profileName,selection:{kind:'documents' as const,item}}))},
  {key:'wardrobe' as const,label:'衣物',icon:Shirt,page:data.wardrobe,rows:data.wardrobe.items.map(item=>({id:item.id,name:item.name,detail:[item.profileName,item.brandName,item.size,item.storageNote].filter(Boolean).join(' · '),selection:{kind:'wardrobe' as const,item}}))}
 ];
});
async function load(group?:keyof GlobalSearchResults,page=1){
 if(group&&pending.value)return;
 const seq=++sequence;controller?.abort();controller=new AbortController();pending.value=true;error.value='';
 const params=new URLSearchParams({q:query.value.trim(),familyId:props.familyId});if(group)params.set(group+'Page',String(page));
 try{
  const data=await request<GlobalSearchResults>(`search?${params}`,{signal:controller.signal});
  if(seq!==sequence||!expanded.value)return;
  if(group&&results.value){const old=results.value[group],incoming=data[group];results.value={...results.value,[group]:{...incoming,items:[...old.items,...incoming.items]}};}
  else results.value=data;
 }catch(e){if(seq===sequence&&!controller?.signal.aborted)error.value=e instanceof Error?e.message:'搜索失败，请重试';}
 finally{if(seq===sequence)pending.value=false;}
}
watch([expanded,()=>props.familyId,query],()=>{
 clearTimeout(timer);sequence++;controller?.abort();results.value=null;error.value='';pending.value=false;
 if(expanded.value&&query.value.trim()){pending.value=true;timer=setTimeout(()=>void load(),250);}
},{immediate:true});
function select(item:GlobalSearchSelection){
 recent.value={queries:remember(recent.value.queries,query.value.trim()),names:remember(recent.value.names,item.item.name)};
 expanded.value=false;query.value='';results.value=null;emit('select',item);}
function accountChanged(){recent.value={queries:[],names:[]};expanded.value=false;query.value='';results.value=null;}
function cancelSearch(){
  expanded.value=false;
  query.value='';
  if (document.activeElement instanceof HTMLElement && root.value?.contains(document.activeElement)) {
    document.activeElement.blur();
  }
}
function dismiss(){
 if (props.compact) return cancelSearch();
 root.value?.querySelector<HTMLInputElement>('input')?.focus();expanded.value=false;}
function outside(event:PointerEvent){if(!root.value?.contains(event.target as Node))expanded.value=false;}
function leave(event:FocusEvent){if((props.compact || event.relatedTarget)&&!root.value?.contains(event.relatedTarget as Node))expanded.value=false;}
function firstResult(event:KeyboardEvent){if(event.target instanceof HTMLInputElement){const button=root.value?.querySelector<HTMLButtonElement>('.global-search-result,.recent-terms button,.search-create');if(button){event.preventDefault();button.focus();}}}
watch(()=>props.familyId,()=>{recent.value={queries:[],names:[]};});
onMounted(()=>{window.addEventListener('family-stock-session-changing',accountChanged);document.addEventListener('pointerdown',outside);});
onBeforeUnmount(()=>{sequence++;clearTimeout(timer);controller?.abort();window.removeEventListener('family-stock-session-changing',accountChanged);document.removeEventListener('pointerdown',outside);});
</script>
<template>
 <div ref="root" class="global-search" @focusout="leave" @keydown.esc.stop.prevent="dismiss" @keydown.down="firstResult">
  <SearchField v-model="query" label="搜索全部内容" :placeholder="compact && !expanded ? '搜索' : '搜索全部内容'" :results-id="resultsId" :expanded="showPanel" @keydown.enter="!$event.isComposing && rememberQuery()" @focusin="expanded=true" @update:model-value="expanded=true"/>
  <button v-if="compact" type="button" class="cancel-search" aria-label="取消搜索" @pointerdown.prevent @click="cancelSearch">取消</button>
  <div v-if="showPanel" :id="resultsId" class="global-search-results" role="region" aria-label="全局搜索结果">
   <div v-if="!query.trim()" class="recent-search">
    <header><strong>最近搜索</strong><button type="button" @click="clearRecent">清空记录</button></header>
    <div class="recent-terms"><button v-for="term in recent.queries" :key="term" type="button" :title="term" @click="repeat(term)">{{term}}</button></div>
    <template v-if="recent.names.length">
     <strong>最近查看</strong>
     <button v-for="name in recent.names" :key="name" type="button" class="recent-name" :aria-label="`重新搜索 ${name}`" @click="repeat(name)"><span>{{name}}</span><ChevronRight :size="14"/></button>
    </template>
   </div>
   <template v-else>
   <p class="global-search-scope">{{familyId?`${familyName||'当前家庭'} · 实物、订阅、衣橱与证照`:'个人及家人共享的衣橱与证照'}}</p>
   <p v-if="error" class="form-error" role="alert">{{error}} <button class="secondary-action" type="button" @click="load()">重试</button></p>
   <p v-if="pending&&!results" class="global-search-hint" role="status">正在搜索…</p>
   <template v-else-if="results">
    <div v-if="groups.every(group=>!group.page.total)" class="global-search-hint" role="status">
     没有找到相关内容，试试其他关键词
     <button v-if="familyId && query.trim().length<=80" class="secondary-action search-create" type="button" @click="create">用此名称新增物品</button>
    </div>
    <section v-for="group in groups.filter(group=>group.page.total)" :key="group.key" class="global-search-group" :aria-label="`${group.label}搜索结果`">
     <h3><component :is="group.icon" :size="15"/>{{group.label}}<small>{{group.page.total}} 项</small></h3>
     <button v-for="row in group.rows" :key="row.id" class="global-search-result" type="button" @click="select(row.selection)"><div><strong :title="row.name">{{row.name}}</strong><small :title="row.detail">{{row.detail}}</small></div><ChevronRight :size="16"/></button>
     <ListPagination :page="group.page.page" :page-size="10" :total="group.page.total" :pending="pending" :error="error" :label="`${group.label}搜索结果加载`" @update:page="page=>error?load():load(group.key,page)"/>
    </section>
   </template>
   </template>
  </div>
 </div>
</template>
<style>
.global-search{position:relative;width:min(480px,46vw);min-width:0}.global-search-results{position:absolute;top:calc(100% + 7px);left:0;z-index:10;width:min(560px,calc(100vw - 272px));max-height:min(60dvh,480px);overflow:auto;overscroll-behavior:contain;box-sizing:border-box;padding:6px 12px 10px;border:1px solid var(--line);border-radius:10px;background:var(--surface);box-shadow:0 10px 28px rgb(31 38 32 / 12%)}.global-search-scope{margin:2px 0 6px;font-size:var(--type-caption);line-height:1.6;color:var(--muted)}.global-search-hint{padding:28px 10px;text-align:center;color:var(--muted);font-size:12px;line-height:1.8}.global-search-group+ .global-search-group{margin-top:16px}.global-search-group h3{display:flex;align-items:center;gap:6px;margin:0;padding:8px 0;color:var(--muted);font-size:12px;font-weight:500}.global-search-group h3 small{margin-left:auto;font-size:var(--type-caption)}.global-search-result{display:flex;align-items:center;gap:10px;width:100%;padding:10px 0;border:0;border-top:1px solid var(--line);background:transparent;color:var(--text);text-align:left;cursor:pointer}.global-search-result:hover{color:var(--green)}.global-search-result>div{display:grid;gap:4px;flex:1;min-width:0}.global-search-result strong{font-size:13px;font-weight:550;overflow-wrap:anywhere}.global-search-result small{font-size:var(--type-caption);color:var(--muted);overflow-wrap:anywhere}.global-search-result>svg{flex-shrink:0;color:var(--muted)}
@media(max-width:760px){.global-search{position:static;grid-column:2;width:100%}.global-search-results{left:10px;right:10px;width:auto;max-height:min(55dvh,420px);padding:6px 10px 8px}.global-search-scope{margin:0 0 3px;line-height:14px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.global-search-group+.global-search-group{margin-top:8px}.global-search-group h3{gap:5px;padding:5px 0;font-size:var(--type-caption);line-height:16px}.global-search-group h3>svg{width:13px;height:13px}.global-search-group h3 small{font-size:var(--type-caption)}.global-search-result{min-height:44px;gap:6px;padding-block:5px}.global-search-result>div{gap:2px}.global-search-result strong{line-height:18px}.global-search-result small{line-height:14px}.global-search-result strong,.global-search-result small{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.global-search-result>svg{width:13px;height:13px}.global-search-group>.list-pagination{padding:4px 0 0}.global-search-group .pagination-infinite{padding:4px 0;font-size:var(--type-caption)}.global-search-hint{padding:16px 6px}}
@media (max-width:760px) {
  .global-search { display:flex; align-items:center; gap:4px; }
  .global-search .search-field { flex:1; min-height:38px; padding-inline:7px; gap:5px; }
  .global-search:focus-within .search-field input { font-size:16px; }
  .global-search .search-field > button { width:34px; height:34px; }
  .global-search:not(:focus-within) .cancel-search { display:none; }
  .cancel-search {
    flex:none; min-width:44px; min-height:44px; padding:0;
    font-size:var(--type-body); color:var(--green); background:transparent; border:0;
  }
}

.recent-search {padding:4px 2px;color:var(--text);font-size:var(--type-body)}
.recent-search header,.recent-name {display:flex;align-items:center;justify-content:space-between;gap:8px}
.recent-search button {background:none;border:0;min-height:40px;color:var(--green);padding:0;cursor:pointer;font:inherit}
.recent-terms {display:flex;flex-wrap:wrap;gap:6px;margin-bottom:14px}
.recent-terms button {background:var(--surface-soft);color:var(--text);padding:0 12px;border-radius:8px;max-width:100%}
.recent-terms button,.recent-name span {white-space:nowrap;text-overflow:ellipsis;overflow:hidden}
.recent-search .recent-name {width:100%;color:var(--text)}
.recent-name svg {flex:none;color:var(--muted)}
.recent-search button:hover {color:var(--green);background:var(--green-soft)}
.global-search-hint .search-create {display:flex;margin:12px auto 0;min-height:40px}
</style>
