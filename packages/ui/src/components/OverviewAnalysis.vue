<script setup lang="ts">
import {computed,ref,watch} from 'vue';
import {charts,type Chart,type HomeStats} from '../../../shared/home';
import type {Dashboard} from '../types/api';

const props=defineProps<{initial:Chart;stats?:HomeStats;subscriptions:NonNullable<Dashboard['subscriptions']>}>();
const chart=ref(props.initial),expanded=ref(false);
watch(()=>props.initial,value=>{chart.value=value});
watch(()=>[chart.value,props.stats],()=>{expanded.value=false});
const rows=computed(()=>props.stats?.[chart.value]??[]);
const total=computed(()=>rows.value.reduce((sum,row)=>sum+row.count,0));
const emit=defineEmits<{(event:'open-expenses'):void}>();
function openExpenses(){emit('open-expenses');}
</script>

<template>
  <section class="data-section analysis" aria-label="统计分析">
    <header class="section-heading"><div><h2>统计分析</h2></div></header>
    <div class="switches">
      <button v-for="(title,key) in charts" :key="key" type="button" :aria-pressed="key===chart" @click="chart=key">{{title}}</button>
    </div>
    <div aria-live="polite">
      <p>{{total?'当前范围 · 共 '+total+' 个在库批次':'当前范围暂无在库批次'}}</p>
      <div v-for="row in rows.slice(0,expanded?rows.length:5)" :key="row.label" class="bar">
        <span :title="row.label">{{row.label}}</span>
        <i><i :style="{width:row.count/total*100+'%'}"/></i>
        <span>{{row.count}} · {{Math.round(row.count/total*100)}}%</span>
      </div>
      <button v-if="rows.length>5" type="button" :aria-expanded="expanded" @click="expanded=!expanded">{{expanded?'收起':'展开全部 '+rows.length+' 项'}}</button>
    </div>
    <button class="expense-link" type="button" @click="openExpenses">查看费用统计</button>
  </section>
</template>

<style scoped>
.analysis{padding:16px;font-size:13px;font-variant-numeric:tabular-nums}
.analysis .section-heading{padding:0;border:none;margin:0}
.analysis .section-heading h2{font-size:14px;font-weight:600;line-height:1.5}
.analysis p{font-size:12px;color:var(--muted);margin:12px 0 0}
.switches{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));padding:3px;border-radius:10px;background:var(--surface-soft)}
.analysis button{padding:0 2px;border:none;min-height:34px;color:var(--green);background:transparent;font-size:13px;border-radius:7px}
.switches button[aria-pressed=false]{color:var(--muted)}
.switches button[aria-pressed=true]{background:var(--surface);font-weight:600;box-shadow:0 1px 4px #0001}
.bar{display:flex;align-items:center;margin-top:12px;gap:10px}
.bar span:first-child{width:26%;max-width:160px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.bar i{display:block;height:8px;border-radius:5px;flex:1;background:var(--surface-soft)}
.bar i i{background:var(--green)}
.bar span:last-child{min-width:76px;text-align:right}
.expense-link{display:inline-flex;align-items:center;justify-content:center;margin-top:14px;padding:4px 6px;border:0;border-radius:6px;background:transparent;color:var(--green);font-size:12px;min-height:30px;cursor:pointer}
@media(max-width:480px){.analysis{padding:12px}.analysis button,.bar{font-size:12px}}
</style>
