// Copies the connector catalog (backend/app/connectors/catalog.json, the single source) into the web app.
// Run after changing it: npm run connectors:sync. A backend test fails if the copy is stale.
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const catalog = JSON.parse(readFileSync(resolve(here, "../../backend/app/connectors/catalog.json"), "utf8"));
writeFileSync(resolve(here, "../src/config/connectors.generated.json"), JSON.stringify(catalog, null, 2) + "\n");
console.log(`connectors: ${catalog.connectors.length} copied to src/config/connectors.generated.json`);
