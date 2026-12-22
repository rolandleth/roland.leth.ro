import LegalPageLayout, {
	type LegalSectionEntry,
} from "@/components/privacy/LegalPageLayout"
import { buildPageMetadata } from "@/lib/content/metadata"
import type { LegalPagePath } from "@/lib/content/legalPages"
import type { Metadata } from "next"

const PAGE_PATH: LegalPagePath = "/privacy"

export const metadata: Metadata = buildPageMetadata({
	title: "Privacy Policy",
	description: "Privacy policy for roland.leth.ro.",
	path: PAGE_PATH,
})

const sections: LegalSectionEntry[] = [
	{
		title: "Collected information",
		content: (
			<>
				<p>
					We do not use technologies like web beacons or unique device
					identifiers. This site runs on{" "}
					<a href="https://vercel.com/legal/privacy-policy">Vercel</a>, whose
					infrastructure logs basic request data such as your IP address,
					browser, operating system, and device type.
				</p>
				<p>
					We do not ask you for personal details. There are no accounts and no
					comments, so we hold no name, address, phone number, or email address
					for you. If you search the blog, the words you search for are part of
					the page&apos;s address, so they reach our server and can appear in
					Vercel&apos;s request logs.
				</p>
				<p>
					This site uses{" "}
					<a href="https://vercel.com/docs/analytics">Vercel Analytics</a> and{" "}
					<a href="https://vercel.com/docs/speed-insights">
						Vercel Speed Insights
					</a>
					, which are cookie-free and do not track individuals. They collect
					only aggregated, anonymous data such as page views, general geographic
					region, and how fast pages load.
				</p>
				<p>
					We do not knowingly contact or collect personal information from
					children under 13. If you believe we have inadvertently collected such
					information, please contact us so we can promptly obtain parental
					consent or remove the information.
				</p>
			</>
		),
	},
	{
		title: "Sharing",
		content: (
			<>
				<p>
					We have no personal details about you to sell or share, and we would
					not.
				</p>
				<p>
					We may share anonymous or pseudonymous information with vendors and
					contractors solely to operate this site. Their use is limited to these
					purposes, subject to confidentiality agreements, and they take
					reasonable steps to safeguard the data they hold on our behalf.
				</p>
			</>
		),
	},
	{
		title: "Third parties",
		content: (
			<p>
				To operate this site, we may make anonymous or pseudonymous information
				available to third parties in limited circumstances: (1) with your
				express consent, (2) when required by law, (3) to protect our rights or
				property, or (4) to any successor in a merger, acquisition, or sale of
				assets. Your consent will not be required in these cases, but we will
				attempt to notify you to the extent permitted by law.
			</p>
		),
	},
]

export default function PrivacyPage() {
	return (
		<LegalPageLayout
			title="Privacy Policy"
			sections={sections}
			path={PAGE_PATH}
			contactEmail="roland+hi@leth.ro"
		/>
	)
}
