<script setup lang="ts">
import {computed} from 'vue';
import {ArrowUp,ArrowDown,Plus,X,LockKeyhole} from '@lucide/vue';
import {navigationItems,defaultNavigation,type NavigationId} from '../utils/mobile-navigation';
const props=defineProps<{modelValue:NavigationId[]}>();
const emit=defineEmits<{(event:'update:modelValue',value:NavigationId[]):void}>();
const selected=computed(()=>props.modelValue.filter(id=>id!=='locations'));
const available=computed(()=>navigationItems.filter(item=>!props.modelValue.includes(item.id)));
function label(id:NavigationId){return navigationItems.find(item=>item.id===id)?.label||id;}
function toggle(id:NavigationId){
 if(id==='locations')return;
 if(selected.value.includes(id))emit('update:modelValue',[...selected.value.filter(item=>item!==id),'locations']);
 else if(props.modelValue.length<5)emit('update:modelValue',[...selected.value,id,'locations']);
}
function move(index:number,delta:number){
 const items=[...selected.value],target=index+delta;
 if(target<0||target>=items.length)return;
 [items[index],items[target]]=[items[target],items[index]];
 emit('update:modelValue',[...items,'locations']);
}
</script>
<template>
  <div class="navigation-settings">
    <header class="navigation-heading">
      <div><h3>底部导航 <span>{{modelValue.length}} / 5</span></h3><p>按下方顺序显示，调整后自动保存。</p></div>
      <button type="button" class="secondary-action" @click="emit('update:modelValue',[...defaultNavigation])">恢复默认</button>
    </header>

    <ol class="navigation-order" aria-label="已选入口，按从左到右排序">
      <li v-for="(id,index) in selected" :key="id">
        <span class="navigation-number">{{index+1}}</span><span class="navigation-label">{{label(id)}}</span>
        <div class="navigation-actions">
          <button type="button" :aria-label="`上移${label(id)}`" :disabled="index===0" @click="move(index,-1)"><ArrowUp :size="16"/></button>
          <button type="button" :aria-label="`下移${label(id)}`" :disabled="index===selected.length-1" @click="move(index,1)"><ArrowDown :size="16"/></button>
          <button type="button" :aria-label="`移除${label(id)}`" @click="toggle(id)"><X :size="16"/></button>
        </div>
      </li>
      <li class="navigation-fixed"><span class="navigation-number">{{modelValue.length}}</span><span class="navigation-label">我的</span><span class="navigation-fixed-note"><LockKeyhole :size="13"/>固定在最后</span></li>
    </ol>

    <section class="navigation-available" aria-labelledby="navigation-available-heading">
      <header><h3 id="navigation-available-heading">添加入口</h3><span v-if="modelValue.length>=5" role="status">已选满，请先移除一个</span><span v-else>还可添加 {{5-modelValue.length}} 个</span></header>
      <div class="navigation-options">
        <button v-for="item in available" :key="item.id" type="button" :disabled="modelValue.length>=5" :aria-label="`添加${item.label}`" @click="toggle(item.id)"><Plus :size="16"/><span>{{item.label}}</span></button>
      </div>
    </section>
  </div>
</template>
<style scoped>
.navigation-settings{display:grid;gap:20px;width:100%;max-width:640px;min-width:0;margin-inline:auto}
.navigation-heading{display:flex;align-items:flex-start;justify-content:space-between;gap:12px}
.navigation-heading>div{min-width:0}.navigation-settings h3{margin:0;font-size:14px;font-weight:600;line-height:1.5}
.navigation-heading h3 span{margin-left:6px;font-size:12px;font-weight:500;color:var(--green)}
.navigation-heading p{margin:5px 0 0;font-size:12px;line-height:1.6;color:var(--muted)}
.navigation-heading>.secondary-action{flex-shrink:0;white-space:nowrap}
.navigation-order{list-style:none;margin:0;padding:0;overflow:hidden;border:1px solid var(--line);border-radius:10px;background:var(--surface)}
.navigation-order li{display:flex;align-items:center;gap:10px;min-height:50px;padding:7px 10px}
.navigation-order li+li{border-top:1px solid var(--line)}
.navigation-number{display:grid;place-items:center;flex:none;width:22px;height:22px;border-radius:6px;background:var(--green-soft);color:var(--green);font-size:var(--type-caption);font-variant-numeric:tabular-nums}
.navigation-label{flex:1;min-width:0;font-size:14px;line-height:1.5;overflow-wrap:anywhere}
.navigation-actions{display:flex;flex:none;gap:2px}.navigation-actions button{display:grid;place-items:center;width:32px;height:34px;padding:0;border:0;border-radius:7px;background:transparent;color:var(--muted);cursor:pointer}
.navigation-actions button:disabled{opacity:.2;cursor:default}.navigation-actions button:enabled:hover{background:var(--green-soft);color:var(--green)}
.navigation-fixed{background:var(--surface-soft)}.navigation-fixed .navigation-number{background:var(--surface);color:var(--muted)}
.navigation-fixed-note{display:flex;align-items:center;gap:5px;font-size:var(--type-caption);color:var(--muted);white-space:nowrap}
.navigation-available>header{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;margin-bottom:10px}
.navigation-available>header>span{font-size:var(--type-caption);line-height:1.5;color:var(--muted)}
.navigation-options{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}
.navigation-options button{display:flex;align-items:center;gap:7px;min-width:0;min-height:44px;padding:10px 12px;border:1px dashed var(--line-strong);border-radius:9px;background:var(--surface);color:var(--text);font:inherit;font-size:14px;line-height:1.4;text-align:left;cursor:pointer}
.navigation-options button>svg{flex:none;color:var(--green)}.navigation-options button>span{min-width:0;overflow-wrap:anywhere}
.navigation-options button:disabled{opacity:.4;cursor:default}.navigation-options button:enabled:hover{border-color:var(--green);background:var(--green-soft)}
.navigation-settings button:focus-visible{outline:2px solid var(--green);outline-offset:3px}
@media(max-width:360px){.navigation-order li{padding-inline:8px;gap:7px}.navigation-heading{gap:8px}.navigation-options button{padding:9px;gap:6px}}
</style>
