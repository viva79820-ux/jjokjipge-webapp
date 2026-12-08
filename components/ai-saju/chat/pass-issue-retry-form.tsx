"use client";

import { useActionState } from "react";
import { Button } from "@/components/ui/button";
import { retrySajuChatPassIssue } from "@/lib/ai-saju/chat/pass-issue-retry-action";

export function PassIssueRetryForm({ orderId }: { orderId: string }) {
  const [error, action, pending] = useActionState(
    retrySajuChatPassIssue.bind(null, orderId),
    null,
  );

  return (
    <form action={action} className="space-y-2">
      <Button
        type="submit"
        variant="secondary"
        disabled={pending}
        className="disabled:cursor-not-allowed disabled:opacity-60"
      >
        {pending ? "발급 확인 중" : "발급 다시 확인"}
      </Button>
      {error && !pending ? (
        <p role="alert" className="text-body text-error">
          {error}
        </p>
      ) : null}
    </form>
  );
}
