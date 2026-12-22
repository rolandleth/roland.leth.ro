import { describe, expect, it } from "vitest"
import { isLocalDatabaseUrl } from "@/lib/db/databaseUrl"

// #region isLocalDatabaseUrl

describe("isLocalDatabaseUrl", () => {
	it.each([
		["postgres://localhost:5432/site_dev"],
		["postgresql://roland:secret@localhost/site_dev?sslmode=disable"],
		["postgres://LOCALHOST/site_dev"],
		["postgres://db.localhost:5432/site_dev"],
		["postgres://127.0.0.1:5432/site_dev"],
		["postgres://127.0.1.1/site_dev"],
		["postgres://0.0.0.0:5432/site_dev"],
		["postgres://[::1]:5432/site_dev"],
		["prisma+postgres://localhost:51213/?api_key=key"],
	])("is true for a database on this machine: %s", (connectionString) => {
		expect(isLocalDatabaseUrl(connectionString)).toBe(true)
	})

	it.each([
		["no host, which the driver reads as localhost", "postgres:///site_dev"],
		["a socket path as the host", "postgres://%2Fvar%2Frun%2Fpg/site_dev"],
		["a socket path in the query", "postgres:///site_dev?host=/tmp"],
		["a local host in the query", "postgres:///site_dev?host=localhost"],
	])("is true for %s", (_label, connectionString) => {
		expect(isLocalDatabaseUrl(connectionString)).toBe(true)
	})

	it("is true when the query's host, which the driver prefers, is local", () => {
		expect(
			isLocalDatabaseUrl("postgres://db.example.com/site?host=127.0.0.1")
		).toBe(true)
	})

	it.each([
		["postgres://a1b2c3:key@db.prisma.io:5432/postgres?sslmode=require"],
		["prisma+postgres://accelerate.prisma-data.net/?api_key=key"],
		["postgres://app@10.0.0.4:5432/site"],
		["postgres:///site?host=db.example.com"],
	])("is false for a database on another machine: %s", (connectionString) => {
		expect(isLocalDatabaseUrl(connectionString)).toBe(false)
	})

	it.each([
		["postgres://localhost.example.com/site"],
		["postgres://mylocalhost/site"],
		["postgres://127.example.com/site"],
		["postgres://localhost:secret@db.example.com/localhost"],
	])("isn't fooled by a local-looking part of %s", (connectionString) => {
		expect(isLocalDatabaseUrl(connectionString)).toBe(false)
	})

	it.each([["not a url"], [""], ["postgres:"]])(
		"counts %j as local, so nothing is deleted on a guess",
		(connectionString) => {
			expect(isLocalDatabaseUrl(connectionString)).toBe(true)
		}
	)
})

// #endregion
