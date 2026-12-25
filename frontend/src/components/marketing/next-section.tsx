import { Shot } from "@/components/marketing/shot";

/* What is not shipped yet, in one place near the end of the homepage. Nothing here links to a working page. */
const NEXT = [
  { status: "Coming soon", title: "Predict a column", text: "Pick a column. Vyuham trains a few models, tests them on rows they never saw, and tells you if they beat a guess." },
  { status: "In development", title: "Iceberg tables", text: "Monthly folders of Parquet become one table you can read as it was on any day you saved it." },
];

export function NextSection() {
  return (
    <section aria-labelledby="next-title" className="d-sec d-next">
      <figure className="d-screen">
        <Shot
          src="next-predict"
          width={1888}
          height={1180}
          sizes="(min-width: 961px) 55vw, 146vw"
          alt="An early build of Predict a column: the column to predict is status, and the columns to learn from are ticked."
        />
        <figcaption>An early build of Predict a column</figcaption>
      </figure>
      <div>
        <h2 id="next-title" className="d-h2">
          What’s next
        </h2>
        {NEXT.map(({ status, title, text }) => (
          <div key={title}>
            <h3>{title}</h3>
            <p>{text}</p>
            <small>{status}</small>
          </div>
        ))}
      </div>
    </section>
  );
}
