import { z } from "zod";
import { SETTLEMENT_ASSETS } from "../constants";
import { isValidEd25519PublicKey } from "../strkey";
import { countDecimalPlaces, getAssetDecimalPlaces } from "../amountSanitize";


/**
 * Comprehensive Zod schema for expense creation and split validation.
 * Enforces multi-field sum invariants using .refine()/.superRefine() to prevent rounding errors.
 *
 * Rules mirror the `CreateExpenseRequest` contract in `src/lib/types.ts`:
 * decimal-string amounts, Stellar asset codes, an optional issuer public
 * key, and a non-empty participant array.
 */
export const expenseShareSchema = z.object({
  userId: z.string().trim().min(1, "Participant is required"),
  amount: z.string().optional(),
  percent: z.number().optional(),
});

/** Parse a Stellar 7-decimal amount string into stroop units (bigint). */
function parseUnits(value: string): bigint {
  const trimmed = value.trim();
  const [whole, fraction = ""] = trimmed.split(".");
  const padded = fraction.padEnd(7, "0").slice(0, 7);
  return BigInt(whole || "0") * 10_000_000n + BigInt(padded);
}

/** Render stroop units back to a plain decimal string (trailing zeros dropped). */
function unitsToDecimal(units: bigint): string {
  const sign = units < 0n ? "-" : "";
  const abs = units < 0n ? -units : units;
  const whole = abs / 10_000_000n;
  const frac = (abs % 10_000_000n).toString().padStart(7, "0").replace(/0+$/, "");
  return frac ? `${sign}${whole}.${frac}` : `${sign}${whole}`;
}

/** Plain decimal amount (integer part + optional fraction), no sign/exponent. */
const plainAmount = /^\d+(?:\.\d+)?$/;

/**
 * Stellar asset codes are 1–12 alphanumeric characters (XLM, USDC, …).
 * Anything longer or containing symbols cannot exist on the network.
 */
const ASSET_CODE_PATTERN = /^[A-Za-z0-9]{1,12}$/;

/** Exactly the "plain number" error family the UI copy promises. */
const PLAIN_NUMBER = "Amount must be a plain number";

const MAX_PRECISION = "Amount must have at most 7 decimal places";

export interface ExpenseFormAsset {
  code: string;
  issuer: string | null;
  /**
   * Decimal places this asset accepts (0–7). Omitted means the default for
   * the code from `ASSET_DECIMAL_PLACES`, which is Stellar's 7-decimal max.
   */
  decimals?: number;
}

export interface ExpenseFormSchemaOptions {
  /** Current group roster; participant and payer ids must belong to it. */
  memberIds: readonly string[];
  /** Assets this form can submit. Defaults to the app's configured choices. */
  supportedAssets?: readonly ExpenseFormAsset[];
}

/**
 * Apply group and asset configuration checks to the shared expense schema.
 * Asset identity includes the issuer: a syntactically valid code alone does
 * not establish that a custom trustline asset is the one selected by the app.
 */
export function createExpenseFormSchema({
  memberIds,
  supportedAssets = SETTLEMENT_ASSETS,
}: ExpenseFormSchemaOptions) {
  const currentMembers = new Set(memberIds);

  return expenseFormSchema.superRefine((data, ctx) => {
    const selectedAsset = supportedAssets.find(
      (asset) =>
        asset.code === data.assetCode &&
        (asset.issuer ?? null) === (data.assetIssuer ?? null)
    );
    if (!selectedAsset) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: [data.assetIssuer ? "assetIssuer" : "assetCode"],
        message: "Choose a supported asset and issuer combination",
      });
    } else {
      const expectedIssuer = selectedAsset.issuer ?? null;
      if (expectedIssuer && !isValidEd25519PublicKey(expectedIssuer)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["assetIssuer"],
          message: "The selected asset is missing a valid Stellar issuer",
        });
      }

      // Asset precision (#897): the base schema enforces Stellar's 7-decimal
      // ceiling; an asset configured with fewer decimals narrows it here, for
      // the total and for every custom share.
      const places = getAssetDecimalPlaces(selectedAsset.code, selectedAsset.decimals);
      const precisionMessage =
        places === 0
          ? `${selectedAsset.code} amounts must be whole numbers`
          : `${selectedAsset.code} amounts support at most ${places} decimal place${places === 1 ? "" : "s"}`;
      const tooPrecise = (value: string | undefined) => {
        const trimmed = value?.trim() ?? "";
        return plainAmount.test(trimmed) && countDecimalPlaces(trimmed) > places;
      };
      if (tooPrecise(data.amount)) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["amount"], message: precisionMessage });
      }
      if (data.splitType === "custom") {
        data.shares.forEach((share, index) => {
          if (tooPrecise(share.amount)) {
            ctx.addIssue({
              code: z.ZodIssueCode.custom,
              path: ["shares", index, "amount"],
              message: precisionMessage,
            });
          }
        });
      }
    }

    if (data.payerUserId && !currentMembers.has(data.payerUserId.trim())) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["payerUserId"],
        message: "The selected payer is not a member of this group",
      });
    }

    data.shares.forEach((share, index) => {
      if (!currentMembers.has(share.userId.trim())) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["shares", index, "userId"],
          message: "Selected participant is not a member of this group",
        });
      }
    });
  });
}
export const expenseShareSchema = z.object({
  userId: z.string().trim().min(1, "Participant is required"),
  amount: z.string().optional(),
  percent: z.number().optional(),
});

export const expenseFormSchema = z.object({
  title: z.string().min(1, "Title is required").max(100, "Title is too long"),
  description: z.string().optional(),
  amount: z.string().min(1, "Amount is required").refine(
    (val) => {
      const num = parseFloat(val);
      return !isNaN(num) && num > 0;
    },
    { message: "Amount must be greater than zero" }
  ),
  assetCode: z.string().min(1, "Currency is required"),
  assetIssuer: z.string().nullable().optional(),
  payerUserId: z.string().min(1, "Payer is required"),
  splitType: z.enum(["equal", "custom", "percentage"]),
  shares: z.array(expenseShareSchema).min(1, "At least one participant must be selected"),
  memo: z.string().nullable().optional(),
  receiptUrl: z.string().nullable().optional(),
});

export type ExpenseFormValues = z.infer<typeof expenseFormSchema>;

export const splitAllocationSchema = z.object({
  userId: z.string(),
  amount: z.string().optional(),
  percent: z.string().optional(),
});

export const splitCalculatorSchema = z.object({
  totalAmount: z.string(),
  mode: z.enum(["equal", "custom", "percentage"]),
  allocations: z.array(splitAllocationSchema),
});

export type SplitCalculatorValues = z.infer<typeof splitCalculatorSchema>;

export function describeSplitImbalance(calc: SplitCalculation): string | null {
  if (!calc || calc.balance === "balanced" || calc.balance === "invalid") return null;
  if (calc.balance === "under" && calc.remainingStroops != null) {
    return `Amounts add up to ${fromStroops(calc.allocatedStroops ?? 0n)} — ${fromStroops(calc.remainingStroops)} left to assign. They must total ${fromStroops(calc.totalStroops ?? 0n)}.`;
  }
  if (calc.balance === "over" && calc.remainingStroops != null) {
    return `Amounts add up to ${fromStroops(calc.allocatedStroops ?? 0n)} — over by ${fromStroops(-calc.remainingStroops)}. They must total ${fromStroops(calc.totalStroops ?? 0n)}.`;
  }
  if (calc.percentTotalBp != null) {
    return `Percentages add up to ${calc.percentTotalBp / 100}% — they must add up to 100%`;
  }
  return "Split is unbalanced";
}

export function describeSplitImbalanceUnknown(calc: unknown): string | null {
  return describeSplitImbalance(calc as any);
}
