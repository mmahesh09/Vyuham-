import type { Metadata } from "next";

import { ProductPage, type ProductPageContent } from "@/components/marketing/product-page";
import { openGraph } from "@/lib/site";

const PATH = "/product/ml-studio";
const TITLE = "ML Studio: predictions and notebooks, coming soon";
const DESCRIPTION =
  "Vyuham ML Studio will train models on your own tables and run Python notebooks in the browser. What it does, how it checks a model, and what isn't built.";

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  alternates: { canonical: PATH },
  openGraph: openGraph(PATH, TITLE, DESCRIPTION),
};

/* Written from the code: predictions in backend/app/ml, notebooks in src/features/ml-studio. Neither is on the live site (src/content/features.ts). */
const CONTENT: ProductPageContent = {
  path: PATH,
  feature: "machine-learning",
  name: "ML Studio, for analysts and data scientists",
  breadcrumb: "ML Studio",
  headline: "Predict a column, and see how far to trust it.",
  lead: "ML Studio is the machine learning area of Vyuham. Pick a column to predict and it trains models on your own table, or open a Python notebook next to the pipelines that built the data. It is coming soon.",
  figure: {
    heading: "How a prediction is made",
    text: "You choose a column, such as whether a customer left. Vyuham keeps about a fifth of the rows aside, trains a linear model and a gradient boosting model on the rest, and picks the better one. It then scores that model once on the rows it never saw, next to a baseline that always gives the same guess. If the model doesn't beat the guess, the result says so.",
  },
  featuresTitle: "What it will do",
  features: [
    ["Predict a category or a number", "Vyuham works out which kind of answer the column needs, and lists every column it left out with the reason."],
    ["A fair test", "The score comes from rows the model never trained on. When the table has a date, you can train on older rows and test on newer ones."],
    ["What mattered", "Each input is shuffled in turn to measure how much the predictions depend on it, so you see which columns drive the result."],
    ["Predictions as a table", "Results are saved as a dataset, so dashboards, questions and alerts can read them like any other table."],
    ["A model you can keep", "A saved model can score new rows later, and warns you when they no longer look like the rows it learned from."],
    ["Python notebooks", "Notebooks run in your browser, with pandas, Polars, scikit-learn, XGBoost, LightGBM, statsmodels and Plotly, on the datasets you can open."],
    ["Access rules still apply", "A masked column is never used as an input, for the same reason it stays masked in a chart."],
  ],
  limits: [
    "Neither predictions nor notebooks are switched on for the live site today.",
    "Experiment tracking, a model registry, automatic tuning and a prediction API are planned. They aren't built.",
    "Notebooks run while the page is open. They can't run on a schedule, and PyTorch, TensorFlow, Spark and GPUs aren't available in them.",
    "A prediction describes patterns in past rows. It doesn't show what caused them.",
  ],
  roadmap: ["machine-learning", "notebooks", "own-mlflow"],
  faq: [
    {
      q: "What is Vyuham ML Studio?",
      a: "ML Studio is the machine learning area of Vyuham. It will train models that predict a column in your own table, and run Python notebooks in the browser. It is coming soon and isn't on the live site yet.",
    },
    {
      q: "Do I need to know Python?",
      a: "Not for predictions: you pick a column and read the result. Notebooks are for people who do write Python.",
    },
    {
      q: "How does ML Studio check a model?",
      a: "It keeps about a fifth of the rows aside, chooses between models using only the other rows, and scores the winner once on the rows it kept. That score is shown beside a simple baseline, so you can see whether the model beats a guess.",
    },
    {
      q: "Where do notebooks run?",
      a: "In your own browser. The Python code doesn't run on Vyuham's servers, and it can only load datasets your role allows.",
    },
    {
      q: "Can I use data science tools with Vyuham today?",
      a: "Yes, by exporting. Query results can be downloaded as CSV or Excel and opened in the tools you already use.",
    },
  ],
  close: "Get the data ready first. That part works today.",
};

export default function MlStudioPage() {
  return <ProductPage c={CONTENT} description={DESCRIPTION} />;
}
