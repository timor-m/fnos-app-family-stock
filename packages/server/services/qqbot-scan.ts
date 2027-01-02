import { startQrConnect, type QrConnectCredentials } from "@tencent-connect/qqbot-connector";
import qrcode from "qrcode-generator";

// Only the image is sent to the administrator. The SDK keeps the task key on the server.
export function scanCredentials(signal: AbortSignal, display: (image?: string) => void, start = startQrConnect) {
  const lifetime = AbortSignal.any([signal, AbortSignal.timeout(300_000)]);
  const controller = new AbortController();
  return new Promise<QrConnectCredentials>((resolve, reject) => {
    const cancel = () => reject(new Error("扫码已取消或超时"));
    if (lifetime.aborted) return cancel();
    lifetime.addEventListener("abort", cancel, { once: true });
    start(
      {
        onQrDisplayed(url) {
          if (controller.signal.aborted || lifetime.aborted) return;
          const qr = qrcode(0, "M");
          qr.addData(url);
          qr.make();
          display(qr.createDataURL(5));
        },
        onQrExpired() {
          if (!controller.signal.aborted && !lifetime.aborted) display();
        },
        onSuccess(items) {
          if (items.length !== 1) return reject(new Error("无法确定授权的机器人"));
          resolve(items[0]);
        },
        onFailure: cancel,
      },
      { displayQrCodeToConsole: false, signal: AbortSignal.any([lifetime, controller.signal]) },
    );
  }).finally(() => controller.abort());
}
