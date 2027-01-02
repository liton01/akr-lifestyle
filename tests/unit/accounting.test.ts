import { describe, expect, it } from "vitest";
import { amountDue, amountInWords, DEFAULT_ACCOUNTS, documentNumber, naturalBalance, partyTypeForAccount } from "@/lib/accounting";
import { can } from "@/lib/permissions";
import { averageCost, returnValue } from "@/server/services/accounting/goods";

describe("accounting helpers", () => {
  it("writes amounts in words the way they are read in Bangladesh", () => {
    expect(amountInWords(0)).toBe("Taka zero only");
    expect(amountInWords(1900)).toBe("Taka nineteen only");
    expect(amountInWords(4000)).toBe("Taka forty only");
    expect(amountInWords(12050050)).toBe("Taka one lakh twenty thousand five hundred and poisha fifty only");
    expect(amountInWords(100_00_000_00)).toBe("Taka one crore only");
    expect(amountInWords(12_34_56_789_01)).toBe("Taka twelve crore thirty four lakh fifty six thousand seven hundred eighty nine and poisha one only");
  });

  it("numbers documents per series", () => {
    expect(documentNumber("PAYMENT", 12)).toBe("PV-00012");
    expect(documentNumber("INVOICE", 123456)).toBe("INV-123456");
  });

  it("turns every balance to the side that is normal for the account", () => {
    expect(naturalBalance("ASSET", 500, 200)).toBe(300);
    expect(naturalBalance("EXPENSE", 500, 0)).toBe(500);
    expect(naturalBalance("LIABILITY", 200, 500)).toBe(300);
    expect(naturalBalance("INCOME", 50, 0)).toBe(-50);
    expect(partyTypeForAccount("PAYABLE")).toBe("SUPPLIER");
    expect(partyTypeForAccount("RECEIVABLE")).toBe("CUSTOMER");
    expect(partyTypeForAccount(null)).toBeNull();
    expect(amountDue({ total: 1000, returnedAmount: 300, paidAmount: 900 })).toBe(-200);
  });

  it("starts with account codes and system keys that are unique", () => {
    const codes = DEFAULT_ACCOUNTS.map((a) => a.code);
    const keys = DEFAULT_ACCOUNTS.flatMap((a) => (a.systemKey ? [a.systemKey] : []));
    expect(new Set(codes).size).toBe(codes.length);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it("averages the cost price over old and new stock", () => {
    expect(averageCost(10, 50000, 10, 60000 * 10)).toBe(55000);
    expect(averageCost(0, 50000, 4, 100000)).toBe(25000); // nothing left of the old stock
    expect(averageCost(5, null, 4, 100000)).toBe(25000); // the old cost is not known
    expect(averageCost(1, 100, 2, 100)).toBe(67);
  });

  it("returns a line bit by bit for exactly its value", () => {
    const parts = [0, 1, 2].map((already) => returnValue(10000, 3, already, 1));
    expect(parts.reduce((a, b) => a + b)).toBe(10000);
    expect(returnValue(10000, 3, 0, 3)).toBe(10000);
  });

  it("is open to administrators only, because it shows cost prices and profit", () => {
    expect(can("ADMIN", "accounting:manage")).toBe(true);
    for (const role of ["STORE_MANAGER", "INVENTORY_MANAGER", "CUSTOMER", null] as const) expect(can(role, "accounting:manage")).toBe(false);
  });
});
