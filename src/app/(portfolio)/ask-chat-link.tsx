"use client";

import Link from "next/link";
import { PortfolioIcon } from "./icons";

export default function AskChatLink({ className }: { className: string }) {
  return (
    <Link href="/#visitor-chat-title" className={className} onClick={() => {
      document.getElementById("visitor-chat-title")?.focus();
    }}>
      <PortfolioIcon name="chat" className="size-4 shrink-0" />Ask my CV
    </Link>
  );
}
