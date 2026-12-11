declare module "heic-decode" {
  export interface DecodedHeicImage {
    width: number;
    height: number;
    data: Uint8ClampedArray;
  }
  export default function decodeHeic(buffer: Buffer | Uint8Array): Promise<DecodedHeicImage>;
}
