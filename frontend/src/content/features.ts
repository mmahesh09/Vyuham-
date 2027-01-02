/**
 * How far along each feature is, in one place. The navbar, footer, homepage, platform, product, developer and pricing
 * pages and llms.txt read it from here, so a feature can't be "coming soon" on one page and working on another.
 * Connectors keep their own status in the catalog (src/config/connectors.generated.json).
 *
 * available    works on the live site today
 * beta         works, still being tested
 * coming_soon  code or a catalog entry exists, but it isn't on the live site
 * testing      integrations only: the code is there, not yet tested with the real tool or not open yet
 * not_integrated  integrations only: nothing connects to it yet (the homepage grid's word for it)
 * planned      not built
 */
export type FeatureStatus = "available" | "beta" | "testing" | "not_integrated" | "coming_soon" | "planned";

export const FEATURE_STATUS_LABEL: Record<FeatureStatus, string> = {
  available: "Available",
  beta: "Beta",
  testing: "Testing",
  not_integrated: "Not integrated",
  coming_soon: "Coming Soon",
  planned: "Planned",
};

const define = <K extends string>(features: Record<K, { name: string; status: FeatureStatus }>) => features;

export const FEATURES = define({
  analytics: { name: "Data analytics", status: "available" },
  "data-engineering": { name: "Data engineering", status: "available" },
  governance: { name: "Security and governance", status: "available" },
  "refresh-hooks": { name: "Refresh hooks", status: "available" },
  "alert-webhooks": { name: "Alert webhooks", status: "available" },

  "ai-help": { name: "AI help with questions and SQL", status: "coming_soon" },
  "ai-pipelines": { name: "Pipelines drafted by AI, approved by a person", status: "coming_soon" },
  "machine-learning": { name: "Machine learning on your own tables", status: "coming_soon" },
  notebooks: { name: "Python notebooks", status: "coming_soon" },
  "plugin-store": { name: "Plugin Store", status: "coming_soon" },
  "self-hosting": { name: "Vyuham on your own server", status: "coming_soon" },
  "windows-app": { name: "Vyuham for Windows", status: "coming_soon" },
  "own-compute": { name: "Pipelines on your own Spark or Trino", status: "coming_soon" },
  kafka: { name: "Kafka as a source", status: "testing" },

  iceberg: { name: "Apache Iceberg tables", status: "planned" },
  "own-mlflow": { name: "Models in your own MLflow", status: "planned" },
  "llm-choice": { name: "The AI provider you choose", status: "planned" },
  "document-search": { name: "Questions over documents", status: "planned" },
  agents: { name: "AI agents", status: "planned" },
  "rest-api": { name: "REST API for workspaces", status: "planned" },
  "python-sdk": { name: "Python SDK", status: "planned" },
  "javascript-sdk": { name: "JavaScript SDK", status: "planned" },
  cli: { name: "Command line tool", status: "planned" },
});

export type FeatureId = keyof typeof FEATURES;
