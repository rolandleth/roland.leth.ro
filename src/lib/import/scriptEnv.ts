// Credentials for the CLIs under `scripts/`. Each script loads `.env` through
// `dotenv/config`, never `.env.local`, which is where a bare `vercel env pull`
// writes, and a bare pull takes the Development values anyway. Every "not set"
// message names the file the scripts read and the command that fills it.

import { isLocalDatabaseUrl } from "@/lib/db/databaseUrl"

/** Where a script's credentials come from, appended to every "not set" message. */
export const SCRIPT_CREDENTIALS_HINT =
	"Scripts read `.env`; put production credentials there (`vercel env pull .env --environment=production`)."

/**
 * An env var's trimmed value, or `null` when it's unset or blank.
 *
 * Blank counts as unset. A check for `undefined` alone let `""` through, so the
 * script went on and failed later, inside the SDK that needed the value.
 */
export function readScriptEnv(name: string): string | null {
	const value = process.env[name]?.trim()

	return value == null || value === "" ? null : value
}

/**
 * Which database a connection string points at, as `user@host:port/database`,
 * without the password or the query string. A script prints it before it acts,
 * so the operator can see the target.
 *
 * The user is kept because the host alone doesn't say which database it is:
 * Prisma Postgres serves every database from the same host, and the user names
 * the database. `null` when the value isn't a URL.
 */
export function describeDatabaseUrl(connectionString: string): string | null {
	const url = URL.parse(connectionString)

	if (url == null || url.host === "") {
		return null
	}

	const user = url.username === "" ? "" : `${url.username}@`
	const database = url.pathname === "/" ? "" : url.pathname

	return `${user}${url.host}${database}`
}

export interface ScriptDatabase {
	/** The database's name for the terminal, or why there is none to name. */
	target: string
	/** Whether it's on this machine. Such a run must not delete from the store. */
	isLocal: boolean
}

/**
 * The database `DATABASE_URL` points a script at. Unset or unreadable counts as
 * local (`isLocalDatabaseUrl`), so it can't lead to a delete.
 */
export function readScriptDatabase(): ScriptDatabase {
	const connectionString = readScriptEnv("DATABASE_URL")

	if (connectionString == null) {
		return { target: "(DATABASE_URL is not set)", isLocal: true }
	}

	return {
		target:
			describeDatabaseUrl(connectionString) ?? "(DATABASE_URL isn't a URL)",
		isLocal: isLocalDatabaseUrl(connectionString),
	}
}
