<script setup lang="ts">
import { computed, ref } from "vue";
import { Check,LoaderCircle,MapPin } from "@lucide/vue";
import { request } from "../../utils/api";
import FormSelect from "./FormSelect.vue";

import StoragePlacePhoto from "../StoragePlacePhoto.vue";
import type {StoragePlace as Place} from "../../types/api";
type WhereLocation = { id: string; name: string; storagePlaces?: Place[] };

const props = withDefaults(defineProps<{
  locations: WhereLocation[];
  locationId: string;
  placeId: string;
  lockLocation?: boolean;
  label?: string;
}>(), {
  lockLocation: false,
  label: "放在哪里"
});

const emit = defineEmits<{
  "update:locationId": [value: string];
  "update:placeId": [value: string];
  created: [];
}>();

const suggestions = ["冰箱", "药箱", "橱柜", "阳台"];
const creating = ref(false);
const customName = ref("");
const saving = ref("");
const error = ref("");

const activeLocation = computed(
  () => props.locations.find((location) => location.id === props.locationId) || props.locations[0] || null
);
const places = computed(() => activeLocation.value?.storagePlaces || []);
const optionCount = computed(() =>
  props.locations.reduce((sum, location) => sum + 1 + (location.storagePlaces?.length || 0), 0)
);
const useChips = computed(() => props.locations.length > 0 && props.locations.length <= 8 && optionCount.value <= 12);

const choices = computed(() => {
  const locations = props.lockLocation && activeLocation.value ? [activeLocation.value] : props.locations;
  return locations.flatMap((location) => {
    const placeChoices = (location.storagePlaces || []).map((place) => ({
      key: `place:${place.id}`,
      locationId: location.id,
      placeId: place.id,
      photo:place.hasPhoto?place:null,
      locationName:location.name,
      label: locations.length > 1 ? `${location.name} · ${place.name}` : place.name
    }));
    const wholeLocation = {
      key: `loc:${location.id}`,
      locationId: location.id,
      placeId: "",
      photo:null,
      locationName:location.name,
      label: placeChoices.length ? location.name : `就放在${location.name}`
    };
    return [wholeLocation, ...placeChoices];
  });
});

const selectedPlace=computed(()=>places.value.find(place=>place.id===props.placeId));
const photoFor=(id:string)=>places.value.find(place=>place.id===id&&place.hasPhoto);
const selectedKey = computed(() => (props.placeId ? `place:${props.placeId}` : `loc:${props.locationId}`));

function choose(locationId: string, placeId: string) {
  creating.value = false;
  error.value = "";
  if (locationId !== props.locationId) emit("update:locationId", locationId);
  if (placeId !== props.placeId) emit("update:placeId", placeId);
}

async function createPlace(name: string) {
  const nextName = name.trim();
  const locationId = activeLocation.value?.id || "";
  if (!nextName || !locationId || saving.value) return;
  saving.value = nextName;
  error.value = "";
  try {
    const result = await request<{ storagePlaceId: string }>(`locations/${locationId}/storage-places`, {
      method: "POST",
      body: JSON.stringify({ name: nextName })
    });
    if (locationId !== props.locationId) emit("update:locationId", locationId);
    emit("update:placeId", result.storagePlaceId);
    customName.value = "";
    creating.value = false;
    emit("created");
  } catch (err) {
    error.value = err instanceof Error ? err.message : "创建位置失败";
  } finally {
    saving.value = "";
  }
}
</script>

<template>
  <div class="field span-2">
    <span>{{ label }}</span>

    <div v-if="useChips" class="choice-chips where-choices" role="group" :aria-label="label">
      <div v-for="choice in choices" :key="choice.key" class="where-choice" :class="{active:selectedKey===choice.key}">
        <StoragePlacePhoto v-if="choice.photo" :place="choice.photo" :description="choice.locationName" :size="32"/>
        <button type="button" :aria-pressed="selectedKey===choice.key" @click="choose(choice.locationId,choice.placeId)">{{choice.label}}</button>
      </div>
      <button v-if="places.length" type="button" :class="{ active: creating }" @click="creating = !creating">
        新位置
      </button>
    </div>

    <template v-else-if="locations.length">
      <FormSelect
        v-if="!lockLocation && locations.length > 1"
        :model-value="locationId"
        :options="locations.map((location) => ({ value: location.id, label: location.name }))"
        aria-label="存放地点"
        @update:model-value="choose($event, '')"
      />
      <div class="where-selected-place">
      <FormSelect
        :model-value="placeId"
        :options="[{ value: '', label: '不具体到某个位置' }, ...places.map((place) => ({ value: place.id, label: place.name }))]"
        aria-label="具体位置"
        @update:model-value="emit('update:placeId', $event)"
      >
        <template #option="{option,selected,select}">
          <div class="where-place-option" :class="{selected}">
            <StoragePlacePhoto v-if="photoFor(option.value)" :place="photoFor(option.value)!" :description="activeLocation?.name" :size="38"/>
            <span v-else class="where-place-photo-placeholder" aria-hidden="true"><MapPin :size="16"/></span>
            <button type="button" class="form-select-option" :aria-pressed="selected" @click="select"><span>{{option.label}}</span><Check :size="16" class="form-select-check" :class="{inactive:!selected}"/></button>
          </div>
        </template>
      </FormSelect>
      <StoragePlacePhoto v-if="selectedPlace?.hasPhoto" :place="selectedPlace" :description="activeLocation?.name" :size="36"/>
      </div>
      <button type="button" class="choice-more" :class="{ active: creating }" @click="creating = !creating">
        {{ creating ? "取消新建" : "新建具体位置" }}
      </button>
    </template>

    <p v-if="useChips && !places.length && activeLocation" class="where-note">
      先放在{{ activeLocation.name }}。点一下就记下常用位置：
    </p>
    <div v-if="!places.length && activeLocation" class="choice-chips">
      <button
        v-for="suggestion in suggestions"
        :key="suggestion"
        type="button"
        :disabled="!!saving"
        @click="createPlace(suggestion)"
      >
        <LoaderCircle v-if="saving === suggestion" class="spin" :size="13" />
        {{ suggestion }}
      </button>
      <button type="button" :class="{ active: creating }" @click="creating = !creating">自己写</button>
    </div>

    <div v-if="creating" class="inline-place-creator">
      <input
        v-model.trim="customName"
        maxlength="50"
        placeholder="位置名称，例如：客厅药箱"
        aria-label="新位置名称"
        @keydown.enter.prevent="createPlace(customName)"
      />
      <button type="button" class="quick-action-btn finish" :disabled="!!saving || !customName" @click="createPlace(customName)">
        <LoaderCircle v-if="saving && saving === customName" class="spin" :size="13" />
        记下
      </button>
      <button type="button" class="quick-action-btn" :disabled="!!saving" @click="creating = false">取消</button>
    </div>
    <small v-if="error" class="inline-field-error">{{ error }}</small>
  </div>
</template>

<style scoped>
.where-choices{align-items:center}.where-choice{display:inline-flex;align-items:center;min-width:0;max-width:100%;border:1px solid var(--line);border-radius:8px;background:var(--surface);overflow:visible;padding:2px;gap:2px}
.where-choice.active{border-color:var(--green);background:var(--green-soft)}
.where-choices .where-choice>button{min-height:28px;min-width:0;padding:4px 8px;border:0;background:transparent;color:var(--text);border-radius:6px;font-size:12px;line-height:1.5;white-space:normal;overflow-wrap:anywhere}
.where-choice.active>button{color:var(--green)}.where-choice>button:focus-visible{outline:2px solid var(--green);outline-offset:1px}
.where-selected-place{display:flex;gap:8px;align-items:center;min-width:0}.where-selected-place>.form-select{flex:1;min-width:0}
.where-place-option{display:flex;align-items:center;gap:8px;padding:4px 6px;border-radius:8px;min-width:0}.where-place-option.selected{background:var(--green-soft)}.where-place-option>.form-select-option{flex:1;min-width:0;width:auto;padding:7px 4px;background:transparent;border-radius:6px;white-space:normal}.where-place-option .form-select-option>span{white-space:normal;overflow-wrap:anywhere}
.where-place-photo-placeholder{display:grid;place-items:center;flex-shrink:0;width:38px;height:38px;border-radius:6px;background:var(--surface-soft);color:var(--muted)}
@media(max-width:760px){.where-choices .where-choice>button{font-size:var(--type-caption);padding:4px 7px}.where-place-option{padding:5px 6px}.where-place-option>.form-select-option{min-height:36px}}
</style>
