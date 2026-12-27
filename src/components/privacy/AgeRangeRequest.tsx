import AppleLegalLink from "@/components/privacy/AppleLegalLink"

interface AgeRangeRequestProps {
	/** The app's name as the page writes it, such as "Weekly Gym". */
	appName: string
	/** The system the app runs on. Defaults to "iOS"; Continuum is a Mac app. */
	systemName?: "iOS" | "macOS"
}

/**
 * The "Age range" text for an app that asks the system for the user's age range
 * where a law requires it (California's Civil Code 1798.501, from January 1,
 * 2027). The Continuum, Digest, Reckon and Weekly Gym privacy pages share it,
 * because the apps share the behavior: each asks once per install, only when the
 * system says the user is required to share, drops the answer, and stores only
 * that it asked, in defaults that never sync. An app that starts using the
 * answer needs its own text.
 *
 * The app asks the system, never the system the reader: where a law requires
 * sharing, Apple sets Age Range for Apps to Always, which answers the app
 * without a prompt.
 */
export default function AgeRangeRequest({
	appName,
	systemName = "iOS",
}: AgeRangeRequestProps) {
	return (
		<p>
			Where the law requires it, {appName} asks {systemName} for your age range,
			such as 13 to 15 or 18 and over. Depending on where you live and on your
			settings, {systemName} may share it without asking you, or check with you
			first. {appName} works the same for all ages, and it doesn&apos;t use the
			answer, keep it or send it anywhere. It keeps only a note on your device
			that it asked, so that it doesn&apos;t ask again. The note doesn&apos;t
			sync, and none of this reaches us. Apple&apos;s handling of your age range
			is governed by <AppleLegalLink />.
		</p>
	)
}
