import { describe, expect, it } from "vitest";
import { POST as login } from "../../app/login/route";
import { POST as logout } from "../../app/logout/route";
import { createToken, guard } from "./session";

const PASSWORD = "test-only-password";
function configure() {
  process.env.APP_ACCESS_PASSWORD = PASSWORD;
  process.env.SESSION_SECRET = "test-only-secret-".repeat(3);
}
const api = (headers: Record<string, string> = {}) => new Request("http://app.test/api/analyze", { method: "POST", headers: { host: "app.test", ...headers } });
const signIn = (password: string, ip: string) => login(new Request("http://app.test/login", { method: "POST", headers: { host: "app.test", "x-forwarded-for": ip }, body: new URLSearchParams({ password }) }));
const status = (request: Request) => guard(request, "test")?.status ?? 200;

describe("access control", () => {
  it("refuses missing, forged and expired sessions", () => {
    configure();
    expect(status(api())).toBe(401);
    expect(status(api({ cookie: `bl_session=${createToken()}x` }))).toBe(401);
    expect(status(api({ cookie: `bl_session=${createToken(Date.now() - 9 * 3_600_000)}` }))).toBe(401);
  });

  it("signs in with a hardened cookie and signs out", async () => {
    configure();
    expect((await signIn("wrong-password", "192.0.2.1")).status).toBe(401);
    const response = await signIn(PASSWORD, "192.0.2.1");
    const header = response.headers.get("set-cookie") ?? "";
    expect(header).toContain("HttpOnly");
    expect(header).toContain("SameSite=Strict");
    const cookie = header.split(";")[0];
    expect(status(api({ cookie }))).toBe(200);
    logout(new Request("http://app.test/logout", { method: "POST", headers: { host: "app.test", cookie } }));
    expect(status(api({ cookie }))).toBe(401);
  });

  it("ends sessions when the password changes", () => {
    configure();
    const cookie = `bl_session=${createToken()}`;
    process.env.APP_ACCESS_PASSWORD = "a-different-password";
    expect(status(api({ cookie }))).toBe(401);
  });

  it("blocks cross-site requests even with a session", () => {
    configure();
    const cookie = `bl_session=${createToken()}`;
    expect(status(api({ cookie, origin: "https://evil.example" }))).toBe(403);
    expect(status(api({ cookie, "sec-fetch-site": "cross-site" }))).toBe(403);
  });

  it("limits password guessing", async () => {
    configure();
    for (let count = 0; count < 5; count += 1) await signIn("wrong-password", "192.0.2.9");
    expect((await signIn(PASSWORD, "192.0.2.9")).status).toBe(429);
  });

  it("fails closed on partial configuration", () => {
    configure();
    delete process.env.SESSION_SECRET;
    expect(status(api())).toBe(503);
  });
});
