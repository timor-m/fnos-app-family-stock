<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, watch } from "vue";
import { Camera, Trash2, CheckCircle2, LoaderCircle, TriangleAlert } from "@lucide/vue";
import ChoiceChips from "./form/ChoiceChips.vue";
import FormField from "./form/FormField.vue";
import ModalFrame from "./form/ModalFrame.vue";

type ManageMode =
  | "create-family"
  | "rename-family"
  | "create-location"
  | "rename-location"
  | "create-storage-place"
  | "rename-storage-place";

const props = defineProps<{
  open: boolean;
  mode: ManageMode;
  name: string;
  kind: string;
  currentFamilyName?: string;
  parentLocationName?: string;
  submitting: boolean;
  error: string;
  photoUrl?: string;
  photoFile?: File|null;
  removePhoto?: boolean;
}>();

const emit = defineEmits<{
  (event: "update:name", value: string): void;
  (event: "update:kind", value: string): void;
  (event: "close"): void;
  (event: "submit"): void;
  (event: "update:photoFile",file:File|null):void;
  (event: "update:removePhoto",remove:boolean):void;
}>();

const photoPreview=ref(''),photoError=ref('');
watch(()=>props.photoFile,file=>{if(photoPreview.value)URL.revokeObjectURL(photoPreview.value);photoPreview.value=file?URL.createObjectURL(file):'';});
watch(()=>props.open,()=>{photoError.value='';});
onBeforeUnmount(()=>{if(photoPreview.value)URL.revokeObjectURL(photoPreview.value);});
const displayedPhoto=computed(()=>photoPreview.value||(!props.removePhoto?props.photoUrl:'')||'');
function choosePhoto(event:Event){
 const input=event.target as HTMLInputElement,file=input.files?.[0];input.value='';if(!file)return;
 if(!['image/jpeg','image/png'].includes(file.type)){photoError.value='请选择 JPG 或 PNG 照片';return;}
 if(file.size>8*1024**2){photoError.value='请选择 8 MB 以内的照片';return;}
 photoError.value='';emit('update:photoFile',file);emit('update:removePhoto',false);
}
function removeSelectedPhoto(){photoError.value='';emit('update:photoFile',null);emit('update:removePhoto',true);}
const nameInput = ref<HTMLInputElement | null>(null);

const title = computed(() => {
  if (props.mode === "create-family") return "新增家庭";
  if (props.mode === "rename-family") return "重命名家庭";
  if (props.mode === "rename-location") return "重命名地点";
  if (props.mode === "create-storage-place") return "新增细分存放位置";
  if (props.mode === "rename-storage-place") return "编辑存放位置";
  return "新增地点";
});

const isFamilyMode = computed(() => props.mode.includes("family"));
const isStoragePlaceMode = computed(() => props.mode.includes("storage-place"));

const helperText = computed(() => {
  if (isFamilyMode.value) return "家庭用于隔离成员和库存数据";
  if (isStoragePlaceMode.value) return `归属于“${props.parentLocationName || "当前地点"}”，例如厨房冰箱、客厅药箱、储物间二层`;
  return `归属于${props.currentFamilyName || "当前家庭"}`;
});

const fieldLabel = computed(() => {
  if (isFamilyMode.value) return "家庭名称";
  if (isStoragePlaceMode.value) return "存放位置名称";
  return "地点名称";
});

const placeholder = computed(() => {
  if (isFamilyMode.value) return "例如：上海的家";
  if (isStoragePlaceMode.value) return "例如：厨房冰箱 / 客厅电视柜 / 储物间二层";
  return "例如：广西老家";
});

watch(
  () => props.open,
  async (open) => {
    if (open) {
      await nextTick();
      nameInput.value?.focus();
    }
  }
);
</script>

<template>
  <ModalFrame panel-class="settings-dialog" :busy="submitting" :open="open" :title="title" :description="helperText" title-id="manage-title" compact @close="emit('close')">
    <form class="intake-form" @submit.prevent="emit('submit')">
      <div class="form-grid">
        <div v-if="mode==='create-location'" class="field span-2 management-family"><span>所属家庭</span><strong class="management-family-name">{{currentFamilyName||'未选择家庭'}}</strong><small>地点及其存放位置对该家庭成员可见</small></div>
        <FormField :label="fieldLabel" required span>
          <input
            ref="nameInput"
            :value="name"
            :disabled="submitting"
            required
            maxlength="50"
            :placeholder="placeholder"
            @input="emit('update:name', ($event.target as HTMLInputElement).value.trim())"
          />
        </FormField>
        <div v-if="mode === 'create-location'" class="field span-2">
          <span>地点类型</span>
          <ChoiceChips
            :model-value="kind"
            :options="[{ value: 'home', label: '住宅' }, { value: 'storage', label: '仓储' }, { value: 'other', label: '其他' }]"
            aria-label="地点类型"
            @update:model-value="emit('update:kind', $event)"
          />
        </div>
      </div>

      <section v-if="isStoragePlaceMode" class="place-photo-field" aria-label="存放位置照片">
        <div class="place-photo-title"><strong>位置照片 <small>可选</small></strong><p>拍下柜子或抽屉，方便家人辨认</p></div>
        <div class="place-photo-editor"><div class="place-photo-preview"><img v-if="displayedPhoto" :src="displayedPhoto" alt="存放位置照片预览"/><Camera v-else :size="24" aria-hidden="true"/></div><div class="place-photo-tools"><label class="secondary-action" :class="{disabled:submitting}"><Camera :size="14" aria-hidden="true"/>{{displayedPhoto?'更换照片':'添加照片'}}<input type="file" accept="image/jpeg,image/png" aria-label="选择存放位置照片" :disabled="submitting" @change="choosePhoto"/></label><button v-if="displayedPhoto" class="place-photo-remove" type="button" :disabled="submitting" @click="removeSelectedPhoto"><Trash2 :size="14" aria-hidden="true"/>移除照片</button><small>JPG / PNG · 最大 8 MB<br/>保存时自动压缩</small></div></div>
        <p v-if="photoError" class="form-error" role="alert">{{photoError}}</p>
      </section>
      <p v-if="error" class="form-error"><TriangleAlert :size="16" />{{ error }}</p>

      <footer class="modal-footer">
        <button class="cancel-button" type="button" :disabled="submitting" @click="emit('close')">取消</button>
        <button class="primary-button" type="submit" :disabled="submitting">
          <LoaderCircle v-if="submitting" class="spin" :size="18" />
          <CheckCircle2 v-else :size="18" />
          {{ submitting ? "正在保存" : "保存" }}
        </button>
      </footer>
    </form>
  </ModalFrame>
</template>

<style scoped>
.management-family{display:grid;gap:4px}.management-family>small{font-size:var(--type-caption);color:var(--muted);line-height:1.6}
.management-family-name{font-size:13px;font-weight:550;color:var(--text);line-height:1.6;overflow-wrap:anywhere}

.place-photo-field{margin-top:16px;padding-top:14px;border-top:1px solid var(--line);min-width:0}
.place-photo-title strong{font-size:12px;font-weight:550}.place-photo-title strong small{margin-left:4px;font-size:var(--type-caption);color:var(--muted);font-weight:400}.place-photo-title p{margin:5px 0 12px;color:var(--muted);font-size:var(--type-caption);line-height:1.7}
.place-photo-editor{display:flex;gap:14px;align-items:center;min-width:0}.place-photo-preview{width:112px;height:84px;display:grid;place-items:center;flex-shrink:0;background:var(--surface-soft);border:1px solid var(--line);border-radius:9px;overflow:hidden;color:var(--muted)}.place-photo-preview img{width:100%;height:100%;object-fit:cover}
.place-photo-tools{display:flex;flex-wrap:wrap;align-items:center;gap:8px;min-width:0}.place-photo-tools label{position:relative;display:inline-flex;align-items:center;gap:5px;cursor:pointer}.place-photo-tools label.disabled{opacity:.5;cursor:default}.place-photo-tools input{position:absolute;width:1px;height:1px;opacity:0;clip-path:inset(50%);overflow:hidden}.place-photo-tools label:focus-within{outline:2px solid var(--green);outline-offset:2px}
.place-photo-tools>small{flex-basis:100%;font-size:var(--type-caption);line-height:1.6;color:var(--muted)}.place-photo-remove{display:inline-flex;align-items:center;gap:4px;border:0;border-radius:6px;padding:6px 2px;background:transparent;color:var(--muted);font-size:var(--type-caption);cursor:pointer}.place-photo-remove:hover{color:var(--red)}.place-photo-remove:focus-visible{outline:2px solid var(--green);outline-offset:2px}
@media(max-width:760px){.place-photo-preview{width:96px;height:80px}.place-photo-editor{gap:10px}.place-photo-tools{gap:6px}}
</style>
