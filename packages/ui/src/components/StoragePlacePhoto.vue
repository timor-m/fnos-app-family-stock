<script setup lang="ts">
import {computed,ref,watch} from 'vue';
import {Camera} from '@lucide/vue';
import ModalFrame from './form/ModalFrame.vue';
import {apiUrl} from '../utils/api';
import type {StoragePlace} from '../types/api';
const props=withDefaults(defineProps<{place:StoragePlace;description?:string;size?:number}>(),{size:44,description:''});
const open=ref(false),failed=ref(false);
const photoUrl=computed(()=>apiUrl(`storage-places/${encodeURIComponent(props.place.id)}/photo?v=${props.place.photoVersion||0}`));
function preview(){failed.value=false;open.value=true;}
watch(()=>props.place.id,()=>{open.value=false;});
</script>
<template>
  <span class="storage-photo-entry" :style="{'--storage-photo-size':`${size}px`}">
    <button type="button" class="storage-place-photo" :aria-label="`查看 ${place.name} 的照片`" @click.stop="preview"><img :src="photoUrl" alt="" loading="lazy" decoding="async"/><Camera class="storage-photo-hint" :size="11" aria-hidden="true"/></button>
    <ModalFrame :open="open" :title="place.name" :description="description" panel-class="storage-photo-viewer" nested @close="open=false">
      <div class="storage-photo-viewer-body"><p v-if="failed" class="form-error" role="alert">照片暂时无法加载，请关闭后重试。</p><img v-else-if="open" :src="photoUrl" :alt="[description,place.name].filter(Boolean).join(' · ')" @error="failed=true"/></div>
    </ModalFrame>
  </span>
</template>
<style scoped>
.storage-photo-entry{display:inline-flex;flex-shrink:0;width:var(--storage-photo-size);height:var(--storage-photo-size);vertical-align:middle;min-width:0}
.storage-photo-entry>.storage-place-photo{position:relative;display:grid;place-items:center;box-sizing:border-box;width:100%;height:100%;min-width:100%;min-height:100%;padding:0;margin:0;border:0;border-radius:6px;background:var(--surface-soft);overflow:hidden;cursor:zoom-in;flex-shrink:0}
.storage-place-photo img{display:block;width:100%;height:100%;object-fit:cover}.storage-place-photo:focus-visible{outline:2px solid var(--green);outline-offset:2px}.storage-photo-hint{position:absolute;right:1px;bottom:1px;color:white;background:#0006;border-radius:3px;padding:1px;box-sizing:content-box}
</style>
