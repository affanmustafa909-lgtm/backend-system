/**
 * Pluggable WhatsApp / SMS notification adapters.
 * Default: console stub. Optional Twilio SMS + Meta WhatsApp Cloud when env is set.
 */

export type NotifyChannel = "whatsapp" | "sms" | "console";

export type NotifyPayload = {
  channel: NotifyChannel | string;
  templateKey: string;
  recipient?: string | null;
  payloadJson?: string | null;
};

export type NotifyResult = {
  provider: string;
  status: "sent" | "queued" | "failed" | "stub";
  externalId?: string;
  detail?: string;
};

function hasTwilio(): boolean {
  return Boolean(process.env.TWILIO_ACCOUNT_SID && process.env.TWILIO_AUTH_TOKEN && process.env.TWILIO_FROM_NUMBER);
}

function hasMetaWhatsApp(): boolean {
  return Boolean(process.env.META_WHATSAPP_TOKEN && process.env.META_WHATSAPP_PHONE_NUMBER_ID);
}

export async function dispatchTaqreebNotification(input: NotifyPayload): Promise<NotifyResult> {
  const channel = (input.channel || "console").toLowerCase();
  const body = buildMessage(input.templateKey, input.payloadJson);
  const to = (input.recipient || "").trim();

  if (channel === "sms" && hasTwilio() && to) {
    try {
      const sid = process.env.TWILIO_ACCOUNT_SID!;
      const token = process.env.TWILIO_AUTH_TOKEN!;
      const from = process.env.TWILIO_FROM_NUMBER!;
      const auth = Buffer.from(`${sid}:${token}`).toString("base64");
      const params = new URLSearchParams({ To: to, From: from, Body: body });
      const res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${sid}/Messages.json`, {
        method: "POST",
        headers: {
          Authorization: `Basic ${auth}`,
          "Content-Type": "application/x-www-form-urlencoded",
        },
        body: params.toString(),
      });
      const json = (await res.json().catch(() => ({}))) as { sid?: string; message?: string };
      if (!res.ok) {
        return { provider: "twilio", status: "failed", detail: json.message || res.statusText };
      }
      return { provider: "twilio", status: "sent", externalId: json.sid };
    } catch (err) {
      return { provider: "twilio", status: "failed", detail: err instanceof Error ? err.message : String(err) };
    }
  }

  if (channel === "whatsapp" && hasMetaWhatsApp() && to) {
    try {
      const phoneId = process.env.META_WHATSAPP_PHONE_NUMBER_ID!;
      const token = process.env.META_WHATSAPP_TOKEN!;
      const res = await fetch(`https://graph.facebook.com/v19.0/${phoneId}/messages`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          messaging_product: "whatsapp",
          to: to.replace(/\D/g, ""),
          type: "text",
          text: { body },
        }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        messages?: Array<{ id?: string }>;
        error?: { message?: string };
      };
      if (!res.ok) {
        return {
          provider: "meta_whatsapp",
          status: "failed",
          detail: json.error?.message || res.statusText,
        };
      }
      return {
        provider: "meta_whatsapp",
        status: "sent",
        externalId: json.messages?.[0]?.id,
      };
    } catch (err) {
      return {
        provider: "meta_whatsapp",
        status: "failed",
        detail: err instanceof Error ? err.message : String(err),
      };
    }
  }

  // Console / stub — always succeeds so product works before credentials exist.
  console.info("[taqreeb-notify]", {
    channel,
    templateKey: input.templateKey,
    recipient: to || null,
    body,
    stub: true,
  });
  return { provider: "console", status: "stub", detail: body };
}

function buildMessage(templateKey: string, payloadJson?: string | null): string {
  let payload: Record<string, unknown> = {};
  if (payloadJson) {
    try {
      payload = JSON.parse(payloadJson) as Record<string, unknown>;
    } catch {
      payload = { raw: payloadJson };
    }
  }
  const name = String(payload.customerName ?? payload.name ?? "Guest");
  const hall = String(payload.hallName ?? payload.hall ?? "Hall");
  const when = String(payload.startsAt ?? payload.when ?? "");
  const amount = payload.amountPkr != null ? `Rs ${payload.amountPkr}` : "";

  switch (templateKey) {
    case "booking_confirmation":
      return `Taqreeb: Booking confirmed for ${name} at ${hall}${when ? ` on ${when}` : ""}.`;
    case "payment_reminder":
      return `Taqreeb: Payment reminder for ${name}${amount ? ` — ${amount} due` : ""}.`;
    case "payment_received":
      return `Taqreeb: Payment received from ${name}${amount ? ` — ${amount}` : ""}. Thank you.`;
    case "event_reminder":
      return `Taqreeb: Reminder — your event at ${hall}${when ? ` on ${when}` : ""} is coming up.`;
    case "admin_new_booking":
      return `Taqreeb Admin: New booking — ${name} / ${hall}${when ? ` @ ${when}` : ""}.`;
    case "admin_cancel":
      return `Taqreeb Admin: Booking cancelled — ${name} / ${hall}.`;
    case "admin_payment":
      return `Taqreeb Admin: Payment recorded — ${name}${amount ? ` ${amount}` : ""}.`;
    default:
      return `Taqreeb (${templateKey}): ${JSON.stringify(payload)}`;
  }
}
