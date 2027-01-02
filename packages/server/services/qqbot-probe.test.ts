import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { once } from "node:events";
import { WebSocketServer } from "ws";
import { QQBot } from "@tencent-connect/qqbot-nodejs";
import { registerHooks } from "node:module";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
registerHooks({
  resolve(specifier, context, next) {
    if (specifier.startsWith(".") && context.parentURL && !/\.(ts|js|json)$/.test(specifier)) {
      const url = new URL(specifier + ".ts", context.parentURL);
      if (existsSync(fileURLToPath(url))) return next(url.href, context);
    }
    return next(specifier, context);
  },
});
const { bind, push, stageKey, safeError, reserveImmediate } = await import("./qqbot-probe.service.ts");
const { closeDatabaseForRestore } = await import("../database/client.ts");

for (const scope of ["c2c", "group"])
  test(scope + " official SDK loopback", { timeout: 6000 }, async (t) => {
    const requests = [];
    let tokens = 0,
      deny = false;
    const server = createServer(async (req, res) => {
      res.setHeader("content-type", "application/json");
      const send = (data) => res.end(JSON.stringify(data));
      if (req.url === "/app/getAppAccessToken") {
        tokens++;
        return send({ access_token: "test-token", expires_in: 7200 });
      }
      if (req.url === "/gateway") return send({ url: baseUrl.replace("http:", "ws:") });
      let data = "";
      for await (const chunk of req) data += chunk;
      requests.push({ path: req.url, body: JSON.parse(data) });
      if (deny) {
        res.statusCode = 403;
        return send({ code: 123456, message: "sensitive-test-data" });
      }
      send({ id: "outbound", timestamp: Date.now() });
    });
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    const baseUrl = "http://127.0.0.1:" + server.address().port;
    const wss = new WebSocketServer({ server });
    wss.on("connection", (ws) => {
      const send = (packet) => ws.send(JSON.stringify(packet));
      send({ op: 10, d: { heartbeat_interval: 30000 } });
      ws.on("message", (raw) => {
        if (JSON.parse(raw).op !== 2) return;
        send({ op: 0, s: 1, t: "READY", d: { session_id: "local", user: { id: "123" } } });
        let s = 1;
        function event(kind, content) {
          send({
            op: 0,
            s: ++s,
            t: kind === "group" ? "GROUP_AT_MESSAGE_CREATE" : "C2C_MESSAGE_CREATE",
            d: {
              id: "msg-" + s,
              content,
              timestamp: new Date().toISOString(),
              group_openid: "group-id",
              author: { user_openid: "user-id", member_openid: "member-id" },
            },
          });
        }
        event(scope, "绑定 wrong");
        event(scope === "group" ? "c2c" : "group", "绑定 abc");
        event(scope, scope === "group" ? "<@!123> 绑定 abc" : "绑定 abc");
        event(scope, "绑定 abc");
      });
    });
    const make = () =>
      new QQBot({
        baseUrl,
        tokenBaseUrl: baseUrl,
        appId: "123",
        appSecret: "local",
        reconnect: { maxAttempts: 0 },
      });
    const bot = make(),
      restarted = make();
    t.after(() => {
      bot.stop();
      restarted.stop();
      for (const ws of wss.clients) ws.terminate();
      wss.close();
      server.closeAllConnections();
      server.close();
    });
    const binding = bind(bot, scope, "abc", 3000);
    const running = bot.start();
    const target = await Promise.race([binding, running]);
    assert.equal(target.scope, scope);
    assert.equal(requests[0].body.msg_id, "msg-4");
    bot.stop();
    await running;
    await push(restarted, { ...target, msgId: "stale", eventId: "stale" }, "day-1");
    assert.equal(tokens, 2);
    assert.equal(requests.length, 2);
    for (const { path } of requests)
      assert.equal(path, scope === "group" ? "/v2/groups/group-id/messages" : "/v2/users/user-id/messages");
    assert.equal("msg_id" in requests[1].body, false);
    assert.equal("event_id" in requests[1].body, false);
    deny = true;
    await assert.rejects(push(restarted, target, "denied"), (err) => {
      const result = safeError(err);
      assert.equal(result.http, 403);
      assert.equal(result.code, 123456);
      assert.ok(!JSON.stringify(result).includes("sensitive-test-data"));
      return true;
    });
  });
test("65-minute and multi-day gates", () => {
  const b = { boundAt: 0 };
  for (const when of [1000, 300000, 3900000, 86400000, 172800000])
    assert.equal(stageKey("immediate", b, when), "immediate");
  assert.throws(() => stageKey("late", b, 3600000));
  assert.equal(stageKey("late", b, 3900000), "late");
  assert.throws(() => stageKey("daily", b, 86399999));
  assert.equal(stageKey("daily", b, 86400000), "day-1");
  assert.equal(stageKey("daily", b, 172800000), "day-2");
});

test("probe sessions are private to the administrator and revoked on clear", async (t) => {
  const { probeRequest } = await import("./qqbot-probe.service.ts");
  const { mkdtemp, rm } = await import("node:fs/promises");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const storage = await mkdtemp(join(tmpdir(), "qq-probe-"));
  const prior = process.env.STORAGE_DIR;
  process.env.STORAGE_DIR = storage;
  t.after(async () => {
    closeDatabaseForRestore();
    if (prior === undefined) delete process.env.STORAGE_DIR;
    else process.env.STORAGE_DIR = prior;
    await rm(storage, { recursive: true, force: true });
  });
  t.mock.method(QQBot.prototype, "start", function () {
    this.emit("ready", {});
    return new Promise(() => {});
  });
  const input = { action: "connect", appId: "123", appSecret: "local-only", scope: "c2c", environment: "sandbox" };
  assert.throws(() => probeRequest("admin", { ...input, appId: "../x" }));
  const { id } = probeRequest("admin", input);
  const status = { action: "status", id };
  assert.throws(() => probeRequest("other", status));
  for (let n = 0; n < 50 && probeRequest("admin", status).busy; n++)
    await new Promise((resolve) => setTimeout(resolve, 10));
  const result = probeRequest("admin", status);
  assert.equal(result.verified, true);
  assert.ok(!JSON.stringify(result).includes(input.appSecret));
  probeRequest("admin", { action: "clear", id });
  assert.throws(() => probeRequest("admin", status));
});

test("binding reports mismatches, accepts a bare code and rejects unrelated text", async () => {
  const { EventEmitter } = await import("node:events");
  const bot = new EventEmitter();
  const steps = [];
  const replies = [];
  bot.sendText = async (target) => replies.push(target);
  const done = bind(bot, "c2c", "abc123", 500, undefined, (step) => steps.push(step));
  const send = (content, scope = "c2c", msgId = "msg") =>
    bot.emit(
      "message",
      {},
      {
        content,
        replyTarget: { scope, targetId: "test", msgId },
      },
    );
  send("abc123", "group");
  send("转发 abc123");
  send("绑定  abc123", "c2c", "");
  send("  ABC123\u200b ");
  send("绑定 abc123");
  assert.equal((await done).targetId, "test");
  assert.deepEqual(steps, ["scope", "mismatch", "missing", "reply"]);
  assert.equal(replies.length, 1);
});

test("a matching binding code reports QQ reply failures without exposing message text", async () => {
  const { EventEmitter } = await import("node:events");
  const bot = new EventEmitter();
  bot.sendText = async () => {
    throw Object.assign(new Error("private"), { httpStatus: 403, bizCode: 123 });
  };
  const done = bind(bot, "group", "abc123", 500);
  bot.emit(
    "message",
    {},
    { content: "<@!Bot123> 绑定码：　ABC123", replyTarget: { scope: "group", targetId: "group", msgId: "msg" } },
  );
  await assert.rejects(done, (err) => {
    const result = safeError(err);
    assert.equal(result.http, 403);
    assert.equal(result.code, 123);
    assert.match(result.reason, /回复失败/);
    assert.doesNotMatch(JSON.stringify(result), /private/);
    return true;
  });
});

test("QR refresh, cancellation, and credentials stay on the server", async () => {
  const { scanCredentials } = await import("./qqbot-scan.ts");
  const controller = new AbortController();
  const images = [];
  let events;
  const pending = scanCredentials(
    controller.signal,
    (image) => images.push(image),
    (callbacks, options) => {
      assert.equal(options.displayQrCodeToConsole, false);
      events = callbacks;
      callbacks.onQrDisplayed("https://q.qq.com/one");
      callbacks.onQrExpired();
      callbacks.onQrDisplayed("https://q.qq.com/two");
      return () => {};
    },
  );
  assert.match(images[0], /^data:image\/gif;base64,/);
  assert.equal(images[1], undefined);
  assert.notEqual(images[0], images[2]);
  controller.abort();
  await assert.rejects(pending);
  events.onQrDisplayed("https://q.qq.com/old");
  assert.equal(images.length, 3);
});

test("scanned OpenID binds only the correct private target and preserves repeat timing", async (t) => {
  const { probeRequest } = await import("./qqbot-probe.service.ts");
  const { decryptAiSecret } = await import("./ai-secret.service.ts");
  const { mkdtemp, readdir, readFile, rm } = await import("node:fs/promises");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const storage = await mkdtemp(join(tmpdir(), "stock-qr-"));
  const prior = process.env.STORAGE_DIR;
  process.env.STORAGE_DIR = storage;
  t.after(async () => {
    closeDatabaseForRestore();
    if (prior === undefined) delete process.env.STORAGE_DIR;
    else process.env.STORAGE_DIR = prior;
    await rm(storage, { recursive: true, force: true });
  });
  t.mock.method(QQBot.prototype, "start", function (signal) {
    this.emit("ready", {});
    return new Promise((resolve) => signal.addEventListener("abort", resolve, { once: true }));
  });
  const send = t.mock.method(QQBot.prototype, "sendText", async () => ({}));
  const scan = async (scope, appId, userOpenid) => {
    const { id } = probeRequest(
      "owner",
      { action: "scan", environment: "sandbox", scope },
      async (signal, display) => {
        display("data:image/gif;base64,local");
        return { appId, appSecret: "never-return", userOpenid };
      },
    );
    const check = () => probeRequest("owner", { id, action: "status" });
    assert.match(check().qrImage, /^data:image/);
    let state;
    for (let n = 0; n < 100; n++) {
      await new Promise((resolve) => setTimeout(resolve, 10));
      state = check();
      if (!state.busy || state.codeText) break;
    }
    assert.equal(state.verified, true);
    assert.equal(state.qrImage, undefined);
    assert.doesNotMatch(JSON.stringify(state), /never-return|private-id/);
    probeRequest("owner", { action: "clear", id });
    return state;
  };
  assert.equal((await scan("c2c", "123", "private-id")).bound, true);
  const dir = join(storage, "qqbot-probe");
  const file = join(
    dir,
    (await readdir(dir)).find((x) => x.endsWith(".json")),
  );
  const read = async () => JSON.parse(decryptAiSecret(await readFile(file, "utf8")));
  const first = await read();
  assert.equal(first.targetId, "private-id");
  const config = { appId: "123", appSecret: "unused", environment: "sandbox", scope: "c2c" };
  const now = Date.now();
  const attempts = await Promise.all(Array.from({ length: 6 }, async () => reserveImmediate(config, first, now)));
  assert.equal(attempts.filter((x) => x.allowed).length, 1);
  closeDatabaseForRestore();
  assert.deepEqual(reserveImmediate(config, { ...first, boundAt: now + 1 }, now + 59999), {
    allowed: false,
    until: now + 60000,
  });
  assert.equal(reserveImmediate(config, first, now + 60000).allowed, true);
  assert.equal(reserveImmediate(config, { ...first, targetId: "different" }, now).allowed, true);
  assert.equal(reserveImmediate({ ...config, environment: "production" }, first, now).allowed, true);
  assert.equal((await scan("c2c", "123", "private-id")).bound, true);
  assert.deepEqual(await read(), first);
  assert.equal((await scan("c2c", "123", "private-id-2")).bound, true);
  assert.equal((await read()).targetId, "private-id-2");
  const group = await scan("group", "123", "private-id");
  assert.equal(group.bound, false);
  assert.match(group.codeText, /^绑定 /);
  const missing = await scan("c2c", "555", undefined);
  assert.equal(missing.bound, false);
  assert.match(missing.codeText, /^绑定 /);
  assert.equal(send.mock.calls.length, 0);
  const { writeFile } = await import("node:fs/promises");
  const { encryptAiSecret } = await import("./ai-secret.service.ts");
  const aged = { ...(await read()), boundAt: Date.now() - 90000000 };
  await writeFile(file, encryptAiSecret(JSON.stringify(aged)));
  const { id } = probeRequest("owner", { action: "connect", ...config });
  const wait = async () => {
    for (let i = 0; i < 100; i++) {
      const state = probeRequest("owner", { action: "status", id });
      if (!state.busy) return state;
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    assert.fail("probe did not finish");
  };
  assert.equal((await wait()).bound, true);
  const attempt = (stage) => probeRequest("owner", { action: "push", stage, id });
  attempt("immediate");
  assert.throws(() => attempt("immediate"));
  assert.ok((await wait()).immediateWaitMs > 0);
  attempt("immediate");
  assert.match((await wait()).reason, /过于频繁/);
  assert.equal(send.mock.calls.length, 1);
  attempt("daily");
  assert.match((await wait()).result, /已受理/);
  attempt("daily");
  assert.match((await wait()).reason, /停止重复投递/);
  assert.equal(send.mock.calls.length, 2);
  assert.deepEqual(await read(), aged);
  const { updatePushSettings, sendPushDigestNow, pushNotificationRunner, getPushSettings } = await import(
    "./push-notification.service.ts"
  );
  t.after(() => pushNotificationRunner.stop());
  const input = {
    channel: "qqbot",
    qqSession: id,
    enabled: true,
    onlyWhenNonEmpty: false,
    schedule: "daily",
    sendHour: 0,
  };
  assert.throws(() => updatePushSettings(input, "different-owner"));
  const view = updatePushSettings(input, "owner");
  assert.equal(view.qqbot.scope, "c2c");
  assert.doesNotMatch(JSON.stringify(view), /private-id|unused|qqbotEncrypted/);
  await pushNotificationRunner.tick();
  assert.equal(send.mock.calls.length, 3);
  updatePushSettings(input, "owner");
  await pushNotificationRunner.tick();
  assert.equal(send.mock.calls.length, 3);
  probeRequest("owner", { action: "clear", id });
  assert.equal((await sendPushDigestNow()).sent, true);
  assert.equal(send.mock.calls[3].arguments[0].targetId, aged.targetId);
  updatePushSettings({ channel: "qqbot", clearQQ: true, enabled: true }, "owner");
  assert.equal(getPushSettings().qqbot, null);
  assert.equal(getPushSettings().enabled, false);
  const { sendQQDigest } = await import("./qqbot-delivery.ts");
  const groupConfig = encryptAiSecret(
    JSON.stringify({ config: { ...config, scope: "group" }, target: { ...aged, scope: "group" } }),
  );
  await sendQQDigest(groupConfig, { title: "提醒 2 项", text: "家庭私密明细" });
  assert.equal(send.mock.calls[4].arguments[1], "提醒 2 项");
  assert.equal((await readdir(dir)).filter((x) => x.endsWith(".json")).length, 1);
});
