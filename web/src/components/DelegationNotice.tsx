"use client";

// An active decryption delegation between players blocks the table (spec 003 req. 13;
// data-model.md: Delegation.delegator, Delegation.delegate, Delegation.active).
import type { Address } from "viem";

import { useServices } from "@/app/providers";
import type { Delegation } from "@/chain/types";
import { playerName, sameAddress } from "@/game/names";
import { useTx } from "@/hooks/useTx";

import styles from "./forms.module.css";
import { Button } from "./ui/Button";
import { TxStatus } from "./ui/TxStatus";

export function DelegationNotice({
  delegations,
  me,
  onRevoked,
}: {
  delegations: readonly Delegation[];
  me: Address | undefined;
  onRevoked: () => void;
}) {
  const { adapter } = useServices();
  const tx = useTx();
  const active = delegations.filter((d) => d.active);
  if (active.length === 0) return null;
  return (
    <section className={styles.notice} role="region" aria-labelledby="delegation-title">
      <h3 id="delegation-title">A decryption delegation blocks this table</h3>
      <p>
        A delegation lets another wallet decrypt your cards in this game&apos;s contract. Between two players at one
        table it would count as leaking your cards, so the table cannot deal while one is active.
      </p>
      <ul>
        {active.map((d) => (
          <li key={`${d.delegator}-${d.delegate}`}>
            {sameAddress(d.delegator, me) ? (
              <>
                You let <strong>{playerName(d.delegate)}</strong> decrypt your cards.{" "}
                <Button
                  variant="secondary"
                  onClick={() =>
                    tx.run("Revoking the delegation…", async () => {
                      await adapter.revokeDelegation(d.delegate);
                      onRevoked();
                    })
                  }
                  disabled={tx.state.busy !== null}
                >
                  Revoke it
                </Button>
              </>
            ) : (
              <>
                <strong>{playerName(d.delegator)}</strong> lets <strong>{playerName(d.delegate)}</strong> decrypt their
                cards. {playerName(d.delegator)} must revoke it. Any seated player can leave the table instead.
              </>
            )}
          </li>
        ))}
      </ul>
      <TxStatus state={tx.state} />
    </section>
  );
}
