<script setup lang="ts">
import {computed,onBeforeUnmount,ref,watch} from 'vue';
import {ChevronRight,Shirt} from '@lucide/vue';
import type {WardrobeProfile} from '../../../shared/wardrobe';
import {request} from '../utils/api';

const props=defineProps<{ownerId:string}>();
defineEmits<{open:[]}>();
const profiles=ref<WardrobeProfile[]>([]),pending=ref(true),error=ref('');
const ownProfiles=computed(()=>profiles.value.filter(profile=>!profile.access||profile.access==='owner'));
const items=computed(()=>ownProfiles.value.reduce((sum,profile)=>sum+profile.itemCount,0));
const outfits=computed(()=>ownProfiles.value.reduce((sum,profile)=>sum+profile.outfitCount,0));
let sequence=0;
function clear(){sequence++;profiles.value=[];error.value='';pending.value=true;}
async function refresh(){
 const current=++sequence;pending.value=true;error.value='';
 try{const rows=await request<WardrobeProfile[]>('wardrobe/profiles');if(current===sequence)profiles.value=rows;}
 catch(err){if(current===sequence)error.value=err instanceof Error?err.message:'衣橱暂时无法加载';}
 finally{if(current===sequence)pending.value=false;}
}
watch(()=>props.ownerId,()=>{clear();void refresh();},{immediate:true});
window.addEventListener('family-stock-session-changing',clear);
onBeforeUnmount(()=>{clear();window.removeEventListener('family-stock-session-changing',clear);});
defineExpose({refresh});
</script>

<template>
 <section v-if="items||outfits||error" class="wardrobe-overview" aria-label="衣橱概览">
  <button type="button" class="wardrobe-overview-link" @click="$emit('open')">
   <Shirt :size="21" class="wardrobe-overview-icon"/>
   <span class="wardrobe-overview-copy">
    <span class="wardrobe-overview-title"><strong>我的衣橱</strong><small>{{ownProfiles.some(profile=>profile.sharing&&profile.sharing.mode!=='private')?'含家庭共享':'仅自己可见'}}</small></span>
    <span v-if="pending" class="wardrobe-overview-detail">正在加载衣橱…</span>
    <span v-else-if="error" class="wardrobe-overview-detail">衣橱暂时无法加载</span>
    <span v-else class="wardrobe-overview-detail">{{ items }} 件衣物 · {{ outfits }} 套搭配 · {{ ownProfiles.length }} 个档案</span>
   </span>
   <ChevronRight :size="16"/>
  </button>
  <button v-if="error&&!pending" type="button" class="wardrobe-overview-retry" @click="refresh">重试</button>
 </section>
</template>

<style scoped>
.wardrobe-overview{display:flex;align-items:center;min-width:0;margin-bottom:14px;border:1px solid var(--line);border-radius:12px;background:var(--surface,#fff)}
.wardrobe-overview-link{display:flex;align-items:center;gap:12px;flex:1;min-width:0;padding:13px 16px;border:0;border-radius:inherit;background:transparent;color:inherit;text-align:left;cursor:pointer}
.wardrobe-overview-icon{flex:none;color:var(--green);background:var(--green-soft);width:32px;height:32px;padding:6px;border-radius:8px}
.wardrobe-overview-copy{display:grid;gap:4px;flex:1;min-width:0}
.wardrobe-overview-title{display:flex;align-items:center;flex-wrap:wrap;gap:2px 8px;color:var(--text)}
.wardrobe-overview-title strong{font-size:14px}
.wardrobe-overview-title small{font-size:var(--type-caption);color:var(--muted)}
.wardrobe-overview-detail{font-size:12px;color:var(--muted);line-height:1.4}
.wardrobe-overview-link>svg:last-child{flex:none;color:var(--muted)}
.wardrobe-overview-link:hover{background:var(--surface-soft,#f4f4f2)}
.wardrobe-overview-retry{margin-right:12px;padding:4px 8px;border:0;background:transparent;color:var(--green);font-size:12px;cursor:pointer}
@media(max-width:760px){.wardrobe-overview{margin-bottom:10px}.wardrobe-overview-link{padding:10px 12px;gap:10px}.wardrobe-overview-copy{gap:3px}.wardrobe-overview-detail{font-size:var(--type-caption)}}
</style>
