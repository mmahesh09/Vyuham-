import ReactMarkdown, { defaultUrlTransform } from "react-markdown";
import remarkGfm from "remark-gfm";

import { cn } from "@/lib/utils";

/**
 * Markdown from a notebook. HTML in it stays text, and pictures show only when they are inside the file: one from another site
 * would tell that site who opened the notebook.
 */
export function Markdown({ source, attachments, className }: { source: string; attachments?: Record<string, Record<string, string>>; className?: string }) {
  const inFile = (src: string) => {
    if (/^data:image\/(png|jpe?g|gif|webp);base64,/i.test(src)) return src;
    const file = attachments?.[decodeURIComponent(src.replace(/^attachment:/, ""))];
    const kind = src.startsWith("attachment:") && file && Object.keys(file).find((k) => /^image\/(png|jpe?g|gif|webp)$/.test(k));
    return kind ? `data:${kind};base64,${file[kind]}` : null;
  };
  return (
    <div
      className={cn(
        "min-w-0 break-words text-[14px] leading-relaxed text-text",
        "[&>*+*]:mt-3 [&_h1]:text-[22px] [&_h1]:font-semibold [&_h2]:text-[18px] [&_h2]:font-semibold [&_h3]:text-[15px] [&_h3]:font-semibold [&_h4]:font-semibold",
        "[&_ol]:list-decimal [&_ol]:pl-6 [&_ul]:list-disc [&_ul]:pl-6 [&_li+li]:mt-1 [&_a]:text-highlight [&_a]:underline [&_a]:underline-offset-2",
        "[&_code]:rounded [&_code]:bg-surface-2 [&_code]:px-1 [&_code]:font-mono [&_code]:text-[12.5px] [&_pre]:overflow-x-auto [&_pre]:rounded-lg [&_pre]:bg-surface-2 [&_pre]:p-3 [&_pre_code]:p-0",
        "[&_blockquote]:border-l-2 [&_blockquote]:border-line-strong [&_blockquote]:pl-3 [&_blockquote]:text-muted [&_hr]:border-line [&_table]:block [&_table]:overflow-x-auto [&_td]:border [&_td]:border-line [&_td]:px-2.5 [&_td]:py-1 [&_th]:border [&_th]:border-line [&_th]:px-2.5 [&_th]:py-1 [&_th]:text-left",
        className,
      )}
    >
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        urlTransform={(url, key) => (key === "src" ? url : defaultUrlTransform(url))}
        components={{
          a: ({ href, children }) => <a href={href} target="_blank" rel="noreferrer noopener">{children}</a>,
          img: ({ src, alt }) => {
            const own = typeof src === "string" ? inFile(src) : null;
            // eslint-disable-next-line @next/next/no-img-element -- a data URL from the file
            return own ? <img src={own} alt={alt ?? ""} className="max-w-full" /> : <span className="text-faint">[Picture not shown{alt ? `: ${alt}` : ""}. It is on another site.]</span>;
          },
        }}
      >
        {source}
      </ReactMarkdown>
    </div>
  );
}
