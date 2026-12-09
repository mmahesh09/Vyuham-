import { dirname } from "path";
import { fileURLToPath } from "url";
import { FlatCompat } from "@eslint/eslintrc";

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

const compat = new FlatCompat({
  baseDirectory: __dirname,
});

const eslintConfig = [
  ...compat.extends("next/core-web-vitals", "next/typescript"),
  {
    ignores: [
      "node_modules/**",
      ".next/**",
      "out/**",
      "build/**",
      "next-env.d.ts",
      // Built static bundles served as-is (e.g. the decks viewer), not source.
      "public/**",
      // Generated gradient exports, kept as delivered.
      "src/components/marketing/pixel-matcha-gradient.js",
      "src/components/marketing/pixel-amber-gradient.js",
    ],
  },
  {
    // `_name` marks a value we drop on purpose (e.g. `const { id: _id, ...rest } = obj`).
    rules: {
      "@typescript-eslint/no-unused-vars": ["warn", { argsIgnorePattern: "^_", varsIgnorePattern: "^_", ignoreRestSiblings: true }],
    },
  },
  {
    // Vendored shadcn / ReUI code (installed with `npx shadcn add`): keep it close to upstream.
    files: ["src/components/ui/**", "src/components/reui/**"],
    rules: { "@typescript-eslint/no-explicit-any": "off" },
  },
];

export default eslintConfig;
