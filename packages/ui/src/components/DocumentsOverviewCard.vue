<script setup lang="ts">
import {onBeforeUnmount,onMounted,ref,watch} from 'vue';
import {ChevronRight,IdCard} from '@lucide/vue';
import type {DocumentSummary} from '../../../shared/documents';
import {request} from '../utils/api';
const props=defineProps<{ownerId:string}>();
defineEmits<{open:[]}>();
const summary=ref<DocumentSummary|null>(null),pending=ref(false),error=ref(false);
let sequence=0,controller:AbortController|undefined,poll:ReturnType<typeof setInterval>|undefined;
function clear(){sequence++;controller?.abort();controller=undefined;summary.value=null;error.value=false;pending.value=false;}
async function refresh(){
 if(document.hidden)return;
 controller?.abort();controller=new AbortController();const current=++sequence,signal=controller.signal;
 pending.value=true;error.value=false;
 try{const value=await request<DocumentSummary>('documents/summary',{signal});if(current===sequence&&!document.hidden)summary.value=value;}
 catch{if(current===sequence&&!signal.aborted){summary.value=null;error.value=true;}}
 finally{if(current===sequence)pending.value=false;}
}
function visibility(){if(document.hidden)clear();else void refresh();}
watch(()=>props.ownerId,()=>{clear();void refresh();},{immediate:true});
onMounted(()=>{
 document.addEventListener('visibilitychange',visibility);window.addEventListener('family-stock-session-changing',clear);
 poll=setInterval(()=>{if(!pending.value&&!document.hidden)void refresh();},15000);
});
onBeforeUnmount(()=>{clear();clearInterval(poll);document.removeEventListener('visibilitychange',visibility);window.removeEventListener('family-stock-session-changing',clear);});
defineExpose({refresh});
</script>
<template>
 <section class="documents-overview" aria-label="家庭证照概览">
  <button class="documents-overview-link" type="button" aria-label="打开家庭证照" @click="$emit('open')">
   <IdCard :size="21" class="documents-overview-icon"/>
   <span class="documents-overview-copy">
    <span class="documents-overview-title"><strong>家庭证照</strong><small>我可访问的</small></span>
    <span v-if="pending&&!summary" class="documents-overview-detail" role="status">正在读取证照概况…</span>
    <span v-else-if="error" class="documents-overview-detail">证照概况暂时无法读取</span>
    <template v-else-if="summary">
     <span v-if="summary.total" class="documents-overview-detail">{{summary.total}} 份证照 · {{summary.profileCount}} 个人员档案</span>
     <span v-else class="documents-overview-detail">添加第一份证照，集中保存重要原件</span>
     <span v-if="summary.expiringSoon||summary.expired" class="documents-overview-attention"><span v-if="summary.expiringSoon">30 天内到期 {{summary.expiringSoon}} 份</span><span v-if="summary.expired" class="documents-overview-expired">已到期 {{summary.expired}} 份</span></span>
    </template>
   </span><ChevronRight :size="16"/>
  </button>
  <button v-if="error&&!pending" class="documents-overview-retry" type="button" @click="refresh">重试</button>
 </section>
</template>
<style scoped>
.documents-overview{display:flex;align-items:center;min-width:0;margin:0;border:1px solid var(--line);border-radius:12px;background:var(--surface)}.documents-overview-link{display:flex;align-items:center;gap:12px;flex:1;min-width:0;padding:13px 16px;border:0;border-radius:inherit;background:transparent;color:var(--text);text-align:left;cursor:pointer}.documents-overview-link:hover{background:var(--surface-soft)}.documents-overview-icon{flex:none;color:var(--green);background:var(--green-soft);width:32px;height:32px;padding:6px;border-radius:8px}.documents-overview-copy{display:grid;gap:4px;flex:1;min-width:0}.documents-overview-title{display:flex;align-items:center;flex-wrap:wrap;gap:2px 8px}.documents-overview-title strong{font-size:14px}.documents-overview-title small{font-size:var(--type-caption);color:var(--muted)}.documents-overview-detail{font-size:12px;line-height:1.5;color:var(--muted);overflow-wrap:anywhere}.documents-overview-attention{display:flex;gap:4px 12px;flex-wrap:wrap;font-size:11px;line-height:1.5;color:var(--amber)}.documents-overview-expired{color:var(--red)}.documents-overview-link>svg:last-child{flex:none;color:var(--muted)}.documents-overview-retry{flex-shrink:0;margin-right:12px;padding:6px 8px;border:0;background:transparent;color:var(--green);font-size:12px;cursor:pointer}.documents-overview button:focus-visible{outline:2px solid var(--green);outline-offset:3px}@media(max-width:760px){.documents-overview{border-radius:10px}.documents-overview-link{padding:10px 12px;gap:10px}.documents-overview-copy{gap:3px}.documents-overview-detail,.documents-overview-attention{font-size:var(--type-caption)}}
</style>
