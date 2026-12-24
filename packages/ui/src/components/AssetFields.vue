<script setup lang="ts">
import {computed,ref} from 'vue';
import type {AssetInput} from '../../../shared/assets';
import {warrantyEnd} from '../../../shared/assets';
import DateField from './form/DateField.vue';
import FormSelect from './form/FormSelect.vue';
import FormField from './form/FormField.vue';
const props=defineProps<{modelValue:AssetInput;categoryKey?:string;quantity?:number;managedLocked?:boolean}>();
const emit=defineEmits<{'update:modelValue':[value:AssetInput]}>();
const months=ref('');
const suggested=computed(()=>['tool','digital'].includes(props.categoryKey||''));
function patch(values:Partial<AssetInput>){emit('update:modelValue',{...props.modelValue,...values});}
const calculated=computed(()=>warrantyEnd(props.modelValue.warrantyStart,Number(months.value)));
</script>
<template>
  <details class="extra-fields asset-fields" :open="modelValue.managed || undefined">
    <summary>设备与保修（选填）<span v-if="modelValue.managed"> · 按单件管理</span></summary>
    <p class="field-hint">机械设备、家电、工具等可按单件记录。普通物品也可以只填写保修。</p>
    <label class="asset-management-toggle"><input type="checkbox" :checked="modelValue.managed" :disabled="managedLocked || (categoryKey==='medicine' && !modelValue.managed)" @change="patch({managed:($event.target as HTMLInputElement).checked})" />按单件设备管理</label>
    <p v-if="suggested && !modelValue.managed" class="field-hint">此品类适合按单件管理，可分别记录每件设备的保修与状态。</p>
    <p v-if="modelValue.managed && (quantity||1)>1" class="field-hint">将建立 {{quantity}} 件设备档案，先共用以下资料，入库后可逐件修改。</p>
    <div class="form-grid">
      <FormField label="型号"><input :value="modelValue.model" maxlength="200" placeholder="例如 WP-100" @input="patch({model:($event.target as HTMLInputElement).value})" /></FormField>
      <FormField v-if="modelValue.managed && (quantity||1)===1" label="序列号"><input :value="modelValue.serialNumber" maxlength="200" placeholder="选填，无序列号也可管理" @input="patch({serialNumber:($event.target as HTMLInputElement).value})" /></FormField>
      <FormField v-if="modelValue.managed" label="安装位置" span><input :value="modelValue.installationPosition" maxlength="200" placeholder="例如厨房水槽下方，移动设备可留空" @input="patch({installationPosition:($event.target as HTMLInputElement).value})" /></FormField>
      <FormField v-if="modelValue.managed" label="开始使用日期"><DateField :model-value="modelValue.startedAt" aria-label="开始使用日期" @update:model-value="patch({startedAt:$event})" /></FormField>
      <FormField v-if="modelValue.managed && !managedLocked" label="初始状态"><FormSelect :model-value="modelValue.status" :options="[{value:'in_use',label:'在用'},{value:'idle',label:'闲置'}]" aria-label="初始状态" @update:model-value="patch({status:$event as 'in_use'|'idle'})" /></FormField>
      <FormField label="保修起始日"><DateField :model-value="modelValue.warrantyStart" aria-label="保修起始日" @update:model-value="patch({warrantyStart:$event})" /></FormField>
      <FormField label="保修截止日"><DateField :model-value="modelValue.warrantyUntil" aria-label="保修截止日" @update:model-value="patch({warrantyUntil:$event})" /></FormField>
      <FormField label="按保修月数计算" span><div class="asset-months"><input v-model="months" type="number" min="1" max="1200" inputmode="numeric" aria-label="保修月数" placeholder="月数（可选）" /><button type="button" class="secondary-action" :disabled="!calculated" @click="patch({warrantyUntil:calculated})">{{calculated?`采用 ${calculated}`:'先填写起保日和月数'}}</button></div></FormField>
      <FormField label="保修服务方"><input :value="modelValue.warrantyProvider" maxlength="200" placeholder="品牌售后或销售商（选填）" @input="patch({warrantyProvider:($event.target as HTMLInputElement).value})" /></FormField>
      <FormField label="保修说明 / 设备备注" span><textarea :value="modelValue.warrantyNotes" maxlength="2000" rows="2" placeholder="保修范围、服务方式或设备备注（选填）" @input="patch({warrantyNotes:($event.target as HTMLTextAreaElement).value})"></textarea></FormField>
    </div>
  </details>
</template>
<style scoped>
.asset-management-toggle{display:flex;align-items:center;gap:8px;min-height:44px;font-size:13px}.asset-management-toggle input{width:16px;height:16px}.asset-months{display:flex;gap:8px;align-items:center}.asset-months input{min-width:0;flex:1}.asset-months button{flex-shrink:0;font-size:12px}.field-hint{color:var(--muted);font-size:12px;line-height:1.6;margin:8px 0}@media(max-width:480px){.asset-months{flex-wrap:wrap}.asset-months button{min-height:40px}}
</style>
