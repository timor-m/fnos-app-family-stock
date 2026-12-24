<script setup lang="ts">
import ChoiceChips from './form/ChoiceChips.vue';
const model=defineModel<'stock'|'record'|undefined>();
</script>
<template>
 <div class="field span-2">
  <span>记录方式</span>
  <ChoiceChips :model-value="model||'stock'" :options="[{value:'stock',label:'消耗补货'},{value:'record',label:'仅记录'}]" aria-label="记录方式" @update:model-value="model=$event as 'stock'|'record'"/>
  <small class="field-hint">{{model==='record'?'记录照片、数量和存放位置，不显示消耗与补货操作。':'记录数量变化，可按需设置补货提醒。'}}</small>
 </div>
</template>
