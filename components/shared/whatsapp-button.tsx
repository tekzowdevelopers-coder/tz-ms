import { whatsappUrl } from "@/lib/whatsapp";

export function WhatsAppButton({ phone, message, label = "WhatsApp", compact }: { phone: string; message?: string; label?: string; compact?: boolean }) {
  return (
    <a
      href={whatsappUrl(phone, message)}
      target="_blank"
      rel="noopener noreferrer"
      className={
        compact
          ? "text-xs font-medium text-emerald-700 hover:underline"
          : "inline-flex items-center gap-1.5 rounded-md bg-emerald-600 px-3 py-2 text-sm font-semibold text-white shadow-sm hover:bg-emerald-700"
      }
    >
      {label}
    </a>
  );
}
