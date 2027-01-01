import { DEFINITION } from "@/content/platform";
import { LINKEDIN_URL, SITE_NAME, SITE_URL } from "@/lib/site";

/** Vyuham itself, as publisher and author. Complete on every page, because crawlers don't follow an `@id` to another page. */
export const ORGANIZATION = {
  "@type": "Organization",
  "@id": `${SITE_URL}/#organization`,
  name: SITE_NAME,
  url: SITE_URL,
  logo: `${SITE_URL}/icon.svg`,
  description: DEFINITION,
  sameAs: [LINKEDIN_URL],
};

/** Structured data in the server-rendered HTML. "<" is escaped so the JSON can never close the script tag. */
export function JsonLd({ data }: { data: object }) {
  return (
    <script
      type="application/ld+json"
      dangerouslySetInnerHTML={{ __html: JSON.stringify(data).replace(/</g, "\\u003c") }}
    />
  );
}

/** A BreadcrumbList from [name, path] pairs, the home page first. */
export function breadcrumbs(trail: [string, string][]) {
  return {
    "@type": "BreadcrumbList",
    itemListElement: trail.map(([name, path], i) => ({
      "@type": "ListItem",
      position: i + 1,
      name,
      item: `${SITE_URL}${path}`,
    })),
  };
}

/** What a page is, for pages without a more exact type such as an article or a product. */
export function webPage(path: string, name: string, description: string, type: "WebPage" | "AboutPage" | "ContactPage" | "CollectionPage" = "WebPage") {
  return {
    "@type": type,
    "@id": `${SITE_URL}${path}#webpage`,
    url: `${SITE_URL}${path}`,
    name,
    description,
    isPartOf: { "@type": "WebSite", "@id": `${SITE_URL}/#website`, name: SITE_NAME, url: SITE_URL },
    publisher: ORGANIZATION,
  };
}

/** An FAQPage from question and answer pairs. */
export function faqPage(faq: { q: string; a: string }[]) {
  return {
    "@type": "FAQPage",
    mainEntity: faq.map(({ q, a }) => ({ "@type": "Question", name: q, acceptedAnswer: { "@type": "Answer", text: a } })),
  };
}
