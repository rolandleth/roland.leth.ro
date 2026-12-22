// The `(gallery)` group exists for this file — see the same note on
// `blog/[section]/(list)/loading.tsx`. At `projects/` this skeleton also wrapped
// `/projects/:slug`, whose Suspense boundary made `notFound()` serve the 404
// page with a 200 status. The group scopes it to the gallery page alone, leaving
// the detail route free to return a real 404.

/** An app tile's shape (`AppTile`): title, eyebrow, summary, button, image. */
function TileSkeleton() {
	return (
		<div className="flex animate-pulse flex-col overflow-hidden rounded-3xl border border-(--color-border) px-7 pt-9 min-[900px]:px-11 min-[900px]:pt-11">
			<div className="flex items-center gap-4">
				<div className="bg-border h-12 w-12 shrink-0 rounded-xl" />
				<div className="bg-border h-9 w-1/2 rounded" />
			</div>
			<div className="bg-border mt-4 h-5 w-2/3 rounded" />
			<div className="mt-6 space-y-2.5">
				<div className="bg-border h-4 w-full rounded" />
				<div className="bg-border h-4 w-full rounded" />
				<div className="bg-border h-4 w-3/5 rounded" />
			</div>
			<div className="bg-border mt-6 h-10 w-36 rounded-lg" />
			<div className="bg-border mt-10 aspect-[1270/630] w-full rounded-t-xl" />
		</div>
	)
}

/** The gallery's first tiles, in its own frame and grid, so nothing jumps. */
export default function ProjectsLoading() {
	return (
		<div className="product-frame pt-8 pb-24 sm:pt-12">
			<div className="bg-border mb-8 h-[34px] w-36 animate-pulse rounded min-[900px]:h-10" />

			<div className="grid gap-4 min-[900px]:grid-cols-2">
				<TileSkeleton />
				<TileSkeleton />
			</div>
		</div>
	)
}
