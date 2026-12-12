<script setup lang="ts">
import {ref,watch,onBeforeUnmount} from 'vue';
import {Check,Search,Shirt,Tag} from '@lucide/vue';
import ModalFrame from './form/ModalFrame.vue';
import ListPagination from './ListPagination.vue';
import {request} from '../utils/api';
import {readListPage} from '../utils/list-loading';
import {wardrobeImageUrl,wardrobeMoney} from '../utils/wardrobe';
import type {PageResult} from '../types/api';
import type {WardrobeItem,WardrobeBrand} from '../../../shared/wardrobe';
const props=defineProps<{open:boolean;profileId:string;resource:'items'|'brands';selectedIds:string[]}>();
const emit=defineEmits<{close:[];pick:[item:WardrobeItem|WardrobeBrand]}>();
const items=ref<Array<WardrobeItem|WardrobeBrand>>([]),query=ref(''),page=ref(1),total=ref(0),pending=ref(false),error=ref('');
let sequence=0,controller:AbortController|undefined,timer:ReturnType<typeof setTimeout>|undefined;
async function load(target=page.value,append=false){
 if(!props.open)return;const seq=++sequence;controller?.abort();const own=new AbortController();controller=own;pending.value=true;error.value='';
 const params=new URLSearchParams({profileId:props.profileId,pageSize:'20',q:query.value.trim()});
 try{const result=await readListPage<WardrobeItem|WardrobeBrand,PageResult<WardrobeItem|WardrobeBrand>>(n=>{const q=new URLSearchParams(params);q.set('page',String(n));return request(`wardrobe/${props.resource}?${q}`,{signal:own.signal});},target,items.value,item=>item.id,append);if(seq===sequence){items.value=result.items;page.value=result.page;total.value=result.total;}}
 catch(e){if(seq===sequence&&!own.signal.aborted)error.value=e instanceof Error?e.message:'读取失败';}finally{if(seq===sequence)pending.value=false;}
}
watch([()=>props.open,()=>props.profileId,()=>props.resource],()=>{clearTimeout(timer);sequence++;controller?.abort();query.value='';items.value=[];page.value=1;total.value=0;if(props.open)void load(1);},{immediate:true});
watch(query,()=>{if(!props.open)return;clearTimeout(timer);sequence++;controller?.abort();items.value=[];page.value=1;total.value=0;timer=setTimeout(()=>void load(1),250);});
onBeforeUnmount(()=>{sequence++;controller?.abort();clearTimeout(timer);});
</script>
<template>
 <ModalFrame :open="open" :title="resource==='items'?'选择搭配衣物':'选择品牌'" :description="resource==='items'?'仅显示当前衣橱，最多选择 20 件':'仅显示当前衣橱中的品牌'" panel-class="settings-dialog wardrobe-picker" nested @close="emit('close')">
  <div class="wardrobe-picker-body"><label class="wardrobe-picker-search"><Search :size="16"/><input v-model="query" type="search" :aria-label="resource==='items'?'搜索搭配衣物':'搜索衣橱品牌'" placeholder="搜索名称、品牌或标签"/></label>
   <p v-if="error" role="alert" class="form-error">{{error}} <button class="secondary-action" type="button" @click="load()">重试</button></p>
   <div class="wardrobe-picker-list"><button v-for="item in items" :key="item.id" type="button" :aria-pressed="selectedIds.includes(item.id)" @click="emit('pick',item)"><span class="picker-thumb"><img v-if="item.hasImage" :src="wardrobeImageUrl(resource,item.id,item.version)" alt="" loading="lazy"/><Shirt v-else-if="resource==='items'" :size="20"/><Tag v-else :size="20"/></span><span class="picker-copy"><strong>{{item.name}}</strong><small>{{item.kind==='item'?[item.brandName,item.size,wardrobeMoney(item.priceCents)].filter(Boolean).join(' · '):`${item.itemCount} 件衣物`}}</small></span><Check v-if="selectedIds.includes(item.id)" :size="17"/></button></div>
   <p v-if="!items.length" class="wardrobe-picker-empty">{{pending?'正在加载…':query?'没有匹配的记录':'还没有可选记录'}}</p>
   <ListPagination :page="page" :total="total" :pending="pending" :error="error" label="衣橱选择列表" @update:page="next=>load(next,next===page+1)"/>
  </div><footer class="modal-footer"><span v-if="resource==='items'">已选 {{selectedIds.length}} / 20 件</span><button type="button" class="primary-button" @click="emit('close')">完成选择</button></footer>
 </ModalFrame>
</template>
<style scoped>
.wardrobe-picker-body{padding:16px;min-height:0;overflow:auto}.wardrobe-picker-search{display:flex;align-items:center;gap:8px;border:1px solid var(--line);border-radius:8px;padding:0 10px;color:var(--muted);margin-bottom:12px}.wardrobe-picker-search input{min-width:0;flex:1;height:36px;border:0;background:transparent;color:var(--text);font:inherit;font-size:13px;outline:none}.wardrobe-picker-search:focus-within{outline:2px solid var(--green);outline-offset:2px}.wardrobe-picker-list{display:grid;gap:6px}.wardrobe-picker-list>button{display:flex;align-items:center;gap:10px;width:100%;min-width:0;padding:9px;border:1px solid var(--line);border-radius:9px;background:var(--surface);color:var(--text);text-align:left;cursor:pointer}.wardrobe-picker-list>button[aria-pressed=true]{background:var(--green-soft);border-color:var(--green)}.picker-thumb{width:44px;height:44px;display:grid;place-items:center;flex-shrink:0;border-radius:7px;overflow:hidden;background:var(--surface-soft);color:var(--muted)}.picker-thumb img{width:100%;height:100%;object-fit:contain}.picker-copy{flex:1;min-width:0;display:grid;gap:4px;overflow-wrap:anywhere}.picker-copy strong{font-size:12px;font-weight:550}.picker-copy small{color:var(--muted);font-size:var(--type-caption);line-height:1.6}.wardrobe-picker-empty{text-align:center;padding:24px 10px;font-size:12px;color:var(--muted)}.modal-footer{display:flex;align-items:center;justify-content:space-between;gap:10px}.modal-footer>span{font-size:var(--type-caption);color:var(--muted)}
</style>

<style>
.wardrobe-picker{display:flex;flex-direction:column;overflow:hidden}.wardrobe-picker>.modal-header{flex-shrink:0}.wardrobe-picker>.modal-footer{flex-shrink:0;margin-top:0;border-top:1px solid var(--line);padding:10px 16px}
@media(max-width:760px){.wardrobe-picker>.modal-footer{padding:8px 14px max(8px,env(safe-area-inset-bottom,0px))}}
</style>
