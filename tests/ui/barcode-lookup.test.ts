import { afterEach, expect, it, vi } from "vitest";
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
  await wrapper.get("input").trigger("keydown", { key: "Enter" });
  expect(request).toHaveBeenCalledTimes(1);
  expect(request).toHaveBeenCalledWith("inventory/barcode?familyId=family&barcode=00123456");
  await wrapper.setProps({ familyId: "other" });
  resolve({ item: { name: "旧家庭商品", stock: [] } });
  await flushPromises();
  expect(wrapper.text()).not.toContain("旧家庭商品");
  wrapper.unmount();
});

it("offers ApiZero fields only after confirmation and clears suggestions on quota errors", async () => {
  const wrapper = mount(BarcodeLookup, { props: { familyId: "family", modelValue: "6907992512761" } });
  const suggestion = { name: "酸奶", brand: "安慕希", specification: "205g*12" };
  vi.mocked(request).mockResolvedValueOnce({ suggestion, notice: "来自极数本源，请核对商品和包装规格" });
  await wrapper.get("input").trigger("keydown", { key: "Enter" });
  await flushPromises();
  expect(wrapper.text()).toContain("来自极数本源");
  expect(wrapper.emitted("suggest")).toBeUndefined();
  await wrapper
    .findAll("button")
    .find((b) => b.text() === "补全空白项")!
    .trigger("click");
  expect(wrapper.emitted("suggest")?.[0]).toEqual([suggestion]);
  vi.mocked(request).mockResolvedValueOnce({ suggestion: null, notice: "极数本源查询受限，请稍后重试或手动填写" });
  await wrapper.get("input").trigger("keydown", { key: "Enter" });
  await flushPromises();
  expect(wrapper.text()).toContain("查询受限");
  expect(wrapper.text()).not.toContain("补全空白项");
  wrapper.unmount();
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});
const scanner = vi.hoisted(() => ({ sampleVideo: vi.fn(), decodePhoto: vi.fn() }));
vi.mock("../../packages/ui/src/utils/barcodeDecoder", () => scanner);

it("uses one camera for live scanning, torch and a successful lookup with no product", async () => {
  const track = {
    getCapabilities: () => ({ focusMode: ["continuous"], torch: true }),
    applyConstraints: vi.fn(async () => {}),
    stop: vi.fn(),
  };
  const getUserMedia = vi.fn(async () => ({ getVideoTracks: () => [track], getTracks: () => [track] }));
  vi.stubGlobal("navigator", { mediaDevices: { getUserMedia } });
  vi.spyOn(HTMLVideoElement.prototype, "srcObject", "set").mockImplementation(() => {});
  vi.spyOn(HTMLVideoElement.prototype, "play").mockImplementation(async function () {
    Object.defineProperty(this, "videoWidth", { value: 1280 });
  });
  scanner.sampleVideo.mockReturnValue("");
  vi.mocked(request).mockResolvedValueOnce({ offline: false });
  const wrapper = mount(BarcodeLookup, {
    props: {
      familyId: "family",
      modelValue: "",
      "onUpdate:modelValue": (value) => wrapper.setProps({ modelValue: value }),
    },
    global: { stubs: { Teleport: true } },
  });
  try {
    await wrapper
      .findAll("button")
      .find((b) => b.text() === "扫码")!
      .trigger("click");
    await flushPromises();
    expect(track.applyConstraints).toHaveBeenCalledWith({ advanced: [{ focusMode: "continuous" }] });
    await wrapper.get(".torch").trigger("click");
    expect(track.applyConstraints).toHaveBeenCalledWith({ advanced: [{ torch: true }] });
    scanner.sampleVideo.mockReturnValueOnce("00123456");
    await vi.waitFor(() => expect(wrapper.text()).toContain("已识别条码 00123456"));
    expect(wrapper.text()).toContain("条码已保留");
    expect(wrapper.find(".quick-camera").exists()).toBe(false);
    expect(getUserMedia).toHaveBeenCalledOnce();
    expect(track.stop).toHaveBeenCalledOnce();
  } finally {
    wrapper.unmount();
  }
});

it("offers manual and gallery fallback when Android denies access", async () => {
  vi.stubGlobal("navigator", {
    userAgent: "Android FNAppVer/1.38.5",
    mediaDevices: { getUserMedia: vi.fn().mockRejectedValue(new Error("denied")) },
  });
  scanner.decodePhoto.mockResolvedValueOnce("synthetic-code");
  const wrapper = mount(BarcodeLookup, {
    props: { familyId: "family", modelValue: "", start: true },
    global: { stubs: { Teleport: true } },
  });
  try {
    await flushPromises();
    expect(wrapper.text()).toContain("手输");
    expect(wrapper.get('[role="alert"]').text()).toContain("相册");
    const gallery = wrapper.get(".quick-camera input");
    Object.defineProperty(gallery.element, "files", {
      value: [new File(["pixels"], "barcode.jpg", { type: "image/jpeg" })],
    });
    await gallery.trigger("change");
    expect(scanner.decodePhoto).not.toHaveBeenCalled();
    await wrapper.get(".quick-camera .confirm").trigger("click");
    await vi.waitFor(() => expect(scanner.decodePhoto).toHaveBeenCalledOnce());
    expect(wrapper.text()).toContain("synthetic-code");
    expect(wrapper.find(".quick-camera").exists()).toBe(false);
    await wrapper.get('[aria-label="选择条码图片"]').trigger("click");
    await flushPromises();
    expect(wrapper.find(".quick-camera").exists()).toBe(true);
    await wrapper.setProps({ familyId: "other" });
    expect(wrapper.find(".quick-camera").exists()).toBe(false);
  } finally {
    wrapper.unmount();
  }
});

it("keeps the native barcode image picker on iOS", async () => {
  vi.spyOn(navigator, "userAgent", "get").mockReturnValue("iPhone FNAppVer/1.38.5");
  const wrapper = mount(BarcodeLookup, { props: { familyId: "family", modelValue: "" } });
  try {
    const input = wrapper.get('[aria-label="选择条码图片"]');
    expect(input.element.dispatchEvent(new MouseEvent("click", { cancelable: true }))).toBe(true);
    await flushPromises();
    expect(document.querySelector(".quick-camera")).toBeNull();
  } finally {
    wrapper.unmount();
  }
});

it("releases a late camera stream when the user switches to manual input", async () => {
  let accept!: (stream: unknown) => void;
  const stop = vi.fn();
  vi.stubGlobal("navigator", {
    userAgent: "Android FNAppVer/1.38.5",
    mediaDevices: {
      getUserMedia: () =>
        new Promise((resolve) => {
          accept = resolve;
        }),
    },
  });
  const wrapper = mount(BarcodeLookup, {
    attachTo: document.body,
    props: { familyId: "family", modelValue: "", start: true },
    global: { stubs: { Teleport: true } },
  });
  try {
    await flushPromises();
    await wrapper
      .findAll("button")
      .find((b) => b.text() === "手输")!
      .trigger("click");
    accept({ getTracks: () => [{ stop }] });
    await flushPromises();
    expect(stop).toHaveBeenCalledOnce();
    expect(document.activeElement).toBe(wrapper.get('[aria-label="商品条码"]').element);
  } finally {
    wrapper.unmount();
  }
});
