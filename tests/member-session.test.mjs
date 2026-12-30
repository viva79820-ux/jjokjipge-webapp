import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const ts = require("typescript");
const reactServer = require("../node_modules/react/cjs/react.react-server.development.js");
const internals =
  reactServer.__SERVER_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE;
const userId = "22222222-2222-4222-8222-222222222222";
const confirmedUser = {
  id: userId,
  email: "member@example.invalid",
  email_confirmed_at: "2026-11-13T00:00:00.000Z",
};

function load(specifier, adapters) {
  const cache = new Map();
  function resolveFile(name, parent) {
    const raw = name.startsWith("@/")
      ? new URL(`../${name.slice(2)}`, import.meta.url)
      : new URL(name, parent);
    const path = fileURLToPath(raw);
    const found = [path, `${path}.ts`, `${path}.tsx`].find((item) =>
      existsSync(item),
    );
    if (!found) throw new Error(`Missing module: ${name}`);
    return found;
  }
  function instantiate(filename) {
    if (cache.has(filename)) return cache.get(filename).exports;
    const compiled = ts.transpileModule(readFileSync(filename, "utf8"), {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
      },
    }).outputText;
    const commonjs = { exports: {} };
    cache.set(filename, commonjs);
    const parent = new URL(`file:///${filename.replaceAll("\\", "/")}`);
    new Function("require", "exports", "module", compiled)(
      (name) => {
        if (name in adapters) return adapters[name];
        if (name.startsWith(".") || name.startsWith("@/"))
          return instantiate(resolveFile(name, parent));
        throw new Error(`Unexpected dependency: ${name}`);
      },
      commonjs.exports,
      commonjs,
    );
    return commonjs.exports;
  }
  return instantiate(resolveFile(specifier, import.meta.url));
}

function redirectError(path) {
  const error = new Error("NEXT_REDIRECT");
  error.digest = `NEXT_REDIRECT;push;${path};303;`;
  return error;
}

function isRedirect(error) {
  return (
    error &&
    typeof error === "object" &&
    typeof error.digest === "string" &&
    error.digest.startsWith("NEXT_REDIRECT;")
  );
}

async function settle(promise) {
  try {
    return { state: await promise };
  } catch (error) {
    if (!isRedirect(error)) throw error;
    return { redirect: error.digest.split(";")[2] };
  }
}

function withRequest(run) {
  const previous = internals.A;
  const caches = new Map();
  internals.A = {
    getCacheForType(create) {
      let stored = caches.get(create);
      if (!stored) {
        stored = create();
        caches.set(create, stored);
      }
      return stored;
    },
  };
  return Promise.resolve()
    .then(run)
    .finally(() => {
      internals.A = previous;
    });
}

function sessionModule(state) {
  const calls = [];
  const session = load("../lib/member-auth/session.ts", {
    "server-only": {},
    react: reactServer,
    "@/lib/supabase/server": {
      async createClient() {
        return {
          auth: {
            async getUser() {
              calls.push("getUser");
              if (state.getUserError) {
                return { data: { user: null }, error: state.getUserError };
              }
              return {
                data: { user: state.user ?? null },
                error: state.user ? null : { code: "session_missing" },
              };
            },
          },
          from(table) {
            calls.push(["from", table]);
            return {
              select(columns) {
                calls.push(["select", columns]);
                return this;
              },
              eq(column, value) {
                calls.push(["eq", column, value]);
                return this;
              },
              async maybeSingle() {
                calls.push("maybeSingle");
                return (
                  state.profile ?? {
                    data: { name: "테스트회원", phone: "01012345678" },
                    error: null,
                  }
                );
              },
            };
          },
        };
      },
    },
  });
  return { ...session, calls };
}

test("one request shares a single auth lookup and the next request runs again", async () => {
  const state = { user: confirmedUser };
  const session = sessionModule(state);
  await withRequest(async () => {
    const first = await session.getConfirmedUser();
    const second = await session.getConfirmedUser();
    const member = await session.getMember();
    const memberAgain = await session.getMember();
    assert.deepEqual(first, {
      status: "ok",
      id: userId,
      email: "member@example.invalid",
    });
    assert.equal(second, first);
    assert.equal(memberAgain, member);
    assert.equal(member.name, "테스트회원");
    assert.equal(member.phone, "01012345678");
    assert.equal(session.calls.filter((call) => call === "getUser").length, 1);
    assert.equal(
      session.calls.filter((call) => call === "maybeSingle").length,
      1,
    );
  });

  state.user = {
    ...confirmedUser,
    email: "next@example.invalid",
  };
  await withRequest(async () => {
    const again = await session.getConfirmedUser();
    assert.equal(again.email, "next@example.invalid");
  });
  assert.equal(session.calls.filter((call) => call === "getUser").length, 2);
});

test("missing, invalid, and unconfirmed users stay unchanged and skip profiles", async () => {
  const cases = [
    { user: null, status: "unavailable" },
    {
      user: { id: "not-a-uuid", email: "member@example.invalid" },
      status: "unavailable",
    },
    {
      user: { id: userId, email: "" },
      status: "unavailable",
    },
    {
      user: {
        id: userId,
        email: "member@example.invalid",
        email_confirmed_at: null,
      },
      status: "unconfirmed",
    },
    {
      user: null,
      getUserError: { code: "session_missing" },
      status: "unavailable",
    },
  ];
  for (const item of cases) {
    const session = sessionModule(item);
    await withRequest(async () => {
      const first = await session.getConfirmedUser();
      const second = await session.getConfirmedUser();
      const member = await session.getMember();
      assert.deepEqual(first, { status: item.status });
      assert.deepEqual(second, { status: item.status });
      assert.equal(member, null);
      assert.equal(
        session.calls.filter((call) => call === "getUser").length,
        1,
      );
      assert.equal(
        session.calls.some((call) => call[0] === "from"),
        false,
      );
    });
  }
});

test("a profile read failure still returns the confirmed account without a second auth lookup", async () => {
  const session = sessionModule({
    user: confirmedUser,
    profile: { data: null, error: { code: "57014" } },
  });
  await withRequest(async () => {
    const member = await session.getMember();
    await session.getMember();
    assert.deepEqual(member, {
      id: userId,
      email: "member@example.invalid",
      name: null,
      phone: null,
    });
    assert.equal(session.calls.filter((call) => call === "getUser").length, 1);
  });
});

test("login checks the user only after the password sign-in in the same request", async () => {
  const calls = [];
  let current = null;
  const actions = load("../lib/member-auth/actions.ts", {
    react: reactServer,
    "server-only": {},
    "next/cache": {
      revalidatePath() {
        calls.push("revalidate");
      },
    },
    "next/headers": {
      headers: async () => ({
        get() {
          return null;
        },
      }),
    },
    "next/navigation": {
      redirect(path) {
        throw redirectError(path);
      },
      unstable_rethrow(error) {
        if (isRedirect(error)) throw error;
      },
    },
    "@/lib/points/signup": { async grantSignupPoints() {} },
    "@/lib/supabase/server": {
      async createClient() {
        return {
          auth: {
            async signInWithPassword(body) {
              calls.push(["signIn", body.email]);
              current = {
                id: userId,
                email: body.email,
                email_confirmed_at: "2026-11-13T00:00:00.000Z",
              };
              return {
                data: { user: current, session: { access_token: "session" } },
                error: null,
              };
            },
            async getUser() {
              calls.push("getUser");
              return {
                data: { user: current },
                error: current ? null : { code: "session_missing" },
              };
            },
            async signOut() {
              calls.push("signOut");
              current = null;
              return { error: null };
            },
          },
          from() {
            throw new Error("profile");
          },
        };
      },
    },
    "./consents": {
      async recordSignupConsent() {},
    },
  });
  const form = new FormData();
  form.set("email", "Member@Example.Invalid");
  form.set("password", "Test-Pass-88");
  form.set("next", "/mypage");
  await withRequest(async () => {
    const result = await settle(actions.login({}, form));
    assert.equal(result.redirect, "/mypage");
    assert.deepEqual(
      calls.filter((call) => call === "getUser"),
      ["getUser"],
    );
    assert.equal(
      calls.indexOf("getUser") >
        calls.findIndex((call) => call[0] === "signIn"),
      true,
    );
    assert.equal(calls.includes("signOut"), false);
  });

  current = null;
  calls.length = 0;
  const unconfirmed = load("../lib/member-auth/actions.ts", {
    react: reactServer,
    "server-only": {},
    "next/cache": { revalidatePath() {} },
    "next/headers": {
      headers: async () => ({
        get() {
          return null;
        },
      }),
    },
    "next/navigation": {
      redirect(path) {
        throw redirectError(path);
      },
      unstable_rethrow(error) {
        if (isRedirect(error)) throw error;
      },
    },
    "@/lib/points/signup": { async grantSignupPoints() {} },
    "@/lib/supabase/server": {
      async createClient() {
        return {
          auth: {
            async signInWithPassword() {
              current = {
                id: userId,
                email: "member@example.invalid",
                email_confirmed_at: null,
              };
              return {
                data: { user: current, session: { access_token: "session" } },
                error: null,
              };
            },
            async getUser() {
              calls.push("getUser");
              return { data: { user: current }, error: null };
            },
            async signOut() {
              calls.push("signOut");
              current = null;
              return { error: null };
            },
          },
          from() {
            throw new Error("profile");
          },
        };
      },
    },
    "./consents": { async recordSignupConsent() {} },
  });
  const unconfirmedForm = new FormData();
  unconfirmedForm.set("email", "member@example.invalid");
  unconfirmedForm.set("password", "Test-Pass-88");
  await withRequest(async () => {
    const result = await settle(unconfirmed.login({}, unconfirmedForm));
    assert.match(result.state.message, /이메일 인증을 마친 뒤/);
    assert.deepEqual(calls, ["getUser", "signOut"]);
  });
});
