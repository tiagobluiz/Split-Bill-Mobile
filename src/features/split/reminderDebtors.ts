import { computeSettlement } from "../../domain";
import type { DraftRecord } from "../../storage/records";

export function getReminderDebtorIds(values: DraftRecord["values"]) {
  const settlement = computeSettlement(values);
  if (!settlement.ok) return [];
  const payer = settlement.data.people.find((person) => person.isPayer);
  if (!payer || payer.netCents === 0) return [];
  const targetNetSign = payer.netCents > 0 ? -1 : 1;
  return settlement.data.people
    .filter((person) => !person.isPayer && Math.sign(person.netCents) === targetNetSign)
    .map((person) => person.participantId);
}
