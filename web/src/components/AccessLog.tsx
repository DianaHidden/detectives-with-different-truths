"use client";

// Every ACL event for the game's cards and every delegation by its players, revoked ones included
// (spec 003 req. 24; data-model.md AccessEvent.kind, AccessEvent.atTable, AccessEvent.block).
import { useEffect, useState } from "react";
import type { Address } from "viem";

import { useServices } from "@/app/providers";
import type { AccessEvent } from "@/chain/types";
import { nameAtTable } from "@/game/names";

import styles from "./results.module.css";
import { Spinner } from "./ui/Spinner";

function describe(e: AccessEvent, seats: readonly (Address | null)[], contract?: Address): string {
  const playerName = (a: Address | null) =>
    contract !== undefined && a !== null && a.toLowerCase() === contract.toLowerCase()
      ? "The game contract"
      : nameAtTable(seats, a);
  switch (e.kind) {
    case "Allowed":
      return `${playerName(e.account)} may decrypt ${e.handleLabel ?? "a card"}`;
    case "AllowedForDecryption":
      return `${e.handleLabel ?? "A card"} was made public`;
    case "DelegatedForUserDecryption":
      return `${playerName(e.delegator)} delegated decryption to ${playerName(e.delegate)}`;
    case "RevokedDelegationForUserDecryption":
      return `${playerName(e.delegator)} revoked a delegation to ${playerName(e.delegate)}`;
  }
}

export function AccessLogView({
  events,
  seats,
  contract,
}: {
  events: readonly AccessEvent[];
  seats: readonly (Address | null)[];
  contract?: Address;
}) {
  return (
    <div className="stack">
      <p className="muted">
        Every access to this game&apos;s cards and every decryption delegation by its players, as the chain recorded
        them. Leaks between seats are penalised. Access given to an address outside the table is not penalised by the
        contract, so it is listed here for everyone to see.
      </p>
      <div className={styles.tableWrap}>
        <table className={styles.table}>
          <thead>
            <tr>
              <th scope="col">Block</th>
              <th scope="col">What happened</th>
              <th scope="col">Who</th>
            </tr>
          </thead>
          <tbody>
            {events.map((e, i) => (
              <tr key={`${e.tx}-${i}`} className={e.atTable ? undefined : styles.outside}>
                <td>{e.block.toString()}</td>
                <td>{describe(e, seats, contract)}</td>
                <td>{e.atTable ? "At the table" : <strong>Outside the table</strong>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function AccessLog({
  tableId,
  seats,
  refreshKey,
}: {
  tableId: bigint;
  seats: readonly (Address | null)[];
  refreshKey: string;
}) {
  const { adapter } = useServices();
  const [events, setEvents] = useState<AccessEvent[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let live = true;
    adapter
      .accessLog(tableId)
      .then((e) => {
        if (!live) return;
        setEvents(e);
        setFailed(false);
      })
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
    };
  }, [adapter, tableId, refreshKey, attempt]);
  if (failed && events === null)
    return (
      <p>
        Could not read the access log from the network right now.{" "}
        <button className="cta" style={{ border: 0, minHeight: 40 }} onClick={() => setAttempt((n) => n + 1)}>
          Try again
        </button>
      </p>
    );
  if (events === null) return <Spinner label="Reading the access log from the chain…" />;
  return <AccessLogView events={events} seats={seats} contract={adapter.contractAddress} />;
}
