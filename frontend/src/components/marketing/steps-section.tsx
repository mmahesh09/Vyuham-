"use client";

import { useState } from "react";

import LogoCloud from "@/components/logo-cloud-1";
import { Shot } from "@/components/marketing/shot";

/* Each screen is the app itself on the sample workspace's 5,475 orders, not a drawing of it. */
const STEPS = [
  {
    src: "step-connect",
    title: "Connect the data you have",
    text: "Pick PostgreSQL, MySQL, SQL Server or Redshift, or upload a file. Sync by the hour or the day, and only the rows that changed come across.",
    alt: "The connector store in Vyuham: PostgreSQL, MySQL and MariaDB, and SQL Server available, Amazon Redshift in beta, and more coming soon.",
  },
  {
    src: "step-pipeline",
    title: "Clean it once",
    text: "Drop duplicates, keep the paid orders and stop rows that fail a check. What passes becomes the table everyone reads.",
    alt: "A pipeline in Vyuham: read orders, remove duplicates, keep paid orders, a quality gate, daily revenue, then write a Gold table.",
  },
  {
    src: "step-ask",
    title: "Ask in plain English",
    text: "Type “revenue by channel”. You get the chart, the headline and the number of rows behind it.",
    alt: "Ask in Vyuham: “revenue by channel” answered with “Direct leads with 41% of total revenue”, a bar chart, and a note that it used all 5,475 rows.",
  },
];

export function StepsSection() {
  const [open, setOpen] = useState(0);
  return (
    <section id="how" aria-labelledby="how-title" className="d-sec">
      <h2 id="how-title" className="d-h2">
        From your tables to an answer
      </h2>
      <ol className="d-steps">
        {STEPS.map(({ src, title, text, alt }, i) => (
          <li key={src} data-open={i === open || undefined}>
            <h3>
              <button type="button" aria-expanded={i === open} aria-controls={`step-${i}`} onClick={() => setOpen(i)}>
                {title}
              </button>
            </h3>
            <div id={`step-${i}`} hidden={i !== open}>
              <p>{text}</p>
              <figure className="d-screen">
                <Shot src={src} width={1888} height={1180} sizes="(min-width: 961px) 47vw, 146vw" alt={alt} />
              </figure>
            </div>
          </li>
        ))}
      </ol>
      <LogoCloud />
    </section>
  );
}
