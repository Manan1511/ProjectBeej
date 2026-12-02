export function waitForImageReady(img: HTMLImageElement): Promise<void> {
  if (img.complete && img.naturalWidth > 0) {
    return typeof img.decode === "function" ? img.decode().catch(() => undefined) : Promise.resolve();
  }
  return new Promise((resolve) => {
    const finish = () => {
      img.removeEventListener("load", onLoad);
      img.removeEventListener("error", onError);
      resolve();
    };
    const onLoad = () => {
      if (typeof img.decode === "function") {
        void img.decode().catch(() => undefined).finally(finish);
      } else {
        finish();
      }
    };
    const onError = () => finish();
    img.addEventListener("load", onLoad, { once: true });
    img.addEventListener("error", onError, { once: true });
  });
}
