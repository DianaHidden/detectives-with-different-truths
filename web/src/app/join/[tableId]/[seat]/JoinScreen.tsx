"use client";

import { useRouter } from "next/navigation";

import { JoinSeat } from "@/components/JoinSeat";

export function JoinScreen({ tableId, seat }: { tableId: string; seat: 1 | 2 }) {
  const router = useRouter();
  return <JoinSeat tableId={BigInt(tableId)} seat={seat} onJoined={() => router.push(`/table/${tableId}`)} />;
}
