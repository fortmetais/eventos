import { database } from "../src/core/database.js";
import { PaymentReceiptsService } from "../src/modules/registrations/payment-receipts.service.js";
import { paymentReceiptStorage } from "../src/modules/registrations/payment-receipt-storage.js";

try {
  const result = await new PaymentReceiptsService(database, paymentReceiptStorage).cleanup();
  console.info(JSON.stringify({ event: "payment_receipt_cleanup", ...result }));
  if (result.pending > 0) process.exitCode = 1;
} finally {
  await database.$disconnect();
}
