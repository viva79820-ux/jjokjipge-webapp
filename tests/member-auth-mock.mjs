import { createHash, randomBytes, randomUUID } from "node:crypto";
import { createServer } from "node:http";

const publicKey = "fixture-member-public";
const secretKey = "fixture-member-secret";
export const lookupFixtureSecret = "fixture-lookup-secret-not-for-production";

function json(res, value, status = 200) {
  const body = value === undefined ? "" : JSON.stringify(value);
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "private, no-store",
  });
  res.end(body);
}
function counted(res, req, rows) {
  const list = Array.isArray(rows) ? rows : [];
  res.writeHead(200, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "private, no-store",
    "content-range": `*/${list.length}`,
  });
  res.end(req.method === "HEAD" ? "" : JSON.stringify(list));
}
function fail(res, status, code) {
  json(res, { code, error_code: code, msg: "rejected" }, status);
}
function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on("data", (chunk) => chunks.push(chunk));
    req.on("end", () => {
      const text = Buffer.concat(chunks).toString("utf8");
      if (!text) return resolve({});
      try {
        resolve(JSON.parse(text));
      } catch (error) {
        reject(error);
      }
    });
    req.on("error", reject);
  });
}

export function lookupAttemptFixture(serviceKey) {
  const rows = new Map();
  let sequence = 0;
  return async (req, res, url) => {
    if (req.headers.apikey !== serviceKey)
      return fail(res, 401, "no_authorization");
    const filter = url.searchParams;
    if (req.method === "HEAD") {
      const hash = /^eq\.([0-9a-f]{64})$/.exec(
        filter.get("client_key_hash") ?? "",
      );
      const since = /^gte\.(.+)$/.exec(filter.get("created_at") ?? "");
      if (!hash || !since || !Number.isFinite(Date.parse(since[1])))
        return fail(res, 400, "invalid_attempt_filter");
      return counted(
        res,
        req,
        [...rows.values()].filter(
          (row) =>
            row.client_key_hash === hash[1] && row.created_at >= since[1],
        ),
      );
    }
    if (req.method === "POST") {
      const body = await readBody(req);
      if (
        !Array.isArray(body) ||
        body.some(
          (row) =>
            Object.keys(row).join() !== "client_key_hash" ||
            !/^[0-9a-f]{64}$/.test(row.client_key_hash),
        )
      )
        return fail(res, 400, "invalid_attempt");
      const inserted = body.map(({ client_key_hash }) => {
        const id = ++sequence;
        rows.set(id, { client_key_hash, created_at: new Date().toISOString() });
        return { id, client_key_hash };
      });
      return json(res, inserted, 201);
    }
    if (req.method === "DELETE") {
      const id = /^eq\.(\d+)$/.exec(filter.get("id") ?? "");
      if (!id) return fail(res, 400, "no_attempt_id");
      rows.delete(Number(id[1]));
      return json(res, undefined, 204);
    }
    return fail(res, 405, "no_write");
  };
}

function challenge(verifier) {
  return createHash("sha256").update(verifier).digest("base64url");
}
function tokenFor(user) {
  const header = Buffer.from(
    JSON.stringify({ alg: "HS256", typ: "JWT" }),
  ).toString("base64url");
  const payload = Buffer.from(
    JSON.stringify({
      sub: user.id,
      email: user.email,
      role: "authenticated",
      aud: "authenticated",
      exp: Math.floor(Date.now() / 1000) + 3600,
      iat: Math.floor(Date.now() / 1000),
    }),
  ).toString("base64url");
  const signature = Buffer.from("mock-signature").toString("base64url");
  return `${header}.${payload}.${signature}`;
}
function publicUser(user, obfuscated = false) {
  return {
    id: user.id,
    aud: "authenticated",
    role: "authenticated",
    email: user.email,
    email_confirmed_at: user.confirmed ? "2026-11-13T00:00:00.000Z" : null,
    user_metadata: { name: user.name },
    identities: obfuscated ? [] : [{ provider: "email", identity_id: user.id }],
    created_at: "2026-11-13T00:00:00.000Z",
    updated_at: "2026-11-13T00:00:00.000Z",
  };
}

export function startAuthMock() {
  const users = new Map();
  const usersById = new Map();
  const codes = new Map();
  const sessions = new Map();
  const refreshes = new Map();
  const requests = [];
  const unexpected = [];
  const preserved = [];
  let latest = null;
  let delayMs = 0;
  let signupMode = "ok";
  let writes = 0;
  const handleLookupAttempts = lookupAttemptFixture(secretKey);

  function remember(kind, body, extra = {}) {
    requests.push({
      kind,
      email: typeof body.email === "string" ? body.email : undefined,
      data: body.data ?? null,
      hasPassword: typeof body.password === "string",
      passwordLength:
        typeof body.password === "string" ? body.password.length : 0,
      challenge:
        typeof body.code_challenge === "string" ? body.code_challenge : null,
      ...extra,
    });
  }
  function issue(user) {
    const access = tokenFor(user);
    const refresh = randomBytes(18).toString("base64url");
    sessions.set(access, user.id);
    refreshes.set(refresh, user.id);
    return {
      access_token: access,
      refresh_token: refresh,
      expires_in: 3600,
      token_type: "bearer",
      user: publicUser(user),
    };
  }
  function bearer(req) {
    const value = req.headers.authorization ?? "";
    return value.replace(/^Bearer\s+/i, "");
  }
  function userFromRequest(req) {
    const id = sessions.get(bearer(req));
    return id ? usersById.get(id) : null;
  }

  const server = createServer((req, res) => {
    handle(req, res).catch((error) => {
      unexpected.push(error instanceof Error ? error.name : "mock-error");
      fail(res, 500, "unexpected_failure");
    });
  });

  async function handle(req, res) {
    const url = new URL(req.url ?? "/", "http://127.0.0.1");
    if (url.pathname === "/__test/latest") return json(res, latest);
    if (url.pathname === "/__test/requests")
      return json(res, { requests, unexpected, writes });
    if (url.pathname === "/__test/mode") {
      const body = await readBody(req);
      if (typeof body.delay === "number") delayMs = body.delay;
      if (typeof body.signup === "string") signupMode = body.signup;
      return json(res, { ok: true });
    }
    if (url.pathname === "/__test/expire") {
      if (latest?.code && codes.has(latest.code))
        codes.get(latest.code).expired = true;
      return json(res, { ok: Boolean(latest?.code) });
    }
    if (url.pathname === "/__test/revoke") {
      sessions.clear();
      refreshes.clear();
      return json(res, { ok: true });
    }
    if (url.pathname === "/__test/role") {
      const body = await readBody(req);
      const user = users.get(String(body.email ?? ""));
      if (!user) return json(res, { ok: false });
      user.role = body.role === "admin" ? "admin" : "user";
      return json(res, { ok: true, role: user.role });
    }
    if (url.pathname === "/__test/teacher") {
      const body = await readBody(req);
      const user = users.get(String(body.email ?? ""));
      if (!user) return json(res, { ok: false });
      user.teacher = body.teacher === true;
      return json(res, { ok: true, teacher: user.teacher });
    }
    if (url.pathname === "/__test/seed" && req.method === "POST") {
      const body = await readBody(req);
      const email = String(body.email ?? "");
      const user = {
        id: typeof body.id === "string" ? body.id : randomUUID(),
        email,
        password: String(body.password ?? ""),
        name: typeof body.name === "string" ? body.name : "테스트",
        phone: typeof body.phone === "string" ? body.phone : null,
        confirmed: true,
        role: "user",
        teacher: body.teacher === true,
        inquiries: Array.isArray(body.inquiries) ? body.inquiries : [],
      };
      users.set(email, user);
      usersById.set(user.id, user);
      preserved.push({
        email,
        reservation_no: "R-20261125-0001",
        user_id: user.id,
      });
      return json(res, { id: user.id });
    }
    if (url.pathname === "/__test/account") {
      return json(res, {
        users: [...users.values()].map((user) => ({
          email: user.email,
          name: user.name,
          phone: user.phone,
        })),
        preserved,
      });
    }

    const apiKey = req.headers.apikey;
    if (url.pathname === "/rest/v1/saju_lookup_attempts")
      return handleLookupAttempts(req, res, url);
    if (url.pathname === "/rest/v1/reservations") {
      if (req.method !== "GET" && req.method !== "HEAD") {
        writes += 1;
        return fail(res, 405, "no_write");
      }
      if (apiKey === publicKey) {
        const user = userFromRequest(req);
        const requestedUser = url.searchParams
          .get("user_id")
          ?.replace(/^eq\./, "");
        if (!user || requestedUser !== user.id) return counted(res, req, []);
        return counted(res, req, [
          {
            id: "33333333-3333-4333-8333-333333333331",
            reservation_no: "R-20261125-0001",
            status: "confirmed",
            product_name: "회원 예약 상담",
            starts_at: "2026-11-25T03:00:00.000Z",
            ends_at: "2026-11-25T03:30:00.000Z",
            counselors: { name: "상담사 A" },
          },
          {
            id: "33333333-3333-4333-8333-333333333332",
            reservation_no: "R-20261124-0001",
            status: "completed",
            product_name: "완료된 회원 상담",
            starts_at: "2026-11-24T05:00:00.000Z",
            ends_at: "2026-11-24T05:30:00.000Z",
            counselors: { name: "상담사 B" },
          },
        ]);
      }
      if (apiKey !== secretKey) return fail(res, 401, "no_authorization");
      const number = url.searchParams.get("reservation_no");
      const email = decodeURIComponent(
        (url.searchParams.get("customer_email") ?? "").replace(/^eq\./, ""),
      );
      if (
        number === "eq.R-20261113-0001" &&
        email === "guest-test@example.invalid"
      ) {
        return counted(res, req, [
          {
            reservation_no: "R-20261113-0001",
            status: "confirmed",
            product_name: "테스트 상담",
            minutes: 30,
            price: 10000,
            starts_at: "2026-11-13T03:00:00.000Z",
            ends_at: "2026-11-13T03:30:00.000Z",
            payment_method: "bank_transfer",
            cancel_reason: null,
            counselors: { name: "테스트상담사" },
          },
        ]);
      }
      return counted(res, req, []);
    }

    if (url.pathname === "/rest/v1/counselors") {
      if (req.method !== "GET") {
        writes += 1;
        return fail(res, 405, "no_write");
      }
      if (apiKey !== publicKey && apiKey !== secretKey)
        return fail(res, 401, "no_authorization");
      const row = {
        id: "22222222-2222-4222-8222-222222222222",
        slug: "a",
        name: "상담사 A",
        field: "tarot",
        fields: ["tarot"],
        tags: ["더미"],
        careers: [],
        intro: "더미 소개",
        description: "",
        image_path: null,
        is_recommended: false,
        is_new: false,
        stores: { name: "더미 매장", slug: "store-a" },
        consult_products: [
          {
            id: "11111111-1111-4111-8111-111111111111",
            name: "테스트 상담",
            minutes: 30,
            price: 10000,
          },
        ],
      };
      const slug = url.searchParams.get("slug");
      const asObject = String(req.headers.accept ?? "").includes("object+json");
      if (slug && slug !== "eq.a") {
        if (!asObject) return json(res, []);
        res.writeHead(406, {
          "content-type": "application/json; charset=utf-8",
          "cache-control": "private, no-store",
        });
        res.end(
          JSON.stringify({
            code: "PGRST116",
            message: "No rows",
          }),
        );
        return;
      }
      return json(res, asObject ? row : [row]);
    }

    if (url.pathname === "/rest/v1/consult_products") {
      if (req.method !== "GET") {
        writes += 1;
        return fail(res, 405, "no_write");
      }
      if (apiKey !== secretKey) return fail(res, 401, "no_authorization");
      const row = {
        id: "11111111-1111-4111-8111-111111111111",
        counselor_id: "22222222-2222-4222-8222-222222222222",
        name: "테스트 상담",
        minutes: 30,
        price: 10000,
        is_active: true,
      };
      const asObject = String(req.headers.accept ?? "").includes("object+json");
      return json(res, asObject ? row : [row]);
    }

    if (url.pathname === "/rest/v1/profiles") {
      if (req.method === "PATCH") {
        if (apiKey !== publicKey) return fail(res, 401, "no_authorization");
        const body = await readBody(req);
        const user = userFromRequest(req);
        const id = url.searchParams.get("id")?.replace(/^eq\./, "");
        const keys = Object.keys(body);
        if (!user || id !== user.id) return json(res, []);
        if (keys.some((key) => key !== "name" && key !== "phone")) {
          writes += 1;
          return fail(res, 403, "column_privilege");
        }
        if (typeof body.name === "string") user.name = body.name;
        user.phone = typeof body.phone === "string" ? body.phone : null;
        requests.push({ kind: "profile-update", keys });
        const row = { id: user.id, name: user.name, phone: user.phone };
        const asObject = String(req.headers.accept ?? "").includes(
          "object+json",
        );
        return json(res, asObject ? row : [row]);
      }
      if (req.method !== "GET") {
        writes += 1;
        return fail(res, 405, "no_write");
      }
      if (apiKey !== publicKey) return fail(res, 401, "no_authorization");
      const user = userFromRequest(req);
      const id = url.searchParams.get("id");
      if (!user || id !== `eq.${user.id}`) return json(res, []);
      return json(res, [
        {
          name: user.name,
          phone: user.phone ?? null,
          role: user.role ?? "user",
        },
      ]);
    }

    if (url.pathname === "/rest/v1/inquiries") {
      if (req.method !== "GET" && req.method !== "HEAD") {
        writes += 1;
        return fail(res, 405, "no_write");
      }
      if (apiKey !== publicKey) return fail(res, 401, "no_authorization");
      const user = userFromRequest(req);
      const requested = url.searchParams.get("user_id")?.replace(/^eq\./, "");
      if (!user || requested !== user.id) return counted(res, req, []);
      return counted(res, req, user.inquiries ?? []);
    }

    if (url.pathname === "/rest/v1/orders") {
      if (req.method !== "GET" && req.method !== "HEAD") {
        writes += 1;
        return fail(res, 405, "no_write");
      }
      if (apiKey !== publicKey) return fail(res, 401, "no_authorization");
      const user = userFromRequest(req);
      const requested = url.searchParams.get("user_id")?.replace(/^eq\./, "");
      if (!user || requested !== user.id) return json(res, []);
      return json(res, [
        {
          id: "44444444-4444-4444-8444-444444444441",
          user_id: user.id,
          order_no: "O-20261126-0001",
          created_at: "2026-11-26T00:01:00.000Z",
          status: "pending_payment",
          payment_method: "bank_transfer",
          subtotal: 12000,
          shipping_fee: 0,
          total: 12000,
          order_items: [
            { line_no: 1, product_name: "테스트 카드", quantity: 1 },
          ],
        },
      ]);
    }

    if (
      req.method === "POST" &&
      url.pathname === "/rest/v1/rpc/list_my_reviews"
    ) {
      if (apiKey !== publicKey) return fail(res, 401, "no_authorization");
      if (!userFromRequest(req)) return fail(res, 401, "session_not_found");
      return json(res, [
        {
          id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
          reservation_id: "66666666-6666-4666-8666-666666666666",
          counselor_id: "22222222-2222-4222-8222-222222222222",
          counselor_name: "상담사 B",
          rating: 4,
          body: "상담 내용을 짧게 남긴 비공개 후기입니다.",
          is_published: false,
          publish_consent: true,
          hidden_by_admin: false,
          created_at: "2026-11-24T15:00:00.000Z",
          updated_at: "2026-11-24T15:10:00.000Z",
        },
      ]);
    }

    if (
      req.method === "POST" &&
      url.pathname === "/rest/v1/rpc/delete_own_account"
    ) {
      if (apiKey !== publicKey) return fail(res, 401, "no_authorization");
      const user = userFromRequest(req);
      if (!user) return fail(res, 401, "session_not_found");
      for (const record of preserved) {
        if (record.email === user.email) record.user_id = null;
      }
      users.delete(user.email);
      usersById.delete(user.id);
      for (const [token, id] of sessions) {
        if (id === user.id) sessions.delete(token);
      }
      for (const [token, id] of refreshes) {
        if (id === user.id) refreshes.delete(token);
      }
      requests.push({ kind: "withdraw", email: user.email });
      return json(res, null);
    }

    if (url.pathname === "/rest/v1/teachers") {
      if (req.method !== "GET" && req.method !== "HEAD") {
        writes += 1;
        return fail(res, 405, "no_write");
      }
      if (apiKey !== publicKey) return fail(res, 401, "no_authorization");
      const user = userFromRequest(req);
      const requested = url.searchParams.get("user_id")?.replace(/^eq\./, "");
      const asObject = String(req.headers.accept ?? "").includes("object+json");
      const row =
        user && user.teacher === true && requested === user.id
          ? { user_id: user.id }
          : null;
      if (!row) {
        if (!asObject) return json(res, []);
        res.writeHead(406, {
          "content-type": "application/json; charset=utf-8",
          "cache-control": "private, no-store",
        });
        res.end(
          JSON.stringify({
            code: "PGRST116",
            message: "No rows",
          }),
        );
        return;
      }
      return json(res, asObject ? row : [row]);
    }

    if (url.pathname === "/rest/v1/member_consents") {
      if (req.method !== "POST" || apiKey !== secretKey) {
        writes += 1;
        return fail(res, 401, "no_authorization");
      }
      const body = await readBody(req);
      requests.push({ kind: "member-consent", data: body });
      return json(res, null, 201);
    }

    if (url.pathname === "/rest/v1/reviews") {
      if (req.method !== "GET" && req.method !== "HEAD") {
        writes += 1;
        return fail(res, 405, "no_write");
      }
      const filter = url.searchParams.get("id");
      if (req.method === "GET" && filter?.startsWith("in.")) {
        if (apiKey !== publicKey) return fail(res, 401, "no_authorization");
        if (!userFromRequest(req)) return fail(res, 401, "session_not_found");
        if (url.searchParams.get("select") !== "id,author_name_masked")
          return fail(res, 403, "invalid_review_projection");
        const id = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
        return json(
          res,
          filter === `in.(${id})` ? [{ id, author_name_masked: "모*명" }] : [],
        );
      }
      res.setHeader("content-range", "*/0");
      return json(res, []);
    }

    if (!url.pathname.startsWith("/auth/v1/")) {
      unexpected.push(`${req.method} ${url.pathname}`);
      return fail(res, 404, "not_found");
    }
    if (apiKey !== publicKey) return fail(res, 401, "no_authorization");

    if (url.pathname === "/auth/v1/logout") {
      sessions.delete(bearer(req));
      res.writeHead(204, { "cache-control": "private, no-store" });
      res.end();
      requests.push({ kind: "logout", scope: url.searchParams.get("scope") });
      return;
    }

    if (req.method === "GET" && url.pathname === "/auth/v1/user") {
      const user = userFromRequest(req);
      if (!user) return fail(res, 401, "session_not_found");
      return json(res, publicUser(user));
    }

    const body = await readBody(req);
    if (url.pathname === "/auth/v1/signup") {
      remember("signup", body, {
        redirectTo: url.searchParams.get("redirect_to"),
      });
      if (delayMs) await new Promise((resolve) => setTimeout(resolve, delayMs));
      if (signupMode === "rate")
        return fail(res, 429, "over_email_send_rate_limit");
      if (signupMode === "weak") return fail(res, 422, "weak_password");
      const email = String(body.email ?? "");
      const existing = users.get(email);
      if (existing) return json(res, publicUser(existing, true));
      if (typeof body.code_challenge !== "string" || !body.code_challenge)
        return fail(res, 400, "validation_failed");
      const user = {
        id: randomUUID(),
        email,
        password: body.password,
        name: body.data?.name ?? "",
        phone: "01012345678",
        confirmed: false,
        teacher: false,
      };
      users.set(email, user);
      usersById.set(user.id, user);
      const code = randomBytes(18).toString("base64url");
      codes.set(code, {
        email,
        challenge: body.code_challenge,
        kind: "signup",
        used: false,
        expired: false,
      });
      latest = {
        email,
        code,
        kind: "signup",
        redirectTo: url.searchParams.get("redirect_to"),
      };
      return json(res, publicUser(user));
    }

    if (url.pathname === "/auth/v1/recover") {
      remember("recover", body, {
        redirectTo: url.searchParams.get("redirect_to"),
      });
      const user = users.get(String(body.email ?? ""));
      if (user && typeof body.code_challenge === "string") {
        const code = randomBytes(18).toString("base64url");
        codes.set(code, {
          email: user.email,
          challenge: body.code_challenge,
          kind: "recovery",
          used: false,
          expired: false,
        });
        latest = {
          email: user.email,
          code,
          kind: "recovery",
          redirectTo: url.searchParams.get("redirect_to"),
        };
      } else {
        latest = {
          email: String(body.email ?? ""),
          code: null,
          kind: "recovery",
          redirectTo: url.searchParams.get("redirect_to"),
        };
      }
      return json(res, {});
    }

    if (url.pathname === "/auth/v1/token") {
      const grant = url.searchParams.get("grant_type");
      if (grant === "password") {
        remember("password", body);
        const user = users.get(String(body.email ?? ""));
        if (!user || user.password !== body.password)
          return fail(res, 400, "invalid_credentials");
        if (!user.confirmed) return fail(res, 400, "email_not_confirmed");
        return json(res, issue(user));
      }
      if (grant === "pkce") {
        const entry = codes.get(body.auth_code);
        const actual =
          typeof body.code_verifier === "string"
            ? challenge(body.code_verifier)
            : "";
        requests.push({
          kind: "pkce",
          matched: Boolean(entry && actual === entry.challenge),
          used: Boolean(entry?.used),
          expired: Boolean(entry?.expired),
        });
        if (!entry || entry.used) return fail(res, 400, "flow_state_not_found");
        if (entry.expired) return fail(res, 400, "flow_state_expired");
        if (actual !== entry.challenge)
          return fail(res, 400, "bad_code_verifier");
        entry.used = true;
        const user = users.get(entry.email);
        if (!user) return fail(res, 400, "user_not_found");
        if (entry.kind === "signup") user.confirmed = true;
        return json(res, issue(user));
      }
      if (grant === "refresh_token") {
        const id = refreshes.get(body.refresh_token);
        const user = id ? usersById.get(id) : null;
        if (!user) return fail(res, 401, "refresh_token_not_found");
        return json(res, issue(user));
      }
      return fail(res, 400, "validation_failed");
    }

    if (req.method === "PUT" && url.pathname === "/auth/v1/user") {
      remember("update-user", body);
      const user = userFromRequest(req);
      if (!user || typeof body.password !== "string")
        return fail(res, 401, "session_not_found");
      user.password = body.password;
      return json(res, publicUser(user));
    }

    unexpected.push(`${req.method} ${url.pathname}`);
    return fail(res, 404, "not_found");
  }

  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      resolve({
        server,
        url: `http://127.0.0.1:${address.port}`,
        publicKey,
        secretKey,
      });
    });
  });
}
