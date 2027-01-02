import {
  BarcodeFormat as Format,
  BinaryBitmap,
  DecodeHintType,
  HybridBinarizer,
  MultiFormatReader,
  RGBLuminanceSource,
} from "@zxing/library";

function reader(hard: boolean) {
  const decoder = new MultiFormatReader();
  const hints = new Map<DecodeHintType, unknown>();
  hints.set(DecodeHintType.POSSIBLE_FORMATS, [
    Format.EAN_13,
    Format.EAN_8,
    Format.UPC_A,
    Format.UPC_E,
    Format.CODE_128,
    Format.QR_CODE,
    Format.ITF,
    Format.CODE_39,
  ]);
  if (hard) hints.set(DecodeHintType.TRY_HARDER, true);
  decoder.setHints(hints);
  return decoder;
}
const fast = reader(false),
  thorough = reader(true);

export function decodePixels({ data, width, height }: ImageData, contrast = false, hard = false) {
  const gray = new Uint8ClampedArray(width * height);
  for (let i = 0, j = 0; i < gray.length; i++, j += 4) {
    const y = data[j + 3] === 0 ? 255 : (data[j] + 2 * data[j + 1] + data[j + 2]) >> 2;
    gray[i] = contrast ? (y - 128) * 1.55 + 128 : y;
  }
  const decoder = hard ? thorough : fast;
  const source = new RGBLuminanceSource(gray, width, height);
  try {
    return decoder.decodeWithState(new BinaryBitmap(new HybridBinarizer(source))).getText();
  } catch {
    return "";
  } finally {
    decoder.reset();
  }
}

// Only read visible pixels. Camera preview uses object-fit: cover and a centered digital zoom.
export function sampleVideo(video: HTMLVideoElement, canvas: HTMLCanvasElement, zoom: number, wide: boolean) {
  const { videoWidth: w, videoHeight: h, clientWidth: vw, clientHeight: vh } = video;
  if (!w || !h || !vw || !vh) return "";
  const scale = Math.min(w / vw, h / vh) / zoom;
  const sw = (wide ? vw : Math.min(vw * 0.88, vh * 0.86)) * scale;
  const sh = (wide ? vh * 0.8 : Math.min(vw * 0.6, vh * 0.54)) * scale;
  const ratio = Math.min(1, 960 / Math.max(sw, sh));
  const width = Math.max(1, Math.round(sw * ratio)),
    height = Math.max(1, Math.round(sh * ratio));
  if (canvas.width !== width) canvas.width = width;
  if (canvas.height !== height) canvas.height = height;
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
  ctx.drawImage(video, (w - sw) / 2, (h - sh) / 2, sw, sh, 0, 0, width, height);
  return decodePixels(ctx.getImageData(0, 0, width, height), wide);
}

export async function decodePhoto(file: File, current: () => boolean) {
  const url = URL.createObjectURL(file);
  const canvas = document.createElement("canvas");
  try {
    const image = new Image();
    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve();
      image.onerror = reject;
      image.src = url;
    });
    const scale = Math.min(1, 2048 / Math.max(image.naturalWidth, image.naturalHeight));
    const w = Math.round(image.naturalWidth * scale),
      h = Math.round(image.naturalHeight * scale);
    for (const rotate of [false, true]) {
      if (!current()) return "";
      canvas.width = rotate ? h : w;
      canvas.height = rotate ? w : h;
      const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
      if (rotate) {
        ctx.translate(h, 0);
        ctx.rotate(Math.PI / 2);
      }
      ctx.drawImage(image, 0, 0, w, h);
      const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height);
      for (const contrast of [false, true]) {
        await new Promise((resolve) => setTimeout(resolve, 0));
        if (!current()) return "";
        const code = decodePixels(pixels, contrast, true);
        if (code) return code;
      }
    }
    return "";
  } finally {
    URL.revokeObjectURL(url);
    canvas.width = canvas.height = 1;
  }
}
