import { DESCRIPTION_MAX_CHARS } from "@/lib/content/descriptionRules"

// Limits the Zod schemas enforce and the admin forms show. Apart from
// `schemas.ts` so a client component can read a number without shipping Zod and
// every schema to the browser.

/** The most files one bulk upload takes. */
export const BULK_MAX_FILES = 50

/**
 * The longest caption or alt text an image may have: a section image's, and
 * the product page's hero image alt. The admin inputs take their `maxLength`
 * from here.
 */
export const IMAGE_TEXT_MAX_CHARS = 300

/**
 * The longest each product-page text field may be. The admin form's inputs
 * take their `maxLength` from here, so the two can't drift.
 */
export const PRODUCT_PAGE_TEXT_LIMITS = {
	metaDescription: DESCRIPTION_MAX_CHARS,
	heroEyebrow: 80,
	heroHeadline: 80,
	heroImageAlt: IMAGE_TEXT_MAX_CHARS,
	storeNote: 120,
	closingHeadline: 80,
	closingBody: 200,
	disclaimer: 300,
} as const

/** The product page's plain-text columns, one per `PRODUCT_PAGE_TEXT_LIMITS` key. */
export type ProductPageTextKey = keyof typeof PRODUCT_PAGE_TEXT_LIMITS

/** The product-page text field keys, in the order above. */
export const PRODUCT_PAGE_TEXT_KEYS = Object.keys(
	PRODUCT_PAGE_TEXT_LIMITS
) as ProductPageTextKey[]
