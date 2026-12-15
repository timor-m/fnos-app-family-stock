<script setup lang="ts" generic="T extends LocationNode">
import {computed,ref,watch} from 'vue';
import {ChevronDown,MapPin} from '@lucide/vue';
import LocationTree from '../LocationTree.vue';
import ModalFrame from './ModalFrame.vue';
import type {LocationNode} from '../../utils/location-tree';

const props=withDefaults(defineProps<{
 locations:T[];
 modelValue:string;
 ariaLabel?:string;
 emptyLabel?:string;
 disabledIds?:string[];
 disabled?:boolean;
 placeholder?:string;
}>(),{ariaLabel:'选择位置',placeholder:'选择位置',disabled:false});
const emit=defineEmits<{'update:modelValue':[id:string]}>();
const open=ref(false);
const selected=computed(()=>props.locations.find(node=>node.id===props.modelValue));
const display=computed(()=>selected.value?.name||(!props.modelValue?props.emptyLabel:'')||props.placeholder);
function choose(id:string){emit('update:modelValue',id);open.value=false;}
watch(()=>props.disabled,value=>{if(value)open.value=false;});
</script>

<template>
 <div class="location-tree-picker">
  <button type="button" class="location-tree-trigger" :aria-label="ariaLabel" aria-haspopup="dialog" :aria-expanded="open" :disabled="disabled" @click="open=true"><MapPin :size="16" aria-hidden="true"/><span>{{display}}</span><ChevronDown :size="15" aria-hidden="true"/></button>
  <ModalFrame :open="open" :title="ariaLabel" description="展开位置层级，点击名称选择。" panel-class="location-tree-dialog" nested @close="open=false">
   <LocationTree v-if="open" :locations="locations" :model-value="modelValue" :label="ariaLabel" :empty-label="emptyLabel" :disabled-ids="disabledIds" @update:model-value="choose"/>
  </ModalFrame>
 </div>
</template>

<style scoped>
.location-tree-picker{min-width:0}.location-tree-trigger{display:flex;align-items:center;gap:8px;width:100%;min-width:0;min-height:36px;border:1px solid var(--line);border-radius:8px;background:var(--surface);color:var(--text);padding:8px 10px;cursor:pointer;text-align:left;font-size:13px}.location-tree-trigger>span{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.location-tree-trigger>svg{flex-shrink:0;color:var(--muted)}.location-tree-trigger:focus-visible{outline:2px solid var(--green);outline-offset:2px}.location-tree-trigger:disabled{opacity:.55;cursor:default}
</style>
<style>
.location-tree-dialog{width:min(560px,calc(100vw - 32px))}.location-tree-dialog>.location-tree{padding:0 20px 20px;overflow:auto;min-height:120px;max-height:65dvh}.location-tree-dialog .location-tree-tools{position:sticky;top:0;background:var(--surface);z-index:1;padding-top:8px}.location-tree-dialog .location-tree-items{overflow-x:auto;padding-bottom:4px}
@media(max-width:760px){.location-tree-dialog{width:100%;max-height:86dvh}.location-tree-dialog>.location-tree{padding:0 12px 18px;max-height:68dvh}}
</style>
