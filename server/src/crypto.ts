import { createHash, createPublicKey, generateKeyPairSync, randomBytes, sign, verify } from "node:crypto";

export const PROTOCOL = "a2r-payment-policy-v1";

export function newId(prefix: string): string {
  return `${prefix}_${randomBytes(8).toString("hex")}`;
}

export function newToken(): string {
  return randomBytes(24).toString("base64url");
}

export function sha256(text: string): string {
  return createHash("sha256").update(text).digest("hex");
}

export function generatePayerKeys(): { publicKeyPem: string; privateKeyPem: string } {
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  return {
    publicKeyPem: publicKey.export({ type: "spki", format: "pem" }).toString(),
    privateKeyPem: privateKey.export({ type: "pkcs8", format: "pem" }).toString(),
  };
}

/** The exact bytes a payer signs to authorize paying for one quote. */
export function paymentMessage(a: { quoteId: string; nonce: string; amount: number; payer: string; approvedBy?: string }): string {
  return [PROTOCOL, "pay", a.quoteId, a.nonce, String(a.amount), a.payer, a.approvedBy ?? ""].join("|");
}

/** The exact bytes a payer signs to approve a job that is waiting for a human. */
export function approvalMessage(jobId: string, payer: string): string {
  return [PROTOCOL, "approve", jobId, payer].join("|");
}

export function signMessage(privateKeyPem: string, message: string): string {
  return sign(null, Buffer.from(message), privateKeyPem).toString("base64url");
}

export function verifyMessage(publicKeyPem: string, message: string, signatureB64url: string): boolean {
  try {
    return verify(null, Buffer.from(message), createPublicKey(publicKeyPem), Buffer.from(signatureB64url, "base64url"));
  } catch {
    return false;
  }
}

export interface PaymentAuthorization {
  quote_id: string;
  nonce: string;
  amount: number;
  payer: string;
  approved_by?: string;
  sig: string;
}

export function encodeAuthorization(a: PaymentAuthorization): string {
  return Buffer.from(JSON.stringify(a)).toString("base64url");
}

export function decodeAuthorization(header: string): PaymentAuthorization {
  const parsed = JSON.parse(Buffer.from(header, "base64url").toString("utf8"));
  for (const k of ["quote_id", "nonce", "payer", "sig"]) {
    if (typeof parsed[k] !== "string") throw new Error(`authorization field ${k} missing`);
  }
  if (!Number.isInteger(parsed.amount)) throw new Error("authorization amount must be an integer");
  return parsed as PaymentAuthorization;
}
