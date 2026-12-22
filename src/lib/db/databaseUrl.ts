// Whether a connection string points at a database on this machine. Local
// development and production share one Blob store, so a delete decided from a
// local database's rows would take files that production's pages still show.
// Everything that deletes from the store asks this first.

/** `127.0.0.0/8`, the whole loopback range. */
const LOOPBACK_IPV4 = /^127(\.\d{1,3}){3}$/

/** Local by name. IPv6 has brackets in a URL's host and none in `?host=`. */
const LOCAL_HOSTS: ReadonlySet<string> = new Set([
	"localhost",
	"0.0.0.0",
	"::1",
	"[::1]",
])

/**
 * True when the database is on this machine, or when the string doesn't say
 * where it is: a wrong "local" leaves files in the store, a wrong "remote"
 * deletes production's.
 *
 * The driver takes a `?host=` over the URL's own host and reads no host at all
 * as `localhost`, so both places are checked and one local host is enough.
 *
 * simplified: a host check, not proof. A remote database that isn't
 * production's, such as a staging one, counts as remote and gets its deletes.
 * If one is ever added, name production's database in an env var and compare
 * against that instead.
 */
export function isLocalDatabaseUrl(connectionString: string): boolean {
	const url = URL.parse(connectionString)

	if (url == null) {
		return true
	}

	const hosts = [url.hostname, ...url.searchParams.getAll("host")].filter(
		(host) => host !== ""
	)

	return hosts.length === 0 || hosts.some(isLocalHost)
}

function isLocalHost(host: string): boolean {
	const name = host.toLowerCase()

	return (
		LOCAL_HOSTS.has(name) ||
		name.endsWith(".localhost") ||
		LOOPBACK_IPV4.test(name) ||
		isSocketPath(name)
	)
}

/** A Unix socket's folder, percent-encoded when it stands as the URL's host. */
function isSocketPath(host: string): boolean {
	return host.startsWith("/") || host.startsWith("%2f")
}
