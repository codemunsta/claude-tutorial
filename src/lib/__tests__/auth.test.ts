// @vitest-environment node
import { describe, test, expect, vi, beforeEach } from "vitest";
import { SignJWT } from "jose";

vi.mock("server-only", () => ({}));

const mockCookieStore = {
  get: vi.fn(),
  set: vi.fn(),
  delete: vi.fn(),
};
vi.mock("next/headers", () => ({
  cookies: vi.fn(() => mockCookieStore),
}));

const JWT_SECRET = new TextEncoder().encode("development-secret-key");

async function mintToken(
  payload: object,
  expiration: string | number | Date = "7d"
): Promise<string> {
  return new SignJWT({ ...payload })
    .setProtectedHeader({ alg: "HS256" })
    .setExpirationTime(expiration)
    .setIssuedAt()
    .sign(JWT_SECRET);
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.unstubAllEnvs();
});

describe("createSession", () => {
  test("sets an HTTP-only cookie named auth-token", async () => {
    const { createSession } = await import("@/lib/auth");
    await createSession("user-123", "user@example.com");

    expect(mockCookieStore.set).toHaveBeenCalledOnce();
    const [name, , options] = mockCookieStore.set.mock.calls[0];
    expect(name).toBe("auth-token");
    expect(options.httpOnly).toBe(true);
    expect(options.sameSite).toBe("lax");
    expect(options.path).toBe("/");
  });

  test("cookie expires ~7 days from now", async () => {
    const { createSession } = await import("@/lib/auth");
    const before = Date.now();
    await createSession("user-123", "user@example.com");
    const after = Date.now();

    const [, , options] = mockCookieStore.set.mock.calls[0];
    const expiresMs = options.expires.getTime();
    const sevenDaysMs = 7 * 24 * 60 * 60 * 1000;

    expect(expiresMs).toBeGreaterThanOrEqual(before + sevenDaysMs - 1000);
    expect(expiresMs).toBeLessThanOrEqual(after + sevenDaysMs + 1000);
  });

  test("secure is false when NODE_ENV is not production", async () => {
    const { createSession } = await import("@/lib/auth");
    await createSession("user-123", "user@example.com");

    const [, , options] = mockCookieStore.set.mock.calls[0];
    expect(options.secure).toBe(false);
  });

  test("secure is true when NODE_ENV is production", async () => {
    vi.stubEnv("NODE_ENV", "production");
    const { createSession } = await import("@/lib/auth");
    await createSession("user-123", "user@example.com");

    const [, , options] = mockCookieStore.set.mock.calls[0];
    expect(options.secure).toBe(true);
  });

  test("token is a valid JWT containing userId and email", async () => {
    const { createSession } = await import("@/lib/auth");
    const { jwtVerify } = await import("jose");

    await createSession("user-123", "user@example.com");

    const [, token] = mockCookieStore.set.mock.calls[0];
    const { payload } = await jwtVerify(token, JWT_SECRET);

    expect(payload.userId).toBe("user-123");
    expect(payload.email).toBe("user@example.com");
  });
});

describe("getSession", () => {
  test("returns null when no cookie exists", async () => {
    const { getSession } = await import("@/lib/auth");
    mockCookieStore.get.mockReturnValue(undefined);

    const session = await getSession();
    expect(session).toBeNull();
  });

  test("returns session payload for a valid token", async () => {
    const { getSession } = await import("@/lib/auth");
    const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
    const token = await mintToken({ userId: "user-123", email: "user@example.com", expiresAt });
    mockCookieStore.get.mockReturnValue({ value: token });

    const session = await getSession();
    expect(session).not.toBeNull();
    expect(session?.userId).toBe("user-123");
    expect(session?.email).toBe("user@example.com");
  });

  test("returns null for an expired token", async () => {
    const { getSession } = await import("@/lib/auth");
    const expiredAt = Math.floor(Date.now() / 1000) - 10;
    const token = await mintToken({ userId: "user-123", email: "user@example.com" }, expiredAt);
    mockCookieStore.get.mockReturnValue({ value: token });

    const session = await getSession();
    expect(session).toBeNull();
  });

  test("returns null for a tampered token", async () => {
    const { getSession } = await import("@/lib/auth");
    mockCookieStore.get.mockReturnValue({ value: "not.a.valid.jwt" });

    const session = await getSession();
    expect(session).toBeNull();
  });
});

describe("deleteSession", () => {
  test("calls cookieStore.delete with auth-token", async () => {
    const { deleteSession } = await import("@/lib/auth");
    await deleteSession();

    expect(mockCookieStore.delete).toHaveBeenCalledOnce();
    expect(mockCookieStore.delete).toHaveBeenCalledWith("auth-token");
  });
});

describe("verifySession", () => {
  test("returns null when no cookie on the request", async () => {
    const { verifySession } = await import("@/lib/auth");
    const { NextRequest } = await import("next/server");

    const req = new NextRequest("http://localhost/");
    const session = await verifySession(req);
    expect(session).toBeNull();
  });

  test("returns session payload for a valid token", async () => {
    const { verifySession } = await import("@/lib/auth");
    const { NextRequest } = await import("next/server");

    const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
    const token = await mintToken({ userId: "user-456", email: "other@example.com", expiresAt });
    const req = new NextRequest("http://localhost/", {
      headers: { cookie: `auth-token=${token}` },
    });

    const session = await verifySession(req);
    expect(session).not.toBeNull();
    expect(session?.userId).toBe("user-456");
    expect(session?.email).toBe("other@example.com");
  });

  test("returns null for an expired token", async () => {
    const { verifySession } = await import("@/lib/auth");
    const { NextRequest } = await import("next/server");

    const expiredAt = Math.floor(Date.now() / 1000) - 10;
    const token = await mintToken({ userId: "user-456", email: "other@example.com" }, expiredAt);
    const req = new NextRequest("http://localhost/", {
      headers: { cookie: `auth-token=${token}` },
    });

    const session = await verifySession(req);
    expect(session).toBeNull();
  });

  test("returns null for an invalid token", async () => {
    const { verifySession } = await import("@/lib/auth");
    const { NextRequest } = await import("next/server");

    const req = new NextRequest("http://localhost/", {
      headers: { cookie: "auth-token=garbage.token.value" },
    });

    const session = await verifySession(req);
    expect(session).toBeNull();
  });
});
