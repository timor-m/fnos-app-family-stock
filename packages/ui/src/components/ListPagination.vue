<script setup lang="ts">
import {computed,onMounted,onBeforeUnmount,ref,watch,nextTick} from 'vue';
const props=withDefaults(defineProps<{page:number;total:number;pageSize?:number;pending?:boolean;hidePendingText?:boolean;label?:string;error?:string}>(),{pageSize:20,pending:false,hidePendingText:false,label:'列表加载'});
const emit=defineEmits<{'update:page':[page:number]}>();
const pages=computed(()=>Math.max(1,Math.ceil(props.total/props.pageSize)));
const current=computed(()=>Math.min(pages.value,Math.max(1,props.page)));
const sentinel=ref<HTMLElement|null>(null);
let observer:IntersectionObserver|undefined,requestedPage=0;
function requestNext(){
  if(props.pending||props.error||current.value>=pages.value||requestedPage===current.value+1)return;
  requestedPage=current.value+1;emit('update:page',requestedPage);
}
function retry(){const page=requestedPage||current.value;requestedPage=0;emit('update:page',page);}
function observe(){
  observer?.disconnect();
  if(sentinel.value&&typeof IntersectionObserver!=='undefined'){
    observer=new IntersectionObserver(entries=>{if(entries.some(entry=>entry.isIntersecting))requestNext();},{rootMargin:'0px 0px 120px 0px'});
    observer.observe(sentinel.value);
  }
}
onMounted(()=>void nextTick(observe));
watch([()=>props.page,()=>props.total,()=>props.pending],()=>{if(!props.pending&&!props.error)requestedPage=0;void nextTick(observe);});
onBeforeUnmount(()=>observer?.disconnect());
</script>
<template>
  <nav class="list-pagination" :aria-label="label" :aria-busy="pending">
    <div ref="sentinel" class="pagination-infinite" role="status" aria-live="polite">
      <template v-if="pending"><template v-if="!hidePendingText">正在加载…</template></template>
      <button v-else-if="error" type="button" @click="retry">加载失败，点击重试</button>
      <template v-else-if="total>0">{{current>=pages?'已全部加载':'向下滚动加载更多'}} · 共 {{total}} 条</template>
    </div>
  </nav>
</template>
<style scoped>
.list-pagination{min-width:0;padding:12px 0 2px;color:var(--muted);font-size:var(--type-caption);font-variant-numeric:tabular-nums}
.pagination-infinite{text-align:center;padding:8px 0;font-size:var(--type-caption);color:var(--muted);min-height:32px;box-sizing:content-box}
.pagination-infinite button{border:0;background:transparent;color:var(--green);font:inherit;padding:8px;cursor:pointer}
.pagination-infinite button:focus-visible{outline:2px solid var(--green);outline-offset:2px;border-radius:6px}
</style>
