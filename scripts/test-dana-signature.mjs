// Uji tanda tangan DANA Enterprise (SNAP, SHA256withRSA) tanpa
// kredensial asli: pasangan kunci dibuat lokal, request ditandatangani
// private key merchant lalu diverifikasi public key-nya, persis alur
// Create Order dan Finish Notify. Jalankan: node scripts/test-dana-signature.mjs
import { generateKeyPairSync } from "node:crypto";
import assert from "node:assert/strict";
import {
  buildDanaCreateOrderBody,
  danaStringToSign,
  danaTimestamp,
  signDanaRequest,
  verifyDanaSignature,
  DANA_CREATE_ORDER_PATH,
  DANA_NOTIFY_PATH,
} from "../supabase/functions/_shared/dana.ts";

const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const privatePkcs8 = privateKey.export({ type: "pkcs8", format: "pem" }).toString();
const privatePkcs1 = privateKey.export({ type: "pkcs1", format: "pem" }).toString();
const publicSpki = publicKey.export({ type: "spki", format: "pem" }).toString();
const publicPkcs1 = publicKey.export({ type: "pkcs1", format: "pem" }).toString();

const timestamp = danaTimestamp(new Date("2026-12-23T07:57:00Z"));
assert.equal(timestamp, "2026-12-23T14:57:00+07:00");

const body = buildDanaCreateOrderBody({
  partnerReferenceNo: "COS-TEST1234-ABCDEF",
  merchantId: "216620000020928274717",
  externalStoreId: "TEST0000001",
  amountIdr: 50000,
  orderTitle: "CreatorOS Pro",
  payReturnUrl: "https://creatoros.biz.id/beli",
  notificationUrl: "https://creatoros.biz.id/v1.0/debit/notify",
  validUpTo: "2026-12-23T15:27:00+07:00",
});
assert.equal(body.amount.value, "50000.00");
assert.equal(body.additionalInfo.order.scenario, "REDIRECT");
assert.equal(body.urlParams[1].type, "NOTIFICATION");

const minified = JSON.stringify(body);
const stringToSign = await danaStringToSign("POST", DANA_CREATE_ORDER_PATH, minified, timestamp);
assert.match(stringToSign, /^POST:\/payment-gateway\/v1\.0\/debit\/payment-host-to-host\.htm:[0-9a-f]{64}:2026-12-23T14:57:00\+07:00$/);

// Tanda tangan PKCS#8 dan PKCS#1 sama-sama terverifikasi.
for (const pem of [privatePkcs8, privatePkcs1]) {
  const signature = await signDanaRequest(pem, "POST", DANA_CREATE_ORDER_PATH, minified, timestamp);
  assert.equal(
    await verifyDanaSignature(publicSpki, "POST", DANA_CREATE_ORDER_PATH, minified, timestamp, signature),
    true,
  );
  assert.equal(
    await verifyDanaSignature(publicPkcs1, "POST", DANA_CREATE_ORDER_PATH, minified, timestamp, signature),
    true,
  );
  // Body diubah -> tanda tangan gugur.
  assert.equal(
    await verifyDanaSignature(
      publicSpki, "POST", DANA_CREATE_ORDER_PATH,
      minified.replace("50000.00", "1000.00"), timestamp, signature,
    ),
    false,
  );
}

// Finish Notify: body ber-spasi tetap terverifikasi lewat minify ulang.
const notify = {
  originalPartnerReferenceNo: "COS-TEST1234-ABCDEF",
  latestTransactionStatus: "00",
  amount: { value: "50000.00", currency: "IDR" },
};
const notifySignature = await signDanaRequest(
  privatePkcs8, "POST", DANA_NOTIFY_PATH, JSON.stringify(notify), timestamp,
);
assert.equal(
  await verifyDanaSignature(
    publicSpki, "POST", DANA_NOTIFY_PATH,
    JSON.stringify(notify, null, 2), timestamp, notifySignature,
  ),
  true,
);
assert.equal(
  await verifyDanaSignature(publicSpki, "POST", DANA_NOTIFY_PATH, JSON.stringify(notify), timestamp, "bukan-base64!!"),
  false,
);

console.log("test-dana-signature: semua lulus");
