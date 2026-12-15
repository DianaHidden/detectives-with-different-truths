import type { HTMLAttributes } from "react";

import styles from "./ui.module.css";

export function Card({ className, ...rest }: HTMLAttributes<HTMLElement>) {
  return <section className={`${styles.card} ${className ?? ""}`.trim()} {...rest} />;
}
