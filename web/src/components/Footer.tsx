import styles from "./site/footer.module.css";

/**
 * Site footer (spec 005 req. 4): the network note, the rules and the disclaimer, written on a strip of pink tape
 * across the page (owner, 2026-12-15). On a narrow screen the tape wraps instead of cutting the text off.
 */
export function Footer() {
  return (
    <footer className={styles.footer}>
      <div className={styles.tape}>
        <span>Sepolia test network · Free test ETH · No real money</span>
        <span>
          {/* A new tab, so an invite link or a running game is never left behind. A plain link, not next/link: a
              prefetch near the viewport would depend on how tall the page is, and on a table that is the height of
              the player's private cards. */}
          <a href="/how-to-play" target="_blank" rel="noopener noreferrer">
            How to play
          </a>
        </span>
        <span>This project is not audited, endorsed or operated by Zama.</span>
      </div>
    </footer>
  );
}
