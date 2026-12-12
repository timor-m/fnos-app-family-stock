// Only operators configure this endpoint. Client requests supply a numeric code.
export async function externalBarcode(barcode: string) {
  const endpoint = process.env.STOCK_BARCODE_URL;
  if (!endpoint || !/^\d{8,14}$/.test(barcode)) return null;
  const url = new URL(endpoint);
  if (url.protocol !== "https:" || url.username || url.password) throw new Error("商品查询地址无效");
  url.searchParams.set("barcode", barcode);
  const token = process.env.STOCK_BARCODE_TOKEN;
  const response = await fetch(url, {
    redirect: "error",
    signal: AbortSignal.timeout(3500),
    headers: token ? { Authorization: "Bearer " + token } : {},
  });
  if (response.status === 404) return null;
  if (!response.ok) throw new Error("商品查询失败");
  const result = (await response.json()) as Record<string, unknown>;
  const field = (key: string, length: number) =>
    typeof result[key] === "string" ? result[key].trim().slice(0, length) : "";
  const name = field("name", 80);
  return name ? { name, brand: field("brand", 50), specification: field("specification", 40) } : null;
}

export async function lookupApiZero(barcode: string, key: string) {
  if (!/^(?:\d{8}|\d{12,14})$/.test(barcode))
    return { suggestion: null, notice: "极数本源仅支持 8、12、13 或 14 位商品码，可手动填写" };
  const url = new URL("https://v1.apizero.cn/api/barcode-lookup");
  url.searchParams.set("barcode", barcode);
  const response = await fetch(url, {
    redirect: "error",
    signal: AbortSignal.timeout(5000),
    headers: key ? { Authorization: "Bearer " + key } : {},
  });
  const payload = await response.json().catch(() => null);
  const code = Number(payload?.code);
  const status = response.ok ? code : response.status;
  if (code === 4030)
    return { suggestion: null, notice: "极数本源今日免费额度已用完，可手动填写" };
  if (code === 4029)
    return { suggestion: null, notice: "查询过快，请稍后重试" };
  if (status === 429 || /限流|额度|频繁|次数|配额|上限/.test(payload?.msg))
    return { suggestion: null, notice: "极数本源查询受限，请稍后重试或手动填写" };
  if ([401, 403, 4011, 4013, 4014, 4015].includes(status) || /密钥|api.?key/i.test(payload?.msg))
    return { suggestion: null, notice: "极数本源鉴权失败，请在「我的 → 商品数据源」检查 API Key" };
  const data = payload?.data;
  if (!response.ok || status !== 0 || !data) throw new Error("商品查询失败");
  if (data.found === false) return { suggestion: null };
  if (data.found !== true || data.barcode !== barcode || typeof data.name !== "string" || !data.name.trim())
    throw new Error("商品数据不完整");
  const field = (value: unknown, size: number) => typeof value === "string" ? value.trim().slice(0, size) : "";
  return {
    suggestion: { name: field(data.name, 80), brand: field(data.brand, 50), specification: field(data.spec, 40) },
    notice: "来自极数本源，请核对商品和包装规格",
  };
}
