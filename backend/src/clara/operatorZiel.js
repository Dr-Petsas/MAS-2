// Wer spricht gerade mit Clara, und wie erreicht man ihn?
//
// Chef 01.12.2026: "Clara muss wissen, mit wem sie redet. Schick mir eine SMS, ruf mich an: das muss
// fluppen." Der Operator steht seit dem Koppeln des Handys im Sprachzustand (sessions.js). Seine Nummer
// kommt aus dem Praxis-Verzeichnis (directory.js) oder vom gekoppelten Geraet, nie vom Modell.
import { getOperator } from "./sessions.js";
import { findDirectoryContact } from "./directory.js";
import { phoneFromRecord } from "../lisa/outbound.js";

/** Operator plus Verzeichnis-Eintrag -> { name, role, phone, email } oder null ohne Operator. */
export function operatorZiel(op, eintrag) {
  const name = String(op?.name || "").trim();
  if (!name) return null;
  return {
    name,
    role: String(op.role || "").trim(),
    phone: phoneFromRecord(eintrag) || phoneFromRecord({ phone: op.takeoverPhone }),
    email: String(eintrag?.email || "").trim(),
  };
}

export async function operatorZielFuer(clientId) {
  const op = await getOperator(clientId).catch(() => null);
  if (!op?.name) return null;
  return operatorZiel(op, await findDirectoryContact(clientId, op.name).catch(() => null));
}
