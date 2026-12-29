export function AuthHeading({ title, subtitle }: { title: string; subtitle: React.ReactNode }) {
  return (
    <div className="mb-8">
      <h1 className="font-display text-[clamp(30px,2.6vw,36px)] font-medium leading-[1.1] tracking-[-0.02em] text-balance">{title}</h1>
      <p className="mt-3 text-[15px] leading-relaxed text-pretty text-muted">{subtitle}</p>
    </div>
  );
}
