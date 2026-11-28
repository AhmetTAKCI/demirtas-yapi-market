// Tahsilat (nakit, havale/EFT, kredi kartı, çek). Yetki: muhasebe ve patron.
import { Role } from "@/generated/prisma/enums";
import { withApi } from "@/lib/api-handler";
import { createPayment, paymentInputSchema } from "@/server/sales/payment-service";

export const POST = withApi([Role.MUHASEBE, Role.PATRON], async (request, { session }) => {
  const input = paymentInputSchema.parse(await request.json());
  const payment = await createPayment(input, session);
  return Response.json({ paymentId: payment.id }, { status: 201 });
});
