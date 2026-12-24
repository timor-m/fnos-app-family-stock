import assert from "node:assert/strict";
import test from "node:test";
import { registerHooks } from "node:module";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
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

test("ApiZero uses only the current account's encrypted key, never the custom provider token", async () => {
  const dir = mkdtempSync(join(tmpdir(), "stock-barcode-"));
  process.env.STORAGE_DIR = dir;
  process.env.NODE_ENV = "test";
  delete process.env.STOCK_BARCODE_URL;
  const { getDatabase, closeDatabaseForRestore } = await import("../database/client.ts");
  const { saveBarcodeSettings, barcodeSettings, suggestBarcode } = await import("./barcode-settings.ts");
  const original = globalThis.fetch;
  const code = "6907992512761";
  const key = "test-only-api-key";
  const requests: Array<[string,string|null]> = [];
  try {
    globalThis.fetch = async (url, init) => {
      requests.push([String(url),new Headers(init?.headers).get("authorization")]);
      return Response.json({code:0,data:{found:true,barcode:code,name:"酸奶",brand:"安慕希",spec:"205g*12",price:12}});
    };
    assert.equal((await suggestBarcode("a",code)).suggestion,null);
    assert.throws(()=>saveBarcodeSettings("a",{source:"apizero",apiKey:"x\ny"}));
    assert.deepEqual(saveBarcodeSettings("a",{source:"apizero",apiKey:key}),{source:"apizero",hasKey:true,customAvailable:false});
    assert.ok(!JSON.stringify(getDatabase().prepare("SELECT value_json FROM app_settings").all()).includes(key));
    assert.equal(barcodeSettings("b").hasKey,false);
    saveBarcodeSettings("b",{source:"apizero"});
    await suggestBarcode("b",code);
    saveBarcodeSettings("a",{source:"local"});
    await suggestBarcode("a",code);
    saveBarcodeSettings("a",{source:"apizero"});
    assert.deepEqual((await suggestBarcode("a",code)).suggestion,{name:"酸奶",brand:"安慕希",specification:"205g*12"});
    assert.equal(saveBarcodeSettings("a",{source:"apizero",removeKey:true}).hasKey,false);
    await suggestBarcode("a",code);
    const url="https://v1.apizero.cn/api/barcode-lookup?barcode="+code;
    assert.deepEqual(requests,[[url,null],[url,"Bearer "+key],[url,null]]);
    process.env.STOCK_BARCODE_URL="https://example.test/lookup";
    process.env.STOCK_BARCODE_TOKEN="custom";
    assert.equal(barcodeSettings("new").source,"custom");
    await suggestBarcode("new",code);
    assert.deepEqual(requests.at(-1),["https://example.test/lookup?barcode="+code,"Bearer custom"]);
    await suggestBarcode("b",code);
    assert.deepEqual(requests.at(-1),[url,null]);
  } finally {
    globalThis.fetch=original;
    closeDatabaseForRestore();
    rmSync(dir,{recursive:true,force:true});
  }
});

test("ApiZero distinguishes quota, rejected keys, misses and unrelated products", async () => {
  const {lookupApiZero}=await import("./barcode-provider.ts");
  const original=globalThis.fetch;
  const lookup=()=>lookupApiZero("00123456","");
  try {
    globalThis.fetch=async()=>Response.json({code:429});
    assert.match((await lookup()).notice!,/受限/);
    globalThis.fetch=async()=>Response.json({code:4030},{status:429});
    assert.match((await lookup()).notice!,/今日免费额度/);
    globalThis.fetch=async()=>Response.json({code:4029},{status:429});
    assert.match((await lookup()).notice!,/查询过快/);
    globalThis.fetch=async()=>new Response("",{status:401});
    assert.match((await lookup()).notice!,/API Key/);
    globalThis.fetch=async()=>Response.json({code:0,data:{found:false}});
    assert.equal((await lookup()).suggestion,null);
    globalThis.fetch=async()=>Response.json({code:0,data:{found:true,barcode:"99999999",name:"错误商品"}});
    await assert.rejects(lookup);
    assert.equal((await lookupApiZero("123456789","")).suggestion,null);
  } finally {globalThis.fetch=original;}
});

test("connection checks use draft, own saved key or anonymous sample without changing settings",async()=>{
  const dir=mkdtempSync(join(tmpdir(),"stock-barcode-check-"));
  process.env.STORAGE_DIR=dir;
  const { closeDatabaseForRestore }=await import("../database/client.ts");
  const { testBarcodeConnection,saveBarcodeSettings }=await import("./barcode-settings.ts");
  const original=globalThis.fetch;
  const calls:Array<[string,string|null]>=[];
  try {
    saveBarcodeSettings("a",{source:"apizero",apiKey:"stored"});
    globalThis.fetch=async(url,init)=>{
      calls.push([String(url),new Headers(init?.headers).get("authorization")]);
      return Response.json({code:0,data:{scope:"account",balance:123,found:false}});
    };
    const draft=await testBarcodeConnection("a",{mode:"draft",apiKey:"new"});
    assert.deepEqual(draft,{success:true,message:"连接成功，API Key 有效"});
    assert.equal((await testBarcodeConnection("b",{mode:"saved"})).success,false);
    assert.equal((await testBarcodeConnection("a",{mode:"saved"})).success,true);
    assert.equal((await testBarcodeConnection("a",{mode:"anonymous"})).success,true);
    assert.deepEqual(calls,[
      ["https://v1.apizero.cn/api/user-info","Bearer new"],
      ["https://v1.apizero.cn/api/user-info","Bearer stored"],
      ["https://v1.apizero.cn/api/barcode-lookup?barcode=6907992512761",null],
    ]);
    globalThis.fetch=async()=>Response.json({code:4011,msg:"secret"});
    assert.deepEqual(await testBarcodeConnection("a",{mode:"saved"}),{success:false,message:"密钥验证失败，请核对 API Key"});
    await assert.rejects(testBarcodeConnection("a",{mode:"draft",apiKey:"bad key"}));
  }finally{
    globalThis.fetch=original;
    closeDatabaseForRestore();
    rmSync(dir,{recursive:true,force:true});
  }
});
