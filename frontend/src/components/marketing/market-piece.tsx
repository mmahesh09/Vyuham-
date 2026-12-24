"use client";

import dynamic from "next/dynamic";

/** Loads the chart library only when the Forecast tab opens. */
export const MarketPiece = dynamic(() => import("./market-chart"), { ssr: false, loading: () => <div className="d-card d-market" /> });
