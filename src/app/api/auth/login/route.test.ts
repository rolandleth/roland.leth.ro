import { beforeEach, describe, expect, it, vi } from "vitest"
import { createSession, verifyCredentials } from "@/lib/auth/auth"
import { POST } from "./route"

vi.mock("@/lib/auth/auth", () => ({
	verifyCredentials: vi.fn(),
	createSession: vi.fn(),
}))

// @upstash/ratelimit / @upstash/redis are only instantiated when the env var
// `KV_REST_API_TOKEN` is present at module-load time. With `.env.test` not
// setting it, these tests exercise the `ratelimit === null` branch. The
// rate-limit path is covered by an explicit integration test in future work.
function makeRequest(
	body: unknown,
	{
		rawBody,
		headers = {},
	}: { rawBody?: string; headers?: Record<string, string> } = {}
) {
	return new Request("http://localhost/api/auth/login", {
		method: "POST",
		headers: { "Content-Type": "application/json", ...headers },
		body: rawBody ?? JSON.stringify(body),
	})
}

const credentials = { email: "admin@example.com", password: "secret" }

beforeEach(() => {
	vi.resetAllMocks()
})

// #region Request origin and content type

describe("POST /api/auth/login — request checks", () => {
	it("refuses a cross-site POST with 403 before checking credentials", async () => {
		const response = await POST(
			makeRequest(credentials, {
				headers: {
					"sec-fetch-site": "cross-site",
					origin: "https://evil.example",
				},
			}) as never
		)

		expect(response.status).toBe(403)
		expect(verifyCredentials).not.toHaveBeenCalled()
	})

	it("refuses a same-site sibling origin", async () => {
		const response = await POST(
			makeRequest(credentials, {
				headers: {
					"sec-fetch-site": "same-site",
					origin: "http://other.localhost",
				},
			}) as never
		)

		expect(response.status).toBe(403)
	})

	it("accepts a same-origin POST", async () => {
		vi.mocked(verifyCredentials).mockResolvedValue(false)

		const response = await POST(
			makeRequest(credentials, {
				headers: {
					"sec-fetch-site": "same-origin",
					origin: "http://localhost",
				},
			}) as never
		)

		expect(response.status).toBe(401)
	})

	it("refuses a JSON-shaped text/plain body with 415 before parsing it", async () => {
		const response = await POST(
			makeRequest(credentials, {
				headers: { "Content-Type": "text/plain" },
			}) as never
		)

		expect(response.status).toBe(415)
		expect(verifyCredentials).not.toHaveBeenCalled()
	})
})

// #endregion

// #region Body parsing

describe("POST /api/auth/login — body parsing", () => {
	it("returns 400 when the request body isn't valid JSON", async () => {
		const response = await POST(
			makeRequest(null, { rawBody: "not-json" }) as never
		)

		expect(response.status).toBe(400)
		const data = await response.json()
		expect(data.error).toBe("Invalid request body")
	})

	it("returns 400 when the body passes schema but email is malformed", async () => {
		const response = await POST(
			makeRequest({ email: "not-an-email", password: "secret" }) as never
		)

		expect(response.status).toBe(400)
	})

	it("returns 400 when email is missing", async () => {
		const response = await POST(makeRequest({ password: "secret" }) as never)

		expect(response.status).toBe(400)
	})

	it("returns 400 when password is empty", async () => {
		const response = await POST(
			makeRequest({ email: "admin@example.com", password: "" }) as never
		)

		expect(response.status).toBe(400)
	})
})

// #endregion

// #region Credential verification

describe("POST /api/auth/login — credentials", () => {
	it("returns 401 when verifyCredentials returns false", async () => {
		vi.mocked(verifyCredentials).mockResolvedValue(false)

		const response = await POST(
			makeRequest({ email: "admin@example.com", password: "wrong" }) as never
		)

		expect(response.status).toBe(401)
		const data = await response.json()
		expect(data.error).toBe("Invalid credentials")
		expect(createSession).not.toHaveBeenCalled()
	})

	it("logs invalid credentials at warn (not error) so credential-stuffing doesn't dominate the error log", async () => {
		// Peer of the rate-limit warn demotion: routine adversarial probing
		// should not raise the error-log noise floor.
		vi.mocked(verifyCredentials).mockResolvedValue(false)

		await POST(
			makeRequest({ email: "admin@example.com", password: "wrong" }) as never
		)

		// `.env.test` doesn't set `IP_HASH_SECRET`, so the resolved bucket key is
		// the literal "global" fallback — never a raw IP. The secret-set branch
		// (which includes `{ key: "ip:<hash>" }`) is covered in the rate-limit
		// integration tests that reset the module with both Redis vars and the
		// secret stubbed.
		expect(vi.mocked(console.warn)).toHaveBeenCalledWith(
			"[api:auth:login] invalid credentials",
			{ key: "global" }
		)
		expect(vi.mocked(console.error)).not.toHaveBeenCalled()
	})

	it("creates a session and returns 200 on valid credentials", async () => {
		vi.mocked(verifyCredentials).mockResolvedValue(true)
		vi.mocked(createSession).mockResolvedValue(undefined)

		const response = await POST(
			makeRequest({ email: "admin@example.com", password: "right" }) as never
		)

		expect(response.status).toBe(200)
		expect(createSession).toHaveBeenCalledOnce()
		const data = await response.json()
		expect(data.ok).toBe(true)
	})

	it("logs a throw from the check or the session and answers 500 without the reason", async () => {
		vi.mocked(verifyCredentials).mockRejectedValueOnce(new Error("bad hash"))
		const checkFailed = await POST(makeRequest(credentials) as never)

		vi.mocked(verifyCredentials).mockResolvedValue(true)
		vi.mocked(createSession).mockRejectedValueOnce(
			new Error("SESSION_SECRET is not set")
		)
		const sessionFailed = await POST(makeRequest(credentials) as never)

		expect(checkFailed.status).toBe(500)
		expect(sessionFailed.status).toBe(500)
		expect(await sessionFailed.json()).toEqual({ error: "Login failed" })
		expect(vi.mocked(console.error)).toHaveBeenCalledWith(
			"[api:auth:login] login failed",
			expect.objectContaining({ message: "SESSION_SECRET is not set" })
		)
	})

	it("passes the parsed email and password to verifyCredentials", async () => {
		vi.mocked(verifyCredentials).mockResolvedValue(true)

		await POST(
			makeRequest({
				email: "ADMIN@example.com",
				password: "a-long-password",
			}) as never
		)

		// loginSchema normalizes the email to lowercase + trim before reaching
		// `verifyCredentials`, so a mixed-case typo still matches the configured
		// admin email.
		expect(verifyCredentials).toHaveBeenCalledWith(
			"admin@example.com",
			"a-long-password"
		)
	})

	it("emits an info-level audit log on a successful login", async () => {
		vi.mocked(verifyCredentials).mockResolvedValue(true)

		await POST(
			makeRequest({ email: "admin@example.com", password: "right" }) as never
		)

		// Successful logins are the audit trail; without this line, the access log
		// can't answer "did the legitimate user log in at 3am?".
		expect(vi.mocked(console.info)).toHaveBeenCalledWith(
			"[api:auth:login] success"
		)
	})

	it("logs schema-validation failures at warn level with issue paths only", async () => {
		await POST(
			makeRequest({ email: "not-an-email", password: "secret" }) as never
		)

		// Path is logged so a real client bug is debuggable; values are NEVER
		// included so the access log can't expose submitted credentials.
		expect(vi.mocked(console.warn)).toHaveBeenCalledWith(
			expect.stringMatching(
				/^\[api:auth:login\] schema validation failed: (email|password)/
			)
		)
	})
})

// #endregion
