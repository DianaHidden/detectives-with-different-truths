import { notFound } from "next/navigation";

import { TableScreen } from "@/components/TableScreen";

export default async function TablePage({ params }: { params: Promise<{ tableId: string }> }) {
  const { tableId } = await params;
  if (!/^\d{1,20}$/.test(tableId)) notFound();
  return (
    <main className="page">
      <TableScreen tableId={tableId} />
    </main>
  );
}
