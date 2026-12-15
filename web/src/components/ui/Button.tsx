import type { ButtonHTMLAttributes } from "react";

import styles from "./ui.module.css";

type Props = ButtonHTMLAttributes<HTMLButtonElement> & { variant?: "primary" | "secondary" | "quiet" };

export function Button({ variant = "primary", className, type = "button", ...rest }: Props) {
  const cls = [styles.button, variant !== "primary" ? styles[variant] : "", className ?? ""].join(" ").trim();
  return <button type={type} className={cls} {...rest} />;
}
