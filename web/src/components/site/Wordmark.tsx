import Image from "next/image";

import styles from "./wordmark.module.css";

/**
 * The product's name as its logo (owner's picks, 2026-12-16 and 2026-12-17): "Whodunit" with the magnifier of the
 * original logo, cut free of its envelope and given clear glass, standing in for the first "o". Its size follows the
 * font size of the place that uses it. Readers and search engines get the plain word; the picture is decoration.
 */
export function Wordmark({ onDark = false }: { onDark?: boolean }) {
  return (
    <span className={styles.wordmark}>
      <span className="visually-hidden">Whodunit</span>
      <span aria-hidden="true">
        Wh
        <Image
          className={styles.lens}
          src={onDark ? "/wordmark-lens-light.png" : "/wordmark-lens.png"}
          alt=""
          width={99}
          height={160}
          loading="eager"
          unoptimized
        />
        <span className={styles.plainO}>o</span>
        dunit
      </span>
    </span>
  );
}
