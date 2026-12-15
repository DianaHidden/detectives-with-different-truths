import { notFound } from "next/navigation";

import { JoinScreen } from "./JoinScreen";

export default async function JoinPage({ params }: { params: Promise<{ tableId: string; seat: string }> }) {
  const { tableId, seat } = await params;
  if (!/^\d{1,20}$/.test(tableId) || (seat !== "1" && seat !== "2")) notFound();
  return (
    <main className="page narrow">
      <JoinScreen tableId={tableId} seat={seat === "1" ? 1 : 2} />
    </main>
  );
}
