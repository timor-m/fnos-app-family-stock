import { it, expect, vi, afterEach } from "vitest";
import { reactive } from "vue";
import { mount, flushPromises } from "@vue/test-utils";
import MemberDialog from "../../packages/ui/src/components/MemberDialog.vue";
import { request } from "../../packages/ui/src/utils/api";
vi.mock("../../packages/ui/src/utils/api", () => ({ request: vi.fn() }));
const api = vi.mocked(request);
const wrappers: ReturnType<typeof mount>[] = [];
afterEach(() => {
  wrappers.splice(0).forEach((w) => w.unmount());
  api.mockReset();
});
function setup(local = false) {
  const form = reactive({ familyId: "home", userId: "", displayName: "", role: "member" });
  const w = mount(MemberDialog, {
    props: {
      gatewayMode: !local,
      localMode: local,
      open: true,
      form,
      family: { id: "home", name: "家" },
      error: "",
      submitting: false,
    },
    global: { stubs: { Teleport: true } },
  });
  wrappers.push(w);
  return { w, form };
}
it("filters candidates, clears stale choices and supports manual UID", async () => {
  api.mockResolvedValueOnce([
    { displayName: "Lin", userId: "1001" },
    { displayName: "Chen", userId: "1002" },
  ]);
  const { w, form } = setup();
  await flushPromises();
  expect(api).toHaveBeenCalledWith("families/home/member-candidates");
  const search = w.get("input[type=search]");
  await search.setValue("lin");
  expect(w.findAll(".candidate-list button")).toHaveLength(1);
  await w.get(".candidate-list button").trigger("click");
  expect(form.userId).toBe("1001");
  await search.setValue("1002");
  expect(form.userId).toBe("");
  expect(w.get(".candidate-list").text()).toContain("Chen");
  await w.get(".candidate-list button").trigger("click");
  await w.get(".picker-header button").trigger("click");
  expect(form.userId).toBe("");
  await w.get('[aria-label="飞牛 UID"]').setValue(" 1002 ");
  expect(form.userId).toBe("1002");
  await w.get("form").trigger("submit");
  expect(w.emitted("submit")).toHaveLength(1);
});
it("ignores a previous family response and refreshes after another user visits", async () => {
  let finish;
  api
    .mockReturnValueOnce(new Promise((resolve) => (finish = resolve)))
    .mockResolvedValueOnce([])
    .mockResolvedValueOnce([{ displayName: "New", userId: "42" }]);
  const { w } = setup();
  await w.setProps({ family: { id: "second", name: "其他" } });
  finish([{ displayName: "Old", userId: "3" }]);
  await flushPromises();
  expect(w.text()).not.toContain("Old");
  expect(w.text()).toContain("暂无可添加");
  await w
    .findAll("button")
    .find((b) => b.text() === "刷新")
    .trigger("click");
  await flushPromises();
  expect(w.text()).toContain("New");
});
it("keeps Docker on its local directory", async () => {
  api.mockResolvedValueOnce([]);
  const { w } = setup(true);
  await flushPromises();
  expect(api).toHaveBeenCalledWith("auth/directory");
  expect(w.text()).not.toContain("飞牛");
});
