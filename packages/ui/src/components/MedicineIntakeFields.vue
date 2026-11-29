<script setup lang="ts">
import type {MedicineProfile} from '../../../shared/medicine';
const model=defineModel<MedicineProfile>({required:true});
const batchNumber=defineModel<string>('batchNumber',{required:true});
</script>
<template>
  <details class="medicine-intake-fields span-2">
    <summary>药品资料（可稍后补充）</summary>
    <p class="form-hint">入库后可按实际包装记录使用、开封和拆分。包装换算由你按实物确认。</p>
    <div class="form-grid">
      <label class="field"><span>通用名</span><input v-model.trim="model.genericName" maxlength="2000" /></label>
      <label class="field"><span>生产厂家</span><input v-model.trim="model.manufacturer" maxlength="2000" /></label>
      <label class="field span-2"><span>批号</span><input v-model.trim="batchNumber" maxlength="200" /></label>
      <label class="field span-2"><span>说明书 / 用法用量原文</span><textarea v-model="model.instructions" maxlength="10000" rows="3" /></label>
      <label class="field span-2"><span>储存要求原文</span><input v-model="model.storageCondition" maxlength="2000" /></label>
    </div>
  </details>
</template>
