"use client";

import { FileKey2, Upload, X } from "lucide-react";
import { useId, useRef } from "react";

import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";

import type { SslMode } from "./api";

export type Certificates = { ssl_ca: string; ssl_cert: string; ssl_key: string };
export const NO_CERTIFICATES: Certificates = { ssl_ca: "", ssl_cert: "", ssl_key: "" };
const MAX_PEM = 32_768;

/** Only filled-in certificates, so an empty field never overwrites a stored one. */
export function certificatePayload(c: Certificates): Partial<Certificates> {
  return Object.fromEntries(Object.entries(c).filter(([, v]) => v.trim())) as Partial<Certificates>;
}

export function certificateProblem(c: Certificates, sslMode: SslMode, storedCa = false): string | null {
  for (const [label, v] of [["CA certificate", c.ssl_ca], ["client certificate", c.ssl_cert], ["client key", c.ssl_key]] as const) {
    if (v.trim() && !/^\s*-----BEGIN [A-Z0-9 ]+-----[\s\S]+-----END [A-Z0-9 ]+-----\s*$/.test(v)) return `The ${label} must be PEM text, starting with -----BEGIN.`;
    if (v.length > MAX_PEM) return `The ${label} is too long.`;
  }
  if (Boolean(c.ssl_cert.trim()) !== Boolean(c.ssl_key.trim())) return "Add both the client certificate and its key, or neither.";
  if (sslMode === "verify-ca" && !c.ssl_ca.trim() && !storedCa) return "“Verify CA” needs the server's CA certificate.";
  return null;
}

function PemField({
  label, hint, value, onChange, stored,
}: { label: string; hint: string; value: string; onChange: (v: string) => void; stored?: boolean }) {
  const id = useId();
  const file = useRef<HTMLInputElement>(null);

  async function pick(f: File | undefined) {
    if (!f) return;
    if (f.size > MAX_PEM) {
      onChange(""); // too big to be a certificate
      return;
    }
    onChange(await f.text()); // read in the browser; sent only when the form is submitted
  }

  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-center justify-between gap-2">
        <label htmlFor={id} className="text-[13px] font-medium text-muted">
          {label}
          {stored && !value && <span className="ml-2 text-[12px] font-normal text-faint">Stored · leave empty to keep</span>}
        </label>
        <div className="flex items-center gap-1">
          {value && (
            <Button type="button" variant="ghost" size="sm" onClick={() => onChange("")} aria-label={`Clear ${label}`}>
              <X className="size-3.5" aria-hidden />
            </Button>
          )}
          <Button type="button" variant="ghost" size="sm" onClick={() => file.current?.click()}>
            <Upload className="size-3.5" aria-hidden /> Choose file
          </Button>
          <input
            ref={file}
            type="file"
            accept=".pem,.crt,.cer,.key,text/plain"
            className="hidden"
            onChange={(e) => {
              void pick(e.target.files?.[0]);
              e.target.value = "";
            }}
          />
        </div>
      </div>
      <Textarea
        id={id}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder="-----BEGIN CERTIFICATE-----"
        rows={value ? 4 : 2}
        spellCheck={false}
        autoComplete="off"
        className="font-mono text-[12px]"
      />
      <p className="text-[12px] text-faint">{hint}</p>
    </div>
  );
}

/** CA and client certificate fields for databases that take them (capabilities.client_certificates). */
export function CertificateFields({
  value, onChange, storedCa, storedClient,
}: {
  value: Certificates;
  onChange: (next: Certificates) => void;
  storedCa?: boolean;
  storedClient?: boolean;
}) {
  const set = (key: keyof Certificates) => (v: string) => onChange({ ...value, [key]: v });
  return (
    <details className="group rounded-xl border border-line bg-surface-2/40 p-3.5" open={Boolean(value.ssl_ca || value.ssl_cert || storedCa || storedClient)}>
      <summary className="flex cursor-pointer list-none items-center gap-2 text-[13px] font-medium text-text">
        <FileKey2 className="size-4 text-muted" aria-hidden />
        Certificates (optional)
        <span className="font-normal text-faint">for a private CA or client-certificate sign-in</span>
      </summary>
      <div className="mt-3 flex flex-col gap-4">
        <PemField
          label="Server CA certificate"
          hint="Needed for “Verify CA”, or for “Verify certificate and host” when the server's certificate isn't from a public CA."
          value={value.ssl_ca}
          onChange={set("ssl_ca")}
          stored={storedCa}
        />
        <div className="grid gap-4 sm:grid-cols-2">
          <PemField label="Client certificate" hint="Only if the server signs users in by certificate." value={value.ssl_cert} onChange={set("ssl_cert")} stored={storedClient} />
          <PemField label="Client key" hint="Stored encrypted and never shown again." value={value.ssl_key} onChange={set("ssl_key")} stored={storedClient} />
        </div>
      </div>
    </details>
  );
}
