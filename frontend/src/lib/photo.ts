import { fitSize } from "./shop";

const MAX_SIDE = 1280; // enough to read a signboard, and about 300 kB instead of the 5 MB of a phone camera

/** The picture as a small JPEG. This also drops the position and other data the camera wrote into the file. */
export async function shrinkPhoto(file: File): Promise<Blob> {
  const img = await createImageBitmap(file);
  const [w, h] = fitSize(img.width, img.height, MAX_SIDE);
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  canvas.getContext("2d")!.drawImage(img, 0, 0, w, h);
  img.close();
  return new Promise((ok, fail) => canvas.toBlob((b) => (b ? ok(b) : fail(new Error("photo"))), "image/jpeg", 0.8));
}

export function photoForm(field: string, photos: Blob[]): FormData {
  const f = new FormData();
  photos.forEach((p, i) => f.append(field, p, `photo-${i + 1}.jpg`));
  return f;
}
