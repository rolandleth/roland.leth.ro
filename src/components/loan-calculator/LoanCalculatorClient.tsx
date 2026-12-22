"use client"

import { useMemo, useState } from "react"
import computeLoan, { LOAN_FIELD_RULES } from "@/lib/utils/loanCalculator"
import LoanCalculatorInput from "./LoanCalculatorInput"
import LoanCalculatorSummary from "./LoanCalculatorSummary"
import type { ComputeParams, ComputeReturn } from "@/lib/utils/loanCalculator"

/** The extra-payment values that mean "no extra payments". */
const EXTRA_PAYMENTS_OFF: ComputeParams["extraPayments"] = {
	limit: 0,
	frequency: 1,
	value: 0,
}

const DEFAULT_PARAMS: ComputeParams = {
	loan: 500_000,
	additionalCosts: 0,
	additionalMonthlyPayment: 0,
	annualInterestRate: 5.0,
	period: 60,
	extraPayments: EXTRA_PAYMENTS_OFF,
}

function hasExtraPayments(extraPayments: ComputeParams["extraPayments"]) {
	return (
		extraPayments.limit !== EXTRA_PAYMENTS_OFF.limit ||
		extraPayments.frequency !== EXTRA_PAYMENTS_OFF.frequency ||
		extraPayments.value !== EXTRA_PAYMENTS_OFF.value
	)
}

function Calculator({
	params,
	results,
	onChange,
}: {
	params: ComputeParams
	/** `computeLoan(params)`, computed by the parent, which also compares it. */
	results: ComputeReturn
	onChange: (updated: ComputeParams) => void
}) {
	// Starts open when `params` already carry extra payments — the comparison
	// calculator is a copy of the first one — so a hidden field never changes
	// the results. Turning the toggle off resets them, which keeps that true.
	const [isExtraPaymentsEnabled, setIsExtraPaymentsEnabled] = useState(() =>
		hasExtraPayments(params.extraPayments)
	)

	const handleExtraPaymentsToggle = (
		e: React.ChangeEvent<HTMLInputElement>
	) => {
		const isChecked = e.target.checked
		setIsExtraPaymentsEnabled(isChecked)

		if (!isChecked) {
			onChange({ ...params, extraPayments: EXTRA_PAYMENTS_OFF })
		}
	}

	const setExtraPayment = (
		field: keyof ComputeParams["extraPayments"],
		value: number
	) => {
		onChange({
			...params,
			extraPayments: { ...params.extraPayments, [field]: value },
		})
	}

	return (
		<div className="flex flex-col gap-3">
			<LoanCalculatorInput
				label="Loan"
				description="The sum you intend to loan."
				value={params.loan}
				rule={LOAN_FIELD_RULES.loan}
				onChange={(loan) => onChange({ ...params, loan })}
			/>
			<LoanCalculatorInput
				label="Duration (months)"
				description="The duration of the loan, in months."
				value={params.period}
				rule={LOAN_FIELD_RULES.period}
				onChange={(period) => onChange({ ...params, period })}
			/>
			<LoanCalculatorInput
				label="Annual interest rate (%)"
				description="The annual interest rate, as a percentage."
				value={params.annualInterestRate}
				rule={LOAN_FIELD_RULES.annualInterestRate}
				onChange={(annualInterestRate) =>
					onChange({ ...params, annualInterestRate })
				}
			/>
			<LoanCalculatorInput
				label="Additional costs"
				description="One-time costs, like commissions."
				value={params.additionalCosts}
				rule={LOAN_FIELD_RULES.additionalCosts}
				onChange={(additionalCosts) => onChange({ ...params, additionalCosts })}
			/>
			<LoanCalculatorInput
				label="Monthly extra payment"
				description="A sum you intend to pay extra, each month."
				value={params.additionalMonthlyPayment}
				rule={LOAN_FIELD_RULES.additionalMonthlyPayment}
				onChange={(additionalMonthlyPayment) =>
					onChange({ ...params, additionalMonthlyPayment })
				}
			/>
			<LoanCalculatorInput
				label="Occasional extra payments?"
				description="An additional sum you intend to pay extra, every now and then."
				type="checkbox"
				value={isExtraPaymentsEnabled}
				onChange={handleExtraPaymentsToggle}
			/>

			{isExtraPaymentsEnabled && (
				<div className="border-border ml-4 grid gap-3 border-l pl-4">
					<LoanCalculatorInput
						label="Value"
						description="The amount you intend to pay extra."
						value={params.extraPayments.value}
						rule={LOAN_FIELD_RULES.extraPaymentValue}
						onChange={(value) => setExtraPayment("value", value)}
					/>
					<LoanCalculatorInput
						label="Frequency (months)"
						description="Every how many months. 1 for monthly."
						value={params.extraPayments.frequency}
						rule={LOAN_FIELD_RULES.extraPaymentFrequency}
						onChange={(frequency) => setExtraPayment("frequency", frequency)}
					/>
					<LoanCalculatorInput
						label="Limit"
						description="Total number of extra payments. 0 for unlimited."
						value={params.extraPayments.limit}
						rule={LOAN_FIELD_RULES.extraPaymentLimit}
						onChange={(limit) => setExtraPayment("limit", limit)}
					/>
				</div>
			)}

			<div className="border-border mt-auto border-t pt-3">
				<LoanCalculatorSummary values={results} />
			</div>
		</div>
	)
}

function diffResults(
	first: ComputeReturn,
	second: ComputeReturn
): ComputeReturn {
	return Object.fromEntries(
		Object.keys(first).map((k) => {
			const key = k as keyof ComputeReturn
			return [key, second[key] - first[key]]
		})
	) as ComputeReturn
}

export default function LoanCalculatorClient() {
	const [firstParams, setFirstParams] = useState<ComputeParams>(DEFAULT_PARAMS)
	const [secondParams, setSecondParams] = useState<ComputeParams | null>(null)

	const isComparing = secondParams !== null

	const toggleComparison = () => {
		setSecondParams(isComparing ? null : { ...firstParams })
	}

	// `computeLoan` runs a loop of up to `period` months, so each side is cached
	// while the other one is edited.
	const firstResults = useMemo(() => computeLoan(firstParams), [firstParams])
	const secondResults = useMemo(
		() => (secondParams ? computeLoan(secondParams) : null),
		[secondParams]
	)
	const diffValues = useMemo(
		() => (secondResults ? diffResults(firstResults, secondResults) : null),
		[firstResults, secondResults]
	)

	return (
		<div className="grid gap-12">
			<div
				className={`grid gap-8 ${isComparing ? "lg:grid-cols-2" : "max-w-sm"}`}
			>
				<Calculator
					params={firstParams}
					results={firstResults}
					onChange={setFirstParams}
				/>

				{secondParams && secondResults && (
					<Calculator
						params={secondParams}
						results={secondResults}
						onChange={setSecondParams}
					/>
				)}
			</div>

			<div
				className={`mx-auto flex w-full flex-col gap-12 ${diffValues ? "max-w-sm" : ""}`}
			>
				{diffValues && (
					<div className="border-border border-t pt-6">
						<h2 className="text-secondary mb-4 text-xs font-semibold tracking-widest uppercase">
							Difference (right vs left)
						</h2>
						<LoanCalculatorSummary values={diffValues} isComparison />
					</div>
				)}

				<button
					type="button"
					onClick={toggleComparison}
					className="text-accent hover:text-accent/80 w-fit text-sm font-medium transition-opacity duration-200"
				>
					{isComparing ? "Remove" : "Add"} comparison
				</button>
			</div>
		</div>
	)
}
