<script setup lang="ts" generic="T extends AssetSort|WardrobeSort">
import {computed} from 'vue';
import {ArrowUp,ArrowDown} from '@lucide/vue';
import FormSelect from './form/FormSelect.vue';
import type {WardrobeSort} from '../../../shared/wardrobe';
import type {AssetSort} from '../types/api';
const model=defineModel<T>({required:true});
const props=withDefaults(defineProps<{label:string;fields?:Array<'name'|'date'|'price'|'created'>;createdLabel?:string}>(),{fields:()=>['name','date'],createdLabel:'入库'});
const field=computed(()=>model.value.split('-')[0]),descending=computed(()=>model.value.endsWith('-desc'));
const options=computed(()=>props.fields.map(value=>({value,label:{name:'名称',date:'到期',price:'价格',created:props.createdLabel}[value]})));
const description=computed(()=>field.value==='name'?`名称：${descending.value?'Z–A':'A–Z'}`:field.value==='date'?`到期：${descending.value?'远到近':'近到远'}`:field.value==='price'?`价格：${descending.value?'高到低':'低到高'}`:`${props.createdLabel}：${descending.value?'新到旧':'旧到新'}`);
function changeField(value:string){model.value=`${value}-${descending.value?'desc':'asc'}` as T;}
function toggle(){model.value=`${field.value}-${descending.value?'asc':'desc'}` as T;}
</script>
<template>
 <div class="sort-control" role="group" :aria-label="label" :title="description"><FormSelect :model-value="field" :aria-label="`${label}字段`" :options="options" @update:model-value="changeField"/><button type="button" class="sort-direction" :aria-label="`${description}，切换方向`" :title="`${description}，切换方向`" @click="toggle"><ArrowDown v-if="descending" :size="14"/><ArrowUp v-else :size="14"/></button></div>
</template>
<style scoped>
.sort-control{display:flex;align-items:center;flex-shrink:0;width:96px;height:30px;border:1px solid var(--line);border-radius:7px;background:var(--surface);box-sizing:border-box}.sort-control>.form-select{flex:1;min-width:0}.sort-control>.form-select :deep(.form-select-trigger){height:28px;min-height:28px;border:0;border-radius:6px 0 0 6px;padding:0 5px 0 7px;gap:3px;font-size:12px;background:transparent}.sort-control>.form-select :deep(.form-select-trigger>svg){width:12px;height:12px}.sort-direction{display:grid;place-items:center;flex-shrink:0;width:27px;height:28px;padding:0;border:0;border-left:1px solid var(--line);border-radius:0 6px 6px 0;background:transparent;color:var(--green);cursor:pointer}.sort-direction:hover{background:var(--green-soft)}.sort-direction:focus-visible{outline:2px solid var(--green);outline-offset:1px}
@media(max-width:760px){
 .sort-control{height:34px;width:96px}
 .sort-control>.form-select :deep(.form-select-trigger){min-height:32px;height:32px}
 .sort-direction{width:34px;height:32px}
}
</style>
