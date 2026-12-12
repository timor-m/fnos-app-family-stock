<script setup lang="ts">
import {computed,ref,watch} from 'vue';
import {charts,type Chart,type HomeStats} from '../../../shared/home';
import type {Dashboard} from '../types/api';

const props=defineProps<{initial:Chart;stats?:HomeStats;subscriptions:NonNullable<Dashboard['subscriptions']>}>();
const chart=ref(props.initial),expanded=ref(false);
watch(()=>props.initial,value=>{chart.value=value});
watch(()=>[chart.value,props.stats],()=>{expanded.value=false});
const rows=computed(()=>chart.value==='cost'?[]:props.stats?.[chart.value]??[]);
const total=computed(()=>rows.value.reduce((sum,row)=>sum+row.count,0));
const annual=computed(()=>{
  const totals=new Map<string,number>();
  const factors:Record<string,number>={weekly:52,monthly:12,quarterly:4,yearly:1};
  for(const {currency,amountCents,cycle} of props.subscriptions){
    if(currency&&Number.isFinite(amountCents)&&factors[cycle])totals.set(currency,(totals.get(currency)??0)+amountCents*factors[cycle]);
  }
  return totals;
});
</script>

<template>
  <section class="data-section analysis" aria-label="统计分析">
    <header class="section-heading"><h2>统计分析</h2></header>
    <div class="switches">
      <button v-for="(title,key) in charts" :key="key" type="button" :aria-pressed="key===chart" @click="chart=key">{{title}}</button>
    </div>
    <div aria-live="polite">
      <template v-if="chart==='cost'">
        <p v-if="!annual.size">家庭暂无有效订阅</p>
        <template v-else>
          <p>全家有效订阅 · 按当前周期估算，周付按每年 52 次</p>
          <div v-for="[currency,cents] in annual" :key="currency" class="cost">
            <strong>{{currency}}</strong><span>月均 {{(cents/1200).toFixed(2)}}</span><span>年计 {{(cents/100).toFixed(2)}}</span>
          </div>
        </template>
      </template>
      <template v-else>
        <p>{{total?'当前范围 · 共 '+total+' 个在库批次':'当前范围暂无在库批次'}}</p>
        <div v-for="row in rows.slice(0,expanded?rows.length:5)" :key="row.label" class="bar">
          <span :title="row.label">{{row.label}}</span>
          <i><i :style="{width:row.count/total*100+'%'}"/></i>
          <span>{{row.count}} · {{Math.round(row.count/total*100)}}%</span>
        </div>
        <button v-if="rows.length>5" type="button" :aria-expanded="expanded" @click="expanded=!expanded">{{expanded?'收起':'展开全部 '+rows.length+' 项'}}</button>
      </template>
    </div>
  </section>
</template>

<style scoped>
.analysis{padding:16px;font-size:13px;font-variant-numeric:tabular-nums}
.analysis .section-heading{padding:0;margin:0 0 12px;border:none}
.analysis p{font-size:12px;color:var(--muted);margin:12px 0 0}
.switches{display:grid;grid-template-columns:1fr 1fr 1.15fr 1.5fr;padding:3px;border-radius:10px;background:var(--surface-soft)}
.analysis button{padding:0 2px;border:none;min-height:34px;color:var(--green);background:transparent;font-size:13px;border-radius:7px}
.switches button[aria-pressed=false]{color:var(--muted)}
.switches button[aria-pressed=true]{background:var(--surface);font-weight:600;box-shadow:0 1px 4px #0001}
.bar,.cost{display:flex;align-items:center;margin-top:12px;gap:10px}
.bar span:first-child{width:26%;max-width:160px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.bar i{display:block;height:8px;border-radius:5px;flex:1;background:var(--surface-soft)}
.bar i i{background:var(--green)}
.bar span:last-child{min-width:76px;text-align:right}
.cost{flex-wrap:wrap;justify-content:space-between}
@media(max-width:480px){.analysis{padding:12px}.analysis button,.bar,.cost{font-size:12px}}
</style>
