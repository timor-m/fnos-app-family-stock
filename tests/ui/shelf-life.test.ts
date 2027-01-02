import { expect, it, vi } from "vitest";
import { flushPromises, mount } from "@vue/test-utils";
import { reactive, nextTick } from "vue";
import { calculateExpirationDate } from "../../packages/shared/expiry";
import ManualIntakeModal from "../../packages/ui/src/components/ManualIntakeModal.vue";
import InventoryEditModal from "../../packages/ui/src/components/InventoryEditModal.vue";
import PhotoIntakeModal from "../../packages/ui/src/components/PhotoIntakeModal.vue";
import ExpiryDateField from "../../packages/ui/src/components/form/ExpiryDateField.vue";
import { request } from "../../packages/ui/src/utils/api";

vi.mock("../../packages/ui/src/utils/api", async original => ({
  ...await original<typeof import("../../packages/ui/src/utils/api")>(), request: vi.fn()
}));

it.each([
  ["2026-10-03", 1, "day", "2026-10-03"],
  ["2026-10-03", 3, "day", "2026-10-05"],
  ["2026-12-31", 3, "day", "2027-01-02"],
  ["2026-10-03", 1, "month", "2026-11-02"],
  ["2026-01-31", 1, "month", "2026-02-28"],
  ["2024-01-31", 1, "month", "2024-02-29"],
  ["2024-02-29", 1, "year", "2025-02-28"],
  ["2026-10-03", 1, "year", "2027-10-02"],
  ["2026-02-29", 1, "day", ""],
  ["2026-10-03", 0, "day", ""],
  ["2026-10-03", -1, "month", ""],
  ["2026-10-03", 1.5, "year", ""],
  ["2026-10-03", 1e10, "day", ""]
] as const)("calculates %s + %i %s", (date,value,unit,result) => {
  expect(calculateExpirationDate(date,{value,unit})).toBe(result);
});

const categories = [{id:"food", key:"food", name:"食品", fields:{
  expirationEnabled:true, enabled:[], required:[], defaultUnit:"盒"
}}];
const global = {stubs:{Teleport:true}};
function batch(expirationDate = "") {
  return reactive({name:"牛奶",categoryId:"food",locationId:"home",storagePlaceId:"",
    quantity:1,unit:"盒",brand:"",specification:"",unitPrice:"",channel:"",lowStockThreshold:"",
    productionDate:"2026-10-03",shelfLifeValue:"",shelfLifeUnit:"day",expirationDate,purchasedAt:""});
}

it("links manual intake, respects presets and clearing, and resets for the next item",async()=>{
  const form=batch();
  const w=mount(ManualIntakeModal,{props:{open:true,form,categories,locations:[],submitting:false,error:""} as any,global});
  try {
    const input=()=>w.get('[aria-label="保质期数值"]');
    await input().setValue("3");
    expect(form.expirationDate).toBe("2026-10-05");
    await w.get(".intake-mode-switch button:last-child").trigger("click");
    expect(w.emitted("switch-photo")?.[0]).toEqual([true]);
    await w.get(".expiry-quick-presets button").trigger("click");
    await w.get(".intake-mode-switch button:last-child").trigger("click");
    expect(w.emitted("switch-photo")?.[1]).toEqual([false]);
    const chosen=form.expirationDate;
    await input().setValue("5");
    expect(form.expirationDate).toBe(chosen);
    await w.get(".expiry-note button").trigger("click");
    expect(form.expirationDate).toBe("2026-10-07");
    await input().setValue("");
    expect(form.expirationDate).toBe("");
    await input().setValue("3");
    w.getComponent(ExpiryDateField).vm.$emit("update:modelValue","");
    form.productionDate="2026-10-04";
    await nextTick();
    expect(form.expirationDate).toBe("");
    const next=batch();
    await w.setProps({form:next});
    await input().setValue("3");
    expect(next.expirationDate).toBe("2026-10-05");
  } finally {w.unmount();}
});

it("preserves historical dates until explicitly restored",async()=>{
  const form=Object.assign(batch("2026-10-06"),{shelfLifeValue:"3"});
  const w=mount(InventoryEditModal,{props:{open:true,item:{name:"牛奶",quantity:1},form,categories,locations:[],submitting:false,error:""} as any,global});
  try {
    await w.get('[aria-label="保质期数值"]').setValue("7");
    expect(form.expirationDate).toBe("2026-10-06");
    await w.get(".expiry-note button").trigger("click");
    expect(form.expirationDate).toBe("2026-10-09");
  } finally {w.unmount();}
});

it.each(["ai","computed","manual"])("handles %s dates in a photo draft",async mode=>{
  const userValues=mode==="manual"?{expirationDate:"2026-10-08",manualFields:["expirationDate"]}:{};
  const candidates=Object.entries({productionDate:"2026-10-03",shelfLife:{value:3,unit:"day"},expirationDate:"2026-10-06"})
    .map(([fieldKey,value])=>({id:fieldKey,fieldKey,value,confidence:0.9,evidence:{},source:fieldKey==="expirationDate"?mode:"ocr_rule"}));
  vi.mocked(request).mockResolvedValueOnce({id:"draft",version:1,status:"needs_review",processingStage:"needs_review",
    locationId:"home",categoryId:"food",userValues,media:[],jobs:[],ocrResults:[],candidates});
  const w=mount(PhotoIntakeModal,{props:{open:false,intakeId:"draft",family:null,selectedLocationId:"",categories} as any,global});
  try {
    await w.setProps({open:true});
    await flushPromises();
    const date=w.getComponent(ExpiryDateField);
    expect(date.props("modelValue")).toBe(mode==="manual"?"2026-10-08":mode==="ai"?"2026-10-06":"2026-10-05");
    if(mode==="ai") expect(date.text()).toContain("请核对包装");
    if(mode!=="computed") await date.get(".expiry-note button").trigger("click");
    expect(w.getComponent(ExpiryDateField).props("modelValue")).toBe("2026-10-05");
  } finally {w.unmount();}
});

it("keeps the real teleported input focused during recalculation",async()=>{
  const form=batch();
  const w=mount(ManualIntakeModal,{attachTo:document.body,props:{open:true,form,categories,locations:[],submitting:false,error:""} as any});
  try {
    await flushPromises();
    const field=document.querySelector<HTMLInputElement>('[aria-label="保质期数值"]')!;
    field.focus();
    for(const value of ["1","12"]){
      field.value=value;
      field.dispatchEvent(new Event("input",{bubbles:true}));
      await nextTick();
      expect(document.activeElement===field).toBe(true);
    }
    expect(form.expirationDate).toBe("2026-10-14");
  } finally {w.unmount();}
});
