import { expect, it, vi } from "vitest";
import { flushPromises, mount } from "@vue/test-utils";
import BarcodeLookup from "../../packages/ui/src/components/BarcodeLookup.vue";
import { request } from "../../packages/ui/src/utils/api";
vi.mock("../../packages/ui/src/utils/api", () => ({ request: vi.fn(), apiUrl: (s: string) => s }));
it("keeps leading zeros and discards a lookup after a family switch", async () => {
  const wrapper = mount(BarcodeLookup, { props: { familyId: "family", modelValue: "00123456" } });
  let resolve!: (value: unknown) => void;
  vi.mocked(request).mockImplementationOnce(
    () =>
      new Promise((r) => {
        resolve = r;
      }),
  );
  await wrapper.get("input").trigger("keydown", { key: "Enter" });
  await flushPromises();
  await wrapper.get("input").trigger("keydown",{key:"Enter"});
  expect(request).toHaveBeenCalledTimes(1);
  expect(request).toHaveBeenCalledWith("inventory/barcode?familyId=family&barcode=00123456");
  await wrapper.setProps({ familyId: "other" });
  resolve({ item: { name: "旧家庭商品", stock: [] } });
  await flushPromises();
  expect(wrapper.text()).not.toContain("旧家庭商品");
  wrapper.unmount();
});

it("offers ApiZero fields only after confirmation and clears suggestions on quota errors", async () => {
  const wrapper = mount(BarcodeLookup, {props:{familyId:"family",modelValue:"6907992512761"}});
  const suggestion={name:"酸奶",brand:"安慕希",specification:"205g*12"};
  vi.mocked(request).mockResolvedValueOnce({suggestion,notice:"来自极数本源，请核对商品和包装规格"});
  await wrapper.get("input").trigger("keydown",{key:"Enter"});
  await flushPromises();
  expect(wrapper.text()).toContain("来自极数本源");
  expect(wrapper.emitted("suggest")).toBeUndefined();
  await wrapper.findAll("button").find(b=>b.text()==="补全空白项")!.trigger("click");
  expect(wrapper.emitted("suggest")?.[0]).toEqual([suggestion]);
  vi.mocked(request).mockResolvedValueOnce({suggestion:null,notice:"极数本源查询受限，请稍后重试或手动填写"});
  await wrapper.get("input").trigger("keydown",{key:"Enter"});
  await flushPromises();
  expect(wrapper.text()).toContain("查询受限");
  expect(wrapper.text()).not.toContain("补全空白项");
  wrapper.unmount();
});

const scanner = vi.hoisted(() => ({ open: vi.fn(), decode: vi.fn() }));
vi.mock("@zxing/browser", () => ({
  BrowserMultiFormatReader: class {
    decodeFromConstraints = scanner.open;
    decodeFromImageUrl = scanner.decode;
  },
}));

it("hands the camera from a pending live scan to Android photo lookup", async () => {
  vi.spyOn(navigator, "userAgent", "get").mockReturnValue("Android FNAppVer/1.38.5");
  let release!: (controls: {stop: () => void}) => void;
  const stop = vi.fn();
  scanner.open.mockReturnValueOnce(new Promise(resolve => { release = resolve; }));
  scanner.decode.mockResolvedValueOnce({getText: () => "synthetic-code"});
  const wrapper = mount(BarcodeLookup, {
    props: {familyId: "family", modelValue: ""}, global: {stubs: {Teleport: true}},
  });
  try {
    await wrapper.findAll("button").find(b => b.text() === "扫码")!.trigger("click");
    await vi.waitFor(() => expect(scanner.open).toHaveBeenCalledOnce());
    const input = wrapper.get('[aria-label="选择条码图片"]');
    expect(input.element.dispatchEvent(new MouseEvent("click", {cancelable:true}))).toBe(false);
    await flushPromises();
    expect(wrapper.find(".quick-camera").exists()).toBe(false);
    release({stop});
    await flushPromises();
    expect(stop).toHaveBeenCalledOnce();
    const gallery = wrapper.get(".quick-camera input");
    Object.defineProperty(gallery.element,"files",{value:[new File(["pixels"],"barcode.jpg",{type:"image/jpeg"})]});
    await gallery.trigger("change");
    expect(scanner.decode).not.toHaveBeenCalled();
    await wrapper.get(".quick-camera .confirm").trigger("click");
    await vi.waitFor(() => expect(scanner.decode).toHaveBeenCalledOnce());
    expect(wrapper.text()).toContain("synthetic-code");
    expect(wrapper.find(".quick-camera").exists()).toBe(false);
    await input.trigger("click");
    await flushPromises();
    expect(wrapper.find(".quick-camera").exists()).toBe(true);
    await wrapper.setProps({familyId:"other"});
    expect(wrapper.find(".quick-camera").exists()).toBe(false);
  } finally {wrapper.unmount();}
});

it("keeps the native barcode image picker on iOS", async () => {
  vi.spyOn(navigator, "userAgent", "get").mockReturnValue("iPhone FNAppVer/1.38.5");
  const wrapper = mount(BarcodeLookup,{props:{familyId:"family",modelValue:""}});
  try {
    const input=wrapper.get('[aria-label="选择条码图片"]');
    expect(input.element.dispatchEvent(new MouseEvent("click",{cancelable:true}))).toBe(true);
    await flushPromises();
    expect(document.querySelector(".quick-camera")).toBeNull();
  }finally{wrapper.unmount();}
});
