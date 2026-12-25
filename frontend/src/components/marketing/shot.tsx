import Image from "next/image";

/** One real app screen in both of the app's themes. CSS shows the one that matches the page; the hidden one is lazy, so it isn't fetched. */
export function Shot({ src, alt, ...props }: { src: string; width: number; height: number; sizes: string; alt: string }) {
  return (
    <>
      <Image {...props} alt={alt} src={`/product/${src}.webp`} className="d-shot__dark" />
      <Image {...props} alt={alt} src={`/product/${src}-light.webp`} className="d-shot__light" />
    </>
  );
}
