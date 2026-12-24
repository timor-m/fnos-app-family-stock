<script setup lang="ts">
import {computed} from 'vue';
import type {AssetType} from '../types/api';
const model=defineModel<AssetType>({default:'all'});
const props=defineProps<{physical:number;subscriptions:number}>();
const options=computed(()=>[{value:'all' as const,label:'全部',count:props.physical+props.subscriptions},{value:'physical' as const,label:'实物',count:props.physical},{value:'subscription' as const,label:'订阅',count:props.subscriptions}]);
</script>
<template>
 <div class="asset-type-filter" role="group" aria-label="物品类型">
  <button v-for="option in options" :key="option.value" type="button" :aria-label="option.label" :aria-pressed="model===option.value" @click="model=option.value"><span class="asset-type-label" :data-label="option.label">{{option.label}}</span><small>{{option.count}}</small></button>
 </div>
</template>
<style scoped>
.asset-type-filter{display:inline-flex;flex-wrap:wrap;align-items:center;gap:3px;padding:2px;border:1px solid var(--line);border-radius:8px;background:var(--surface-soft)}
.asset-type-filter button{position:relative;display:inline-flex;align-items:center;justify-content:center;gap:5px;min-width:56px;min-height:26px;border:0;border-radius:6px;background:transparent;color:var(--muted);padding:0 8px;font-size:12px;white-space:nowrap}
.asset-type-filter button[aria-pressed=true]{background:var(--surface);color:var(--green);box-shadow:0 1px 3px rgb(30 50 35 / 7%);font-weight:600}
.asset-type-filter small{font-size:var(--type-caption);font-weight:400;opacity:.8;font-variant-numeric:tabular-nums;min-width:1.6ch;text-align:left}
/* Reserve the bold label width so toggling the pressed state (font-weight
   400 -> 600) cannot change the button width and flicker the text (#11). */
.asset-type-label{display:inline-grid}
.asset-type-label::after{content:attr(data-label);font-weight:600;height:0;visibility:hidden;overflow:hidden}
.asset-type-filter button{transition:background-color .15s ease,color .15s ease}
@media(prefers-reduced-motion:reduce){.asset-type-filter button{transition:none}}
@media(max-width:760px),(pointer:coarse){.asset-type-filter button{min-height:28px;padding-inline:9px}.asset-type-filter button::before{position:absolute;content:'';inset:-6px 0}}
</style>
