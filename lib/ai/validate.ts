// 받은 JSON이 스키마의 필수 칸과 기본 타입에 맞는지 보는 순수 함수다.
// 네트워크와 환경변수에 닿지 않는다.

const schemaTypes = new Set([
  "string",
  "number",
  "integer",
  "boolean",
  "array",
  "object",
]);

export function isJsonRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function sameValue(left: unknown, right: unknown): boolean {
  if (Object.is(left, right)) return true;
  if (Array.isArray(left) && Array.isArray(right)) {
    return (
      left.length === right.length &&
      left.every((item, index) => sameValue(item, right[index]))
    );
  }
  if (isJsonRecord(left) && isJsonRecord(right)) {
    const leftKeys = Object.keys(left);
    const rightKeys = Object.keys(right);
    return (
      leftKeys.length === rightKeys.length &&
      leftKeys.every((key) => sameValue(left[key], right[key]))
    );
  }
  return false;
}

function declaredTypes(schema: Record<string, unknown>): string[] | null {
  if (typeof schema.type === "string") return [schema.type];
  if (Array.isArray(schema.type)) {
    return schema.type.filter(
      (item): item is string => typeof item === "string",
    );
  }
  return null;
}

function matchesType(type: string, value: unknown): boolean {
  if (type === "string") return typeof value === "string";
  if (type === "number")
    return typeof value === "number" && Number.isFinite(value);
  if (type === "integer")
    return typeof value === "number" && Number.isInteger(value);
  if (type === "boolean") return typeof value === "boolean";
  if (type === "array") return Array.isArray(value);
  if (type === "object") return isJsonRecord(value);
  return false;
}

function pathOf(parent: string, key: string): string {
  return parent ? `${parent}.${key}` : key;
}

function issue(path: string, text: string): string {
  return path ? `${text}: ${path}.` : `${text}.`;
}

// 맞으면 null, 틀리면 값 자체는 담지 않은 짧은 설명을 돌려준다.
export function validateJsonSchema(
  schema: Record<string, unknown>,
  value: unknown,
  path = "",
): string | null {
  const types = declaredTypes(schema);
  if (types) {
    const known = types.filter((type) => schemaTypes.has(type));
    if (known.length === 0)
      return issue(path, "지원하지 않는 스키마 타입입니다");
    if (!known.some((type) => matchesType(type, value))) {
      return issue(path, "타입이 맞지 않습니다");
    }
  }

  if (Array.isArray(schema.enum)) {
    const allowed = schema.enum.some((item) => sameValue(item, value));
    if (!allowed) return issue(path, "허용되지 않은 값입니다");
  }

  if (isJsonRecord(value) && (types?.includes("object") || types === null)) {
    const properties = isJsonRecord(schema.properties) ? schema.properties : {};
    const required = Array.isArray(schema.required) ? schema.required : [];
    for (const key of required) {
      if (typeof key !== "string") continue;
      if (!Object.hasOwn(value, key)) {
        return issue(pathOf(path, key), "필수 항목이 없습니다");
      }
    }
    for (const [key, child] of Object.entries(value)) {
      const childSchema = properties[key];
      if (isJsonRecord(childSchema)) {
        const nested = validateJsonSchema(
          childSchema,
          child,
          pathOf(path, key),
        );
        if (nested) return nested;
        continue;
      }
      if (schema.additionalProperties === false) {
        return issue(pathOf(path, key), "허용되지 않은 항목입니다");
      }
      if (isJsonRecord(schema.additionalProperties)) {
        const nested = validateJsonSchema(
          schema.additionalProperties,
          child,
          pathOf(path, key),
        );
        if (nested) return nested;
      }
    }
  }

  if (Array.isArray(value) && isJsonRecord(schema.items)) {
    if (types?.includes("array") || types === null) {
      for (let index = 0; index < value.length; index += 1) {
        const nested = validateJsonSchema(
          schema.items,
          value[index],
          `${path}[${index}]`,
        );
        if (nested) return nested;
      }
    }
  }

  return null;
}
