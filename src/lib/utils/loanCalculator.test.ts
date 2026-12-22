import { describe, expect, it } from "vitest"
import computeLoan, {
	formatNumber,
	LOAN_FIELD_RULES,
	MAX_ANNUAL_INTEREST_RATE,
	MAX_PERIOD_MONTHS,
	parseLoanField,
} from "@/lib/utils/loanCalculator"

const baseParams = {
	period: 360,
	loan: 100_000,
	additionalCosts: 0,
	annualInterestRate: 5,
	additionalMonthlyPayment: 0,
	extraPayments: { limit: 0, value: 0, frequency: 1 },
}

// #region formatNumber

describe("formatNumber", () => {
	// Pinned to en-US so SSR and client never disagree on hydration.
	it("formats with 2 decimal digits by default", () => {
		expect(formatNumber(1234.5)).toBe("1,234.50")
	})

	it("pads short fractions to the requested precision", () => {
		expect(formatNumber(7, 3)).toBe("7.000")
	})

	it("truncates to the requested maximum digits", () => {
		expect(formatNumber(1.2345, 2)).toBe("1.23")
	})

	it("handles zero", () => {
		expect(formatNumber(0)).toBe("0.00")
	})
})

// #endregion

// #region Zero-loan short-circuit

describe("computeLoan — zero loan short-circuit", () => {
	it("returns all zeros plus additionalCosts as total when loan is 0", () => {
		const result = computeLoan({ ...baseParams, loan: 0, additionalCosts: 250 })
		expect(result).toEqual({
			baseMonthlyPayment: 0,
			actualMonthlyPayment: 0,
			actualMonthlyPaymentWithExtra: 0,
			total: 250,
			totalInterest: 0,
			percentageOfOverpay: 0,
			durationOfRepay: 0,
			numberOfPaidExtraPayments: 0,
			valueOfPaidExtraPayments: 0,
			repayDurationDifference: baseParams.period,
		})
	})

	it("also short-circuits on negative loan input", () => {
		// `loan <= 0` guard prevents a divide-by-zero in PMT on negative inputs,
		// and keeps downstream percentage math defined.
		const result = computeLoan({ ...baseParams, loan: -50 })
		expect(result.baseMonthlyPayment).toBe(0)
		expect(result.durationOfRepay).toBe(0)
	})
})

// #endregion

// #region Throwing input

describe("computeLoan — input validation", () => {
	it("throws when extraPayments.frequency < 1", () => {
		expect(() =>
			computeLoan({
				...baseParams,
				extraPayments: { limit: 0, value: 100, frequency: 0 },
			})
		).toThrow(/frequency/)
	})

	it("throws when extraPayments.frequency is negative", () => {
		expect(() =>
			computeLoan({
				...baseParams,
				extraPayments: { limit: 0, value: 100, frequency: -1 },
			})
		).toThrow(/frequency/)
	})

	it("throws on negative annualInterestRate (would produce a negative totalInterest)", () => {
		expect(() =>
			computeLoan({ ...baseParams, annualInterestRate: -1 })
		).toThrow(/annualInterestRate/)
	})

	it("throws on zero period", () => {
		expect(() => computeLoan({ ...baseParams, period: 0 })).toThrow(/period/)
	})

	it("throws on negative period", () => {
		expect(() => computeLoan({ ...baseParams, period: -10 })).toThrow(/period/)
	})

	it("throws past the maximum period instead of looping that many times", () => {
		expect(() =>
			computeLoan({ ...baseParams, period: MAX_PERIOD_MONTHS + 1 })
		).toThrow(/period/)
	})

	it("accepts exactly the maximum period", () => {
		const result = computeLoan({ ...baseParams, period: MAX_PERIOD_MONTHS })
		expect(result.durationOfRepay).toBe(MAX_PERIOD_MONTHS)
	})

	it("stays finite at the maximum rate over the maximum period", () => {
		const result = computeLoan({
			...baseParams,
			period: MAX_PERIOD_MONTHS,
			annualInterestRate: MAX_ANNUAL_INTEREST_RATE,
		})

		expect(Number.isFinite(result.baseMonthlyPayment)).toBe(true)
		expect(Number.isFinite(result.total)).toBe(true)
	})
})

// #endregion

// #region parseLoanField

describe("parseLoanField", () => {
	const rule = { min: 1, max: 10, isWholeNumber: true }

	it("returns the number for a value inside the rule", () => {
		expect(parseLoanField("5", rule)).toEqual({ value: 5, error: null })
	})

	it("accepts both bounds", () => {
		expect(parseLoanField("1", rule).value).toBe(1)
		expect(parseLoanField("10", rule).value).toBe(10)
	})

	it("ignores surrounding whitespace", () => {
		expect(parseLoanField("  7 ", rule).value).toBe(7)
	})

	it("rejects an empty field instead of reading it as zero", () => {
		expect(parseLoanField("", rule)).toEqual({
			value: null,
			error: "Enter a number.",
		})
		expect(parseLoanField("   ", rule).error).toBe("Enter a number.")
	})

	it("rejects text that is not wholly a number", () => {
		expect(parseLoanField("12abc", rule).error).toBe("Enter a number.")
	})

	it("rejects values that overflow to infinity", () => {
		expect(parseLoanField("1e400", { min: 0 }).error).toBe("Enter a number.")
	})

	it("rejects a value below the minimum", () => {
		expect(parseLoanField("0", rule).error).toBe("Use 1 or more.")
		expect(parseLoanField("-3", rule).error).toBe("Use 1 or more.")
	})

	it("rejects a value above the maximum", () => {
		expect(parseLoanField("11", rule).error).toBe("Use 10 or less.")
	})

	it("rejects a decimal where the rule wants a whole number", () => {
		expect(parseLoanField("2.5", rule).error).toBe("Use a whole number.")
	})

	it("accepts a decimal where the rule allows one", () => {
		expect(parseLoanField("2.5", { min: 0 }).value).toBe(2.5)
	})

	it("has no upper bound when the rule sets none", () => {
		expect(parseLoanField("1000000000", { min: 0 }).value).toBe(1_000_000_000)
	})
})

describe("LOAN_FIELD_RULES", () => {
	// Every value the rules accept must be one `computeLoan` accepts, or the
	// form can still hand it a value that throws during render.
	it("keeps each rule's minimum inside computeLoan's preconditions", () => {
		const atMinimum = {
			...baseParams,
			period: LOAN_FIELD_RULES.period.min,
			annualInterestRate: LOAN_FIELD_RULES.annualInterestRate.min,
			extraPayments: {
				value: LOAN_FIELD_RULES.extraPaymentValue.min,
				frequency: LOAN_FIELD_RULES.extraPaymentFrequency.min,
				limit: LOAN_FIELD_RULES.extraPaymentLimit.min,
			},
		}

		expect(() => computeLoan(atMinimum)).not.toThrow()
	})

	it("keeps the period's maximum inside computeLoan's preconditions", () => {
		expect(() =>
			computeLoan({ ...baseParams, period: LOAN_FIELD_RULES.period.max })
		).not.toThrow()
	})
})

// #endregion

// #region Reference PMT values

describe("computeLoan — reference PMT values", () => {
	it("computes ~$536.82 monthly for $100k @ 5% over 360 months", () => {
		// Standard mortgage reference: $100,000 principal, 5% annual rate, 30 years.
		const result = computeLoan(baseParams)
		expect(result.baseMonthlyPayment).toBeCloseTo(536.82, 2)
	})

	it("computes a principal-only monthly payment at 0% interest", () => {
		// At 0% rate, PMT degenerates to loan / period.
		const result = computeLoan({
			...baseParams,
			annualInterestRate: 0,
		})
		expect(result.baseMonthlyPayment).toBeCloseTo(100_000 / 360, 2)
		expect(result.totalInterest).toBe(0)
	})

	it("adds the extra monthly payment to actualMonthlyPayment", () => {
		const result = computeLoan({
			...baseParams,
			additionalMonthlyPayment: 100,
		})
		expect(result.actualMonthlyPayment).toBeCloseTo(
			result.baseMonthlyPayment + 100,
			2
		)
	})

	it("includes the principal, interest, and additionalCosts in total", () => {
		const result = computeLoan({
			...baseParams,
			additionalCosts: 500,
		})
		expect(result.total).toBeCloseTo(100_000 + 500 + result.totalInterest, 2)
	})

	it("derives percentageOfOverpay from totalInterest / loan", () => {
		const result = computeLoan(baseParams)
		expect(result.percentageOfOverpay).toBeCloseTo(
			(result.totalInterest / 100_000) * 100,
			4
		)
	})
})

// #endregion

// #region Repay duration and extra payments

describe("computeLoan — accelerated repay via extras", () => {
	it("repays in exactly `period` months with no extra payments at a fair rate", () => {
		// Baseline: no extras, interest rate set so PMT exactly amortizes over
		// the full term; durationOfRepay should land on `period`.
		const result = computeLoan(baseParams)
		expect(result.durationOfRepay).toBe(baseParams.period)
		expect(result.repayDurationDifference).toBe(0)
	})

	it("shortens the repay duration when an additional monthly payment is set", () => {
		const base = computeLoan(baseParams)
		const withExtra = computeLoan({
			...baseParams,
			additionalMonthlyPayment: 200,
		})
		expect(withExtra.durationOfRepay).toBeLessThan(base.durationOfRepay)
		expect(withExtra.repayDurationDifference).toBeGreaterThan(0)
	})

	it("charges one month's interest when the first payment is larger than the loan", () => {
		// 1,000 at 12% a year owes 10 after a month. The payment overshoots what's
		// left, and the overshoot must not lower the cost.
		const result = computeLoan({
			...baseParams,
			loan: 1000,
			annualInterestRate: 12,
			additionalCosts: 0,
			additionalMonthlyPayment: 5000,
		})

		expect(result.durationOfRepay).toBe(1)
		expect(result.totalInterest).toBeCloseTo(10)
		expect(result.total).toBeCloseTo(1010)
	})

	it("applies an extraPayment on every frequency-th month", () => {
		// frequency=3 over 360 months → up to 120 applications, capped by the
		// principal being repaid. Limit=0 means unlimited.
		const result = computeLoan({
			...baseParams,
			extraPayments: { limit: 0, value: 500, frequency: 3 },
		})
		expect(result.numberOfPaidExtraPayments).toBeGreaterThan(0)
		// Every payment is the full 500 except the last, which can be smaller.
		expect(result.valueOfPaidExtraPayments).toBeLessThanOrEqual(
			result.numberOfPaidExtraPayments * 500
		)
		expect(result.valueOfPaidExtraPayments).toBeGreaterThan(
			(result.numberOfPaidExtraPayments - 1) * 500
		)
		// Paying extra always shortens repay vs. no-extras baseline.
		expect(result.durationOfRepay).toBeLessThan(baseParams.period)
	})

	it("respects extraPayments.limit as a hard cap on count", () => {
		const result = computeLoan({
			...baseParams,
			extraPayments: { limit: 5, value: 500, frequency: 1 },
		})
		expect(result.numberOfPaidExtraPayments).toBeLessThanOrEqual(5)
	})

	it("counts only what was left to pay of the last extra payment", () => {
		// 10 a month and 5,000 extra on a 1,000 loan: the first extra payment
		// covers the 990 left after the regular one, not 5,000.
		const result = computeLoan({
			...baseParams,
			loan: 1000,
			period: 100,
			annualInterestRate: 0,
			extraPayments: { limit: 0, value: 5000, frequency: 1 },
		})

		expect(result.numberOfPaidExtraPayments).toBe(1)
		expect(result.valueOfPaidExtraPayments).toBeCloseTo(990, 6)
		expect(result.durationOfRepay).toBe(1)
	})

	it("doesn't count an extra payment the regular one left nothing for", () => {
		const result = computeLoan({
			...baseParams,
			loan: 100,
			period: 1,
			annualInterestRate: 0,
			extraPayments: { limit: 0, value: 50, frequency: 1 },
		})

		expect(result.numberOfPaidExtraPayments).toBe(0)
		expect(result.valueOfPaidExtraPayments).toBe(0)
	})

	it("doesn't count a rounding remainder as an extra payment", () => {
		// The one regular payment covers the whole loan, but with interest the
		// arithmetic can leave a tiny fraction of a cent behind. Many rates,
		// because whether it does depends on how each one rounds.
		const counts = Array.from({ length: 50 }, (_, index) => {
			const result = computeLoan({
				...baseParams,
				period: 1,
				annualInterestRate: index + 1,
				extraPayments: { limit: 0, value: 500, frequency: 1 },
			})

			return result.numberOfPaidExtraPayments
		})

		expect(counts.every((count) => count === 0)).toBe(true)
	})

	it("actualMonthlyPaymentWithExtra reflects extras when value > 0", () => {
		const result = computeLoan({
			...baseParams,
			extraPayments: { limit: 0, value: 200, frequency: 1 },
		})
		expect(result.actualMonthlyPaymentWithExtra).toBeCloseTo(
			result.actualMonthlyPayment + 200,
			2
		)
	})

	it("actualMonthlyPaymentWithExtra equals actualMonthlyPayment when extras are zero", () => {
		const result = computeLoan(baseParams)
		expect(result.actualMonthlyPaymentWithExtra).toBe(
			result.actualMonthlyPayment
		)
	})
})

// #endregion
