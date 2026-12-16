import type { Metadata } from "next";

import { Footer } from "@/components/Footer";

import { Providers } from "./providers";
import "./globals.css";

export const metadata: Metadata = {
  title: "Whodunit · Detectives with different truths",
  description: "A three-player deduction game on Zama FHEVM (Sepolia testnet).",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body>
        <Providers>{children}</Providers>
        <Footer />
      </body>
    </html>
  );
}
