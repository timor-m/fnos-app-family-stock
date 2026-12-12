<script setup lang="ts">
import {computed,ref} from 'vue';
import {ChevronUp,ChevronDown} from '@lucide/vue';
import {charts,defaultHome,homeActions,homeModules,limits,hasPermanentModule,type HomeModule,type HomeAction,type HomePreferences} from '../../../shared/home';
import ModalFrame from './form/ModalFrame.vue';
import {request} from '../utils/api';

const props=defineProps<{familyId:string;familyName:string;preferences?:HomePreferences}>();
const emit=defineEmits<{close:[];saved:[value:HomePreferences]}>();
const templates:Record<string,HomePreferences>={
  '日常（默认）':defaultHome,
  '补货':{modules:['low','expiry','shortcuts','metrics','analysis','recent'],actions:['scan','receipt','inventory'],chart:'expiry',limit:8},
  '精简':{modules:['shortcuts','metrics','expiry'],actions:['manual','inventory','messages'],chart:'category',limit:3}
};
const draft=ref<HomePreferences>(defaultHome);
const order=ref<HomeModule[]>([]);
const busy=ref(false),error=ref('');
function apply(value:HomePreferences){
  draft.value={...value,modules:[...value.modules],actions:[...value.actions]};
  order.value=[...value.modules,...defaultHome.modules.filter(key=>!value.modules.includes(key))];
}
apply(props.preferences??defaultHome);
const visible=computed(()=>order.value.filter(key=>draft.value.modules.includes(key)));
function matches(value:HomePreferences){
  return value.chart===draft.value.chart&&value.limit===draft.value.limit
    &&value.modules.join()===visible.value.join()&&value.actions.join()===draft.value.actions.join();
}
function move(index:number,direction:number){
  const list=order.value;
  const target=list.indexOf(visible.value[index+direction]);
  const from=list.indexOf(visible.value[index]);
  if(target>=0)[list[from],list[target]]=[list[target],list[from]];
}
function toggle(key:HomeAction){
  const list=draft.value.actions;
  if(list.includes(key))list.splice(list.indexOf(key),1);
  else if(list.length<4)list.push(key);
}
const warning=computed(()=>!hasPermanentModule(visible.value)?'请保留至少一个常显模块，如库存概况。':
  visible.value.includes('shortcuts')&&!draft.value.actions.length?'请至少选择一个快捷入口。':'');
async function save(){
  if(busy.value||warning.value)return;
  busy.value=true;
  error.value='';
  try{
    const preferences={...draft.value,modules:visible.value,actions:draft.value.actions.length?draft.value.actions:defaultHome.actions};
    const result=await request<HomePreferences>('home-preferences',{method:'POST',body:JSON.stringify({familyId:props.familyId,preferences})});
    emit('saved',result);
  }catch(e){error.value=e instanceof Error?e.message:'保存失败，请重试';}
  finally{busy.value=false;}
}
</script>

<template>
  <ModalFrame :open="true" :busy="busy" title="自定义首页" :description="'仅调整我在「'+familyName+'」的首页'" panel-class="stock-form-modal" @close="emit('close')">
    <form class="stock-modal-form" @submit.prevent="save">
      <div class="stock-modal-content home-editor">
        <section><h3>套用布局</h3>
          <div class="choices"><button v-for="(value,name) in templates" :key="name" type="button" :aria-pressed="matches(value)" @click="apply(value)">{{ name }}</button></div>
        </section>
        <section><h3>显示与排序</h3><p>衣橱、订阅和维护按数据展示。隐藏模块不影响提醒。</p>
          <div v-for="key in order" :key="key" class="module">
            <label><input v-model="draft.modules" type="checkbox" :value="key">{{ homeModules[key] }}</label>
            <template v-if="visible.includes(key)">
              <button type="button" :aria-label="'上移'+homeModules[key]" :disabled="visible[0]===key" @click="move(visible.indexOf(key),-1)"><ChevronUp :size="17"/></button>
              <button type="button" :aria-label="'下移'+homeModules[key]" :disabled="visible.at(-1)===key" @click="move(visible.indexOf(key),1)"><ChevronDown :size="17"/></button>
            </template>
          </div>
        </section>
        <section v-if="visible.includes('shortcuts')"><h3>快捷入口</h3><p>按选择顺序显示，最多 4 个。再次点击可取消。</p>
          <div class="choices"><button v-for="(text,key) in homeActions" :key="key" type="button" :aria-pressed="draft.actions.includes(key)" :disabled="draft.actions.length===4&&!draft.actions.includes(key)" @click="toggle(key)"><b v-if="draft.actions.includes(key)">{{ draft.actions.indexOf(key)+1 }} </b>{{ text }}</button></div>
        </section>
        <section v-if="visible.includes('analysis')"><h3>默认分析</h3>
          <div class="choices"><button v-for="(text,key) in charts" :key="key" type="button" :aria-pressed="draft.chart===key" @click="draft.chart=key">{{ text }}</button></div>
        </section>
        <section v-if="visible.some(k=>['expiry','low','recent'].includes(k))"><h3>临期、低库存和最近入库各显示</h3>
          <div class="choices"><button v-for="n in limits" :key="n" type="button" :aria-pressed="draft.limit===n" @click="draft.limit=n">{{ n }} 条</button></div>
        </section>
      </div>
      <footer class="modal-footer">
        <p v-if="warning||error" role="alert" class="form-error">{{ warning||error }}</p>
        <button type="button" class="cancel-button" :disabled="busy" @click="emit('close')">取消</button>
        <button type="submit" class="primary-button" :disabled="busy||!!warning">{{ busy?'保存中…':'保存首页' }}</button>
      </footer>
    </form>
  </ModalFrame>
</template>

<style scoped>
.home-editor{display:flex;flex-direction:column;gap:18px}
.home-editor section{flex:none;min-width:0}
.home-editor h3{font-size:14px;margin:0 0 8px}
.home-editor p{font-size:12px;color:var(--muted);margin:0 0 8px;line-height:1.5}
.choices,.module{display:flex;align-items:center;gap:6px}
.choices{flex-wrap:wrap}
.home-editor button{color:var(--text);font-size:13px;background:var(--surface-soft);border:1px solid var(--line);border-radius:8px;min-height:36px;padding:0 10px}
.home-editor button[aria-pressed=true]{background:var(--green-soft);color:var(--green);border-color:currentColor}
.home-editor button:disabled{opacity:.42}
.module{border-bottom:1px solid var(--line)}
.module label{display:flex;flex:1;align-items:center;gap:9px;font-size:14px;min-height:42px;cursor:pointer}
.module input{width:17px;height:17px;accent-color:var(--green);margin:0}
.module button{display:grid;place-items:center;background:transparent;border:0}
.module button:enabled:hover{background:var(--surface-soft)}
</style>
