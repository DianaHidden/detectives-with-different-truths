import { roleCardText } from "@/game/clues";

import styles from "./game.module.css";
import { ROLE_IMAGES, usePrivateImages } from "./private-images";

/** My role card in Mole mode (data-model.md MyCards.roleCard): 255 honest, otherwise the case. */
export function RoleCard({ card }: { card: number }) {
  const { mole, text } = roleCardText(card);
  const icon = usePrivateImages()?.get(mole ? ROLE_IMAGES.mole : ROLE_IMAGES.honest); // local copy only
  return (
    <section className={`${styles.role} ${mole ? styles.roleMole : ""}`} aria-label="Your role">
      {/* eslint-disable-next-line @next/next/no-img-element -- a local object URL, never a network request */}
      {icon === undefined ? null : <img src={icon} alt="" width={72} height={72} />}
      <div>
        <strong>{mole ? "Your role: the mole" : "Your role: honest"}</strong>
        <p style={{ margin: 0 }}>{text}</p>
        <p className="muted" style={{ margin: 0 }}>
          {mole
            ? "Keep the honest detectives from agreeing on the right answer before the timer runs out."
            : "Find the case with the other honest detective. One of the other two players is the mole."}
        </p>
      </div>
    </section>
  );
}
