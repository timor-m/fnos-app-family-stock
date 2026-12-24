<script setup lang="ts">
import {computed,ref,watch} from 'vue';
import {apiUrl} from '../utils/api';
import ModalFrame from './form/ModalFrame.vue';
defineOptions({inheritAttrs:false});
const props=defineProps<{mediaId?:string|null;thumbnail?:string|null;name:string;size?:number}>();
const open=ref(false),failed=ref(false),loaded=ref(false),zoom=ref(1);
const original=computed(()=>props.mediaId?apiUrl(`media/${encodeURIComponent(props.mediaId)}`):props.thumbnail?.replace(/([?&])variant=thumb(&|$)/,'$1').replace(/[?&]$/,''));
const thumbnailSource=computed(()=>props.thumbnail||(props.mediaId?apiUrl(`media/${encodeURIComponent(props.mediaId)}?variant=thumb`):original.value));
watch([()=>props.mediaId,()=>props.thumbnail],()=>{open.value=false;});
function show(){failed.value=false;loaded.value=false;zoom.value=1;open.value=true;}
</script>
<template>
 <span class="item-photo-host" @click.stop @keydown.stop>
 <button v-bind="$attrs" class="item-photo" :style="{'--item-photo-size':(size||64)+'px'}" type="button" :aria-label="`查看 ${name} 照片`" @click.stop="show" @keydown.stop><img :src="thumbnailSource||''" :alt="name" loading="lazy"/></button>
 <ModalFrame :open="open" :title="name+' · 照片'" panel-class="item-photo-dialog" nested @close="open=false">
  <div class="item-photo-tools"><button type="button" class="secondary-action" aria-label="缩小照片" :disabled="zoom<=1" @click="zoom=Math.max(1,zoom-.5)">缩小</button><button type="button" class="secondary-action" aria-label="还原照片" @click="zoom=1">{{Math.round(zoom*100)}}%</button><button type="button" class="secondary-action" aria-label="放大照片" :disabled="zoom>=4" @click="zoom=Math.min(4,zoom+.5)">放大</button></div>
  <div class="item-photo-viewport"><p v-if="failed" role="alert">照片暂时无法加载，请关闭后重试。</p><template v-else><p v-if="!loaded" role="status">正在加载照片…</p><img v-if="original" :src="original" :alt="name+' 原图'" :style="{width:zoom*100+'%'}" @load="loaded=true" @error="failed=true"/></template></div>
 </ModalFrame>
 </span>
</template>
<style scoped>
.item-photo-host{display:contents}.item-photo{display:block;flex:none;width:var(--item-photo-size);height:var(--item-photo-size);padding:0;border:0;border-radius:8px;background:var(--surface-soft);overflow:hidden;cursor:zoom-in}.item-photo>img{display:block;width:100%;height:100%;object-fit:cover}.item-photo:focus-visible{outline:2px solid var(--green);outline-offset:2px}.item-photo-tools{display:flex;justify-content:center;gap:8px;padding:8px 14px}.item-photo-viewport{overflow:auto;min-height:180px;padding:14px;touch-action:pan-x pan-y pinch-zoom}.item-photo-viewport>img{display:block;max-width:none;height:auto;object-fit:contain}.item-photo-viewport p{text-align:center;color:var(--muted);font-size:12px}
</style>
<style>.item-photo-dialog{width:min(900px,calc(100vw - 28px))}</style>
