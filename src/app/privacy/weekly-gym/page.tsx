import AgeRangeRequest from "@/components/privacy/AgeRangeRequest"
import AppleLegalLink from "@/components/privacy/AppleLegalLink"
import ICloudDeletionSteps from "@/components/privacy/ICloudDeletionSteps"
import LegalPageLayout, {
	type LegalSectionEntry,
} from "@/components/privacy/LegalPageLayout"
import { relatedWeeklyGymLegalLinks } from "@/components/privacy/weeklyGymLegalLinks"
import { buildPageMetadata } from "@/lib/content/metadata"
import type { LegalPagePath } from "@/lib/content/legalPages"
import type { Metadata } from "next"

const PAGE_PATH: LegalPagePath = "/privacy/weekly-gym"

export const metadata: Metadata = buildPageMetadata({
	title: "Weekly Gym – Privacy Policy",
	description: "Privacy policy for the Weekly Gym app.",
	path: PAGE_PATH,
})

const sections: LegalSectionEntry[] = [
	{
		title: "Collected information",
		content: (
			<>
				<p>
					We do not collect any personally identifiable information: no name,
					address, phone number or email address. Weekly Gym has no account and
					no sign-up. What you create in Weekly Gym is stored on your device
					and, while iCloud is on for Weekly Gym, in your own iCloud account; if
					you use Weekly Gym on Apple Watch, part of it is also kept on the
					watch. All of this is described below.
				</p>
				<p>
					What you enter in Weekly Gym (your plans, each with its name,
					exercises, sets, reps or seconds, weights, supersets, days and day
					names; which plan new weeks follow, and your rotation of plans, with
					its order, whether it&apos;s on and the week it counts from; the day
					your weeks start on; each week&apos;s own copy of its plan, with that
					plan&apos;s name, the week&apos;s place in your rotation, any switch
					to another plan during the week, with that plan&apos;s name and the
					day it started, and the moves, swaps and day names you change in that
					week; the sets you log, with their exercise, values, day and time; the
					exercises you create, the ones you hide from the library included; any
					changes you make to an exercise&apos;s muscles; and the notes you
					write on exercises, one per exercise) is stored on your device, and so
					are your settings, such as units and theme. If you&apos;re signed in
					to iCloud and iCloud is on for Weekly Gym, all of it also syncs
					through your own iCloud account and is stored there, to keep it in
					step across your devices. Two settings don&apos;t sync and stay on
					each device: the app icon you pick, which iOS keeps, and your
					reminders. This sync is handled by Apple and governed by{" "}
					<AppleLegalLink />. We have no access to any of it.
				</p>
				<p>
					When you delete a plan, its days and exercises are deleted and it
					leaves your rotation, but a record of the plan stays, with its name
					and the date you deleted it, so that a device that still has the plan
					can&apos;t sync it back. Past weeks keep their copy of the plan and
					its name.
				</p>
				<p>
					When you clear a note, its text is removed, but an empty entry for the
					exercise stays, so that an older copy of the note on another device
					can&apos;t sync back.
				</p>
				<p>
					Weekly Gym has no sync switch of its own: it follows each
					device&apos;s iCloud settings. If you turn iCloud off for Weekly Gym
					on a device, that device stops syncing, and Apple&apos;s iCloud sync
					removes what you entered in Weekly Gym from it. Your settings stay on
					the device. What was already synced stays in your iCloud account until
					you delete it (see Deleting your data, below), and it comes back to
					the device when you turn iCloud on for Weekly Gym again.
				</p>
				<p>
					Weekly Gym contains no analytics, telemetry, advertising or
					third-party tracking. There&apos;s no server of ours behind it. Apart
					from iCloud sync, what Weekly Gym on your iPhone and on your Apple
					Watch send each other, the age range request, the rating prompt, and
					the App Store purchases and checks for Weekly Gym Pro, all handled by
					Apple, the app makes no network requests of its own. We never receive
					your data.
				</p>
				<p>
					If you back up your device, your Weekly Gym data may be included in
					that backup. Device backups are handled by Apple and governed by{" "}
					<AppleLegalLink />.
				</p>
			</>
		),
	},
	{
		title: "Widgets, controls, Siri and the Action button",
		content: (
			<>
				<p>
					Weekly Gym&apos;s widgets, on the Home Screen and the Lock Screen, and
					its controls, in Control Center and, on iPhone, on the Lock Screen and
					the Action button, read your data on your device. A set you log from
					one of them is saved there, like one you log in the app, and reaches
					your other devices once you next open Weekly Gym on that device. With
					Weekly Gym on your Apple Watch, the controls and complications there
					are the watch app&apos;s own, described under Apple Watch below.
					Without it, watchOS 26 or later can show your iPhone&apos;s controls
					in the watch&apos;s Control Center, and a control you use there runs
					on your iPhone, which saves the set.
				</p>
				<p>
					Siri and, on iPhone, the Action button run Weekly Gym&apos;s shortcuts
					on your device. What you say to Siri is processed by Apple and
					governed by <AppleLegalLink />; Weekly Gym receives only the request
					itself, such as an exercise and how many reps. To let you say an
					exercise&apos;s name to Siri, or pick it for a control, a widget or,
					on iPhone, the Action button, Weekly Gym gives iOS the names of this
					week&apos;s exercises and of the ones you logged recently, each with
					its main muscles. When Weekly Gym logs a set for Siri, it gives Siri
					the reply to show and say: the exercise, which set it was and its
					values. If you use Weekly Gym on Apple Watch, the watch gets the same
					names from your iPhone, without their muscles, and gives them to
					watchOS, so you can say them to Siri on the watch or pick one for Log
					a Set there; when it logs a set for Siri, it gives Siri the same
					reply.
				</p>
			</>
		),
	},
	{
		title: "Apple Watch",
		content: (
			<>
				<p>
					If you use Weekly Gym on Apple Watch, Weekly Gym on your iPhone sends
					the watch what it needs to show your week and to log it: this
					week&apos;s and next week&apos;s planned exercises, as your weeks have
					them, with their names and types (the exercises you created included),
					days, planned sets, values and supersets; this week&apos;s logged
					sets, with their exercise, values, day and time; the exercises you
					logged recently, whose names Siri and Log a Set use on the watch; the
					values of the last set you logged of each of these exercises; the day
					your weeks start on; five settings: the weight unit, the Weight step,
					One tap logs, In a superset a tap logs, and Haptics; and whether it
					has saved what the watch sent. The watch gets no plan names, day
					names, notes, muscles or earlier weeks. It keeps the latest of what it
					gets to show it, along with what you&apos;ve logged or changed there
					until your iPhone has it, your last log, so that you can undo it, and
					a message it has yet to show you, such as one about a log your iPhone
					couldn&apos;t save.
				</p>
				<p>
					What you log, change or remove on the watch, with its time, goes to
					Weekly Gym on your iPhone, which saves it and syncs it like any set
					you log there. The watch&apos;s controls and complications read what
					the watch keeps, and a set you log with them goes to your iPhone the
					same way. Apple carries what your iPhone and your watch send each
					other, and none of it reaches us.
				</p>
			</>
		),
	},
	{
		title: "Reminders",
		content: (
			<p>
				If you turn on reminders in Settings, Weekly Gym prepares them on your
				device, up to four weeks ahead, and gives them to iOS, which shows them
				at the times you choose, on your Apple Watch too if you have one. A
				reminder holds the name of the day, how many sets are open, and the
				names of up to three of their exercises. The days and times you choose
				are kept on that device and don&apos;t sync. Turning reminders off
				removes the ones that haven&apos;t shown yet. None of this reaches us.
			</p>
		),
	},
	{
		title: "Permissions",
		content: (
			<p>
				Weekly Gym asks to send you notifications only if you turn on reminders.
				It doesn&apos;t ask for access to Apple Health, your location, your
				contacts or your camera.
			</p>
		),
	},
	{
		title: "Age range",
		content: <AgeRangeRequest appName="Weekly Gym" />,
	},
	{
		title: "Exporting your logged sets",
		content: (
			<p>
				Export logged sets, in Settings, writes every set you&apos;ve logged to
				one CSV file on your device, one row per set: the set&apos;s day,
				weight, reps and seconds, with its exercise&apos;s name, its type and
				the ID Weekly Gym uses for it. It then opens the share sheet. The file
				goes only where you choose to send it, and we never receive it. The app
				keeps the file in its temporary storage until your next export or shared
				plan replaces it or iOS clears that storage.
			</p>
		),
	},
	{
		title: "Sharing and opening a plan",
		content: (
			<>
				<p>
					Share plan…, in the Plan tab and in the list of plans, writes a plan
					to a file on your device and opens the share sheet. The file holds the
					plan&apos;s name, its days and their names, and each exercise with its
					name, sets, reps or seconds and superset, plus the name, type and
					muscles of the exercises you created that the plan uses. It holds no
					weights, notes, logged sets, rotation or week start. The file goes
					only where you choose to send it, and we never receive it. The app
					keeps it in its temporary storage, with the file an export writes,
					until your next export or shared plan replaces it or iOS clears that
					storage.
				</p>
				<p>
					Open a plan file…, From a file… in New plan, and opening a plan file
					from another app read the file on your device and show what&apos;s in
					it; nothing changes until you choose. When Mail, Messages or AirDrop
					hands Weekly Gym a file, iOS keeps its own copy in the app&apos;s
					storage, and the app removes that copy once it has read the file. A
					file you open in place, from Files for example, is left as it is. A
					plan you add or use from a file is stored, and synced, like any other
					plan.
				</p>
			</>
		),
	},
	{
		title: "Purchases",
		content: (
			<>
				<p>
					Weekly Gym is free to download, and Weekly Gym Pro is an optional
					purchase through the App Store: a monthly or yearly subscription, or
					Lifetime, a one-time purchase. Any purchase is processed by Apple. We
					never receive or store your payment details; Apple&apos;s handling of
					that information is governed by <AppleLegalLink />.
				</p>
				<p>
					To know whether you have Weekly Gym Pro, the app asks the App Store on
					your device and keeps the answer on that device, where the widgets
					read it too. When the answer shows Weekly Gym Pro has ended, the app
					also keeps a note of that on the device until you get Weekly Gym Pro
					again, so that your rotation, if you have one, can go on from where it
					paused. If you close the message the app shows when Weekly Gym Pro
					ends, the app keeps the date it ended on the device, so that the
					message doesn&apos;t come back. None of this syncs, since each device
					asks the App Store for itself, and nothing about it reaches us.
				</p>
			</>
		),
	},
	{
		title: "Ratings and reviews",
		content: (
			<p>
				Weekly Gym may ask you to rate it, through Apple&apos;s own rating
				prompt. So that it doesn&apos;t ask too often, the app keeps a note on
				your device of the version that last asked, and when. The note
				doesn&apos;t sync, and nothing about it reaches us. Rate on the App
				Store, in Settings, opens Weekly Gym&apos;s page in the App Store. A
				rating or a review you give, there or in the prompt, goes to Apple and
				is governed by <AppleLegalLink />.
			</p>
		),
	},
	{
		title: "Deleting your data",
		content: <ICloudDeletionSteps appName="Weekly Gym" />,
	},
]

export default function WeeklyGymPrivacyPage() {
	return (
		<LegalPageLayout
			title="Weekly Gym – Privacy Policy"
			sections={sections}
			path={PAGE_PATH}
			contactEmail="roland+weeklygym@leth.ro"
			relatedLinks={relatedWeeklyGymLegalLinks(PAGE_PATH)}
		/>
	)
}
