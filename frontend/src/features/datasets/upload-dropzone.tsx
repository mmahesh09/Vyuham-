"use client";

import { FileSpreadsheet, Upload } from "lucide-react";
import { useState } from "react";

import { cn } from "@/lib/utils";

import { ACCEPTED, WIZARD_FORMATS } from "./types";

export function UploadDropzone({ onFile, compact = false }: { onFile: (file: File) => void; compact?: boolean }) {
  const [dragging, setDragging] = useState(false);

  return (
    <label
      htmlFor="dataset-file"
      onDragOver={(e) => {
        e.preventDefault();
        setDragging(true);
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDragging(false);
        const file = e.dataTransfer.files[0];
        if (file) onFile(file);
      }}
      className={cn(
        "flex cursor-pointer items-center justify-center gap-3 rounded-lg border border-dashed text-center transition-colors focus-within:border-ring",
        compact ? "min-h-11 flex-row px-4" : "min-h-32 flex-col px-6 py-6",
        dragging ? "border-primary bg-primary/[0.04]" : "border-line-strong bg-surface hover:border-faint",
      )}
    >
      {compact ? (
        <FileSpreadsheet className="size-4 text-faint" strokeWidth={1.75} aria-hidden />
      ) : (
        <span className="flex size-8 items-center justify-center rounded-md border border-line bg-surface-2">
          <Upload className="size-4 text-faint" strokeWidth={1.75} aria-hidden />
        </span>
      )}
      <span className="flex flex-col gap-0.5">
        <span className="text-[13.5px] font-medium text-text">{compact ? "Choose another file" : "Drop a CSV, Excel or Parquet file here"}</span>
        {!compact && <span className="text-[12.5px] text-faint">CSV, Excel or Parquet up to 10 MB, or click to browse. Nothing is saved until you press Save.</span>}
      </span>
      <input
        id="dataset-file"
        type="file"
        accept={[...new Set([...ACCEPTED, ...WIZARD_FORMATS])].join(",")}
        className="sr-only"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) onFile(file);
          e.target.value = ""; // allow re-selecting the same file
        }}
      />
    </label>
  );
}
