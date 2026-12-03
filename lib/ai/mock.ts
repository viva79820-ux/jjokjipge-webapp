import type { AiJsonRequest } from "@/lib/ai/types";
import { isJsonRecord } from "@/lib/ai/validate";

export type AiMockResponder = (
  request: AiJsonRequest,
) => unknown | Promise<unknown>;

let responder: AiMockResponder | null = null;

export function setMockResponder(next: AiMockResponder | null): void {
  responder = next;
}

function declaredType(schema: Record<string, unknown>): string | null {
  const types = Array.isArray(schema.type) ? schema.type : [schema.type];
  for (const type of types) {
    if (typeof type === "string" && type !== "null") return type;
  }
  return null;
}

function sampleValue(schema: Record<string, unknown>): unknown {
  if (Array.isArray(schema.enum) && schema.enum.length > 0) {
    return schema.enum[0];
  }
  const type = declaredType(schema);
  if (type === "string") return "";
  if (type === "number" || type === "integer") return 0;
  if (type === "boolean") return false;
  if (type === "array") return [];
  if (type === "object" || isJsonRecord(schema.properties)) {
    return sampleObject(schema);
  }
  return null;
}

function sampleObject(
  schema: Record<string, unknown>,
): Record<string, unknown> {
  const properties = isJsonRecord(schema.properties) ? schema.properties : {};
  const required = Array.isArray(schema.required)
    ? schema.required.filter((key): key is string => typeof key === "string")
    : [];
  const keys = required.length > 0 ? required : Object.keys(properties);
  const sample: Record<string, unknown> = {};
  for (const key of keys) {
    const child = properties[key];
    if (isJsonRecord(child)) {
      sample[key] = sampleValue(child);
      continue;
    }
    if (isJsonRecord(schema.additionalProperties)) {
      sample[key] = sampleValue(schema.additionalProperties);
      continue;
    }
    if (schema.additionalProperties === false) continue;
    sample[key] = null;
  }
  return sample;
}

export async function mockJson(request: AiJsonRequest): Promise<unknown> {
  if (!responder) return sampleValue(request.schema);
  return responder(request);
}
