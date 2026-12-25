<script setup lang="ts">
import {ref,watch,onBeforeUnmount} from 'vue';
import {Trash2,RotateCcw,Search} from '@lucide/vue';
import {request} from '../utils/api';
import {formatDateTime} from '../utils/format';
import {useToast} from '../composables/useToast';
import {useRecycleBin} from '../composables/useRecycleBin';
import {trashLabels,type TrashEntry} from '../../../shared/trash';
import type {PageResult} from '../types/api';
import ModalFrame from './form/ModalFrame.vue';
import FormField from './form/FormField.vue';
import ListPagination from './ListPagination.vue';
const props=defineProps<{userId:string}>();
const scope=ref('all'),query=ref(''),items=ref<TrashEntry[]>([]),page=ref(1),total=ref(0),pending=ref(false),error=ref('');
const purging=ref<TrashEntry|null>(null);
const selected=ref<TrashEntry|null>(null),name=ref(''),clearBarcode=ref(false),busy=ref(false),restoreError=ref('');
const {showToast}=useToast(),{restore}=useRecycleBin();
let ownerId=props.userId;
let sequence=0,timer:ReturnType<typeof setTimeout>|undefined;
async function load(target=1,append=false){
 const seq=++sequence;pending.value=true;error.value='';
 try{
  const params=new URLSearchParams({scope:scope.value,q:query.value,page:String(target)});
  const data=await request<PageResult<TrashEntry>>(`trash?${params}`);if(seq!==sequence)return;
  items.value=append&&data.page===target?[...items.value,...data.items.filter(item=>!items.value.some(old=>old.id===item.id&&old.kind===item.kind))]:data.items;
  page.value=data.page;total.value=data.total;
 }catch(e){if(seq===sequence)error.value=e instanceof Error?e.message:'读取回收站失败';}finally{if(seq===sequence)pending.value=false;}
}
function reset(){items.value=[];total.value=0;page.value=1;void load();}
watch([scope,()=>props.userId],()=>{clearTimeout(timer);if(ownerId!==props.userId){ownerId=props.userId;query.value='';scope.value='all';}selected.value=null;purging.value=null;reset();},{immediate:true});
watch(query,()=>{clearTimeout(timer);sequence++;pending.value=true;timer=setTimeout(reset,250);});
function open(entry:TrashEntry){selected.value=entry;name.value=entry.name;clearBarcode.value=false;restoreError.value='';}
async function submit(){
 if(!selected.value||busy.value)return;busy.value=true;restoreError.value='';
 const entry=selected.value,owner=props.userId;
 try{await restore({kind:entry.kind,id:entry.id,revision:entry.revision},{name:name.value,clearBarcode:clearBarcode.value});if(owner!==props.userId)return;selected.value=null;showToast('已恢复，原记录和状态保留');await load();}
 catch(e){if(owner===props.userId){restoreError.value=e instanceof Error?e.message:'恢复失败';if(selected.value&&restoreError.value.includes('相同条码'))selected.value={...selected.value,barcodeConflict:true};}}finally{busy.value=false;}
}
async function purge(){
 if(!purging.value||busy.value)return;busy.value=true;restoreError.value='';const entry=purging.value,owner=props.userId;
 try{await request(`documents/${entry.id}`,{method:'DELETE',body:JSON.stringify({permanent:true,revision:entry.revision})});if(owner!==props.userId)return;purging.value=null;showToast('已彻底删除当前应用中的证照');await load();}
 catch(e){if(owner===props.userId)restoreError.value=e instanceof Error?e.message:'彻底删除失败';}finally{busy.value=false;}
}
onBeforeUnmount(()=>{sequence++;clearTimeout(timer);});
</script>
<template>
 <section class="recycle-bin" aria-label="回收站">
  <p class="recycle-intro">显示你有权恢复的家庭物品、衣橱记录及证照。恢复保留原数量、状态与历史，记录不会自动清空。</p>
  <div class="recycle-toolbar"><div class="recycle-filters" role="group" aria-label="回收站类型"><button v-for="option in [{value:'all',label:'全部'},{value:'inventory',label:'家庭物品'},{value:'wardrobe',label:'衣橱'},{value:'documents',label:'证照'}]" :key="option.value" type="button" class="secondary-action" :aria-pressed="scope===option.value" @click="scope=option.value">{{option.label}}</button></div><label class="recycle-search"><Search :size="15"/><input v-model="query" type="search" aria-label="搜索回收站" placeholder="搜索名称或所属家庭" /></label></div>
  <p v-if="error" role="alert" class="form-error">{{error}} <button type="button" class="secondary-action" @click="load()">重试</button></p>
  <p v-if="pending&&!items.length" role="status" class="recycle-empty">正在读取回收站…</p>
  <div v-else-if="!items.length&&!error" class="recycle-empty"><Trash2 :size="28"/><strong>{{query?'没有匹配的已删除记录':'回收站为空'}}</strong><span>移入回收站的物品会显示在这里</span></div>
  <div v-else class="recycle-list"><article v-for="entry in items" :key="entry.kind+entry.id" class="recycle-row"><div class="recycle-copy"><strong>{{entry.name}}</strong><span>{{entry.categoryName||trashLabels[entry.kind]}} · {{entry.sourceName}}<template v-if="entry.batchCount"> · {{entry.batchCount}} 个批次</template></span><small>{{formatDateTime(entry.deletedAt)}} · {{entry.deletedByName||'删除人未记录（旧版数据）'}}</small><small v-if="entry.kind==='profiles'">恢复档案及其中未单独删除的衣物、品牌和搭配</small><small v-if="entry.barcodeConflict" class="recycle-warning">存在相同条码，恢复时需确认处理</small></div><button v-if="entry.kind==='documents'" class="secondary-action" type="button" :disabled="busy" :aria-label="`彻底删除 ${entry.name}`" @click="purging=entry;restoreError=''">彻底删除</button><button class="secondary-action" type="button" :disabled="busy" :aria-label="`恢复 ${entry.name}`" @click="open(entry)"><RotateCcw :size="14"/>恢复</button></article></div>
  <ListPagination :page="page" :total="total" :pending="pending" :error="error" label="回收站分页" @update:page="n=>load(n,n===page+1)"/>
  <ModalFrame :open="!!selected" title="恢复记录" description="恢复原记录，不合并或覆盖现有数据" :busy="busy" compact @close="selected=null">
   <form class="recycle-restore" @submit.prevent="submit"><div class="recycle-restore-body"><p v-if="restoreError" class="form-error" role="alert">{{restoreError}}</p><FormField label="恢复名称"><input v-model.trim="name" maxlength="80" required /></FormField><p class="recycle-intro">{{selected?.kind==='inventory'?'将恢复该物品的全部批次，原数量、位置、药品包装或设备状态保持不变。':selected?.kind==='documents'?'恢复证照及其原件，共享保持关闭，需由你重新授权。':'将恢复原衣橱记录及其保留的照片和关联；单独移入回收站的其他记录需分别恢复。'}}</p><label v-if="selected?.barcodeConflict" class="recycle-conflict"><input v-model="clearBarcode" type="checkbox"/>以无条码恢复这条物品，保留现有同条码物品及库存</label></div><footer class="modal-footer"><button class="cancel-button" type="button" :disabled="busy" @click="selected=null">取消</button><button class="primary-button" type="submit" :disabled="busy||!name.trim()">{{busy?'正在恢复':'确认恢复'}}</button></footer></form>
  </ModalFrame>
  <ModalFrame :open="!!purging" title="彻底删除证照" :busy="busy" compact @close="purging=null"><div class="recycle-restore-body"><p>将彻底删除“{{purging?.name}}”及其附件，当前应用内无法恢复。</p><p class="recycle-intro">已有备份仍可能包含该资料，需要单独管理历史备份。</p><p v-if="restoreError" class="form-error" role="alert">{{restoreError}}</p></div><footer class="modal-footer"><button class="cancel-button" type="button" :disabled="busy" @click="purging=null">取消</button><button class="danger-button" type="button" :disabled="busy" @click="purge">确认彻底删除</button></footer></ModalFrame>
 </section>
</template>
<style scoped>
.recycle-bin{min-width:0}.recycle-intro{font-size:12px;color:var(--muted);line-height:1.8;margin:0 0 16px}.recycle-toolbar{display:flex;gap:12px;align-items:center;justify-content:space-between;flex-wrap:wrap;margin-bottom:16px}.recycle-filters{display:flex;gap:6px;flex-wrap:wrap}.recycle-filters button{height:var(--filter-control-height);min-height:var(--filter-control-height)}.recycle-filters button[aria-pressed=true]{background:var(--green-soft);color:var(--green);border-color:var(--green)}.recycle-search{display:flex;align-items:center;gap:7px;min-width:0;max-width:320px;flex:1;box-sizing:border-box;height:var(--filter-control-height);color:var(--muted);border:1px solid var(--line);border-radius:7px;padding:8px 10px;background:var(--surface)}.recycle-search:focus-within{outline:0;border-color:var(--green)}.recycle-search input{width:100%;min-width:0;border:0;outline:0;background:transparent;color:var(--text);font:inherit;font-size:12px}.recycle-list{border:1px solid var(--line);border-radius:10px;overflow:hidden;background:var(--surface)}.recycle-row{display:flex;flex-wrap:wrap;align-items:center;gap:12px;padding:16px;border-bottom:1px solid var(--line)}.recycle-row:last-child{border-bottom:0}.recycle-copy{display:grid;flex-basis:180px;gap:6px;min-width:0;flex:1;overflow-wrap:anywhere}.recycle-copy strong{font-size:14px}.recycle-copy span,.recycle-copy small{font-size:12px;color:var(--muted);line-height:1.6}.recycle-copy .recycle-warning{color:var(--red)}.recycle-row>button{display:flex;gap:5px;align-items:center;flex-shrink:0;min-height:40px}.recycle-empty{display:grid;justify-items:center;gap:10px;padding:48px 16px;color:var(--muted);font-size:13px}.recycle-restore{display:flex;flex-direction:column;min-height:0;overflow:hidden}.recycle-restore-body{padding:18px;overflow:auto}.recycle-conflict{display:flex;align-items:flex-start;gap:8px;font-size:12px;line-height:1.8}.recycle-conflict input{width:16px;height:16px;margin-top:3px;flex-shrink:0}.recycle-restore .modal-footer{padding:12px 18px}@media(max-width:480px){.recycle-toolbar{display:grid;grid-template-columns:minmax(0,1fr);gap:10px}.recycle-search{max-width:none;width:100%;box-sizing:border-box}.recycle-row{padding:12px;gap:8px}.recycle-copy strong{font-size:13px}}
</style>
