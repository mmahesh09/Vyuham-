"use client";

import { Check, RotateCcw } from "lucide-react";
import { useState } from "react";

/** Tells dot-stage.tsx whether the draft is approved: a CustomEvent<boolean> on window. */
export const APPROVE_EVENT = "vyuham:approve";

export function ApproveButton() {
  const [approved, setApproved] = useState(false);

  function toggle() {
    setApproved(!approved);
    window.dispatchEvent(new CustomEvent(APPROVE_EVENT, { detail: !approved }));
  }

  return (
    <div className="dot-approve">
      <button type="button" className={approved ? "s-btn s-btn--ghost" : "s-btn s-btn--primary"} onClick={toggle}>
        {approved ? <RotateCcw aria-hidden /> : <Check aria-hidden />}
        {approved ? "Draft again" : "Approve"}
      </button>
      <p role="status">{approved ? "Approved. The rows form your table." : "Nothing runs until you approve it."}</p>
    </div>
  );
}
