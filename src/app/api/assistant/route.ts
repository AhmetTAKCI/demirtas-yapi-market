// Yapay zekâ asistanı (Modül 09). Yetki: yalnız patron. Veritabanına hiçbir şey yazmaz.
import { z } from "zod";
import { Role } from "@/generated/prisma/enums";
import { withApi } from "@/lib/api-handler";
import { askAssistant } from "@/server/ai/assistant";

export const maxDuration = 60;

const schema = z.object({
  messages: z
    .array(z.object({ role: z.enum(["user", "assistant"]), content: z.string().trim().min(1).max(4000) }))
    .min(1)
    .max(12)
    .refine((m) => m[m.length - 1].role === "user"),
});

export const POST = withApi([Role.PATRON], async (request) => {
  const { messages } = schema.parse(await request.json());
  return Response.json(await askAssistant(messages));
});
