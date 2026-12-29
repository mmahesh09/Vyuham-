/** What the auth screens' product preview shows. preview.test.ts works it out again from the sample shop. */
export const PREVIEW = {
  question: "Which channel brings the most revenue?",
  answer: "Direct is highest with 3.2M, 41% of the total.",
  total: 7840141,
  bars: [
    { label: "Direct", value: 3249538 },
    { label: "Email", value: 1844764 },
    { label: "Ads", value: 1664085 },
    { label: "Referral", value: 1081754 },
  ],
  sql: ["SELECT channel, sum(revenue) AS revenue", "FROM orders", "GROUP BY 1", "ORDER BY 2 DESC"],
  orders: 2305,
  rows: [
    { id: 10001, date: "1 Dec 2025", product: "Teak tray", revenue: 899 },
    { id: 10002, date: "1 Dec 2025", product: "Teak tray", revenue: 899 },
    { id: 10006, date: "1 Dec 2025", product: "Teak tray", revenue: 899 },
    { id: 10012, date: "2 Dec 2025", product: "Block-print cushion", revenue: 749 },
  ],
};
