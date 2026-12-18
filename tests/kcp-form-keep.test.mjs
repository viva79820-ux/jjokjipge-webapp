import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const files = [
  ["../components/ai-saju/start/pay-step.tsx", "submitKcpPayment"],
  ["../components/ai-saju/chat/chat-room-client.tsx", "submitKcpPayment"],
  ["../components/booking/booking-form.tsx", "postKcpPay"],
];

for (const [file, name] of files) {
  test(`${name} does not remove the KCP form after submit`, () => {
    const source = readFileSync(new URL(file, import.meta.url), "utf8").replace(
      /\r\n/g,
      "\n",
    );
    const start = source.indexOf(`function ${name}(`);
    assert.ok(start >= 0, name);
    const end = source.indexOf("\n}", start);
    const body = source.slice(start, end);
    const submitAt = body.indexOf("form.submit()");
    assert.ok(submitAt > body.indexOf("document.body.append"), name);
    assert.equal(body.includes("form.remove()"), false, name);
    assert.equal(
      body.includes("제출 직후 폼을 지우면 브라우저가 POST를 취소한다."),
      true,
      name,
    );
  });
}
