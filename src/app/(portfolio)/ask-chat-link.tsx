"use client";

import Link from "next/link";
import { PortfolioIcon } from "./icons";

export default function AskChatLink({ className }: { className: string }) {
  return (
    <Link href="/#visitor-question" className={className} onClick={() => {
      document.getElementById("visitor-question")?.focus();
    }}>
      <PortfolioIcon name="chat" className="size-4 shrink-0" />Ask my CV
    </Link>
  );
}
