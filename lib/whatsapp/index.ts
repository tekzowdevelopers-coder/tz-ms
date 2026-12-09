// WhatsApp click-to-chat (no Cloud API): builds wa.me links that open WhatsApp with a prefilled message.

/** Keeps a leading + and digits only. */
export function normalizePhone(raw: string) {
  const trimmed = raw.trim();
  const digits = trimmed.replace(/\D/g, "");
  return trimmed.startsWith("+") ? `+${digits}` : digits;
}

/** Indian 10-digit mobile numbers get the 91 country code. */
export function toWhatsAppNumber(phone: string) {
  const digits = phone.replace(/\D/g, "");
  if (digits.length === 10) return `91${digits}`;
  if (digits.length === 11 && digits.startsWith("0")) return `91${digits.slice(1)}`;
  return digits;
}

export function whatsappUrl(phone: string, message?: string) {
  const base = `https://wa.me/${toWhatsAppNumber(phone)}`;
  return message ? `${base}?text=${encodeURIComponent(message)}` : base;
}

export const messages = {
  parentPortalLogin: (p: { parentName: string; studentName: string; branchName: string; url: string; email: string; password: string; reset: boolean }) =>
    [
      `Hello ${p.parentName}, ${p.reset ? "here is a new temporary password for" : "your login for"} the Tekzow STEMHub parent portal (${p.studentName}, ${p.branchName}).`,
      "",
      `Website: ${p.url}`,
      `Email: ${p.email}`,
      `Temporary password: ${p.password}`,
      "",
      "When you sign in for the first time you will be asked to choose your own password. Please keep these details private.",
      "— Tekzow STEMHub",
    ].join("\n"),
  enquiryFollowUp: (parentName: string, studentName: string, branchName: string) =>
    `Hello ${parentName}, this is Tekzow STEMHub (${branchName}). Thank you for your enquiry about ${studentName}. ` +
    `We'd love to help you find the right STEM programme. When would be a good time to talk?`,
  demoReminder: (parentName: string, studentName: string, when: string, branchName: string) =>
    `Hello ${parentName}, this is a reminder that ${studentName}'s demo class at Tekzow STEMHub (${branchName}) ` +
    `is scheduled for ${when}. See you there!`,
};

export const billingMessages = {
  paymentReminder: (parentName: string, studentName: string, amount: string, dueDate: string, branchName: string) =>
    `Hello ${parentName}, a gentle reminder from Tekzow STEMHub (${branchName}): the fee instalment of ${amount} for ${studentName} ` +
    `is due on ${dueDate}. Please ignore this message if you have already paid. Thank you!`,
  paymentOverdue: (parentName: string, studentName: string, amount: string, branchName: string) =>
    `Hello ${parentName}, this is Tekzow STEMHub (${branchName}). A fee balance of ${amount} for ${studentName} is now overdue. ` +
    `Please contact the branch office or pay at your earliest convenience. Thank you!`,
  paymentReceived: (parentName: string, studentName: string, amount: string, receiptNumber: string) =>
    `Hello ${parentName}, we have received ${amount} towards ${studentName}'s course fee. Receipt no. ${receiptNumber}. Thank you! — Tekzow STEMHub`,
  classCompleted: (parentName: string, studentName: string, topic: string, sessionNumber: number, total: number) =>
    `Hello ${parentName}, ${studentName} attended session ${sessionNumber} of ${total} today at Tekzow STEMHub` +
    `${topic ? ` — topic: ${topic}` : ""}. You can see the full class report in the parent portal.`,
};
