import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";

import type { FormSchema } from "./api";
import type { Draft } from "./form-values";

/** The questions a plugin's manifest asks, as a form. Secrets are never filled in: `saved` shows the end of the one we have. */
export function ConfigFields({
  id,
  schema,
  draft,
  onChange,
  errors,
  secret,
  saved = {},
}: {
  id: string;
  schema: FormSchema;
  draft: Draft;
  onChange: (next: Draft) => void;
  errors: Record<string, string>;
  secret?: boolean;
  saved?: Record<string, string>;
}) {
  return Object.entries(schema.properties).map(([name, f]) => {
    const key = `${id}-${name}`;
    const error = errors[name];
    const kept = saved[name] !== undefined;
    const common = { id: key, name, "aria-invalid": error ? true : undefined, "aria-describedby": `${key}-note` };
    const set = (v: string | boolean) => onChange({ ...draft, [name]: v });
    const text = String(draft[name] ?? "");
    const placeholder = kept ? (saved[name] ? `Saved, ending in ${saved[name]}` : "Saved") : undefined;
    const optional = !schema.required.includes(name) && f.type !== "boolean";
    return (
      <div key={name} className="flex flex-col gap-1.5">
        {f.type === "boolean" ? (
          <label className="flex items-center gap-2.5 text-[13.5px] text-text">
            <Checkbox {...common} checked={draft[name] === true} onCheckedChange={(v) => set(v === true)} />
            {f.title}
          </label>
        ) : (
          <>
            <label htmlFor={key} className="text-[13px] font-medium text-text">
              {f.title} {optional && <span className="font-normal text-faint">(optional)</span>}
            </label>
            {f.enum ? (
              <NativeSelect className="w-full" {...common} value={text} onChange={(e) => set(e.target.value)}>
                {!schema.required.includes(name) && f.default === null && <NativeSelectOption value="">Not set</NativeSelectOption>}
                {f.enum.map((v) => (
                  <NativeSelectOption key={v} value={v}>
                    {v}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            ) : f.multiline ? (
              <Textarea {...common} rows={5} spellCheck={false} autoComplete="off" className="font-mono text-[12.5px]" value={text} placeholder={placeholder} onChange={(e) => set(e.target.value)} />
            ) : (
              <Input
                {...common}
                type={secret ? "password" : "text"}
                inputMode={f.type === "integer" ? "numeric" : undefined}
                autoComplete={secret ? "new-password" : "off"}
                spellCheck={false}
                value={text}
                placeholder={placeholder}
                onChange={(e) => set(e.target.value)}
              />
            )}
          </>
        )}
        <p id={`${key}-note`} className="text-[12.5px] leading-relaxed text-faint empty:hidden">
          {error && <span className="block text-accent">{error}</span>}
          {f.description}
          {kept && " Leave it empty to keep the saved one."}
        </p>
      </div>
    );
  });
}
