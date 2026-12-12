/**
 * Client-only PDF generator for the Weekly Account Visit Packet built by Agent 3.
 * Dynamically loads @react-pdf/renderer so server bundles remain lightweight.
 */
import type { CompiledVisitPacket } from "@/core/visit-compiler";
import type { CarePlan } from "@/public";

function slugifyFilePart(input: string): string {
  return (
    input
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 36) || "familia"
  );
}

export async function downloadAccountVisitPacketPdf(
  plan: CarePlan,
  packet: CompiledVisitPacket,
): Promise<void> {
  const [{ pdf }, { AccountVisitPacketPdf }] = await Promise.all([
    import("@react-pdf/renderer"),
    import("./AccountVisitPacketPdf"),
  ]);
  const blob = await pdf(AccountVisitPacketPdf({ plan, packet })).toBlob();
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = `kairosby-consulta-${slugifyFilePart(packet.patientName)}.pdf`;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
